//! Sincronização (motor real contra Drive simulado) seguida da classificação local.
//! Garante que a classificação usa só dados locais e que sua falha não afeta a sincronização.

mod common;

use common::{FakeDrive, MY_DRIVE};
use estudos_core::auth::TokenProvider;
use estudos_core::drive::DriveClient;
use estudos_store::{Staleness, Store, Trigger};
use estudos_sync::{Mode, Progress, Syncer};
use std::sync::Arc;
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

async fn setup() -> (FakeDrive, Arc<Store>, Syncer, estudos_store::Root, String) {
    let fake = FakeDrive::start().await;
    let (lib, module) = fake.with(|s| {
        let lib = s.add_folder(MY_DRIVE, "Biblioteca Orbital");
        let c = s.add_folder(&lib, "01 - Curso Andrômeda (3h)");
        let m = s.add_folder(&c, "Mod 01 - Lançamento");
        for a in [1, 2, 10] {
            s.add_video(&m, &format!("1.{a} - Etapa orbital {a}.mp4"), 1000);
        }
        (lib, m)
    });
    let store = Arc::new(Store::open_in_memory().unwrap());
    let root = store.set_active_root(&lib, "Biblioteca Orbital").unwrap();
    let drive = DriveClient::with_api_base(TokenProvider::fixed_for_test("test-token"), &fake.base);
    (fake, store.clone(), Syncer::new(drive, store), root, module)
}

async fn run(syncer: &Syncer, root: &estudos_store::Root, mode: Mode) -> estudos_sync::RunOutcome {
    let (tx, _rx) = watch::channel(Progress::default());
    syncer.run(root, mode, CancellationToken::new(), tx).await.unwrap()
}

#[tokio::test]
async fn classification_after_successful_sync_is_local() {
    let (fake, store, syncer, root, _) = setup().await;
    let out = run(&syncer, &root, Mode::Full).await;
    let requests_before = fake.with(|s| s.total_requests);
    let c = store.classify_root(root.id, Trigger::AfterSync, Some(out.run_id)).unwrap();
    assert_eq!(fake.with(|s| s.total_requests), requests_before, "classificar não faz requisições ao Drive");
    assert_eq!((c.summary.courses, c.summary.modules, c.summary.lessons, c.summary.pending), (1, 1, 3, 0));
    assert_eq!(store.catalog_nodes(root.id).unwrap().len(), store.load_items(root.id).unwrap().len());
    assert_eq!(store.classification_staleness(root.id).unwrap(), Staleness::UpToDate);
    // nova sincronização sem mudanças continua exigindo nova classificação só por ser mais nova
    let out2 = run(&syncer, &root, Mode::Incremental).await;
    assert!(store.classification_staleness(root.id).unwrap().needs_run());
    let c2 = store.classify_root(root.id, Trigger::AfterSync, Some(out2.run_id)).unwrap();
    assert_eq!((c2.inserted, c2.updated, c2.deleted), (0, 0, 0));
}

#[tokio::test]
async fn classification_failure_does_not_affect_completed_sync() {
    let (fake, store, syncer, root, module) = setup().await;
    let first = run(&syncer, &root, Mode::Full).await;
    store.classify_root(root.id, Trigger::AfterSync, Some(first.run_id)).unwrap();
    let catalog_before = store.catalog_nodes(root.id).unwrap();
    let token_before = store.sync_state(root.id).unwrap().changes_token;

    // Drive muda; a classificação seguinte vai falhar ao gravar (gatilho de teste).
    fake.with(|s| {
        s.add_video(&module, "1.3 - Etapa orbital nova.mp4", 1000);
    });
    store
        .execute_batch_for_tests(
            "CREATE TRIGGER falha BEFORE INSERT ON catalog_nodes BEGIN SELECT RAISE(ABORT, 'falha simulada'); END;",
        )
        .unwrap();
    let second = run(&syncer, &root, Mode::Incremental).await;
    assert_eq!(second.stats.added, 1);
    let err = store.classify_root(root.id, Trigger::AfterSync, Some(second.run_id)).unwrap_err();
    assert!(err.to_string().contains("falha simulada"));

    // A sincronização permanece confirmada: execução success, marcador avançado, item no espelho.
    let sync_run = store.run(second.run_id).unwrap().unwrap();
    assert_eq!(sync_run.status, "success");
    assert_ne!(store.sync_state(root.id).unwrap().changes_token, token_before);
    assert!(store.load_items(root.id).unwrap().values().any(|i| i.name.starts_with("1.3 - ")));
    // O catálogo anterior foi preservado e a classificação fica pendente para nova tentativa.
    assert_eq!(store.catalog_nodes(root.id).unwrap(), catalog_before);
    assert_eq!(store.classification_runs(root.id, 1).unwrap()[0].status, "failed");
    assert!(store.classification_staleness(root.id).unwrap().needs_run());

    // Nova tentativa (ex.: na próxima abertura) após o problema ser resolvido.
    store.execute_batch_for_tests("DROP TRIGGER falha;").unwrap();
    let c = store.classify_root(root.id, Trigger::Startup, None).unwrap();
    assert_eq!(c.inserted, 1);
    assert_eq!(store.classification_staleness(root.id).unwrap(), Staleness::UpToDate);
}
