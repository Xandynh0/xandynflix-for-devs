//! Etapa 6.1 — persistência do progresso: migração v4 com backup, ingestão de pulsos com relógio
//! simulado, idempotência (pulsos, XP, conquistas) e validações. Acervo fictício.

use estudos_store::{CatalogItem, CommitRequest, PulseInput, Store, StoreError, Trigger, MIGRATIONS};
use std::collections::HashMap;

const BRT: i32 = 180; // getTimezoneOffset() em Brasília (UTC−3)
const MIN: i64 = 60_000;

/// Instante UTC de uma hora LOCAL (Brasília) em 2026-11-25 + `day_offset` dias.
fn at(day_offset: i64, h: i64, m: i64, s: i64) -> i64 {
    // 2026-11-25 00:00 UTC = 20 782 dias desde a época
    (20_782 + day_offset) * 86_400_000 + h * 3_600_000 + m * MIN + s * 1000 + i64::from(BRT) * MIN
}

fn it(id: &str, parent: Option<&str>, name: &str, kind: &str) -> CatalogItem {
    let mime = if kind == "folder" { "application/vnd.google-apps.folder" } else { "video/mp4" };
    let file = kind != "folder";
    CatalogItem {
        drive_id: id.into(),
        parent_drive_id: parent.map(Into::into),
        name: name.into(),
        mime_type: mime.into(),
        kind: kind.into(),
        size: file.then_some(3_000_000),
        md5: file.then(|| format!("md5-{id}")),
        modified_time: None,
        head_revision_id: file.then(|| format!("rev-{id}")),
        extension: (kind == "video").then(|| "mp4".into()),
        duration_ms: (kind == "video").then_some(600_000), // 10 min
        width: None,
        height: None,
        can_download: Some(true),
        shortcut_target_id: None,
    }
}

fn library() -> Vec<CatalogItem> {
    vec![
        it("R", None, "Acervo Fictício", "folder"),
        it("C1", Some("R"), "01 - Curso Cometa Azul", "folder"),
        it("M1", Some("C1"), "Mod 01 - Cauda", "folder"),
        it("V11", Some("M1"), "1.1 - Primeira órbita.mp4", "video"),
        it("V12", Some("M1"), "1.2 - Segunda órbita.mp4", "video"),
        it("C2", Some("R"), "02 - Curso Nebulosa", "folder"),
        it("W11", Some("C2"), "1.1 - Poeira.mp4", "video"),
    ]
}

fn setup() -> (Store, i64) {
    let s = Store::open_in_memory().unwrap();
    let root = s.set_active_root("R", "Acervo Fictício").unwrap();
    let run = s.begin_run(root.id, "full").unwrap();
    let map: HashMap<String, CatalogItem> = library().into_iter().map(|i| (i.drive_id.clone(), i)).collect();
    s.commit_sync(
        &CommitRequest { root_id: root.id, run_id: run, effective_mode: "full", new_token: "t", changes_seen: 0, requests: 1, note: None, root_name: "Acervo Fictício" },
        &map,
    )
    .unwrap();
    s.classify_root(root.id, Trigger::AfterSync, Some(run)).unwrap();
    (s, root.id)
}

fn pulse<'a>(session: &'a str, seq: i64, lesson: &'a str, playing: bool, at_ms: i64) -> PulseInput<'a> {
    PulseInput {
        session_id: session,
        seq,
        course_id: if lesson == "W11" { "C2" } else { "C1" },
        lesson_id: lesson,
        playing,
        position_s: seq as f64 * 15.0,
        duration_s: Some(999.0),
        played: None,
        at_ms,
        tz_offset_min: BRT,
    }
}

fn tmp_db(name: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("estudos-progress-{name}-{}", rand::random::<u32>()));
    std::fs::create_dir_all(&dir).unwrap();
    dir.join("app.db")
}

// ---------------------------------------------------------------- migração

#[test]
fn upgrade_v3_to_v4_backs_up_and_keeps_data() {
    let path = tmp_db("upgrade");
    {
        let (s, r) = Store::open_with_migrations(&path, &MIGRATIONS[..3]).unwrap();
        assert_eq!(r.to_version, 3);
        s.set_setting("player_prefs", &serde_json::json!({ "volume": 0.5 })).unwrap();
        s.set_active_root("R", "Acervo Fictício").unwrap();
    }
    let (s, r) = Store::open(&path).unwrap();
    assert_eq!((r.from_version, r.to_version), (3, 4));
    assert_eq!(s.schema_version().unwrap(), 4);
    // dados anteriores intactos
    assert_eq!(s.get_setting::<serde_json::Value>("player_prefs").unwrap().unwrap()["volume"], 0.5);
    assert!(s.active_root().unwrap().is_some());
    // backup consistente da v3 ao lado do banco
    let backup = r.backup.expect("backup antes da migração");
    assert!(backup.to_string_lossy().ends_with("app.bak-v3"));
    let (b, br) = Store::open_with_migrations(&backup, &MIGRATIONS[..3]).unwrap();
    assert_eq!(br.to_version, 3);
    assert_eq!(b.schema_version().unwrap(), 3);
    assert_eq!(b.get_setting::<serde_json::Value>("player_prefs").unwrap().unwrap()["volume"], 0.5);
    // tabelas novas vazias e reabrir não migra de novo
    assert_eq!(s.study_raw().unwrap().total_watched_ms, 0);
    drop(s);
    let (_, again) = Store::open(&path).unwrap();
    assert_eq!((again.from_version, again.to_version), (4, 4));
    assert!(again.backup.is_none());
}

#[test]
fn schema_constraints_reject_garbage() {
    let s = Store::open_in_memory().unwrap();
    // dia malformado e XP não positivo são barrados pelo próprio banco
    assert!(s.award_xp("goal:x", "daily_goal", 30, "25/11/2026", 1).is_err());
    assert!(s.award_xp("goal:2026-11-25", "daily_goal", 0, "2026-11-25", 1).is_err());
    assert!(s.award_xp("x", "bonus", 5, "2026-11-25", 1).is_err());
    assert!(s.unlock_achievement("", "2026-11-25", 1).is_err());
    assert!(s.unlock_achievement("streak_3", "ontem", 1).is_err());
    assert_eq!(s.study_raw().unwrap().event_xp, 0, "nada inválido foi gravado");
}

// ---------------------------------------------------------------- pulsos e tempo

#[test]
fn credits_real_time_only_between_playing_pulses() {
    let (s, root) = setup();
    let t0 = at(0, 20, 0, 0);
    let a = s.record_pulse(root, &pulse("sessao-aaaa", 1, "V11", true, t0)).unwrap();
    assert!(a.accepted);
    assert_eq!(a.credited_ms, 0, "primeiro pulso não credita");
    let b = s.record_pulse(root, &pulse("sessao-aaaa", 2, "V11", true, t0 + 15_000)).unwrap();
    assert_eq!(b.credited_ms, 15_000);
    // pausa: o intervalo ATÉ o pulso de pausa ainda era reprodução
    let c = s.record_pulse(root, &pulse("sessao-aaaa", 3, "V11", false, t0 + 25_000)).unwrap();
    assert_eq!(c.credited_ms, 10_000);
    // pausado → nada
    let d = s.record_pulse(root, &pulse("sessao-aaaa", 4, "V11", false, t0 + 40_000)).unwrap();
    assert_eq!(d.credited_ms, 0);
    let e = s.record_pulse(root, &pulse("sessao-aaaa", 5, "V11", true, t0 + 50_000)).unwrap();
    assert_eq!(e.credited_ms, 0, "o intervalo pausado não conta");
    let f = s.record_pulse(root, &pulse("sessao-aaaa", 6, "V11", true, t0 + 65_000)).unwrap();
    assert_eq!(f.credited_ms, 15_000);
    assert_eq!(f.day, "2026-11-25");
    assert_eq!(f.day_watched_ms, 40_000);
    assert_eq!(f.lesson_watched_ms, 40_000);
    let p = s.lesson_progress(root, "V11").unwrap().unwrap();
    assert_eq!(p.position_s, 90.0);
    assert_eq!(p.duration_s, Some(600.0), "duração do catálogo tem prioridade sobre a do player");
    assert!(!p.completed);
}

#[test]
fn duplicate_and_out_of_order_pulses_change_nothing() {
    let (s, root) = setup();
    let t0 = at(0, 20, 0, 0);
    s.record_pulse(root, &pulse("sessao-bbbb", 1, "V11", true, t0)).unwrap();
    s.record_pulse(root, &pulse("sessao-bbbb", 2, "V11", true, t0 + 15_000)).unwrap();
    // reenvio do mesmo pulso (rede/IPC repetiu) e pulso atrasado
    let dup = s.record_pulse(root, &pulse("sessao-bbbb", 2, "V11", true, t0 + 15_000)).unwrap();
    assert!(!dup.accepted);
    assert_eq!(dup.credited_ms, 0);
    let old = s.record_pulse(root, &pulse("sessao-bbbb", 1, "V11", true, t0 + 16_000)).unwrap();
    assert!(!old.accepted);
    assert_eq!(s.study_raw().unwrap().total_watched_ms, 15_000);
    assert_eq!(dup.day_watched_ms, 15_000);
}

#[test]
fn discontinuity_and_clock_changes_credit_nothing() {
    let (s, root) = setup();
    let t0 = at(0, 20, 0, 0);
    s.record_pulse(root, &pulse("sessao-cccc", 1, "V11", true, t0)).unwrap();
    // app fechado/suspenso: próximo pulso 10 min depois → nada (não se inventa reprodução)
    let gap = s.record_pulse(root, &pulse("sessao-cccc", 2, "V11", true, t0 + 10 * MIN)).unwrap();
    assert!(gap.accepted);
    assert_eq!(gap.credited_ms, 0);
    // relógio do sistema voltou 1 h
    let back = s.record_pulse(root, &pulse("sessao-cccc", 3, "V11", true, t0 + 10 * MIN - 60 * MIN)).unwrap();
    assert_eq!(back.credited_ms, 0);
    // e a contagem retoma normalmente a partir do novo relógio
    let next = s.record_pulse(root, &pulse("sessao-cccc", 4, "V11", true, t0 - 50 * MIN + 15_000)).unwrap();
    assert_eq!(next.credited_ms, 15_000);
    assert_eq!(s.study_raw().unwrap().total_watched_ms, 15_000);
}

#[test]
fn session_crossing_four_am_is_split_between_logical_days() {
    let (s, root) = setup();
    let t0 = at(1, 3, 59, 50); // 03:59:50 local do dia 26 → dia lógico 25
    s.record_pulse(root, &pulse("sessao-dddd", 1, "V11", true, t0)).unwrap();
    let out = s.record_pulse(root, &pulse("sessao-dddd", 2, "V11", true, t0 + 15_000)).unwrap();
    assert_eq!(out.credited_ms, 15_000);
    assert_eq!(out.day, "2026-11-26");
    assert_eq!(out.day_watched_ms, 5_000);
    let raw = s.study_raw().unwrap();
    assert_eq!(raw.days, vec![("2026-11-25".to_string(), 10_000, None), ("2026-11-26".to_string(), 5_000, None)]);
}

#[test]
fn rewatching_adds_time_and_last_watched_follows_latest() {
    let (s, root) = setup();
    let t0 = at(0, 20, 0, 0);
    for (sess, lesson, base) in [("sessao-eee1", "V11", t0), ("sessao-eee2", "W11", t0 + MIN), ("sessao-eee3", "V11", t0 + 2 * MIN)] {
        s.record_pulse(root, &pulse(sess, 1, lesson, true, base)).unwrap();
        s.record_pulse(root, &pulse(sess, 2, lesson, true, base + 15_000)).unwrap();
    }
    assert_eq!(s.lesson_progress(root, "V11").unwrap().unwrap().watched_ms, 30_000, "revisão soma no tempo da aula");
    let last = s.last_watched(root).unwrap().unwrap();
    assert_eq!((last.course_id.as_str(), last.lesson_id.as_str()), ("C1", "V11"));
    let c1 = s.course_progress(root, "C1").unwrap();
    assert_eq!(c1.lessons.iter().map(|l| l.lesson_id.as_str()).collect::<Vec<_>>(), vec!["V11"]);
    assert_eq!(s.study_raw().unwrap().total_watched_ms, 45_000);
}

// ---------------------------------------------------------------- validações

#[test]
fn rejects_unknown_lesson_mismatched_session_and_bad_ids_without_writing() {
    let (s, root) = setup();
    let t0 = at(0, 20, 0, 0);
    // aula de outro curso
    let mut bad = pulse("sessao-ffff", 1, "W11", true, t0);
    bad.course_id = "C1";
    assert!(matches!(s.record_pulse(root, &bad), Err(StoreError::Invalid(_))));
    // aula inexistente
    let mut ghost = pulse("sessao-ffff", 1, "V11", true, t0);
    ghost.lesson_id = "NAO-EXISTE";
    assert!(matches!(s.record_pulse(root, &ghost), Err(StoreError::Invalid(_))));
    // ids de sessão inválidos e sequência zero
    assert!(matches!(s.record_pulse(root, &pulse("curto", 1, "V11", true, t0)), Err(StoreError::Invalid(_))));
    assert!(matches!(s.record_pulse(root, &pulse("sessao com espaço", 1, "V11", true, t0)), Err(StoreError::Invalid(_))));
    assert!(matches!(s.record_pulse(root, &pulse("sessao-ffff", 0, "V11", true, t0)), Err(StoreError::Invalid(_))));
    // nada foi gravado
    assert!(s.last_watched(root).unwrap().is_none());
    assert_eq!(s.study_raw().unwrap(), estudos_store::StudyRaw { days: vec![], total_watched_ms: 0, event_xp: 0, achievements: vec![] });
    // sessão aberta para uma aula não pode ser usada para outra
    s.record_pulse(root, &pulse("sessao-gggg", 1, "V11", true, t0)).unwrap();
    assert!(matches!(s.record_pulse(root, &pulse("sessao-gggg", 2, "V12", true, t0 + 15_000)), Err(StoreError::Invalid(_))));
}

#[test]
fn absurd_positions_are_sanitized() {
    let (s, root) = setup();
    let mut p = pulse("sessao-hhhh", 1, "V11", false, at(0, 20, 0, 0));
    p.position_s = f64::NAN;
    p.duration_s = Some(f64::INFINITY);
    s.record_pulse(root, &p).unwrap();
    let lp = s.lesson_progress(root, "V11").unwrap().unwrap();
    assert_eq!(lp.position_s, 0.0);
    assert_eq!(lp.duration_s, Some(600.0));
}

// ---------------------------------------------------------------- idempotência de XP e conquistas

#[test]
fn xp_events_and_achievements_are_paid_once() {
    let s = Store::open_in_memory().unwrap();
    assert!(s.award_xp("lesson:1:V11", "lesson", 10, "2026-11-25", 1).unwrap());
    assert!(!s.award_xp("lesson:1:V11", "lesson", 10, "2026-11-25", 2).unwrap(), "o mesmo evento não paga duas vezes");
    assert!(s.award_xp("goal:2026-11-25", "daily_goal", 30, "2026-11-25", 3).unwrap());
    assert_eq!(s.study_raw().unwrap().event_xp, 40);
    assert!(s.unlock_achievement("first_lesson", "2026-11-25", 1).unwrap());
    assert!(!s.unlock_achievement("first_lesson", "2026-11-26", 9).unwrap());
    let raw = s.study_raw().unwrap();
    assert_eq!(raw.achievements, vec![("first_lesson".to_string(), "2026-11-25".to_string(), 1)]);
}

#[test]
fn progress_survives_reopen() {
    let path = tmp_db("reopen");
    {
        let (s, _) = Store::open(&path).unwrap();
        let root = s.set_active_root("R", "Acervo Fictício").unwrap();
        let run = s.begin_run(root.id, "full").unwrap();
        let map: HashMap<String, CatalogItem> = library().into_iter().map(|i| (i.drive_id.clone(), i)).collect();
        s.commit_sync(
            &CommitRequest { root_id: root.id, run_id: run, effective_mode: "full", new_token: "t", changes_seen: 0, requests: 1, note: None, root_name: "Acervo Fictício" },
            &map,
        )
        .unwrap();
        s.classify_root(root.id, Trigger::AfterSync, Some(run)).unwrap();
        let t0 = at(0, 20, 0, 0);
        s.record_pulse(root.id, &pulse("sessao-iiii", 1, "V11", true, t0)).unwrap();
        s.record_pulse(root.id, &pulse("sessao-iiii", 2, "V11", true, t0 + 15_000)).unwrap();
    }
    let (s, _) = Store::open(&path).unwrap();
    let root = s.active_root().unwrap().unwrap().id;
    assert_eq!(s.study_raw().unwrap().total_watched_ms, 15_000);
    // a sessão continua após reabrir: o próximo pulso só credita se o intervalo for plausível
    let late = s.record_pulse(root, &pulse("sessao-iiii", 3, "V11", true, at(0, 20, 5, 0))).unwrap();
    assert_eq!(late.credited_ms, 0);
}
