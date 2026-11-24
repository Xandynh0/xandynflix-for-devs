//! Cliente mínimo da Google Drive API v3 (somente leitura) com retry/backoff.

use crate::auth::TokenProvider;
use anyhow::{anyhow, bail, Result};
use rand::Rng;
use reqwest::{RequestBuilder, Response, StatusCode};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

const API: &str = "https://www.googleapis.com/drive/v3";
pub const FOLDER_MIME: &str = "application/vnd.google-apps.folder";
pub const SHORTCUT_MIME: &str = "application/vnd.google-apps.shortcut";

pub const FILE_FIELDS: &str = "id,name,mimeType,parents,size,md5Checksum,modifiedTime,headRevisionId,\
fileExtension,trashed,capabilities(canDownload),shortcutDetails(targetId,targetMimeType),\
videoMediaMetadata(width,height,durationMillis)";

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DriveFile {
    pub id: String,
    pub name: String,
    pub mime_type: String,
    #[serde(default)]
    pub parents: Vec<String>,
    #[serde(default, deserialize_with = "de_opt_u64")]
    pub size: Option<u64>,
    pub md5_checksum: Option<String>,
    pub modified_time: Option<String>,
    pub head_revision_id: Option<String>,
    pub file_extension: Option<String>,
    #[serde(default)]
    pub trashed: bool,
    pub capabilities: Option<Capabilities>,
    pub shortcut_details: Option<ShortcutDetails>,
    pub video_media_metadata: Option<VideoMeta>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Capabilities {
    pub can_download: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutDetails {
    pub target_id: String,
    pub target_mime_type: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoMeta {
    pub width: Option<u32>,
    pub height: Option<u32>,
    #[serde(default, deserialize_with = "de_opt_u64")]
    pub duration_millis: Option<u64>,
}

impl DriveFile {
    pub fn is_folder(&self) -> bool {
        self.mime_type == FOLDER_MIME
    }
    /// Chave de validade do conteúdo: muda quando o arquivo é substituído.
    pub fn content_version(&self) -> String {
        self.md5_checksum
            .clone()
            .or_else(|| self.head_revision_id.clone())
            .or_else(|| self.modified_time.clone())
            .unwrap_or_else(|| "v0".into())
    }
    pub fn can_download(&self) -> bool {
        self.capabilities
            .as_ref()
            .and_then(|c| c.can_download)
            .unwrap_or(true)
    }
}

// A API devolve números grandes (size, durationMillis) como string.
fn de_opt_u64<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<u64>, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum N {
        S(String),
        U(u64),
    }
    Ok(match Option::<N>::deserialize(d)? {
        Some(N::S(s)) => s.parse().ok(),
        Some(N::U(u)) => Some(u),
        None => None,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveUser {
    pub display_name: Option<String>,
    pub email_address: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    #[serde(default)]
    pub change_type: Option<String>,
    #[serde(default)]
    pub removed: bool,
    pub file_id: Option<String>,
    pub time: Option<String>,
    /// Estado atual do arquivo; ausente quando `removed` é verdadeiro.
    pub file: Option<DriveFile>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangesPage {
    pub next_page_token: Option<String>,
    pub new_start_page_token: Option<String>,
    #[serde(default)]
    pub changes: Vec<Change>,
}

/// Escapa aspas simples e barras para a linguagem de consulta do Drive.
fn escape_q(v: &str) -> String {
    v.replace('\\', "\\\\").replace('\'', "\\'")
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FileList {
    next_page_token: Option<String>,
    #[serde(default)]
    files: Vec<DriveFile>,
}

#[derive(Clone)]
pub struct DriveClient {
    http: reqwest::Client,
    tokens: Arc<TokenProvider>,
    api: String,
    /// Requisições HTTP feitas (inclui novas tentativas) — métrica de custo da sincronização.
    requests: Arc<AtomicU64>,
}

impl DriveClient {
    pub fn new(tokens: Arc<TokenProvider>) -> Self {
        Self::with_api_base(tokens, API)
    }

    /// Permite apontar para um servidor simulado nos testes.
    pub fn with_api_base(tokens: Arc<TokenProvider>, api: &str) -> Self {
        let http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .pool_idle_timeout(Duration::from_secs(90))
            .tcp_keepalive(Duration::from_secs(30))
            .build()
            .expect("http client");
        Self { http, tokens, api: api.trim_end_matches('/').to_string(), requests: Arc::new(AtomicU64::new(0)) }
    }

    pub fn tokens(&self) -> &Arc<TokenProvider> {
        &self.tokens
    }

    pub fn request_count(&self) -> u64 {
        self.requests.load(Ordering::Relaxed)
    }

    /// Envia com: token atualizado, renovação após 401, backoff exponencial em
    /// 429/5xx/403-rate-limit e erros de rede. Erros definitivos voltam com o motivo da API.
    async fn send(&self, build: impl Fn(&reqwest::Client) -> RequestBuilder) -> Result<Response> {
        let mut last_err = anyhow!("sem tentativas");
        for attempt in 0..7u32 {
            if attempt > 0 {
                let base = 500u64 * (1 << (attempt - 1)).min(32);
                let jitter = rand::thread_rng().gen_range(0..250);
                tokio::time::sleep(Duration::from_millis(base.min(16_000) + jitter)).await;
            }
            let token = self.tokens.access_token().await?;
            self.requests.fetch_add(1, Ordering::Relaxed);
            let resp = match build(&self.http).bearer_auth(&token).send().await {
                Ok(r) => r,
                Err(e) => {
                    tracing::warn!("erro de rede (tentativa {attempt}): {e}");
                    last_err = e.into();
                    continue;
                }
            };
            let status = resp.status();
            if status.is_success() || status == StatusCode::RANGE_NOT_SATISFIABLE {
                return Ok(resp);
            }
            if status == StatusCode::UNAUTHORIZED {
                tracing::info!("401 do Drive — renovando token");
                self.tokens.invalidate().await;
                last_err = anyhow!("401 Unauthorized");
                continue;
            }
            let body = resp.text().await.unwrap_or_default();
            let reason = extract_reason(&body);
            let retryable = matches!(status.as_u16(), 429 | 500 | 502 | 503 | 504)
                || (status == StatusCode::FORBIDDEN
                    && matches!(reason.as_str(), "rateLimitExceeded" | "userRateLimitExceeded"));
            if retryable {
                tracing::warn!("Drive {status} {reason} — tentando novamente");
                last_err = anyhow!("Drive {status} {reason}");
                continue;
            }
            bail!(DriveApiError { status: status.as_u16(), reason, body });
        }
        Err(last_err)
    }

    /// GET que devolve JSON. Além das regras de `send`, repete a requisição se a conexão
    /// cair durante a leitura do corpo (o `send` só cobre falhas até os cabeçalhos).
    async fn get_json<T: serde::de::DeserializeOwned>(&self, build: impl Fn(&reqwest::Client) -> RequestBuilder) -> Result<T> {
        let mut attempt = 0u32;
        loop {
            let resp = self.send(&build).await?;
            match resp.bytes().await {
                Ok(b) => return Ok(serde_json::from_slice(&b)?),
                Err(e) if attempt < 3 => {
                    attempt += 1;
                    tracing::warn!("leitura da resposta interrompida (tentativa {attempt}): {e}");
                    tokio::time::sleep(Duration::from_millis(400 * attempt as u64)).await;
                }
                Err(e) => return Err(e.into()),
            }
        }
    }

    /// Identidade da conta conectada (nome/e-mail) — exibida na interface.
    pub async fn about_user(&self) -> Result<DriveUser> {
        #[derive(Deserialize)]
        struct About {
            user: DriveUser,
        }
        let url = format!("{}/about", self.api);
        let a: About = self.get_json(|h| h.get(&url).query(&[("fields", "user(displayName,emailAddress)")])).await?;
        Ok(a.user)
    }

    pub async fn get_file(&self, id: &str) -> Result<DriveFile> {
        let url = format!("{}/files/{id}", self.api);
        self.get_json(|h| h.get(&url).query(&[("fields", FILE_FIELDS), ("supportsAllDrives", "true")])).await
    }

    /// Lista filhos (não excluídos) de vários pais numa única consulta paginada.
    pub async fn list_children(&self, parents: &[String]) -> Result<Vec<DriveFile>> {
        let clause = parents
            .iter()
            .map(|p| format!("'{}' in parents", escape_q(p)))
            .collect::<Vec<_>>()
            .join(" or ");
        self.list_query(&format!("({clause}) and trashed = false")).await
    }

    pub async fn list_query(&self, q: &str) -> Result<Vec<DriveFile>> {
        self.list_query_with(q, None, true).await
    }

    /// Pastas (não excluídas) dentro de `parent` no Meu Drive, ordenadas por nome.
    /// `parent = "root"` lista a raiz do Meu Drive.
    pub async fn list_folders(&self, parent: &str) -> Result<Vec<DriveFile>> {
        let q = format!("'{}' in parents and mimeType = '{FOLDER_MIME}' and trashed = false", escape_q(parent));
        self.list_query_with(&q, Some("name_natural"), false).await
    }

    pub async fn list_query_with(&self, q: &str, order_by: Option<&str>, all_drives: bool) -> Result<Vec<DriveFile>> {
        let url = format!("{}/files", self.api);
        let fields = format!("nextPageToken,files({FILE_FIELDS})");
        let mut out = Vec::new();
        let mut page: Option<String> = None;
        loop {
            let page_ref = page.clone();
            let list: FileList = self
                .get_json(|h| {
                    let mut r = h.get(&url).query(&[
                        ("q", q),
                        ("fields", fields.as_str()),
                        ("pageSize", "1000"),
                        ("supportsAllDrives", "true"),
                        ("includeItemsFromAllDrives", if all_drives { "true" } else { "false" }),
                    ]);
                    if let Some(o) = order_by {
                        r = r.query(&[("orderBy", o)]);
                    }
                    if let Some(p) = &page_ref {
                        r = r.query(&[("pageToken", p.as_str())]);
                    }
                    r
                })
                .await?;
            out.extend(list.files);
            match list.next_page_token {
                Some(t) => page = Some(t),
                None => break,
            }
        }
        Ok(out)
    }

    /// Marcador atual da API de mudanças ("a partir de agora").
    pub async fn start_page_token(&self) -> Result<String> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct T {
            start_page_token: String,
        }
        let url = format!("{}/changes/startPageToken", self.api);
        let t: T = self.get_json(|h| h.get(&url)).await?;
        Ok(t.start_page_token)
    }

    /// Uma página da API de mudanças, restrita ao Meu Drive e incluindo remoções.
    /// `new_start_page_token` só vem na última página (documentado pelo Google).
    pub async fn list_changes(&self, page_token: &str) -> Result<ChangesPage> {
        let url = format!("{}/changes", self.api);
        let fields = format!(
            "nextPageToken,newStartPageToken,changes(changeType,removed,fileId,time,file({FILE_FIELDS}))"
        );
        self.get_json(|h| {
            h.get(&url).query(&[
                ("pageToken", page_token),
                ("pageSize", "1000"),
                ("includeRemoved", "true"),
                ("restrictToMyDrive", "true"),
                ("spaces", "drive"),
                ("fields", fields.as_str()),
            ])
        })
        .await
    }

    /// Abre uma leitura parcial do conteúdo (alt=media + Range). `end` inclusivo.
    pub async fn open_range(&self, id: &str, start: u64, end: Option<u64>) -> Result<Response> {
        let url = format!("{}/files/{id}", self.api);
        let range = match end {
            Some(e) => format!("bytes={start}-{e}"),
            None => format!("bytes={start}-"),
        };
        self.send(|h| {
            h.get(&url)
                .query(&[("alt", "media"), ("supportsAllDrives", "true")])
                .header(reqwest::header::RANGE, &range)
        })
        .await
    }

    /// Lê um intervalo inteiro para a memória (uso: inspeção de cabeçalhos de vídeo).
    pub async fn read_range(&self, id: &str, start: u64, end: u64) -> Result<bytes::Bytes> {
        let resp = self.open_range(id, start, Some(end)).await?;
        if resp.status() == StatusCode::RANGE_NOT_SATISFIABLE {
            bail!("range {start}-{end} fora do arquivo");
        }
        Ok(resp.bytes().await?)
    }
}

#[derive(Debug, thiserror::Error)]
#[error("Drive API {status}: {reason}")]
pub struct DriveApiError {
    pub status: u16,
    pub reason: String,
    pub body: String,
}

fn extract_reason(body: &str) -> String {
    serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .and_then(|v| {
            v.pointer("/error/errors/0/reason")
                .or_else(|| v.pointer("/error/status"))
                .and_then(|r| r.as_str().map(String::from))
        })
        .unwrap_or_else(|| "unknown".into())
}
