//! Biblioteca: seleção da pasta raiz (somente Meu Drive) e sincronização manual.
//! Eventos: "sync://progress" (Progress, no máximo ~5/s) e "sync://finished" (SyncFinished).

use crate::error::{CmdError, CmdResult};
use crate::state::{AppState, RunningSync};
use estudos_store::{FolderSummary, Root, SyncRun, SyncState, Totals, Trigger};
use estudos_sync::{Mode, Progress, SyncError, Syncer};
use serde::Serialize;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryView {
    pub root: Option<Root>,
    pub state: SyncState,
    pub last_run: Option<SyncRun>,
    pub totals: Option<Totals>,
    pub running: Option<Progress>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderEntry {
    pub id: String,
    pub name: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SyncFinished {
    pub ok: bool,
    pub run: Option<SyncRun>,
    pub error: Option<CmdError>,
}

async fn view(state: &AppState) -> CmdResult<LibraryView> {
    let root = state.store.active_root()?;
    let running = state.sync.lock().await.as_ref().map(|r| r.progress.borrow().clone());
    let (st, last_run, totals) = match &root {
        Some(r) => (
            state.store.sync_state(r.id)?,
            state.store.recent_runs(r.id, 1)?.into_iter().next(),
            Some(state.store.totals(r.id)?),
        ),
        None => (SyncState::default(), None, None),
    };
    Ok(LibraryView { root, state: st, last_run, totals, running })
}

async fn online_drive(state: &AppState) -> CmdResult<estudos_core::drive::DriveClient> {
    match state.session.lock().await.as_ref() {
        Some(s) if !s.offline => Ok(s.drive.clone()),
        Some(_) => Err(CmdError::new("offline", "Sem conexão com o Google. Tente reconectar.")),
        None => Err(CmdError::new("signed_out", "Conecte sua conta Google primeiro.")),
    }
}

#[tauri::command]
pub async fn library_get(state: State<'_, AppState>) -> CmdResult<LibraryView> {
    view(&state).await
}

/// Pastas dentro de `parent_id` (ou da raiz do Meu Drive). Somente leitura.
#[tauri::command]
pub async fn library_browse(state: State<'_, AppState>, parent_id: Option<String>) -> CmdResult<Vec<FolderEntry>> {
    let drive = online_drive(&state).await?;
    let parent = parent_id.unwrap_or_else(|| "root".into());
    let list = drive.list_folders(&parent).await.map_err(|e| CmdError::new("drive", format!("{e:#}")))?;
    Ok(list.into_iter().map(|f| FolderEntry { id: f.id, name: f.name }).collect())
}

/// Define a pasta da biblioteca. A anterior é desativada com o catálogo preservado.
#[tauri::command]
pub async fn library_set_root(state: State<'_, AppState>, drive_id: String) -> CmdResult<LibraryView> {
    if state.sync.lock().await.is_some() {
        return Err(CmdError::new("busy", "Aguarde a sincronização em andamento terminar."));
    }
    let drive = online_drive(&state).await?;
    let f = drive.get_file(&drive_id).await.map_err(|e| CmdError::new("drive", format!("{e:#}")))?;
    if !f.is_folder() || f.trashed {
        return Err(CmdError::new("invalid", "Escolha uma pasta válida (que não esteja na lixeira)."));
    }
    state.store.set_active_root(&f.id, &f.name)?;
    // Versões fixadas pertencem à biblioteca anterior (a permissão já é checada a cada pedido).
    if let Some(s) = state.session.lock().await.as_ref() {
        s.proxy.state.forget_pins();
    }
    view(&state).await
}

#[tauri::command]
pub async fn library_folders(state: State<'_, AppState>) -> CmdResult<Vec<FolderSummary>> {
    match state.store.active_root()? {
        Some(r) => Ok(state.store.top_level_folders_with_videos(r.id)?),
        None => Ok(vec![]),
    }
}

#[tauri::command]
pub async fn sync_history(state: State<'_, AppState>, limit: Option<i64>) -> CmdResult<Vec<SyncRun>> {
    match state.store.active_root()? {
        Some(r) => Ok(state.store.recent_runs(r.id, limit.unwrap_or(10).clamp(1, 50))?),
        None => Ok(vec![]),
    }
}

/// Inicia uma sincronização manual em segundo plano. Só uma por vez.
#[tauri::command]
pub async fn sync_start(app: AppHandle, state: State<'_, AppState>, mode: String) -> CmdResult<()> {
    let mode = match mode.as_str() {
        "full" => Mode::Full,
        "incremental" => Mode::Incremental,
        _ => return Err(CmdError::new("invalid", "Modo de sincronização inválido.")),
    };
    let drive = online_drive(&state).await?;
    let root = state.store.active_root()?.ok_or_else(|| CmdError::new("no_root", "Escolha a pasta da biblioteca primeiro."))?;

    let cancel = CancellationToken::new();
    let (tx, rx) = watch::channel(Progress::default());
    {
        let mut slot = state.sync.lock().await;
        if slot.is_some() {
            return Err(CmdError::new("busy", "Já existe uma sincronização em andamento."));
        }
        *slot = Some(RunningSync { cancel: cancel.clone(), progress: rx.clone() });
    }

    // Encaminha o progresso para a interface (limitado a ~5 eventos/s).
    let app_p = app.clone();
    let mut rx_p = rx;
    tokio::spawn(async move {
        while rx_p.changed().await.is_ok() {
            let p = rx_p.borrow_and_update().clone();
            let _ = app_p.emit("sync://progress", p);
            tokio::time::sleep(Duration::from_millis(200)).await;
        }
    });

    let syncer = Syncer::new(drive, state.store.clone());
    let store = state.store.clone();
    tokio::spawn(async move {
        let result = syncer.run(&root, mode, cancel, tx).await;
        let st = app.state::<AppState>();
        // Sincronização confirmada → classificação local, em transação própria. Uma falha aqui
        // não altera o resultado da sincronização (fica registrada e será tentada de novo).
        if let Ok(outcome) = &result {
            let classified = AppState::classify(store, root.id, Trigger::AfterSync, Some(outcome.run_id)).await;
            let _ = app.emit(
                "catalog://classified",
                serde_json::json!({ "ok": classified.is_some(), "summary": classified.map(|c| c.summary) }),
            );
        }
        st.sync.lock().await.take();
        let run = st.store.recent_runs(root.id, 1).ok().and_then(|v| v.into_iter().next());
        let payload = match result {
            Ok(_) => SyncFinished { ok: true, run, error: None },
            Err(e) => {
                if matches!(e, SyncError::SignedOut) {
                    st.disconnect().await;
                }
                SyncFinished { ok: false, run, error: Some(CmdError::new(e.code(), e.to_string())) }
            }
        };
        let _ = app.emit("sync://finished", payload);
    });
    Ok(())
}

#[tauri::command]
pub async fn sync_cancel(state: State<'_, AppState>) -> CmdResult<()> {
    if let Some(r) = state.sync.lock().await.as_ref() {
        r.cancel.cancel();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use estudos_store::{CatalogItem, CommitRequest, Store};
    use std::collections::{BTreeSet, HashMap};

    fn keys(v: &serde_json::Value) -> BTreeSet<String> {
        v.as_object().unwrap().keys().cloned().collect()
    }
    fn set(k: &[&str]) -> BTreeSet<String> {
        k.iter().map(|s| s.to_string()).collect()
    }

    /// Contrato com `src/lib/ipc.ts` (LibraryView, SyncProgress, SyncRun, Root, Totals...).
    #[test]
    fn library_json_contract_and_no_token_leak() {
        let store = Store::open_in_memory().unwrap();
        let root = store.set_active_root("R", "Biblioteca").unwrap();
        let run = store.begin_run(root.id, "full").unwrap();
        let mut desired = HashMap::new();
        desired.insert(
            "R".to_string(),
            CatalogItem {
                drive_id: "R".into(),
                parent_drive_id: None,
                name: "Biblioteca".into(),
                mime_type: "application/vnd.google-apps.folder".into(),
                kind: "folder".into(),
                size: None,
                md5: None,
                modified_time: None,
                head_revision_id: None,
                extension: None,
                duration_ms: None,
                width: None,
                height: None,
                can_download: None,
                shortcut_target_id: None,
            },
        );
        store
            .commit_sync(
                &CommitRequest { root_id: root.id, run_id: run, effective_mode: "full", new_token: "SEGREDO-123", changes_seen: 0, requests: 1, note: None, root_name: "Biblioteca" },
                &desired,
            )
            .unwrap();
        let view = LibraryView {
            root: store.active_root().unwrap(),
            state: store.sync_state(root.id).unwrap(),
            last_run: store.recent_runs(root.id, 1).unwrap().into_iter().next(),
            totals: Some(store.totals(root.id).unwrap()),
            running: Some(Progress::default()),
        };
        let v = serde_json::to_value(&view).unwrap();
        assert!(!v.to_string().contains("SEGREDO-123"), "marcador não pode ir para a interface");
        assert_eq!(keys(&v), set(&["root", "state", "lastRun", "totals", "running"]));
        assert_eq!(keys(&v["root"]), set(&["id", "driveId", "name", "active", "available", "addedAt"]));
        assert_eq!(keys(&v["state"]), set(&["lastSuccessAt", "lastFullSyncAt"]));
        assert_eq!(keys(&v["totals"]), set(&["folders", "files", "videos", "bytes", "durationMs"]));
        assert_eq!(
            keys(&v["running"]),
            set(&["runId", "mode", "phase", "foldersScanned", "itemsFound", "videosFound", "bytesFound", "changesSeen", "requests", "elapsedMs"])
        );
        assert_eq!(v["running"]["phase"], "starting");
        assert_eq!(
            keys(&v["lastRun"]),
            set(&[
                "id", "rootId", "requestedMode", "effectiveMode", "status", "startedAt", "finishedAt", "folders", "files", "videos", "bytes",
                "added", "updated", "moved", "removed", "restored", "changesSeen", "requests", "note", "errorCode", "errorMessage"
            ])
        );
        let f = serde_json::to_value(FolderSummary { drive_id: "a".into(), name: "b".into(), videos: 1, bytes: 2, duration_ms: 3 }).unwrap();
        assert_eq!(keys(&f), set(&["driveId", "name", "videos", "bytes", "durationMs"]));
        let fin = serde_json::to_value(SyncFinished { ok: false, run: None, error: Some(CmdError::new("cancelled", "x")) }).unwrap();
        assert_eq!(keys(&fin), set(&["ok", "run", "error"]));
        assert_eq!(keys(&fin["error"]), set(&["code", "message"]));
    }
}
