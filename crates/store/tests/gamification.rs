//! Etapa 6.2 — regras de progresso e gamificação de ponta a ponta, com um player simulado que
//! envia pulsos como o app real (a cada 15 s e a cada mudança de estado) e relógio simulado.
//! Cobre: cobertura e conclusão (≥ 90%), avanço até o fim, velocidade 2×, revisão sem XP
//! duplicado, travamento/pausa, fechamento abrupto, saltos de relógio, virada das 04:00, meta
//! diária, sequência, horas, módulo/curso concluídos, categorias e o painel de estudo.

use estudos_store::{CatalogItem, CommitRequest, GameEvent, PulseInput, Store, Trigger};
use std::collections::HashMap;

const BRT: i32 = 180; // getTimezoneOffset() em Brasília (UTC−3)
const MIN: i64 = 60_000;
const PULSE_MS: i64 = 15_000;

/// Instante UTC de uma hora LOCAL (Brasília) em 2026-11-25 + `day` dias.
fn at(day: i64, h: i64, m: i64) -> i64 {
    (20_782 + day) * 86_400_000 + h * 3_600_000 + m * MIN + i64::from(BRT) * MIN
}

fn it(id: &str, parent: Option<&str>, name: &str, kind: &str, minutes: i64) -> CatalogItem {
    let video = kind == "video";
    CatalogItem {
        drive_id: id.into(),
        parent_drive_id: parent.map(Into::into),
        name: name.into(),
        mime_type: if video { "video/mp4" } else { "application/vnd.google-apps.folder" }.into(),
        kind: kind.into(),
        size: video.then_some(3_000_000),
        md5: video.then(|| format!("md5-{id}")),
        modified_time: None,
        head_revision_id: video.then(|| format!("rev-{id}")),
        extension: video.then(|| "mp4".into()),
        duration_ms: video.then_some(minutes * MIN),
        width: None,
        height: None,
        can_download: Some(true),
        shortcut_target_id: None,
    }
}

/// Curso 01 (Programação): módulo com 2 aulas de 10 min + submódulo com 1 aula de 10 min.
/// Curso 07 (Banco de Dados): 1 aula solta de 40 min (para acumular tempo).
fn setup() -> (Store, i64) {
    let lib = vec![
        it("R", None, "Acervo Fictício", "folder", 0),
        it("C1", Some("R"), "01 - Curso Cometa Azul", "folder", 0),
        it("M1", Some("C1"), "Mod 01 - Cauda", "folder", 0),
        it("V11", Some("M1"), "1.1 - Primeira órbita.mp4", "video", 10),
        it("V12", Some("M1"), "1.2 - Segunda órbita.mp4", "video", 10),
        it("M1S", Some("M1"), "Mod 01 - Satélite", "folder", 0),
        it("VS1", Some("M1S"), "1.3 - Satélite.mp4", "video", 10),
        it("C7", Some("R"), "07 - Curso Nebulosa", "folder", 0),
        it("W1", Some("C7"), "1 - Poeira longa.mp4", "video", 40),
    ];
    let s = Store::open_in_memory().unwrap();
    let root = s.set_active_root("R", "Acervo Fictício").unwrap();
    let run = s.begin_run(root.id, "full").unwrap();
    let map: HashMap<String, CatalogItem> = lib.into_iter().map(|i| (i.drive_id.clone(), i)).collect();
    s.commit_sync(
        &CommitRequest { root_id: root.id, run_id: run, effective_mode: "full", new_token: "t", changes_seen: 0, requests: 1, note: None, root_name: "Acervo Fictício" },
        &map,
    )
    .unwrap();
    s.classify_root(root.id, Trigger::AfterSync, Some(run)).unwrap();
    (s, root.id)
}

/// Player simulado: uma sessão por abertura de aula.
struct Player<'a> {
    s: &'a Store,
    root: i64,
    session: String,
    seq: i64,
    course: &'static str,
    lesson: &'static str,
    pos: f64,
    t: i64,
    events: Vec<GameEvent>,
}

impl<'a> Player<'a> {
    fn open(s: &'a Store, root: i64, course: &'static str, lesson: &'static str, t: i64) -> Self {
        Self::open_at(s, root, course, lesson, t, 0.0)
    }

    /// Reabre a aula na posição salva, como o player real faz ao retomar.
    fn resume(s: &'a Store, root: i64, course: &'static str, lesson: &'static str, t: i64) -> Self {
        let pos = s.lesson_progress(root, lesson).unwrap().map_or(0.0, |lp| lp.position_s);
        Self::open_at(s, root, course, lesson, t, pos)
    }

    fn open_at(s: &'a Store, root: i64, course: &'static str, lesson: &'static str, t: i64, pos: f64) -> Self {
        let mut p = Player { s, root, session: format!("sess-{lesson}-{t}"), seq: 0, course, lesson, pos, t, events: vec![] };
        p.pulse(true, None);
        p
    }

    fn pulse(&mut self, playing: bool, played: Option<(f64, f64)>) -> i64 {
        self.seq += 1;
        let out = self
            .s
            .record_pulse(
                self.root,
                &PulseInput {
                    session_id: &self.session,
                    seq: self.seq,
                    course_id: self.course,
                    lesson_id: self.lesson,
                    playing,
                    position_s: self.pos,
                    duration_s: None,
                    played,
                    at_ms: self.t,
                    tz_offset_min: BRT,
                },
            )
            .unwrap();
        self.events.extend(out.events);
        out.credited_ms
    }

    /// Toca `secs` segundos REAIS na velocidade `rate`, com pulsos a cada 15 s.
    fn play(&mut self, secs: i64, rate: f64) -> i64 {
        let mut credited = 0;
        let mut left = secs * 1000;
        while left > 0 {
            let step = left.min(PULSE_MS);
            self.t += step;
            let from = self.pos;
            self.pos += step as f64 / 1000.0 * rate;
            credited += self.pulse(true, Some((from, self.pos)));
            left -= step;
        }
        credited
    }

    /// Pausa (pulso imediato) e espera `secs`; depois retoma (pulso imediato).
    fn pause(&mut self, secs: i64) {
        self.pulse(false, None);
        self.t += secs * 1000;
        self.pulse(true, None);
    }

    /// Avanço/retrocesso manual: o player envia um pulso no salto, sem trecho tocado.
    fn seek(&mut self, to: f64) {
        self.pulse(true, None);
        self.pos = to;
    }

    fn has(&self, e: &GameEvent) -> bool {
        self.events.contains(e)
    }
}

fn lesson_done(id: &str) -> GameEvent {
    GameEvent::LessonCompleted { lesson_id: id.into() }
}
fn ach(id: &str) -> GameEvent {
    GameEvent::Achievement { id: id.into() }
}

// ---------------------------------------------------------------- conclusão de aula

#[test]
fn lesson_completes_at_ninety_percent_once() {
    let (s, root) = setup();
    let mut p = Player::open(&s, root, "C1", "V11", at(0, 20, 0));
    p.play(525, 1.0); // 87,5% → ainda não
    assert!(!p.has(&lesson_done("V11")));
    assert!(!s.lesson_progress(root, "V11").unwrap().unwrap().completed);
    p.play(15, 1.0); // 540 s = 90%
    assert!(p.has(&lesson_done("V11")));
    assert!(p.has(&GameEvent::Xp { kind: "lesson".into(), amount: 10 }));
    assert!(p.has(&ach("first_lesson")));
    let lp = s.lesson_progress(root, "V11").unwrap().unwrap();
    assert!(lp.completed);
    assert!((lp.covered_s - 540.0).abs() < 1e-6);
    // revisão completa: soma tempo, NÃO paga XP de novo
    let mut again = Player::open(&s, root, "C1", "V11", at(0, 21, 0));
    again.play(600, 1.0);
    assert!(again.events.iter().all(|e| !matches!(e, GameEvent::LessonCompleted { .. } | GameEvent::Xp { kind: _, amount: 10 })));
    let raw = s.study_raw().unwrap();
    assert_eq!(raw.event_xp, 10);
    assert_eq!(s.lesson_progress(root, "V11").unwrap().unwrap().watched_ms, (540 + 600) * 1000);
}

#[test]
fn skipping_to_the_end_does_not_complete() {
    let (s, root) = setup();
    let mut p = Player::open(&s, root, "C1", "V11", at(0, 20, 0));
    p.play(60, 1.0);
    p.seek(580.0);
    p.play(30, 1.0); // toca até depois do fim (o vídeo para em 600)
    let lp = s.lesson_progress(root, "V11").unwrap().unwrap();
    assert!(!lp.completed, "só ~80 s distintos foram tocados");
    assert!((lp.covered_s - 80.0).abs() < 1e-6);
    // um "trecho" impossível (salto escondido dentro do pulso) é limitado ao tempo real
    let mut cheat = Player::open(&s, root, "C1", "V12", at(0, 21, 0));
    cheat.t += PULSE_MS;
    cheat.pulse(true, Some((0.0, 599.0)));
    assert!((s.lesson_progress(root, "V12").unwrap().unwrap().covered_s - 32.0).abs() < 1e-6);
}

#[test]
fn double_speed_counts_real_time_and_still_completes() {
    let (s, root) = setup();
    let mut p = Player::open(&s, root, "C1", "V11", at(0, 20, 0));
    let credited = p.play(270, 2.0); // 4,5 min reais = 9 min de vídeo
    assert_eq!(credited, 270_000, "tempo real, não tempo de vídeo");
    assert!(p.has(&lesson_done("V11")));
    assert_eq!(s.study_raw().unwrap().total_watched_ms, 270_000);
}

#[test]
fn buffering_pause_and_abrupt_close_add_nothing() {
    let (s, root) = setup();
    let mut p = Player::open(&s, root, "C1", "V11", at(0, 20, 0));
    p.play(30, 1.0);
    // travamento: o player reporta "não tocando" enquanto carrega; nenhum tempo nem trecho
    p.pulse(false, None);
    p.t += 40_000;
    p.pulse(false, None);
    p.t += 5_000;
    p.pulse(true, None);
    p.pause(600); // pausa longa
    p.play(15, 1.0);
    // fechamento abrupto: nenhum pulso final; nova sessão 1 h depois
    let mut later = Player::resume(&s, root, "C1", "V11", p.t + 60 * MIN);
    assert!((later.pos - 45.0).abs() < 1e-6, "a posição salva é a do último pulso recebido");
    later.play(15, 1.0);
    assert_eq!(s.study_raw().unwrap().total_watched_ms, (30 + 15 + 15) * 1000);
    assert!((s.lesson_progress(root, "V11").unwrap().unwrap().covered_s - 60.0).abs() < 1e-6);
}

#[test]
fn clock_jumps_credit_nothing() {
    let (s, root) = setup();
    let mut p = Player::open(&s, root, "C1", "V11", at(0, 20, 0));
    p.play(15, 1.0);
    p.t += 2 * 60 * MIN; // relógio adiantou 2 h no meio da reprodução
    assert_eq!(p.pulse(true, Some((p.pos, p.pos + 15.0))), 0);
    p.t -= 3 * 60 * MIN; // e voltou 3 h
    assert_eq!(p.pulse(true, Some((p.pos, p.pos + 15.0))), 0);
    assert_eq!(s.study_raw().unwrap().total_watched_ms, 15_000);
    assert!((s.lesson_progress(root, "V11").unwrap().unwrap().covered_s - 15.0).abs() < 1e-6);
}

// ---------------------------------------------------------------- módulo, curso, categoria

#[test]
fn module_and_course_completion_pay_once_and_unlock_category() {
    let (s, root) = setup();
    let t = at(0, 9, 0);
    let mut a = Player::open(&s, root, "C1", "V11", t);
    a.play(540, 1.0);
    let mut b = Player::open(&s, root, "C1", "V12", a.t + MIN);
    b.play(540, 1.0);
    // o submódulo ainda não foi assistido: módulo externo e curso continuam abertos
    assert!(b.events.iter().all(|e| !matches!(e, GameEvent::ModuleCompleted { .. } | GameEvent::CourseCompleted { .. })));
    let mut c = Player::open(&s, root, "C1", "VS1", b.t + MIN);
    c.play(540, 1.0);
    assert!(c.has(&GameEvent::ModuleCompleted { module_id: "M1S".into() }));
    assert!(c.has(&GameEvent::ModuleCompleted { module_id: "M1".into() }));
    assert!(c.has(&GameEvent::CourseCompleted { course_id: "C1".into() }));
    assert!(c.has(&ach("first_module:programacao")), "curso 01 é Programação");
    assert!(c.has(&ach("first_course")));
    // XP de eventos: 3 aulas (30) + 2 módulos (100) + curso (200)
    assert_eq!(s.study_raw().unwrap().event_xp, 330);
    // reconciliar de novo não paga nada
    assert!(s.reconcile_course(root, "C1", c.t, BRT).unwrap().is_empty());
    assert_eq!(s.study_raw().unwrap().event_xp, 330);
}

// ---------------------------------------------------------------- meta, sequência, horas

/// Estuda `minutes` minutos reais a partir de `start` (sessões de até 40 min na aula longa).
fn study(s: &Store, root: i64, start: i64, minutes: i64) -> Vec<GameEvent> {
    let mut events = vec![];
    let mut t = start;
    let mut left = minutes;
    while left > 0 {
        let chunk = left.min(38);
        let mut p = Player::open(s, root, "C7", "W1", t);
        p.play(chunk * 60, 1.0);
        events.extend(p.events);
        t = p.t + MIN;
        left -= chunk;
    }
    events
}

#[test]
fn daily_goal_is_paid_once_per_logical_day() {
    let (s, root) = setup();
    let ev = study(&s, root, at(0, 19, 0), 59);
    assert!(!ev.contains(&GameEvent::DailyGoalMet { day: "2026-11-25".into() }));
    let ev = study(&s, root, at(0, 21, 0), 1);
    assert!(ev.contains(&GameEvent::DailyGoalMet { day: "2026-11-25".into() }));
    assert!(ev.contains(&GameEvent::Xp { kind: "daily_goal".into(), amount: 30 }));
    let ev = study(&s, root, at(0, 22, 0), 30);
    assert!(!ev.iter().any(|e| matches!(e, GameEvent::DailyGoalMet { .. })), "mais tempo no mesmo dia não paga de novo");
    let stats = s.study_stats(at(0, 23, 0), BRT).unwrap();
    assert!(stats.goal_met);
    assert_eq!(stats.today_watched_ms, 90 * MIN);
    assert_eq!(stats.streak.current, 1);
    assert!(!stats.streak.at_risk);
    // XP: 90 minutos + 30 da meta + 10 (aula de 40 min concluída) + 200 (curso de aula única)
    assert_eq!(stats.xp, 90 + 30 + 10 + 200);
    assert_eq!(stats.level, 3, "nível 3 a partir de 300 XP");
    assert_eq!((stats.level_xp, stats.next_level_xp), (300, 600));
}

#[test]
fn study_crossing_four_am_counts_for_each_logical_day() {
    let (s, root) = setup();
    // 50 min antes das 04:00 e 15 min depois: nenhum dos dois dias bate a meta
    study(&s, root, at(1, 3, 9), 65);
    let raw = s.study_raw().unwrap();
    let days: HashMap<&str, i64> = raw.days.iter().map(|(d, ms, _)| (d.as_str(), *ms)).collect();
    assert_eq!(days.values().sum::<i64>(), 65 * MIN);
    assert!(days["2026-11-25"] < 60 * MIN && days["2026-11-26"] < 60 * MIN);
    assert!(raw.days.iter().all(|(_, _, g)| g.is_none()));
}

#[test]
fn streak_grows_is_at_risk_today_and_breaks_after_a_missed_day() {
    let (s, root) = setup();
    for day in 0..3 {
        study(&s, root, at(day, 19, 0), 60);
    }
    let raw = s.study_raw().unwrap();
    assert!(raw.achievements.iter().any(|(id, day, _)| id == "streak_3" && day == "2026-11-27"));
    // dia 3 (28/11), antes de estudar: sequência 3, em risco
    let st = s.study_stats(at(3, 10, 0), BRT).unwrap();
    assert_eq!((st.streak.current, st.streak.at_risk, st.streak.today_met), (3, true, false));
    assert_eq!(st.recent_days.len(), 14);
    assert_eq!(st.recent_days.last().unwrap().day, "2026-11-28");
    // às 03:30 do dia 29 ainda é o dia lógico 28 → continua em risco, não quebrou
    let st = s.study_stats(at(4, 3, 30), BRT).unwrap();
    assert_eq!((st.today.as_str(), st.streak.current), ("2026-11-28", 3));
    // dia 29 (o 28 ficou abaixo da meta): sequência zerada, melhor preservada
    let st = s.study_stats(at(4, 10, 0), BRT).unwrap();
    assert_eq!((st.streak.current, st.streak.best), (0, 3));
    study(&s, root, at(4, 19, 0), 60);
    let st = s.study_stats(at(4, 22, 0), BRT).unwrap();
    assert_eq!((st.streak.current, st.streak.best, st.streak.today_met), (1, 3, true));
}

#[test]
fn ten_hours_milestone_unlocks_once() {
    let (s, root) = setup();
    let mut events = vec![];
    for day in 0..5 {
        events.extend(study(&s, root, at(day, 8, 0), 120)); // 2 h por dia → 10 h
    }
    assert_eq!(events.iter().filter(|e| **e == ach("hours_10")).count(), 1);
    let st = s.study_stats(at(4, 23, 0), BRT).unwrap();
    assert_eq!(st.total_watched_ms, 600 * MIN);
    let unlocked: Vec<&str> = st.achievements.iter().filter(|a| a.unlocked_at_ms.is_some()).map(|a| a.id.as_str()).collect();
    assert!(unlocked.contains(&"hours_10") && unlocked.contains(&"streak_3"));
    assert!(!unlocked.contains(&"hours_50"));
    // o painel lista TODAS as conquistas (bloqueadas também), em ordem estável
    assert_eq!(st.achievements.len(), 18);
    assert_eq!(st.achievements[0].id, "first_lesson");
}

#[test]
fn stats_start_from_zero() {
    let (s, _) = setup();
    let st = s.study_stats(at(0, 12, 0), BRT).unwrap();
    assert_eq!((st.xp, st.level, st.total_watched_ms, st.today_watched_ms), (0, 1, 0, 0));
    assert_eq!((st.streak.current, st.streak.best), (0, 0));
    assert!(st.achievements.iter().all(|a| a.unlocked_at_ms.is_none()));
    assert_eq!(st.goal_ms, 60 * MIN);
}

// ---------------------------------------------------------------- resumo por curso (6.3)

#[test]
fn overview_counts_only_visible_lessons_of_started_courses() {
    let (s, root) = setup();
    assert!(s.progress_overview(root).unwrap().is_empty(), "sem progresso, nada");
    let mut a = Player::open(&s, root, "C1", "V11", at(0, 9, 0));
    a.play(540, 1.0);
    let mut b = Player::open(&s, root, "C1", "V12", a.t + MIN);
    b.play(30, 1.0);
    let ov = s.progress_overview(root).unwrap();
    assert_eq!(ov.len(), 1, "o curso 07 não foi aberto");
    let c1 = &ov[0];
    assert_eq!((c1.course_id.as_str(), c1.lessons, c1.completed, c1.started), ("C1", 3, 1, 2));
    assert_eq!(c1.last_watched_at_ms, Some(b.t));
}

// ---------------------------------------------------------------- número repetido (31 / 31B)

#[test]
fn repeated_course_number_gets_ordinals_and_distinct_categories() {
    let lib = vec![
        it("R", None, "Acervo Fictício", "folder", 0),
        it("A", Some("R"), "31 - Curso Alfa", "folder", 0),
        it("AM", Some("A"), "Mod 01 - Início", "folder", 0),
        it("AV", Some("AM"), "1.1 - Abertura.mp4", "video", 10),
        it("B", Some("R"), "31 - Curso Beta", "folder", 0),
        it("BM", Some("B"), "Mod 01 - Início", "folder", 0),
        it("BV", Some("BM"), "1.1 - Abertura.mp4", "video", 10),
    ];
    let s = Store::open_in_memory().unwrap();
    let root = s.set_active_root("R", "Acervo Fictício").unwrap();
    let run = s.begin_run(root.id, "full").unwrap();
    let map: HashMap<String, CatalogItem> = lib.into_iter().map(|i| (i.drive_id.clone(), i)).collect();
    s.commit_sync(
        &CommitRequest { root_id: root.id, run_id: run, effective_mode: "full", new_token: "t", changes_seen: 0, requests: 1, note: None, root_name: "Acervo Fictício" },
        &map,
    )
    .unwrap();
    s.classify_root(root.id, Trigger::AfterSync, Some(run)).unwrap();
    let root = root.id;

    let cards = s.catalog_courses(root).unwrap();
    let ord: Vec<(&str, i64)> = cards.iter().map(|c| (c.drive_id.as_str(), c.ordinal)).collect();
    assert_eq!(ord, vec![("A", 1), ("B", 2)]);
    assert_eq!(s.catalog_course(root, "B").unwrap().unwrap().course.ordinal, 2);

    // 31 (1º) = Inteligência Artificial; 31B (2º) = Programação
    let mut b = Player::open(&s, root, "B", "BV", at(0, 9, 0));
    b.play(540, 1.0);
    assert!(b.has(&ach("first_module:programacao")));
    let mut a = Player::open(&s, root, "A", "AV", b.t + MIN);
    a.play(540, 1.0);
    assert!(a.has(&ach("first_module:inteligencia-artificial")));
}
