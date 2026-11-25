//! Proxy local de streaming: o <video> pede trechos em http://127.0.0.1, o proxy
//! atende do cache ou do Drive (com o token só aqui dentro) e grava blocos no cache.
//!
//! Garantias:
//! - Escuta só em 127.0.0.1, porta aleatória, chave aleatória por sessão na URL,
//!   checagem do Host (anti DNS-rebinding). Sem rota que liste arquivos. Sem CORS nas
//!   respostas de mídia (o `<video>` não precisa).
//! - Lista de permissão (`MediaResolver`): no app, só vídeos que são aulas visíveis da
//!   biblioteca ativa são servidos; qualquer outro id recebe 404 sem consultar o Drive.
//! - Versão fixada por abertura: cada aula é "fixada" numa revisão do Drive
//!   (`headRevisionId`). Os trechos são baixados de `revisions/{rev}?alt=media`, cujo conteúdo
//!   é imutável, e cada bloco do cache é gravado sob a chave dessa revisão — blocos de
//!   versões diferentes nunca se misturam, mesmo se o arquivo for substituído no Drive no
//!   meio da transferência. Arquivo sem revisão conhecida: transmitido sem cache.
//! - Leitura sob demanda: a resposta é um stream com contrapressão; se o player
//!   abandona a conexão (seek), o stream é descartado e a conexão com o Drive fecha.
//! - Falha rápida: abrir um trecho tem prazo curto; queda no meio do trecho retoma no
//!   máximo 3 vezes; sem rede, só o que está no cache é servido.
//! - Logs sem ids, URLs ou tokens.

use crate::cache::{BlockCache, BlockKey, BLOCK_SIZE};
use crate::drive::{
    DriveApiError, DriveClient, DriveFile, NetworkError, UnauthorizedError, UpstreamBusyError,
};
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
use serde::Serialize;
use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Retomadas máximas de um trecho cuja conexão caiu no meio.
const MAX_RESUMES: u32 = 3;

/// Metadados locais (da última sincronização) de um vídeo permitido.
#[derive(Debug, Clone, PartialEq)]
pub struct MediaInfo {
    pub size: Option<u64>,
    pub md5: Option<String>,
    pub head_revision_id: Option<String>,
    pub extension: Option<String>,
    pub mime_type: String,
}

/// Decide quais ids podem ser servidos. `Ok(None)` = não permitido.
/// Chamado fora do runtime assíncrono (`spawn_blocking`): pode consultar o banco.
pub trait MediaResolver: Send + Sync + 'static {
    fn resolve(&self, file_id: &str) -> anyhow::Result<Option<MediaInfo>>;
}

pub struct ProxyConfig {
    /// `None` = sem lista de permissão (somente ferramentas da Etapa 0 e testes).
    pub resolver: Option<Arc<dyn MediaResolver>>,
    /// Sessão sem conexão: nenhuma requisição ao Drive; só o cache é servido.
    pub offline: bool,
    /// Rota `/stats` (só existe se o crate for compilado com a feature `diagnostics`).
    pub diagnostics: bool,
}

impl Default for ProxyConfig {
    fn default() -> Self {
        Self {
            resolver: None,
            offline: false,
            diagnostics: cfg!(feature = "diagnostics"),
        }
    }
}

/// Categoria de falha de reprodução (exposta à interface; sem ids nem mensagens do Drive).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum FailureKind {
    /// Queda/timeout de rede.
    Network,
    /// Drive ocupado (429/5xx) após as tentativas.
    UpstreamBusy,
    /// Sem conexão e o trecho não está no cache.
    OfflineUncached,
    /// O conteúdo remoto não corresponde à versão fixada (revisão expurgada, tamanho divergente).
    Changed,
    /// Autorização expirada/revogada.
    Auth,
    /// Sem permissão / download bloqueado.
    Forbidden,
    /// Removido do Drive ou fora da biblioteca.
    NotFound,
    /// Arquivo sem conteúdo binário reproduzível.
    Unsupported,
    Internal,
}

/// O que a interface pode fazer diante da falha.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RetryHint {
    /// Recuperável: tentativas automáticas limitadas.
    Auto,
    /// Recuperável uma vez, refazendo a abertura (nova fixação de versão).
    Reopen,
    /// Só faz sentido tentar quando a conexão voltar.
    WhenOnline,
    /// Definitivo: não tentar automaticamente.
    Never,
}

impl FailureKind {
    pub fn retry(self) -> RetryHint {
        match self {
            Self::Network | Self::UpstreamBusy => RetryHint::Auto,
            Self::Changed => RetryHint::Reopen,
            Self::OfflineUncached => RetryHint::WhenOnline,
            Self::Auth | Self::Forbidden | Self::NotFound | Self::Unsupported | Self::Internal => {
                RetryHint::Never
            }
        }
    }
    fn status(self) -> StatusCode {
        match self {
            Self::Network | Self::UpstreamBusy | Self::OfflineUncached => {
                StatusCode::SERVICE_UNAVAILABLE
            }
            Self::Changed => StatusCode::CONFLICT,
            Self::Auth => StatusCode::UNAUTHORIZED,
            Self::Forbidden => StatusCode::FORBIDDEN,
            Self::NotFound => StatusCode::NOT_FOUND,
            Self::Unsupported => StatusCode::UNSUPPORTED_MEDIA_TYPE,
            Self::Internal => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }
}

/// Classifica um erro do cliente do Drive. Nunca usa a mensagem para exibição.
pub fn classify(e: &anyhow::Error) -> FailureKind {
    if let Some(d) = e.downcast_ref::<DriveApiError>() {
        return match d.status {
            401 => FailureKind::Auth,
            403 => FailureKind::Forbidden,
            404 | 410 => FailureKind::NotFound,
            416 => FailureKind::Changed,
            _ => FailureKind::Internal,
        };
    }
    if e.downcast_ref::<UnauthorizedError>().is_some() {
        return FailureKind::Auth;
    }
    if e.downcast_ref::<UpstreamBusyError>().is_some() {
        return FailureKind::UpstreamBusy;
    }
    if e.downcast_ref::<NetworkError>().is_some() || e.downcast_ref::<reqwest::Error>().is_some() {
        return FailureKind::Network;
    }
    let msg = format!("{e:#}");
    if msg.contains("faça login novamente")
        || msg.contains("falha ao renovar token")
        || msg.contains("nenhuma conta conectada")
    {
        return FailureKind::Auth;
    }
    FailureKind::Internal
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct Failure {
    pub kind: FailureKind,
    pub retry: RetryHint,
    #[serde(skip)]
    pub at: Instant,
}

/// De onde vêm os bytes de uma aula aberta.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Source {
    /// Revisão imutável: download por revisão e cache sob a chave dela.
    Revision(String),
    /// Sem revisão conhecida: download do arquivo atual, SEM cache.
    Unpinned,
}

/// Versão fixada de uma aula para esta sessão do proxy.
#[derive(Debug, Clone)]
pub struct Pinned {
    pub size: u64,
    pub content_type: String,
    pub source: Source,
    /// Sem conexão: só o cache.
    pub cache_only: bool,
    /// A versão no Drive difere da registrada na última sincronização.
    pub changed_since_sync: bool,
}

impl Pinned {
    /// Identidade de versão dos blocos no cache (None = não usar cache).
    pub fn version_key(&self) -> Option<String> {
        match &self.source {
            Source::Revision(r) => Some(version_key_for_revision(r)),
            Source::Unpinned => None,
        }
    }
    fn revision(&self) -> Option<&str> {
        match &self.source {
            Source::Revision(r) => Some(r),
            Source::Unpinned => None,
        }
    }
}

pub fn version_key_for_revision(rev: &str) -> String {
    format!("rev:{rev}")
}

/// Resultado público de abrir uma aula (sem ids).
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OpenInfo {
    pub size: u64,
    pub cache_only: bool,
    pub cacheable: bool,
    pub changed_since_sync: bool,
}

pub struct ProxyState {
    pub drive: DriveClient,
    pub cache: Arc<BlockCache>,
    pub stats: Stats,
    key: String,
    port: u16,
    resolver: Option<Arc<dyn MediaResolver>>,
    offline: AtomicBool,
    pins: Mutex<HashMap<String, Pinned>>,
    failures: Mutex<HashMap<String, Failure>>,
}

pub struct ProxyHandle {
    pub state: Arc<ProxyState>,
    pub addr: SocketAddr,
    shutdown: Option<tokio::sync::oneshot::Sender<()>>,
}

impl ProxyHandle {
    /// URL base, ex.: http://127.0.0.1:53211/AbC.../  (contém a chave: não registrar em logs)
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

/// Proxy sem lista de permissão (ferramentas da Etapa 0 e testes).
pub async fn start(drive: DriveClient, cache: Arc<BlockCache>) -> Result<ProxyHandle> {
    start_with(drive, cache, ProxyConfig::default()).await
}

pub async fn start_with(
    drive: DriveClient,
    cache: Arc<BlockCache>,
    config: ProxyConfig,
) -> Result<ProxyHandle> {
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
        resolver: config.resolver,
        offline: AtomicBool::new(config.offline),
        pins: Mutex::new(HashMap::new()),
        failures: Mutex::new(HashMap::new()),
    });
    #[allow(unused_mut)]
    let mut app = Router::new().route("/{key}/v/{id}", get(serve_media).head(serve_media));
    #[cfg(feature = "diagnostics")]
    if config.diagnostics {
        app = app.route("/{key}/stats", get(diagnostics::serve_stats));
    }
    let _ = config.diagnostics;
    let app = app.with_state(state.clone());
    let (tx, rx) = tokio::sync::oneshot::channel();
    tokio::spawn(async move {
        let _ = axum::serve(listener, app)
            .with_graceful_shutdown(async {
                let _ = rx.await;
            })
            .await;
    });
    tracing::info!("proxy de streaming ativo em 127.0.0.1");
    Ok(ProxyHandle {
        state,
        addr,
        shutdown: Some(tx),
    })
}

fn authorized(st: &ProxyState, key: &str, headers: &HeaderMap) -> bool {
    let host_ok = headers
        .get(header::HOST)
        .and_then(|h| h.to_str().ok())
        .map(|h| h == format!("127.0.0.1:{}", st.port) || h == format!("localhost:{}", st.port))
        .unwrap_or(false);
    // comparação em tempo constante
    let key_ok = key.len() == st.key.len()
        && key
            .bytes()
            .zip(st.key.bytes())
            .fold(0u8, |acc, (a, b)| acc | (a ^ b))
            == 0;
    host_ok && key_ok
}

#[cfg(feature = "diagnostics")]
mod diagnostics {
    use super::*;

    /// Só ferramentas da Etapa 0 (harness lê via fetch a partir de outra origem).
    pub(super) async fn serve_stats(
        State(st): State<Arc<ProxyState>>,
        Path(key): Path<String>,
        headers: HeaderMap,
    ) -> Response {
        if !authorized(&st, &key, &headers) {
            return StatusCode::NOT_FOUND.into_response();
        }
        let body = serde_json::json!({ "stats": st.stats.snapshot(), "cache": st.cache.usage() });
        let mut r = axum::Json(body).into_response();
        r.headers_mut().insert(
            header::ACCESS_CONTROL_ALLOW_ORIGIN,
            HeaderValue::from_static("*"),
        );
        r
    }
}

fn content_type(ext: Option<&str>, mime: &str) -> String {
    let ext = ext.unwrap_or("").to_ascii_lowercase();
    // O Drive às vezes rotula .mkv/.m4v de forma genérica; corrige pelos casos comuns.
    match ext.as_str() {
        "mp4" | "m4v" => "video/mp4".into(),
        "webm" => "video/webm".into(),
        "mkv" => "video/x-matroska".into(),
        "mov" => "video/quicktime".into(),
        "pdf" => "application/pdf".into(),
        "vtt" => "text/vtt".into(),
        _ => mime.to_string(),
    }
}

/// Fixa a versão a partir dos metadados atuais do Drive.
fn pin_remote(
    f: &DriveFile,
    local: Option<&MediaInfo>,
) -> std::result::Result<Pinned, FailureKind> {
    if f.trashed {
        return Err(FailureKind::NotFound);
    }
    if !f.can_download() {
        return Err(FailureKind::Forbidden);
    }
    let Some(size) = f.size else {
        return Err(FailureKind::Unsupported);
    };
    let source = match &f.head_revision_id {
        Some(r) if !r.is_empty() => Source::Revision(r.clone()),
        _ => Source::Unpinned,
    };
    let changed_since_sync = local.is_some_and(|l| {
        l.head_revision_id != f.head_revision_id
            || (l.md5.is_some() && f.md5_checksum.is_some() && l.md5 != f.md5_checksum)
            || l.size != Some(size)
    });
    Ok(Pinned {
        size,
        content_type: content_type(f.file_extension.as_deref(), &f.mime_type),
        source,
        cache_only: false,
        changed_since_sync,
    })
}

/// Fixa a versão a partir do banco local (sem rede): só o cache dessa revisão é usado.
fn pin_local(l: &MediaInfo) -> std::result::Result<Pinned, FailureKind> {
    let Some(size) = l.size else {
        return Err(FailureKind::Unsupported);
    };
    let Some(rev) = l.head_revision_id.clone().filter(|r| !r.is_empty()) else {
        // Sem revisão conhecida não há como identificar blocos com segurança.
        return Err(FailureKind::OfflineUncached);
    };
    Ok(Pinned {
        size,
        content_type: content_type(l.extension.as_deref(), &l.mime_type),
        source: Source::Revision(rev),
        cache_only: true,
        changed_since_sync: false,
    })
}

impl ProxyState {
    pub fn is_offline(&self) -> bool {
        self.offline.load(Ordering::Relaxed)
    }

    fn record(&self, id: &str, kind: FailureKind) {
        Stats::add(&self.stats.errors, 1);
        tracing::warn!("reprodução: falha {kind:?}");
        self.failures.lock().unwrap().insert(
            id.to_string(),
            Failure {
                kind,
                retry: kind.retry(),
                at: Instant::now(),
            },
        );
    }

    fn clear_failure(&self, id: &str) {
        self.failures.lock().unwrap().remove(id);
    }

    /// Última falha registrada para o id (None = nenhuma desde a última abertura/sucesso).
    pub fn last_failure(&self, id: &str) -> Option<Failure> {
        self.failures.lock().unwrap().get(id).copied()
    }

    /// Esquece as versões fixadas (troca de biblioteca, nova classificação).
    pub fn forget_pins(&self) {
        self.pins.lock().unwrap().clear();
    }

    /// Consulta a lista de permissão. Sem resolver (ferramentas), tudo é permitido.
    async fn allowed(&self, id: &str) -> std::result::Result<Option<MediaInfo>, FailureKind> {
        let Some(r) = self.resolver.clone() else {
            return Ok(None);
        };
        let owned = id.to_string();
        match tokio::task::spawn_blocking(move || r.resolve(&owned)).await {
            Ok(Ok(Some(info))) => Ok(Some(info)),
            Ok(Ok(None)) => Err(FailureKind::NotFound),
            Ok(Err(e)) => {
                tracing::warn!("lista de permissão indisponível: {e}");
                Err(FailureKind::Internal)
            }
            Err(_) => Err(FailureKind::Internal),
        }
    }

    /// Abre (ou reabre) uma aula: valida a permissão e fixa a versão. Com rede, a versão vem
    /// do Drive agora; sem rede (ou se a rede falhar), da última sincronização, só cache.
    pub async fn open(&self, id: &str) -> std::result::Result<OpenInfo, FailureKind> {
        let r = self.open_inner(id).await;
        match &r {
            Ok(_) => self.clear_failure(id),
            Err(k) => self.record(id, *k),
        }
        r.map(|p| OpenInfo {
            size: p.size,
            cache_only: p.cache_only,
            cacheable: p.version_key().is_some(),
            changed_since_sync: p.changed_since_sync,
        })
    }

    async fn open_inner(&self, id: &str) -> std::result::Result<Pinned, FailureKind> {
        let local = self.allowed(id).await?;
        let pin = if self.is_offline() {
            match &local {
                Some(l) => pin_local(l)?,
                None => return Err(FailureKind::OfflineUncached),
            }
        } else {
            match self.drive.get_file_fast(id).await {
                Ok(f) => pin_remote(&f, local.as_ref())?,
                Err(e) => match (classify(&e), &local) {
                    // Rede caiu: segue só com o cache da versão conhecida.
                    (FailureKind::Network, Some(l)) => pin_local(l)?,
                    (k, _) => return Err(k),
                },
            }
        };
        self.pins
            .lock()
            .unwrap()
            .insert(id.to_string(), pin.clone());
        Ok(pin)
    }

    /// Versão fixada para servir um pedido; abre sob demanda se ainda não foi aberta.
    /// A permissão é verificada a CADA pedido (troca de biblioteca vale na hora).
    async fn pinned_for_request(&self, id: &str) -> std::result::Result<Pinned, FailureKind> {
        if self.resolver.is_some() {
            if let Err(k) = self.allowed(id).await {
                self.record(id, k);
                return Err(k);
            }
        }
        if let Some(p) = self.pins.lock().unwrap().get(id).cloned() {
            return Ok(p);
        }
        self.open(id).await?;
        self.pins
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or(FailureKind::Internal)
    }

    /// Intervalos de bytes presentes no cache para a versão fixada (ou, se a aula ainda não
    /// foi aberta, para a versão da última sincronização). None se não houver versão conhecida.
    pub async fn cached_ranges(&self, id: &str) -> Option<(u64, Vec<(u64, u64)>)> {
        let pinned = self.pins.lock().unwrap().get(id).cloned();
        let (size, ver) = match pinned {
            Some(p) => (p.size, p.version_key()?),
            None => {
                let l = self.allowed(id).await.ok()??;
                (
                    l.size?,
                    version_key_for_revision(
                        l.head_revision_id.as_deref().filter(|r| !r.is_empty())?,
                    ),
                )
            }
        };
        let blocks = size.div_ceil(BLOCK_SIZE);
        let mut out: Vec<(u64, u64)> = Vec::new();
        for b in 0..blocks {
            if self.cache.contains(&BlockKey::new(id, &ver, b)) {
                let s = b * BLOCK_SIZE;
                let e = ((b + 1) * BLOCK_SIZE).min(size) - 1;
                match out.last_mut() {
                    Some(last) if last.1 + 1 == s => last.1 = e,
                    _ => out.push((s, e)),
                }
            }
        }
        Some((size, out))
    }
}

fn failure_response(kind: FailureKind) -> Response {
    let msg = match kind {
        FailureKind::Network => "sem conexão com o Google Drive",
        FailureKind::UpstreamBusy => "Google Drive ocupado",
        FailureKind::OfflineUncached => "trecho não disponível sem conexão",
        FailureKind::Changed => "o arquivo mudou no Drive",
        FailureKind::Auth => "autorização expirada",
        FailureKind::Forbidden => "sem permissão",
        FailureKind::NotFound => "não encontrado",
        FailureKind::Unsupported => "formato não suportado",
        FailureKind::Internal => "erro interno",
    };
    (kind.status(), msg).into_response()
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
    let pin = match st.pinned_for_request(&id).await {
        Ok(p) => p,
        Err(k) => return failure_response(k),
    };
    let size = pin.size;
    let range_hdr = headers.get(header::RANGE).and_then(|v| v.to_str().ok());
    let (status, r) = match range::parse(range_hdr, size) {
        RangeReq::Full => (
            StatusCode::OK,
            ByteRange {
                start: 0,
                end: size.saturating_sub(1),
            },
        ),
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

    // Sem conexão e o início do trecho não está no cache: erro HTTP limpo (o player recebe
    // o erro na hora, em vez de uma resposta 206 interrompida).
    if pin.cache_only && size > 0 && method != Method::HEAD {
        let first = pin
            .version_key()
            .map(|v| BlockKey::new(&id, &v, r.start / BLOCK_SIZE));
        if !first.is_some_and(|k| st.cache.contains(&k)) {
            st.record(&id, FailureKind::OfflineUncached);
            return failure_response(FailureKind::OfflineUncached);
        }
    }
    let body = if method == Method::HEAD || size == 0 {
        Body::empty()
    } else {
        Body::from_stream(range_stream(st.clone(), id, pin.clone(), r))
    };
    let mut resp = Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, &pin.content_type)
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
    resp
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

/// Lê "bytes a-b/total" de um Content-Range.
fn parse_content_range(v: &str) -> Option<(u64, u64, u64)> {
    let rest = v.trim().strip_prefix("bytes ")?;
    let (range, total) = rest.split_once('/')?;
    let (a, b) = range.split_once('-')?;
    Some((
        a.trim().parse().ok()?,
        b.trim().parse().ok()?,
        total.trim().parse().ok()?,
    ))
}

/// Confere se a resposta do Drive corresponde à versão fixada e ao trecho pedido.
/// Devolve quantos bytes iniciais descartar (Drive que ignora Range e responde 200).
fn check_upstream(
    resp: &reqwest::Response,
    size: u64,
    up_pos: u64,
) -> std::result::Result<u64, FailureKind> {
    match resp.status().as_u16() {
        206 => {
            let cr = resp
                .headers()
                .get(reqwest::header::CONTENT_RANGE)
                .and_then(|v| v.to_str().ok())
                .and_then(parse_content_range);
            match cr {
                Some((a, _, total)) if a == up_pos && total == size => Ok(0),
                _ => Err(FailureKind::Changed),
            }
        }
        200 => match resp.content_length() {
            Some(n) if n == size => Ok(up_pos),
            _ => Err(FailureKind::Changed),
        },
        416 => Err(FailureKind::Changed),
        _ => Err(FailureKind::Internal),
    }
}

/// Produz os bytes [r.start, r.end] alternando entre blocos do cache e trechos
/// contínuos baixados do Drive (uma única requisição por trecho não cacheado).
fn range_stream(
    st: Arc<ProxyState>,
    id: String,
    pin: Pinned,
    r: ByteRange,
) -> impl futures_util::Stream<Item = std::io::Result<Bytes>> {
    async_stream::try_stream! {
        let mut guard = CancelGuard { stats: &st.stats, done: false };
        let size = pin.size;
        let version = pin.version_key();
        let rev = pin.revision().map(String::from);
        let first_block = r.start / BLOCK_SIZE;
        let last_block = r.end / BLOCK_SIZE;
        let mut pos = r.start; // próximo byte a entregar ao cliente
        let mut b = first_block;
        while b <= last_block {
            if let Some(ver) = &version {
                let key = BlockKey::new(&id, ver, b);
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
            }
            if pin.cache_only {
                st.record(&id, FailureKind::OfflineUncached);
                Err(std::io::Error::other("trecho fora do cache sem conexão"))?;
            }
            // Trecho contínuo de blocos não cacheados: [b, run_end].
            let mut run_end = b;
            while run_end < last_block
                && version.as_ref().is_none_or(|ver| !st.cache.contains(&BlockKey::new(&id, ver, run_end + 1)))
            {
                run_end += 1;
            }
            // Baixa a partir do início do bloco (para poder cachear o bloco inteiro)
            // até o fim do último bloco do trecho.
            let up_start = b * BLOCK_SIZE;
            let up_end = ((run_end + 1) * BLOCK_SIZE).min(size) - 1;
            let mut up_pos = up_start; // próximo byte esperado do Drive
            let mut block_buf = BytesMut::with_capacity(if version.is_some() { BLOCK_SIZE as usize } else { 0 });
            let mut cur_block = b;
            let mut resumes = 0u32;
            while up_pos <= up_end {
                Stats::add(&st.stats.upstream_requests, 1);
                let resp = match st.drive.open_media_fast(&id, rev.as_deref(), up_pos, Some(up_end)).await {
                    Ok(resp) => resp,
                    Err(e) => {
                        let mut k = classify(&e);
                        // Revisão fixada não existe mais: o arquivo mudou (reabrir fixa a nova).
                        if k == FailureKind::NotFound && rev.is_some() {
                            k = FailureKind::Changed;
                        }
                        st.record(&id, k);
                        Err(std::io::Error::other("falha ao abrir trecho"))?;
                        unreachable!();
                    }
                };
                let mut skip = match check_upstream(&resp, size, up_pos) {
                    Ok(s) => s,
                    Err(k) => {
                        // Nada desta resposta vai para o cliente nem para o cache.
                        st.record(&id, k);
                        Err(std::io::Error::other("resposta do Drive não corresponde à versão fixada"))?;
                        unreachable!();
                    }
                };
                st.clear_failure(&id);
                let mut s = resp.bytes_stream();
                let mut failed = false;
                while let Some(item) = s.next().await {
                    let mut chunk = match item {
                        Ok(c) => c,
                        Err(_) => {
                            tracing::warn!("stream do Drive interrompido; retomando");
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
                    // 1) acumula blocos completos para o cache (só com versão fixada). Antes de
                    //    entregar: se o cliente fechar logo após receber o último byte pedido,
                    //    o bloco final já foi enviado para gravação.
                    if let Some(ver) = &version {
                    let mut rest = chunk.clone();
                    while !rest.is_empty() {
                        let need = (BLOCK_SIZE as usize) - block_buf.len();
                        let take = need.min(rest.len());
                        block_buf.extend_from_slice(&rest.split_to(take));
                        let block_end = ((cur_block + 1) * BLOCK_SIZE).min(size);
                        let filled = cur_block * BLOCK_SIZE + block_buf.len() as u64;
                        if filled == block_end {
                            let data = block_buf.split().freeze();
                            let k = BlockKey::new(&id, ver, cur_block);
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
                    // 2) entrega ao cliente a parte que ele pediu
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
                }
                if !failed { break; }
                resumes += 1;
                if resumes > MAX_RESUMES {
                    st.record(&id, FailureKind::Network);
                    Err(std::io::Error::other("conexão com o Drive caiu repetidamente"))?;
                }
                Stats::add(&st.stats.upstream_resumes, 1);
                tokio::time::sleep(Duration::from_millis(300 * resumes as u64)).await;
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn content_range_parsing() {
        assert_eq!(parse_content_range("bytes 0-99/1000"), Some((0, 99, 1000)));
        assert_eq!(parse_content_range("bytes 5-5/6"), Some((5, 5, 6)));
        assert_eq!(parse_content_range("bytes */1000"), None);
        assert_eq!(parse_content_range("lixo"), None);
    }

    #[test]
    fn retry_hints_separate_recoverable_from_definitive() {
        use FailureKind::*;
        for k in [Network, UpstreamBusy] {
            assert_eq!(k.retry(), RetryHint::Auto);
        }
        assert_eq!(Changed.retry(), RetryHint::Reopen);
        assert_eq!(OfflineUncached.retry(), RetryHint::WhenOnline);
        for k in [Auth, Forbidden, NotFound, Unsupported, Internal] {
            assert_eq!(k.retry(), RetryHint::Never, "{k:?}");
        }
    }

    #[test]
    fn classify_typed_errors() {
        let api = |status| {
            anyhow::Error::new(DriveApiError {
                status,
                reason: "x".into(),
                body: String::new(),
            })
        };
        assert_eq!(classify(&api(404)), FailureKind::NotFound);
        assert_eq!(classify(&api(403)), FailureKind::Forbidden);
        assert_eq!(classify(&api(401)), FailureKind::Auth);
        assert_eq!(
            classify(&anyhow::Error::new(UnauthorizedError)),
            FailureKind::Auth
        );
        assert_eq!(
            classify(&anyhow::Error::new(UpstreamBusyError("503".into()))),
            FailureKind::UpstreamBusy
        );
        assert_eq!(
            classify(&anyhow::Error::new(NetworkError("x".into()))),
            FailureKind::Network
        );
        assert_eq!(
            classify(&anyhow::anyhow!(
                "autorização revogada ou expirada — faça login novamente (400)"
            )),
            FailureKind::Auth
        );
        assert_eq!(
            classify(&anyhow::anyhow!("outra coisa")),
            FailureKind::Internal
        );
    }

    #[test]
    fn pin_remote_and_local_rules() {
        let f = DriveFile {
            id: "f".into(),
            mime_type: "video/mp4".into(),
            size: Some(10),
            md5_checksum: Some("m1".into()),
            head_revision_id: Some("r1".into()),
            file_extension: Some("mp4".into()),
            ..Default::default()
        };
        let local = MediaInfo {
            size: Some(10),
            md5: Some("m1".into()),
            head_revision_id: Some("r1".into()),
            extension: Some("mp4".into()),
            mime_type: "video/mp4".into(),
        };
        let p = pin_remote(&f, Some(&local)).unwrap();
        assert_eq!(p.source, Source::Revision("r1".into()));
        assert!(!p.changed_since_sync && !p.cache_only);
        assert_eq!(p.version_key().as_deref(), Some("rev:r1"));
        // versão nova no Drive: fixa a remota e sinaliza
        let newer = DriveFile {
            head_revision_id: Some("r2".into()),
            md5_checksum: Some("m2".into()),
            ..f.clone()
        };
        let p2 = pin_remote(&newer, Some(&local)).unwrap();
        assert_eq!(p2.version_key().as_deref(), Some("rev:r2"));
        assert!(p2.changed_since_sync);
        // sem revisão: transmite sem cache
        let unpinned = DriveFile {
            head_revision_id: None,
            ..f.clone()
        };
        assert_eq!(pin_remote(&unpinned, None).unwrap().version_key(), None);
        // lixeira / download bloqueado / sem tamanho
        assert_eq!(
            pin_remote(
                &DriveFile {
                    trashed: true,
                    ..f.clone()
                },
                None
            )
            .unwrap_err(),
            FailureKind::NotFound
        );
        let blocked = DriveFile {
            capabilities: Some(crate::drive::Capabilities {
                can_download: Some(false),
            }),
            ..f.clone()
        };
        assert_eq!(
            pin_remote(&blocked, None).unwrap_err(),
            FailureKind::Forbidden
        );
        assert_eq!(
            pin_remote(
                &DriveFile {
                    size: None,
                    ..f.clone()
                },
                None
            )
            .unwrap_err(),
            FailureKind::Unsupported
        );
        // local: só cache, mesma chave que a remota inalterada
        let l = pin_local(&local).unwrap();
        assert!(l.cache_only);
        assert_eq!(l.version_key(), p.version_key());
        assert_eq!(
            pin_local(&MediaInfo {
                head_revision_id: None,
                ..local.clone()
            })
            .unwrap_err(),
            FailureKind::OfflineUncached
        );
    }
}
