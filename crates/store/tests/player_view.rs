//! Etapa 4.1 — contexto da aula (anterior/próxima) e lista de permissão do proxy, sobre um
//! catálogo fictício classificado.

use estudos_catalog::{Override, OverrideField};
use estudos_store::{CatalogItem, CommitRequest, Store, Trigger};
use std::collections::HashMap;

fn it(id: &str, parent: Option<&str>, name: &str, kind: &str) -> CatalogItem {
    let mime = match kind {
        "folder" => "application/vnd.google-apps.folder",
        "video" => "video/mp4",
        "pdf" => "application/pdf",
        _ => "text/plain",
    };
    let file = kind != "folder";
    CatalogItem {
        drive_id: id.into(),
        parent_drive_id: parent.map(Into::into),
        name: name.into(),
        mime_type: mime.into(),
        kind: kind.into(),
        size: file.then_some(3_000_000),
        md5: file.then(|| format!("md5-{id}")),
        modified_time: None,
        head_revision_id: file.then(|| format!("rev-{id}")),
        extension: (kind == "video").then(|| "mp4".into()),
        duration_ms: (kind == "video").then_some(60_000),
        width: None,
        height: None,
        can_download: Some(true),
        shortcut_target_id: None,
    }
}

/// Acervo fictício: curso com aula solta, módulo com submódulo e materiais; segundo curso;
/// pasta sem mídia (oculta).
fn library() -> Vec<CatalogItem> {
    vec![
        it("R", None, "Acervo Fictício", "folder"),
        it("C1", Some("R"), "01 - Curso Orvalho Lunar", "folder"),
        it("V0", Some("C1"), "0.1 - Abertura lunar.mp4", "video"),
        it("M1", Some("C1"), "Mod 01 - Externo Lunar", "folder"),
        it("V12", Some("M1"), "1.2 - Segundo passo lunar.mp4", "video"),
        it("V11", Some("M1"), "1.1 - Primeiro passo lunar.mp4", "video"),
        it("M1i", Some("M1"), "Mod 01 - Interno Lunar", "folder"),
        it("VN", Some("M1i"), "1.1 - Aula aninhada lunar.mp4", "video"),
        it("M2", Some("C1"), "Mod 02 - Final Lunar", "folder"),
        it("V21", Some("M2"), "2.1 - Último eclipse.mp4", "video"),
        it("P21", Some("M2"), "2.1 - Último eclipse.pdf", "pdf"),
        it("PM2", Some("M2"), "resumo lunar.pdf", "pdf"),
        it("C2", Some("R"), "02 - Curso Brisa Polar", "folder"),
        it("M21", Some("C2"), "Mod 01 - Gelo", "folder"),
        it("W11", Some("M21"), "1.1 - Gelo fino.mp4", "video"),
        it("AUX", Some("R"), "pasta auxiliar", "folder"),
        it("TXT", Some("AUX"), "notas soltas.txt", "text"),
    ]
}

fn commit(s: &Store, root: i64, items: Vec<CatalogItem>) -> i64 {
    let run = s.begin_run(root, "full").unwrap();
    let map: HashMap<String, CatalogItem> = items.into_iter().map(|i| (i.drive_id.clone(), i)).collect();
    s.commit_sync(
        &CommitRequest { root_id: root, run_id: run, effective_mode: "full", new_token: "t", changes_seen: 0, requests: 1, note: None, root_name: "Acervo Fictício" },
        &map,
    )
    .unwrap();
    run
}

fn setup() -> (Store, i64) {
    let s = Store::open_in_memory().unwrap();
    let root = s.set_active_root("R", "Acervo Fictício").unwrap();
    let run = commit(&s, root.id, library());
    s.classify_root(root.id, Trigger::AfterSync, Some(run)).unwrap();
    (s, root.id)
}

#[test]
fn lesson_order_crosses_root_lessons_modules_and_submodules() {
    let (s, root) = setup();
    let ids = ["V0", "V11", "V12", "VN", "V21"];
    for (i, id) in ids.iter().enumerate() {
        let c = s.lesson_context(root, "C1", id).unwrap().unwrap();
        assert_eq!((c.index, c.total), (i + 1, 5), "{id}");
        assert_eq!(c.previous.as_ref().map(|p| p.drive_id.as_str()), i.checked_sub(1).map(|j| ids[j]), "anterior de {id}");
        assert_eq!(c.next.as_ref().map(|p| p.drive_id.as_str()), ids.get(i + 1).copied(), "próxima de {id}");
    }
    // aula solta no curso: sem módulo; a próxima está no 1º módulo
    let first = s.lesson_context(root, "C1", "V0").unwrap().unwrap();
    assert!(first.modules.is_empty() && first.previous.is_none());
    assert_eq!(first.next.unwrap().module_title.as_deref(), Some("Externo Lunar"));
    // submódulo: caminho completo
    let nested = s.lesson_context(root, "C1", "VN").unwrap().unwrap();
    assert_eq!(nested.modules.iter().map(|m| m.title.as_str()).collect::<Vec<_>>(), ["Externo Lunar", "Interno Lunar"]);
    assert_eq!(nested.siblings.iter().map(|l| l.drive_id.as_str()).collect::<Vec<_>>(), ["VN"]);
    // travessia de módulo: VN (Mod 01/Interno) → V21 (Mod 02)
    assert_eq!(nested.next.unwrap().module_title.as_deref(), Some("Final Lunar"));
    // última aula: anexo, materiais do módulo, sem próxima
    let last = s.lesson_context(root, "C1", "V21").unwrap().unwrap();
    assert!(last.next.is_none());
    assert_eq!(last.lesson.attachments.iter().map(|a| a.drive_id.as_str()).collect::<Vec<_>>(), ["P21"]);
    assert_eq!(last.module_materials.iter().map(|a| a.drive_id.as_str()).collect::<Vec<_>>(), ["PM2"]);
    assert_eq!(last.course.title, "Curso Orvalho Lunar");
    // irmãs no módulo externo: ordem numérica
    let v11 = s.lesson_context(root, "C1", "V11").unwrap().unwrap();
    assert_eq!(v11.siblings.iter().map(|l| l.drive_id.as_str()).collect::<Vec<_>>(), ["V11", "V12"]);
}

#[test]
fn lesson_context_rejects_mismatched_course_and_non_lessons() {
    let (s, root) = setup();
    assert!(s.lesson_context(root, "C2", "V11").unwrap().is_none(), "aula de outro curso");
    assert!(s.lesson_context(root, "C1", "P21").unwrap().is_none(), "material não é aula");
    assert!(s.lesson_context(root, "C1", "M1").unwrap().is_none(), "módulo não é aula");
    assert!(s.lesson_context(root, "AUX", "TXT").unwrap().is_none(), "pasta oculta");
    let only = s.lesson_context(root, "C2", "W11").unwrap().unwrap();
    assert_eq!((only.index, only.total), (1, 1));
    assert!(only.previous.is_none() && only.next.is_none());
}

#[test]
fn playable_lessons_are_exactly_visible_lessons_with_local_versions() {
    let (s, root) = setup();
    let p = s.playable_lessons(root).unwrap();
    let mut ids: Vec<_> = p.keys().map(String::as_str).collect();
    ids.sort();
    assert_eq!(ids, ["V0", "V11", "V12", "V21", "VN", "W11"], "materiais, pastas e itens ocultos ficam fora");
    let v = &p["VN"];
    assert_eq!(v.course_id, "C1");
    assert_eq!((v.head_revision_id.as_deref(), v.md5.as_deref(), v.size), (Some("rev-VN"), Some("md5-VN"), Some(3_000_000)));
    assert_eq!(p["W11"].course_id, "C2");
}

#[test]
fn hidden_removed_and_other_roots_are_not_playable_and_generation_changes() {
    let (s, root) = setup();
    let g0 = s.catalog_generation(root).unwrap();
    // módulo oculto por correção manual: suas aulas saem da lista e da ordem
    s.set_override(root, &Override { drive_id: "M2".into(), field: OverrideField::Hidden(true) }).unwrap();
    s.classify_root(root, Trigger::Manual, None).unwrap();
    let g1 = s.catalog_generation(root).unwrap();
    assert_ne!(g0, g1, "nova classificação muda a geração");
    assert!(!s.playable_lessons(root).unwrap().contains_key("V21"));
    assert!(s.lesson_context(root, "C1", "VN").unwrap().unwrap().next.is_none(), "V21 oculta não é próxima");
    // removida pela sincronização (antes mesmo de reclassificar)
    let items: Vec<_> = library().into_iter().filter(|i| i.drive_id != "V12").collect();
    commit(&s, root, items);
    assert_ne!(s.catalog_generation(root).unwrap(), g1, "nova sincronização muda a geração");
    assert!(!s.playable_lessons(root).unwrap().contains_key("V12"));
    // outra raiz ativa: a lista da raiz antiga não serve para a nova
    let other = s.set_active_root("R2", "Outro acervo").unwrap();
    assert!(s.playable_lessons(other.id).unwrap().is_empty());
}
