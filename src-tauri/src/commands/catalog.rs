//! Navegação da biblioteca classificada e da estrutura original. Somente leitura do banco
//! local: nenhum comando aqui faz requisição ao Google Drive.

use crate::error::{CmdError, CmdResult};
use crate::state::AppState;
use estudos_store::{CourseCard, CourseDetail, DriveListing, PendingItem, UnavailableCourse};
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

/// Cursos que existem no Drive, mas estão sem vídeos (ocultos do catálogo): só os números.
#[tauri::command]
pub fn catalog_unavailable(state: State<'_, AppState>) -> CmdResult<Vec<UnavailableCourse>> {
    match root_id(&state)? {
        Some(id) => Ok(state.store.catalog_unavailable(id)?),
        None => Ok(vec![]),
    }
}

/// Trilha seguida (slug) ou nenhuma. Leitura de configuração; não toca no progresso.
#[tauri::command]
pub fn trail_followed_get(state: State<'_, AppState>) -> CmdResult<Option<String>> {
    Ok(state.store.followed_trail()?)
}

/// Segue uma trilha (substitui a atual) ou deixa de seguir (`slug` nulo). Só grava a configuração.
#[tauri::command]
pub fn trail_follow_set(state: State<'_, AppState>, slug: Option<String>) -> CmdResult<Option<String>> {
    Ok(state.store.set_followed_trail(slug.as_deref())?)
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
