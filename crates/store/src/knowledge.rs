//! Organização do conhecimento (Etapa 7): leituras para a interface, sem tabela nova nem migração.
//!
//! - **Cursos indisponíveis:** pastas de curso na raiz da biblioteca que o classificador ignorou por
//!   não terem vídeos (`NO_MEDIA`/`EMPTY_FOLDER`). Só o NÚMERO do curso sai daqui (o app liga o
//!   número ao código XF da curadoria); pastas sem número no padrão "NN - …" ficam de fora.
//! - **Trilha seguida:** uma única trilha "atual", escolhida pelo usuário, guardada na tabela de
//!   configurações que já existe. Nunca toca em progresso, XP, conquistas ou sessões.

use crate::{Result, Store, StoreError};
use serde::Serialize;

/// Chave da trilha seguida na tabela `settings` (valor: slug em JSON).
pub const FOLLOWED_TRAIL_KEY: &str = "followed_trail";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnavailableCourse {
    /// Número do curso, sem zeros à esquerda ("89").
    pub number: String,
}

/// Número de curso no início do nome original da pasta: "89 - Nome" → "89". Exige o separador
/// " - " (ou "-") logo depois dos dígitos, para não confundir pastas auxiliares ("50 cursos").
pub fn leading_course_number(name: &str) -> Option<String> {
    let s = name.trim_start();
    let digits: String = s.chars().take_while(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() || digits.len() > 3 {
        return None;
    }
    let rest = s[digits.len()..].trim_start();
    let rest = rest.strip_prefix('-').or_else(|| rest.strip_prefix('–'))?;
    if !rest.starts_with(char::is_whitespace) {
        return None;
    }
    let n: u32 = digits.parse().ok()?;
    (n > 0).then(|| n.to_string())
}

/// Slug de trilha bem formado: minúsculas, dígitos e hífens simples, até 64 caracteres.
pub fn valid_trail_slug(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 64
        && s.split('-').all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit()))
}

impl Store {
    /// Cursos da biblioteca que existem no Drive, mas estão sem vídeos (ocultos do catálogo).
    /// Ordenados pelo número, sem repetição.
    pub fn catalog_unavailable(&self, root_id: i64) -> Result<Vec<UnavailableCourse>> {
        let c = self.conn();
        let mut st = c.prepare(
            "SELECT d.name, n.reasons
               FROM catalog_nodes n
               JOIN catalog_nodes p ON p.root_id = n.root_id AND p.drive_id = n.parent_drive_id AND p.role = 'root'
               JOIN drive_items d ON d.root_id = n.root_id AND d.drive_id = n.drive_id AND d.deleted_at IS NULL
              WHERE n.root_id = ?1 AND n.role = 'ignored' AND n.hidden = 1",
        )?;
        let rows = st.query_map([root_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        let mut out: Vec<u32> = Vec::new();
        for row in rows {
            let (name, reasons) = row?;
            let reasons: Vec<String> = serde_json::from_str(&reasons).unwrap_or_default();
            if !reasons.iter().any(|r| r == "NO_MEDIA" || r == "EMPTY_FOLDER") {
                continue;
            }
            if let Some(n) = leading_course_number(&name).and_then(|n| n.parse().ok()) {
                out.push(n);
            }
        }
        out.sort_unstable();
        out.dedup();
        Ok(out.into_iter().map(|n| UnavailableCourse { number: n.to_string() }).collect())
    }

    /// Trilha seguida (slug), se houver. Valor malformado é ignorado (tratado como nenhuma).
    pub fn followed_trail(&self) -> Result<Option<String>> {
        Ok(self.get_setting::<String>(FOLLOWED_TRAIL_KEY).unwrap_or(None).filter(|s| valid_trail_slug(s)))
    }

    /// Segue uma trilha (substitui a atual) ou deixa de seguir (`None`). Só grava a configuração.
    pub fn set_followed_trail(&self, slug: Option<&str>) -> Result<Option<String>> {
        match slug {
            Some(s) if !valid_trail_slug(s) => Err(StoreError::Invalid("Trilha inválida.".into())),
            Some(s) => {
                self.set_setting(FOLLOWED_TRAIL_KEY, &s)?;
                Ok(Some(s.to_string()))
            }
            None => {
                self.delete_setting(FOLLOWED_TRAIL_KEY)?;
                Ok(None)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numero_do_curso_no_nome_da_pasta() {
        assert_eq!(leading_course_number("89 - Curso Fictício"), Some("89".into()));
        assert_eq!(leading_course_number("095 - Outro curso"), Some("95".into()));
        assert_eq!(leading_course_number("7 – Travessão"), Some("7".into()));
        assert_eq!(leading_course_number("50 cursos"), None);
        assert_eq!(leading_course_number("99 pasta auxiliar"), None);
        assert_eq!(leading_course_number("Sem número - x"), None);
        assert_eq!(leading_course_number("1000 - grande demais"), None);
        assert_eq!(leading_course_number("0 - zero"), None);
        assert_eq!(leading_course_number("12-sem espaço"), None);
    }

    #[test]
    fn slug_de_trilha() {
        assert!(valid_trail_slug("ux-design"));
        assert!(valid_trail_slug("back-end-java-e-apis"));
        for bad in ["", "UX", "ux--design", "-ux", "ux-", "ux design", "ux_design", "ação", &"a".repeat(65)] {
            assert!(!valid_trail_slug(bad), "{bad}");
        }
    }
}
