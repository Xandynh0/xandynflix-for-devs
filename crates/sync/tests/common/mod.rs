//! Drive simulado com estado para testar a sincronização.
//!
//! Emula: files.get, files.list (consulta `'a' in parents or ...`, filtro de pastas,
//! trashed = false, paginação), changes.getStartPageToken, changes.list (marcadores,
//! páginas, `removed`, estado atual do arquivo, `newStartPageToken` só na última página),
//! about. Permite injetar falhas (status HTTP, queda de conexão no corpo), atraso e
//! mutações agendadas (para simular alterações durante a varredura).
#![allow(dead_code)]

use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use bytes::Bytes;
use estudos_store::CatalogItem;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex};

pub const FOLDER: &str = "application/vnd.google-apps.folder";
pub const MY_DRIVE: &str = "myroot";

#[derive(Debug, Clone)]
pub struct FakeFile {
    pub id: String,
    pub name: String,
    pub mime: String,
    pub parent: Option<String>,
    pub size: Option<u64>,
    pub trashed: bool,
    pub explicitly_trashed: bool,
    pub version: u64,
    pub shortcut_target: Option<String>,
}

#[derive(Debug, Clone, Copy)]
pub enum Fault {
    Status(u16),
    /// Responde 200 mas a conexão cai no meio do corpo.
    Drop,
}

type Mutation = Box<dyn FnOnce(&mut FakeState) + Send>;

pub struct FakeState {
    pub files: HashMap<String, FakeFile>,
    pub changes: Vec<String>,
    pub deleted: HashSet<String>,
    next: u64,
    pub page_cap: usize,
    pub faults: VecDeque<Fault>,
    /// Falha permanente (toda requisição) — para testar erro definitivo.
    pub fail_always: Option<u16>,
    pub delay_ms: u64,
    pub scheduled: Vec<(u64, Mutation)>,
    pub list_requests: u64,
    pub total_requests: u64,
    pub cascade_trash_changes: bool,
    /// Marcadores menores que este valor são recusados (simula marcador expirado/inválido).
    pub reject_change_tokens_below: usize,
}

impl FakeState {
    fn new() -> Self {
        let mut s = Self {
            files: HashMap::new(),
            changes: vec![],
            deleted: HashSet::new(),
            next: 0,
            page_cap: 1000,
            faults: VecDeque::new(),
            fail_always: None,
            delay_ms: 0,
            scheduled: vec![],
            list_requests: 0,
            total_requests: 0,
            cascade_trash_changes: false,
            reject_change_tokens_below: 0,
        };
        s.files.insert(
            MY_DRIVE.into(),
            FakeFile { id: MY_DRIVE.into(), name: "Meu Drive".into(), mime: FOLDER.into(), parent: None, size: None, trashed: false, explicitly_trashed: false, version: 0, shortcut_target: None },
        );
        s
    }

    fn new_id(&mut self, prefix: &str) -> String {
        self.next += 1;
        format!("{prefix}{:04}", self.next)
    }

    fn push(&mut self, id: &str) {
        self.changes.push(id.to_string());
    }

    pub fn add(&mut self, parent: &str, name: &str, mime: &str, size: Option<u64>) -> String {
        let id = self.new_id(if mime == FOLDER { "F" } else { "f" });
        self.files.insert(
            id.clone(),
            FakeFile { id: id.clone(), name: name.into(), mime: mime.into(), parent: Some(parent.into()), size, trashed: false, explicitly_trashed: false, version: 1, shortcut_target: None },
        );
        self.push(&id);
        id
    }
    pub fn add_folder(&mut self, parent: &str, name: &str) -> String {
        self.add(parent, name, FOLDER, None)
    }
    pub fn add_video(&mut self, parent: &str, name: &str, size: u64) -> String {
        self.add(parent, name, "video/mp4", Some(size))
    }
    pub fn add_shortcut(&mut self, parent: &str, name: &str, target: &str) -> String {
        let id = self.add(parent, name, "application/vnd.google-apps.shortcut", None);
        self.files.get_mut(&id).unwrap().shortcut_target = Some(target.into());
        id
    }
    pub fn rename(&mut self, id: &str, name: &str) {
        let f = self.files.get_mut(id).unwrap();
        f.name = name.into();
        f.version += 1;
        self.push(id);
    }
    pub fn modify(&mut self, id: &str, size: u64) {
        let f = self.files.get_mut(id).unwrap();
        f.size = Some(size);
        f.version += 1;
        self.push(id);
    }
    /// Move (só o item gera mudança — como no Drive).
    pub fn move_to(&mut self, id: &str, parent: &str) {
        self.files.get_mut(id).unwrap().parent = Some(parent.into());
        self.push(id);
    }
    pub fn descendants(&self, id: &str) -> Vec<String> {
        let mut out = vec![];
        let mut stack = vec![id.to_string()];
        while let Some(x) = stack.pop() {
            for f in self.files.values() {
                if f.parent.as_deref() == Some(x.as_str()) {
                    out.push(f.id.clone());
                    stack.push(f.id.clone());
                }
            }
        }
        out
    }
    pub fn trash(&mut self, id: &str) {
        let desc = self.descendants(id);
        let f = self.files.get_mut(id).unwrap();
        f.trashed = true;
        f.explicitly_trashed = true;
        self.push(id);
        for d in desc {
            self.files.get_mut(&d).unwrap().trashed = true;
            if self.cascade_trash_changes {
                self.push(&d);
            }
        }
    }
    pub fn untrash(&mut self, id: &str) {
        let desc = self.descendants(id);
        let f = self.files.get_mut(id).unwrap();
        f.trashed = false;
        f.explicitly_trashed = false;
        self.push(id);
        for d in desc {
            let df = self.files.get_mut(&d).unwrap();
            if !df.explicitly_trashed {
                df.trashed = false;
            }
            if self.cascade_trash_changes {
                self.push(&d);
            }
        }
    }
    /// Exclusão definitiva (item e descendentes), cada um gera `removed = true`.
    pub fn delete(&mut self, id: &str) {
        let mut all = self.descendants(id);
        all.push(id.to_string());
        for d in all {
            self.files.remove(&d);
            self.deleted.insert(d.clone());
            self.push(&d);
        }
    }
    pub fn schedule_after_list_requests(&mut self, n: u64, m: impl FnOnce(&mut FakeState) + Send + 'static) {
        self.scheduled.push((n, Box::new(m)));
    }

    fn file_json(&self, f: &FakeFile) -> Value {
        let mut v = json!({
            "id": f.id, "name": f.name, "mimeType": f.mime,
            "parents": f.parent.iter().collect::<Vec<_>>(),
            "trashed": f.trashed, "explicitlyTrashed": f.explicitly_trashed,
            "modifiedTime": format!("2026-01-01T00:00:{:02}.000Z", f.version % 60),
            "capabilities": {"canDownload": true},
        });
        if let Some(s) = f.size {
            v["size"] = json!(s.to_string());
            v["md5Checksum"] = json!(format!("md5-{}-{}", f.id, f.version));
            v["headRevisionId"] = json!(format!("rev-{}", f.version));
            if let Some(ext) = f.name.rsplit_once('.').map(|(_, e)| e) {
                v["fileExtension"] = json!(ext);
            }
        }
        if f.mime == "video/mp4" {
            v["videoMediaMetadata"] = json!({"durationMillis": (s_or(f.size) / 1000).to_string(), "width": 1280, "height": 720});
        }
        if let Some(t) = &f.shortcut_target {
            v["shortcutDetails"] = json!({"targetId": t, "targetMimeType": FOLDER});
        }
        v
    }

    /// Árvore esperada a partir de `root`: itens não excluídos alcançáveis pela hierarquia.
    pub fn expected(&self, root: &str) -> HashMap<String, (Option<String>, String, Option<u64>, String)> {
        let mut out = HashMap::new();
        let r = &self.files[root];
        out.insert(root.to_string(), (None, r.name.clone(), r.size, r.mime.clone()));
        let mut stack = vec![root.to_string()];
        while let Some(x) = stack.pop() {
            for f in self.files.values() {
                if f.parent.as_deref() == Some(x.as_str()) && !f.trashed {
                    out.insert(f.id.clone(), (f.parent.clone(), f.name.clone(), f.size, f.mime.clone()));
                    if f.mime == FOLDER {
                        stack.push(f.id.clone());
                    }
                }
            }
        }
        out
    }
}

fn s_or(v: Option<u64>) -> u64 {
    v.unwrap_or(0)
}

pub fn as_expected(items: &HashMap<String, CatalogItem>) -> HashMap<String, (Option<String>, String, Option<u64>, String)> {
    items
        .values()
        .map(|i| (i.drive_id.clone(), (i.parent_drive_id.clone(), i.name.clone(), i.size.map(|s| s as u64), i.mime_type.clone())))
        .collect()
}

#[derive(Clone)]
pub struct FakeDrive {
    pub base: String,
    pub state: Arc<Mutex<FakeState>>,
}

impl FakeDrive {
    pub async fn start() -> Self {
        let state = Arc::new(Mutex::new(FakeState::new()));
        let app = Router::new()
            .route("/files", get(list_files))
            .route("/files/{id}", get(get_file))
            .route("/changes/startPageToken", get(start_token))
            .route("/changes", get(list_changes))
            .route("/about", get(about))
            .with_state(state.clone());
        let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(l, app).await.unwrap() });
        Self { base, state }
    }
    pub fn with<R>(&self, f: impl FnOnce(&mut FakeState) -> R) -> R {
        f(&mut self.state.lock().unwrap())
    }
}

type St = State<Arc<Mutex<FakeState>>>;

/// Prólogo comum: autenticação, contadores, mutações agendadas, falhas e atraso.
async fn prologue(st: &Arc<Mutex<FakeState>>, headers: &HeaderMap, is_list: bool) -> Result<Option<Fault>, Response> {
    if headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()) != Some("Bearer test-token") {
        return Err(StatusCode::UNAUTHORIZED.into_response());
    }
    let (fault, delay) = {
        let mut s = st.lock().unwrap();
        s.total_requests += 1;
        if is_list {
            s.list_requests += 1;
            let n = s.list_requests;
            let due: Vec<Mutation> = {
                let (now, later): (Vec<_>, Vec<_>) = std::mem::take(&mut s.scheduled).into_iter().partition(|(k, _)| *k <= n);
                s.scheduled = later;
                now.into_iter().map(|(_, m)| m).collect()
            };
            for m in due {
                m(&mut s);
            }
        }
        if let Some(code) = s.fail_always {
            return Err(error(code, "forbidden"));
        }
        (s.faults.pop_front(), s.delay_ms)
    };
    if delay > 0 {
        tokio::time::sleep(std::time::Duration::from_millis(delay)).await;
    }
    match fault {
        Some(Fault::Status(401)) => Err(StatusCode::UNAUTHORIZED.into_response()),
        Some(Fault::Status(code)) => Err(error(code, if code == 429 { "rateLimitExceeded" } else { "backendError" })),
        other => Ok(other),
    }
}

fn error(code: u16, reason: &str) -> Response {
    let body = json!({"error": {"code": code, "errors": [{"reason": reason}], "message": reason}});
    (StatusCode::from_u16(code).unwrap(), axum::Json(body)).into_response()
}

fn respond(v: Value, fault: Option<Fault>) -> Response {
    let bytes = serde_json::to_vec(&v).unwrap();
    if let Some(Fault::Drop) = fault {
        let half = Bytes::from(bytes[..bytes.len() / 2].to_vec());
        let stream = async_stream::stream! {
            yield Ok::<Bytes, std::io::Error>(half);
            yield Err(std::io::Error::other("queda simulada"));
        };
        return Response::builder().header(header::CONTENT_TYPE, "application/json").body(Body::from_stream(stream)).unwrap();
    }
    (StatusCode::OK, [(header::CONTENT_TYPE, "application/json")], bytes).into_response()
}

async fn get_file(State(st): St, Path(id): Path<String>, headers: HeaderMap) -> Response {
    let fault = match prologue(&st, &headers, false).await {
        Ok(f) => f,
        Err(r) => return r,
    };
    let s = st.lock().unwrap();
    let id = if id == "root" { MY_DRIVE.to_string() } else { id };
    match s.files.get(&id) {
        Some(f) => respond(s.file_json(f), fault),
        None => error(404, "notFound"),
    }
}

fn parse_parents(q: &str) -> Vec<String> {
    let mut out = vec![];
    let parts: Vec<&str> = q.split('\'').collect();
    for i in (1..parts.len()).step_by(2) {
        if parts.get(i + 1).is_some_and(|rest| rest.trim_start().starts_with("in parents")) {
            out.push(parts[i].to_string());
        }
    }
    out
}

async fn list_files(State(st): St, Query(p): Query<HashMap<String, String>>, headers: HeaderMap) -> Response {
    let fault = match prologue(&st, &headers, true).await {
        Ok(f) => f,
        Err(r) => return r,
    };
    let s = st.lock().unwrap();
    let q = p.get("q").cloned().unwrap_or_default();
    let parents: HashSet<String> =
        parse_parents(&q).into_iter().map(|x| if x == "root" { MY_DRIVE.to_string() } else { x }).collect();
    let only_folders = q.contains(&format!("mimeType = '{FOLDER}'"));
    let not_trashed = q.contains("trashed = false");
    let mut all: Vec<&FakeFile> = s
        .files
        .values()
        .filter(|f| f.parent.as_ref().is_some_and(|x| parents.contains(x)))
        .filter(|f| !only_folders || f.mime == FOLDER)
        .filter(|f| !not_trashed || !f.trashed)
        .collect();
    all.sort_by(|a, b| a.name.cmp(&b.name).then(a.id.cmp(&b.id)));
    let size = p.get("pageSize").and_then(|v| v.parse::<usize>().ok()).unwrap_or(100).min(s.page_cap).max(1);
    let offset = p.get("pageToken").and_then(|v| v.parse::<usize>().ok()).unwrap_or(0);
    let page: Vec<Value> = all.iter().skip(offset).take(size).map(|f| s.file_json(f)).collect();
    let mut v = json!({ "files": page });
    if offset + size < all.len() {
        v["nextPageToken"] = json!((offset + size).to_string());
    }
    respond(v, fault)
}

async fn start_token(State(st): St, headers: HeaderMap) -> Response {
    let fault = match prologue(&st, &headers, false).await {
        Ok(f) => f,
        Err(r) => return r,
    };
    let s = st.lock().unwrap();
    respond(json!({"startPageToken": s.changes.len().to_string()}), fault)
}

async fn list_changes(State(st): St, Query(p): Query<HashMap<String, String>>, headers: HeaderMap) -> Response {
    let fault = match prologue(&st, &headers, false).await {
        Ok(f) => f,
        Err(r) => return r,
    };
    let s = st.lock().unwrap();
    let token = p.get("pageToken").and_then(|v| v.parse::<usize>().ok());
    let Some(start) = token.filter(|t| *t <= s.changes.len() && *t >= s.reject_change_tokens_below) else {
        return error(400, "invalid");
    };
    let size = p.get("pageSize").and_then(|v| v.parse::<usize>().ok()).unwrap_or(100).min(s.page_cap).max(1);
    let end = (start + size).min(s.changes.len());
    let changes: Vec<Value> = s.changes[start..end]
        .iter()
        .map(|id| match s.files.get(id) {
            // Estado ATUAL do arquivo, como na API real.
            Some(f) => json!({"changeType": "file", "fileId": id, "removed": false, "file": s.file_json(f)}),
            None => json!({"changeType": "file", "fileId": id, "removed": true}),
        })
        .collect();
    let mut v = json!({ "changes": changes });
    if end < s.changes.len() {
        v["nextPageToken"] = json!(end.to_string());
    } else {
        v["newStartPageToken"] = json!(s.changes.len().to_string());
    }
    respond(v, fault)
}

async fn about(State(st): St, headers: HeaderMap) -> Response {
    if let Err(r) = prologue(&st, &headers, false).await {
        return r;
    }
    axum::Json(json!({"user": {"displayName": "Teste", "emailAddress": "teste@exemplo.com"}})).into_response()
}
