//! Simulador local da Drive API (somente testes/Etapa 0): serve arquivos do disco
//! com a mesma semântica de `files.get` e `alt=media` + Range. Não copia nada.

use crate::range::{self, RangeReq};
use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncSeekExt};

pub const TEST_TOKEN: &str = "test-token";

/// Sobe o simulador. `files`: (id, caminho). Retorna a URL base da "API".
pub async fn serve_local_files(files: Vec<(String, PathBuf)>) -> anyhow::Result<String> {
    let map: Arc<HashMap<String, PathBuf>> = Arc::new(files.into_iter().collect());
    let app = Router::new()
        .route("/files/{id}", get(handler))
        .route("/files/{id}/revisions/{rev}", get(revision_handler))
        .with_state(map);
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
    let base = format!("http://{}", l.local_addr()?);
    tokio::spawn(async move {
        let _ = axum::serve(l, app).await;
    });
    Ok(base)
}

/// Download por revisão: o simulador tem uma única revisão por arquivo (a atual).
async fn revision_handler(
    State(map): State<Arc<HashMap<String, PathBuf>>>,
    Path((id, _rev)): Path<(String, String)>,
    Query(q): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Response {
    handler(State(map), Path(id), Query(q), headers).await
}

async fn handler(
    State(map): State<Arc<HashMap<String, PathBuf>>>,
    Path(id): Path<String>,
    Query(q): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Response {
    if headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()) != Some(&format!("Bearer {TEST_TOKEN}")) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let Some(path) = map.get(&id) else { return StatusCode::NOT_FOUND.into_response() };
    let Ok(meta) = tokio::fs::metadata(path).await else { return StatusCode::NOT_FOUND.into_response() };
    let size = meta.len();
    if q.get("alt").map(String::as_str) != Some("media") {
        let name = path.file_name().unwrap().to_string_lossy().to_string();
        let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
        let mime = match ext.as_str() {
            "mp4" | "m4v" => "video/mp4",
            "mkv" => "video/x-matroska",
            "webm" => "video/webm",
            "pdf" => "application/pdf",
            _ => "application/octet-stream",
        };
        let mtime = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
        return axum::Json(serde_json::json!({
            "id": id, "name": name, "mimeType": mime, "size": size.to_string(),
            "md5Checksum": format!("local-{size}-{mtime}"), "headRevisionId": format!("local-rev-{size}-{mtime}"), "fileExtension": ext,
            "capabilities": {"canDownload": true}
        }))
        .into_response();
    }
    let r = match range::parse(headers.get(header::RANGE).and_then(|v| v.to_str().ok()), size) {
        RangeReq::Partial(r) => r,
        RangeReq::Full => range::ByteRange { start: 0, end: size - 1 },
        RangeReq::Unsatisfiable => return StatusCode::RANGE_NOT_SATISFIABLE.into_response(),
    };
    let path = path.clone();
    let stream = async_stream::try_stream! {
        let mut f = tokio::fs::File::open(&path).await?;
        f.seek(std::io::SeekFrom::Start(r.start)).await?;
        let mut left = r.len();
        let mut buf = vec![0u8; 64 * 1024];
        while left > 0 {
            let n = f.read(&mut buf[..(left as usize).min(64 * 1024)]).await?;
            if n == 0 { break; }
            left -= n as u64;
            yield bytes::Bytes::copy_from_slice(&buf[..n]);
        }
        let _: Option<std::io::Error> = None;
    };
    let stream: std::pin::Pin<Box<dyn futures_util::Stream<Item = std::io::Result<bytes::Bytes>> + Send>> = Box::pin(stream);
    Response::builder()
        .status(StatusCode::PARTIAL_CONTENT)
        .header(header::CONTENT_RANGE, format!("bytes {}-{}/{}", r.start, r.end, size))
        .header(header::CONTENT_LENGTH, r.len())
        .body(Body::from_stream(stream))
        .unwrap()
}
