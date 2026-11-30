//! Persistência da classificação (Etapa 3.2) com fixtures fictícias.

use estudos_catalog::{Override, OverrideField, Role};
use estudos_store::{CatalogItem, CommitRequest, Staleness, Store, Trigger};
use std::collections::HashMap;
use std::sync::Arc;

fn item(id: &str, parent: Option<&str>, name: &str, kind: &str) -> CatalogItem {
    CatalogItem {
        drive_id: id.into(),
        parent_drive_id: parent.map(Into::into),
        name: name.into(),
        mime_type: if kind == "folder" { "application/vnd.google-apps.folder".into() } else { "video/mp4".into() },
        kind: kind.into(),
        size: if kind == "folder" { None } else { Some(1_000) },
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

/// Biblioteca fictícia: 2 cursos, 3 módulos, 5 aulas, 1 pasta sem mídia com 1 arquivo.
fn library() -> Vec<CatalogItem> {
    vec![
        item("R", None, "Biblioteca de Testes", "folder"),
        item("C1", Some("R"), "01 - Curso Órion (4h)", "folder"),
        item("M11", Some("C1"), "Mod 01 - Partida", "folder"),
        item("V111", Some("M11"), "1.1 - Contagem regressiva.mp4", "video"),
        item("V112", Some("M11"), "1.10 - Órbita baixa.mp4", "video"),
        item("V113", Some("M11"), "1.2 - Ignição.mp4", "video"),
        item("M12", Some("C1"), "Mod 02 - Cruzeiro", "folder"),
        item("V121", Some("M12"), "2.1 - Navegação estelar.mp4", "video"),
        item("C2", Some("R"), "02 - Curso Vega", "folder"),
        item("M21", Some("C2"), "Mod 02.01 - Pouso", "folder"),
        item("V211", Some("M21"), "02.01.01 - Trem de pouso.mp4", "video"),
        item("AUX", Some("R"), "99 pasta auxiliar", "folder"),
        CatalogItem { mime_type: "text/plain".into(), ..item("TXT", Some("AUX"), "anotacoes.txt", "text") },
    ]
}

fn map(items: Vec<CatalogItem>) -> HashMap<String, CatalogItem> {
    items.into_iter().map(|i| (i.drive_id.clone(), i)).collect()
}

/// Simula uma sincronização confirmada com o conteúdo dado; devolve o id da execução.
fn sync(s: &Store, root_id: i64, items: Vec<CatalogItem>, token: &str) -> i64 {
    let run = s.begin_run(root_id, "incremental").unwrap();
    s.commit_sync(
        &CommitRequest { root_id, run_id: run, effective_mode: "incremental", new_token: token, changes_seen: 0, requests: 1, note: None, root_name: "Biblioteca de Testes" },
        &map(items),
    )
    .unwrap();
    run
}

fn setup() -> (Store, i64, i64) {
    let s = Store::open_in_memory().unwrap();
    let root = s.set_active_root("R", "Biblioteca de Testes").unwrap();
    let run = sync(&s, root.id, library(), "t1");
    (s, root.id, run)
}

fn node<'a>(nodes: &'a [estudos_store::CatalogNodeRow], id: &str) -> Option<&'a estudos_store::CatalogNodeRow> {
    nodes.iter().find(|n| n.drive_id == id)
}

#[test]
fn migration_v2_to_v3_preserves_data() {
    let dir = std::env::temp_dir().join(format!("estudos-v2v3-{}", rand::random::<u32>()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("app.db");
    {
        let (s, _) = Store::open_with_migrations(&path, &estudos_store::MIGRATIONS[..2]).unwrap();
        let root = s.set_active_root("R", "Biblioteca de Testes").unwrap();
        sync(&s, root.id, library(), "t1");
        s.set_setting("cache_limit_bytes", &5u64).unwrap();
        assert_eq!(s.schema_version().unwrap(), 2);
    }
    // Só até a v3: este teste cobre o salto v2 → v3 (o v3 → v4 está em tests/progress.rs).
    let (s, r) = Store::open_with_migrations(&path, &estudos_store::MIGRATIONS[..3]).unwrap();
    assert_eq!((r.from_version, r.to_version), (2, 3));
    assert!(r.backup.as_ref().unwrap().exists(), "backup antes de migrar");
    let root = s.active_root().unwrap().unwrap();
    assert_eq!(s.load_items(root.id).unwrap().len(), library().len(), "drive_items preservados");
    assert_eq!(s.get_setting::<u64>("cache_limit_bytes").unwrap(), Some(5));
    assert!(s.catalog_nodes(root.id).unwrap().is_empty());
    assert_eq!(s.classification_staleness(root.id).unwrap(), Staleness::NeverClassified);
    s.classify_root(root.id, Trigger::Startup, None).unwrap();
    assert_eq!(s.classification_staleness(root.id).unwrap(), Staleness::UpToDate);
    drop(s);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn persists_and_reads_catalog_and_is_idempotent() {
    let (s, root, sync_run) = setup();
    assert_eq!(s.classification_staleness(root).unwrap(), Staleness::NeverClassified);
    let o = s.classify_root(root, Trigger::AfterSync, Some(sync_run)).unwrap();
    assert_eq!((o.items, o.inserted, o.updated, o.deleted), (13, 13, 0, 0));
    assert_eq!((o.summary.courses, o.summary.modules, o.summary.lessons, o.summary.pending), (2, 3, 5, 2));
    let nodes = s.catalog_nodes(root).unwrap();
    assert_eq!(nodes.len(), 13);
    let c1 = node(&nodes, "C1").unwrap();
    assert_eq!((c1.role(), c1.title.as_str(), c1.declared_hours), (Some(Role::Course), "Curso Órion", Some(4.0)));
    // ordem numérica persistida: 1.1, 1.2, 1.10
    let mut m11: Vec<_> = nodes.iter().filter(|n| n.parent_drive_id.as_deref() == Some("M11")).collect();
    m11.sort_by_key(|n| n.position);
    assert_eq!(m11.iter().map(|n| n.number_path.as_deref().unwrap()).collect::<Vec<_>>(), ["1.1", "1.2", "1.10"]);
    let aux = node(&nodes, "AUX").unwrap();
    assert_eq!((aux.role.as_str(), aux.review.as_str(), aux.hidden), ("ignored", "pending", true));
    assert!(aux.reasons.contains("NO_MEDIA"));
    assert_eq!(s.classification_staleness(root).unwrap(), Staleness::UpToDate);

    // idempotência
    let o2 = s.classify_root(root, Trigger::Manual, None).unwrap();
    assert_eq!((o2.inserted, o2.updated, o2.deleted), (0, 0, 0));
    assert_eq!(s.catalog_nodes(root).unwrap(), nodes);
    let runs = s.classification_runs(root, 10).unwrap();
    assert_eq!(runs.len(), 2);
    assert!(runs.iter().all(|r| r.status == "success" && r.rules_version == estudos_catalog::RULES_VERSION as i64));
    // nomes originais intactos em drive_items
    assert_eq!(s.load_items(root).unwrap()["C1"].name, "01 - Curso Órion (4h)");
}

#[test]
fn overrides_apply_survive_removal_and_reapply_on_restore() {
    let (s, root, _) = setup();
    s.classify_root(root, Trigger::AfterSync, None).unwrap();
    let ov_title = Override { drive_id: "V112".into(), field: OverrideField::Title("Órbita (título corrigido)".into()) };
    let ov_pos = Override { drive_id: "V112".into(), field: OverrideField::Position(1) };
    let ov_hidden = Override { drive_id: "AUX".into(), field: OverrideField::Hidden(false) };
    for o in [&ov_title, &ov_pos, &ov_hidden] {
        s.set_override(root, o).unwrap();
    }
    assert!(matches!(s.classification_staleness(root).unwrap(), Staleness::Stale { ref reasons } if reasons.contains(&"overrides_changed".to_string())));
    let o = s.classify_root(root, Trigger::Manual, None).unwrap();
    assert_eq!((o.overrides_applied, o.overrides_orphaned, o.overrides_rejected), (3, 0, 0));
    let nodes = s.catalog_nodes(root).unwrap();
    let v = node(&nodes, "V112").unwrap();
    assert_eq!((v.title.as_str(), v.position, v.review.as_str()), ("Órbita (título corrigido)", 1, "overridden"));
    assert!(!node(&nodes, "AUX").unwrap().hidden);

    // item sai do Drive: some do catálogo, correção preservada (órfã)
    let without: Vec<_> = library().into_iter().filter(|i| i.drive_id != "V112").collect();
    let r2 = sync(&s, root, without, "t2");
    // mesmo antes de reclassificar, o item removido não aparece como ativo
    assert!(node(&s.catalog_nodes(root).unwrap(), "V112").is_none());
    assert!(matches!(s.classification_staleness(root).unwrap(), Staleness::Stale { .. }));
    let o = s.classify_root(root, Trigger::AfterSync, Some(r2)).unwrap();
    assert_eq!((o.overrides_orphaned, o.deleted), (2, 1));
    assert_eq!(s.overrides(root).unwrap().len(), 3, "correções nunca apagadas automaticamente");

    // item volta: correção reaplicada
    let r3 = sync(&s, root, library(), "t3");
    let o = s.classify_root(root, Trigger::AfterSync, Some(r3)).unwrap();
    assert_eq!((o.overrides_orphaned, o.inserted), (0, 1));
    let v = node(&s.catalog_nodes(root).unwrap(), "V112").cloned().unwrap();
    assert_eq!((v.title.as_str(), v.position), ("Órbita (título corrigido)", 1));

    // remoção explícita de correção também deixa o catálogo desatualizado
    assert!(s.remove_override(root, "AUX", "hidden").unwrap());
    assert!(matches!(s.classification_staleness(root).unwrap(), Staleness::Stale { .. }));
}

#[test]
fn rename_and_move_update_same_identity() {
    let (s, root, _) = setup();
    s.classify_root(root, Trigger::AfterSync, None).unwrap();
    let mut lib = library();
    let v = lib.iter_mut().find(|i| i.drive_id == "V121").unwrap();
    v.name = "1.3 - Navegação revisada.mp4".into();
    v.parent_drive_id = Some("M11".into());
    let r = sync(&s, root, lib, "t2");
    let o = s.classify_root(root, Trigger::AfterSync, Some(r)).unwrap();
    assert_eq!((o.inserted, o.deleted), (0, 0), "mesma identidade, sem duplicar");
    let nodes = s.catalog_nodes(root).unwrap();
    assert_eq!(nodes.len(), 13);
    let v = node(&nodes, "V121").unwrap();
    assert_eq!((v.title.as_str(), v.parent_drive_id.as_deref()), ("Navegação revisada", Some("M11")));
}

#[test]
fn persistence_failure_rolls_back_and_keeps_previous_catalog() {
    let (s, root, _) = setup();
    s.classify_root(root, Trigger::AfterSync, None).unwrap();
    let before = s.catalog_nodes(root).unwrap();
    // Nova sincronização com mudanças + gatilho que faz a gravação do catálogo falhar no meio.
    let mut lib = library();
    lib.retain(|i| i.drive_id != "V111");
    lib.iter_mut().find(|i| i.drive_id == "C2").unwrap().name = "02 - Curso Vega Renomeado".into();
    let r = sync(&s, root, lib, "t2");
    s.execute_batch_for_tests(
        "CREATE TRIGGER falha_teste BEFORE UPDATE ON catalog_nodes WHEN NEW.title LIKE '%Renomeado%'
         BEGIN SELECT RAISE(ABORT, 'falha simulada de persistência'); END;",
    )
    .unwrap();
    let err = s.classify_root(root, Trigger::AfterSync, Some(r)).unwrap_err();
    assert!(err.to_string().contains("falha simulada"));
    // rollback: nem a remoção de V111 (feita antes da falha na mesma transação) ficou gravada
    let raw_count = {
        let nodes_all = s.catalog_nodes(root).unwrap();
        nodes_all.len()
    };
    assert_eq!(raw_count, before.len() - 1, "V111 só some da leitura porque o item foi removido do Drive");
    let still: Vec<_> = before.iter().filter(|n| n.drive_id != "V111").cloned().collect();
    assert_eq!(s.catalog_nodes(root).unwrap(), still, "catálogo anterior intacto");
    let runs = s.classification_runs(root, 1).unwrap();
    assert_eq!((runs[0].status.as_str(), runs[0].error_code.as_deref()), ("failed", Some("database")));
    assert!(matches!(s.classification_staleness(root).unwrap(), Staleness::Stale { .. }), "segue pendente para nova tentativa");
    // a sincronização continua confirmada
    assert_eq!(s.recent_runs(root, 1).unwrap()[0].status, "success");
    // corrigido o problema, a nova tentativa funciona sem duplicar
    s.execute_batch_for_tests("DROP TRIGGER falha_teste;").unwrap();
    let o = s.classify_root(root, Trigger::Manual, None).unwrap();
    // deleted = 1 prova que a linha de V111 ainda existia (o rollback desfez a remoção);
    // updated = 3: curso renomeado + 2 aulas que subiram de posição após a saída de V111.
    assert_eq!((o.updated, o.deleted), (3, 1));
    assert_eq!(s.catalog_nodes(root).unwrap().len(), 12);
    assert_eq!(s.classification_staleness(root).unwrap(), Staleness::UpToDate);
}

#[test]
fn interrupted_run_is_detected_and_retried() {
    let (s, root, _) = setup();
    // simula app fechado no meio de uma classificação (execução ficou "running", nada confirmado)
    s.execute_batch_for_tests(&format!(
        "INSERT INTO classification_runs (root_id, trigger, rules_version, status) VALUES ({root}, 'after_sync', 1, 'running');"
    ))
    .unwrap();
    assert_eq!(s.mark_interrupted_classifications().unwrap(), 1);
    assert_eq!(s.classification_runs(root, 1).unwrap()[0].status, "interrupted");
    assert!(s.classification_staleness(root).unwrap().needs_run());
    s.classify_root(root, Trigger::Startup, None).unwrap();
    s.classify_root(root, Trigger::Startup, None).unwrap();
    assert_eq!(s.catalog_nodes(root).unwrap().len(), 13, "nova tentativa sem duplicar");
    assert_eq!(s.classification_staleness(root).unwrap(), Staleness::UpToDate);
}

#[test]
fn rules_version_change_marks_stale() {
    let (s, root, _) = setup();
    s.classify_root(root, Trigger::AfterSync, None).unwrap();
    s.execute_batch_for_tests("UPDATE classification_state SET rules_version = 0;").unwrap();
    match s.classification_staleness(root).unwrap() {
        Staleness::Stale { reasons } => assert!(reasons[0].starts_with("rules_version 0")),
        other => panic!("esperava Stale, veio {other:?}"),
    }
}

#[test]
fn concurrent_classifications_are_serialized() {
    let (s, root, _) = setup();
    let s = Arc::new(s);
    let handles: Vec<_> = (0..4)
        .map(|_| {
            let s = s.clone();
            std::thread::spawn(move || s.classify_root(root, Trigger::Manual, None).unwrap())
        })
        .collect();
    let outcomes: Vec<_> = handles.into_iter().map(|h| h.join().unwrap()).collect();
    assert_eq!(outcomes.iter().map(|o| o.inserted).sum::<usize>(), 13, "só a primeira insere");
    assert_eq!(s.catalog_nodes(root).unwrap().len(), 13);
    assert!(s.classification_runs(root, 10).unwrap().iter().all(|r| r.status == "success"));
}

#[test]
fn nothing_to_classify_without_sync() {
    let s = Store::open_in_memory().unwrap();
    let root = s.set_active_root("R", "Biblioteca de Testes").unwrap();
    assert_eq!(s.classification_staleness(root.id).unwrap(), Staleness::NothingToClassify);
}
