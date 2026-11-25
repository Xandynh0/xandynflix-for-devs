//! Leitura de nomes em três níveis:
//! - `Proven`: padrões comprovados na biblioteca atual (aplicados primeiro);
//! - `Alternative`: padrões previstos para outras bibliotecas (só se o comprovado falhar);
//! - `Unnumbered`: sem numeração reconhecível (ordem natural pelo nome).
//!
//! Só a numeração inicial é removida do título; separadores " - " no meio são preservados.

use crate::normalize::{char_len, fold, nfc};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tier {
    Proven,
    Alternative,
    Unnumbered,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Parsed {
    pub tier: Tier,
    /// Numeração completa como aparece no nome (ex.: [62, 5, 1]).
    pub number: Option<Vec<u32>>,
    pub title: String,
    pub declared_hours: Option<f64>,
    pub possibly_truncated: bool,
}

/// Lê "12" / "1.10" / "62.05.01" (até 4 partes) no início. Retorna (números, resto).
fn number_path(s: &str) -> Option<(Vec<u32>, &str)> {
    let mut parts = Vec::new();
    let mut rest = s;
    loop {
        let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
        if digits.is_empty() || digits.len() > 6 {
            return None;
        }
        parts.push(digits.parse().ok()?);
        rest = &rest[digits.len()..];
        if parts.len() < 4 && rest.starts_with('.') && rest[1..].starts_with(|c: char| c.is_ascii_digit()) {
            rest = &rest[1..];
            continue;
        }
        return Some((parts, rest));
    }
}

/// Separador comprovado: exatamente " - ".
fn proven_sep(rest: &str) -> Option<&str> {
    rest.strip_prefix(" - ").filter(|t| !t.trim().is_empty())
}

/// Separadores alternativos: [-–—_.):] com espaços opcionais, ou apenas espaço(s).
fn alt_sep(rest: &str) -> Option<&str> {
    let t = rest.trim_start();
    let had_space = t.len() < rest.len();
    let t2 = t.strip_prefix(['-', '–', '—', '_', '.', ')', ':']).map(str::trim_start);
    let title = match t2 {
        Some(x) => x,
        None if had_space => t,
        None => return None,
    };
    (!title.trim().is_empty()).then_some(title)
}

/// "(10h)" / "(10 h)" / "(2,5h)" no fim do nome do curso.
fn strip_hours(s: &str) -> (&str, Option<f64>) {
    let t = s.trim_end();
    if let Some(open) = t.rfind(" (") {
        let inner = &t[open + 2..];
        if let Some(num) = inner.strip_suffix("h)").or_else(|| inner.strip_suffix("H)")) {
            let num = num.trim_end().replace(',', ".");
            if let Ok(h) = num.parse::<f64>() {
                if h > 0.0 && h < 1000.0 {
                    return (&t[..open], Some(h));
                }
            }
        }
    }
    (t, None)
}

/// Remove a extensão de arquivo (ex.: ".mp4"), se houver.
pub fn stem(name: &str) -> &str {
    match name.rfind('.') {
        Some(i) if i > 0 && (2..=5).contains(&(name.len() - i - 1)) && name[i + 1..].chars().all(|c| c.is_ascii_alphanumeric()) => &name[..i],
        _ => name,
    }
}

/// Palavra-chave (sem acento, minúsculas) seguida de número: "Aula 03 - X", "Módulo 2: Y".
/// Trabalha sobre o NFC do nome para que a contagem de caracteres bata com a forma sem acento.
fn keyword_number(s: &str, keywords: &[&str]) -> Option<(Vec<u32>, String)> {
    let s = nfc(s);
    let folded = fold(&s);
    for kw in keywords {
        if folded.starts_with(kw) {
            let n = kw.chars().count();
            let cut = s.char_indices().nth(n).map(|(i, _)| i).unwrap_or(s.len());
            let rest = &s[cut..];
            // a palavra-chave precisa terminar aqui (evita "Modelagem 3" casar com "mod")
            if rest.starts_with(|c: char| c.is_alphabetic()) {
                continue;
            }
            let rest = rest.strip_prefix('.').unwrap_or(rest).trim_start();
            if let Some((num, after)) = number_path(rest) {
                let title = alt_sep(after).unwrap_or("").to_string();
                return Some((num, title));
            }
        }
    }
    None
}

fn bracket_number(s: &str) -> Option<(Vec<u32>, &str)> {
    let inner = s.strip_prefix('[')?;
    let (num, rest) = number_path(inner)?;
    let rest = rest.strip_prefix(']')?.trim_start();
    let rest = rest.strip_prefix(['-', '–', ':']).map(str::trim_start).unwrap_or(rest);
    (!rest.trim().is_empty()).then_some((num, rest))
}

fn unnumbered(name: &str) -> Parsed {
    Parsed { tier: Tier::Unnumbered, number: None, title: nfc(name.trim()), declared_hours: None, possibly_truncated: false }
}

fn done(tier: Tier, number: Vec<u32>, title: &str, fallback: &str) -> Parsed {
    let t = title.trim();
    Parsed {
        tier,
        number: Some(number),
        title: nfc(if t.is_empty() { fallback.trim() } else { t }),
        declared_hours: None,
        possibly_truncated: false,
    }
}

/// Curso. Comprovado: "NN - Título" com sufixo opcional "(Nh)".
pub fn course(name: &str) -> Parsed {
    let (base, hours) = strip_hours(name);
    let mut p = if let Some((num, rest)) = number_path(base).filter(|(n, _)| n.len() == 1) {
        match proven_sep(rest) {
            Some(title) => done(Tier::Proven, num, title, base),
            None => alt_sep(rest).map(|t| done(Tier::Alternative, num, t, base)).unwrap_or_else(|| unnumbered(base)),
        }
    } else if let Some((num, rest)) = bracket_number(base) {
        done(Tier::Alternative, num, rest, base)
    } else if let Some((num, rest)) = keyword_number(base, &["curso", "course"]) {
        done(Tier::Alternative, num, &rest, base)
    } else if let Some((num, rest)) = number_path(base) {
        alt_sep(rest).map(|t| done(Tier::Alternative, num, t, base)).unwrap_or_else(|| unnumbered(base))
    } else {
        unnumbered(base)
    };
    p.declared_hours = hours;
    // Nomes muito longos sem o fechamento do sufixo provavelmente foram truncados na origem.
    p.possibly_truncated = char_len(name) >= 70 && !name.trim_end().ends_with(')');
    p
}

const MODULE_KEYWORDS: &[&str] = &[
    "modulo", "module", "mod", "secao", "section", "capitulo", "chapter", "cap", "unidade", "unit", "parte", "part",
];

/// Módulo. Comprovado: "Mod MM - Título" ou "Mod CC.MM - Título" (CC = número do curso).
/// Retorna também o CC (prefixo do curso), se houver.
pub fn module(name: &str) -> (Parsed, Option<u32>) {
    if let Some(rest) = name.strip_prefix("Mod ") {
        if let Some((num, after)) = number_path(rest).filter(|(n, _)| n.len() <= 2) {
            if let Some(title) = proven_sep(after) {
                let (cc, mm) = if num.len() == 2 { (Some(num[0]), num[1]) } else { (None, num[0]) };
                return (done(Tier::Proven, vec![mm], title, name), cc);
            }
        }
    }
    if let Some((num, title)) = keyword_number(name, MODULE_KEYWORDS) {
        let mm = *num.last().unwrap();
        return (done(Tier::Alternative, vec![mm], &title, name), None);
    }
    if let Some((num, title)) = bracket_number(name) {
        return (done(Tier::Alternative, num, title, name), None);
    }
    if let Some((num, rest)) = number_path(name) {
        if let Some(title) = alt_sep(rest) {
            return (done(Tier::Alternative, num, title, name), None);
        }
    }
    (unnumbered(name), None)
}

const LESSON_KEYWORDS: &[&str] = &["aula", "lesson", "video", "ep", "episodio", "episode", "class"];

/// Aula/arquivo (nome sem extensão). Comprovado: "M.A - Título" ou "CC.MM.AA - Título".
pub fn lesson(file_name: &str) -> Parsed {
    let s = stem(file_name);
    if let Some((num, rest)) = number_path(s).filter(|(n, _)| n.len() == 2 || n.len() == 3) {
        if let Some(title) = proven_sep(rest) {
            return done(Tier::Proven, num, title, s);
        }
    }
    // S01E03 (o primeiro caractere é ASCII, então fatiar em 1 é seguro)
    if s.starts_with(['S', 's']) {
        if let Some((season, rest)) = number_path(&s[1..]).filter(|(n, _)| n.len() == 1) {
            if let Some(r) = rest.strip_prefix(['E', 'e']) {
                if let Some((ep, after)) = number_path(r).filter(|(n, _)| n.len() == 1) {
                    let title = alt_sep(after).unwrap_or("");
                    return done(Tier::Alternative, vec![season[0], ep[0]], title, s);
                }
            }
        }
    }
    if let Some((num, title)) = keyword_number(s, LESSON_KEYWORDS) {
        return done(Tier::Alternative, num, &title, s);
    }
    if let Some((num, title)) = bracket_number(s) {
        return done(Tier::Alternative, num, title, s);
    }
    if let Some((num, rest)) = number_path(s) {
        if let Some(title) = alt_sep(rest) {
            return done(Tier::Alternative, num, title, s);
        }
    }
    unnumbered(s)
}

/// Nomes (sem acento, minúsculas, sem numeração) de pastas de materiais.
pub fn is_materials_folder(name: &str) -> bool {
    const NAMES: &[&str] = &[
        "material", "materiais", "materials", "material complementar", "materiais complementares", "slides", "recurso",
        "recursos", "resources", "anexo", "anexos", "attachments", "arquivo", "arquivos", "files", "pdf", "pdfs",
        "apostila", "apostilas", "exercicio", "exercicios", "exercises", "lista de exercicios", "downloads", "codigo",
        "codigos", "codigo fonte", "codigo-fonte", "source", "source code",
    ];
    let (p, _) = module(name);
    let t = fold(&p.title);
    let t = t.trim();
    NAMES.contains(&t)
}

/// Marcadores por palavra (sem acento). Regras v2:
/// - challenge: "desafio…" em qualquer posição (ou "challenge");
/// - project: "projeto…" como 1ª palavra, ou as expressões "projeto final/prático/integrador"
///   (evita "o projeto"/"do projeto", que em cursos de programação significam o código);
/// - exercise: "exercício…"/"atividade…"/"lab"/"exercise(s)" em qualquer posição; "quiz" só como 1ª palavra.
pub fn tags(title: &str) -> Vec<crate::model::Tag> {
    use crate::model::Tag;
    let folded = fold(title);
    let words: Vec<&str> = folded.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect();
    let mut out = Vec::new();
    if words.iter().any(|w| w.starts_with("desafio") || *w == "challenge") {
        out.push(Tag::Challenge);
    }
    let first = words.first().copied().unwrap_or("");
    let project_phrase = words
        .windows(2)
        .any(|w| w[0] == "projeto" && matches!(w[1], "final" | "pratico" | "integrador"));
    if first.starts_with("projeto") || first == "project" || project_phrase {
        out.push(Tag::Project);
    }
    if first == "quiz"
        || words.iter().any(|w| w.starts_with("exercicio") || w.starts_with("atividade") || *w == "lab" || *w == "exercise" || *w == "exercises")
    {
        out.push(Tag::Exercise);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn course_patterns() {
        let p = course("07 - Curso Fictício de Testes (12h)");
        assert_eq!((p.tier, p.number.as_deref(), p.title.as_str(), p.declared_hours), (Tier::Proven, Some(&[7][..]), "Curso Fictício de Testes", Some(12.0)));
        let p = course("31 - Outro Curso - Parte Avançada");
        assert_eq!((p.tier, p.title.as_str()), (Tier::Proven, "Outro Curso - Parte Avançada"));
        assert_eq!(course("[05] Curso Alfa").tier, Tier::Alternative);
        assert_eq!(course("Curso 3 - Beta").number, Some(vec![3]));
        assert_eq!(course("05_Curso Gama").tier, Tier::Alternative);
        let p = course("Curso sem número");
        assert_eq!((p.tier, p.number), (Tier::Unnumbered, None));
        assert_eq!(course("12 - Curso com Carga Fracionada (2,5h)").declared_hours, Some(2.5));
        let long = format!("01 - {}", "x".repeat(70));
        assert!(course(&long).possibly_truncated);
        assert!(!course("01 - Curso (10h)").possibly_truncated);
    }

    #[test]
    fn module_patterns() {
        let (p, cc) = module("Mod 03 - Fundamentos");
        assert_eq!((p.tier, p.number, cc), (Tier::Proven, Some(vec![3]), None));
        let (p, cc) = module("Mod 62.05 - Avançado");
        assert_eq!((p.tier, p.number, cc, p.title.as_str()), (Tier::Proven, Some(vec![5]), Some(62), "Avançado"));
        assert_eq!(module("Módulo 2 - Intro").0.tier, Tier::Alternative);
        assert_eq!(module("Seção 4: Testes").0.number, Some(vec![4]));
        assert_eq!(module("Capitulo 10").0.number, Some(vec![10]));
        assert_eq!(module("03 - Algo").0.tier, Tier::Alternative);
        assert_eq!(module("Ponto de partida").0.tier, Tier::Unnumbered);
        assert_eq!(module("Modelagem 3").0.tier, Tier::Unnumbered, "palavra-chave precisa terminar");
        // acento decomposto (NFD) na palavra-chave
        assert_eq!(module("Mo\u{0301}dulo 4 - Teste").0.number, Some(vec![4]));
    }

    #[test]
    fn lesson_patterns() {
        let p = lesson("1.10 - Fechamento fictício.mp4");
        assert_eq!((p.tier, p.number, p.title.as_str()), (Tier::Proven, Some(vec![1, 10]), "Fechamento fictício"));
        assert_eq!(lesson("62.05.01 - Algo.mp4").number, Some(vec![62, 5, 1]));
        assert_eq!(lesson("Aula 03 - Algo.mp4").tier, Tier::Alternative);
        assert_eq!(lesson("S01E03 - Algo.mkv").number, Some(vec![1, 3]));
        assert_eq!(lesson("[07] Algo.mp4").number, Some(vec![7]));
        assert_eq!(lesson("03_Algo.mp4").tier, Tier::Alternative);
        assert_eq!(lesson("1.2.3.4 - Algo.mp4").tier, Tier::Alternative); // 4 partes não é comprovado
        assert_eq!(lesson("Visão panorâmica.mp4").tier, Tier::Unnumbered);
        assert_eq!(lesson("Šablona.mp4").tier, Tier::Unnumbered, "sem pânico com multibyte no início");
        assert_eq!(lesson("2.3 - Título - com hífen.mp4").title, "Título - com hífen");
    }

    #[test]
    fn materials_and_tags() {
        assert!(is_materials_folder("Materiais"));
        assert!(is_materials_folder("Exercícios"));
        assert!(is_materials_folder("02 - Slides"));
        assert!(!is_materials_folder("Mod 01 - Materiais de Construção"));
        use crate::model::Tag;
        assert_eq!(tags("Desafio: calculadora"), vec![Tag::Challenge]);
        assert_eq!(tags("Projeto da nave fictícia"), vec![Tag::Project]);
        // v2 — project: 1ª palavra ou expressões específicas; nunca "o/do projeto"
        assert_eq!(tags("Montando o projeto final da nave"), vec![Tag::Project]);
        assert_eq!(tags("Etapas do Projeto Prático"), vec![Tag::Project]);
        assert_eq!(tags("Revisando o projeto integrador"), vec![Tag::Project]);
        assert!(tags("Configurando o projeto da nave").is_empty());
        assert!(tags("Arquivos do projeto da nave").is_empty());
        assert!(tags("Projetando a interface").is_empty(), "'projetando' não é 'projeto'");
        // v2 — quiz: só como 1ª palavra
        assert_eq!(tags("Quiz: revisão do módulo fictício"), vec![Tag::Exercise]);
        assert!(tags("Criando um quiz interativo").is_empty());
        // demais regras inalteradas
        assert_eq!(tags("Resolução do desafio orbital"), vec![Tag::Challenge]);
        assert_eq!(tags("Atividade prática"), vec![Tag::Exercise]);
        assert_eq!(tags("Lista de exercícios"), vec![Tag::Exercise]);
        assert!(tags("Boas-vindas ao planeta Xis").is_empty());
    }
}
