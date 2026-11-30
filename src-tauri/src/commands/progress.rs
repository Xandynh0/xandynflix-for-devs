//! Progresso e tempo de estudo (Etapa 6). Somente banco local; nenhum dado sai do computador.
//!
//! O relógio é SEMPRE o do backend (o pulso não traz horário). Da interface vêm apenas o estado
//! real da reprodução e o fuso (`getTimezoneOffset`) para a virada das 04:00 locais.

use crate::error::{CmdError, CmdResult};
use crate::state::AppState;
use estudos_store::{CourseProgress, CourseSummary, LastWatched, LessonProgress, PulseInput, PulseOutcome, StudyStats};
use serde::Deserialize;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

fn root_id(state: &AppState) -> CmdResult<i64> {
    Ok(state.store.active_root()?.ok_or_else(|| CmdError::new("no_root", "Nenhuma biblioteca selecionada."))?.id)
}

fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PulseDto {
    pub session_id: String,
    pub seq: i64,
    pub course_id: String,
    pub lesson_id: String,
    pub playing: bool,
    pub position_s: f64,
    pub duration_s: Option<f64>,
    /// Trecho [de, até) do vídeo tocado continuamente desde o pulso anterior (s).
    pub played: Option<[f64; 2]>,
    pub tz_offset_min: i32,
}

/// Pulso do player (a cada ~15 s e a cada mudança de estado).
#[tauri::command]
pub fn progress_pulse(state: State<'_, AppState>, pulse: PulseDto) -> CmdResult<PulseOutcome> {
    let root = root_id(&state)?;
    let input = PulseInput {
        session_id: &pulse.session_id,
        seq: pulse.seq,
        course_id: &pulse.course_id,
        lesson_id: &pulse.lesson_id,
        playing: pulse.playing,
        position_s: pulse.position_s,
        duration_s: pulse.duration_s,
        played: pulse.played.map(|[a, b]| (a, b)),
        at_ms: now_ms(),
        tz_offset_min: pulse.tz_offset_min,
    };
    Ok(state.store.record_pulse(root, &input)?)
}

/// Progresso das aulas já abertas de um curso.
#[tauri::command]
pub fn progress_course(state: State<'_, AppState>, course_id: String) -> CmdResult<CourseProgress> {
    let root = root_id(&state)?;
    Ok(state.store.course_progress(root, &course_id)?)
}

/// Progresso de uma aula (ponto para retomar).
#[tauri::command]
pub fn progress_lesson(state: State<'_, AppState>, lesson_id: String) -> CmdResult<Option<LessonProgress>> {
    let root = root_id(&state)?;
    Ok(state.store.lesson_progress(root, &lesson_id)?)
}

/// Resumo por curso (cartões, visão geral e hero), só com aulas visíveis no catálogo.
#[tauri::command]
pub fn progress_overview(state: State<'_, AppState>) -> CmdResult<Vec<CourseSummary>> {
    let root = root_id(&state)?;
    Ok(state.store.progress_overview(root)?)
}

/// Aula assistida mais recentemente (para "Continuar assistindo").
#[tauri::command]
pub fn progress_last(state: State<'_, AppState>) -> CmdResult<Option<LastWatched>> {
    let root = root_id(&state)?;
    Ok(state.store.last_watched(root)?)
}

/// Painel de estudo: meta do dia, sequência, XP/nível, últimos 14 dias e conquistas.
/// `tz_offset_min` = `getTimezoneOffset()` do app (virada das 04:00 locais).
#[tauri::command]
pub fn progress_study(state: State<'_, AppState>, tz_offset_min: i32) -> CmdResult<StudyStats> {
    Ok(state.store.study_stats(now_ms(), tz_offset_min)?)
}
