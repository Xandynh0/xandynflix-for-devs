//! Catálogo da biblioteca: raízes, itens sincronizados, estado e histórico de sincronização.
//!
//! Garantia central: `commit_sync` aplica o catálogo desejado, grava o novo marcador da
//! API de mudanças e encerra a execução **numa única transação**. Falha ou cancelamento
//! antes disso não tocam no catálogo nem no marcador.

use crate::{Result, Store, StoreError};
use rusqlite::{params, OptionalExtension, Row};
use serde::Serialize;
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Root {
    pub id: i64,
    pub drive_id: String,
    pub name: String,
    pub active: bool,
    pub available: bool,
    pub added_at: String,
}

/// Um item do catálogo. Campos espelham a Drive API, exceto `kind` (calculado).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogItem {
    pub drive_id: String,
    pub parent_drive_id: Option<String>,
    pub name: String,
    pub mime_type: String,
    pub kind: String,
    pub size: Option<i64>,
    pub md5: Option<String>,
    pub modified_time: Option<String>,
    pub head_revision_id: Option<String>,
    pub extension: Option<String>,
    pub duration_ms: Option<i64>,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub can_download: Option<bool>,
    pub shortcut_target_id: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SyncState {
    /// Marcador interno da Changes API — não é enviado à interface.
    #[serde(skip_serializing)]
    pub changes_token: Option<String>,
    pub last_success_at: Option<String>,
    pub last_full_sync_at: Option<String>,
}

#[derive(Debug, Clone, Copy, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommitStats {
    pub added: i64,
    pub updated: i64,
    pub moved: i64,
    pub removed: i64,
    pub restored: i64,
}

#[derive(Debug, Clone, Copy, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Totals {
    pub folders: i64,
    pub files: i64,
    pub videos: i64,
    pub bytes: i64,
    pub duration_ms: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SyncRun {
    pub id: i64,
    pub root_id: i64,
    pub requested_mode: String,
    pub effective_mode: Option<String>,
    pub status: String,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub folders: Option<i64>,
    pub files: Option<i64>,
    pub videos: Option<i64>,
    pub bytes: Option<i64>,
    pub added: Option<i64>,
    pub updated: Option<i64>,
    pub moved: Option<i64>,
    pub removed: Option<i64>,
    pub restored: Option<i64>,
    pub changes_seen: Option<i64>,
    pub requests: Option<i64>,
    pub note: Option<String>,
    pub error_code: Option<String>,
    pub error_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FolderSummary {
    pub drive_id: String,
    pub name: String,
    pub videos: i64,
    pub bytes: i64,
    pub duration_ms: i64,
}

/// Dados para encerrar uma execução com sucesso.
#[derive(Debug, Clone)]
pub struct CommitRequest<'a> {
    pub root_id: i64,
    pub run_id: i64,
    pub effective_mode: &'a str,
    pub new_token: &'a str,
    pub changes_seen: i64,
    pub requests: i64,
    pub note: Option<&'a str>,
    pub root_name: &'a str,
}

const NOW: &str = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

fn root_from(r: &Row) -> rusqlite::Result<Root> {
    Ok(Root {
        id: r.get(0)?,
        drive_id: r.get(1)?,
        name: r.get(2)?,
        active: r.get::<_, i64>(3)? == 1,
        available: r.get::<_, i64>(4)? == 1,
        added_at: r.get(5)?,
    })
}

const ITEM_COLS: &str = "drive_id, parent_drive_id, name, mime_type, kind, size, md5, modified_time, \
    head_revision_id, extension, duration_ms, width, height, can_download, shortcut_target_id";

fn item_from(r: &Row) -> rusqlite::Result<CatalogItem> {
    Ok(CatalogItem {
        drive_id: r.get(0)?,
        parent_drive_id: r.get(1)?,
        name: r.get(2)?,
        mime_type: r.get(3)?,
        kind: r.get(4)?,
        size: r.get(5)?,
        md5: r.get(6)?,
        modified_time: r.get(7)?,
        head_revision_id: r.get(8)?,
        extension: r.get(9)?,
        duration_ms: r.get(10)?,
        width: r.get(11)?,
        height: r.get(12)?,
        can_download: r.get::<_, Option<i64>>(13)?.map(|v| v == 1),
        shortcut_target_id: r.get(14)?,
    })
}

const RUN_COLS: &str = "id, root_id, requested_mode, effective_mode, status, started_at, finished_at, folders, files, \
    videos, bytes, added, updated, moved, removed, restored, changes_seen, requests, note, error_code, error_message";

fn run_from(r: &Row) -> rusqlite::Result<SyncRun> {
    Ok(SyncRun {
        id: r.get(0)?,
        root_id: r.get(1)?,
        requested_mode: r.get(2)?,
        effective_mode: r.get(3)?,
        status: r.get(4)?,
        started_at: r.get(5)?,
        finished_at: r.get(6)?,
        folders: r.get(7)?,
        files: r.get(8)?,
        videos: r.get(9)?,
        bytes: r.get(10)?,
        added: r.get(11)?,
        updated: r.get(12)?,
        moved: r.get(13)?,
        removed: r.get(14)?,
        restored: r.get(15)?,
        changes_seen: r.get(16)?,
        requests: r.get(17)?,
        note: r.get(18)?,
        error_code: r.get(19)?,
        error_message: r.get(20)?,
    })
}

/// Ordem "natural" (2 < 10), sem diferenciar maiúsculas.
pub fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    fn chunks(s: &str) -> Vec<(bool, String)> {
        let mut out: Vec<(bool, String)> = Vec::new();
        for c in s.to_lowercase().chars() {
            let d = c.is_ascii_digit();
            match out.last_mut() {
                Some((is_d, buf)) if *is_d == d => buf.push(c),
                _ => out.push((d, c.to_string())),
            }
        }
        out
    }
    let (ca, cb) = (chunks(a), chunks(b));
    for ((da, sa), (db, sb)) in ca.iter().zip(cb.iter()) {
        let ord = if *da && *db {
            let (ta, tb) = (sa.trim_start_matches('0'), sb.trim_start_matches('0'));
            ta.len().cmp(&tb.len()).then_with(|| ta.cmp(tb))
        } else {
            sa.cmp(sb)
        };
        if ord != std::cmp::Ordering::Equal {
            return ord;
        }
    }
    ca.len().cmp(&cb.len())
}

impl Store {
    // ---------------- Raízes ----------------

    pub fn active_root(&self) -> Result<Option<Root>> {
        Ok(self
            .conn()
            .query_row(
                "SELECT id, drive_id, name, active, available, added_at FROM library_roots WHERE active = 1",
                [],
                root_from,
            )
            .optional()?)
    }

    pub fn roots(&self) -> Result<Vec<Root>> {
        let c = self.conn();
        let mut st = c.prepare("SELECT id, drive_id, name, active, available, added_at FROM library_roots ORDER BY id")?;
        let rows = st.query_map([], root_from)?.collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(rows)
    }

    /// Define a raiz ativa. A anterior é desativada com o catálogo preservado; escolher de
    /// novo uma raiz antiga a reativa com os dados que ela já tinha.
    pub fn set_active_root(&self, drive_id: &str, name: &str) -> Result<Root> {
        let mut c = self.conn();
        let tx = c.transaction()?;
        tx.execute(
            &format!("UPDATE library_roots SET active = 0, deactivated_at = {NOW} WHERE active = 1 AND drive_id <> ?1"),
            [drive_id],
        )?;
        tx.execute(
            "INSERT INTO library_roots (drive_id, name, active, available) VALUES (?1, ?2, 1, 1)
             ON CONFLICT(drive_id) DO UPDATE SET name = excluded.name, active = 1, available = 1, deactivated_at = NULL",
            params![drive_id, name],
        )?;
        let root = tx.query_row(
            "SELECT id, drive_id, name, active, available, added_at FROM library_roots WHERE drive_id = ?1",
            [drive_id],
            root_from,
        )?;
        tx.commit()?;
        Ok(root)
    }

    pub fn set_root_available(&self, root_id: i64, available: bool) -> Result<()> {
        self.conn().execute(
            "UPDATE library_roots SET available = ?2 WHERE id = ?1",
            params![root_id, available as i64],
        )?;
        Ok(())
    }

    // ---------------- Itens ----------------

    /// Itens não removidos de uma raiz.
    pub fn load_items(&self, root_id: i64) -> Result<HashMap<String, CatalogItem>> {
        let c = self.conn();
        let mut st = c.prepare(&format!("SELECT {ITEM_COLS} FROM drive_items WHERE root_id = ?1 AND deleted_at IS NULL"))?;
        let mut map = HashMap::new();
        for it in st.query_map([root_id], item_from)? {
            let it = it?;
            map.insert(it.drive_id.clone(), it);
        }
        Ok(map)
    }

    pub fn item_count_including_deleted(&self, root_id: i64) -> Result<i64> {
        Ok(self.conn().query_row("SELECT count(*) FROM drive_items WHERE root_id = ?1", [root_id], |r| r.get(0))?)
    }

    pub fn totals(&self, root_id: i64) -> Result<Totals> {
        Ok(self.conn().query_row(
            "SELECT
                coalesce(sum(kind = 'folder' AND parent_drive_id IS NOT NULL), 0),
                coalesce(sum(kind <> 'folder'), 0),
                coalesce(sum(kind = 'video'), 0),
                coalesce(sum(CASE WHEN kind <> 'folder' THEN size END), 0),
                coalesce(sum(CASE WHEN kind = 'video' THEN duration_ms END), 0)
             FROM drive_items WHERE root_id = ?1 AND deleted_at IS NULL",
            [root_id],
            |r| Ok(Totals { folders: r.get(0)?, files: r.get(1)?, videos: r.get(2)?, bytes: r.get(3)?, duration_ms: r.get(4)? }),
        )?)
    }

    /// Pastas de primeiro nível da raiz que contêm vídeos (em qualquer profundidade).
    /// Estrutura crua — a classificação de cursos é da Etapa 3.
    pub fn top_level_folders_with_videos(&self, root_id: i64) -> Result<Vec<FolderSummary>> {
        let c = self.conn();
        let root_drive: Option<String> = c
            .query_row("SELECT drive_id FROM library_roots WHERE id = ?1", [root_id], |r| r.get(0))
            .optional()?;
        let Some(root_drive) = root_drive else { return Ok(vec![]) };
        let mut st = c.prepare(
            "WITH RECURSIVE tree(top, drive_id) AS (
                SELECT drive_id, drive_id FROM drive_items
                 WHERE root_id = ?1 AND parent_drive_id = ?2 AND kind = 'folder' AND deleted_at IS NULL
                UNION ALL
                SELECT t.top, c.drive_id FROM drive_items c JOIN tree t ON c.parent_drive_id = t.drive_id
                 WHERE c.root_id = ?1 AND c.deleted_at IS NULL
             )
             SELECT f.drive_id, f.name, count(v.drive_id), coalesce(sum(v.size), 0), coalesce(sum(v.duration_ms), 0)
               FROM tree t
               JOIN drive_items f ON f.root_id = ?1 AND f.drive_id = t.top
               LEFT JOIN drive_items v ON v.root_id = ?1 AND v.drive_id = t.drive_id AND v.kind = 'video'
              GROUP BY t.top
             HAVING count(v.drive_id) > 0",
        )?;
        let mut rows = st
            .query_map(params![root_id, root_drive], |r| {
                Ok(FolderSummary { drive_id: r.get(0)?, name: r.get(1)?, videos: r.get(2)?, bytes: r.get(3)?, duration_ms: r.get(4)? })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        rows.sort_by(|a, b| natural_cmp(&a.name, &b.name));
        Ok(rows)
    }

    // ---------------- Execuções ----------------

    pub fn begin_run(&self, root_id: i64, requested_mode: &str) -> Result<i64> {
        let c = self.conn();
        c.execute(
            "INSERT INTO sync_runs (root_id, requested_mode, status) VALUES (?1, ?2, 'running')",
            params![root_id, requested_mode],
        )?;
        Ok(c.last_insert_rowid())
    }

    /// Encerra uma execução sem sucesso. Não toca em catálogo nem marcador.
    pub fn finish_run_unsuccessful(
        &self,
        run_id: i64,
        status: &str,
        effective_mode: Option<&str>,
        error_code: Option<&str>,
        error_message: Option<&str>,
        requests: i64,
    ) -> Result<()> {
        debug_assert!(matches!(status, "failed" | "cancelled" | "interrupted"));
        self.conn().execute(
            &format!(
                "UPDATE sync_runs SET status = ?2, effective_mode = coalesce(?3, effective_mode), error_code = ?4,
                    error_message = ?5, requests = ?6, finished_at = {NOW} WHERE id = ?1 AND status = 'running'"
            ),
            params![run_id, status, effective_mode, error_code, error_message, requests],
        )?;
        Ok(())
    }

    /// Execuções deixadas como "running" (app fechado no meio) viram "interrupted".
    pub fn mark_interrupted_runs(&self) -> Result<usize> {
        Ok(self.conn().execute(
            &format!(
                "UPDATE sync_runs SET status = 'interrupted', finished_at = {NOW},
                    error_message = 'O aplicativo foi fechado durante a sincronização.' WHERE status = 'running'"
            ),
            [],
        )?)
    }

    pub fn recent_runs(&self, root_id: i64, limit: i64) -> Result<Vec<SyncRun>> {
        let c = self.conn();
        let mut st = c.prepare(&format!("SELECT {RUN_COLS} FROM sync_runs WHERE root_id = ?1 ORDER BY id DESC LIMIT ?2"))?;
        let rows = st.query_map(params![root_id, limit], run_from)?.collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(rows)
    }

    pub fn run(&self, run_id: i64) -> Result<Option<SyncRun>> {
        Ok(self
            .conn()
            .query_row(&format!("SELECT {RUN_COLS} FROM sync_runs WHERE id = ?1"), [run_id], run_from)
            .optional()?)
    }

    pub fn sync_state(&self, root_id: i64) -> Result<SyncState> {
        Ok(self
            .conn()
            .query_row(
                "SELECT changes_token, last_success_at, last_full_sync_at FROM sync_state WHERE root_id = ?1",
                [root_id],
                |r| Ok(SyncState { changes_token: r.get(0)?, last_success_at: r.get(1)?, last_full_sync_at: r.get(2)? }),
            )
            .optional()?
            .unwrap_or_default())
    }

    /// Confirma uma sincronização: aplica `desired` (estado completo da raiz) sobre o
    /// catálogo, grava o marcador e encerra a execução como sucesso — tudo ou nada.
    pub fn commit_sync(&self, req: &CommitRequest, desired: &HashMap<String, CatalogItem>) -> Result<CommitStats> {
        let mut c = self.conn();
        let tx = c.transaction()?;
        let status: Option<String> =
            tx.query_row("SELECT status FROM sync_runs WHERE id = ?1", [req.run_id], |r| r.get(0)).optional()?;
        if status.as_deref() != Some("running") {
            return Err(StoreError::Corrupt(format!("execução {} não está em andamento", req.run_id)));
        }

        // Estado atual (inclui removidos, para poder restaurar).
        let mut current: HashMap<String, (CatalogItem, bool)> = HashMap::new();
        {
            let mut st = tx.prepare(&format!("SELECT {ITEM_COLS}, deleted_at IS NOT NULL FROM drive_items WHERE root_id = ?1"))?;
            let rows = st.query_map([req.root_id], |r| Ok((item_from(r)?, r.get::<_, bool>(15)?)))?;
            for row in rows {
                let (it, deleted) = row?;
                current.insert(it.drive_id.clone(), (it, deleted));
            }
        }

        let mut stats = CommitStats::default();
        {
            let mut upsert = tx.prepare(&format!(
                "INSERT INTO drive_items (root_id, {ITEM_COLS}) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)
                 ON CONFLICT(root_id, drive_id) DO UPDATE SET
                   parent_drive_id = excluded.parent_drive_id, name = excluded.name, mime_type = excluded.mime_type,
                   kind = excluded.kind, size = excluded.size, md5 = excluded.md5, modified_time = excluded.modified_time,
                   head_revision_id = excluded.head_revision_id, extension = excluded.extension,
                   duration_ms = excluded.duration_ms, width = excluded.width, height = excluded.height,
                   can_download = excluded.can_download, shortcut_target_id = excluded.shortcut_target_id,
                   updated_at = {NOW}, deleted_at = NULL"
            ))?;
            for it in desired.values() {
                let changed = match current.get(&it.drive_id) {
                    None => {
                        stats.added += 1;
                        true
                    }
                    Some((old, true)) => {
                        stats.restored += 1;
                        let _ = old;
                        true
                    }
                    Some((old, false)) if old != it => {
                        if old.parent_drive_id != it.parent_drive_id {
                            stats.moved += 1;
                        } else {
                            stats.updated += 1;
                        }
                        true
                    }
                    Some(_) => false,
                };
                if changed {
                    upsert.execute(params![
                        req.root_id,
                        it.drive_id,
                        it.parent_drive_id,
                        it.name,
                        it.mime_type,
                        it.kind,
                        it.size,
                        it.md5,
                        it.modified_time,
                        it.head_revision_id,
                        it.extension,
                        it.duration_ms,
                        it.width,
                        it.height,
                        it.can_download.map(|b| b as i64),
                        it.shortcut_target_id,
                    ])?;
                }
            }
            let mut tomb = tx.prepare(&format!(
                "UPDATE drive_items SET deleted_at = {NOW}, updated_at = {NOW} WHERE root_id = ?1 AND drive_id = ?2"
            ))?;
            for (id, (_, deleted)) in &current {
                if !deleted && !desired.contains_key(id) {
                    tomb.execute(params![req.root_id, id])?;
                    stats.removed += 1;
                }
            }
        }

        // Totais do catálogo confirmado (para o histórico).
        let (folders, files, videos, bytes): (i64, i64, i64, i64) = desired.values().fold((0, 0, 0, 0), |acc, it| {
            let is_folder = it.kind == "folder";
            (
                acc.0 + (is_folder && it.parent_drive_id.is_some()) as i64,
                acc.1 + (!is_folder) as i64,
                acc.2 + (it.kind == "video") as i64,
                acc.3 + if is_folder { 0 } else { it.size.unwrap_or(0) },
            )
        });

        let full = req.effective_mode == "full";
        tx.execute(
            &format!(
                "INSERT INTO sync_state (root_id, changes_token, last_success_at, last_full_sync_at)
                 VALUES (?1, ?2, {NOW}, CASE WHEN ?3 THEN {NOW} END)
                 ON CONFLICT(root_id) DO UPDATE SET changes_token = excluded.changes_token,
                   last_success_at = excluded.last_success_at,
                   last_full_sync_at = coalesce(excluded.last_full_sync_at, sync_state.last_full_sync_at)"
            ),
            params![req.root_id, req.new_token, full],
        )?;
        tx.execute(
            "UPDATE library_roots SET available = 1, name = ?2 WHERE id = ?1",
            params![req.root_id, req.root_name],
        )?;
        tx.execute(
            &format!(
                "UPDATE sync_runs SET status = 'success', effective_mode = ?2, finished_at = {NOW},
                    folders = ?3, files = ?4, videos = ?5, bytes = ?6, added = ?7, updated = ?8, moved = ?9,
                    removed = ?10, restored = ?11, changes_seen = ?12, requests = ?13, note = ?14 WHERE id = ?1"
            ),
            params![
                req.run_id,
                req.effective_mode,
                folders,
                files,
                videos,
                bytes,
                stats.added,
                stats.updated,
                stats.moved,
                stats.removed,
                stats.restored,
                req.changes_seen,
                req.requests,
                req.note
            ],
        )?;
        tx.commit()?;
        Ok(stats)
    }
}

#[cfg(test)]
mod tests {
    use super::natural_cmp;
    #[test]
    fn natural_order() {
        let mut v = vec!["10 - b", "2 - a", "01 - z", "Mod 11", "Mod 9"];
        v.sort_by(|a, b| natural_cmp(a, b));
        assert_eq!(v, vec!["01 - z", "2 - a", "10 - b", "Mod 9", "Mod 11"]);
    }
}
