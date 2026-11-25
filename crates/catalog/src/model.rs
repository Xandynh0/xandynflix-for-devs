//! Tipos públicos: entrada (itens do Drive), saída (nós lógicos), motivos, faixas e correções.

use serde::{Deserialize, Serialize};

/// Versão das regras. Mudou o comportamento do classificador → incrementar.
/// v2: marcadores `project` e `exercise` (quiz) mais restritos (falsos positivos na biblioteca real).
pub const RULES_VERSION: u32 = 2;

/// Item de entrada (espelho do Drive). O classificador nunca altera estes dados.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Item {
    pub drive_id: String,
    /// Pai físico no Drive (None só para a raiz).
    pub parent_id: Option<String>,
    /// Nome original, exatamente como no Drive.
    pub name: String,
    pub mime_type: String,
    /// Categoria calculada na sincronização: folder, video, pdf, image, subtitle, html,
    /// google_native, office, text, archive, audio, shortcut, other.
    pub kind: String,
    pub size: Option<i64>,
    pub duration_ms: Option<i64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    /// A pasta escolhida como biblioteca.
    Root,
    /// Pasta que agrupa cursos.
    Collection,
    Course,
    Module,
    Lesson,
    /// Pasta de materiais (materiais, slides, recursos, exercícios...). Nunca é módulo.
    MaterialGroup,
    Material,
    /// Pasta sem mídia: oculta da biblioteca principal, pendente de revisão.
    Ignored,
    /// Item que nenhuma regra reconhece (atalhos, tipos desconhecidos, posições inesperadas).
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MaterialKind {
    Pdf,
    Document,
    Code,
    Archive,
    Image,
    Subtitle,
    Page,
    Audio,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Tag {
    Challenge,
    Project,
    Exercise,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Severity {
    Positive,
    Info,
    Warning,
    Blocking,
}

/// Motivos com códigos estáveis (gravados no banco a partir da 3.2 — nunca renomear).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Reason {
    // Positivos
    StructureMatch,
    PatternProven,
    NumberMatch,
    AttachedByBasename,
    MaterialsFolder,
    OverrideApplied,
    // Informativos (não alteram a faixa)
    NumberGap,
    DuplicateNumberTiebreak,
    DeclaredHours,
    TitlePossiblyTruncated,
    NfcNormalized,
    TagChallenge,
    TagProject,
    TagExercise,
    // Alertas (no máximo faixa média)
    PatternAlternative,
    UnnumberedNaturalOrder,
    MixedNumberingInParent,
    NestedModule,
    CourseWithoutModules,
    LessonOutsideModule,
    CollectionLevel,
    AttachedByNumber,
    MaterialFolderLevel,
    // Bloqueios (faixa baixa, pendente de revisão)
    NoMedia,
    EmptyFolder,
    NumberPrefixMismatch,
    AmbiguousParent,
    AmbiguousAttachment,
    UnknownExtension,
    ShortcutNotFollowed,
    UnexpectedDepth,
}

impl Reason {
    pub fn severity(self) -> Severity {
        use Reason::*;
        match self {
            StructureMatch | PatternProven | NumberMatch | AttachedByBasename | MaterialsFolder | OverrideApplied => {
                Severity::Positive
            }
            NumberGap | DuplicateNumberTiebreak | DeclaredHours | TitlePossiblyTruncated | NfcNormalized | TagChallenge
            | TagProject | TagExercise => Severity::Info,
            PatternAlternative | UnnumberedNaturalOrder | MixedNumberingInParent | NestedModule | CourseWithoutModules
            | LessonOutsideModule | CollectionLevel | AttachedByNumber | MaterialFolderLevel => Severity::Warning,
            NoMedia | EmptyFolder | NumberPrefixMismatch | AmbiguousParent | AmbiguousAttachment | UnknownExtension
            | ShortcutNotFollowed | UnexpectedDepth => Severity::Blocking,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Band {
    Low,
    Medium,
    High,
}

impl Band {
    /// Valor numérico fixo por faixa (faixas sem sobreposição; não há nota arbitrária).
    pub fn value(self) -> f64 {
        match self {
            Band::High => 0.95,
            Band::Medium => 0.75,
            Band::Low => 0.35,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReviewState {
    Auto,
    Pending,
    Overridden,
}

/// Nó da árvore lógica. Um por item de entrada — nada é descartado.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Node {
    pub drive_id: String,
    pub role: Role,
    /// Pai lógico (curso, módulo, grupo de materiais...). Pode diferir do pai físico.
    pub parent_id: Option<String>,
    /// Curso ao qual o nó pertence (None fora de cursos).
    pub course_id: Option<String>,
    /// Título para exibição (NFC, sem numeração/carga horária). O nome original fica no Item.
    pub title: String,
    pub number_path: Option<Vec<u32>>,
    /// Chave de ordenação natural (NFC, minúsculas, números com zeros à esquerda).
    pub sort_key: String,
    /// Posição 1..n entre os irmãos lógicos.
    pub position: u32,
    pub declared_hours: Option<f64>,
    pub tags: Vec<Tag>,
    pub material_kind: Option<MaterialKind>,
    /// Aula à qual o material foi anexado (mesma pasta, correspondência única).
    pub attached_to: Option<String>,
    pub hidden: bool,
    pub band: Band,
    pub confidence: f64,
    /// Motivos ordenados e sem repetição.
    pub reasons: Vec<Reason>,
    pub review: ReviewState,
}

/// Correção manual. Sempre prevalece sobre as regras automáticas.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Override {
    pub drive_id: String,
    pub field: OverrideField,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case", tag = "field", content = "value")]
pub enum OverrideField {
    Role(Role),
    Title(String),
    Parent(String),
    Position(u32),
    Hidden(bool),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OverrideOutcome {
    Applied,
    /// O item não existe na entrada atual (ex.: removido do Drive). Fica guardada para quando voltar.
    Orphaned,
    /// Não pôde ser aplicada (ex.: pai inexistente ou que criaria ciclo).
    Rejected(String),
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Summary {
    pub courses: usize,
    pub modules: usize,
    pub lessons: usize,
    pub materials: usize,
    pub material_groups: usize,
    pub collections: usize,
    pub ignored: usize,
    pub unknown: usize,
    pub high: usize,
    pub medium: usize,
    pub low: usize,
    pub pending: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Classification {
    pub rules_version: u32,
    /// Ordenados por drive_id (saída canônica).
    pub nodes: Vec<Node>,
    /// Resultado de cada correção, na ordem de entrada canônica.
    pub overrides: Vec<(Override, OverrideOutcome)>,
    pub summary: Summary,
}

// ---------------- conversões estáveis para persistência (mesmos códigos do JSON) ----------------

macro_rules! str_codes {
    ($t:ty { $($v:ident => $s:literal),+ $(,)? }) => {
        impl $t {
            pub fn as_str(self) -> &'static str {
                match self { $(Self::$v => $s),+ }
            }
            pub fn parse(s: &str) -> Option<Self> {
                match s { $($s => Some(Self::$v),)+ _ => None }
            }
        }
    };
}

str_codes!(Role {
    Root => "root", Collection => "collection", Course => "course", Module => "module", Lesson => "lesson",
    MaterialGroup => "material_group", Material => "material", Ignored => "ignored", Unknown => "unknown",
});
str_codes!(Band { Low => "low", Medium => "medium", High => "high" });
str_codes!(ReviewState { Auto => "auto", Pending => "pending", Overridden => "overridden" });
str_codes!(MaterialKind {
    Pdf => "pdf", Document => "document", Code => "code", Archive => "archive", Image => "image",
    Subtitle => "subtitle", Page => "page", Audio => "audio", Other => "other",
});

impl OverrideField {
    /// Nome do campo como gravado em `catalog_overrides.field`.
    pub fn name(&self) -> &'static str {
        match self {
            OverrideField::Role(_) => "role",
            OverrideField::Title(_) => "title",
            OverrideField::Parent(_) => "parent",
            OverrideField::Position(_) => "position",
            OverrideField::Hidden(_) => "hidden",
        }
    }
}

/// Impressão digital estável das correções (FNV-1a 64 sobre a forma canônica, independente
/// da ordem). Detecta inclusão, alteração e remoção de correções entre classificações.
pub fn overrides_fingerprint(overrides: &[Override]) -> String {
    let mut lines: Vec<String> = overrides
        .iter()
        .map(|o| format!("{}\u{1f}{}\u{1f}{}", o.drive_id, o.field.name(), serde_json_value(&o.field)))
        .collect();
    lines.sort();
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in lines.join("\u{1e}").bytes() {
        h ^= b as u64;
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("fnv1a64:{h:016x}:{}", overrides.len())
}

fn serde_json_value(f: &OverrideField) -> String {
    match f {
        OverrideField::Role(r) => r.as_str().to_string(),
        OverrideField::Title(t) => format!("t:{t}"),
        OverrideField::Parent(p) => format!("p:{p}"),
        OverrideField::Position(n) => format!("n:{n}"),
        OverrideField::Hidden(b) => format!("h:{b}"),
    }
}

#[cfg(test)]
mod codes_tests {
    use super::*;

    #[test]
    fn str_codes_roundtrip_and_match_serde() {
        for r in [Role::Root, Role::Collection, Role::Course, Role::Module, Role::Lesson, Role::MaterialGroup, Role::Material, Role::Ignored, Role::Unknown] {
            assert_eq!(Role::parse(r.as_str()), Some(r));
        }
        for b in [Band::Low, Band::Medium, Band::High] {
            assert_eq!(Band::parse(b.as_str()), Some(b));
        }
        assert_eq!(Role::parse("nope"), None);
    }

    #[test]
    fn fingerprint_is_order_independent_and_sensitive() {
        let a = Override { drive_id: "x".into(), field: OverrideField::Title("A".into()) };
        let b = Override { drive_id: "y".into(), field: OverrideField::Hidden(true) };
        assert_eq!(overrides_fingerprint(&[a.clone(), b.clone()]), overrides_fingerprint(&[b.clone(), a.clone()]));
        assert_ne!(overrides_fingerprint(std::slice::from_ref(&a)), overrides_fingerprint(&[a.clone(), b.clone()]));
        let a2 = Override { drive_id: "x".into(), field: OverrideField::Title("B".into()) };
        assert_ne!(overrides_fingerprint(&[a]), overrides_fingerprint(&[a2]));
        assert_eq!(overrides_fingerprint(&[]), "fnv1a64:cbf29ce484222325:0");
    }
}
