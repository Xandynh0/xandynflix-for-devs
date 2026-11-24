//! `stage0 sync`: executa o motor de sincronização real contra o Drive, num banco de
//! teste separado, imprimindo progresso e resumo. Ferramenta de validação (Etapa 2).

use anyhow::Result;
use estudos_core::drive::DriveClient;
use estudos_store::Store;
use estudos_sync::{Mode, Progress, Syncer};
use std::collections::HashSet;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

pub async fn run(
    drive: DriveClient,
    root_id: &str,
    full: bool,
    db: &Path,
    cancel_after_ms: Option<u64>,
    poison_token: bool,
    compare_scan: bool,
) -> Result<()> {
    let (store, report) = Store::open(db)?;
    if report.from_version != report.to_version {
        eprintln!("banco de teste: schema v{} → v{}", report.from_version, report.to_version);
    }
    let store = Arc::new(store);
    let root = match store.active_root()? {
        Some(r) if r.drive_id == root_id => r,
        _ => {
            let f = drive.get_file(root_id).await?;
            store.set_active_root(&f.id, &f.name)?
        }
    };
    if poison_token {
        drive.tokens().poison_for_test().await;
        eprintln!("access token invalidado de propósito (espera-se 401 → renovação)");
    }
    let syncer = Syncer::new(drive.clone(), store.clone());
    let cancel = CancellationToken::new();
    if let Some(ms) = cancel_after_ms {
        let c = cancel.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(ms)).await;
            eprintln!("\n>> cancelando após {ms} ms");
            c.cancel();
        });
    }
    let (tx, mut rx) = watch::channel(Progress::default());
    let printer = tokio::spawn(async move {
        while rx.changed().await.is_ok() {
            let p = rx.borrow().clone();
            eprint!(
                "\r  [{:?}] pastas {:>4} | itens {:>5} | vídeos {:>5} | {:>6.2} GB | mudanças {:>3} | req {:>3} | {:>5.1}s   ",
                p.phase,
                p.folders_scanned,
                p.items_found,
                p.videos_found,
                p.bytes_found as f64 / 1e9,
                p.changes_seen,
                p.requests,
                p.elapsed_ms as f64 / 1000.0
            );
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
    });
    let mode = if full { Mode::Full } else { Mode::Incremental };
    let token_before = store.sync_state(root.id)?.changes_token;
    let t = Instant::now();
    let result = syncer.run(&root, mode, cancel, tx).await;
    let _ = printer.await;
    eprintln!();
    let token_after = store.sync_state(root.id)?.changes_token;
    match &result {
        Ok(o) => {
            println!(
                "OK modo={:?} em {:.1}s | req={} mudanças={} | +{} ~{} ↔{} -{} ↺{} | nota: {}",
                o.effective_mode,
                t.elapsed().as_secs_f64(),
                o.requests,
                o.changes_seen,
                o.stats.added,
                o.stats.updated,
                o.stats.moved,
                o.stats.removed,
                o.stats.restored,
                o.note.as_deref().unwrap_or("-")
            );
            let tt = o.totals;
            println!(
                "catálogo: {} subpastas, {} arquivos ({} vídeos), {} bytes = {:.2} GB = {:.2} GiB, {:.1} h",
                tt.folders,
                tt.files,
                tt.videos,
                tt.bytes,
                tt.bytes as f64 / 1e9,
                tt.bytes as f64 / (1u64 << 30) as f64,
                tt.duration_ms as f64 / 3.6e6
            );
        }
        Err(e) => println!("ERRO [{}] {} (em {:.1}s)", e.code(), e, t.elapsed().as_secs_f64()),
    }
    println!(
        "marcador: {} | execução registrada: {:?}",
        if token_before == token_after { "inalterado" } else { "avançou" },
        store.recent_runs(root.id, 1)?.first().map(|r| r.status.clone())
    );
    let top = store.top_level_folders_with_videos(root.id)?;
    println!("pastas de primeiro nível com vídeos: {}", top.len());

    if compare_scan {
        let raw = std::fs::read_to_string("stage0-out/scan.json")?;
        let v: serde_json::Value = serde_json::from_str(&raw)?;
        let scan_ids: HashSet<String> = v["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|i| i["file"]["id"].as_str().unwrap().to_string())
            .collect();
        let cat = store.load_items(root.id)?;
        let cat_ids: HashSet<String> = cat.keys().cloned().collect();
        let only_scan = scan_ids.difference(&cat_ids).count();
        let only_cat: Vec<&String> = cat_ids.difference(&scan_ids).collect();
        println!(
            "comparação com a Etapa 0: scan={} catálogo={} | só no scan={} | só no catálogo={} | IDs idênticos: {}",
            scan_ids.len(),
            cat_ids.len(),
            only_scan,
            only_cat.len(),
            only_scan == 0 && only_cat.is_empty()
        );
        for id in only_cat.iter().take(10) {
            let it = &cat[*id];
            println!("  novo desde a Etapa 0: kind={} (nome omitido)", it.kind);
        }
    }
    Ok(())
}
