//! Autenticação pela interface. Tokens nunca atravessam o IPC: a interface só
//! recebe `AuthStatus` (estado + nome/e-mail da conta).

use crate::error::{CmdError, CmdResult};
use crate::state::{keys, AppState, AuthStatus};
use estudos_core::{auth, paths};
use tauri::State;

#[tauri::command]
pub async fn auth_status(state: State<'_, AppState>) -> CmdResult<AuthStatus> {
    Ok(state.status().await)
}

/// Tenta reconectar (ex.: estava offline).
#[tauri::command]
pub async fn auth_reconnect(state: State<'_, AppState>) -> CmdResult<AuthStatus> {
    let _g = state.connect_lock.lock().await;
    state.disconnect().await;
    state.connect().await
}

/// Importa o JSON do cliente OAuth "App para computador" baixado do Google Cloud.
/// Valida antes de copiar; o conteúdo nunca volta para a interface.
#[tauri::command]
pub async fn auth_import_client_config(state: State<'_, AppState>, path: String) -> CmdResult<AuthStatus> {
    let src = std::path::PathBuf::from(&path);
    auth::ClientConfig::load(&src).map_err(|e| CmdError::new("client_config", format!("{e:#}")))?;
    let dest = paths::client_secret_path();
    if let Some(dir) = dest.parent() {
        std::fs::create_dir_all(dir)?;
    }
    std::fs::copy(&src, &dest)?;
    Ok(state.status().await)
}

/// Abre o navegador para o consentimento do Google e aguarda o retorno (até 5 min).
#[tauri::command]
pub async fn auth_login(state: State<'_, AppState>) -> CmdResult<AuthStatus> {
    let client = auth::ClientConfig::load(&paths::client_secret_path())
        .map_err(|e| CmdError::new("client_config", format!("{e:#}")))?;
    let (tx, rx) = tokio::sync::oneshot::channel();
    {
        let mut slot = state.login_cancel.lock().unwrap();
        if slot.is_some() {
            return Err(CmdError::new("busy", "Já existe um login em andamento."));
        }
        *slot = Some(tx);
    }
    let result = tokio::select! {
        r = auth::login(&client) => r.map_err(|e| CmdError::new("login_failed", format!("{e:#}"))),
        _ = rx => Err(CmdError::new("cancelled", "Login cancelado.")),
    };
    state.login_cancel.lock().unwrap().take();
    result?;
    let _g = state.connect_lock.lock().await;
    state.connect().await
}

#[tauri::command]
pub fn auth_cancel_login(state: State<'_, AppState>) {
    if let Some(tx) = state.login_cancel.lock().unwrap().take() {
        let _ = tx.send(());
    }
}

/// Desconecta: encerra a sessão, apaga a credencial do cofre do Windows, esquece a
/// conta e limpa o cache de vídeo (que pertence a essa conta).
#[tauri::command]
pub async fn auth_logout(state: State<'_, AppState>) -> CmdResult<AuthStatus> {
    state.cancel_sync_and_wait().await;
    state.disconnect().await;
    auth::logout().map_err(|e| CmdError::new("keyring", format!("{e:#}")))?;
    state.store.delete_setting(keys::ACCOUNT)?;
    state.cache.clear()?;
    Ok(AuthStatus::SignedOut { notice: None })
}
