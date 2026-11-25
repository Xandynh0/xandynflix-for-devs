use estudos_store::{CatalogItem, CommitRequest, Store};
use std::collections::HashMap;

fn item(id: &str, parent: Option<&str>, name: &str, kind: &str, size: Option<i64>) -> CatalogItem {
    CatalogItem {
        drive_id: id.into(),
        parent_drive_id: parent.map(Into::into),
        name: name.into(),
        mime_type: if kind == "folder" { "application/vnd.google-apps.folder".into() } else { "video/mp4".into() },
        kind: kind.into(),
        size,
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

fn map(items: Vec<CatalogItem>) -> HashMap<String, CatalogItem> {
    items.into_iter().map(|i| (i.drive_id.clone(), i)).collect()
}

fn commit(s: &Store, root_id: i64, token: &str, desired: &HashMap<String, CatalogItem>) -> estudos_store::CommitStats {
    let run = s.begin_run(root_id, "full").unwrap();
    s.commit_sync(
        &CommitRequest { root_id, run_id: run, effective_mode: "full", new_token: token, changes_seen: 0, requests: 1, note: None, root_name: "Biblioteca" },
        desired,
    )
    .unwrap()
}

fn library() -> Vec<CatalogItem> {
    vec![
        item("R", None, "Biblioteca", "folder", None),
        item("C1", Some("R"), "02 - Curso B", "folder", None),
        item("C2", Some("R"), "10 - Curso C", "folder", None),
        item("X", Some("R"), "Sem vídeos", "folder", None),
        item("M1", Some("C1"), "Mod 01", "folder", None),
        item("V1", Some("M1"), "1.1 - Aula.mp4", "video", Some(100)),
        item("V2", Some("M1"), "1.2 - Aula.mp4", "video", Some(200)),
        item("V3", Some("C2"), "Aula.mp4", "video", Some(300)),
        item("T", Some("X"), "lista.txt", "text", Some(5)),
    ]
}

#[test]
fn commit_diff_tombstone_restore_and_totals() {
    let s = Store::open_in_memory().unwrap();
    let root = s.set_active_root("R", "Biblioteca").unwrap();
    let st = commit(&s, root.id, "t1", &map(library()));
    assert_eq!(st.added, 9);
    assert_eq!(s.sync_state(root.id).unwrap().changes_token.as_deref(), Some("t1"));

    // idempotente
    let st = commit(&s, root.id, "t2", &map(library()));
    assert_eq!((st.added, st.updated, st.moved, st.removed, st.restored), (0, 0, 0, 0, 0));

    // renomear, mover, remover
    let mut lib = library();
    lib.iter_mut().find(|i| i.drive_id == "V1").unwrap().name = "1.1 - Renomeada.mp4".into();
    lib.iter_mut().find(|i| i.drive_id == "V3").unwrap().parent_drive_id = Some("M1".into());
    lib.retain(|i| i.drive_id != "V2");
    let st = commit(&s, root.id, "t3", &map(lib.clone()));
    assert_eq!((st.updated, st.moved, st.removed), (1, 1, 1));
    assert_eq!(s.item_count_including_deleted(root.id).unwrap(), 9, "removido é preservado como marcação");
    assert!(!s.load_items(root.id).unwrap().contains_key("V2"));

    // volta → restaurado
    lib.push(item("V2", Some("M1"), "1.2 - Aula.mp4", "video", Some(200)));
    let st = commit(&s, root.id, "t4", &map(lib));
    assert_eq!(st.restored, 1);

    let t = s.totals(root.id).unwrap();
    assert_eq!((t.folders, t.files, t.videos, t.bytes), (4, 4, 3, 605));

    let top = s.top_level_folders_with_videos(root.id).unwrap();
    let names: Vec<_> = top.iter().map(|f| (f.name.as_str(), f.videos, f.bytes)).collect();
    // ordem natural; pasta sem vídeos e C2 (vídeo movido) ficam de fora
    assert_eq!(names, vec![("02 - Curso B", 3, 600)]);

    let runs = s.recent_runs(root.id, 10).unwrap();
    assert_eq!(runs.len(), 4);
    assert!(runs.iter().all(|r| r.status == "success"));
}

#[test]
fn commit_requires_running_run_and_failure_keeps_token() {
    let s = Store::open_in_memory().unwrap();
    let root = s.set_active_root("R", "Biblioteca").unwrap();
    commit(&s, root.id, "bom", &map(library()));

    let run = s.begin_run(root.id, "incremental").unwrap();
    s.finish_run_unsuccessful(run, "failed", Some("incremental"), Some("network"), Some("caiu"), 3).unwrap();
    // tentar confirmar uma execução já encerrada é recusado
    let err = s.commit_sync(
        &CommitRequest { root_id: root.id, run_id: run, effective_mode: "incremental", new_token: "ruim", changes_seen: 0, requests: 0, note: None, root_name: "x" },
        &HashMap::new(),
    );
    assert!(err.is_err());
    assert_eq!(s.sync_state(root.id).unwrap().changes_token.as_deref(), Some("bom"));
    assert_eq!(s.load_items(root.id).unwrap().len(), 9, "catálogo intacto");
    let r = s.run(run).unwrap().unwrap();
    assert_eq!((r.status.as_str(), r.error_code.as_deref()), ("failed", Some("network")));
}

#[test]
fn switching_root_preserves_and_reactivates_old_catalog() {
    let s = Store::open_in_memory().unwrap();
    let a = s.set_active_root("A", "Antiga").unwrap();
    commit(&s, a.id, "ta", &map(vec![item("A", None, "Antiga", "folder", None), item("v", Some("A"), "x.mp4", "video", Some(1))]));

    let b = s.set_active_root("B", "Nova").unwrap();
    assert_ne!(a.id, b.id);
    assert_eq!(s.active_root().unwrap().unwrap().drive_id, "B");
    let roots = s.roots().unwrap();
    assert!(!roots.iter().find(|r| r.drive_id == "A").unwrap().active);
    assert_eq!(s.load_items(a.id).unwrap().len(), 2, "catálogo antigo preservado");

    // o mesmo arquivo pode existir nas duas raízes (chave inclui a raiz)
    commit(&s, b.id, "tb", &map(vec![item("B", None, "Nova", "folder", None), item("v", Some("B"), "x.mp4", "video", Some(1))]));
    assert_eq!(s.load_items(a.id).unwrap().len(), 2);
    assert_eq!(s.load_items(b.id).unwrap().len(), 2);

    // reativar a antiga recupera tudo, inclusive o marcador
    let a2 = s.set_active_root("A", "Antiga").unwrap();
    assert_eq!(a2.id, a.id);
    assert_eq!(s.sync_state(a.id).unwrap().changes_token.as_deref(), Some("ta"));
    assert_eq!(s.roots().unwrap().iter().filter(|r| r.active).count(), 1);
}

#[test]
fn interrupted_runs_are_marked() {
    let s = Store::open_in_memory().unwrap();
    let root = s.set_active_root("R", "Biblioteca").unwrap();
    let run = s.begin_run(root.id, "full").unwrap();
    assert_eq!(s.mark_interrupted_runs().unwrap(), 1);
    assert_eq!(s.run(run).unwrap().unwrap().status, "interrupted");
    assert_eq!(s.sync_state(root.id).unwrap().changes_token, None);
}

#[test]
fn v1_database_upgrades_to_v2_with_backup() {
    let dir = std::env::temp_dir().join(format!("estudos-v1v2-{}", rand::random::<u32>()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("app.db");
    {
        let v1 = &estudos_store::MIGRATIONS[..1];
        let (s, _) = Store::open_with_migrations(&path, v1).unwrap();
        s.set_setting("cache_limit_bytes", &123u64).unwrap();
        assert_eq!(s.schema_version().unwrap(), 1);
    }
    let (s, r) = Store::open(&path).unwrap();
    assert_eq!((r.from_version, r.to_version), (1, estudos_store::latest_version()));
    assert!(r.backup.unwrap().exists());
    assert_eq!(s.get_setting::<u64>("cache_limit_bytes").unwrap(), Some(123));
    assert!(s.active_root().unwrap().is_none());
    // Fecha o banco antes de apagar (no Windows arquivos abertos não podem ser removidos).
    drop(s);
    std::fs::remove_dir_all(&dir).unwrap();
}
