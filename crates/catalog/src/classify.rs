//! Classificação determinística: mesmas entradas + mesmas correções + mesma versão de
//! regras ⇒ mesmo resultado, independentemente da ordem dos itens de entrada.

use crate::model::*;
use crate::normalize::{fold, is_nfc, nfc, sort_key};
use crate::parse::{self, Parsed, Tier};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone)]
struct Draft {
    role: Role,
    parent: Option<String>,
    title: String,
    number: Option<Vec<u32>>,
    hours: Option<f64>,
    tags: BTreeSet<Tag>,
    material_kind: Option<MaterialKind>,
    attached_to: Option<String>,
    hidden: bool,
    reasons: BTreeSet<Reason>,
    /// Formato da numeração (para detectar mistura entre irmãos).
    format: Option<(Tier, usize)>,
    overridden: bool,
    forced_position: Option<u32>,
}

impl Draft {
    fn new(role: Role, parent: Option<&str>, title: String) -> Self {
        Self {
            role,
            parent: parent.map(str::to_string),
            title,
            number: None,
            hours: None,
            tags: BTreeSet::new(),
            material_kind: None,
            attached_to: None,
            hidden: matches!(role, Role::Ignored | Role::Unknown),
            reasons: BTreeSet::new(),
            format: None,
            overridden: false,
            forced_position: None,
        }
    }
    fn tier(&mut self, p: &Parsed) {
        self.reasons.insert(match p.tier {
            Tier::Proven => Reason::PatternProven,
            Tier::Alternative => Reason::PatternAlternative,
            Tier::Unnumbered => Reason::UnnumberedNaturalOrder,
        });
        self.number = p.number.clone();
        self.format = Some((p.tier, p.number.as_ref().map_or(0, |n| n.len())));
    }
}

struct Ctx<'a> {
    items: BTreeMap<&'a str, &'a Item>,
    children: BTreeMap<&'a str, Vec<&'a Item>>,
    forced: BTreeMap<String, Role>,
    drafts: BTreeMap<String, Draft>,
    depth_memo: BTreeMap<String, Option<(u32, u32)>>,
}

fn is_folder(it: &Item) -> bool {
    it.kind == "folder"
}
fn is_video(it: &Item) -> bool {
    it.kind == "video"
}

fn material_kind(kind: &str) -> Option<MaterialKind> {
    Some(match kind {
        "pdf" => MaterialKind::Pdf,
        "office" | "google_native" => MaterialKind::Document,
        "text" => MaterialKind::Code,
        "archive" => MaterialKind::Archive,
        "image" => MaterialKind::Image,
        "subtitle" => MaterialKind::Subtitle,
        "html" => MaterialKind::Page,
        "audio" => MaterialKind::Audio,
        _ => return None,
    })
}

const FOLDER_ROLES: &[Role] = &[Role::Collection, Role::Course, Role::Module, Role::MaterialGroup, Role::Ignored, Role::Unknown];
const FILE_ROLES: &[Role] = &[Role::Lesson, Role::Material, Role::Unknown];

impl<'a> Ctx<'a> {
    fn kids(&self, id: &str) -> Vec<&'a Item> {
        self.children.get(id).cloned().unwrap_or_default()
    }

    /// (menor, maior) profundidade relativa dos vídeos na subárvore; None se não houver vídeos.
    fn video_depth(&mut self, id: &str) -> Option<(u32, u32)> {
        if let Some(d) = self.depth_memo.get(id) {
            return *d;
        }
        let mut acc: Option<(u32, u32)> = None;
        for c in self.kids(id) {
            let d = if is_video(c) {
                Some((1, 1))
            } else if is_folder(c) {
                self.video_depth(&c.drive_id).map(|(a, b)| (a + 1, b + 1))
            } else {
                None
            };
            if let Some((a, b)) = d {
                acc = Some(acc.map_or((a, b), |(x, y)| (x.min(a), y.max(b))));
            }
        }
        self.depth_memo.insert(id.to_string(), acc);
        acc
    }

    fn put(&mut self, it: &Item, mut d: Draft) {
        if !is_nfc(&it.name) {
            d.reasons.insert(Reason::NfcNormalized);
        }
        if let Some(r) = self.forced.get(&it.drive_id) {
            if *r == d.role {
                d.overridden = true;
            }
        }
        self.drafts.insert(it.drive_id.clone(), d);
    }

    // ---------------- contêineres (raiz / coleção) ----------------

    fn container(&mut self, f: &Item) {
        for c in self.kids(&f.drive_id) {
            if is_folder(c) {
                let forced = self.forced.get(&c.drive_id).copied();
                let role = forced.unwrap_or_else(|| self.guess_top_folder(c));
                self.folder_as(c, role, &f.drive_id, None, false);
            } else {
                self.stray_file(c, &f.drive_id);
            }
        }
    }

    /// Pasta diretamente sob a raiz/coleção: curso, coleção ou ignorada.
    fn guess_top_folder(&mut self, c: &Item) -> Role {
        match self.video_depth(&c.drive_id) {
            None => Role::Ignored,
            Some((_, max)) if max <= 2 => Role::Course,
            Some(_) => {
                // Mais fundo: coleção se o próprio nome não é de curso e os filhos com vídeo parecem cursos.
                if parse::course(&c.name).tier == Tier::Proven {
                    return Role::Course;
                }
                let kids: Vec<&Item> = self.kids(&c.drive_id).into_iter().filter(|k| is_folder(k)).collect();
                let with_video: Vec<&&Item> = kids.iter().filter(|k| self.video_depth(&k.drive_id).is_some()).collect();
                let course_like = with_video.iter().filter(|k| parse::course(&k.name).number.is_some()).count();
                if !with_video.is_empty() && course_like * 2 > with_video.len() {
                    Role::Collection
                } else {
                    Role::Course
                }
            }
        }
    }

    /// Arquivo em local sem curso/módulo (raiz, coleção, pasta ignorada).
    fn stray_file(&mut self, it: &Item, parent: &str) {
        let mut d = if it.kind == "shortcut" {
            let mut d = Draft::new(Role::Unknown, Some(parent), nfc(&it.name));
            d.reasons.insert(Reason::ShortcutNotFollowed);
            d
        } else if is_video(it) {
            let mut d = Draft::new(Role::Unknown, Some(parent), nfc(parse::stem(&it.name)));
            d.reasons.insert(Reason::UnexpectedDepth);
            d
        } else if let Some(k) = material_kind(&it.kind) {
            let mut d = Draft::new(Role::Material, Some(parent), parse::lesson(&it.name).title);
            d.material_kind = Some(k);
            d.reasons.insert(Reason::AmbiguousParent);
            d
        } else {
            let mut d = Draft::new(Role::Unknown, Some(parent), nfc(&it.name));
            d.reasons.insert(Reason::UnknownExtension);
            d
        };
        if let Some(r) = self.forced.get(&it.drive_id).copied() {
            d.role = r;
            d.hidden = matches!(r, Role::Ignored | Role::Unknown);
        }
        self.put(it, d);
    }

    /// Aplica um papel a uma pasta e desce na subárvore conforme o papel.
    fn folder_as(&mut self, f: &Item, role: Role, parent: &str, course_num: Option<u32>, nested: bool) {
        match role {
            Role::Collection => {
                let p = parse::course(&f.name);
                let mut d = Draft::new(Role::Collection, Some(parent), p.title.clone());
                d.number = p.number.clone();
                d.reasons.extend([Reason::StructureMatch, Reason::CollectionLevel]);
                self.put(f, d);
                self.container(f);
            }
            Role::Course => self.course(f, parent),
            Role::Module => self.module(f, parent, course_num, nested),
            Role::MaterialGroup => {
                let reason = if parse::is_materials_folder(&f.name) { Reason::MaterialsFolder } else { Reason::AmbiguousParent };
                self.material_group(f, parent, reason)
            }
            _ => self.ignored(f, parent, role),
        }
    }

    fn ignored(&mut self, f: &Item, parent: &str, role: Role) {
        let empty = self.kids(&f.drive_id).is_empty();
        let mut d = Draft::new(role, Some(parent), nfc(&f.name));
        d.reasons.insert(if empty { Reason::EmptyFolder } else { Reason::NoMedia });
        self.put(f, d);
        for c in self.kids(&f.drive_id) {
            if is_folder(c) {
                let r = self.forced.get(&c.drive_id).copied().unwrap_or(Role::Ignored);
                if r == Role::Ignored || r == Role::Unknown {
                    self.ignored(c, &f.drive_id, r);
                } else {
                    self.folder_as(c, r, &f.drive_id, None, false);
                }
            } else {
                self.stray_file(c, &f.drive_id);
            }
        }
    }

    // ---------------- curso ----------------

    fn course(&mut self, f: &Item, parent: &str) {
        let p = parse::course(&f.name);
        let mut d = Draft::new(Role::Course, Some(parent), p.title.clone());
        d.tier(&p);
        d.reasons.insert(Reason::StructureMatch);
        d.hours = p.declared_hours;
        if p.declared_hours.is_some() {
            d.reasons.insert(Reason::DeclaredHours);
        }
        if p.possibly_truncated {
            d.reasons.insert(Reason::TitlePossiblyTruncated);
        }
        let course_num = p.number.as_ref().filter(|n| n.len() == 1).map(|n| n[0]);
        self.put(f, d);

        let kids = self.kids(&f.drive_id);
        // Decide o papel de cada subpasta antes, para saber se o curso tem módulos.
        let mut sub: Vec<(&Item, Role)> = Vec::new();
        for c in kids.iter().filter(|c| is_folder(c)) {
            let role = self.forced.get(&c.drive_id).copied().unwrap_or_else(|| self.guess_inner_folder(c));
            sub.push((c, role));
        }
        let has_modules = sub.iter().any(|(_, r)| *r == Role::Module);
        for (c, role) in sub {
            self.folder_as(c, role, &f.drive_id, course_num, false);
        }
        let files: Vec<&Item> = kids.into_iter().filter(|c| !is_folder(c)).collect();
        let warn = if has_modules { Reason::LessonOutsideModule } else { Reason::CourseWithoutModules };
        self.files_in(f, &files, None, course_num, Some(warn));
    }

    /// Subpasta de curso/módulo: módulo (tem vídeo), grupo de materiais ou ignorada.
    fn guess_inner_folder(&mut self, c: &Item) -> Role {
        if self.video_depth(&c.drive_id).is_some() {
            Role::Module
        } else if self.kids(&c.drive_id).is_empty() {
            Role::Ignored
        } else {
            Role::MaterialGroup
        }
    }

    // ---------------- módulo ----------------

    fn module(&mut self, f: &Item, parent: &str, course_num: Option<u32>, nested: bool) {
        let (p, cc) = parse::module(&f.name);
        let mut d = Draft::new(Role::Module, Some(parent), p.title.clone());
        d.tier(&p);
        d.reasons.insert(Reason::StructureMatch);
        if nested {
            d.reasons.insert(Reason::NestedModule);
        }
        if let (Some(cc), Some(cn)) = (cc, course_num) {
            if cc != cn {
                d.reasons.insert(Reason::NumberPrefixMismatch);
            }
        }
        let module_num = p.number.as_ref().and_then(|n| n.last().copied());
        self.put(f, d);

        let kids = self.kids(&f.drive_id);
        for c in kids.iter().filter(|c| is_folder(c)) {
            let role = self.forced.get(&c.drive_id).copied().unwrap_or_else(|| self.guess_inner_folder(c));
            self.folder_as(c, role, &f.drive_id, course_num, true);
        }
        let files: Vec<&Item> = kids.into_iter().filter(|c| !is_folder(c)).collect();
        self.files_in(f, &files, module_num, course_num, None);
    }

    // ---------------- grupo de materiais ----------------

    fn material_group(&mut self, f: &Item, parent: &str, reason: Reason) {
        let title = parse::module(&f.name).0.title;
        let mut d = Draft::new(Role::MaterialGroup, Some(parent), title);
        d.reasons.insert(reason);
        self.put(f, d);
        for c in self.kids(&f.drive_id) {
            if is_folder(c) {
                let r = self.forced.get(&c.drive_id).copied().unwrap_or(Role::MaterialGroup);
                if r == Role::MaterialGroup {
                    self.material_group(c, &f.drive_id, reason);
                } else {
                    self.folder_as(c, r, &f.drive_id, None, false);
                }
            }
        }
        let files: Vec<&Item> = self.kids(&f.drive_id).into_iter().filter(|c| !is_folder(c)).collect();
        self.files_in(f, &files, None, None, None);
    }

    // ---------------- arquivos de uma pasta ----------------

    /// Vídeos viram aulas; demais arquivos são materiais associados com segurança.
    fn files_in(
        &mut self,
        folder: &Item,
        files: &[&Item],
        module_num: Option<u32>,
        course_num: Option<u32>,
        lesson_warning: Option<Reason>,
    ) {
        let folder_role = self.drafts.get(&folder.drive_id).map(|d| d.role).unwrap_or(Role::Unknown);
        let folder_ambiguous = self.drafts.get(&folder.drive_id).is_some_and(|d| d.reasons.contains(&Reason::AmbiguousParent));
        // 1) aulas
        let mut lessons: Vec<(String, String, Option<Vec<u32>>)> = Vec::new(); // (id, chave do nome-base, número)
        for it in files.iter().filter(|f| is_video(f)) {
            let forced = self.forced.get(&it.drive_id).copied();
            if forced.is_some_and(|r| r != Role::Lesson) {
                self.forced_file(it, &folder.drive_id, forced.unwrap());
                continue;
            }
            if folder_role == Role::MaterialGroup && forced.is_none() {
                // vídeo em pasta de materiais: não é aula automaticamente
                let mut d = Draft::new(Role::Unknown, Some(&folder.drive_id), nfc(parse::stem(&it.name)));
                d.reasons.insert(Reason::AmbiguousParent);
                self.put(it, d);
                continue;
            }
            let p = parse::lesson(&it.name);
            let mut d = Draft::new(Role::Lesson, Some(&folder.drive_id), p.title.clone());
            d.tier(&p);
            d.reasons.insert(Reason::StructureMatch);
            if let Some(w) = lesson_warning {
                d.reasons.insert(w);
            }
            // A conferência de prefixo (aula × módulo) vale só para o padrão comprovado:
            // em alternativos (ex.: S01E02) os números não significam módulo.
            if let (Tier::Proven, Some(num), Some(mm)) = (p.tier, &p.number, module_num) {
                let ok = match num.len() {
                    2 => num[0] == mm,
                    3 => num[1] == mm && course_num.is_none_or(|c| num[0] == c),
                    _ => true,
                };
                if num.len() == 2 || num.len() == 3 {
                    d.reasons.insert(if ok { Reason::NumberMatch } else { Reason::NumberPrefixMismatch });
                }
            }
            d.tags = parse::tags(&p.title).into_iter().collect();
            lessons.push((it.drive_id.clone(), base_key(&it.name, false), p.number.clone()));
            self.put(it, d);
        }

        // 2) materiais
        for it in files.iter().filter(|f| !is_video(f)) {
            if let Some(r) = self.forced.get(&it.drive_id).copied() {
                if r != Role::Material {
                    self.forced_file(it, &folder.drive_id, r);
                    continue;
                }
            }
            if it.kind == "shortcut" || material_kind(&it.kind).is_none() {
                self.stray_file(it, &folder.drive_id);
                continue;
            }
            let p = parse::lesson(&it.name);
            let mut d = Draft::new(Role::Material, Some(&folder.drive_id), p.title.clone());
            d.material_kind = material_kind(&it.kind);
            d.tags = parse::tags(&p.title).into_iter().collect();
            let key = base_key(&it.name, it.kind == "subtitle");
            let by_name: Vec<&String> = lessons.iter().filter(|(_, k, _)| *k == key).map(|(id, _, _)| id).collect();
            let by_num: Vec<&String> = match &p.number {
                Some(n) => lessons.iter().filter(|(_, _, ln)| ln.as_ref() == Some(n)).map(|(id, _, _)| id).collect(),
                None => vec![],
            };
            match (by_name.len(), by_num.len()) {
                (1, _) => {
                    d.attached_to = Some(by_name[0].clone());
                    d.parent = Some(by_name[0].clone());
                    d.reasons.insert(Reason::AttachedByBasename);
                }
                (0, 1) => {
                    d.attached_to = Some(by_num[0].clone());
                    d.parent = Some(by_num[0].clone());
                    d.reasons.insert(Reason::AttachedByNumber);
                }
                (0, 0) => {
                    d.reasons.insert(match folder_role {
                        _ if folder_ambiguous => Reason::AmbiguousParent,
                        Role::Module | Role::Course | Role::MaterialGroup => Reason::MaterialFolderLevel,
                        _ => Reason::AmbiguousParent,
                    });
                }
                _ => {
                    d.reasons.insert(Reason::AmbiguousAttachment);
                }
            }
            if it.kind == "subtitle" && d.attached_to.is_none() {
                d.reasons.insert(Reason::AmbiguousAttachment);
            }
            self.put(it, d);
        }
    }

    fn forced_file(&mut self, it: &Item, parent: &str, role: Role) {
        let mut d = Draft::new(role, Some(parent), parse::lesson(&it.name).title);
        if role == Role::Material {
            d.material_kind = material_kind(&it.kind).or(Some(MaterialKind::Other));
        }
        d.reasons.insert(Reason::StructureMatch);
        self.put(it, d);
    }
}

/// Chave de nome-base para associação (sem extensão, sem acento, minúsculas, espaços colapsados).
/// Em legendas, remove o sufixo de idioma (".pt-BR", ".en").
fn base_key(name: &str, subtitle: bool) -> String {
    let mut s = parse::stem(name).to_string();
    if subtitle {
        if let Some(i) = s.rfind('.') {
            let suf = &s[i + 1..];
            if (2..=5).contains(&suf.len()) && suf.chars().all(|c| c.is_ascii_alphabetic() || c == '-' || c == '_') {
                s.truncate(i);
            }
        }
    }
    fold(&s).split_whitespace().collect::<Vec<_>>().join(" ")
}

fn band_for(role: Role, reasons: &BTreeSet<Reason>) -> Band {
    let has = |r: Reason| reasons.contains(&r);
    let any = |s: Severity| reasons.iter().any(|r| r.severity() == s);
    if any(Severity::Blocking) {
        return Band::Low;
    }
    let warn = any(Severity::Warning);
    match role {
        Role::Root => {
            if warn {
                Band::Medium
            } else {
                Band::High
            }
        }
        Role::Course | Role::Module => {
            if has(Reason::StructureMatch) && has(Reason::PatternProven) && !warn {
                Band::High
            } else {
                Band::Medium
            }
        }
        Role::Lesson => {
            if has(Reason::StructureMatch) && has(Reason::PatternProven) && has(Reason::NumberMatch) && !warn {
                Band::High
            } else {
                Band::Medium
            }
        }
        Role::Material => {
            if has(Reason::AttachedByBasename) && !warn {
                Band::High
            } else {
                Band::Medium
            }
        }
        Role::Collection | Role::MaterialGroup => Band::Medium,
        Role::Ignored | Role::Unknown => Band::Low,
    }
}

fn role_rank(r: Role) -> u8 {
    match r {
        Role::Root => 0,
        Role::Lesson => 1,
        Role::Collection | Role::Course | Role::Module => 2,
        Role::MaterialGroup => 3,
        Role::Material => 4,
        Role::Ignored => 5,
        Role::Unknown => 6,
    }
}

fn field_rank(f: &OverrideField) -> u8 {
    match f {
        OverrideField::Role(_) => 0,
        OverrideField::Parent(_) => 1,
        OverrideField::Title(_) => 2,
        OverrideField::Hidden(_) => 3,
        OverrideField::Position(_) => 4,
    }
}

/// Pais lógicos permitidos para cada papel (usado ao aplicar correções de pai).
fn allowed_parents(child: Role) -> &'static [Role] {
    match child {
        Role::Root => &[],
        Role::Collection | Role::Course => &[Role::Root, Role::Collection],
        Role::Module | Role::Lesson => &[Role::Course, Role::Module],
        Role::MaterialGroup => &[Role::Course, Role::Module, Role::MaterialGroup],
        Role::Material => &[Role::Course, Role::Module, Role::MaterialGroup, Role::Lesson],
        Role::Ignored | Role::Unknown => &[Role::Root, Role::Collection, Role::Course, Role::Module, Role::MaterialGroup],
    }
}

/// Classifica a biblioteca com raiz `root_id`.
pub fn classify(root_id: &str, items: &[Item], overrides: &[Override]) -> Classification {
    // Entrada canônica: ordem não importa; IDs repetidos → vale o primeiro em ordem canônica.
    let mut sorted: Vec<&Item> = items.iter().collect();
    sorted.sort_by(|a, b| (&a.drive_id, &a.name, &a.parent_id).cmp(&(&b.drive_id, &b.name, &b.parent_id)));
    sorted.dedup_by(|a, b| a.drive_id == b.drive_id);
    let mut by_id: BTreeMap<&str, &Item> = BTreeMap::new();
    let mut children: BTreeMap<&str, Vec<&Item>> = BTreeMap::new();
    for it in &sorted {
        by_id.insert(&it.drive_id, it);
    }
    for it in &sorted {
        if let Some(p) = it.parent_id.as_deref() {
            if it.drive_id != root_id {
                if let Some((pk, _)) = by_id.get_key_value(p) {
                    children.entry(pk).or_default().push(it);
                }
            }
        }
    }

    let mut ovs: Vec<Override> = overrides.to_vec();
    ovs.sort_by(|a, b| (&a.drive_id, field_rank(&a.field)).cmp(&(&b.drive_id, field_rank(&b.field))));
    let mut outcomes: Vec<(Override, OverrideOutcome)> = Vec::new();

    // Papéis forçados (válidos para o tipo do item) entram na construção da estrutura.
    let mut forced = BTreeMap::new();
    for o in &ovs {
        if let OverrideField::Role(r) = &o.field {
            if let Some(it) = by_id.get(o.drive_id.as_str()) {
                let allowed = if is_folder(it) { FOLDER_ROLES } else { FILE_ROLES };
                if o.drive_id != root_id && allowed.contains(r) {
                    forced.insert(o.drive_id.clone(), *r);
                }
            }
        }
    }

    let mut ctx = Ctx { items: by_id, children, forced, drafts: BTreeMap::new(), depth_memo: BTreeMap::new() };
    if let Some(root) = ctx.items.get(root_id).copied() {
        let mut d = Draft::new(Role::Root, None, nfc(&root.name));
        d.reasons.insert(Reason::StructureMatch);
        ctx.put(root, d);
        ctx.container(root);
    }
    // Itens sem caminho até a raiz: nunca descartados.
    let all: Vec<&Item> = ctx.items.values().copied().collect();
    for it in all {
        if !ctx.drafts.contains_key(&it.drive_id) {
            let mut d = Draft::new(Role::Unknown, it.parent_id.as_deref(), nfc(&it.name));
            d.reasons.insert(Reason::AmbiguousParent);
            ctx.put(it, d);
        }
    }
    let items_by_id = ctx.items.clone();
    let mut drafts = ctx.drafts;

    sibling_checks(&mut drafts);

    // ---------------- correções (prevalecem sobre as regras) ----------------
    for o in ovs {
        let outcome = if !drafts.contains_key(&o.drive_id) {
            OverrideOutcome::Orphaned
        } else {
            match &o.field {
                OverrideField::Role(r) => {
                    let it = items_by_id[o.drive_id.as_str()];
                    let allowed = if is_folder(it) { FOLDER_ROLES } else { FILE_ROLES };
                    if o.drive_id == root_id {
                        OverrideOutcome::Rejected("a raiz não pode mudar de papel".into())
                    } else if !allowed.contains(r) {
                        OverrideOutcome::Rejected(format!("papel {r:?} inválido para este tipo de item"))
                    } else {
                        let d = drafts.get_mut(&o.drive_id).unwrap();
                        d.overridden = true;
                        OverrideOutcome::Applied
                    }
                }
                OverrideField::Parent(p) => {
                    let child_role = drafts[&o.drive_id].role;
                    let valid_target = drafts.get(p).is_some_and(|t| allowed_parents(child_role).contains(&t.role));
                    if o.drive_id == root_id {
                        OverrideOutcome::Rejected("a raiz não tem pai".into())
                    } else if !valid_target {
                        OverrideOutcome::Rejected("pai inexistente ou incompatível com o papel do item".into())
                    } else if creates_cycle(&drafts, &o.drive_id, p) {
                        OverrideOutcome::Rejected("criaria um ciclo na árvore".into())
                    } else {
                        let d = drafts.get_mut(&o.drive_id).unwrap();
                        d.parent = Some(p.clone());
                        d.overridden = true;
                        OverrideOutcome::Applied
                    }
                }
                OverrideField::Title(t) => {
                    let d = drafts.get_mut(&o.drive_id).unwrap();
                    d.title = nfc(t.trim());
                    d.overridden = true;
                    OverrideOutcome::Applied
                }
                OverrideField::Hidden(h) => {
                    let d = drafts.get_mut(&o.drive_id).unwrap();
                    d.hidden = *h;
                    d.overridden = true;
                    OverrideOutcome::Applied
                }
                OverrideField::Position(n) => {
                    let d = drafts.get_mut(&o.drive_id).unwrap();
                    d.forced_position = Some((*n).max(1));
                    d.overridden = true;
                    OverrideOutcome::Applied
                }
            }
        };
        outcomes.push((o, outcome));
    }

    // ---------------- ordem entre irmãos ----------------
    let mut siblings: BTreeMap<Option<String>, Vec<String>> = BTreeMap::new();
    for (id, d) in &drafts {
        siblings.entry(d.parent.clone()).or_default().push(id.clone());
    }
    let mut positions: BTreeMap<String, u32> = BTreeMap::new();
    for (_, mut ids) in siblings {
        ids.sort_by(|a, b| {
            let (x, y) = (&drafts[a], &drafts[b]);
            (role_rank(x.role), x.number.is_none(), &x.number, sort_key(&x.title), a)
                .cmp(&(role_rank(y.role), y.number.is_none(), &y.number, sort_key(&y.title), b))
        });
        // posições forçadas: retira e reinsere na posição pedida (em ordem de drive_id)
        let mut forced: Vec<(String, u32)> =
            ids.iter().filter_map(|id| drafts[id].forced_position.map(|p| (id.clone(), p))).collect();
        forced.sort();
        ids.retain(|id| drafts[id].forced_position.is_none());
        for (id, p) in forced {
            let idx = ((p - 1) as usize).min(ids.len());
            ids.insert(idx, id);
        }
        for (i, id) in ids.iter().enumerate() {
            positions.insert(id.clone(), i as u32 + 1);
        }
    }

    // ---------------- saída ----------------
    let course_of = |id: &str| -> Option<String> {
        let mut cur = Some(id.to_string());
        let mut guard = 0;
        while let Some(c) = cur {
            let d = drafts.get(&c)?;
            if d.role == Role::Course {
                return Some(c);
            }
            cur = d.parent.clone();
            guard += 1;
            if guard > 10_000 {
                return None;
            }
        }
        None
    };
    let mut nodes = Vec::with_capacity(drafts.len());
    let mut summary = Summary::default();
    for (id, d) in &drafts {
        let mut reasons = d.reasons.clone();
        for t in &d.tags {
            reasons.insert(match t {
                Tag::Challenge => Reason::TagChallenge,
                Tag::Project => Reason::TagProject,
                Tag::Exercise => Reason::TagExercise,
            });
        }
        let (band, review) = if d.overridden {
            reasons.insert(Reason::OverrideApplied);
            (Band::High, ReviewState::Overridden)
        } else {
            let b = band_for(d.role, &reasons);
            (b, if b == Band::Low { ReviewState::Pending } else { ReviewState::Auto })
        };
        match d.role {
            Role::Course => summary.courses += 1,
            Role::Module => summary.modules += 1,
            Role::Lesson => summary.lessons += 1,
            Role::Material => summary.materials += 1,
            Role::MaterialGroup => summary.material_groups += 1,
            Role::Collection => summary.collections += 1,
            Role::Ignored => summary.ignored += 1,
            Role::Unknown => summary.unknown += 1,
            Role::Root => {}
        }
        match band {
            Band::High => summary.high += 1,
            Band::Medium => summary.medium += 1,
            Band::Low => summary.low += 1,
        }
        if review == ReviewState::Pending {
            summary.pending += 1;
        }
        nodes.push(Node {
            drive_id: id.clone(),
            role: d.role,
            parent_id: d.parent.clone(),
            course_id: course_of(id),
            title: d.title.clone(),
            number_path: d.number.clone(),
            sort_key: sort_key(&d.title),
            position: positions.get(id).copied().unwrap_or(1),
            declared_hours: d.hours,
            tags: d.tags.iter().copied().collect(),
            material_kind: d.material_kind,
            attached_to: d.attached_to.clone(),
            hidden: d.hidden,
            band,
            confidence: band.value(),
            reasons: reasons.into_iter().collect(),
            review,
        });
    }
    Classification { rules_version: RULES_VERSION, nodes, overrides: outcomes, summary }
}

fn creates_cycle(drafts: &BTreeMap<String, Draft>, node: &str, new_parent: &str) -> bool {
    let mut cur = Some(new_parent.to_string());
    let mut steps = 0;
    while let Some(c) = cur {
        if c == node {
            return true;
        }
        cur = drafts.get(&c).and_then(|d| d.parent.clone());
        steps += 1;
        if steps > 10_000 {
            return true;
        }
    }
    false
}

/// Verificações entre irmãos do mesmo papel: número repetido, lacunas, numeração misturada.
fn sibling_checks(drafts: &mut BTreeMap<String, Draft>) {
    let mut groups: BTreeMap<(Option<String>, Role), Vec<String>> = BTreeMap::new();
    for (id, d) in drafts.iter() {
        if matches!(d.role, Role::Course | Role::Module | Role::Lesson) {
            groups.entry((d.parent.clone(), d.role)).or_default().push(id.clone());
        }
    }
    for ((parent, role), ids) in groups {
        // número repetido → desempate determinístico (informativo)
        let mut seen: BTreeMap<Vec<u32>, Vec<String>> = BTreeMap::new();
        for id in &ids {
            if let Some(n) = &drafts[id].number {
                seen.entry(n.clone()).or_default().push(id.clone());
            }
        }
        for dup in seen.values().filter(|v| v.len() > 1) {
            for id in dup {
                drafts.get_mut(id).unwrap().reasons.insert(Reason::DuplicateNumberTiebreak);
            }
        }
        // numeração misturada: formato minoritário recebe alerta
        let mut fmt_count: BTreeMap<(u8, usize), usize> = BTreeMap::new();
        let fmt_of = |d: &Draft| d.format.map(|(t, n)| (t as u8, n));
        for id in &ids {
            if let Some(f) = fmt_of(&drafts[id]) {
                *fmt_count.entry(f).or_default() += 1;
            }
        }
        if fmt_count.len() > 1 {
            let majority = fmt_count.iter().max_by(|a, b| a.1.cmp(b.1).then(b.0.cmp(a.0))).map(|(f, _)| *f).unwrap();
            for id in &ids {
                if fmt_of(&drafts[id]) != Some(majority) {
                    drafts.get_mut(id).unwrap().reasons.insert(Reason::MixedNumberingInParent);
                }
            }
        }
        // lacunas na numeração das aulas (informativo, no módulo/curso pai)
        if role == Role::Lesson {
            let mut last: Vec<u32> = ids.iter().filter_map(|id| drafts[id].number.as_ref().and_then(|n| n.last().copied())).collect();
            last.sort_unstable();
            last.dedup();
            if let (Some(min), Some(max)) = (last.first(), last.last()) {
                if (max - min + 1) as usize > last.len() {
                    if let Some(p) = parent.as_ref().and_then(|p| drafts.get_mut(p)) {
                        p.reasons.insert(Reason::NumberGap);
                    }
                }
            }
        }
    }
}
