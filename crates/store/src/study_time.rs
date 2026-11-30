//! Regras PURAS de tempo de estudo (Etapa 6): dia lógico, divisão na virada e crédito entre
//! pulsos. Sem banco e sem relógio do sistema — tudo recebe o instante, o que permite testar
//! qualquer cenário com relógio simulado.
//!
//! Convenções:
//! - instantes em milissegundos desde a época (UTC);
//! - `tz_offset_min` = valor de `Date.prototype.getTimezoneOffset()` no app: minutos que se SOMAM
//!   à hora local para obter UTC (Brasília = 180). Hora local = UTC − offset;
//! - dia lógico = data local deslocada em 4 h: das 04:00 de um dia às 03:59:59.999 do seguinte.

/// Hora local da virada do dia lógico.
pub const DAY_START_HOUR: i64 = 4;
/// Maior intervalo entre dois pulsos que ainda é creditado. O app envia um pulso a cada ~15 s
/// enquanto toca; acima disso houve descontinuidade (app fechado, suspensão, travamento longo) e o
/// intervalo NÃO é creditado — nunca se inventa tempo de reprodução.
pub const PULSE_MAX_GAP_MS: i64 = 30_000;
/// Meta diária (definição 6): 60 minutos.
pub const DAILY_GOAL_MS: i64 = 60 * 60_000;

const MINUTE_MS: i64 = 60_000;
const HOUR_MS: i64 = 60 * MINUTE_MS;
const DAY_MS: i64 = 24 * HOUR_MS;
/// Fusos reais vão de UTC−12 a UTC+14.
const MAX_OFFSET_MIN: i32 = 14 * 60;

/// Fuso fora do intervalo possível é tratado como UTC (defensivo: o valor vem da interface).
pub fn sane_offset(tz_offset_min: i32) -> i32 {
    if tz_offset_min.abs() <= MAX_OFFSET_MIN {
        tz_offset_min
    } else {
        0
    }
}

/// Índice do dia lógico (dias desde 1970-01-01) do instante.
pub fn logical_day_index(at_ms: i64, tz_offset_min: i32) -> i64 {
    let local = at_ms - i64::from(sane_offset(tz_offset_min)) * MINUTE_MS;
    (local - DAY_START_HOUR * HOUR_MS).div_euclid(DAY_MS)
}

/// Instante (UTC) em que começa o dia lógico de índice `day`.
pub fn logical_day_start_ms(day: i64, tz_offset_min: i32) -> i64 {
    day * DAY_MS + DAY_START_HOUR * HOUR_MS + i64::from(sane_offset(tz_offset_min)) * MINUTE_MS
}

/// Dia lógico do instante, como texto AAAA-MM-DD.
pub fn logical_day(at_ms: i64, tz_offset_min: i32) -> String {
    day_string(logical_day_index(at_ms, tz_offset_min))
}

/// AAAA-MM-DD do índice de dia.
pub fn day_string(day: i64) -> String {
    let (y, m, d) = civil_from_days(day);
    format!("{y:04}-{m:02}-{d:02}")
}

/// Índice de dia de um texto AAAA-MM-DD (None se malformado).
pub fn day_index(s: &str) -> Option<i64> {
    let mut it = s.splitn(3, '-');
    let y: i64 = it.next()?.parse().ok()?;
    let m: i64 = it.next()?.parse().ok()?;
    let d: i64 = it.next()?.parse().ok()?;
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    let idx = days_from_civil(y, m, d);
    // rejeita datas inexistentes (ex.: 2026-02-30), que voltariam diferentes
    (civil_from_days(idx) == (y, m, d)).then_some(idx)
}

/// Divide o intervalo [start, end) pelos dias lógicos. Intervalo vazio ou invertido → vazio.
/// A soma das partes é sempre igual a `end - start`.
pub fn split_by_logical_day(start_ms: i64, end_ms: i64, tz_offset_min: i32) -> Vec<(i64, i64)> {
    let mut out = Vec::new();
    if end_ms <= start_ms {
        return out;
    }
    let mut cur = start_ms;
    while cur < end_ms {
        let day = logical_day_index(cur, tz_offset_min);
        let next = logical_day_start_ms(day + 1, tz_offset_min);
        let stop = next.min(end_ms);
        out.push((day, stop - cur));
        cur = stop;
    }
    out
}

/// Estado do pulso anterior aceito da mesma sessão.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PrevPulse {
    pub at_ms: i64,
    /// O vídeo estava tocando de verdade (visível, sem pausa, sem carregamento, sem erro).
    pub playing: bool,
}

/// Tempo real a creditar entre o pulso anterior e `now_ms`.
/// Só há crédito se o pulso anterior dizia "tocando" e o intervalo é plausível
/// (0 < intervalo ≤ PULSE_MAX_GAP_MS). Relógio que andou para trás → nada.
pub fn credit_ms(prev: Option<PrevPulse>, now_ms: i64) -> i64 {
    match prev {
        Some(p) if p.playing => {
            let gap = now_ms - p.at_ms;
            if gap > 0 && gap <= PULSE_MAX_GAP_MS {
                gap
            } else {
                0
            }
        }
        _ => 0,
    }
}

// Algoritmos de calendário civil (proléptico gregoriano), de Howard Hinnant.
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = if m > 2 { m - 3 } else { m + 9 };
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m, d)
}

#[cfg(test)]
mod tests {
    use super::*;

    const BRT: i32 = 180; // Brasília, UTC−3

    /// Instante UTC de uma data/hora LOCAL em Brasília.
    fn brt(y: i64, mo: i64, d: i64, h: i64, mi: i64) -> i64 {
        (days_from_civil(y, mo, d) * DAY_MS) + h * HOUR_MS + mi * MINUTE_MS + i64::from(BRT) * MINUTE_MS
    }

    #[test]
    fn calendar_round_trip() {
        // do ano 0001 em diante (anos negativos não existem para o app)
        for day in [days_from_civil(1, 1, 1), -1, 0, 1, 19_000, 20_417, days_from_civil(2000, 2, 29), 60_000] {
            assert_eq!(day_index(&day_string(day)), Some(day));
        }
        assert_eq!(day_string(0), "1970-01-01");
        assert_eq!(day_string(days_from_civil(2024, 2, 29)), "2024-02-29");
        assert_eq!(day_index("2026-02-30"), None);
        assert_eq!(day_index("2026-13-01"), None);
        assert_eq!(day_index("lixo"), None);
    }

    #[test]
    fn logical_day_turns_at_four_local() {
        assert_eq!(logical_day(brt(2026, 11, 25, 3, 59), BRT), "2026-11-24");
        assert_eq!(logical_day(brt(2026, 11, 25, 4, 0), BRT), "2026-11-25");
        assert_eq!(logical_day(brt(2026, 11, 25, 23, 59), BRT), "2026-11-25");
        assert_eq!(logical_day(brt(2026, 11, 26, 0, 30), BRT), "2026-11-25"); // madrugada conta no dia anterior
        // virada de ano e de mês
        assert_eq!(logical_day(brt(2027, 1, 1, 2, 0), BRT), "2026-12-31");
        assert_eq!(logical_day(brt(2027, 1, 1, 4, 0), BRT), "2027-01-01");
    }

    #[test]
    fn offset_is_respected_and_sanitized() {
        let utc_noon = days_from_civil(2026, 11, 25) * DAY_MS + 12 * HOUR_MS;
        assert_eq!(logical_day(utc_noon, 0), "2026-11-25");
        // UTC+14 (offset −840): 02:00 local do dia 26 → ainda dia lógico 25
        assert_eq!(logical_day(utc_noon, -840), "2026-11-25");
        // valor absurdo vira UTC
        assert_eq!(logical_day(utc_noon, 99_999), logical_day(utc_noon, 0));
    }

    #[test]
    fn split_crossing_four_am() {
        let start = brt(2026, 11, 26, 3, 50);
        let end = brt(2026, 11, 26, 4, 5);
        let parts = split_by_logical_day(start, end, BRT);
        assert_eq!(parts.len(), 2);
        assert_eq!(day_string(parts[0].0), "2026-11-25");
        assert_eq!(parts[0].1, 10 * MINUTE_MS);
        assert_eq!(day_string(parts[1].0), "2026-11-26");
        assert_eq!(parts[1].1, 5 * MINUTE_MS);
        assert_eq!(parts.iter().map(|p| p.1).sum::<i64>(), end - start);
    }

    #[test]
    fn split_edges() {
        let t = brt(2026, 11, 26, 4, 0);
        assert!(split_by_logical_day(t, t, BRT).is_empty());
        assert!(split_by_logical_day(t, t - 1, BRT).is_empty());
        // começa exatamente na virada: um só dia
        let parts = split_by_logical_day(t, t + 1000, BRT);
        assert_eq!(parts, vec![(logical_day_index(t, BRT), 1000)]);
        // termina exatamente na virada: um só dia (o anterior)
        let parts = split_by_logical_day(t - 1000, t, BRT);
        assert_eq!(parts, vec![(logical_day_index(t - 1, BRT), 1000)]);
    }

    #[test]
    fn credit_only_while_playing_and_plausible() {
        let t = 1_000_000;
        assert_eq!(credit_ms(None, t), 0); // primeiro pulso da sessão
        assert_eq!(credit_ms(Some(PrevPulse { at_ms: t, playing: false }), t + 15_000), 0); // pausado/carregando/oculto
        assert_eq!(credit_ms(Some(PrevPulse { at_ms: t, playing: true }), t + 15_000), 15_000);
        assert_eq!(credit_ms(Some(PrevPulse { at_ms: t, playing: true }), t + PULSE_MAX_GAP_MS), PULSE_MAX_GAP_MS);
        assert_eq!(credit_ms(Some(PrevPulse { at_ms: t, playing: true }), t + PULSE_MAX_GAP_MS + 1), 0); // descontinuidade
        assert_eq!(credit_ms(Some(PrevPulse { at_ms: t, playing: true }), t), 0);
        assert_eq!(credit_ms(Some(PrevPulse { at_ms: t, playing: true }), t - 5_000), 0); // relógio voltou
    }
}
