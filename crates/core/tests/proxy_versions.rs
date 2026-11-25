//! Etapa 4.1 — proxy com lista de permissão, versão fixada por revisão, modo sem conexão,
//! classificação de falhas, ausência de CORS/`/stats` e logs sem ids.
//! Tudo contra um "Drive" simulado com revisões (nenhum acesso ao Google).

use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use bytes::Bytes;
use estudos_core::auth::TokenProvider;
use estudos_core::cache::{BlockCache, BLOCK_SIZE};
use estudos_core::drive::DriveClient;
use estudos_core::proxy::{self, FailureKind, MediaInfo, MediaResolver, ProxyConfig, RetryHint};
use estudos_core::range::{self, RangeReq};
use futures_util::StreamExt;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering::SeqCst};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const MB: usize = 1024 * 1024;
const ID: &str = "AULAsecreta0123456789";

struct Remote {
    current_rev: Option<String>,
    revisions: HashMap<String, Bytes>,
    /// Conteúdo do arquivo atual quando não há revisão.
    unpinned: Bytes,
    lie_total: bool,
    trashed: bool,
    can_download: bool,
    gone: bool,
    always_503: bool,
}

struct Mock {
    remote: Mutex<Remote>,
    meta_requests: AtomicU64,
    media_requests: AtomicU64,
}

fn pattern(n: usize, seed: usize) -> Bytes {
    (0..n)
        .map(|i| ((i * 31 + seed) % 251) as u8)
        .collect::<Vec<u8>>()
        .into()
}

fn api_error(status: StatusCode, reason: &str) -> Response {
    (
        status,
        axum::Json(serde_json::json!({"error": {"errors": [{"reason": reason}]}})),
    )
        .into_response()
}

fn serve_bytes(data: Bytes, headers: &HeaderMap, lie_total: bool) -> Response {
    let size = data.len() as u64;
    let r = match range::parse(
        headers.get(header::RANGE).and_then(|v| v.to_str().ok()),
        size,
    ) {
        RangeReq::Partial(r) => r,
        RangeReq::Full => range::ByteRange {
            start: 0,
            end: size - 1,
        },
        RangeReq::Unsatisfiable => return StatusCode::RANGE_NOT_SATISFIABLE.into_response(),
    };
    let body = data.slice(r.start as usize..=r.end as usize);
    let total = if lie_total { size + 1 } else { size };
    let stream = async_stream::stream! {
        for chunk in body.chunks(64 * 1024) {
            yield Ok::<_, std::io::Error>(Bytes::copy_from_slice(chunk));
            tokio::task::yield_now().await;
        }
    };
    Response::builder()
        .status(StatusCode::PARTIAL_CONTENT)
        .header(
            header::CONTENT_RANGE,
            format!("bytes {}-{}/{}", r.start, r.end, total),
        )
        .header(header::CONTENT_LENGTH, r.len())
        .body(Body::from_stream(stream))
        .unwrap()
}

fn authed(h: &HeaderMap) -> bool {
    h.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()) == Some("Bearer test-token")
}

async fn file(
    State(m): State<Arc<Mock>>,
    Path(id): Path<String>,
    Query(q): Query<HashMap<String, String>>,
    h: HeaderMap,
) -> Response {
    if !authed(&h) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let r = m.remote.lock().unwrap();
    if r.always_503 {
        return api_error(StatusCode::SERVICE_UNAVAILABLE, "backendError");
    }
    if r.gone {
        return api_error(StatusCode::NOT_FOUND, "notFound");
    }
    let current = match &r.current_rev {
        Some(rev) => r.revisions[rev].clone(),
        None => r.unpinned.clone(),
    };
    if q.get("alt").map(String::as_str) == Some("media") {
        m.media_requests.fetch_add(1, SeqCst);
        return serve_bytes(current, &h, r.lie_total);
    }
    m.meta_requests.fetch_add(1, SeqCst);
    let mut j = serde_json::json!({
        "id": id, "name": "aula.mp4", "mimeType": "video/mp4", "size": current.len().to_string(),
        "md5Checksum": format!("md5-{}", r.current_rev.clone().unwrap_or_default()), "fileExtension": "mp4",
        "trashed": r.trashed, "capabilities": {"canDownload": r.can_download}
    });
    if let Some(rev) = &r.current_rev {
        j["headRevisionId"] = rev.clone().into();
    }
    axum::Json(j).into_response()
}

async fn revision(
    State(m): State<Arc<Mock>>,
    Path((_id, rev)): Path<(String, String)>,
    Query(q): Query<HashMap<String, String>>,
    h: HeaderMap,
) -> Response {
    if !authed(&h) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    if q.get("alt").map(String::as_str) != Some("media") {
        return StatusCode::BAD_REQUEST.into_response();
    }
    let r = m.remote.lock().unwrap();
    if r.always_503 {
        return api_error(StatusCode::SERVICE_UNAVAILABLE, "backendError");
    }
    m.media_requests.fetch_add(1, SeqCst);
    match r.revisions.get(&rev) {
        Some(d) => serve_bytes(d.clone(), &h, r.lie_total),
        None => api_error(StatusCode::NOT_FOUND, "notFound"),
    }
}

async fn mock(size: usize) -> (Arc<Mock>, String) {
    let mut revisions = HashMap::new();
    revisions.insert("r1".to_string(), pattern(size, 7));
    let m = Arc::new(Mock {
        remote: Mutex::new(Remote {
            current_rev: Some("r1".into()),
            revisions,
            unpinned: pattern(size, 99),
            lie_total: false,
            trashed: false,
            can_download: true,
            gone: false,
            always_503: false,
        }),
        meta_requests: AtomicU64::new(0),
        media_requests: AtomicU64::new(0),
    });
    let app = Router::new()
        .route("/files/{id}", get(file))
        .route("/files/{id}/revisions/{rev}", get(revision))
        .with_state(m.clone());
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(l, app).await.unwrap() });
    (m, base)
}

/// Lista de permissão fixa, como o app monta a partir do banco.
struct MapResolver(Mutex<HashMap<String, MediaInfo>>);
impl MediaResolver for MapResolver {
    fn resolve(&self, id: &str) -> anyhow::Result<Option<MediaInfo>> {
        Ok(self.0.lock().unwrap().get(id).cloned())
    }
}

fn info(size: usize, rev: &str) -> MediaInfo {
    MediaInfo {
        size: Some(size as u64),
        md5: Some(format!("md5-{rev}")),
        head_revision_id: Some(rev.into()),
        extension: Some("mp4".into()),
        mime_type: "video/mp4".into(),
    }
}

fn resolver(entries: &[(&str, MediaInfo)]) -> Arc<MapResolver> {
    Arc::new(MapResolver(Mutex::new(
        entries
            .iter()
            .map(|(k, v)| (k.to_string(), v.clone()))
            .collect(),
    )))
}

/// Diretório temporário removido ao sair (também em pânico).
struct TmpDir(std::path::PathBuf);
impl TmpDir {
    fn new(name: &str) -> Self {
        let d =
            std::env::temp_dir().join(format!("estudos-proxyv-{name}-{}", rand::random::<u32>()));
        let _ = std::fs::remove_dir_all(&d);
        Self(d)
    }
}
impl Drop for TmpDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn drive(base: &str) -> DriveClient {
    DriveClient::with_api_base(TokenProvider::fixed_for_test("test-token"), base)
}

fn cfg(res: Arc<MapResolver>, offline: bool) -> ProxyConfig {
    ProxyConfig {
        resolver: Some(res),
        offline,
        diagnostics: false,
    }
}

/// GET com Range; `Err` se o corpo for interrompido pelo proxy.
async fn fetch(url: &str, range: Option<String>) -> (u16, HeaderMap, Result<Vec<u8>, ()>) {
    let http = reqwest::Client::builder().no_proxy().build().unwrap();
    let mut req = http.get(url);
    if let Some(r) = range {
        req = req.header("Range", r);
    }
    let Ok(resp) = req.send().await else {
        return (0, HeaderMap::new(), Err(()));
    };
    let st = resp.status().as_u16();
    let mut h = HeaderMap::new();
    for (k, v) in resp.headers() {
        h.insert(k.clone(), v.clone());
    }
    let mut s = resp.bytes_stream();
    let mut out = Vec::new();
    while let Some(c) = s.next().await {
        match c {
            Ok(c) => out.extend_from_slice(&c),
            Err(_) => return (st, h, Err(())),
        }
    }
    (st, h, Ok(out))
}

async fn settle() {
    tokio::time::sleep(Duration::from_millis(250)).await;
}

#[tokio::test]
async fn allowlist_blocks_other_ids_without_touching_drive_and_no_cors_or_stats() {
    let size = 3 * MB + 10;
    let (m, base) = mock(size).await;
    let dir = TmpDir::new("allow");
    let cache = Arc::new(BlockCache::open(&dir.0, 64 * MB as u64).unwrap());
    let p = proxy::start_with(
        drive(&base),
        cache,
        cfg(resolver(&[(ID, info(size, "r1"))]), false),
    )
    .await
    .unwrap();

    let (st, _, _) = fetch(&p.video_url("OutroArquivoDoDrive"), Some("bytes=0-".into())).await;
    assert_eq!(st, 404, "id fora da biblioteca");
    assert_eq!(
        (m.meta_requests.load(SeqCst), m.media_requests.load(SeqCst)),
        (0, 0),
        "nenhuma requisição ao Drive"
    );
    let f = p.state.last_failure("OutroArquivoDoDrive").unwrap();
    assert_eq!((f.kind, f.retry), (FailureKind::NotFound, RetryHint::Never));
    assert_eq!(
        p.state.open("OutroArquivoDoDrive").await.unwrap_err(),
        FailureKind::NotFound
    );
    assert_eq!(m.meta_requests.load(SeqCst), 0);

    let (st, h, body) = fetch(&p.video_url(ID), Some("bytes=0-".into())).await;
    assert_eq!(st, 206);
    assert_eq!(body.unwrap(), pattern(size, 7).to_vec());
    assert!(
        h.get(header::ACCESS_CONTROL_ALLOW_ORIGIN).is_none(),
        "mídia sem CORS"
    );
    assert_eq!(h.get(header::CONTENT_TYPE).unwrap(), "video/mp4");

    // /stats não existe neste proxy (diagnostics = false), mesmo com chave e host certos
    let (st, _, _) = fetch(&format!("{}/stats", p.base_url()), None).await;
    assert_eq!(st, 404);
    // chave errada
    let wrong = p.video_url(ID).replace(
        &p.base_url(),
        &format!("http://127.0.0.1:{}/chaveerrada", p.addr.port()),
    );
    assert_eq!(fetch(&wrong, None).await.0, 404);
    p.stop();
}

#[tokio::test]
async fn blocks_are_keyed_by_revision_and_versions_never_mix() {
    let size = 8 * MB + 333;
    let (m, base) = mock(size).await;
    let dir = TmpDir::new("rev");
    let cache = Arc::new(BlockCache::open(&dir.0, 64 * MB as u64).unwrap());
    let res = resolver(&[(ID, info(size, "r1"))]);
    let p = proxy::start_with(drive(&base), cache.clone(), cfg(res, false))
        .await
        .unwrap();
    let a = pattern(size, 7);
    let b = pattern(size, 55);

    let o = p.state.open(ID).await.unwrap();
    assert!(o.cacheable && !o.cache_only && !o.changed_since_sync);
    // metade inicial no cache sob r1
    let half = 4 * MB;
    let (_, _, got) = fetch(&p.video_url(ID), Some(format!("bytes=0-{}", half - 1))).await;
    assert_eq!(got.unwrap(), a[..half].to_vec());
    settle().await;

    // O arquivo é SUBSTITUÍDO no Drive (mesmo tamanho!) no meio da reprodução.
    {
        let mut r = m.remote.lock().unwrap();
        r.revisions.insert("r2".into(), b.clone());
        r.current_rev = Some("r2".into());
    }
    // Sem reabrir: a reprodução continua fixada em r1 — cache (r1) + download da revisão r1.
    let (_, _, got) = fetch(&p.video_url(ID), Some("bytes=0-".into())).await;
    assert!(
        got.unwrap() == a.to_vec(),
        "todos os bytes da revisão r1, nenhum de r2"
    );
    settle().await;

    // Nova abertura: fixa r2, sinaliza divergência com o banco e NÃO usa blocos de r1.
    let o = p.state.open(ID).await.unwrap();
    assert!(o.changed_since_sync);
    let before = m.media_requests.load(SeqCst);
    let (_, _, got) = fetch(&p.video_url(ID), Some("bytes=0-".into())).await;
    assert!(
        got.unwrap() == b.to_vec(),
        "todos os bytes da revisão r2, nenhum bloco de r1"
    );
    assert!(
        m.media_requests.load(SeqCst) > before,
        "r2 veio do Drive, não do cache de r1"
    );
    settle().await;
    // os dois conjuntos de blocos convivem no cache, cada um sob sua revisão
    assert_eq!(
        cache.usage().blocks as u64,
        2 * size.div_ceil(BLOCK_SIZE as usize) as u64
    );
    p.stop();
}

#[tokio::test]
async fn revision_gone_is_changed_and_reopen_recovers() {
    let size = 5 * MB;
    let (m, base) = mock(size).await;
    let dir = TmpDir::new("gone");
    let cache = Arc::new(BlockCache::open(&dir.0, 64 * MB as u64).unwrap());
    let p = proxy::start_with(
        drive(&base),
        cache.clone(),
        cfg(resolver(&[(ID, info(size, "r1"))]), false),
    )
    .await
    .unwrap();
    p.state.open(ID).await.unwrap();
    {
        let mut r = m.remote.lock().unwrap();
        r.revisions.insert("r2".into(), pattern(size, 3));
        r.current_rev = Some("r2".into());
        r.revisions.remove("r1"); // revisão expurgada
    }
    let (_, _, got) = fetch(&p.video_url(ID), Some("bytes=0-".into())).await;
    assert!(got.is_err(), "o corpo é interrompido");
    let f = p.state.last_failure(ID).unwrap();
    assert_eq!((f.kind, f.retry), (FailureKind::Changed, RetryHint::Reopen));
    assert_eq!(cache.usage().blocks, 0);
    // reabrir fixa a revisão atual e limpa a falha
    p.state.open(ID).await.unwrap();
    assert!(p.state.last_failure(ID).is_none());
    let (_, _, got) = fetch(&p.video_url(ID), Some("bytes=0-".into())).await;
    assert!(got.unwrap() == pattern(size, 3).to_vec());
    p.stop();
}

#[tokio::test]
async fn upstream_mismatch_never_reaches_client_or_cache() {
    let size = 5 * MB;
    let (m, base) = mock(size).await;
    let dir = TmpDir::new("lie");
    let cache = Arc::new(BlockCache::open(&dir.0, 64 * MB as u64).unwrap());
    let p = proxy::start_with(
        drive(&base),
        cache.clone(),
        cfg(resolver(&[(ID, info(size, "r1"))]), false),
    )
    .await
    .unwrap();
    p.state.open(ID).await.unwrap();
    m.remote.lock().unwrap().lie_total = true; // Content-Range com total diferente do fixado
    let (_, _, got) = fetch(&p.video_url(ID), Some("bytes=0-".into())).await;
    match got {
        Err(()) => {}
        Ok(b) => assert!(
            b.is_empty(),
            "nenhum byte da resposta divergente chega ao cliente"
        ),
    }
    settle().await;
    assert_eq!(cache.usage().blocks, 0, "nada gravado no cache");
    assert_eq!(p.state.last_failure(ID).unwrap().kind, FailureKind::Changed);
    p.stop();
}

#[tokio::test]
async fn file_without_revision_streams_without_cache() {
    let size = 5 * MB;
    let (m, base) = mock(size).await;
    m.remote.lock().unwrap().current_rev = None;
    let dir = TmpDir::new("unpinned");
    let cache = Arc::new(BlockCache::open(&dir.0, 64 * MB as u64).unwrap());
    let p = proxy::start_with(
        drive(&base),
        cache.clone(),
        cfg(resolver(&[(ID, info(size, "r1"))]), false),
    )
    .await
    .unwrap();
    let o = p.state.open(ID).await.unwrap();
    assert!(!o.cacheable);
    let (_, _, got) = fetch(&p.video_url(ID), Some("bytes=0-".into())).await;
    assert!(got.unwrap() == pattern(size, 99).to_vec());
    settle().await;
    assert_eq!(
        cache.usage().blocks,
        0,
        "sem identidade de versão, nada vai para o cache"
    );
    p.stop();
}

#[tokio::test]
async fn offline_serves_only_cached_blocks_and_fails_fast_elsewhere() {
    let size = 10 * MB;
    let (m, base) = mock(size).await;
    let dir = TmpDir::new("offline");
    let cache = Arc::new(BlockCache::open(&dir.0, 64 * MB as u64).unwrap());
    let res = resolver(&[(ID, info(size, "r1"))]);
    // Online: carrega os 2 primeiros blocos.
    let on = proxy::start_with(drive(&base), cache.clone(), cfg(res.clone(), false))
        .await
        .unwrap();
    let (_, _, got) = fetch(&on.video_url(ID), Some(format!("bytes=0-{}", 4 * MB - 1))).await;
    assert!(got.is_ok());
    settle().await;
    on.stop();

    let (meta0, media0) = (m.meta_requests.load(SeqCst), m.media_requests.load(SeqCst));
    let off = proxy::start_with(drive(&base), cache.clone(), cfg(res, true))
        .await
        .unwrap();
    let o = off.state.open(ID).await.unwrap();
    assert!(o.cache_only);
    let (size_r, ranges) = off.state.cached_ranges(ID).await.unwrap();
    assert_eq!(
        (size_r, ranges),
        (size as u64, vec![(0, 4 * MB as u64 - 1)])
    );
    // dentro do cache: toca
    let (st, _, got) = fetch(
        &off.video_url(ID),
        Some(format!("bytes=100-{}", 4 * MB - 1)),
    )
    .await;
    assert_eq!(st, 206);
    assert!(got.unwrap() == pattern(size, 7)[100..4 * MB].to_vec());
    // fora do cache: falha rápida, sem tentativas
    let t = Instant::now();
    let (st, _, got) = fetch(&off.video_url(ID), Some(format!("bytes={}-", 6 * MB))).await;
    assert_eq!(st, 503, "erro HTTP limpo");
    let _ = got;
    assert!(
        t.elapsed() < Duration::from_secs(5),
        "falhou em {:?}",
        t.elapsed()
    );
    let f = off.state.last_failure(ID).unwrap();
    assert_eq!(
        (f.kind, f.retry),
        (FailureKind::OfflineUncached, RetryHint::WhenOnline)
    );
    assert_eq!(
        (m.meta_requests.load(SeqCst), m.media_requests.load(SeqCst)),
        (meta0, media0),
        "nenhuma requisição ao Drive sem conexão"
    );
    off.stop();
}

/// Porta local sem ninguém escutando (conexão recusada = rede indisponível).
async fn dead_base() -> String {
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let a = l.local_addr().unwrap();
    drop(l);
    format!("http://{a}")
}

#[tokio::test]
async fn network_down_falls_back_to_cache_quickly() {
    let size = 6 * MB;
    let dir = TmpDir::new("netdown");
    let cache = Arc::new(BlockCache::open(&dir.0, 64 * MB as u64).unwrap());
    let base = dead_base().await;
    let p = proxy::start_with(
        drive(&base),
        cache.clone(),
        cfg(resolver(&[(ID, info(size, "r1"))]), false),
    )
    .await
    .unwrap();
    let t = Instant::now();
    let o = p.state.open(ID).await.unwrap();
    assert!(
        o.cache_only,
        "rede caiu: segue só com o cache da versão conhecida"
    );
    assert!(t.elapsed() < Duration::from_secs(5), "{:?}", t.elapsed());
    let (st, _, _) = fetch(&p.video_url(ID), Some("bytes=0-".into())).await;
    assert_eq!(st, 503);
    assert_eq!(
        p.state.last_failure(ID).unwrap().kind,
        FailureKind::OfflineUncached
    );
    p.stop();

    // Sem lista de permissão (ferramentas), não há versão local: falha de rede, recuperável.
    let p = proxy::start(drive(&base), cache).await.unwrap();
    let t = Instant::now();
    assert_eq!(p.state.open(ID).await.unwrap_err(), FailureKind::Network);
    assert!(t.elapsed() < Duration::from_secs(5));
    assert_eq!(p.state.last_failure(ID).unwrap().retry, RetryHint::Auto);
    p.stop();
}

#[tokio::test]
async fn definitive_and_recoverable_errors_are_classified() {
    let size = 3 * MB;
    let dir = TmpDir::new("errs");
    let cache = Arc::new(BlockCache::open(&dir.0, 64 * MB as u64).unwrap());
    let res = resolver(&[(ID, info(size, "r1"))]);
    let cases: Vec<(&str, Setup, FailureKind)> = vec![
        (
            "lixeira",
            Box::new(|r: &mut Remote| r.trashed = true),
            FailureKind::NotFound,
        ),
        (
            "removido",
            Box::new(|r: &mut Remote| r.gone = true),
            FailureKind::NotFound,
        ),
        (
            "bloqueado",
            Box::new(|r: &mut Remote| r.can_download = false),
            FailureKind::Forbidden,
        ),
        (
            "ocupado",
            Box::new(|r: &mut Remote| r.always_503 = true),
            FailureKind::UpstreamBusy,
        ),
    ];
    for (name, setup, want) in cases {
        let (m, base) = mock(size).await;
        setup(&mut m.remote.lock().unwrap());
        let p = proxy::start_with(drive(&base), cache.clone(), cfg(res.clone(), false))
            .await
            .unwrap();
        let t = Instant::now();
        assert_eq!(p.state.open(ID).await.unwrap_err(), want, "{name}");
        assert!(
            t.elapsed() < Duration::from_secs(5),
            "{name}: {:?}",
            t.elapsed()
        );
        p.stop();
    }
    // token recusado mesmo após renovação → autorização (definitivo)
    let (_, base) = mock(size).await;
    let bad = DriveClient::with_api_base(TokenProvider::fixed_for_test("token-errado"), &base);
    let p = proxy::start_with(bad, cache, cfg(res, false))
        .await
        .unwrap();
    assert_eq!(p.state.open(ID).await.unwrap_err(), FailureKind::Auth);
    assert_eq!(p.state.last_failure(ID).unwrap().retry, RetryHint::Never);
    p.stop();
}

type Setup = Box<dyn Fn(&mut Remote)>;

/// Captura de logs para conferir que ids, chave e URLs nunca aparecem.
#[derive(Clone, Default)]
struct Captured(Arc<Mutex<Vec<u8>>>);
impl std::io::Write for Captured {
    fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(b);
        Ok(b.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[tokio::test]
async fn logs_never_contain_ids_keys_or_urls() {
    let cap = Captured::default();
    let w = cap.clone();
    let sub = tracing_subscriber::fmt()
        .with_max_level(tracing::Level::TRACE)
        .with_writer(move || w.clone())
        .with_ansi(false)
        .finish();
    // Global: os logs de todas as threads (e dos outros testes deste binário) são conferidos.
    tracing::subscriber::set_global_default(sub).unwrap();

    let size = 5 * MB;
    let (m, base) = mock(size).await;
    let dir = TmpDir::new("logs");
    let cache = Arc::new(BlockCache::open(&dir.0, 64 * MB as u64).unwrap());
    let p = proxy::start_with(
        drive(&base),
        cache.clone(),
        cfg(resolver(&[(ID, info(size, "r1"))]), false),
    )
    .await
    .unwrap();
    let _ = fetch(&p.video_url(ID), Some("bytes=0-".into())).await; // sucesso
    let _ = fetch(&p.video_url("IdForaDaBiblioteca999"), None).await; // 404
    m.remote.lock().unwrap().lie_total = true;
    settle().await; // gravações de blocos do pedido anterior terminam antes de limpar
    cache.clear().unwrap();
    let _ = fetch(&p.video_url(ID), Some("bytes=0-".into())).await; // divergência
    let key_part = p.base_url().rsplit('/').next().unwrap().to_string();
    let url = p.video_url(ID);
    p.stop();
    // rede indisponível
    let dead = dead_base().await;
    let p2 = proxy::start_with(
        drive(&dead),
        cache,
        cfg(resolver(&[(ID, info(size, "r1"))]), false),
    )
    .await
    .unwrap();
    let _ = p2.state.open(ID).await;
    let key2 = p2.base_url().rsplit('/').next().unwrap().to_string();
    p2.stop();

    let logs = String::from_utf8(cap.0.lock().unwrap().clone()).unwrap();
    assert!(
        logs.contains("reprodução: falha"),
        "os eventos foram registrados:\n{logs}"
    );
    for secret in [
        ID,
        "IdForaDaBiblioteca999",
        key_part.as_str(),
        key2.as_str(),
        url.as_str(),
        "test-token",
        "/files/",
    ] {
        assert!(!logs.contains(secret), "log contém {secret:?}:\n{logs}");
    }
}

#[cfg(not(feature = "diagnostics"))]
#[tokio::test]
async fn stats_route_is_not_compiled_without_diagnostics_feature() {
    // Mesmo pedindo, sem a feature a rota não existe (o app nunca habilita a feature).
    let (_, base) = mock(MB).await;
    let dir = TmpDir::new("nostats");
    let cache = Arc::new(BlockCache::open(&dir.0, 8 * MB as u64).unwrap());
    let p = proxy::start_with(
        drive(&base),
        cache,
        ProxyConfig {
            resolver: None,
            offline: false,
            diagnostics: true,
        },
    )
    .await
    .unwrap();
    let (st, _, _) = fetch(&format!("{}/stats", p.base_url()), None).await;
    assert_eq!(st, 404);
    p.stop();
}
