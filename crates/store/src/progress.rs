//! Progresso das aulas e tempo de estudo (Etapa 6) — persistência e ingestão de pulsos.
//!
//! O player envia um PULSO a cada ~15 s enquanto a aula está aberta e a cada mudança de estado
//! (tocar, pausar, carregar, erro, ocultar, fechar). O pulso diz apenas o estado real naquele
//! instante; TODO o cálculo é feito aqui (fonte única da verdade):
//! - idempotência: sessão + sequência crescente; pulso repetido ou fora de ordem é ignorado;
//! - crédito de tempo real só entre dois pulsos consecutivos aceitos em que o anterior dizia
//!   "tocando" e o intervalo é plausível (`study_time::credit_ms`);
//! - o crédito é dividido entre dias lógicos na virada das 04:00;
//! - o trecho de vídeo tocado só vale se for plausível para o tempo real creditado; a união dos
//!   trechos dá a cobertura, e ≥ 90% conclui a aula (XP pago uma única vez);
//! - meta diária, sequência, horas e conquistas são avaliadas no mesmo pulso;
//! - cada pulso é aplicado numa única transação: ou tudo é gravado, ou nada. A verificação de
//!   módulo/curso concluído (que lê a árvore do catálogo) roda logo depois e é idempotente.
//! O relógio é recebido como parâmetro (`at_ms`): os testes simulam qualquer cenário.

use crate::catalog_view::ModuleView;
use crate::gamification::{
    ach_first_module, ach_hours, ach_streak, all_achievements, category_for, hour_milestones_reached, is_complete, level_for_xp,
    merge_interval, plausible_segment, streak, streak_milestones_reached, total_xp, xp_for_level, Streak, ACH_FIRST_COURSE,
    ACH_FIRST_LESSON, XP_COURSE, XP_DAILY_GOAL, XP_LESSON, XP_MODULE,
};
use crate::study_time::{credit_ms, day_index, day_string, logical_day, logical_day_index, split_by_logical_day, PrevPulse, DAILY_GOAL_MS};
use crate::{Result, Store, StoreError};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::collections::HashSet;

/// Sessões sem pulso há mais que isso são descartadas (o tempo já foi creditado).
const SESSION_RETENTION_MS: i64 = 7 * 24 * 60 * 60 * 1000;

/// Pulso do player.
#[derive(Debug, Clone)]
pub struct PulseInput<'a> {
    /// Identificador da sessão (uma por abertura de aula), gerado pelo player.
    pub session_id: &'a str,
    /// Sequência do pulso na sessão: 1, 2, 3...
    pub seq: i64,
    pub course_id: &'a str,
    pub lesson_id: &'a str,
    /// Vídeo tocando de verdade: sem pausa, sem carregamento/travamento, sem erro e com a janela
    /// visível (minimizada/em segundo plano = falso).
    pub playing: bool,
    /// Posição atual no vídeo (s).
    pub position_s: f64,
    /// Duração informada pelo player (s), usada só se o catálogo não tiver a duração.
    pub duration_s: Option<f64>,
    /// Trecho do vídeo [de, até) tocado continuamente desde o pulso anterior (s). O player envia
    /// um pulso a cada salto (avanço/retrocesso), então um trecho nunca contém um salto; mesmo
    /// assim ele é limitado ao que o tempo real permite.
    pub played: Option<(f64, f64)>,
    /// Instante do pulso (ms, UTC) — relógio do backend.
    pub at_ms: i64,
    /// `getTimezoneOffset()` do app (minutos), para a virada das 04:00 locais.
    pub tz_offset_min: i32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PulseOutcome {
    /// Falso quando o pulso era repetido/fora de ordem (nada foi alterado).
    pub accepted: bool,
    /// Tempo real creditado por este pulso (ms).
    pub credited_ms: i64,
    /// Dia lógico do pulso (AAAA-MM-DD) e o total do dia (ms).
    pub day: String,
    pub day_watched_ms: i64,
    /// Total assistido desta aula (ms, inclui revisões).
    pub lesson_watched_ms: i64,
    /// O que este pulso desbloqueou (para avisos na interface). Vazio na maioria dos pulsos.
    pub events: Vec<GameEvent>,
}

/// Acontecimento de progresso/gamificação produzido por um pulso.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "snake_case", rename_all_fields = "camelCase")]
pub enum GameEvent {
    LessonCompleted { lesson_id: String },
    ModuleCompleted { module_id: String },
    CourseCompleted { course_id: String },
    DailyGoalMet { day: String },
    Xp { kind: String, amount: i64 },
    Achievement { id: String },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayStat {
    pub day: String,
    pub watched_ms: i64,
    pub goal_met: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AchievementState {
    pub id: String,
    pub unlocked_at_ms: Option<i64>,
    pub day: Option<String>,
}

/// Painel de estudo: meta do dia, sequência, XP/nível, últimos dias e conquistas.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyStats {
    pub today: String,
    pub today_watched_ms: i64,
    pub goal_ms: i64,
    pub goal_met: bool,
    pub streak: Streak,
    pub total_watched_ms: i64,
    pub xp: i64,
    pub level: i64,
    /// XP acumulado em que o nível atual começou e em que o próximo começa.
    pub level_xp: i64,
    pub next_level_xp: i64,
    /// Últimos 14 dias lógicos, terminando hoje (dias sem estudo aparecem com 0).
    pub recent_days: Vec<DayStat>,
    /// Todas as conquistas, na ordem de exibição, com a data de desbloqueio quando houver.
    pub achievements: Vec<AchievementState>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LessonProgress {
    pub lesson_id: String,
    pub course_id: String,
    pub duration_s: Option<f64>,
    /// Última posição (para retomar).
    pub position_s: f64,
    /// Segundos distintos do vídeo efetivamente tocados.
    pub covered_s: f64,
    pub watched_ms: i64,
    pub completed: bool,
    pub last_watched_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseProgress {
    pub course_id: String,
    pub lessons: Vec<LessonProgress>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LastWatched {
    pub course_id: String,
    pub lesson_id: String,
    pub position_s: f64,
    pub duration_s: Option<f64>,
    pub at_ms: i64,
}

/// Resumo de progresso de um curso visível (cartão, visão geral, hero). Conta SÓ as aulas que
/// estão no catálogo agora: aulas removidas ou ocultas não inflam a porcentagem.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseSummary {
    pub course_id: String,
    pub lessons: i64,
    pub completed: i64,
    /// Aulas com algum progresso (inclui as concluídas).
    pub started: i64,
    pub last_watched_at_ms: Option<i64>,
}

/// Dados brutos de estudo (as regras de sequência, nível e conquistas os interpretam).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyRaw {
    /// (dia, ms assistidos, meta batida em) em ordem crescente de dia.
    pub days: Vec<(String, i64, Option<i64>)>,
    pub total_watched_ms: i64,
    /// Soma do XP de eventos (meta, aula, módulo, curso).
    pub event_xp: i64,
    /// (id, dia, instante) das conquistas desbloqueadas, por ordem de desbloqueio.
    pub achievements: Vec<(String, String, i64)>,
}

fn valid_session_id(id: &str) -> bool {
    (8..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn finite_nonneg(x: f64) -> f64 {
    if x.is_finite() && x > 0.0 {
        x
    } else {
        0.0
    }
}

impl Store {
    /// Aplica um pulso do player. Erro `Invalid` se a aula não pertencer (visivelmente) ao curso
    /// na biblioteca ativa, ou se a sessão já pertencer a outra aula.
    pub fn record_pulse(&self, root_id: i64, p: &PulseInput<'_>) -> Result<PulseOutcome> {
        if !valid_session_id(p.session_id) {
            return Err(StoreError::Invalid("Sessão de reprodução inválida.".into()));
        }
        if p.seq < 1 {
            return Err(StoreError::Invalid("Sequência de pulso inválida.".into()));
        }
        let position = finite_nonneg(p.position_s);
        let reported_duration = p.duration_s.map(finite_nonneg).filter(|d| *d > 0.0);

        // Sessão já conhecida? (fora da transação: a validação no catálogo trava a conexão).
        let known: Option<(String, String)> = self
            .conn()
            .query_row(
                "SELECT course_drive_id, lesson_drive_id FROM watch_sessions WHERE id = ?1",
                [p.session_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let catalog_duration = match &known {
            Some((c, l)) => {
                if c != p.course_id || l != p.lesson_id {
                    return Err(StoreError::Invalid("A sessão pertence a outra aula.".into()));
                }
                None
            }
            None => {
                // Abertura da sessão: a aula precisa existir e estar visível neste curso.
                let ctx = self
                    .lesson_context(root_id, p.course_id, p.lesson_id)?
                    .ok_or_else(|| StoreError::Invalid("Aula não encontrada neste curso.".into()))?;
                ctx.lesson.duration_ms.filter(|ms| *ms > 0).map(|ms| ms as f64 / 1000.0)
            }
        };

        let mut conn = self.conn();
        let tx = conn.transaction()?;
        let prev: Option<(i64, i64, bool)> = tx
            .query_row(
                "SELECT last_seq, last_at_ms, last_playing FROM watch_sessions WHERE id = ?1",
                [p.session_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get::<_, i64>(2)? == 1)),
            )
            .optional()?;
        let today = logical_day(p.at_ms, p.tz_offset_min);

        if let Some((last_seq, _, _)) = prev {
            if p.seq <= last_seq {
                // Repetido/fora de ordem: nada muda (idempotência).
                let out = PulseOutcome {
                    accepted: false,
                    credited_ms: 0,
                    day_watched_ms: day_ms(&tx, &today)?,
                    lesson_watched_ms: lesson_ms(&tx, root_id, p.lesson_id)?,
                    day: today,
                    events: vec![],
                };
                tx.commit()?;
                return Ok(out);
            }
        }

        let credited = credit_ms(prev.map(|(_, at, playing)| PrevPulse { at_ms: at, playing }), p.at_ms);
        let playing = i64::from(p.playing);
        match prev {
            None => {
                tx.execute(
                    "DELETE FROM watch_sessions WHERE last_at_ms < ?1",
                    [p.at_ms - SESSION_RETENTION_MS],
                )?;
                tx.execute(
                    "INSERT INTO watch_sessions (id, root_id, course_drive_id, lesson_drive_id, started_at_ms,
                                                 last_seq, last_at_ms, last_playing, last_position_s, credited_ms)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?5, ?7, ?8, 0)",
                    params![p.session_id, root_id, p.course_id, p.lesson_id, p.at_ms, p.seq, playing, position],
                )?;
            }
            Some(_) => {
                tx.execute(
                    "UPDATE watch_sessions
                        SET last_seq = ?2, last_at_ms = ?3, last_playing = ?4, last_position_s = ?5,
                            credited_ms = credited_ms + ?6
                      WHERE id = ?1",
                    params![p.session_id, p.seq, p.at_ms, playing, position, credited],
                )?;
            }
        }

        let mut events = Vec::new();

        // Tempo do dia (dividido na virada das 04:00) → meta diária, sequência e horas.
        if credited > 0 {
            for (day, ms) in split_by_logical_day(p.at_ms - credited, p.at_ms, p.tz_offset_min) {
                let day = day_string(day);
                tx.execute(
                    "INSERT INTO daily_activity (day, watched_ms) VALUES (?1, ?2)
                     ON CONFLICT(day) DO UPDATE SET watched_ms = watched_ms + excluded.watched_ms",
                    params![day, ms],
                )?;
                // Meta batida neste dia (uma vez por dia lógico).
                let n = tx.execute(
                    "UPDATE daily_activity SET goal_met_at_ms = ?2
                      WHERE day = ?1 AND goal_met_at_ms IS NULL AND watched_ms >= ?3",
                    params![day, p.at_ms, DAILY_GOAL_MS],
                )?;
                if n == 1 {
                    events.push(GameEvent::DailyGoalMet { day: day.clone() });
                    if insert_xp(&tx, &format!("goal:{day}"), "daily_goal", XP_DAILY_GOAL, &day, p.at_ms)? {
                        events.push(GameEvent::Xp { kind: "daily_goal".into(), amount: XP_DAILY_GOAL });
                    }
                }
            }
            let met = met_day_indices(&tx)?;
            let s = streak(&met, logical_day_index(p.at_ms, p.tz_offset_min));
            for d in streak_milestones_reached(s.current) {
                unlock(&tx, &ach_streak(d), &today, p.at_ms, &mut events)?;
            }
            let total: i64 = tx.query_row("SELECT COALESCE(SUM(watched_ms), 0) FROM daily_activity", [], |r| r.get(0))?;
            for h in hour_milestones_reached(total) {
                unlock(&tx, &ach_hours(h), &today, p.at_ms, &mut events)?;
            }
        }

        // Progresso da aula: posição atual, duração (catálogo > player) e tempo assistido.
        tx.execute(
            "INSERT INTO lesson_progress (root_id, lesson_drive_id, course_drive_id, duration_s, position_s,
                                          watched_ms, last_watched_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(root_id, lesson_drive_id) DO UPDATE SET
                 position_s = excluded.position_s,
                 duration_s = COALESCE(lesson_progress.duration_s, excluded.duration_s),
                 watched_ms = lesson_progress.watched_ms + excluded.watched_ms,
                 last_watched_at_ms = MAX(lesson_progress.last_watched_at_ms, excluded.last_watched_at_ms)",
            params![root_id, p.lesson_id, p.course_id, catalog_duration.or(reported_duration), position, credited, p.at_ms],
        )?;

        // Trecho tocado → cobertura → conclusão da aula (XP uma única vez).
        let mut newly_completed = false;
        if let Some((from, to)) = p.played {
            let (duration, raw, completed): (Option<f64>, String, bool) = tx.query_row(
                "SELECT duration_s, intervals, completed_at_ms IS NOT NULL FROM lesson_progress
                  WHERE root_id = ?1 AND lesson_drive_id = ?2",
                params![root_id, p.lesson_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )?;
            if let Some(seg) = plausible_segment(from, to, credited, duration) {
                let (merged, covered) = merge_interval(&parse_intervals(&raw), seg);
                let json = serde_json::to_string(&merged.iter().map(|(a, b)| [*a, *b]).collect::<Vec<_>>())
                    .map_err(|e| StoreError::Value { key: "intervals".into(), source: e })?;
                tx.execute(
                    "UPDATE lesson_progress SET intervals = ?3, covered_s = ?4 WHERE root_id = ?1 AND lesson_drive_id = ?2",
                    params![root_id, p.lesson_id, json, covered],
                )?;
                if !completed && is_complete(covered, duration) {
                    tx.execute(
                        "UPDATE lesson_progress SET completed_at_ms = ?3 WHERE root_id = ?1 AND lesson_drive_id = ?2",
                        params![root_id, p.lesson_id, p.at_ms],
                    )?;
                    newly_completed = true;
                    events.push(GameEvent::LessonCompleted { lesson_id: p.lesson_id.into() });
                    if insert_xp(&tx, &format!("lesson:{root_id}:{}", p.lesson_id), "lesson", XP_LESSON, &today, p.at_ms)? {
                        events.push(GameEvent::Xp { kind: "lesson".into(), amount: XP_LESSON });
                    }
                    unlock(&tx, ACH_FIRST_LESSON, &today, p.at_ms, &mut events)?;
                }
            }
        }

        let out = PulseOutcome {
            accepted: true,
            credited_ms: credited,
            day_watched_ms: day_ms(&tx, &today)?,
            lesson_watched_ms: lesson_ms(&tx, root_id, p.lesson_id)?,
            day: today,
            events,
        };
        tx.commit()?;
        // Solta a conexão ANTES de reconciliar: o Mutex não é reentrante (deadlock coberto em
        // tests/gamification.rs).
        drop(conn);

        // Módulos/curso concluídos (lê a árvore do catálogo; fora da transação do pulso).
        let mut out = out;
        if newly_completed {
            out.events.extend(self.reconcile_course(root_id, p.course_id, p.at_ms, p.tz_offset_min)?);
        }
        Ok(out)
    }

    /// Paga (uma única vez) módulos e curso cujas aulas estão todas concluídas, e as conquistas
    /// "primeiro módulo da categoria" e "primeiro curso". Idempotente: pode rodar a qualquer momento.
    pub fn reconcile_course(&self, root_id: i64, course_id: &str, at_ms: i64, tz_offset_min: i32) -> Result<Vec<GameEvent>> {
        let Some(detail) = self.catalog_course(root_id, course_id)? else { return Ok(vec![]) };
        // Mesmo ordinal da capa (XF-031B): fonte única em `catalog_view`.
        let category = detail.course.number.as_deref().and_then(|n| category_for(n, detail.course.ordinal.max(1) as u32));
        let done: HashSet<String> = {
            let c = self.conn();
            let mut st = c.prepare(
                "SELECT lesson_drive_id FROM lesson_progress
                  WHERE root_id = ?1 AND course_drive_id = ?2 AND completed_at_ms IS NOT NULL",
            )?;
            let ids = st.query_map(params![root_id, course_id], |r| r.get::<_, String>(0))?.collect::<rusqlite::Result<HashSet<_>>>()?;
            ids
        };

        // Módulos (inclui submódulos) com todas as aulas da subárvore concluídas.
        fn walk(m: &ModuleView, done: &HashSet<String>, finished: &mut Vec<String>) -> (usize, usize) {
            let mut total = m.lessons.len();
            let mut ok = m.lessons.iter().filter(|l| done.contains(&l.drive_id)).count();
            for sub in &m.modules {
                let (t, o) = walk(sub, done, finished);
                total += t;
                ok += o;
            }
            if total > 0 && ok == total {
                finished.push(m.drive_id.clone());
            }
            (total, ok)
        }
        let mut finished = Vec::new();
        let mut total = detail.lessons.len();
        let mut ok = detail.lessons.iter().filter(|l| done.contains(&l.drive_id)).count();
        for m in &detail.modules {
            let (t, o) = walk(m, &done, &mut finished);
            total += t;
            ok += o;
        }
        let course_done = total > 0 && ok == total;

        let day = logical_day(at_ms, tz_offset_min);
        let mut events = Vec::new();
        let mut conn = self.conn();
        let tx = conn.transaction()?;
        for module_id in &finished {
            if insert_xp(&tx, &format!("module:{root_id}:{module_id}"), "module", XP_MODULE, &day, at_ms)? {
                events.push(GameEvent::ModuleCompleted { module_id: module_id.clone() });
                events.push(GameEvent::Xp { kind: "module".into(), amount: XP_MODULE });
            }
        }
        if !finished.is_empty() {
            if let Some(cat) = category {
                unlock(&tx, &ach_first_module(cat), &day, at_ms, &mut events)?;
            }
        }
        if course_done && insert_xp(&tx, &format!("course:{root_id}:{course_id}"), "course", XP_COURSE, &day, at_ms)? {
            events.push(GameEvent::CourseCompleted { course_id: course_id.into() });
            events.push(GameEvent::Xp { kind: "course".into(), amount: XP_COURSE });
            unlock(&tx, ACH_FIRST_COURSE, &day, at_ms, &mut events)?;
        }
        tx.commit()?;
        Ok(events)
    }

    /// Painel de estudo no instante `now_ms` (relógio do backend) e fuso do app.
    pub fn study_stats(&self, now_ms: i64, tz_offset_min: i32) -> Result<StudyStats> {
        let raw = self.study_raw()?;
        let today_idx = logical_day_index(now_ms, tz_offset_min);
        let today = day_string(today_idx);
        let met: Vec<i64> = raw.days.iter().filter(|(_, _, g)| g.is_some()).filter_map(|(d, _, _)| day_index(d)).collect();
        let by_day: std::collections::HashMap<&str, (i64, bool)> =
            raw.days.iter().map(|(d, ms, g)| (d.as_str(), (*ms, g.is_some()))).collect();
        let recent_days = (0..14)
            .rev()
            .map(|k| {
                let day = day_string(today_idx - k);
                let (watched_ms, goal_met) = by_day.get(day.as_str()).copied().unwrap_or((0, false));
                DayStat { day, watched_ms, goal_met }
            })
            .collect();
        let (today_watched_ms, goal_met) = by_day.get(today.as_str()).copied().unwrap_or((0, false));
        let xp = total_xp(raw.total_watched_ms, raw.event_xp);
        let level = level_for_xp(xp);
        let unlocked: std::collections::HashMap<&str, (i64, &str)> =
            raw.achievements.iter().map(|(id, day, at)| (id.as_str(), (*at, day.as_str()))).collect();
        let achievements = all_achievements()
            .into_iter()
            .map(|id| {
                let u = unlocked.get(id.as_str()).copied();
                AchievementState { unlocked_at_ms: u.map(|x| x.0), day: u.map(|x| x.1.to_string()), id }
            })
            .collect();
        Ok(StudyStats {
            streak: streak(&met, today_idx),
            today,
            today_watched_ms,
            goal_ms: DAILY_GOAL_MS,
            goal_met,
            total_watched_ms: raw.total_watched_ms,
            xp,
            level,
            level_xp: xp_for_level(level),
            next_level_xp: xp_for_level(level + 1),
            recent_days,
            achievements,
        })
    }

    /// Progresso de todas as aulas já abertas de um curso.
    /// Resumo de todos os cursos visíveis com algum progresso (cursos sem progresso ficam fora).
    pub fn progress_overview(&self, root_id: i64) -> Result<Vec<CourseSummary>> {
        let rows: std::collections::HashMap<String, (bool, i64)> = {
            let c = self.conn();
            let mut st = c.prepare(
                "SELECT lesson_drive_id, completed_at_ms IS NOT NULL, last_watched_at_ms FROM lesson_progress WHERE root_id = ?1",
            )?;
            let m = st
                .query_map([root_id], |r| Ok((r.get::<_, String>(0)?, (r.get::<_, bool>(1)?, r.get::<_, i64>(2)?))))?
                .collect::<rusqlite::Result<_>>()?;
            m
        };
        if rows.is_empty() {
            return Ok(vec![]);
        }
        let t = self.catalog_tree(root_id)?;
        fn ids(m: &ModuleView, out: &mut Vec<String>) {
            out.extend(m.lessons.iter().map(|l| l.drive_id.clone()));
            for s in &m.modules {
                ids(s, out);
            }
        }
        let mut out = Vec::new();
        for n in t.visible_courses() {
            let (lessons, _, _, modules) = t.contents(&n.drive_id);
            let mut all: Vec<String> = lessons.iter().map(|l| l.drive_id.clone()).collect();
            for m in &modules {
                ids(m, &mut all);
            }
            let mut s = CourseSummary { course_id: n.drive_id.clone(), lessons: all.len() as i64, completed: 0, started: 0, last_watched_at_ms: None };
            for id in &all {
                if let Some((done, at)) = rows.get(id) {
                    s.started += 1;
                    s.completed += i64::from(*done);
                    s.last_watched_at_ms = Some(s.last_watched_at_ms.map_or(*at, |x| x.max(*at)));
                }
            }
            if s.started > 0 {
                out.push(s);
            }
        }
        Ok(out)
    }

    pub fn course_progress(&self, root_id: i64, course_id: &str) -> Result<CourseProgress> {
        let c = self.conn();
        let mut st = c.prepare(&format!("{LESSON_SELECT} WHERE root_id = ?1 AND course_drive_id = ?2 ORDER BY lesson_drive_id"))?;
        let lessons = st.query_map(params![root_id, course_id], lesson_row)?.collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(CourseProgress { course_id: course_id.into(), lessons })
    }

    /// Progresso de uma aula (para retomar do ponto salvo).
    pub fn lesson_progress(&self, root_id: i64, lesson_id: &str) -> Result<Option<LessonProgress>> {
        let c = self.conn();
        Ok(c.query_row(&format!("{LESSON_SELECT} WHERE root_id = ?1 AND lesson_drive_id = ?2"), params![root_id, lesson_id], lesson_row)
            .optional()?)
    }

    /// Aula assistida mais recentemente na biblioteca (para "Continuar assistindo").
    pub fn last_watched(&self, root_id: i64) -> Result<Option<LastWatched>> {
        let c = self.conn();
        Ok(c.query_row(
            "SELECT course_drive_id, lesson_drive_id, position_s, duration_s, last_watched_at_ms
               FROM lesson_progress WHERE root_id = ?1
              ORDER BY last_watched_at_ms DESC, lesson_drive_id LIMIT 1",
            [root_id],
            |r| Ok(LastWatched { course_id: r.get(0)?, lesson_id: r.get(1)?, position_s: r.get(2)?, duration_s: r.get(3)?, at_ms: r.get(4)? }),
        )
        .optional()?)
    }

    /// Dados brutos de estudo (dias, total, XP de eventos, conquistas).
    pub fn study_raw(&self) -> Result<StudyRaw> {
        let c = self.conn();
        let mut st = c.prepare("SELECT day, watched_ms, goal_met_at_ms FROM daily_activity ORDER BY day")?;
        let days = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<rusqlite::Result<Vec<_>>>()?;
        let total_watched_ms: i64 = c.query_row("SELECT COALESCE(SUM(watched_ms), 0) FROM daily_activity", [], |r| r.get(0))?;
        let event_xp: i64 = c.query_row("SELECT COALESCE(SUM(amount), 0) FROM xp_events", [], |r| r.get(0))?;
        let mut st = c.prepare("SELECT id, day, at_ms FROM achievements ORDER BY at_ms, id")?;
        let achievements = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(StudyRaw { days, total_watched_ms, event_xp, achievements })
    }

    /// Registra XP de um evento. Devolve `false` se o evento já tinha sido pago (idempotente).
    pub fn award_xp(&self, key: &str, kind: &str, amount: i64, day: &str, at_ms: i64) -> Result<bool> {
        insert_xp(&self.conn(), key, kind, amount, day, at_ms)
    }

    /// Desbloqueia uma conquista. Devolve `false` se ela já estava desbloqueada (idempotente).
    pub fn unlock_achievement(&self, id: &str, day: &str, at_ms: i64) -> Result<bool> {
        insert_achievement(&self.conn(), id, day, at_ms)
    }
}

const LESSON_SELECT: &str = "SELECT lesson_drive_id, course_drive_id, duration_s, position_s, covered_s, watched_ms,
                                    completed_at_ms IS NOT NULL, last_watched_at_ms FROM lesson_progress";

fn lesson_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<LessonProgress> {
    Ok(LessonProgress {
        lesson_id: r.get(0)?,
        course_id: r.get(1)?,
        duration_s: r.get(2)?,
        position_s: r.get(3)?,
        covered_s: r.get(4)?,
        watched_ms: r.get(5)?,
        completed: r.get(6)?,
        last_watched_at_ms: r.get(7)?,
    })
}

fn day_ms(c: &Connection, day: &str) -> Result<i64> {
    Ok(c.query_row("SELECT watched_ms FROM daily_activity WHERE day = ?1", [day], |r| r.get(0)).optional()?.unwrap_or(0))
}

fn lesson_ms(c: &Connection, root_id: i64, lesson_id: &str) -> Result<i64> {
    Ok(c
        .query_row("SELECT watched_ms FROM lesson_progress WHERE root_id = ?1 AND lesson_drive_id = ?2", params![root_id, lesson_id], |r| r.get(0))
        .optional()?
        .unwrap_or(0))
}

pub(crate) fn insert_xp(c: &Connection, key: &str, kind: &str, amount: i64, day: &str, at_ms: i64) -> Result<bool> {
    let n = c.execute(
        // ON CONFLICT só para a chave: repetir o evento não paga de novo, mas um registro inválido
        // (CHECK) continua sendo erro — `INSERT OR IGNORE` o descartaria em silêncio.
        "INSERT INTO xp_events (key, kind, amount, day, at_ms) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(key) DO NOTHING",
        params![key, kind, amount, day, at_ms],
    )?;
    Ok(n == 1)
}

fn unlock(c: &Connection, id: &str, day: &str, at_ms: i64, events: &mut Vec<GameEvent>) -> Result<()> {
    if insert_achievement(c, id, day, at_ms)? {
        events.push(GameEvent::Achievement { id: id.into() });
    }
    Ok(())
}

fn met_day_indices(c: &Connection) -> Result<Vec<i64>> {
    let mut st = c.prepare("SELECT day FROM daily_activity WHERE goal_met_at_ms IS NOT NULL")?;
    let days = st.query_map([], |r| r.get::<_, String>(0))?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(days.iter().filter_map(|d| day_index(d)).collect())
}

/// Intervalos gravados (JSON [[a,b],...]); valores corrompidos são descartados, nunca quebram o pulso.
fn parse_intervals(raw: &str) -> Vec<(f64, f64)> {
    serde_json::from_str::<Vec<[f64; 2]>>(raw)
        .map(|v| v.into_iter().filter(|[a, b]| a.is_finite() && b.is_finite() && b > a).map(|[a, b]| (a, b)).collect())
        .unwrap_or_default()
}

pub(crate) fn insert_achievement(c: &Connection, id: &str, day: &str, at_ms: i64) -> Result<bool> {
    let n = c.execute(
        "INSERT INTO achievements (id, day, at_ms) VALUES (?1, ?2, ?3) ON CONFLICT(id) DO NOTHING",
        params![id, day, at_ms],
    )?;
    Ok(n == 1)
}
