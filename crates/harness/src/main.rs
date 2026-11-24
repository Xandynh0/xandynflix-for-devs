//! Harness da Etapa 0: abre uma janela Tauri (WebView2) com um <video> que toca
//! pelo proxy local e mede início, seeks, consumo e erros de decodificação.
//!
//!   harness --local <arquivo.mp4>   usa o simulador local da API (sem Google)
//!   harness --file <ID do Drive>    usa o Drive real (requer `stage0 login`)
//!   opções: --seeks N  --play-seconds N  --rate R
//!
//! Escreve stage0-out/webview-<id>.json e fecha sozinho.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use estudos_core::{auth, cache::BlockCache, drive::DriveClient, paths, proxy, testkit};
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{AppHandle, Manager, State};

struct Harness {
    cfg: serde_json::Value,
    label: String,
    _proxy: proxy::ProxyHandle,
    _cache_dir: PathBuf,
}

fn arg(name: &str) -> Option<String> {
    let args: Vec<String> = std::env::args().collect();
    args.iter().position(|a| a == name).and_then(|i| args.get(i + 1).cloned())
}

#[tauri::command]
fn harness_config(h: State<'_, Harness>) -> serde_json::Value {
    h.cfg.clone()
}

#[tauri::command]
fn harness_log(msg: String) {
    println!("[webview] {msg}");
}

#[tauri::command]
fn harness_done(app: AppHandle, h: State<'_, Harness>, results: serde_json::Value) {
    let dir = PathBuf::from("stage0-out");
    let _ = std::fs::create_dir_all(&dir);
    let path = dir.join(format!("webview-{}.json", h.label));
    let pretty = serde_json::to_string_pretty(&results).unwrap_or_default();
    let _ = std::fs::write(&path, &pretty);
    println!("{pretty}\nResultados salvos em {}", path.display());
    let _ = std::fs::remove_dir_all(&h._cache_dir);
    app.exit(0);
}

async fn build(local: Option<PathBuf>, file: Option<String>) -> anyhow::Result<(DriveClient, String, String)> {
    Ok(match (local, file) {
        (Some(p), _) => {
            let base = testkit::serve_local_files(vec![("local1".into(), p)]).await?;
            let d = DriveClient::with_api_base(auth::TokenProvider::fixed_for_test(testkit::TEST_TOKEN), &base);
            (d, "local1".into(), "local1".into())
        }
        (None, Some(id)) => {
            let client = auth::ClientConfig::load(&paths::client_secret_path())?;
            let d = DriveClient::new(auth::TokenProvider::from_keyring(client)?);
            (d, id.clone(), id)
        }
        _ => anyhow::bail!("use --local <arquivo> ou --file <ID>"),
    })
}

fn main() {
    let local = arg("--local").map(PathBuf::from);
    let file = arg("--file");
    let seeks: u32 = arg("--seeks").and_then(|s| s.parse().ok()).unwrap_or(8);
    let play_seconds: u32 = arg("--play-seconds").and_then(|s| s.parse().ok()).unwrap_or(20);
    let rate: f64 = arg("--rate").and_then(|s| s.parse().ok()).unwrap_or(4.0);
    let timeout: u64 = arg("--timeout").and_then(|s| s.parse().ok()).unwrap_or(240);

    // Nunca fica pendurado: encerra com erro se o teste não terminar.
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(timeout));
        eprintln!("TIMEOUT: o teste não terminou em {timeout}s");
        std::process::exit(2);
    });

    tauri::Builder::default()
        .setup(move |app| {
            let (drive, id, label) = tauri::async_runtime::block_on(build(local.clone(), file.clone()))?;
            let cache_dir = std::env::temp_dir().join(format!("estudos-harness-cache-{}", std::process::id()));
            let cache = Arc::new(BlockCache::open(&cache_dir, 2048 * 1024 * 1024)?);
            let p = tauri::async_runtime::block_on(proxy::start(drive, cache))?;
            let cfg = serde_json::json!({
                "videoUrl": p.video_url(&id),
                "statsUrl": format!("{}/stats", p.base_url()),
                "seeks": seeks,
                "playSeconds": play_seconds,
                "rate": rate,
            });
            println!("harness: {}", cfg);
            app.manage(Harness { cfg, label, _proxy: p, _cache_dir: cache_dir });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![harness_config, harness_log, harness_done])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o harness");
}
