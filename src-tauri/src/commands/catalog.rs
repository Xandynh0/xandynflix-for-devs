//! Navegação da biblioteca classificada e da estrutura original. Somente leitura do banco
//! local: nenhum comando aqui faz requisição ao Google Drive.

use crate::error::{CmdError, CmdResult};
use crate::state::AppState;
use estudos_store::{CourseCard, CourseDetail, DriveListing, PendingItem};
use tauri::State;

fn root_id(state: &AppState) -> CmdResult<Option<i64>> {
    Ok(state.store.active_root()?.map(|r| r.id))
}

#[tauri::command]
pub fn catalog_courses(state: State<'_, AppState>) -> CmdResult<Vec<CourseCard>> {
    match root_id(&state)? {
        Some(id) => Ok(state.store.catalog_courses(id)?),
        None => Ok(vec![]),
    }
}

#[tauri::command]
pub fn catalog_course(state: State<'_, AppState>, course_id: String) -> CmdResult<CourseDetail> {
    let id = root_id(&state)?.ok_or_else(|| CmdError::new("no_root", "Nenhuma biblioteca selecionada."))?;
    state
        .store
        .catalog_course(id, &course_id)?
        .ok_or_else(|| CmdError::new("not_found", "Curso não encontrado na biblioteca atual."))
}

/// Estrutura original do Drive a partir do espelho local (nomes originais, sem escrita).
#[tauri::command]
pub fn drive_structure(state: State<'_, AppState>, folder_id: Option<String>) -> CmdResult<DriveListing> {
    let id = root_id(&state)?.ok_or_else(|| CmdError::new("no_root", "Nenhuma biblioteca selecionada."))?;
    state
        .store
        .drive_browse(id, folder_id.as_deref())?
        .ok_or_else(|| CmdError::new("not_found", "Pasta não encontrada no espelho local."))
}

/// Itens pendentes de revisão (somente consulta; nenhuma ação de edição).
#[tauri::command]
pub fn catalog_pending(state: State<'_, AppState>) -> CmdResult<Vec<PendingItem>> {
    match root_id(&state)? {
        Some(id) => Ok(state.store.catalog_pending(id)?),
        None => Ok(vec![]),
    }
}
