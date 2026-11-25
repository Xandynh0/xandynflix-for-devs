//! Etapa 0 — validação técnica de streaming do Google Drive (sem interface).
//!
//!   stage0 login                       conecta a conta (OAuth no navegador)
//!   stage0 folders                     lista pastas da raiz do Meu Drive (com IDs)
//!   stage0 scan --folder ID [--folder ID2] [--no-probe]
//!                                      varre, identifica formatos e gera relatório
//!   stage0 bench --file ID             bateria de testes de streaming via proxy
//!   stage0 serve                       sobe o proxy e imprime URLs para teste manual
//!   stage0 version-probe --file ID [--file ID2]
//!                                      investiga identificadores de versão no download
//!   stage0 logout

mod bench;
mod report;
mod synccmd;
mod version_probe;

use anyhow::Result;
use clap::{Parser, Subcommand};
use estudos_core::{auth, cache::BlockCache, drive::DriveClient, paths, proxy, scan};
use std::path::PathBuf;
use std::sync::Arc;

#[derive(Parser)]
#[command(name = "stage0", about = "Etapa 0: validação de streaming do Google Drive")]
struct Cli {
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    Login,
    Logout,
    Folders,
    Scan {
        #[arg(long = "folder", required = true)]
        folders: Vec<String>,
        /// Não inspecionar codecs dos vídeos (só metadados).
        #[arg(long)]
        no_probe: bool,
        #[arg(long, default_value_t = 6)]
        parallel: usize,
    },
    Bench {
        /// ID do arquivo no Drive
        #[arg(long, required_unless_present = "local")]
        file: Option<String>,
        /// Usa um arquivo local via simulador da API (sem Google), para validar o pipeline.
        #[arg(long)]
        local: Option<PathBuf>,
        #[arg(long, default_value_t = 10)]
        seeks: usize,
    },
    /// Sincroniza uma pasta para um banco de TESTE (não o do app) e mostra o resultado.
    Sync {
        #[arg(long)]
        root: String,
        /// Força sincronização completa (padrão: incremental, que vira completa na 1ª vez).
        #[arg(long)]
        full: bool,
        #[arg(long, default_value = "stage0-out/sync-test.db")]
        db: PathBuf,
        /// Cancela depois de N ms (teste de cancelamento).
        #[arg(long)]
        cancel_after_ms: Option<u64>,
        /// Invalida o access token antes de começar (teste de renovação).
        #[arg(long)]
        poison_token: bool,
        /// Compara o catálogo com stage0-out/scan.json (Etapa 0).
        #[arg(long)]
        compare_scan: bool,
    },
    /// Reexecuta a classificação local de um banco (sem rede) e mostra só números agregados.
    Classify {
        #[arg(long)]
        db: PathBuf,
    },
    /// Inspeciona formatos de arquivos locais via simulador da API.
    ProbeLocal {
        paths: Vec<PathBuf>,
    },
    /// Investiga cabeçalhos de versão do download e o download por revisão (somente leitura).
    VersionProbe {
        #[arg(long = "file", required = true)]
        files: Vec<String>,
        /// Baixa por inteiro (via revisão) arquivos até este tamanho para conferir o md5.
        #[arg(long, default_value_t = 8_000_000)]
        full_md5_max_bytes: u64,
    },
    Serve {
        #[arg(long, default_value_t = 2048)]
        cache_mb: u64,
        /// IDs para imprimir URLs prontas
        #[arg(long = "file")]
        files: Vec<String>,
    },
}

pub fn out_dir() -> PathBuf {
    let d = PathBuf::from("stage0-out");
    std::fs::create_dir_all(&d).ok();
    d
}

fn drive() -> Result<DriveClient> {
    let client = auth::ClientConfig::load(&paths::client_secret_path())?;
    Ok(DriveClient::new(auth::TokenProvider::from_keyring(client)?))
}

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "warn,estudos_core=info,stage0=info".into()),
        )
        .with_target(false)
        .init();
    let cli = Cli::parse();
    match cli.cmd {
        Cmd::Login => {
            let client = auth::ClientConfig::load(&paths::client_secret_path())?;
            auth::login(&client).await?;
            let d = drive()?;
            let root = d.get_file("root").await?;
            println!("✔ Conectado. Refresh token salvo no Gerenciador de Credenciais do Windows.");
            println!("  Raiz do Drive acessível: {} ({})", root.name, root.id);
        }
        Cmd::Logout => {
            auth::logout()?;
            println!("✔ Credencial removida.");
        }
        Cmd::Folders => {
            let d = drive()?;
            let mut list = d
                .list_query("'root' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false")
                .await?;
            list.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
            for f in list {
                println!("{}  {}", f.id, f.name);
            }
        }
        Cmd::Scan { folders, no_probe, parallel } => {
            let d = drive()?;
            let t = std::time::Instant::now();
            let items = scan::scan(&d, &folders, |n, f| {
                eprint!("\r  varrendo... {n} itens, {f} pastas   ");
            })
            .await?;
            eprintln!("\n  varredura: {} itens em {:.1}s", items.len(), t.elapsed().as_secs_f64());
            let probes = if no_probe {
                vec![]
            } else {
                report::probe_all(&d, &items, parallel).await
            };
            report::write(&items, &probes, t.elapsed())?;
        }
        Cmd::Bench { file, local, seeks } => match local {
            Some(path) => {
                let base = estudos_core::testkit::serve_local_files(vec![("local1".into(), path)]).await?;
                let d = DriveClient::with_api_base(auth::TokenProvider::fixed_for_test(estudos_core::testkit::TEST_TOKEN), &base);
                bench::run(d, "local1", seeks).await?;
            }
            None => bench::run(drive()?, &file.unwrap(), seeks).await?,
        },
        Cmd::Sync { root, full, db, cancel_after_ms, poison_token, compare_scan } => {
            synccmd::run(drive()?, &root, full, &db, cancel_after_ms, poison_token, compare_scan).await?;
        }
        Cmd::Classify { db } => {
            // Não cria cliente do Drive: nenhuma requisição de rede é possível aqui.
            let (store, rep) = estudos_store::Store::open(&db)?;
            anyhow::ensure!(rep.from_version == rep.to_version, "o banco precisava de migração; abra o app para migrar");
            let root = store.active_root()?.ok_or_else(|| anyhow::anyhow!("nenhuma raiz ativa"))?;
            println!("antes: {:?}", store.classification_staleness(root.id)?);
            let o = store.classify_root(root.id, estudos_store::Trigger::Manual, None)?;
            println!(
                "classificação #{}: {} itens | +{} ~{} -{} | cursos {} módulos {} aulas {} pendentes {} | correções aplicadas {} órfãs {} recusadas {} | {} ms (regras v{})",
                o.run_id, o.items, o.inserted, o.updated, o.deleted, o.summary.courses, o.summary.modules, o.summary.lessons,
                o.summary.pending, o.overrides_applied, o.overrides_orphaned, o.overrides_rejected, o.duration_ms, o.rules_version
            );
            println!("depois: {:?}", store.classification_staleness(root.id)?);
        }
        Cmd::ProbeLocal { paths } => {
            let files: Vec<(String, PathBuf)> = paths.iter().enumerate().map(|(i, p)| (format!("local{i}"), p.clone())).collect();
            let base = estudos_core::testkit::serve_local_files(files.clone()).await?;
            let d = DriveClient::with_api_base(auth::TokenProvider::fixed_for_test(estudos_core::testkit::TEST_TOKEN), &base);
            for (id, path) in files {
                let f = d.get_file(&id).await?;
                let p = estudos_core::probe::probe_video(&d, &f).await;
                println!("{}
  {}", path.display(), serde_json::to_string(&p)?);
            }
        }
        Cmd::VersionProbe { files, full_md5_max_bytes } => {
            let rep = version_probe::run(&drive()?, &files, full_md5_max_bytes).await?;
            println!("{}", serde_json::to_string_pretty(&rep)?);
        }
        Cmd::Serve { cache_mb, files } => {
            let cache = Arc::new(BlockCache::open(paths::cache_dir(), cache_mb * 1024 * 1024)?);
            let p = proxy::start(drive()?, cache).await?;
            println!("Proxy ativo. Stats: {}/stats", p.base_url());
            for f in files {
                println!("  {f}: {}", p.video_url(&f));
            }
            println!("Ctrl+C para encerrar.");
            tokio::signal::ctrl_c().await?;
            p.stop();
        }
    }
    Ok(())
}
