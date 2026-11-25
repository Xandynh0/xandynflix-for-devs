//! Investigação (Etapa 4.1): que identificador de versão o Drive devolve nas respostas de
//! download, e se o download por revisão (`revisions/{rev}?alt=media`) aceita Range e entrega
//! exatamente o conteúdo do arquivo.
//!
//! Somente leitura. A saída traz apenas nomes de cabeçalhos, booleanos e números — nenhum
//! id, título, token ou valor de cabeçalho.

use anyhow::Result;
use base64::Engine;
use estudos_core::drive::DriveClient;
use md5::{Digest, Md5};
use serde_json::{json, Value};
use std::time::Instant;

const VERSION_HEADERS: &[&str] = &[
    "etag",
    "x-goog-hash",
    "x-goog-generation",
    "x-goog-metageneration",
    "x-goog-stored-content-length",
    "last-modified",
    "content-md5",
    "x-guploader-uploadid",
];

fn header_report(resp: &reqwest::Response, md5_hex: &str, rev: &str) -> Value {
    let md5_b64 = hex::decode(md5_hex).map(|b| base64::engine::general_purpose::STANDARD.encode(b)).unwrap_or_default();
    let mut names: Vec<String> = resp.headers().keys().map(|k| k.as_str().to_string()).collect();
    names.sort();
    names.dedup();
    let mut version = serde_json::Map::new();
    for h in VERSION_HEADERS {
        let vals: Vec<String> = resp.headers().get_all(*h).iter().filter_map(|v| v.to_str().ok().map(String::from)).collect();
        if vals.is_empty() {
            version.insert((*h).into(), json!({"present": false}));
            continue;
        }
        let joined = vals.join(",");
        version.insert(
            (*h).into(),
            json!({
                "present": true,
                "len": joined.len(),
                "contains_md5_hex": !md5_hex.is_empty() && joined.to_ascii_lowercase().contains(&md5_hex.to_ascii_lowercase()),
                "contains_md5_base64": !md5_b64.is_empty() && joined.contains(&md5_b64),
                "contains_head_revision": !rev.is_empty() && joined.contains(rev),
            }),
        );
    }
    json!({ "status": resp.status().as_u16(), "header_names": names, "version_headers": version })
}

async fn timed_bytes(f: impl std::future::Future<Output = Result<reqwest::Response>>) -> Result<(u16, Vec<u8>, u128)> {
    let t = Instant::now();
    let r = f.await?;
    let st = r.status().as_u16();
    let b = r.bytes().await?.to_vec();
    Ok((st, b, t.elapsed().as_millis()))
}

pub async fn run(drive: &DriveClient, ids: &[String], full_md5_max_bytes: u64) -> Result<Value> {
    let mut files = Vec::new();
    for (n, id) in ids.iter().enumerate() {
        let meta = drive.get_file(id).await?;
        let md5 = meta.md5_checksum.clone().unwrap_or_default();
        let rev = meta.head_revision_id.clone().unwrap_or_default();
        let size = meta.size.unwrap_or(0);
        let mut rep = serde_json::Map::new();
        rep.insert("file".into(), json!(format!("arquivo {}", n + 1)));
        rep.insert("size_mb".into(), json!((size as f64 / 1e6 * 10.0).round() / 10.0));
        rep.insert("has_md5".into(), json!(!md5.is_empty()));
        rep.insert("has_head_revision".into(), json!(!rev.is_empty()));

        // 1) Download normal (files/{id}?alt=media): cabeçalhos de versão.
        let r = drive.open_range(id, 0, Some(65_535)).await?;
        rep.insert("files_media".into(), header_report(&r, &md5, &rev));
        let files_head = r.bytes().await?.to_vec();

        if !rev.is_empty() {
            // 2) Metadados da revisão atual.
            match drive.get_revision(id, &rev).await {
                Ok(rm) => {
                    rep.insert(
                        "revision_meta".into(),
                        json!({
                            "md5_equals_file_md5": rm.md5_checksum.as_deref() == Some(md5.as_str()),
                            "size_equals_file_size": rm.size == Some(size),
                            "keep_forever": rm.keep_forever,
                        }),
                    );
                }
                Err(e) => {
                    rep.insert("revision_meta_error".into(), json!(short_err(&e)));
                }
            }
            // 3) Download por revisão com Range: status, cabeçalhos e igualdade de bytes.
            match drive.open_revision_range(id, &rev, 0, Some(65_535)).await {
                Ok(r) => {
                    let report = header_report(&r, &md5, &rev);
                    let body = r.bytes().await?.to_vec();
                    rep.insert("revision_media".into(), report);
                    rep.insert("revision_head_equals_files_head".into(), json!(body == files_head));
                }
                Err(e) => {
                    rep.insert("revision_media_error".into(), json!(short_err(&e)));
                }
            }
            // 4) Trecho no meio do arquivo pelos dois caminhos.
            if size > 4_000_000 {
                let a = size / 2;
                let b = a + 262_143;
                let (s1, x, t1) = timed_bytes(drive.open_range(id, a, Some(b))).await?;
                let (s2, y, t2) = timed_bytes(drive.open_revision_range(id, &rev, a, Some(b))).await?;
                rep.insert(
                    "mid_range".into(),
                    json!({"files_status": s1, "revision_status": s2, "equal": x == y, "len": y.len(), "files_ms": t1, "revision_ms": t2}),
                );
            }
            // 5) Arquivo pequeno inteiro pela revisão: md5 do conteúdo = md5Checksum?
            if size > 0 && size <= full_md5_max_bytes {
                let (st, body, ms) = timed_bytes(drive.open_revision_range(id, &rev, 0, None)).await?;
                let digest = Md5::digest(&body);
                let got = hex::encode(digest);
                rep.insert(
                    "revision_full_download".into(),
                    json!({"status": st, "bytes_equal_size": body.len() as u64 == size, "md5_matches": got == md5, "ms": ms}),
                );
            }
            // 6) Revisão inexistente: qual erro o Drive devolve (revisão expurgada).
            match drive.open_revision_range(id, "0BxRevisaoInexistenteParaTeste", 0, Some(15)).await {
                Ok(r) => {
                    rep.insert("bogus_revision".into(), json!({"status": r.status().as_u16()}));
                }
                Err(e) => {
                    rep.insert("bogus_revision".into(), json!(short_err(&e)));
                }
            }
        }
        // 7) Latência do primeiro byte: 3 amostras por caminho.
        let mut lat = json!({});
        let mut fm = Vec::new();
        let mut rm = Vec::new();
        for i in 0..3u64 {
            let off = (size / 7) * (i + 1);
            let (_, _, t) = timed_bytes(drive.open_range(id, off, Some(off + 1023))).await?;
            fm.push(t);
            if !rev.is_empty() {
                let (_, _, t) = timed_bytes(drive.open_revision_range(id, &rev, off, Some(off + 1023))).await?;
                rm.push(t);
            }
        }
        lat["files_ms"] = json!(fm);
        lat["revision_ms"] = json!(rm);
        rep.insert("latency_1kb".into(), lat);
        files.push(Value::Object(rep));
    }
    Ok(json!({ "files": files }))
}

/// Erro sem URL nem id: só status e motivo da API.
fn short_err(e: &anyhow::Error) -> Value {
    match e.downcast_ref::<estudos_core::drive::DriveApiError>() {
        Some(d) => json!({"status": d.status, "reason": d.reason}),
        None => json!({"error": "falha de rede ou outra (detalhe omitido)"}),
    }
}
