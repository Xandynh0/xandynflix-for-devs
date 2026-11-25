//! Consultas de navegação (Etapa 3.4) sobre um catálogo fictício classificado.

use estudos_store::{CatalogItem, CommitRequest, Store, Trigger};
use std::collections::HashMap;

fn it(id: &str, parent: Option<&str>, name: &str, kind: &str, dur: Option<i64>) -> CatalogItem {
    let mime = match kind {
        "folder" => "application/vnd.google-apps.folder",
        "video" => "video/mp4",
        "pdf" => "application/pdf",
        _ => "text/plain",
    };
    CatalogItem {
        drive_id: id.into(),
        parent_drive_id: parent.map(Into::into),
        name: name.into(),
        mime_type: mime.into(),
        kind: kind.into(),
        size: if kind == "folder" { None } else { Some(2_000_000) },
        md5: None,
        modified_time: None,
        head_revision_id: None,
        extension: None,
        duration_ms: dur,
        width: None,
        height: None,
        can_download: Some(true),
        shortcut_target_id: None,
    }
}

const MIN: i64 = 60_000;

/// Biblioteca fictícia: cursos 2 e 10 (ordem numérica), materiais variados, pasta sem mídia.
fn library() -> Vec<CatalogItem> {
    vec![
        it("R", None, "Biblioteca Estelar", "folder", None),
        // curso 10 (vem depois do 2 na ordem numérica)
        it("C10", Some("R"), "10 - Curso Cassiopeia (6h)", "folder", None),
        it("M10a", Some("C10"), "Mod 01 - Constelações", "folder", None),
        it("V10a1", Some("M10a"), "1.1 - Mapa do céu.mp4", "video", Some(10 * MIN)),
        // curso 2
        it("C2", Some("R"), "02 - Curso Ápice", "folder", None),
        it("M2b", Some("C2"), "Mod 02 - Segunda órbita", "folder", None),
        it("V2b1", Some("M2b"), "2.1 - Retorno.mp4", "video", Some(5 * MIN)),
        it("M2a", Some("C2"), "Mod 01 - Primeira órbita", "folder", None),
        it("V2a10", Some("M2a"), "1.10 - Pouso final.mp4", "video", Some(7 * MIN)),
        it("V2a2", Some("M2a"), "1.2 - Desafio da gravidade.mp4", "video", None), // sem duração
        it("P2a2", Some("M2a"), "1.2 - Desafio da gravidade.pdf", "pdf", None), // anexo por nome-base
        it("V2a3", Some("M2a"), "1.3 - Projeto prático da sonda.mp4", "video", Some(3 * MIN)),
        it("Pres", Some("M2a"), "resumo do módulo.pdf", "pdf", None), // material do módulo
        it("Vx1", Some("M2a"), "1.4 - Parte A.mp4", "video", Some(MIN)),
        it("Vx2", Some("M2a"), "1.4 - Parte B.mp4", "video", Some(MIN)),
        it("Pamb", Some("M2a"), "1.4 - notas.pdf", "pdf", None), // ambíguo → pendente, não exibido
        it("G2", Some("C2"), "Materiais", "folder", None),
        it("PG", Some("G2"), "apostila estelar.pdf", "pdf", None),
        // pasta sem mídia (oculta)
        it("AUX", Some("R"), "pasta auxiliar", "folder", None),
        it("TXT", Some("AUX"), "notas soltas.txt", "text", None),
    ]
}

fn setup(items: Vec<CatalogItem>) -> (Store, i64) {
    let s = Store::open_in_memory().unwrap();
    let root = s.set_active_root("R", "Biblioteca Estelar").unwrap();
    let run = s.begin_run(root.id, "full").unwrap();
    let map: HashMap<String, CatalogItem> = items.into_iter().map(|i| (i.drive_id.clone(), i)).collect();
    s.commit_sync(
        &CommitRequest { root_id: root.id, run_id: run, effective_mode: "full", new_token: "t", changes_seen: 0, requests: 1, note: None, root_name: "Biblioteca Estelar" },
        &map,
    )
    .unwrap();
    s.classify_root(root.id, Trigger::AfterSync, Some(run)).unwrap();
    (s, root.id)
}

#[test]
fn courses_list_numeric_order_counts_and_hidden_excluded() {
    let (s, root) = setup(library());
    let courses = s.catalog_courses(root).unwrap();
    assert_eq!(courses.iter().map(|c| c.title.as_str()).collect::<Vec<_>>(), ["Curso Ápice", "Curso Cassiopeia"], "2 antes de 10; pasta sem mídia fora");
    let c2 = &courses[0];
    assert_eq!((c2.number.as_deref(), c2.modules, c2.lessons), (Some("2"), 2, 6));
    assert_eq!(c2.duration_ms, (5 + 7 + 3 + 1 + 1) * MIN, "soma só das durações conhecidas");
    assert_eq!(c2.lessons_without_duration, 1);
    assert_eq!(c2.materials, 3, "anexo + material do módulo + apostila do grupo; o ambíguo não conta");
    assert_eq!(courses[1].declared_hours, Some(6.0));
}

#[test]
fn course_detail_orders_modules_and_lessons_and_shows_materials() {
    let (s, root) = setup(library());
    let d = s.catalog_course(root, "C2").unwrap().unwrap();
    assert_eq!(d.modules.iter().map(|m| m.title.as_str()).collect::<Vec<_>>(), ["Primeira órbita", "Segunda órbita"]);
    let m1 = &d.modules[0];
    let order: Vec<_> = m1.lessons.iter().map(|l| l.number.as_deref().unwrap()).collect();
    assert_eq!(order, ["1.2", "1.3", "1.4", "1.4", "1.10"], "ordem numérica, não alfabética");
    let desafio = &m1.lessons[0];
    assert_eq!(desafio.tags, ["challenge"]);
    assert_eq!(desafio.attachments.iter().map(|a| a.drive_id.as_str()).collect::<Vec<_>>(), ["P2a2"]);
    assert_eq!(m1.lessons[1].tags, ["project"], "\"projeto\" como 1ª palavra é marcador v2");
    assert_eq!(m1.materials.iter().map(|a| a.drive_id.as_str()).collect::<Vec<_>>(), ["Pres"]);
    assert!(!m1.materials.iter().any(|a| a.drive_id == "Pamb") && m1.lessons.iter().all(|l| l.attachments.iter().all(|a| a.drive_id != "Pamb")), "material ambíguo não é exibido nem anexado");
    assert_eq!((m1.lesson_count, m1.duration_ms), (5, (7 + 3 + 1 + 1) * MIN));
    assert_eq!(d.groups.len(), 1);
    assert_eq!((d.groups[0].title.as_str(), d.groups[0].materials.len()), ("Materiais", 1));
    assert!(s.catalog_course(root, "AUX").unwrap().is_none(), "pasta oculta não é curso");
    assert!(s.catalog_course(root, "V2b1").unwrap().is_none(), "aula não é curso");
}

#[test]
fn removed_items_disappear_even_before_reclassification() {
    let (s, root) = setup(library());
    // sincronização remove uma aula e um curso inteiro; ainda SEM reclassificar
    let items: Vec<_> = library().into_iter().filter(|i| !["V2a3", "C10", "M10a", "V10a1"].contains(&i.drive_id.as_str())).collect();
    let run = s.begin_run(root, "incremental").unwrap();
    let map: HashMap<String, CatalogItem> = items.into_iter().map(|i| (i.drive_id.clone(), i)).collect();
    s.commit_sync(
        &CommitRequest { root_id: root, run_id: run, effective_mode: "incremental", new_token: "t2", changes_seen: 4, requests: 1, note: None, root_name: "Biblioteca Estelar" },
        &map,
    )
    .unwrap();
    let courses = s.catalog_courses(root).unwrap();
    assert_eq!(courses.len(), 1, "curso removido não aparece");
    let d = s.catalog_course(root, "C2").unwrap().unwrap();
    assert!(d.modules[0].lessons.iter().all(|l| l.drive_id != "V2a3"), "aula removida não aparece");
    assert!(s.catalog_course(root, "C10").unwrap().is_none());
}

#[test]
fn empty_library_and_empty_course() {
    let (s, root) = setup(vec![it("R", None, "Biblioteca Estelar", "folder", None)]);
    assert!(s.catalog_courses(root).unwrap().is_empty());
    // curso com uma aula sem duração conhecida: duração 0 e a aula contada como "sem duração"
    let (s, root) = setup(vec![
        it("R", None, "Biblioteca Estelar", "folder", None),
        it("C", Some("R"), "01 - Curso Sem Aulas Visíveis", "folder", None),
        it("M", Some("C"), "Mod 01 - Único", "folder", None),
        it("V", Some("M"), "1.1 - Abertura.mp4", "video", None),
    ]);
    let c = &s.catalog_courses(root).unwrap()[0];
    assert_eq!((c.lessons, c.duration_ms, c.lessons_without_duration), (1, 0, 1));
}

#[test]
fn drive_browse_shows_original_structure_read_only() {
    let (s, root) = setup(library());
    let top = s.drive_browse(root, None).unwrap().unwrap();
    assert_eq!(top.folder.drive_id, "R");
    assert!(top.ancestors.is_empty());
    assert_eq!(top.entries.iter().map(|e| e.name.as_str()).collect::<Vec<_>>(), ["02 - Curso Ápice", "10 - Curso Cassiopeia (6h)", "pasta auxiliar"], "nomes originais, pastas primeiro, ordem natural");
    let m = s.drive_browse(root, Some("M2a")).unwrap().unwrap();
    assert_eq!(m.ancestors.iter().map(|a| a.drive_id.as_str()).collect::<Vec<_>>(), ["R", "C2"]);
    assert_eq!(m.entries.first().unwrap().name, "1.2 - Desafio da gravidade.mp4", "natural: 1.2 antes de 1.10");
    assert!(m.entries.iter().any(|e| e.name == "1.4 - notas.pdf"), "estrutura original mostra tudo, inclusive o ambíguo");
    assert!(s.drive_browse(root, Some("V2b1")).unwrap().is_none(), "arquivo não é pasta");
    assert!(s.drive_browse(root, Some("inexistente")).unwrap().is_none());
}
