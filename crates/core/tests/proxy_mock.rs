//! Testes do proxy contra um "Drive" simulado: exatidão byte a byte (cache + rede),
//! retomada após queda, limite de cache e parada do download ao abandonar.

use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use bytes::Bytes;
use estudos_core::auth::TokenProvider;
use estudos_core::cache::BlockCache;
use estudos_core::drive::DriveClient;
use estudos_core::proxy;
use estudos_core::range::{self, RangeReq};
use futures_util::StreamExt;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering::SeqCst};
use std::sync::Arc;
use std::time::Duration;

struct Mock {
    data: Bytes,
    /// Se > 0, a próxima resposta de mídia cai depois de enviar esse nº de bytes.
    fail_after: AtomicU64,
    sent: AtomicU64,
    media_requests: AtomicU64,
}

fn pattern(n: usize) -> Bytes {
    (0..n).map(|i| ((i * 31 + 7) % 251) as u8).collect::<Vec<u8>>().into()
}

async fn files(
    State(m): State<Arc<Mock>>,
    Path(id): Path<String>,
    Query(q): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Response {
    if headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()) != Some("Bearer test-token") {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let size = m.data.len() as u64;
    if q.get("alt").map(String::as_str) != Some("media") {
        return axum::Json(serde_json::json!({
            "id": id, "name": "aula.mp4", "mimeType": "video/mp4", "size": size.to_string(),
            "md5Checksum": "abc123", "headRevisionId": "rev1", "fileExtension": "mp4"
        }))
        .into_response();
    }
    m.media_requests.fetch_add(1, SeqCst);
    let r = match range::parse(headers.get(header::RANGE).and_then(|v| v.to_str().ok()), size) {
        RangeReq::Partial(r) => r,
        _ => return StatusCode::RANGE_NOT_SATISFIABLE.into_response(),
    };
    let fail_after = m.fail_after.swap(0, SeqCst);
    let body = m.data.slice(r.start as usize..=r.end as usize);
    let mm = m.clone();
    let stream = async_stream::stream! {
        let mut sent = 0u64;
        for chunk in body.chunks(64 * 1024) {
            if fail_after > 0 && sent + chunk.len() as u64 > fail_after {
                let n = (fail_after - sent) as usize;
                mm.sent.fetch_add(n as u64, SeqCst);
                yield Ok(Bytes::copy_from_slice(&chunk[..n]));
                yield Err(std::io::Error::other("queda simulada"));
                return;
            }
            sent += chunk.len() as u64;
            mm.sent.fetch_add(chunk.len() as u64, SeqCst);
            yield Ok::<_, std::io::Error>(Bytes::copy_from_slice(chunk));
            tokio::task::yield_now().await;
        }
    };
    Response::builder()
        .status(StatusCode::PARTIAL_CONTENT)
        .header(header::CONTENT_RANGE, format!("bytes {}-{}/{}", r.start, r.end, size))
        .header(header::CONTENT_LENGTH, r.len())
        .body(Body::from_stream(stream))
        .unwrap()
}

/// Download por revisão (o mock tem uma revisão só: a atual).
async fn revision(
    State(m): State<Arc<Mock>>,
    Path((id, _rev)): Path<(String, String)>,
    Query(q): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Response {
    files(State(m), Path(id), Query(q), headers).await
}

async fn mock(size: usize) -> (Arc<Mock>, String) {
    let m = Arc::new(Mock {
        data: pattern(size),
        fail_after: AtomicU64::new(0),
        sent: AtomicU64::new(0),
        media_requests: AtomicU64::new(0),
    });
    let app = Router::new()
        .route("/files/{id}", get(files))
        .route("/files/{id}/revisions/{rev}", get(revision))
        .with_state(m.clone());
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(l, app).await.unwrap() });
    (m, base)
}

fn tmp(name: &str) -> std::path::PathBuf {
    let d = std::env::temp_dir().join(format!("estudos-proxy-{name}-{}", rand::random::<u32>()));
    let _ = std::fs::remove_dir_all(&d);
    d
}

async fn get_range(http: &reqwest::Client, url: &str, range: Option<String>, max: Option<usize>) -> (u16, Vec<u8>) {
    let mut req = http.get(url);
    if let Some(r) = range {
        req = req.header("Range", r);
    }
    let resp = req.send().await.unwrap();
    let st = resp.status().as_u16();
    let mut s = resp.bytes_stream();
    let mut out = Vec::new();
    while let Some(c) = s.next().await {
        out.extend_from_slice(&c.unwrap());
        if max.is_some_and(|m| out.len() >= m) {
            break;
        }
    }
    (st, out)
}

const MB: usize = 1024 * 1024;

#[tokio::test]
async fn byte_exact_with_cache_mixing_and_resume() {
    let size = 9 * MB + 12345; // não múltiplo do bloco
    let (m, base) = mock(size).await;
    let drive = DriveClient::with_api_base(TokenProvider::fixed_for_test("test-token"), &base);
    let dir = tmp("exact");
    let cache = Arc::new(BlockCache::open(&dir, 64 * MB as u64).unwrap());
    let p = proxy::start(drive, cache.clone()).await.unwrap();
    let url = p.video_url("vid1");
    let http = reqwest::Client::builder().no_proxy().build().unwrap();
    let data = m.data.clone();

    // 1) Leitura aberta abandonada após 3 MB (bloco 0 completo no cache, bloco 1 não)
    let (st, got) = get_range(&http, &url, Some("bytes=0-".into()), Some(3 * MB)).await;
    assert_eq!(st, 206);
    assert_eq!(&got[..3 * MB], &data[..3 * MB]);
    tokio::time::sleep(Duration::from_millis(200)).await;

    // 2) Intervalos variados, cobrindo blocos cacheados e não cacheados
    let cases: Vec<(usize, usize)> = vec![
        (0, 99),
        (1_000_000, 7_000_000),
        (2 * MB - 1, 2 * MB),
        (size - 100, size - 1),
        (4_194_303, 4_194_304),
        (123, size - 1),
    ];
    for (a, b) in &cases {
        let (st, got) = get_range(&http, &url, Some(format!("bytes={a}-{b}")), None).await;
        assert_eq!(st, 206, "range {a}-{b}");
        assert_eq!(got.len(), b - a + 1, "tamanho {a}-{b}");
        assert!(got == data[*a..=*b], "conteúdo {a}-{b}");
    }
    // sufixo e sem Range
    let (st, got) = get_range(&http, &url, Some("bytes=-500".into()), None).await;
    assert_eq!((st, got.as_slice()), (206, &data[size - 500..]));
    let (st, got) = get_range(&http, &url, None, None).await;
    assert_eq!(st, 200);
    assert!(got == data[..]);
    // fora do arquivo
    let (st, _) = get_range(&http, &url, Some(format!("bytes={size}-")), None).await;
    assert_eq!(st, 416);

    // 3) Tudo cacheado agora: nenhuma requisição nova ao "Drive"
    let before = m.media_requests.load(SeqCst);
    let (_, got) = get_range(&http, &url, Some("bytes=5-8000000".into()), None).await;
    assert!(got == data[5..=8_000_000]);
    assert_eq!(m.media_requests.load(SeqCst), before, "deveria vir 100% do cache");

    // 4) Queda no meio do download: retoma e entrega bytes exatos
    cache.clear().unwrap();
    m.fail_after.store(3_000_123, SeqCst);
    let (st, got) = get_range(&http, &url, Some("bytes=777-".into()), None).await;
    assert_eq!(st, 206);
    assert!(got == data[777..], "conteúdo após retomada");
    assert_eq!(p.state.stats.snapshot().upstream_resumes, 1);

    p.stop();
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn cache_limit_and_cancellation() {
    let size = 64 * MB;
    let (m, base) = mock(size).await;
    let drive = DriveClient::with_api_base(TokenProvider::fixed_for_test("test-token"), &base);
    let dir = tmp("limit");
    let cache = Arc::new(BlockCache::open(&dir, 8 * MB as u64).unwrap());
    let p = proxy::start(drive, cache.clone()).await.unwrap();
    let url = p.video_url("vid2");
    let http = reqwest::Client::builder().no_proxy().build().unwrap();

    // Limite: lê 40 MB, disco nunca passa de 8 MB
    let (_, got) = get_range(&http, &url, Some("bytes=0-".into()), Some(40 * MB)).await;
    assert!(got.len() >= 40 * MB);
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!(cache.disk_bytes() <= 8 * MB as u64, "disco {}", cache.disk_bytes());

    // Cancelamento: abre leitura aberta no meio, lê 1 MB e abandona.
    cache.clear().unwrap();
    let sent0 = m.sent.load(SeqCst);
    let (_, got) = get_range(&http, &url, Some(format!("bytes={}-", 20 * MB)), Some(MB)).await;
    assert!(got.len() >= MB);
    tokio::time::sleep(Duration::from_millis(500)).await;
    let s1 = m.sent.load(SeqCst);
    tokio::time::sleep(Duration::from_millis(700)).await;
    let s2 = m.sent.load(SeqCst);
    let leaked = s1 - sent0;
    println!("bytes enviados pelo Drive simulado para 1 MB consumido: {:.1} MB", leaked as f64 / MB as f64);
    assert_eq!(s1, s2, "o download continuou após o abandono");
    assert!(leaked < 16 * MB as u64, "baixou {leaked} bytes para 1 MB consumido (arquivo restante: 44 MB)");
    assert!(p.state.stats.snapshot().client_cancels >= 1);

    p.stop();
    let _ = std::fs::remove_dir_all(&dir);
}
