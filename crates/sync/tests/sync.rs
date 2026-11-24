mod common;

use common::{as_expected, Fault, FakeDrive, MY_DRIVE};
use estudos_core::auth::TokenProvider;
use estudos_core::drive::DriveClient;
use estudos_store::{Root, Store};
use estudos_sync::{Mode, Phase, Progress, RunOutcome, SyncError, Syncer};
use rand::rngs::StdRng;
use rand::{Rng, SeedableRng};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

struct Env {
    fake: FakeDrive,
    store: Arc<Store>,
    syncer: Syncer,
    root: Root,
    lib: String,
    outside: String,
}

/// Meu Drive: "Biblioteca" (3 cursos × 3 módulos × 4 vídeos, extras) e "Fora" (outra pasta).
async fn env() -> Env {
    let fake = FakeDrive::start().await;
    let (lib, outside) = fake.with(|s| {
        let lib = s.add_folder(MY_DRIVE, "Biblioteca");
        let outside = s.add_folder(MY_DRIVE, "Fora");
        for c in 1..=3 {
            let course = s.add_folder(&lib, &format!("{c:02} - Curso {c}"));
            for m in 1..=3 {
                let module = s.add_folder(&course, &format!("Mod {m:02}"));
                for a in 1..=4 {
                    s.add_video(&module, &format!("{m}.{a} - Aula.mp4"), 1_000_000 * (c * 10 + a) as u64);
                }
            }
        }
        let extra = s.add_folder(&lib, "50 cursos");
        s.add(&extra, "lista.txt", "text/plain", Some(500));
        s.add_folder(&lib, "Vazia");
        s.add_shortcut(&lib, "Atalho para Fora", &outside);
        let o1 = s.add_folder(&outside, "Curso externo");
        s.add_video(&o1, "externo.mp4", 42);
        (lib, outside)
    });
    let drive = DriveClient::with_api_base(TokenProvider::fixed_for_test("test-token"), &fake.base);
    let store = Arc::new(Store::open_in_memory().unwrap());
    let root = store.set_active_root(&lib, "Biblioteca").unwrap();
    let syncer = Syncer::new(drive, store.clone());
    Env { fake, store, syncer, root, lib, outside }
}

async fn run(e: &Env, mode: Mode) -> Result<RunOutcome, SyncError> {
    let (tx, _rx) = watch::channel(Progress::default());
    e.syncer.run(&e.root, mode, CancellationToken::new(), tx).await
}

fn assert_matches_drive(e: &Env) {
    let expected = e.fake.with(|s| s.expected(&e.lib));
    let got = as_expected(&e.store.load_items(e.root.id).unwrap());
    if expected != got {
        let missing: Vec<_> = expected.keys().filter(|k| !got.contains_key(*k)).collect();
        let extra: Vec<_> = got.keys().filter(|k| !expected.contains_key(*k)).collect();
        let differ: Vec<_> = expected.iter().filter(|(k, v)| got.get(*k).is_some_and(|g| g != *v)).map(|(k, _)| k).collect();
        panic!("catálogo ≠ Drive. faltando: {missing:?} sobrando: {extra:?} diferentes: {differ:?}");
    }
}

fn token(e: &Env) -> Option<String> {
    e.store.sync_state(e.root.id).unwrap().changes_token
}

#[tokio::test]
async fn full_sync_matches_tree_with_pagination_and_progress() {
    let e = env().await;
    e.fake.with(|s| s.page_cap = 3); // força muitas páginas
    let (tx, rx) = watch::channel(Progress::default());
    let out = e.syncer.run(&e.root, Mode::Full, CancellationToken::new(), tx).await.unwrap();
    assert_matches_drive(&e);
    assert_eq!(out.effective_mode, Mode::Full);
    // 1 raiz + 3 cursos + 9 módulos + 36 vídeos + "50 cursos" + txt + "Vazia" + atalho
    assert_eq!(out.stats.added, 1 + 3 + 9 + 36 + 1 + 1 + 1 + 1);
    assert_eq!((out.totals.videos, out.totals.folders), (36, 3 + 9 + 2));
    let items = e.store.load_items(e.root.id).unwrap();
    let sc = items.values().find(|i| i.kind == "shortcut").unwrap();
    assert_eq!(sc.shortcut_target_id.as_deref(), Some(e.outside.as_str()));
    assert!(!items.values().any(|i| i.name == "externo.mp4"), "atalho não é seguido");
    let p = rx.borrow().clone();
    assert!(p.items_found >= 52 && p.videos_found == 36 && p.requests > 10, "{p:?}");
    assert_eq!(p.phase, Phase::Committing);
    let v = items.values().find(|i| i.kind == "video").unwrap();
    assert!(v.duration_ms.is_some() && v.md5.is_some() && v.head_revision_id.is_some());
    let top = e.store.top_level_folders_with_videos(e.root.id).unwrap();
    assert_eq!(top.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(), ["01 - Curso 1", "02 - Curso 2", "03 - Curso 3"]);
    assert!(token(&e).is_some());
}

#[tokio::test]
async fn resync_is_idempotent() {
    let e = env().await;
    run(&e, Mode::Full).await.unwrap();
    let total = e.store.item_count_including_deleted(e.root.id).unwrap();
    let again = run(&e, Mode::Full).await.unwrap();
    let inc = run(&e, Mode::Incremental).await.unwrap();
    for o in [&again, &inc] {
        let s = o.stats;
        assert_eq!((s.added, s.updated, s.moved, s.removed, s.restored), (0, 0, 0, 0, 0));
    }
    assert_eq!(inc.effective_mode, Mode::Incremental);
    assert_eq!(inc.changes_seen, 0);
    assert_eq!(e.store.item_count_including_deleted(e.root.id).unwrap(), total, "sem duplicatas");
}

#[tokio::test]
async fn incremental_detects_rename_move_add_modify_trash_delete() {
    let e = env().await;
    run(&e, Mode::Full).await.unwrap();
    let ids = e.store.load_items(e.root.id).unwrap();
    let vid = |n: &str| ids.values().filter(|i| i.name == n).map(|i| i.drive_id.clone()).collect::<Vec<_>>();
    let mod_ids: Vec<String> = ids.values().filter(|i| i.name == "Mod 01").map(|i| i.drive_id.clone()).collect();
    let v11 = vid("1.1 - Aula.mp4");
    e.fake.with(|s| {
        s.rename(&v11[0], "1.1 - Renomeada.mp4");
        // destino diferente do módulo atual do vídeo
        let cur = ids[&v11[1]].parent_drive_id.clone().unwrap();
        let dest = mod_ids.iter().find(|m| **m != cur).unwrap();
        s.move_to(&v11[1], dest);
        s.add_video(&mod_ids[2], "1.9 - Nova.mp4", 77);
        s.modify(&v11[2], 999);
        let v12 = vid("1.2 - Aula.mp4");
        s.trash(&v12[0]);
        s.delete(&v12[1]);
    });
    let o = run(&e, Mode::Incremental).await.unwrap();
    assert_eq!(o.effective_mode, Mode::Incremental);
    let s = o.stats;
    assert_eq!((s.added, s.updated, s.moved, s.removed), (1, 2, 1, 2), "{s:?}");
    assert_matches_drive(&e);
}

#[tokio::test]
async fn folders_moving_in_and_out_carry_their_subtree() {
    let e = env().await;
    run(&e, Mode::Full).await.unwrap();
    let course1 = e.store.load_items(e.root.id).unwrap().values().find(|i| i.name == "01 - Curso 1").unwrap().drive_id.clone();
    // pasta de fora (com subárvore) entra; Curso 1 sai. Descendentes não geram mudanças.
    let external = e.fake.with(|s| s.files.values().find(|f| f.name == "Curso externo").unwrap().id.clone());
    e.fake.with(|s| {
        s.move_to(&external, &e.lib);
        s.move_to(&course1, &e.outside);
    });
    let o = run(&e, Mode::Incremental).await.unwrap();
    assert_eq!(o.stats.added, 2, "pasta externa + seu vídeo");
    assert_eq!(o.stats.removed, 1 + 3 + 12, "Curso 1 inteiro");
    assert_matches_drive(&e);
    // e volta
    e.fake.with(|s| s.move_to(&course1, &e.lib));
    let o = run(&e, Mode::Incremental).await.unwrap();
    assert_eq!(o.stats.restored, 16);
    assert_matches_drive(&e);
}

#[tokio::test]
async fn trash_and_restore_folder_with_and_without_descendant_changes() {
    for cascade in [false, true] {
        let e = env().await;
        e.fake.with(|s| s.cascade_trash_changes = cascade);
        run(&e, Mode::Full).await.unwrap();
        let c2 = e.store.load_items(e.root.id).unwrap().values().find(|i| i.name == "02 - Curso 2").unwrap().drive_id.clone();
        e.fake.with(|s| s.trash(&c2));
        let o = run(&e, Mode::Incremental).await.unwrap();
        assert_eq!(o.stats.removed, 16, "cascade={cascade}");
        assert_matches_drive(&e);
        e.fake.with(|s| s.untrash(&c2));
        let o = run(&e, Mode::Incremental).await.unwrap();
        assert_eq!(o.stats.restored, 16, "cascade={cascade}");
        assert_matches_drive(&e);
    }
}

#[tokio::test]
async fn changes_during_full_scan_are_captured() {
    let e = env().await;
    let ids = e.fake.with(|s| {
        let find = |n: &str| s.files.values().find(|f| f.name == n).unwrap().id.clone();
        (find("01 - Curso 1"), find("03 - Curso 3"), find("Curso externo"))
    });
    let lib = e.lib.clone();
    let outside = e.outside.clone();
    // Depois da 1ª listagem (raiz já lida), muda coisas já lidas e ainda não lidas.
    e.fake.with(move |s| {
        s.schedule_after_list_requests(1, move |s| {
            s.add_folder(&lib, "00 - Curso criado durante a varredura");
            s.rename(&ids.0, "01 - Curso 1 (renomeado)");
            s.move_to(&ids.1, &outside); // sai antes de ser varrido
            s.move_to(&ids.2, &lib); // entra com subárvore
            let anyvid = s.files.values().find(|f| f.name == "1.1 - Aula.mp4").unwrap().id.clone();
            s.delete(&anyvid);
        });
    });
    let o = run(&e, Mode::Full).await.unwrap();
    assert!(o.changes_seen >= 5, "{o:?}");
    assert_matches_drive(&e);
    // o marcador confirmado já inclui essas mudanças: nada pendente
    let inc = run(&e, Mode::Incremental).await.unwrap();
    assert_eq!(inc.changes_seen, 0);
    assert_matches_drive(&e);
}

#[tokio::test]
async fn transient_errors_are_recovered() {
    let e = env().await;
    e.fake.with(|s| {
        s.page_cap = 5;
        s.faults.extend([Fault::Status(429), Fault::Status(500), Fault::Drop, Fault::Status(401), Fault::Status(503)]);
    });
    run(&e, Mode::Full).await.unwrap();
    assert_matches_drive(&e);
    e.fake.with(|s| {
        let v = s.files.values().find(|f| f.name == "2.2 - Aula.mp4").unwrap().id.clone();
        s.rename(&v, "2.2 - Nova.mp4");
        s.faults.extend([Fault::Drop, Fault::Status(502)]);
    });
    run(&e, Mode::Incremental).await.unwrap();
    assert_matches_drive(&e);
}

#[tokio::test]
async fn permanent_failure_keeps_catalog_and_token() {
    let e = env().await;
    run(&e, Mode::Full).await.unwrap();
    let before = e.store.load_items(e.root.id).unwrap();
    let tok = token(&e);
    e.fake.with(|s| {
        let v = s.files.values().find(|f| f.name == "3.3 - Aula.mp4").unwrap().id.clone();
        s.rename(&v, "mudou");
        s.fail_always = Some(403);
    });
    for mode in [Mode::Incremental, Mode::Full] {
        let err = run(&e, mode).await.unwrap_err();
        assert_eq!(err.code(), "drive", "{err}");
        assert_eq!(e.store.load_items(e.root.id).unwrap(), before, "catálogo intacto ({mode:?})");
        assert_eq!(token(&e), tok, "marcador intacto ({mode:?})");
    }
    let runs = e.store.recent_runs(e.root.id, 10).unwrap();
    assert_eq!(runs.iter().filter(|r| r.status == "failed").count(), 2);
    // falha no meio de uma varredura completa (depois de algumas listagens)
    e.fake.with(|s| {
        s.fail_always = None;
        s.schedule_after_list_requests(s.list_requests + 3, |s| s.fail_always = Some(403));
    });
    assert!(run(&e, Mode::Full).await.is_err());
    assert_eq!(e.store.load_items(e.root.id).unwrap(), before);
    assert_eq!(token(&e), tok);
    // depois que o Drive volta, a incremental pega a mudança pendente (marcador não avançou)
    e.fake.with(|s| s.fail_always = None);
    let o = run(&e, Mode::Incremental).await.unwrap();
    assert_eq!(o.stats.updated, 1);
    assert_matches_drive(&e);
}

#[tokio::test]
async fn cancel_mid_sync_keeps_catalog_and_token() {
    let e = env().await;
    run(&e, Mode::Full).await.unwrap();
    let before = e.store.load_items(e.root.id).unwrap();
    let tok = token(&e);
    e.fake.with(|s| {
        s.delay_ms = 80;
        s.page_cap = 2;
        let v = s.files.values().find(|f| f.name == "3.4 - Aula.mp4").unwrap().id.clone();
        s.rename(&v, "mudou");
    });
    let cancel = CancellationToken::new();
    let (tx, _rx) = watch::channel(Progress::default());
    let c2 = cancel.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(250)).await;
        c2.cancel();
    });
    let t = std::time::Instant::now();
    let err = e.syncer.run(&e.root, Mode::Full, cancel, tx).await.unwrap_err();
    assert!(matches!(err, SyncError::Cancelled), "{err}");
    assert!(t.elapsed() < Duration::from_secs(2), "cancelamento deve ser rápido");
    assert_eq!(e.store.load_items(e.root.id).unwrap(), before);
    assert_eq!(token(&e), tok);
    assert_eq!(e.store.recent_runs(e.root.id, 1).unwrap()[0].status, "cancelled");
}

#[tokio::test]
async fn invalid_token_falls_back_to_full() {
    let e = env().await;
    run(&e, Mode::Full).await.unwrap();
    e.fake.with(|s| {
        let v = s.files.values().find(|f| f.name == "1.3 - Aula.mp4").unwrap().id.clone();
        s.rename(&v, "mudou");
        // o marcador salvo passa a ser recusado; marcadores novos continuam válidos
        s.reject_change_tokens_below = s.changes.len();
    });
    let o = run(&e, Mode::Incremental).await.unwrap();
    assert_eq!(o.effective_mode, Mode::Full);
    assert!(o.note.as_deref().unwrap_or("").contains("completa"));
    assert_matches_drive(&e);
}

#[tokio::test]
async fn root_trashed_marks_unavailable_and_keeps_catalog() {
    let e = env().await;
    run(&e, Mode::Full).await.unwrap();
    let before = e.store.load_items(e.root.id).unwrap();
    e.fake.with(|s| s.trash(&e.lib));
    let err = run(&e, Mode::Incremental).await.unwrap_err();
    assert_eq!(err.code(), "root_unavailable");
    assert!(!e.store.active_root().unwrap().unwrap().available);
    assert_eq!(e.store.load_items(e.root.id).unwrap(), before);
    let err = run(&e, Mode::Full).await.unwrap_err();
    assert_eq!(err.code(), "root_unavailable");
    e.fake.with(|s| s.untrash(&e.lib));
    run(&e, Mode::Incremental).await.unwrap();
    assert!(e.store.active_root().unwrap().unwrap().available);
    assert_matches_drive(&e);
}

/// Invariante: depois de operações aleatórias, a incremental produz exatamente o que
/// uma varredura completa do zero produziria.
#[tokio::test]
async fn random_operations_incremental_equals_fresh_full() {
    for seed in [7u64, 42, 2026] {
        let e = env().await;
        let mut rng = StdRng::seed_from_u64(seed);
        e.fake.with(|s| {
            s.page_cap = 7;
            s.cascade_trash_changes = seed % 2 == 0;
        });
        run(&e, Mode::Full).await.unwrap();
        for round in 0..25 {
            e.fake.with(|s| {
                for _ in 0..rng.gen_range(1..6) {
                    let alive: Vec<String> =
                        s.files.values().filter(|f| f.id != MY_DRIVE && f.id != e.lib && f.id != e.outside).map(|f| f.id.clone()).collect();
                    let folders: Vec<String> = s
                        .files
                        .values()
                        .filter(|f| f.mime == common::FOLDER && !f.trashed)
                        .map(|f| f.id.clone())
                        .collect();
                    if alive.is_empty() {
                        break;
                    }
                    let target = alive[rng.gen_range(0..alive.len())].clone();
                    match rng.gen_range(0..8) {
                        0 => {
                            let p = folders[rng.gen_range(0..folders.len())].clone();
                            if rng.gen_bool(0.5) {
                                s.add_folder(&p, &format!("nova {round}"));
                            } else {
                                s.add_video(&p, &format!("v{round}.mp4"), rng.gen_range(1..9_999));
                            }
                        }
                        1 => s.rename(&target, &format!("ren {round}")),
                        2 | 3 => {
                            // mover sem criar ciclo
                            let p = folders[rng.gen_range(0..folders.len())].clone();
                            if p != target && !s.descendants(&target).contains(&p) {
                                s.move_to(&target, &p);
                            }
                        }
                        4 => {
                            if !s.files[&target].trashed {
                                s.trash(&target)
                            }
                        }
                        5 => {
                            if s.files[&target].explicitly_trashed {
                                s.untrash(&target)
                            }
                        }
                        6 => s.delete(&target),
                        _ => {
                            if s.files[&target].size.is_some() {
                                s.modify(&target, rng.gen_range(1..9_999))
                            }
                        }
                    }
                }
            });
            run(&e, Mode::Incremental).await.unwrap_or_else(|err| panic!("seed {seed} rodada {round}: {err}"));
            assert_matches_drive(&e);
        }
        // catálogo incremental == varredura completa num banco novo
        let fresh_store = Arc::new(Store::open_in_memory().unwrap());
        let fresh_root = fresh_store.set_active_root(&e.lib, "Biblioteca").unwrap();
        let drive = DriveClient::with_api_base(TokenProvider::fixed_for_test("test-token"), &e.fake.base);
        let (tx, _rx) = watch::channel(Progress::default());
        Syncer::new(drive, fresh_store.clone()).run(&fresh_root, Mode::Full, CancellationToken::new(), tx).await.unwrap();
        assert_eq!(
            as_expected(&fresh_store.load_items(fresh_root.id).unwrap()),
            as_expected(&e.store.load_items(e.root.id).unwrap()),
            "seed {seed}"
        );
    }
}
