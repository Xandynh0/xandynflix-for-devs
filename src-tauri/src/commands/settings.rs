//! Preferências, cache e informações do app.

use crate::error::{CmdError, CmdResult};
use crate::state::{keys, AppState, DEFAULT_CACHE_LIMIT, MAX_CACHE_LIMIT};
use estudos_core::cache::CacheUsage;
use serde::Serialize;
use tauri::State;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub cache_limit_bytes: u64,
}

#[tauri::command]
pub fn settings_get(state: State<'_, AppState>) -> CmdResult<AppSettings> {
    let cache_limit_bytes = state.store.get_setting::<u64>(keys::CACHE_LIMIT)?.unwrap_or(DEFAULT_CACHE_LIMIT);
    Ok(AppSettings { cache_limit_bytes })
}

/// Define o limite do cache (0 = sem cache). Aplica na hora: excedentes são descartados.
#[tauri::command]
pub fn settings_set_cache_limit(state: State<'_, AppState>, bytes: u64) -> CmdResult<AppSettings> {
    if bytes > MAX_CACHE_LIMIT {
        return Err(CmdError::new("invalid", "Limite máximo de cache: 500 GB."));
    }
    state.store.set_setting(keys::CACHE_LIMIT, &bytes)?;
    state.cache.set_limit(bytes);
    Ok(AppSettings { cache_limit_bytes: bytes })
}

#[tauri::command]
pub fn cache_usage(state: State<'_, AppState>) -> CacheUsage {
    state.cache.usage()
}

#[tauri::command]
pub fn cache_clear(state: State<'_, AppState>) -> CmdResult<CacheUsage> {
    state.cache.clear()?;
    Ok(state.cache.usage())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: &'static str,
    pub schema_version: u32,
    pub data_dir: String,
    pub migrated_from: Option<u32>,
}

#[tauri::command]
pub fn app_info(state: State<'_, AppState>) -> CmdResult<AppInfo> {
    let r = &state.db_report;
    Ok(AppInfo {
        version: env!("CARGO_PKG_VERSION"),
        schema_version: state.store.schema_version()?,
        data_dir: estudos_core::paths::data_dir().display().to_string(),
        migrated_from: (r.from_version != r.to_version).then_some(r.from_version),
    })
}
