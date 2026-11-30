//! Regras PURAS de progresso e gamificação (Etapa 6.2) — sem banco, sem relógio.
//!
//! - trechos tocados do vídeo: validação de plausibilidade e união de intervalos;
//! - conclusão de aula: ≥ 90% da duração efetivamente tocada (pular para o fim não conclui);
//! - XP: 1 por minuto assistido (derivado do total) + eventos (meta 30, aula 10, módulo 50,
//!   curso 200), sem multiplicador;
//! - nível: chegar ao nível L exige 100·(L−1)·L/2 de XP acumulado (2 → 100, 3 → 300, 4 → 600);
//! - sequência: dias lógicos consecutivos com ≥ 60 min; o dia atual não quebra a sequência
//!   enquanto não termina ("em risco" até bater a meta);
//! - conquistas e categorias dos cursos (tabela fixa por NÚMERO do curso, sem títulos).

use serde::Serialize;

/// Fração da duração que precisa ter sido tocada para concluir a aula (definição 9).
pub const COMPLETION_RATIO: f64 = 0.9;
/// Velocidade máxima do player (`PLAYBACK_RATES` na interface).
pub const MAX_PLAYBACK_RATE: f64 = 2.0;
/// Folga para arredondamentos entre o tempo real e a posição do vídeo (s).
pub const SEGMENT_SLACK_S: f64 = 2.0;

pub const XP_DAILY_GOAL: i64 = 30;
pub const XP_LESSON: i64 = 10;
pub const XP_MODULE: i64 = 50;
pub const XP_COURSE: i64 = 200;
const MINUTE_MS: i64 = 60_000;
const HOUR_MS: i64 = 60 * MINUTE_MS;

pub const STREAK_MILESTONES: [i64; 4] = [3, 7, 30, 100];
pub const HOUR_MILESTONES: [i64; 3] = [10, 50, 100];

// ---------------------------------------------------------------- trechos tocados

/// Trecho [de, até) do vídeo tocado desde o pulso anterior, aceito só se for plausível para o
/// tempo REAL creditado: no máximo `crédito × velocidade máxima + folga`. Um salto (avanço
/// manual) nunca vira trecho assistido: o excesso é descartado. Limita ao intervalo do vídeo.
pub fn plausible_segment(from_s: f64, to_s: f64, credited_ms: i64, duration_s: Option<f64>) -> Option<(f64, f64)> {
    if credited_ms <= 0 || !from_s.is_finite() || !to_s.is_finite() || to_s <= from_s {
        return None;
    }
    let max_len = credited_ms as f64 / 1000.0 * MAX_PLAYBACK_RATE + SEGMENT_SLACK_S;
    let mut a = from_s.max(0.0);
    let mut b = to_s.min(a + max_len);
    if let Some(d) = duration_s.filter(|d| d.is_finite() && *d > 0.0) {
        a = a.min(d);
        b = b.min(d);
    }
    (b > a).then_some((a, b))
}

/// Une um trecho aos intervalos já tocados (ordenados, sem sobreposição). Devolve os intervalos
/// resultantes e o total coberto (s). Trechos que se tocam ou se sobrepõem viram um só.
pub fn merge_interval(intervals: &[(f64, f64)], seg: (f64, f64)) -> (Vec<(f64, f64)>, f64) {
    let mut all: Vec<(f64, f64)> = intervals.iter().copied().filter(|(a, b)| b > a).collect();
    all.push(seg);
    all.sort_by(|x, y| x.0.total_cmp(&y.0));
    let mut out: Vec<(f64, f64)> = Vec::with_capacity(all.len());
    for (a, b) in all {
        match out.last_mut() {
            Some(last) if a <= last.1 => last.1 = last.1.max(b),
            _ => out.push((a, b)),
        }
    }
    let covered = out.iter().map(|(a, b)| b - a).sum();
    (out, covered)
}

pub fn is_complete(covered_s: f64, duration_s: Option<f64>) -> bool {
    match duration_s {
        Some(d) if d.is_finite() && d > 0.0 => covered_s >= d * COMPLETION_RATIO - 1e-6,
        _ => false,
    }
}

// ---------------------------------------------------------------- XP e nível

/// XP total = 1 por minuto inteiro assistido + XP de eventos.
pub fn total_xp(total_watched_ms: i64, event_xp: i64) -> i64 {
    total_watched_ms.max(0) / MINUTE_MS + event_xp.max(0)
}

/// XP acumulado necessário para chegar ao nível `level` (nível 1 = 0).
pub fn xp_for_level(level: i64) -> i64 {
    let l = level.max(1);
    100 * (l - 1) * l / 2
}

/// Nível correspondente ao XP total.
pub fn level_for_xp(xp: i64) -> i64 {
    let mut level = 1;
    while xp_for_level(level + 1) <= xp {
        level += 1;
    }
    level
}

// ---------------------------------------------------------------- sequência

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Streak {
    /// Dias consecutivos com a meta batida, terminando hoje (se a meta de hoje foi batida) ou
    /// ontem (hoje ainda em andamento).
    pub current: i64,
    /// Maior sequência já alcançada.
    pub best: i64,
    pub today_met: bool,
    /// Hoje ainda não bateu a meta: a sequência atual depende de hoje.
    pub at_risk: bool,
}

/// `met_days`: índices dos dias lógicos em que a meta foi batida (qualquer ordem).
pub fn streak(met_days: &[i64], today: i64) -> Streak {
    let mut days: Vec<i64> = met_days.iter().copied().filter(|d| *d <= today).collect();
    days.sort_unstable();
    days.dedup();
    let set: std::collections::HashSet<i64> = days.iter().copied().collect();
    let today_met = set.contains(&today);
    let mut current = 0;
    let mut d = if today_met { today } else { today - 1 };
    while set.contains(&d) {
        current += 1;
        d -= 1;
    }
    let (mut best, mut run, mut prev) = (0, 0, i64::MIN);
    for &x in &days {
        run = if prev != i64::MIN && x == prev + 1 { run + 1 } else { 1 };
        best = best.max(run);
        prev = x;
    }
    Streak { current, best: best.max(current), today_met, at_risk: !today_met }
}

// ---------------------------------------------------------------- categorias e conquistas

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Category {
    Programacao,
    InteligenciaArtificial,
    Ciberseguranca,
    BancoDeDados,
    Devops,
    DesenvolvimentoWeb,
    Ferramentas,
    Design,
    Mobile,
}

impl Category {
    pub const ALL: [Category; 9] = [
        Category::Programacao,
        Category::InteligenciaArtificial,
        Category::Ciberseguranca,
        Category::BancoDeDados,
        Category::Devops,
        Category::DesenvolvimentoWeb,
        Category::Ferramentas,
        Category::Design,
        Category::Mobile,
    ];

    pub fn slug(self) -> &'static str {
        match self {
            Category::Programacao => "programacao",
            Category::InteligenciaArtificial => "inteligencia-artificial",
            Category::Ciberseguranca => "ciberseguranca",
            Category::BancoDeDados => "banco-de-dados",
            Category::Devops => "devops",
            Category::DesenvolvimentoWeb => "desenvolvimento-web",
            Category::Ferramentas => "ferramentas",
            Category::Design => "design",
            Category::Mobile => "mobile",
        }
    }
}

/// Categoria de um curso pelo NÚMERO no catálogo e pela ordem entre cursos de mesmo número
/// (`ordinal` 1, 2...). Tabela aprovada em 26/11/2026 (sem títulos nem IDs do Drive).
/// O único número repetido é o 31: o 1º é Inteligência Artificial, o 2º (31B) é Programação.
/// Cursos 81–124 (acervo ampliado, curadoria consolidada de 26/11/2026): 81–94 UX/UI → Design;
/// 95–107 Dart, Flutter e React Native → Mobile; 108–121 → Cibersegurança; 122–124 (Cloud, que não
/// é categoria própria) → DevOps, mesmo critério já aplicado ao curso de nuvem 15.
pub fn category_for(number: &str, ordinal: u32) -> Option<Category> {
    use Category::*;
    let n: u32 = number.trim().parse().ok()?;
    if n == 31 {
        return match ordinal {
            1 => Some(InteligenciaArtificial),
            2 => Some(Programacao),
            _ => None,
        };
    }
    if ordinal != 1 {
        return None;
    }
    Some(match n {
        1 | 2 | 3 | 18 | 19 | 21 | 37..=45 | 49 | 50 | 56..=59 | 63 | 69..=74 => Programacao,
        7 | 8 | 25 | 46 | 47 | 48 | 51..=55 | 60 => BancoDeDados,
        4 | 15 | 22 | 23 | 26 | 27 | 34 | 36 | 75..=78 => Devops,
        5 | 6 | 24 | 35 | 61 | 62 | 64..=68 => DesenvolvimentoWeb,
        9..=14 | 28..=30 => InteligenciaArtificial,
        16 | 17 | 32 | 33 | 80 => Ferramentas,
        20 | 79 => Ciberseguranca,
        81..=94 => Design,
        95..=107 => Mobile,
        108..=121 => Ciberseguranca,
        122..=124 => Devops,
        _ => return None,
    })
}

pub const ACH_FIRST_LESSON: &str = "first_lesson";
pub const ACH_FIRST_COURSE: &str = "first_course";

pub fn ach_streak(days: i64) -> String {
    format!("streak_{days}")
}
pub fn ach_hours(hours: i64) -> String {
    format!("hours_{hours}")
}
pub fn ach_first_module(c: Category) -> String {
    format!("first_module:{}", c.slug())
}

/// Todas as conquistas possíveis, na ordem de exibição.
pub fn all_achievements() -> Vec<String> {
    let mut v = vec![ACH_FIRST_LESSON.to_string(), ACH_FIRST_COURSE.to_string()];
    v.extend(STREAK_MILESTONES.iter().map(|d| ach_streak(*d)));
    v.extend(HOUR_MILESTONES.iter().map(|h| ach_hours(*h)));
    v.extend(Category::ALL.iter().map(|c| ach_first_module(*c)));
    v
}

/// Marcos de horas atingidos com o total assistido.
pub fn hour_milestones_reached(total_watched_ms: i64) -> impl Iterator<Item = i64> {
    HOUR_MILESTONES.into_iter().filter(move |h| total_watched_ms >= h * HOUR_MS)
}

/// Marcos de sequência atingidos com a sequência atual.
pub fn streak_milestones_reached(current: i64) -> impl Iterator<Item = i64> {
    STREAK_MILESTONES.into_iter().filter(move |d| current >= *d)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn segments_must_fit_the_real_time_played() {
        // 15 s reais a até 2× → no máximo 32 s de vídeo
        assert_eq!(plausible_segment(100.0, 115.0, 15_000, Some(600.0)), Some((100.0, 115.0)));
        assert_eq!(plausible_segment(100.0, 130.0, 15_000, Some(600.0)), Some((100.0, 130.0)));
        // salto até o fim: só o trecho plausível conta
        assert_eq!(plausible_segment(100.0, 590.0, 15_000, Some(600.0)), Some((100.0, 132.0)));
        // sem crédito (pausado), invertido, NaN → nada
        assert_eq!(plausible_segment(100.0, 115.0, 0, Some(600.0)), None);
        assert_eq!(plausible_segment(115.0, 100.0, 15_000, Some(600.0)), None);
        assert_eq!(plausible_segment(f64::NAN, 100.0, 15_000, Some(600.0)), None);
        // limitado ao fim do vídeo e a posições não negativas
        assert_eq!(plausible_segment(595.0, 610.0, 15_000, Some(600.0)), Some((595.0, 600.0)));
        assert_eq!(plausible_segment(-5.0, 5.0, 15_000, None), Some((0.0, 5.0)));
    }

    #[test]
    fn intervals_merge_without_double_counting() {
        let (v, c) = merge_interval(&[], (0.0, 10.0));
        assert_eq!((v.clone(), c), (vec![(0.0, 10.0)], 10.0));
        // revisão do mesmo trecho não aumenta a cobertura
        let (v2, c2) = merge_interval(&v, (2.0, 8.0));
        assert_eq!((v2.clone(), c2), (vec![(0.0, 10.0)], 10.0));
        // trecho separado e depois a ponte entre eles
        let (v3, c3) = merge_interval(&v2, (20.0, 30.0));
        assert_eq!(c3, 20.0);
        let (v4, c4) = merge_interval(&v3, (9.0, 21.0));
        assert_eq!((v4, c4), (vec![(0.0, 30.0)], 30.0));
    }

    #[test]
    fn completion_needs_ninety_percent() {
        assert!(!is_complete(539.0, Some(600.0)));
        assert!(is_complete(540.0, Some(600.0)));
        assert!(!is_complete(600.0, None), "sem duração conhecida não há como concluir");
    }

    #[test]
    fn levels_follow_the_approved_examples() {
        assert_eq!((xp_for_level(1), xp_for_level(2), xp_for_level(3), xp_for_level(4), xp_for_level(5)), (0, 100, 300, 600, 1000));
        assert_eq!(level_for_xp(0), 1);
        assert_eq!(level_for_xp(99), 1);
        assert_eq!(level_for_xp(100), 2);
        assert_eq!(level_for_xp(299), 2);
        assert_eq!(level_for_xp(300), 3);
        assert_eq!(level_for_xp(600), 4);
        assert_eq!(total_xp(59_999, 0), 0);
        assert_eq!(total_xp(60 * 60_000, 30), 90);
    }

    #[test]
    fn streak_counts_until_yesterday_while_today_is_open() {
        let today = 100;
        assert_eq!(streak(&[], today), Streak { current: 0, best: 0, today_met: false, at_risk: true });
        // 97, 98, 99 batidos; hoje ainda não → 3, em risco
        assert_eq!(streak(&[97, 98, 99], today), Streak { current: 3, best: 3, today_met: false, at_risk: true });
        // hoje batido → 4
        assert_eq!(streak(&[97, 98, 99, 100], today), Streak { current: 4, best: 4, today_met: true, at_risk: false });
        // ontem perdido → sequência zerada; melhor sequência preservada
        assert_eq!(streak(&[90, 91, 92, 93, 95, 96, 97, 98], today).current, 0);
        assert_eq!(streak(&[90, 91, 92, 93, 95, 96, 97, 98], today).best, 4);
        // dias futuros (relógio mudou) são ignorados; duplicados também
        assert_eq!(streak(&[99, 99, 101], today).current, 1);
    }

    #[test]
    fn categories_by_course_number() {
        assert_eq!(category_for("1", 1), Some(Category::Programacao));
        assert_eq!(category_for("31", 1), Some(Category::InteligenciaArtificial));
        assert_eq!(category_for("31", 2), Some(Category::Programacao));
        assert_eq!(category_for("25", 1), Some(Category::BancoDeDados));
        assert_eq!(category_for("79", 1), Some(Category::Ciberseguranca));
        assert_eq!(category_for("80", 1), Some(Category::Ferramentas));
        assert_eq!(category_for("sem número", 1), None);
        assert_eq!(category_for("5", 2), None);
        // os 125 cursos (1–124 + 31B) estão todos categorizados; fora do acervo, nada
        let mut n = 0;
        for k in 1..=124u32 {
            n += category_for(&k.to_string(), 1).is_some() as u32;
        }
        n += category_for("31", 2).is_some() as u32;
        assert_eq!(n, 125);
        assert_eq!(category_for("125", 1), None);
        assert_eq!(category_for("0", 1), None);
    }

    /// Tabela dos cursos 1–80 congelada: a ampliação do acervo não pode mudar nenhum deles.
    #[test]
    fn categories_of_the_original_80_courses_are_unchanged() {
        use Category::*;
        let expected = |n: u32| match n {
            1 | 2 | 3 | 18 | 19 | 21 | 37..=45 | 49 | 50 | 56..=59 | 63 | 69..=74 => Programacao,
            7 | 8 | 25 | 46 | 47 | 48 | 51..=55 | 60 => BancoDeDados,
            4 | 15 | 22 | 23 | 26 | 27 | 34 | 36 | 75..=78 => Devops,
            5 | 6 | 24 | 35 | 61 | 62 | 64..=68 => DesenvolvimentoWeb,
            9..=14 | 28..=31 => InteligenciaArtificial,
            16 | 17 | 32 | 33 | 80 => Ferramentas,
            20 | 79 => Ciberseguranca,
            _ => unreachable!("curso {n} fora da tabela original"),
        };
        for n in 1..=80u32 {
            assert_eq!(category_for(&n.to_string(), 1), Some(expected(n)), "curso {n}");
        }
        assert_eq!(category_for("31", 2), Some(Programacao));
        assert_eq!(category_for("31", 3), None);
    }

    /// Cursos 81–124, conforme as áreas da curadoria consolidada de 26/11/2026.
    #[test]
    fn categories_of_the_new_courses_81_to_124() {
        use Category::*;
        for n in 81..=94u32 {
            assert_eq!(category_for(&n.to_string(), 1), Some(Design), "curso {n} (UX/UI)");
        }
        for n in 95..=107u32 {
            assert_eq!(category_for(&n.to_string(), 1), Some(Mobile), "curso {n} (Dart/Flutter/React Native)");
        }
        for n in 108..=121u32 {
            assert_eq!(category_for(&n.to_string(), 1), Some(Ciberseguranca), "curso {n}");
        }
        for n in 122..=124u32 {
            assert_eq!(category_for(&n.to_string(), 1), Some(Devops), "curso {n} (Cloud)");
        }
        // número com zeros à esquerda e repetição inexistente
        assert_eq!(category_for("081", 1), Some(Design));
        assert_eq!(category_for("108", 2), None);
    }

    #[test]
    fn achievement_catalog_is_stable_and_unique() {
        let all = all_achievements();
        assert_eq!(all.len(), 2 + 4 + 3 + 9);
        let uniq: std::collections::HashSet<_> = all.iter().collect();
        assert_eq!(uniq.len(), all.len());
        assert_eq!(hour_milestones_reached(50 * HOUR_MS).collect::<Vec<_>>(), vec![10, 50]);
        assert_eq!(streak_milestones_reached(7).collect::<Vec<_>>(), vec![3, 7]);
    }
}
