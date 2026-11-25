//! Lista de pendências de revisão (Etapa 3.5) com fixtures fictícias.

use estudos_catalog::{Override, OverrideField, Role};
use estudos_store::{CatalogItem, CommitRequest, Store, Trigger, PENDING_CATEGORIES};
use std::collections::HashMap;

fn it(id: &str, parent: Option<&str>, name: &str, kind: &str) -> CatalogItem {
    let mime = match kind {
        "folder" => "application/vnd.google-apps.folder",
        "video" => "video/mp4",
        "pdf" => "application/pdf",
        "shortcut" => "application/vnd.google-apps.shortcut",
        "text" => "text/plain",
        _ => "application/octet-stream",
    };
    CatalogItem {
        drive_id: id.into(),
        parent_drive_id: parent.map(Into::into),
        name: name.into(),
        mime_type: mime.into(),
        kind: kind.into(),
        size: if kind == "folder" { None } else { Some(1000) },
        md5: None,
        modified_time: None,
        head_revision_id: None,
        extension: None,
        duration_ms: if kind == "video" { Some(60_000) } else { None },
        width: None,
        height: None,
        can_download: Some(true),
        shortcut_target_id: None,
    }
}

fn library() -> Vec<CatalogItem> {
    vec![
        it("R", None, "Biblioteca Polar", "folder"),
        it("C1", Some("R"), "01 - Curso Vela", "folder"),
        it("M1", Some("C1"), "Mod 01 - Primeiro", "folder"),
        it("V11", Some("M1"), "1.1 - Aula regular.mp4", "video"),
        it("V14a", Some("M1"), "1.4 - Parte A.mp4", "video"),
        it("V14b", Some("M1"), "1.4 - Parte B.mp4", "video"),
        it("AMB", Some("M1"), "1.4 - notas.pdf", "pdf"), // material ambíguo
        it("BIN", Some("M1"), "dados.bin", "other"),      // desconhecido
        it("LNK", Some("M1"), "atalho", "shortcut"),      // desconhecido
        it("M2", Some("C1"), "Mod 02 - Segundo", "folder"),
        it("V31", Some("M2"), "3.1 - Fora do lugar.mp4", "video"), // numeração incompatível
        it("EXT", Some("C1"), "Extras", "folder"),                 // pasta não reconhecida
        it("BON", Some("EXT"), "bonus.pdf", "pdf"),                // material sem pai claro
        it("RAS", Some("C1"), "Rascunhos", "folder"),              // vazia
        it("AUX", Some("R"), "pasta auxiliar", "folder"),          // sem mídia
        it("TXT", Some("AUX"), "notas.txt", "text"),
        it("SOLTO", Some("R"), "video-solto.mp4", "video"),        // fora de curso
    ]
}

fn sync(s: &Store, root: i64, items: Vec<CatalogItem>) -> i64 {
    let run = s.begin_run(root, "full").unwrap();
    let map: HashMap<String, CatalogItem> = items.into_iter().map(|i| (i.drive_id.clone(), i)).collect();
    s.commit_sync(
        &CommitRequest { root_id: root, run_id: run, effective_mode: "full", new_token: "t", changes_seen: 0, requests: 1, note: None, root_name: "Biblioteca Polar" },
        &map,
    )
    .unwrap();
    run
}

fn setup() -> (Store, i64) {
    let s = Store::open_in_memory().unwrap();
    let root = s.set_active_root("R", "Biblioteca Polar").unwrap().id;
    let run = sync(&s, root, library());
    s.classify_root(root, Trigger::AfterSync, Some(run)).unwrap();
    (s, root)
}

#[test]
fn lists_and_groups_pending_by_existing_reason_codes() {
    let (s, root) = setup();
    let p = s.catalog_pending(root).unwrap();
    let by_cat = |c: &str| p.iter().filter(|x| x.category == c).map(|x| x.drive_id.as_str()).collect::<Vec<_>>();
    assert_eq!(by_cat("unknown"), ["LNK", "BIN"], "ordem natural pelo nome original");
    assert_eq!(by_cat("empty_or_aux"), ["AUX", "RAS"]);
    assert_eq!(by_cat("material"), ["BON", "AMB", "TXT"], "ordem pela localização, depois pelo nome");
    assert_eq!(by_cat("structure"), ["SOLTO", "EXT"]);
    assert_eq!(by_cat("numbering"), ["V31"]);
    assert_eq!(p.len(), 10);
    assert!(p.iter().all(|x| PENDING_CATEGORIES.contains(&x.category.as_str())), "nenhuma categoria inventada");
    assert!(p.iter().all(|x| x.band == "low"), "pendente sempre tem confiança baixa");
    // categorias aparecem na ordem de prioridade fixa
    let order: Vec<&str> = p.iter().map(|x| x.category.as_str()).collect();
    let mut dedup = order.clone();
    dedup.dedup();
    assert_eq!(dedup, PENDING_CATEGORIES);
}

#[test]
fn location_and_open_folder() {
    let (s, root) = setup();
    let p = s.catalog_pending(root).unwrap();
    let get = |id: &str| p.iter().find(|x| x.drive_id == id).unwrap();
    let bin = get("BIN");
    assert_eq!(bin.location, ["Biblioteca Polar", "01 - Curso Vela", "Mod 01 - Primeiro"]);
    assert_eq!((bin.kind.as_str(), bin.open_folder_id.as_deref(), bin.original_name.as_str()), ("other", Some("M1"), "dados.bin"));
    assert!(bin.reasons.contains(&"UNKNOWN_EXTENSION".to_string()));
    let aux = get("AUX");
    assert_eq!((aux.location.as_slice(), aux.open_folder_id.as_deref()), (&["Biblioteca Polar".to_string()][..], Some("AUX")), "pasta abre a si mesma");
    let v31 = get("V31");
    assert_eq!((v31.role.as_str(), v31.title.as_str()), ("lesson", "Fora do lugar"));
    assert!(v31.reasons.contains(&"NUMBER_PREFIX_MISMATCH".to_string()));
    let solto = get("SOLTO");
    assert_eq!((solto.location.as_slice(), solto.open_folder_id.as_deref()), (&["Biblioteca Polar".to_string()][..], Some("R")));
}

#[test]
fn removed_items_are_not_listed_even_before_reclassification() {
    let (s, root) = setup();
    let items: Vec<_> = library().into_iter().filter(|i| i.drive_id != "BIN").collect();
    sync(&s, root, items); // sem reclassificar
    let p = s.catalog_pending(root).unwrap();
    assert!(p.iter().all(|x| x.drive_id != "BIN"));
    assert_eq!(p.len(), 9);
}

#[test]
fn overridden_items_leave_the_list_and_clean_library_is_empty() {
    let (s, root) = setup();
    s.set_override(root, &Override { drive_id: "AUX".into(), field: OverrideField::Role(Role::Ignored) }).unwrap();
    s.classify_root(root, Trigger::Manual, None).unwrap();
    assert!(s.catalog_pending(root).unwrap().iter().all(|x| x.drive_id != "AUX"), "corrigido manualmente não é pendente");

    let s = Store::open_in_memory().unwrap();
    let root = s.set_active_root("R", "Biblioteca Polar").unwrap().id;
    let run = sync(
        &s,
        root,
        vec![
            it("R", None, "Biblioteca Polar", "folder"),
            it("C", Some("R"), "01 - Curso Limpo", "folder"),
            it("M", Some("C"), "Mod 01 - Único", "folder"),
            it("V", Some("M"), "1.1 - Aula.mp4", "video"),
        ],
    );
    s.classify_root(root, Trigger::AfterSync, Some(run)).unwrap();
    assert!(s.catalog_pending(root).unwrap().is_empty(), "sem pendências artificiais");
}
