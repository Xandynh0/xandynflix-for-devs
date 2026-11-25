//! Normalização Unicode (NFC) e chaves de ordenação natural.
//! Usada SOMENTE nos campos derivados (título, ordenação, comparação). O nome original
//! do Drive nunca é alterado.

use unicode_normalization::UnicodeNormalization;

pub fn nfc(s: &str) -> String {
    s.nfc().collect()
}

pub fn is_nfc(s: &str) -> bool {
    unicode_normalization::is_nfc(s)
}

/// Remove acentos (NFD sem marcas combinantes) e passa para minúsculas — para comparações
/// tolerantes ("Exercício" == "exercicio").
pub fn fold(s: &str) -> String {
    s.nfd().filter(|c| !unicode_normalization::char::is_combining_mark(*c)).collect::<String>().to_lowercase()
}

/// Chave de ordenação natural: NFC, minúsculas, cada sequência de dígitos com 10 posições.
/// "Aula 2" < "Aula 10"; acentos decompostos e compostos geram a mesma chave.
pub fn sort_key(s: &str) -> String {
    let mut out = String::new();
    let mut digits = String::new();
    let flush = |digits: &mut String, out: &mut String| {
        if !digits.is_empty() {
            let trimmed = digits.trim_start_matches('0');
            out.push_str(&format!("{:0>10}", if trimmed.is_empty() { "0" } else { trimmed }));
            digits.clear();
        }
    };
    for c in nfc(s).to_lowercase().chars() {
        if c.is_ascii_digit() {
            digits.push(c);
        } else {
            flush(&mut digits, &mut out);
            out.push(c);
        }
    }
    flush(&mut digits, &mut out);
    out
}

/// Comprimento em caracteres (não bytes).
pub fn char_len(s: &str) -> usize {
    s.chars().count()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nfc_and_fold() {
        let decomposed = "Corac\u{0327}a\u{0303}o"; // "Coração" em NFD
        assert!(!is_nfc(decomposed));
        assert_eq!(nfc(decomposed), "Coração");
        assert_eq!(fold(decomposed), "coracao");
        assert_eq!(fold("EXERCÍCIO"), "exercicio");
    }

    #[test]
    fn natural_keys() {
        let mut v = vec!["1.10 - x", "1.2 - x", "1.1 - x", "10 - y", "2 - y"];
        v.sort_by_key(|s| sort_key(s));
        assert_eq!(v, vec!["1.1 - x", "1.2 - x", "1.10 - x", "2 - y", "10 - y"]);
        assert_eq!(sort_key("Aula 007"), sort_key("aula 7"));
        assert_eq!(sort_key("Corac\u{0327}a\u{0303}o"), sort_key("Coração"));
    }
}
