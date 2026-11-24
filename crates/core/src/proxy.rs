//! Proxy local de streaming: o <video> pede trechos em http://127.0.0.1, o proxy
//! atende do cache ou do Drive (com o token só aqui dentro) e grava blocos no cache.
//!
//! Garantias:
//! - Escuta só em 127.0.0.1, porta aleatória, chave aleatória por sessão na URL,
//!   checagem do Host (anti DNS-rebinding). Sem rota que liste arquivos.
//! - Leitura sob demanda: a resposta é um stream com contrapressão; se o player
//!   abandona a conexão (seek), o stream é descartado e a conexão com o Drive fecha.
//! - Queda de rede no meio do trecho: reabre o Range a partir do byte atual.

use crate::cache::{BlockCache, BlockKey, BLOCK_SIZE};
use crate::drive::{DriveClient, DriveFile};
use crate::range::{self, ByteRange, RangeReq};
use crate::stats::Stats;
use anyhow::Result;
use axum::body::Body;
use axum::extract::{Path, State};
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use bytes::{Bytes, BytesMut};
use futures_util::StreamExt;
use rand::RngCore;
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

pub struct ProxyState {
    pub drive: DriveClient,
    pub cache: Arc<BlockCache>,
    pub stats: Stats,
    key: String,
    port: u16,
    meta: Mutex<HashMap<String, (DriveFile, Instant)>>,
}

pub struct ProxyHandle {
    pub state: Arc<ProxyState>,
    pub addr: SocketAddr,
    shutdown: Option<tokio::sync::oneshot::Sender<()>>,
}

impl ProxyHandle {
    /// URL base, ex.: http://127.0.0.1:53211/AbC.../
    pub fn base_url(&self) -> String {
        format!("http://127.0.0.1:{}/{}", self.addr.port(), self.state.key)
    }
    pub fn video_url(&self, file_id: &str) -> String {
        format!("{}/v/{}", self.base_url(), file_id)
    }
    pub fn stop(mut self) {
        if let Some(tx) = self.shutdown.take() {
            let _ = tx.send(());
        }
    }
}

pub async fn start(drive: DriveClient, cache: Arc<BlockCache>) -> Result<ProxyHandle> {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let addr = listener.local_addr()?;
    let mut k = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut k);
    let state = Arc::new(ProxyState {
        drive,
        cache,
        stats: Stats::default(),
        key: URL_SAFE_NO_PAD.encode(k),
        port: addr.port(),
        meta: Mutex::new(HashMap::new()),
    });
    let app = Router::new()
        .route("/{key}/v/{id}", get(serve_media).head(serve_media))
        .route("/{key}/stats", get(serve_stats))
        .with_state(state.clone());
    let (tx, rx) = tokio::sync::oneshot::channel();
    tokio::spawn(async move {
        let _ = axum::serve(listener, app)
            .with_graceful_shutdown(async {
                let _ = rx.await;
            })
            .await;
    });
    tracing::info!("proxy em http://{addr}");
    Ok(ProxyHandle { state, addr, shutdown: Some(tx) })
}

fn authorized(st: &ProxyState, key: &str, headers: &HeaderMap) -> bool {
    let host_ok = headers
        .get(header::HOST)
        .and_then(|h| h.to_str().ok())
        .map(|h| h == format!("127.0.0.1:{}", st.port) || h == format!("localhost:{}", st.port))
        .unwrap_or(false);
    // comparação em tempo constante
    let key_ok = key.len() == st.key.len()
        && key.bytes().zip(st.key.bytes()).fold(0u8, |acc, (a, b)| acc | (a ^ b)) == 0;
    host_ok && key_ok
}

fn cors(resp: &mut Response) {
    // A página do app (tauri.localhost) lê /stats via fetch nos testes.
    resp.headers_mut()
        .insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
}

async fn serve_stats(State(st): State<Arc<ProxyState>>, Path(key): Path<String>, headers: HeaderMap) -> Response {
    if !authorized(&st, &key, &headers) {
        return StatusCode::NOT_FOUND.into_response();
    }
    let body = serde_json::json!({ "stats": st.stats.snapshot(), "cache": st.cache.usage() });
    let mut r = axum::Json(body).into_response();
    cors(&mut r);
    r
}

impl ProxyState {
    /// Metadados com cache em memória de 10 min (evita 1 files.get por seek).
    pub async fn file_meta(&self, id: &str) -> Result<DriveFile> {
        if let Some((f, t)) = self.meta.lock().await.get(id) {
            if t.elapsed() < Duration::from_secs(600) {
                return Ok(f.clone());
            }
        }
        let f = self.drive.get_file(id).await?;
        self.meta.lock().await.insert(id.to_string(), (f.clone(), Instant::now()));
        Ok(f)
    }
}

fn content_type(f: &DriveFile) -> String {
    let ext = f.file_extension.as_deref().unwrap_or("").to_ascii_lowercase();
    // O Drive às vezes rotula .mkv/.m4v de forma genérica; corrige pelos casos comuns.
    match ext.as_str() {
        "mp4" | "m4v" => "video/mp4".into(),
        "webm" => "video/webm".into(),
        "mkv" => "video/x-matroska".into(),
        "mov" => "video/quicktime".into(),
        "pdf" => "application/pdf".into(),
        "vtt" => "text/vtt".into(),
        _ => f.mime_type.clone(),
    }
}

async fn serve_media(
    State(st): State<Arc<ProxyState>>,
    Path((key, id)): Path<(String, String)>,
    method: Method,
    headers: HeaderMap,
) -> Response {
    if !authorized(&st, &key, &headers) {
        return StatusCode::NOT_FOUND.into_response();
    }
    Stats::add(&st.stats.client_requests, 1);
    let file = match st.file_meta(&id).await {
        Ok(f) => f,
        Err(e) => {
            Stats::add(&st.stats.errors, 1);
            tracing::warn!("metadados de {id}: {e:#}");
            return error_response(&e);
        }
    };
    let Some(size) = file.size else {
        return (StatusCode::UNPROCESSABLE_ENTITY, "arquivo nativo do Google não tem conteúdo binário").into_response();
    };
    let range_hdr = headers.get(header::RANGE).and_then(|v| v.to_str().ok());
    let (status, r) = match range::parse(range_hdr, size) {
        RangeReq::Full => (StatusCode::OK, ByteRange { start: 0, end: size.saturating_sub(1) }),
        RangeReq::Partial(r) => (StatusCode::PARTIAL_CONTENT, r),
        RangeReq::Unsatisfiable => {
            let mut resp = StatusCode::RANGE_NOT_SATISFIABLE.into_response();
            resp.headers_mut().insert(
                header::CONTENT_RANGE,
                HeaderValue::from_str(&format!("bytes */{size}")).unwrap(),
            );
            return resp;
        }
    };
    tracing::debug!("{id} {} -> {}-{}", range_hdr.unwrap_or("(sem range)"), r.start, r.end);

    let body = if method == Method::HEAD || size == 0 {
        Body::empty()
    } else {
        Body::from_stream(range_stream(st.clone(), file.clone(), r))
    };
    let mut resp = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, content_type(&file))
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, if size == 0 { 0 } else { r.len() })
        .header(header::CACHE_CONTROL, "no-store")
        .body(body)
        .unwrap();
    if status == StatusCode::PARTIAL_CONTENT {
        resp.headers_mut().insert(
            header::CONTENT_RANGE,
            HeaderValue::from_str(&format!("bytes {}-{}/{}", r.start, r.end, size)).unwrap(),
        );
    }
    cors(&mut resp);
    resp
}

fn error_response(e: &anyhow::Error) -> Response {
    if let Some(d) = e.downcast_ref::<crate::drive::DriveApiError>() {
        let code = StatusCode::from_u16(d.status).unwrap_or(StatusCode::BAD_GATEWAY);
        return (code, format!("Drive: {}", d.reason)).into_response();
    }
    (StatusCode::BAD_GATEWAY, format!("{e:#}")).into_response()
}

/// Conta cancelamentos: se o stream for descartado antes do fim, o player abandonou.
struct CancelGuard<'a> {
    stats: &'a Stats,
    done: bool,
}
impl Drop for CancelGuard<'_> {
    fn drop(&mut self) {
        if !self.done {
            Stats::add(&self.stats.client_cancels, 1);
        }
    }
}

/// Produz os bytes [r.start, r.end] alternando entre blocos do cache e trechos
/// contínuos baixados do Drive (uma única requisição por trecho não cacheado).
fn range_stream(
    st: Arc<ProxyState>,
    file: DriveFile,
    r: ByteRange,
) -> impl futures_util::Stream<Item = std::io::Result<Bytes>> {
    async_stream::try_stream! {
        let mut guard = CancelGuard { stats: &st.stats, done: false };
        let size = file.size.unwrap_or(0);
        let version = file.content_version();
        let first_block = r.start / BLOCK_SIZE;
        let last_block = r.end / BLOCK_SIZE;
        let mut pos = r.start; // próximo byte a entregar ao cliente
        let mut b = first_block;
        while b <= last_block {
            let key = BlockKey::new(&file.id, &version, b);
            if let Some(data) = st.cache.get(&key).await {
                let block_start = b * BLOCK_SIZE;
                let from = (pos - block_start) as usize;
                let to = ((r.end - block_start + 1) as usize).min(data.len());
                if from < to {
                    let chunk = data.slice(from..to);
                    Stats::add(&st.stats.cache_hit_bytes, chunk.len() as u64);
                    Stats::add(&st.stats.served_bytes, chunk.len() as u64);
                    pos += chunk.len() as u64;
                    yield chunk;
                }
                b += 1;
                continue;
            }
            // Trecho contínuo de blocos não cacheados: [b, run_end].
            let mut run_end = b;
            while run_end < last_block && !st.cache.contains(&BlockKey::new(&file.id, &version, run_end + 1)) {
                run_end += 1;
            }
            // Baixa a partir do início do bloco (para poder cachear o bloco inteiro)
            // até o fim do último bloco do trecho.
            let up_start = b * BLOCK_SIZE;
            let up_end = ((run_end + 1) * BLOCK_SIZE).min(size) - 1;
            let mut up_pos = up_start; // próximo byte esperado do Drive
            let mut block_buf = BytesMut::with_capacity(BLOCK_SIZE as usize);
            let mut cur_block = b;
            let mut resumes = 0u32;
            while up_pos <= up_end {
                Stats::add(&st.stats.upstream_requests, 1);
                let resp = st.drive.open_range(&file.id, up_pos, Some(up_end)).await
                    .map_err(|e| { Stats::add(&st.stats.errors, 1); std::io::Error::other(format!("{e:#}")) })?;
                // Se o Drive ignorar o Range (200), descarta o prefixo — sinaliza no log.
                let mut skip = if resp.status() == reqwest::StatusCode::OK && up_pos > 0 {
                    tracing::warn!("Drive respondeu 200 em vez de 206 — descartando {up_pos} bytes");
                    up_pos
                } else { 0 };
                let mut s = resp.bytes_stream();
                let mut failed = false;
                while let Some(item) = s.next().await {
                    let mut chunk = match item {
                        Ok(c) => c,
                        Err(e) => {
                            tracing::warn!("stream do Drive interrompido em {up_pos}: {e}");
                            failed = true;
                            break;
                        }
                    };
                    Stats::add(&st.stats.upstream_bytes, chunk.len() as u64);
                    if skip > 0 {
                        let n = (skip as usize).min(chunk.len());
                        let _ = chunk.split_to(n);
                        skip -= n as u64;
                        if chunk.is_empty() { continue; }
                    }
                    let chunk_start = up_pos;
                    up_pos += chunk.len() as u64;
                    // 1) entrega ao cliente a parte que ele pediu
                    if up_pos > pos && chunk_start <= r.end {
                        let from = pos.saturating_sub(chunk_start) as usize;
                        let to = ((r.end + 1).min(up_pos) - chunk_start) as usize;
                        if from < to {
                            let out = chunk.slice(from..to);
                            pos += out.len() as u64;
                            Stats::add(&st.stats.served_bytes, out.len() as u64);
                            yield out;
                        }
                    }
                    // 2) acumula blocos completos para o cache
                    let mut rest = chunk;
                    while !rest.is_empty() {
                        let need = (BLOCK_SIZE as usize) - block_buf.len();
                        let take = need.min(rest.len());
                        block_buf.extend_from_slice(&rest.split_to(take));
                        let block_end = ((cur_block + 1) * BLOCK_SIZE).min(size);
                        let filled = cur_block * BLOCK_SIZE + block_buf.len() as u64;
                        if filled == block_end {
                            let data = block_buf.split().freeze();
                            let k = BlockKey::new(&file.id, &version, cur_block);
                            let len = data.len() as u64;
                            // Tarefa separada: se o player abandonar a conexão, o stream é
                            // descartado, mas a gravação termina e o índice fica consistente.
                            let st2 = st.clone();
                            tokio::spawn(async move {
                                if st2.cache.put(k, data).await {
                                    Stats::add(&st2.stats.cache_written_bytes, len);
                                }
                            });
                            cur_block += 1;
                        }
                    }
                }
                if !failed { break; }
                resumes += 1;
                if resumes > 5 {
                    Err(std::io::Error::other("conexão com o Drive caiu repetidamente"))?;
                }
                Stats::add(&st.stats.upstream_resumes, 1);
                tokio::time::sleep(Duration::from_millis(400 * resumes as u64)).await;
                // Retoma do início do bloco em construção para manter o cache consistente.
                up_pos = cur_block * BLOCK_SIZE;
                block_buf.clear();
                // `pos` já avançou; o trecho reenviado antes de `pos` é ignorado acima.
            }
            b = run_end + 1;
        }
        guard.done = true;
    }
}
