//! Consultas de leitura para o player (Etapa 4.1). Somente leitura.
//!
//! - `playable_lessons`: lista de permissão do proxy — só vídeos que são AULAS VISÍVEIS da
//!   raiz informada (mesmas regras de visibilidade da navegação: item ativo, nó não oculto,
//!   sem ancestral oculto, dentro de um curso visível).
//! - `lesson_context`: dados de exibição de uma aula e a ordem anterior/próxima dentro do
//!   curso, na mesma ordem em que a página do curso mostra as aulas.

use crate::catalog_view::{CourseCard, LessonView, MaterialGroupView, MaterialView, ModuleView};
use crate::{Result, Store};
use serde::Serialize;
use std::collections::HashMap;

/// Metadados locais (da última sincronização) de um vídeo que pode ser reproduzido.
#[derive(Debug, Clone, PartialEq)]
pub struct PlayableMedia {
    pub course_id: String,
    pub size: Option<i64>,
    pub md5: Option<String>,
    pub head_revision_id: Option<String>,
    pub modified_time: Option<String>,
    pub extension: Option<String>,
    pub mime_type: String,
    pub duration_ms: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModuleRef {
    pub drive_id: String,
    pub title: String,
    pub number: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LessonRef {
    pub drive_id: String,
    pub title: String,
    pub number: Option<String>,
    /// Módulo imediato da aula (None = aula direto no curso).
    pub module_title: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LessonContext {
    pub course: CourseCard,
    pub lesson: LessonView,
    /// Caminho de módulos do curso até a aula (do mais externo ao imediato).
    pub modules: Vec<ModuleRef>,
    /// Aulas do mesmo nível (módulo imediato ou raiz do curso), na ordem do catálogo.
    pub siblings: Vec<LessonView>,
    /// Posição 1-based da aula no curso inteiro.
    pub index: usize,
    pub total: usize,
    pub previous: Option<LessonRef>,
    pub next: Option<LessonRef>,
    /// Materiais do módulo imediato (vazio quando a aula está direto no curso).
    pub module_materials: Vec<MaterialView>,
    pub module_groups: Vec<MaterialGroupView>,
    pub course_materials: Vec<MaterialView>,
    pub course_groups: Vec<MaterialGroupView>,
}

/// Uma aula na ordem linear do curso, com o caminho de módulos até ela.
struct Flat<'a> {
    lesson: &'a LessonView,
    path: Vec<&'a ModuleView>,
    siblings: &'a [LessonView],
}

/// Ordem da página do curso: aulas soltas do curso; depois, para cada módulo, suas aulas e
/// em seguida seus submódulos (recursivo).
fn flatten<'a>(lessons: &'a [LessonView], modules: &'a [ModuleView]) -> Vec<Flat<'a>> {
    fn module<'a>(m: &'a ModuleView, path: &mut Vec<&'a ModuleView>, out: &mut Vec<Flat<'a>>) {
        path.push(m);
        for l in &m.lessons {
            out.push(Flat { lesson: l, path: path.clone(), siblings: &m.lessons });
        }
        for s in &m.modules {
            module(s, path, out);
        }
        path.pop();
    }
    let mut out: Vec<Flat<'a>> = lessons.iter().map(|l| Flat { lesson: l, path: vec![], siblings: lessons }).collect();
    let mut path = Vec::new();
    for m in modules {
        module(m, &mut path, &mut out);
    }
    out
}

fn lesson_ref(f: &Flat<'_>) -> LessonRef {
    LessonRef {
        drive_id: f.lesson.drive_id.clone(),
        title: f.lesson.title.clone(),
        number: f.lesson.number.clone(),
        module_title: f.path.last().map(|m| m.title.clone()),
    }
}

impl Store {
    /// Contexto de exibição de uma aula de um curso visível. None se o curso não existir/estiver
    /// oculto ou se a aula não pertencer (visivelmente) a esse curso.
    pub fn lesson_context(&self, root_id: i64, course_id: &str, lesson_id: &str) -> Result<Option<LessonContext>> {
        let Some(d) = self.catalog_course(root_id, course_id)? else { return Ok(None) };
        let flat = flatten(&d.lessons, &d.modules);
        let Some(i) = flat.iter().position(|f| f.lesson.drive_id == lesson_id) else { return Ok(None) };
        let f = &flat[i];
        let imm = f.path.last();
        Ok(Some(LessonContext {
            course: d.course.clone(),
            lesson: f.lesson.clone(),
            modules: f
                .path
                .iter()
                .map(|m| ModuleRef { drive_id: m.drive_id.clone(), title: m.title.clone(), number: m.number.clone() })
                .collect(),
            siblings: f.siblings.to_vec(),
            index: i + 1,
            total: flat.len(),
            previous: i.checked_sub(1).map(|j| lesson_ref(&flat[j])),
            next: flat.get(i + 1).map(lesson_ref),
            module_materials: imm.map(|m| m.materials.clone()).unwrap_or_default(),
            module_groups: imm.map(|m| m.groups.clone()).unwrap_or_default(),
            course_materials: d.materials.clone(),
            course_groups: d.groups.clone(),
        }))
    }

    /// Marca de geração do catálogo da raiz: (última sincronização concluída, última
    /// classificação concluída). Muda sempre que o conjunto de aulas pode ter mudado.
    pub fn catalog_generation(&self, root_id: i64) -> Result<(Option<i64>, Option<i64>)> {
        let c = self.conn();
        let sync: Option<i64> =
            c.query_row("SELECT MAX(id) FROM sync_runs WHERE root_id = ?1 AND status = 'success'", [root_id], |r| r.get(0))?;
        let class: Option<i64> =
            c.query_row("SELECT MAX(id) FROM classification_runs WHERE root_id = ?1 AND status = 'success'", [root_id], |r| r.get(0))?;
        Ok((sync, class))
    }

    /// Lista de permissão do proxy: id do vídeo → metadados locais, só para aulas visíveis
    /// da raiz. Itens removidos, ocultos, pendentes ou de outra raiz nunca entram.
    pub fn playable_lessons(&self, root_id: i64) -> Result<HashMap<String, PlayableMedia>> {
        let tree = self.catalog_tree(root_id)?;
        let mut course_of: HashMap<String, String> = HashMap::new();
        for c in tree.visible_courses() {
            let (lessons, _, _, modules) = tree.contents(&c.drive_id);
            for f in flatten(&lessons, &modules) {
                course_of.insert(f.lesson.drive_id.clone(), c.drive_id.clone());
            }
        }
        let c = self.conn();
        let mut st = c.prepare(
            "SELECT drive_id, size, md5, head_revision_id, modified_time, extension, mime_type, duration_ms
               FROM drive_items
              WHERE root_id = ?1 AND kind = 'video' AND deleted_at IS NULL",
        )?;
        let rows = st.query_map([root_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, Option<i64>>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, Option<String>>(4)?,
                r.get::<_, Option<String>>(5)?,
                r.get::<_, String>(6)?,
                r.get::<_, Option<i64>>(7)?,
            ))
        })?;
        let mut out = HashMap::new();
        for row in rows {
            let (id, size, md5, head_revision_id, modified_time, extension, mime_type, duration_ms) = row?;
            if let Some(course_id) = course_of.remove(&id) {
                out.insert(id, PlayableMedia { course_id, size, md5, head_revision_id, modified_time, extension, mime_type, duration_ms });
            }
        }
        Ok(out)
    }
}
