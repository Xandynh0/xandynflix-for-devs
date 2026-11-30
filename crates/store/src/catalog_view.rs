//! Consultas de leitura para a navegação da biblioteca (Etapa 3.4). Somente leitura.
//!
//! Regras de visibilidade:
//! - só nós cujo item está ATIVO em `drive_items` (removidos nunca aparecem);
//! - nós ocultos (`hidden`, ex.: pastas sem mídia) e toda a sua subárvore ficam de fora;
//! - materiais pendentes de revisão (ambíguos/sem pai claro) ficam de fora — serão tratados
//!   na lista de pendências (3.5), nunca anexados automaticamente;
//! - a ordem vem de `position` (classificador), nunca do nome original;
//! - anexos de aula chegam como filhos lógicos da aula (pai = aula).

use crate::{Result, Store};
use rusqlite::params;
use serde::Serialize;
use std::collections::HashMap;

#[derive(Debug, Clone)]
pub(crate) struct ViewNode {
    pub(crate) drive_id: String,
    pub(crate) role: String,
    pub(crate) parent: Option<String>,
    title: String,
    number: Option<String>,
    position: i64,
    declared_hours: Option<f64>,
    tags: Vec<String>,
    material_kind: Option<String>,
    hidden: bool,
    review: String,
    duration_ms: Option<i64>,
    size: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseCard {
    pub drive_id: String,
    pub title: String,
    pub number: Option<String>,
    pub position: i64,
    /// Coleção que agrupa o curso, se houver.
    pub collection: Option<String>,
    pub declared_hours: Option<f64>,
    pub modules: i64,
    pub lessons: i64,
    pub materials: i64,
    /// Soma das durações conhecidas (0 se nenhuma).
    pub duration_ms: i64,
    /// Aulas sem duração conhecida no Drive.
    pub lessons_without_duration: i64,
    /// Ordem do curso entre os cursos VISÍVEIS com o mesmo número (1 = primeiro pela posição no
    /// catálogo). Distingue números repetidos: o 2º curso "31" é o ordinal 2 (capa XF-031B e
    /// categoria própria). Cursos sem número: 1.
    pub ordinal: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialView {
    pub drive_id: String,
    pub title: String,
    pub kind: Option<String>,
    pub size: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LessonView {
    /// Identidade da aula (= arquivo de vídeo no Drive), usada pelo player futuro.
    pub drive_id: String,
    pub title: String,
    pub number: Option<String>,
    pub position: i64,
    pub duration_ms: Option<i64>,
    pub tags: Vec<String>,
    /// Materiais anexados a esta aula pelo classificador.
    pub attachments: Vec<MaterialView>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialGroupView {
    pub drive_id: String,
    pub title: String,
    pub materials: Vec<MaterialView>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModuleView {
    pub drive_id: String,
    pub title: String,
    pub number: Option<String>,
    pub position: i64,
    pub lessons: Vec<LessonView>,
    pub materials: Vec<MaterialView>,
    pub groups: Vec<MaterialGroupView>,
    /// Módulos aninhados (raros), na mesma estrutura.
    pub modules: Vec<ModuleView>,
    pub lesson_count: i64,
    pub duration_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseDetail {
    pub course: CourseCard,
    /// Aulas diretamente no curso (cursos sem módulos ou aulas fora de módulo).
    pub lessons: Vec<LessonView>,
    pub modules: Vec<ModuleView>,
    pub materials: Vec<MaterialView>,
    pub groups: Vec<MaterialGroupView>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveEntry {
    pub drive_id: String,
    /// Nome ORIGINAL no Drive (sem limpeza).
    pub name: String,
    pub kind: String,
    pub size: Option<i64>,
    pub duration_ms: Option<i64>,
    pub children: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveListing {
    pub folder: DriveEntry,
    /// Caminho da raiz até a pasta atual (exclusive).
    pub ancestors: Vec<DriveEntry>,
    pub entries: Vec<DriveEntry>,
}

pub(crate) struct Tree {
    nodes: HashMap<String, ViewNode>,
    children: HashMap<String, Vec<String>>,
}

impl Tree {
    fn kids(&self, id: &str) -> Vec<&ViewNode> {
        let mut v: Vec<&ViewNode> =
            self.children.get(id).map(|ids| ids.iter().filter_map(|i| self.nodes.get(i)).collect()).unwrap_or_default();
        v.sort_by(|a, b| a.position.cmp(&b.position).then(a.drive_id.cmp(&b.drive_id)));
        v
    }

    fn material(n: &ViewNode) -> MaterialView {
        MaterialView { drive_id: n.drive_id.clone(), title: n.title.clone(), kind: n.material_kind.clone(), size: n.size }
    }

    fn visible_material(n: &ViewNode) -> bool {
        n.role == "material" && !n.hidden && n.review != "pending"
    }

    fn lesson(&self, n: &ViewNode) -> LessonView {
        LessonView {
            drive_id: n.drive_id.clone(),
            title: n.title.clone(),
            number: n.number.clone(),
            position: n.position,
            duration_ms: n.duration_ms,
            tags: n.tags.clone(),
            attachments: self.kids(&n.drive_id).into_iter().filter(|m| Self::visible_material(m)).map(Self::material).collect(),
        }
    }

    fn group(&self, n: &ViewNode) -> MaterialGroupView {
        // materiais do grupo e de subgrupos, achatados (raro)
        let mut materials = Vec::new();
        let mut stack = vec![n];
        while let Some(g) = stack.pop() {
            for k in self.kids(&g.drive_id) {
                if k.hidden {
                    continue;
                }
                match k.role.as_str() {
                    "material" if Self::visible_material(k) => materials.push(Self::material(k)),
                    "material_group" if k.review != "pending" => stack.push(k),
                    _ => {}
                }
            }
        }
        MaterialGroupView { drive_id: n.drive_id.clone(), title: n.title.clone(), materials }
    }

    /// Conteúdo de um curso ou módulo: aulas, materiais soltos, grupos e submódulos.
    pub(crate) fn contents(&self, id: &str) -> (Vec<LessonView>, Vec<MaterialView>, Vec<MaterialGroupView>, Vec<ModuleView>) {
        let (mut lessons, mut materials, mut groups, mut modules) = (vec![], vec![], vec![], vec![]);
        for k in self.kids(id) {
            if k.hidden {
                continue;
            }
            match k.role.as_str() {
                "lesson" => lessons.push(self.lesson(k)),
                "material" if Self::visible_material(k) => materials.push(Self::material(k)),
                "material_group" if k.review != "pending" => {
                    let g = self.group(k);
                    if !g.materials.is_empty() {
                        groups.push(g);
                    }
                }
                "module" => modules.push(self.module(k)),
                _ => {}
            }
        }
        (lessons, materials, groups, modules)
    }

    fn module(&self, n: &ViewNode) -> ModuleView {
        let (lessons, materials, groups, modules) = self.contents(&n.drive_id);
        let lesson_count = lessons.len() as i64 + modules.iter().map(|m| m.lesson_count).sum::<i64>();
        let duration_ms = lessons.iter().filter_map(|l| l.duration_ms).sum::<i64>() + modules.iter().map(|m| m.duration_ms).sum::<i64>();
        ModuleView {
            drive_id: n.drive_id.clone(),
            title: n.title.clone(),
            number: n.number.clone(),
            position: n.position,
            lessons,
            materials,
            groups,
            modules,
            lesson_count,
            duration_ms,
        }
    }

    pub(crate) fn card(&self, n: &ViewNode) -> CourseCard {
        let (lessons, materials, groups, modules) = self.contents(&n.drive_id);
        fn walk(m: &ModuleView, acc: &mut (i64, i64, i64, i64)) {
            acc.0 += 1;
            acc.1 += m.lessons.len() as i64;
            acc.2 += m.materials.len() as i64
                + m.groups.iter().map(|g| g.materials.len() as i64).sum::<i64>()
                + m.lessons.iter().map(|l| l.attachments.len() as i64).sum::<i64>();
            acc.3 += m.lessons.iter().filter(|l| l.duration_ms.is_none()).count() as i64;
            for s in &m.modules {
                walk(s, acc);
            }
        }
        let mut acc = (0, lessons.len() as i64, 0, lessons.iter().filter(|l| l.duration_ms.is_none()).count() as i64);
        acc.2 += materials.len() as i64
            + groups.iter().map(|g| g.materials.len() as i64).sum::<i64>()
            + lessons.iter().map(|l| l.attachments.len() as i64).sum::<i64>();
        for m in &modules {
            walk(m, &mut acc);
        }
        let duration = lessons.iter().filter_map(|l| l.duration_ms).sum::<i64>() + modules.iter().map(|m| m.duration_ms).sum::<i64>();
        let collection = n
            .parent
            .as_ref()
            .and_then(|p| self.nodes.get(p))
            .filter(|p| p.role == "collection")
            .map(|p| p.title.clone());
        CourseCard {
            drive_id: n.drive_id.clone(),
            title: n.title.clone(),
            number: n.number.clone(),
            position: n.position,
            collection,
            declared_hours: n.declared_hours,
            modules: acc.0,
            lessons: acc.1,
            materials: acc.2,
            duration_ms: duration,
            lessons_without_duration: acc.3,
            ordinal: 1,
        }
    }

    /// Ordinal de `n` entre os cursos visíveis com o mesmo número (posição, depois id).
    fn ordinal(visible: &[&ViewNode], n: &ViewNode) -> i64 {
        let Some(num) = n.number.as_deref() else { return 1 };
        let key = |x: &ViewNode| (x.position, x.drive_id.clone());
        1 + visible.iter().filter(|o| o.number.as_deref() == Some(num) && key(o) < key(n)).count() as i64
    }

    /// Cursos visíveis: não ocultos, sem ancestral oculto.
    pub(crate) fn visible_courses(&self) -> Vec<&ViewNode> {
        let hidden_chain = |n: &ViewNode| {
            let mut cur = n.parent.clone();
            let mut guard = 0;
            while let Some(p) = cur {
                match self.nodes.get(&p) {
                    Some(pn) if pn.hidden => return true,
                    Some(pn) => cur = pn.parent.clone(),
                    None => return false,
                }
                guard += 1;
                if guard > 10_000 {
                    return true;
                }
            }
            false
        };
        let mut v: Vec<&ViewNode> = self.nodes.values().filter(|n| n.role == "course" && !n.hidden && !hidden_chain(n)).collect();
        v.sort_by(|a, b| a.position.cmp(&b.position).then(a.drive_id.cmp(&b.drive_id)));
        v
    }
}

impl Store {
    pub(crate) fn catalog_tree(&self, root_id: i64) -> Result<Tree> {
        let c = self.conn();
        let mut st = c.prepare(
            "SELECT n.drive_id, n.role, n.parent_drive_id, n.title, n.number_path, n.position, n.declared_hours, n.tags,
                    n.material_kind, NULL, n.hidden, n.review, d.duration_ms, d.size
               FROM catalog_nodes n
               JOIN drive_items d ON d.root_id = n.root_id AND d.drive_id = n.drive_id AND d.deleted_at IS NULL
              WHERE n.root_id = ?1",
        )?;
        let rows = st.query_map([root_id], |r| {
            let tags: String = r.get(7)?;
            Ok(ViewNode {
                drive_id: r.get(0)?,
                role: r.get(1)?,
                parent: r.get(2)?,
                title: r.get(3)?,
                number: r.get(4)?,
                position: r.get(5)?,
                declared_hours: r.get(6)?,
                tags: serde_json::from_str(&tags).unwrap_or_default(),
                material_kind: r.get(8)?,
                hidden: r.get::<_, i64>(10)? == 1,
                review: r.get(11)?,
                duration_ms: r.get(12)?,
                size: r.get(13)?,
            })
        })?;
        let mut nodes = HashMap::new();
        let mut children: HashMap<String, Vec<String>> = HashMap::new();
        for n in rows {
            let n = n?;
            if let Some(p) = &n.parent {
                children.entry(p.clone()).or_default().push(n.drive_id.clone());
            }
            nodes.insert(n.drive_id.clone(), n);
        }
        Ok(Tree { nodes, children })
    }

    /// Cursos visíveis da biblioteca, na ordem do catálogo.
    pub fn catalog_courses(&self, root_id: i64) -> Result<Vec<CourseCard>> {
        let t = self.catalog_tree(root_id)?;
        let visible = t.visible_courses();
        Ok(visible
            .iter()
            .map(|n| CourseCard { ordinal: Tree::ordinal(&visible, n), ..t.card(n) })
            .collect())
    }

    /// Detalhe de um curso visível (None se não existir, estiver oculto ou removido).
    pub fn catalog_course(&self, root_id: i64, course_id: &str) -> Result<Option<CourseDetail>> {
        let t = self.catalog_tree(root_id)?;
        let visible = t.visible_courses();
        let Some(n) = visible.iter().copied().find(|n| n.drive_id == course_id) else { return Ok(None) };
        let card = CourseCard { ordinal: Tree::ordinal(&visible, n), ..t.card(n) };
        let (lessons, materials, groups, modules) = t.contents(&n.drive_id);
        Ok(Some(CourseDetail { course: card, lessons, modules, materials, groups }))
    }

    /// Estrutura ORIGINAL do Drive (espelho local, somente leitura): filhos ativos de uma pasta,
    /// pastas primeiro, depois arquivos, em ordem natural pelo nome original.
    pub fn drive_browse(&self, root_id: i64, folder_id: Option<&str>) -> Result<Option<DriveListing>> {
        let c = self.conn();
        let root_drive: String = c.query_row("SELECT drive_id FROM library_roots WHERE id = ?1", [root_id], |r| r.get(0))?;
        let folder_id = folder_id.unwrap_or(&root_drive).to_string();
        let entry = |id: &str| -> rusqlite::Result<Option<(DriveEntry, Option<String>)>> {
            let mut st = c.prepare_cached(
                "SELECT d.drive_id, d.name, d.kind, d.size, d.duration_ms, d.parent_drive_id,
                        (SELECT count(*) FROM drive_items k WHERE k.root_id = d.root_id AND k.parent_drive_id = d.drive_id AND k.deleted_at IS NULL)
                   FROM drive_items d WHERE d.root_id = ?1 AND d.drive_id = ?2 AND d.deleted_at IS NULL",
            )?;
            let mut rows = st.query(params![root_id, id])?;
            Ok(match rows.next()? {
                Some(r) => Some((
                    DriveEntry { drive_id: r.get(0)?, name: r.get(1)?, kind: r.get(2)?, size: r.get(3)?, duration_ms: r.get(4)?, children: r.get(6)? },
                    r.get(5)?,
                )),
                None => None,
            })
        };
        let Some((folder, mut parent)) = entry(&folder_id)? else { return Ok(None) };
        if folder.kind != "folder" {
            return Ok(None);
        }
        let mut ancestors = Vec::new();
        if folder.drive_id != root_drive {
            while let Some(p) = parent {
                let Some((e, pp)) = entry(&p)? else { break };
                let is_root = e.drive_id == root_drive;
                ancestors.push(e);
                if is_root {
                    break;
                }
                parent = pp;
            }
            ancestors.reverse();
        }
        let mut st = c.prepare(
            "SELECT d.drive_id, d.name, d.kind, d.size, d.duration_ms,
                    (SELECT count(*) FROM drive_items k WHERE k.root_id = d.root_id AND k.parent_drive_id = d.drive_id AND k.deleted_at IS NULL)
               FROM drive_items d WHERE d.root_id = ?1 AND d.parent_drive_id = ?2 AND d.deleted_at IS NULL",
        )?;
        let mut entries = st
            .query_map(params![root_id, folder.drive_id], |r| {
                Ok(DriveEntry { drive_id: r.get(0)?, name: r.get(1)?, kind: r.get(2)?, size: r.get(3)?, duration_ms: r.get(4)?, children: r.get(5)? })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        entries.sort_by(|a, b| {
            (a.kind != "folder")
                .cmp(&(b.kind != "folder"))
                .then_with(|| crate::catalog::natural_cmp(&a.name, &b.name))
                .then_with(|| a.drive_id.cmp(&b.drive_id))
        });
        Ok(Some(DriveListing { folder, ancestors, entries }))
    }
}

// ---------------- pendências de revisão (Etapa 3.5, somente leitura) ----------------

/// Categorias derivadas EXCLUSIVAMENTE dos códigos de bloqueio do classificador.
/// (Padrões de nome não reconhecidos são alertas — faixa média — e não geram pendência.)
pub const PENDING_CATEGORIES: &[&str] = &["unknown", "empty_or_aux", "material", "structure", "numbering"];

/// Categoria principal de uma pendência (ordem de prioridade fixa).
pub fn pending_category(role: &str, reasons: &[String]) -> &'static str {
    let has = |c: &str| reasons.iter().any(|r| r == c);
    if has("UNKNOWN_EXTENSION") || has("SHORTCUT_NOT_FOLLOWED") {
        "unknown"
    } else if has("NO_MEDIA") || has("EMPTY_FOLDER") {
        "empty_or_aux"
    } else if has("AMBIGUOUS_ATTACHMENT") || (role == "material" && has("AMBIGUOUS_PARENT")) {
        "material"
    } else if has("AMBIGUOUS_PARENT") || has("UNEXPECTED_DEPTH") {
        "structure"
    } else if has("NUMBER_PREFIX_MISMATCH") {
        "numbering"
    } else {
        // Não deveria ocorrer (pendente sempre tem bloqueio); fica visível como estrutura.
        "structure"
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingItem {
    pub drive_id: String,
    pub category: String,
    pub role: String,
    /// Tipo do item no espelho (folder, video, pdf, text, shortcut, other...).
    pub kind: String,
    pub title: String,
    /// Nome original no Drive.
    pub original_name: String,
    /// Códigos de motivo (todos), na ordem gravada.
    pub reasons: Vec<String>,
    pub band: String,
    /// Nomes originais das pastas, da raiz até a pasta que contém o item.
    pub location: Vec<String>,
    /// Pasta a abrir na estrutura do Drive (a própria, se for pasta; senão a que o contém).
    pub open_folder_id: Option<String>,
}

impl Store {
    /// Itens pendentes de revisão cujo item continua ativo no Drive, agrupáveis por categoria.
    /// Ordem: categoria (prioridade fixa) → localização → nome original → id.
    pub fn catalog_pending(&self, root_id: i64) -> Result<Vec<PendingItem>> {
        let c = self.conn();
        let root_drive: String = c.query_row("SELECT drive_id FROM library_roots WHERE id = ?1", [root_id], |r| r.get(0))?;
        // espelho ativo: para nomes originais e caminhos
        let mut st = c.prepare("SELECT drive_id, parent_drive_id, name, kind FROM drive_items WHERE root_id = ?1 AND deleted_at IS NULL")?;
        let mirror: HashMap<String, (Option<String>, String, String)> = st
            .query_map([root_id], |r| Ok((r.get::<_, String>(0)?, (r.get(1)?, r.get(2)?, r.get(3)?))))?
            .collect::<rusqlite::Result<_>>()?;
        let mut st = c.prepare(
            "SELECT n.drive_id, n.role, n.title, n.reasons, n.band FROM catalog_nodes n
               JOIN drive_items d ON d.root_id = n.root_id AND d.drive_id = n.drive_id AND d.deleted_at IS NULL
              WHERE n.root_id = ?1 AND n.review = 'pending'",
        )?;
        let rows = st
            .query_map([root_id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, String>(4)?))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let mut out = Vec::new();
        for (id, role, title, reasons, band) in rows {
            let reasons: Vec<String> = serde_json::from_str(&reasons).unwrap_or_default();
            let Some((parent, name, kind)) = mirror.get(&id) else { continue };
            let mut location = Vec::new();
            let mut cur = parent.clone();
            let mut guard = 0;
            while let Some(p) = cur {
                let Some((pp, pname, _)) = mirror.get(&p) else { break };
                location.push(pname.clone());
                if p == root_drive {
                    break;
                }
                cur = pp.clone();
                guard += 1;
                if guard > 10_000 {
                    break;
                }
            }
            location.reverse();
            let open_folder_id = if kind == "folder" { Some(id.clone()) } else { parent.clone() };
            out.push(PendingItem {
                category: pending_category(&role, &reasons).to_string(),
                drive_id: id,
                role,
                kind: kind.clone(),
                title,
                original_name: name.clone(),
                reasons,
                band,
                location,
                open_folder_id,
            });
        }
        let rank = |c: &str| PENDING_CATEGORIES.iter().position(|x| *x == c).unwrap_or(usize::MAX);
        out.sort_by(|a, b| {
            rank(&a.category)
                .cmp(&rank(&b.category))
                .then_with(|| a.location.join("/").cmp(&b.location.join("/")))
                .then_with(|| crate::catalog::natural_cmp(&a.original_name, &b.original_name))
                .then_with(|| a.drive_id.cmp(&b.drive_id))
        });
        Ok(out)
    }
}
