//! Interpretação do cabeçalho HTTP Range (somente um intervalo, como os players usam).

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ByteRange {
    pub start: u64,
    /// inclusivo
    pub end: u64,
}

impl ByteRange {
    pub fn len(&self) -> u64 {
        self.end - self.start + 1
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum RangeReq {
    /// Sem cabeçalho Range: arquivo inteiro (200).
    Full,
    Partial(ByteRange),
    /// 416
    Unsatisfiable,
}

pub fn parse(header: Option<&str>, size: u64) -> RangeReq {
    let Some(h) = header else { return RangeReq::Full };
    let Some(spec) = h.trim().strip_prefix("bytes=") else { return RangeReq::Full };
    // Múltiplos intervalos não são usados por players; atendemos só o primeiro.
    let spec = spec.split(',').next().unwrap_or("").trim();
    let Some((a, b)) = spec.split_once('-') else { return RangeReq::Unsatisfiable };
    if size == 0 {
        return RangeReq::Unsatisfiable;
    }
    let last = size - 1;
    let r = match (a.trim(), b.trim()) {
        ("", "") => return RangeReq::Unsatisfiable,
        ("", suffix) => {
            let Ok(n) = suffix.parse::<u64>() else { return RangeReq::Unsatisfiable };
            if n == 0 {
                return RangeReq::Unsatisfiable;
            }
            ByteRange { start: size.saturating_sub(n), end: last }
        }
        (s, "") => {
            let Ok(s) = s.parse::<u64>() else { return RangeReq::Unsatisfiable };
            ByteRange { start: s, end: last }
        }
        (s, e) => {
            let (Ok(s), Ok(e)) = (s.parse::<u64>(), e.parse::<u64>()) else {
                return RangeReq::Unsatisfiable;
            };
            if e < s {
                return RangeReq::Unsatisfiable;
            }
            ByteRange { start: s, end: e.min(last) }
        }
    };
    if r.start > last {
        RangeReq::Unsatisfiable
    } else {
        RangeReq::Partial(r)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn p(s: u64, e: u64) -> RangeReq {
        RangeReq::Partial(ByteRange { start: s, end: e })
    }
    #[test]
    fn forms() {
        assert_eq!(parse(None, 100), RangeReq::Full);
        assert_eq!(parse(Some("bytes=0-"), 100), p(0, 99));
        assert_eq!(parse(Some("bytes=10-19"), 100), p(10, 19));
        assert_eq!(parse(Some("bytes=90-500"), 100), p(90, 99));
        assert_eq!(parse(Some("bytes=-10"), 100), p(90, 99));
        assert_eq!(parse(Some("bytes=-500"), 100), p(0, 99));
        assert_eq!(parse(Some("bytes=100-"), 100), RangeReq::Unsatisfiable);
        assert_eq!(parse(Some("bytes=20-10"), 100), RangeReq::Unsatisfiable);
        assert_eq!(parse(Some("bytes=abc"), 100), RangeReq::Unsatisfiable);
    }
}
