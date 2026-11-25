//! Persistência da classificação: catálogo lógico (`catalog_nodes`), correções manuais
//! (`catalog_overrides`), estado (`classification_state`) e histórico (`classification_runs`).
//!
//! Fluxo de `classify_root` (100% local, sem rede):
//! 1. registra a execução como `running` (transação própria);
//! 2. lê os `drive_items` ATIVOS e as correções;
//! 3. roda o classificador puro (`estudos_catalog::classify`);
//! 4. numa ÚNICA transação: aplica a diferença em `catalog_nodes`, atualiza o estado e encerra
//!    a execução como `success`. Qualquer erro → rollback (catálogo anterior intacto) e a
//!    execução vira `failed`. Nunca toca em `drive_items`, `sync_state` ou `sync_runs`.

use crate::{CatalogItem, Result, Store, StoreError};
use estudos_catalog::{
    classify, overrides_fingerprint, Band, Classification, Item, MaterialKind, Node, Override, OverrideField,
    OverrideOutcome, ReviewState, Role, RULES_VERSION,
};
use rusqlite::{params, OptionalExtension, Row, Transaction};
use serde::Serialize;
use std::collections::HashMap;
use std::time::Instant;

const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Trigger {
    AfterSync,
    Startup,
    Manual,
}

impl Trigger {
    pub fn as_str(self) -> &'static str {
        match self {
            Trigger::AfterSync => "after_sync",
            Trigger::Startup => "startup",
            Trigger::Manual => "manual",
        }
    }
}

/// Nó persistido (forma de banco). Campos deriváveis não são guardados.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogNodeRow {
    pub drive_id: String,
    pub role: String,
    pub parent_drive_id: Option<String>,
    pub title: String,
    pub number_path: Option<String>,
    pub position: i64,
    pub declared_hours: Option<f64>,
    pub tags: String,
    pub material_kind: Option<String>,
    pub attached_to: Option<String>,
    pub hidden: bool,
    pub band: String,
    pub reasons: String,
    pub review: String,
}

impl CatalogNodeRow {
    fn from_node(n: &Node) -> Self {
        Self {
            drive_id: n.drive_id.clone(),
            role: n.role.as_str().into(),
            parent_drive_id: n.parent_id.clone(),
            title: n.title.clone(),
            number_path: n.number_path.as_ref().map(|v| v.iter().map(u32::to_string).collect::<Vec<_>>().join(".")),
            position: n.position as i64,
            declared_hours: n.declared_hours,
            tags: serde_json::to_string(&n.tags).expect("tags"),
            material_kind: n.material_kind.map(|k| MaterialKind::as_str(k).to_string()),
            attached_to: n.attached_to.clone(),
            hidden: n.hidden,
            band: n.band.as_str().into(),
            reasons: serde_json::to_string(&n.reasons).expect("reasons"),
            review: n.review.as_str().into(),
        }
    }
    pub fn role(&self) -> Option<Role> {
        Role::parse(&self.role)
    }
    pub fn band(&self) -> Option<Band> {
        Band::parse(&self.band)
    }
    pub fn review(&self) -> Option<ReviewState> {
        ReviewState::parse(&self.review)
    }
}

const NODE_COLS: &str = "drive_id, parent_drive_id, role, title, number_path, position, declared_hours, tags, \
    material_kind, attached_to, hidden, band, reasons, review";

fn node_from(r: &Row) -> rusqlite::Result<CatalogNodeRow> {
    Ok(CatalogNodeRow {
        drive_id: r.get(0)?,
        parent_drive_id: r.get(1)?,
        role: r.get(2)?,
        title: r.get(3)?,
        number_path: r.get(4)?,
        position: r.get(5)?,
        declared_hours: r.get(6)?,
        tags: r.get(7)?,
        material_kind: r.get(8)?,
        attached_to: r.get(9)?,
        hidden: r.get::<_, i64>(10)? == 1,
        band: r.get(11)?,
        reasons: r.get(12)?,
        review: r.get(13)?,
    })
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClassificationOutcome {
    pub run_id: i64,
    pub rules_version: u32,
    pub items: usize,
    pub inserted: usize,
    pub updated: usize,
    pub deleted: usize,
    pub summary: estudos_catalog::Summary,
    pub overrides_applied: usize,
    pub overrides_orphaned: usize,
    pub overrides_rejected: usize,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClassificationRun {
    pub id: i64,
    pub trigger: String,
    pub sync_run_id: Option<i64>,
    pub rules_version: i64,
    pub status: String,
    pub items: Option<i64>,
    pub pending: Option<i64>,
    pub inserted: Option<i64>,
    pub updated: Option<i64>,
    pub deleted: Option<i64>,
    pub duration_ms: Option<i64>,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
}

/// Por que (ou se) o catálogo da raiz precisa ser reclassificado.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case", tag = "state")]
pub enum Staleness {
    UpToDate,
    /// Nunca classificado, mas há sincronização confirmada.
    NeverClassified,
    /// Nada sincronizado ainda: não há o que classificar.
    NothingToClassify,
    Stale { reasons: Vec<String> },
}

impl Staleness {
    pub fn needs_run(&self) -> bool {
        matches!(self, Staleness::NeverClassified | Staleness::Stale { .. })
    }
}

/// Converte o espelho do Drive na entrada do classificador.
fn to_input(it: &CatalogItem) -> Item {
    Item {
        drive_id: it.drive_id.clone(),
        parent_id: it.parent_drive_id.clone(),
        name: it.name.clone(),
        mime_type: it.mime_type.clone(),
        kind: it.kind.clone(),
        size: it.size,
        duration_ms: it.duration_ms,
    }
}

fn field_from_db(field: &str, value: &str) -> Option<OverrideField> {
    let v: serde_json::Value = serde_json::from_str(value).ok()?;
    Some(match field {
        "role" => OverrideField::Role(Role::parse(v.as_str()?)?),
        "title" => OverrideField::Title(v.as_str()?.to_string()),
        "parent" => OverrideField::Parent(v.as_str()?.to_string()),
        "position" => OverrideField::Position(u32::try_from(v.as_u64()?).ok()?),
        "hidden" => OverrideField::Hidden(v.as_bool()?),
        _ => return None,
    })
}

fn field_to_db(f: &OverrideField) -> serde_json::Value {
    match f {
        OverrideField::Role(r) => serde_json::json!(r.as_str()),
        OverrideField::Title(t) => serde_json::json!(t),
        OverrideField::Parent(p) => serde_json::json!(p),
        OverrideField::Position(n) => serde_json::json!(n),
        OverrideField::Hidden(b) => serde_json::json!(b),
    }
}

impl Store {
    // ---------------- correções manuais (sem interface nesta etapa) ----------------

    /// Grava/atualiza uma correção. Nunca apagada automaticamente.
    pub fn set_override(&self, root_id: i64, ov: &Override) -> Result<()> {
        let value = field_to_db(&ov.field).to_string();
        self.conn().execute(
            &format!(
                "INSERT INTO catalog_overrides (root_id, drive_id, field, value) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(root_id, drive_id, field) DO UPDATE SET value = excluded.value, updated_at = {NOW}"
            ),
            params![root_id, ov.drive_id, ov.field.name(), value],
        )?;
        Ok(())
    }

    /// Remove uma correção (somente por ação explícita).
    pub fn remove_override(&self, root_id: i64, drive_id: &str, field: &str) -> Result<bool> {
        Ok(self.conn().execute(
            "DELETE FROM catalog_overrides WHERE root_id = ?1 AND drive_id = ?2 AND field = ?3",
            params![root_id, drive_id, field],
        )? > 0)
    }

    pub fn overrides(&self, root_id: i64) -> Result<Vec<Override>> {
        let c = self.conn();
        let mut st = c.prepare("SELECT drive_id, field, value FROM catalog_overrides WHERE root_id = ?1 ORDER BY drive_id, field")?;
        let rows = st.query_map([root_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?)))?;
        let mut out = Vec::new();
        for row in rows {
            let (drive_id, field, value) = row?;
            match field_from_db(&field, &value) {
                Some(field) => out.push(Override { drive_id, field }),
                None => tracing::warn!("correção ignorada: valor ilegível para o campo '{field}'"),
            }
        }
        Ok(out)
    }

    // ---------------- leitura do catálogo ----------------

    /// Nós do catálogo cujo item ainda existe (ativo) no Drive — mesmo que o catálogo esteja
    /// desatualizado, itens removidos nunca aparecem.
    pub fn catalog_nodes(&self, root_id: i64) -> Result<Vec<CatalogNodeRow>> {
        let c = self.conn();
        let cols = NODE_COLS.split(", ").map(|col| format!("n.{col}")).collect::<Vec<_>>().join(", ");
        let mut st = c.prepare(&format!(
            "SELECT {cols} FROM catalog_nodes n
               JOIN drive_items d ON d.root_id = n.root_id AND d.drive_id = n.drive_id AND d.deleted_at IS NULL
              WHERE n.root_id = ?1 ORDER BY n.drive_id"
        ))?;
        let rows = st.query_map([root_id], node_from)?.collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(rows)
    }

    pub fn classification_runs(&self, root_id: i64, limit: i64) -> Result<Vec<ClassificationRun>> {
        let c = self.conn();
        let mut st = c.prepare(
            "SELECT id, trigger, sync_run_id, rules_version, status, items, pending, inserted, updated, deleted,
                    duration_ms, error_code, error_message
               FROM classification_runs WHERE root_id = ?1 ORDER BY id DESC LIMIT ?2",
        )?;
        let rows = st
            .query_map(params![root_id, limit], |r| {
                Ok(ClassificationRun {
                    id: r.get(0)?,
                    trigger: r.get(1)?,
                    sync_run_id: r.get(2)?,
                    rules_version: r.get(3)?,
                    status: r.get(4)?,
                    items: r.get(5)?,
                    pending: r.get(6)?,
                    inserted: r.get(7)?,
                    updated: r.get(8)?,
                    deleted: r.get(9)?,
                    duration_ms: r.get(10)?,
                    error_code: r.get(11)?,
                    error_message: r.get(12)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(rows)
    }

    // ---------------- recuperação ----------------

    /// Execuções de classificação deixadas como `running` (app fechado) viram `interrupted`.
    pub fn mark_interrupted_classifications(&self) -> Result<usize> {
        Ok(self.conn().execute(
            &format!(
                "UPDATE classification_runs SET status = 'interrupted', finished_at = {NOW},
                    error_message = 'O aplicativo foi fechado durante a classificação.' WHERE status = 'running'"
            ),
            [],
        )?)
    }

    /// Verifica se o catálogo confirmado está atrás da última sincronização confirmada,
    /// das regras atuais ou das correções atuais.
    pub fn classification_staleness(&self, root_id: i64) -> Result<Staleness> {
        let overrides = self.overrides(root_id)?;
        let fp = overrides_fingerprint(&overrides);
        let c = self.conn();
        let last_sync: Option<i64> = c.query_row(
            "SELECT max(id) FROM sync_runs WHERE root_id = ?1 AND status = 'success'",
            [root_id],
            |r| r.get(0),
        )?;
        let state: Option<(i64, Option<i64>, String)> = c
            .query_row(
                "SELECT rules_version, classified_sync_run_id, overrides_fingerprint FROM classification_state WHERE root_id = ?1",
                [root_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
        Ok(match (state, last_sync) {
            (None, None) => Staleness::NothingToClassify,
            (None, Some(_)) => Staleness::NeverClassified,
            (Some((rules, classified_sync, stored_fp)), last) => {
                let mut reasons = Vec::new();
                if rules != RULES_VERSION as i64 {
                    reasons.push(format!("rules_version {rules} → {RULES_VERSION}"));
                }
                if last.is_some() && last > classified_sync {
                    reasons.push("sync_newer_than_catalog".into());
                }
                if stored_fp != fp {
                    reasons.push("overrides_changed".into());
                }
                if reasons.is_empty() {
                    Staleness::UpToDate
                } else {
                    Staleness::Stale { reasons }
                }
            }
        })
    }

    // ---------------- classificação ----------------

    /// Classifica a raiz localmente e confirma o resultado atomicamente.
    /// `sync_run_id`: a sincronização que originou os dados (para detectar atraso depois).
    pub fn classify_root(&self, root_id: i64, trigger: Trigger, sync_run_id: Option<i64>) -> Result<ClassificationOutcome> {
        let _serial = self.classify_lock.lock().unwrap_or_else(|e| e.into_inner());
        let started = Instant::now();
        // Se não foi informada, usa a última sincronização confirmada (os dados lidos refletem ela).
        let sync_run_id = match sync_run_id {
            Some(id) => Some(id),
            None => self.conn().query_row(
                "SELECT max(id) FROM sync_runs WHERE root_id = ?1 AND status = 'success'",
                [root_id],
                |r| r.get(0),
            )?,
        };
        let run_id = {
            let c = self.conn();
            c.execute(
                "INSERT INTO classification_runs (root_id, trigger, sync_run_id, rules_version, status)
                 VALUES (?1, ?2, ?3, ?4, 'running')",
                params![root_id, trigger.as_str(), sync_run_id, RULES_VERSION],
            )?;
            c.last_insert_rowid()
        };

        let result = self.classify_and_apply(root_id, run_id, sync_run_id, started);
        match result {
            Ok(o) => {
                tracing::info!(
                    "classificação #{} ({}): {} itens, {} cursos, {} módulos, {} aulas, {} pendentes, +{} ~{} -{} em {} ms (regras v{})",
                    o.run_id, trigger.as_str(), o.items, o.summary.courses, o.summary.modules, o.summary.lessons,
                    o.summary.pending, o.inserted, o.updated, o.deleted, o.duration_ms, o.rules_version
                );
                Ok(o)
            }
            Err(e) => {
                let code = match &e {
                    StoreError::Sql(_) => "database",
                    StoreError::Corrupt(_) => "state",
                    _ => "internal",
                };
                let ms = started.elapsed().as_millis() as i64;
                if let Err(e2) = self.conn().execute(
                    &format!(
                        "UPDATE classification_runs SET status = 'failed', finished_at = {NOW}, duration_ms = ?2,
                            error_code = ?3, error_message = ?4 WHERE id = ?1 AND status = 'running'"
                    ),
                    params![run_id, ms, code, e.to_string()],
                ) {
                    tracing::error!("não foi possível registrar a falha da classificação #{run_id}: {e2}");
                }
                tracing::warn!("classificação #{run_id} ({}) falhou [{code}]: {e}", trigger.as_str());
                Err(e)
            }
        }
    }

    fn classify_and_apply(&self, root_id: i64, run_id: i64, sync_run_id: Option<i64>, started: Instant) -> Result<ClassificationOutcome> {
        let root_drive: String = self
            .conn()
            .query_row("SELECT drive_id FROM library_roots WHERE id = ?1", [root_id], |r| r.get(0))
            .optional()?
            .ok_or_else(|| StoreError::Corrupt(format!("raiz {root_id} inexistente")))?;
        let items: Vec<Item> = self.load_items(root_id)?.values().map(to_input).collect();
        let overrides = self.overrides(root_id)?;
        let fingerprint = overrides_fingerprint(&overrides);

        let result: Classification = classify(&root_drive, &items, &overrides);

        let mut c = self.conn();
        let tx = c.transaction()?;
        let (inserted, updated, deleted) = apply_nodes(&tx, root_id, &result.nodes)?;
        let applied = result.overrides.iter().filter(|(_, o)| *o == OverrideOutcome::Applied).count();
        let orphaned = result.overrides.iter().filter(|(_, o)| *o == OverrideOutcome::Orphaned).count();
        let rejected = result.overrides.iter().filter(|(_, o)| matches!(o, OverrideOutcome::Rejected(_))).count();
        tx.execute(
            &format!(
                "INSERT INTO classification_state (root_id, rules_version, classified_sync_run_id, overrides_fingerprint, classified_at)
                 VALUES (?1, ?2, ?3, ?4, {NOW})
                 ON CONFLICT(root_id) DO UPDATE SET rules_version = excluded.rules_version,
                   classified_sync_run_id = excluded.classified_sync_run_id,
                   overrides_fingerprint = excluded.overrides_fingerprint, classified_at = excluded.classified_at"
            ),
            params![root_id, RULES_VERSION, sync_run_id, fingerprint],
        )?;
        let s = &result.summary;
        let ms = started.elapsed().as_millis() as u64;
        let n = tx.execute(
            &format!(
                "UPDATE classification_runs SET status = 'success', finished_at = {NOW}, duration_ms = ?2, items = ?3,
                    courses = ?4, modules = ?5, lessons = ?6, materials = ?7, material_groups = ?8, collections = ?9,
                    ignored = ?10, unknown = ?11, pending = ?12, inserted = ?13, updated = ?14, deleted = ?15,
                    overrides_applied = ?16, overrides_orphaned = ?17, overrides_rejected = ?18
                  WHERE id = ?1 AND status = 'running'"
            ),
            params![
                run_id, ms as i64, result.nodes.len() as i64, s.courses as i64, s.modules as i64, s.lessons as i64,
                s.materials as i64, s.material_groups as i64, s.collections as i64, s.ignored as i64, s.unknown as i64,
                s.pending as i64, inserted as i64, updated as i64, deleted as i64, applied as i64, orphaned as i64,
                rejected as i64
            ],
        )?;
        if n != 1 {
            // A execução foi marcada como interrompida por outro processo: não confirmar.
            return Err(StoreError::Corrupt(format!("execução de classificação {run_id} não está em andamento")));
        }
        tx.commit()?;
        Ok(ClassificationOutcome {
            run_id,
            rules_version: RULES_VERSION,
            items: result.nodes.len(),
            inserted,
            updated,
            deleted,
            summary: result.summary,
            overrides_applied: applied,
            overrides_orphaned: orphaned,
            overrides_rejected: rejected,
            duration_ms: ms,
        })
    }

    /// Só testes: executa SQL arbitrário (ex.: gatilho que força falha de persistência).
    #[doc(hidden)]
    pub fn execute_batch_for_tests(&self, sql: &str) -> Result<()> {
        self.conn().execute_batch(sql)?;
        Ok(())
    }
}

/// Aplica a diferença entre o catálogo atual e o novo (insere, atualiza, remove).
fn apply_nodes(tx: &Transaction, root_id: i64, nodes: &[Node]) -> Result<(usize, usize, usize)> {
    let mut current: HashMap<String, CatalogNodeRow> = HashMap::new();
    {
        let mut st = tx.prepare(&format!("SELECT {NODE_COLS} FROM catalog_nodes WHERE root_id = ?1"))?;
        for row in st.query_map([root_id], node_from)? {
            let row = row?;
            current.insert(row.drive_id.clone(), row);
        }
    }
    let (mut ins, mut upd) = (0, 0);
    {
        let mut upsert = tx.prepare(&format!(
            "INSERT INTO catalog_nodes (root_id, {NODE_COLS}) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)
             ON CONFLICT(root_id, drive_id) DO UPDATE SET parent_drive_id = excluded.parent_drive_id, role = excluded.role,
               title = excluded.title, number_path = excluded.number_path, position = excluded.position,
               declared_hours = excluded.declared_hours, tags = excluded.tags, material_kind = excluded.material_kind,
               attached_to = excluded.attached_to, hidden = excluded.hidden, band = excluded.band,
               reasons = excluded.reasons, review = excluded.review"
        ))?;
        for n in nodes {
            let row = CatalogNodeRow::from_node(n);
            match current.remove(&row.drive_id) {
                Some(old) if old == row => continue,
                Some(_) => upd += 1,
                None => ins += 1,
            }
            upsert.execute(params![
                root_id,
                row.drive_id,
                row.parent_drive_id,
                row.role,
                row.title,
                row.number_path,
                row.position,
                row.declared_hours,
                row.tags,
                row.material_kind,
                row.attached_to,
                row.hidden as i64,
                row.band,
                row.reasons,
                row.review
            ])?;
        }
    }
    let del = current.len();
    {
        let mut delete = tx.prepare("DELETE FROM catalog_nodes WHERE root_id = ?1 AND drive_id = ?2")?;
        for id in current.keys() {
            delete.execute(params![root_id, id])?;
        }
    }
    Ok((ins, upd, del))
}
