#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod error;
mod state;

use tauri::Manager;

fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "warn,xandynflix=info,estudos_core=info,estudos_store=info,estudos_sync=info".into()),
        )
        .with_target(false)
        .init();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let st = state::AppState::init()?;
            tracing::info!(
                "banco v{} ({}){}",
                st.db_report.to_version,
                st.db_report.path.display(),
                st.db_report.backup.as_ref().map(|b| format!(" — backup: {}", b.display())).unwrap_or_default()
            );
            let store = st.store.clone();
            app.manage(st);
            // Classificação pendente/interrompida: nova tentativa local em segundo plano.
            tauri::async_runtime::spawn(state::AppState::classify_if_stale(store));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::auth::auth_status,
            commands::auth::auth_reconnect,
            commands::auth::auth_import_client_config,
            commands::auth::auth_login,
            commands::auth::auth_cancel_login,
            commands::auth::auth_logout,
            commands::catalog::catalog_courses,
            commands::catalog::catalog_course,
            commands::catalog::drive_structure,
            commands::catalog::catalog_pending,
            commands::catalog::catalog_unavailable,
            commands::catalog::trail_followed_get,
            commands::catalog::trail_follow_set,
            commands::player::player_lesson,
            commands::player::player_source,
            commands::player::player_diagnose,
            commands::player::player_cached_ranges,
            commands::player::player_prefs_get,
            commands::player::player_prefs_set,
            commands::player::player_debug_stats,
            commands::player::player_debug_poison_token,
            commands::library::library_get,
            commands::library::library_browse,
            commands::library::library_set_root,
            commands::library::library_folders,
            commands::library::sync_history,
            commands::library::sync_start,
            commands::library::sync_cancel,
            commands::settings::settings_get,
            commands::settings::settings_set_cache_limit,
            commands::settings::cache_usage,
            commands::settings::cache_clear,
            commands::settings::app_info,
            commands::progress::progress_pulse,
            commands::progress::progress_course,
            commands::progress::progress_lesson,
            commands::progress::progress_last,
            commands::progress::progress_overview,
            commands::progress::progress_study,
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o XandynFlix");
}
