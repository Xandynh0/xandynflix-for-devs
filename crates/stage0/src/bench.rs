//! Bateria de testes de streaming via proxy local, simulando o padrão de
//! requisições do player do Chromium (Range aberto, abandono em seek).

use crate::out_dir;
use anyhow::{bail, Result};
use estudos_core::cache::BlockCache;
use estudos_core::drive::DriveClient;
use estudos_core::probe;
use estudos_core::proxy::{self, ProxyHandle};
use futures_util::StreamExt;
use rand::Rng;
use serde::Serialize;
use std::sync::Arc;
use std::time::{Duration, Instant};

const MB: u64 = 1024 * 1024;

#[derive(Serialize)]
struct Check {
    id: &'static str,
    name: String,
    goal: String,
    measured: String,
    pass: bool,
}

struct Read {
    status: u16,
    ttfb: Duration,
    total: Duration,
    /// momento em que o primeiro 1 MB chegou (≈ player pronto para tocar)
    first_mb: Duration,
    bytes: u64,
}

async fn read(http: &reqwest::Client, url: &str, start: u64, max: u64) -> Result<Read> {
    let t = Instant::now();
    let resp = http.get(url).header("Range", format!("bytes={start}-")).send().await?;
    let status = resp.status().as_u16();
    if status >= 400 {
        bail!("HTTP {status}: {}", resp.text().await.unwrap_or_default());
    }
    let mut s = resp.bytes_stream();
    let mut bytes = 0u64;
    let mut ttfb = None;
    let mut first_mb = None;
    while let Some(c) = s.next().await {
        let c = c?;
        ttfb.get_or_insert(t.elapsed());
        bytes += c.len() as u64;
        if bytes >= MB {
            first_mb.get_or_insert(t.elapsed());
        }
        if bytes >= max {
            break;
        }
    }
    // `s` é descartado aqui: equivale ao player abandonando a conexão.
    Ok(Read { status, ttfb: ttfb.unwrap_or(t.elapsed()), total: t.elapsed(), first_mb: first_mb.unwrap_or(t.elapsed()), bytes })
}

fn ms(d: Duration) -> String {
    format!("{} ms", d.as_millis())
}

fn temp_cache(name: &str, limit: u64) -> Result<(Arc<BlockCache>, std::path::PathBuf)> {
    let dir = out_dir().join(format!("bench-cache-{name}"));
    let _ = std::fs::remove_dir_all(&dir);
    Ok((Arc::new(BlockCache::open(&dir, limit)?), dir))
}

pub async fn run(drive: DriveClient, file_id: &str, seeks: usize) -> Result<()> {
    let http = reqwest::Client::builder().no_proxy().build()?;
    let mut checks: Vec<Check> = Vec::new();

    // ---- Metadados e inspeção
    let f = drive.get_file(file_id).await?;
    let size = f.size.unwrap_or(0);
    if size < 8 * MB {
        bail!("escolha um vídeo maior (>= 8 MB) para o bench");
    }
    let pr = probe::probe_video(&drive, &f).await;
    let dur_s = f.video_media_metadata.as_ref().and_then(|v| v.duration_millis).map(|d| d as f64 / 1000.0);
    let bitrate_mbps = dur_s.map(|d| size as f64 * 8.0 / d / 1e6);
    println!("Arquivo: {} ({:.1} MB)", f.name, size as f64 / MB as f64);
    println!(
        "Duração: {}  Bitrate médio: {}  Contêiner/codecs: {} / {:?} / {:?}  moov no fim: {:?}  → {:?}\n",
        dur_s.map(|d| format!("{:.0}s", d)).unwrap_or("?".into()),
        bitrate_mbps.map(|b| format!("{b:.2} Mbps")).unwrap_or("?".into()),
        pr.container, pr.video_codec, pr.audio_codecs, pr.moov_at_end, pr.playback
    );

    // ---- T0: o Drive honra Range com 206?
    let t = Instant::now();
    let resp = drive.open_range(&f.id, 1000, Some(1999)).await?;
    let cr = resp.headers().get("content-range").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let st = resp.status().as_u16();
    let n = resp.bytes().await?.len();
    checks.push(Check {
        id: "T0",
        name: "Drive responde Range com 206 Partial Content".into(),
        goal: "206, 1000 bytes, Content-Range correto".into(),
        measured: format!("{st}, {n} bytes, Content-Range: {cr}, {}", ms(t.elapsed())),
        pass: st == 206 && n == 1000 && cr.starts_with("bytes 1000-1999/"),
    });

    let (cache, cache_dir) = temp_cache("main", 2048 * MB)?;
    let p: ProxyHandle = proxy::start(drive.clone(), cache.clone()).await?;
    let url = p.video_url(&f.id);
    let stats = || p.state.stats.snapshot();

    // ---- T1: início a frio (cache vazio)
    // O Chromium bufferiza vários MB antes de tocar; lemos 4 MB e medimos o 1º MB.
    let head = read(&http, &url, 0, 4 * MB).await?;
    let mut start_time = head.first_mb;
    let mut detail = format!("1º MB: TTFB {} / {}; 4 MB em {}", ms(head.ttfb), ms(head.first_mb), ms(head.total));
    if pr.moov_at_end == Some(true) {
        let mb = pr.moov_bytes.unwrap_or(MB);
        let tail = read(&http, &url, size.saturating_sub(mb), mb).await?;
        start_time += tail.total;
        detail += &format!("; índice no fim ({:.1} MB): {}", mb as f64 / MB as f64, ms(tail.total));
    }
    checks.push(Check {
        id: "T1",
        name: "Início da reprodução (cache frio)".into(),
        goal: "< 2000 ms".into(),
        measured: format!("{} ({detail})", ms(start_time)),
        pass: head.status == 206 && start_time < Duration::from_secs(2),
    });

    // ---- T1b: início com cache quente
    let up_before = stats().upstream_bytes;
    let warm = read(&http, &url, 0, MB).await?;
    checks.push(Check {
        id: "T1b",
        name: "Reabertura (cache quente)".into(),
        goal: "< 200 ms e 0 bytes novos do Drive".into(),
        measured: format!("{} — {} bytes do Drive", ms(warm.total), stats().upstream_bytes - up_before),
        pass: warm.total < Duration::from_millis(200) && stats().upstream_bytes == up_before,
    });

    // ---- T2: seeks aleatórios
    let s0 = stats();
    let mut times = Vec::new();
    let mut rng = rand::thread_rng();
    let offsets: Vec<u64> = (0..seeks).map(|_| rng.gen_range(size / 20..size * 19 / 20)).collect();
    for off in &offsets {
        let r = read(&http, &url, *off, MB).await?;
        times.push(r.total);
    }
    times.sort();
    let p50 = times[times.len() / 2];
    let max = *times.last().unwrap();
    checks.push(Check {
        id: "T2",
        name: format!("Seek para {seeks} pontos aleatórios (até 1 MB pronto)"),
        goal: "mediana < 1500 ms".into(),
        measured: format!("mediana {} / máx {}", ms(p50), ms(max)),
        pass: p50 < Duration::from_millis(1500),
    });

    // ---- T3: cancelamento — nada continua baixando após o abandono
    tokio::time::sleep(Duration::from_millis(1500)).await;
    let a = stats();
    tokio::time::sleep(Duration::from_secs(3)).await;
    let b = stats();
    let seek_up = a.upstream_bytes - s0.upstream_bytes;
    let seek_served = a.served_bytes - s0.served_bytes;
    checks.push(Check {
        id: "T3",
        name: "Download para ao abandonar (seek/fechar)".into(),
        goal: "0 bytes baixados após o abandono; sobra por seek < 8 MB".into(),
        measured: format!(
            "{} bytes após abandono; seeks: {:.1} MB baixados para {:.1} MB entregues ({:.1} MB/seek de sobra); cancelamentos: {}",
            b.upstream_bytes - a.upstream_bytes,
            seek_up as f64 / MB as f64,
            seek_served as f64 / MB as f64,
            (seek_up.saturating_sub(seek_served)) as f64 / MB as f64 / seeks as f64,
            b.client_cancels
        ),
        pass: b.upstream_bytes == a.upstream_bytes
            && (seek_up.saturating_sub(seek_served)) / (seeks as u64).max(1) < 8 * MB,
    });

    // ---- T4: assistir "10 minutos" baixa ~10 minutos, não o arquivo
    let ten_min = bitrate_mbps
        .map(|b| (b * 1e6 / 8.0 * 600.0) as u64)
        .unwrap_or(64 * MB)
        .min(size * 6 / 10)
        .min(400 * MB);
    cache.clear()?;
    let c0 = stats();
    let mid = size / 5;
    let seq = read(&http, &url, mid, ten_min).await?;
    tokio::time::sleep(Duration::from_secs(2)).await;
    let c1 = stats();
    let up = c1.upstream_bytes - c0.upstream_bytes;
    let thr = seq.bytes as f64 / seq.total.as_secs_f64() / MB as f64;
    let realtime = bitrate_mbps.map(|b| thr * 8.0 * 1.048_576 / b);
    checks.push(Check {
        id: "T4",
        name: "Consumo proporcional ao assistido".into(),
        goal: "baixado ≤ consumido + 8 MB (arquivo tem {size})".replace("{size}", &format!("{:.0} MB", size as f64 / MB as f64)),
        measured: format!(
            "consumido {:.1} MB, baixado {:.1} MB; vazão {:.1} MB/s{}",
            seq.bytes as f64 / MB as f64,
            up as f64 / MB as f64,
            thr,
            realtime.map(|x| format!(" (~{x:.0}x tempo real)")).unwrap_or_default()
        ),
        pass: up <= seq.bytes + 8 * MB,
    });

    // ---- T5: limite do cache
    let (small, small_dir) = temp_cache("limit", 32 * MB)?;
    let p2 = proxy::start(drive.clone(), small.clone()).await?;
    let url2 = p2.video_url(&f.id);
    let want = (96 * MB).min(size - mid);
    read(&http, &url2, mid, want).await?;
    let disk = small.disk_bytes();
    let tail_start = mid + want - 16 * MB;
    let s_before = p2.state.stats.snapshot();
    read(&http, &url2, tail_start, 14 * MB).await?;
    let s_after = p2.state.stats.snapshot();
    small.clear()?;
    let after_clear = small.disk_bytes();
    checks.push(Check {
        id: "T5",
        name: "Cache respeita limite e é reaproveitado".into(),
        goal: "disco ≤ 32 MB após ler 96 MB; reler trecho recente sem baixar; limpar = 0".into(),
        measured: format!(
            "disco {:.1} MB; releitura baixou {:.1} MB (hits {:.1} MB); após limpar {} bytes",
            disk as f64 / MB as f64,
            (s_after.upstream_bytes - s_before.upstream_bytes) as f64 / MB as f64,
            (s_after.cache_hit_bytes - s_before.cache_hit_bytes) as f64 / MB as f64,
            after_clear
        ),
        pass: disk <= 32 * MB && after_clear == 0 && s_after.cache_hit_bytes > s_before.cache_hit_bytes,
    });
    p2.stop();

    // ---- T6: token expirado no meio da reprodução
    // Cache limpo: garante que o trecho venha do Drive e o token seja de fato usado.
    cache.clear()?;
    drive.tokens().poison_for_test().await;
    let up_req_before = stats().upstream_requests;
    let off = rng.gen_range(size / 3..size / 2);
    let t6 = read(&http, &url, off, MB).await;
    let went_upstream = stats().upstream_requests > up_req_before;
    checks.push(Check {
        id: "T6",
        name: "Token expirado durante a sessão".into(),
        goal: "renova sozinho e continua (206)".into(),
        measured: match &t6 {
            Ok(r) => format!("HTTP {} em {} (foi ao Drive: {})", r.status, ms(r.total), if went_upstream { "sim" } else { "não" }),
            Err(e) => format!("falhou: {e:#}"),
        },
        pass: went_upstream && matches!(&t6, Ok(r) if r.status == 206 && r.bytes >= MB),
    });

    // ---- T7: segurança do proxy
    let port = p.addr.port();
    let wrong_key = http.get(format!("http://127.0.0.1:{port}/chave-errada/v/{}", f.id)).send().await?.status().as_u16();
    let bad_host = http
        .get(&url)
        .header("Host", "evil.example.com")
        .header("Range", "bytes=0-10")
        .send()
        .await?
        .status()
        .as_u16();
    checks.push(Check {
        id: "T7",
        name: "Proxy recusa chave errada e Host estranho".into(),
        goal: "404 nos dois casos".into(),
        measured: format!("chave errada: {wrong_key}; Host forjado: {bad_host}"),
        pass: wrong_key == 404 && bad_host == 404,
    });

    p.stop();
    let _ = std::fs::remove_dir_all(&cache_dir);
    let _ = std::fs::remove_dir_all(&small_dir);

    // ---- Saída
    println!("| Teste | Meta | Medido | Resultado |\n|---|---|---|---|");
    for c in &checks {
        println!("| {} {} | {} | {} | {} |", c.id, c.name, c.goal, c.measured, if c.pass { "✅" } else { "❌" });
    }
    let path = out_dir().join(format!("bench-{}.json", f.id));
    std::fs::write(
        &path,
        serde_json::to_vec_pretty(&serde_json::json!({
            "file": {"id": f.id, "name": f.name, "size": size, "duration_s": dur_s, "bitrate_mbps": bitrate_mbps},
            "probe": pr,
            "checks": checks,
        }))?,
    )?;
    println!("\nResultados salvos em {}", path.display());
    Ok(())
}
