mod common;

use common::{node, ordered_children, synthetic_library, Lib};
use estudos_catalog::*;
use rand::rngs::StdRng;
use rand::seq::SliceRandom;
use rand::SeedableRng;

fn has(n: &Node, r: Reason) -> bool {
    n.reasons.contains(&r)
}

// ---------------- biblioteca sintética (formato real) ----------------

#[test]
fn synthetic_library_is_100_percent_high_for_proven_pattern() {
    let l = synthetic_library();
    let c = l.run();
    for n in c.nodes.iter().filter(|n| matches!(n.role, Role::Course | Role::Module | Role::Lesson)) {
        assert_eq!(n.band, Band::High, "{:?} '{}' {:?}", n.role, n.title, n.reasons);
        assert!(has(n, Reason::PatternProven) && has(n, Reason::StructureMatch));
    }
    let s = &c.summary;
    assert_eq!((s.courses, s.modules, s.lessons), (6, 8, 19));
    assert_eq!((s.ignored, s.materials, s.pending), (1, 1, 2), "pasta auxiliar + .txt pendentes");
    assert!(c.nodes.iter().filter(|n| n.role == Role::Lesson).all(|n| has(n, Reason::NumberMatch)));
}

#[test]
fn synthetic_snapshot_matches_reference() {
    let c = synthetic_library().run();
    let got = serde_json::to_string_pretty(&c).unwrap();
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/snapshots/synthetic_library.json");
    if std::env::var_os("UPDATE_SNAPSHOT").is_some() {
        std::fs::write(&path, &got).unwrap();
    }
    let want = std::fs::read_to_string(&path).expect("snapshot ausente: rode com UPDATE_SNAPSHOT=1 e revise o arquivo");
    assert_eq!(got.replace("\r\n", "\n"), want.replace("\r\n", "\n"), "classificação mudou; se intencional, incremente RULES_VERSION e atualize o snapshot");
}

#[test]
fn titles_are_clean_and_metadata_kept() {
    let l = synthetic_library();
    let c = l.run();
    let c1 = c.nodes.iter().find(|n| n.title == "Curso Alfa de Testes").unwrap();
    assert_eq!((c1.number_path.as_deref(), c1.declared_hours), (Some(&[1][..]), Some(10.0)));
    assert!(has(c1, Reason::DeclaredHours));
    let m1 = c.nodes.iter().find(|n| n.title == "Decolagem do Curso Alfa").unwrap();
    assert!(has(m1, Reason::NumberGap), "lacuna 1.2, 1.3, 1.5 marcada no módulo");
    assert_eq!(m1.band, Band::High, "lacuna é informativa");
    let long = c.nodes.iter().find(|n| n.title.starts_with("Curso Zeta")).unwrap();
    assert!(has(long, Reason::TitlePossiblyTruncated));
    assert_eq!(long.band, Band::High, "informativo não reduz a faixa");
    let dups: Vec<&Node> = c.nodes.iter().filter(|n| n.role == Role::Course && n.number_path == Some(vec![4])).collect();
    assert_eq!(dups.len(), 2);
    assert!(dups.iter().all(|n| has(n, Reason::DuplicateNumberTiebreak) && n.band == Band::High));
    let chal = c.nodes.iter().find(|n| n.title.starts_with("Desafio")).unwrap();
    assert_eq!((chal.role, chal.tags.as_slice()), (Role::Lesson, &[Tag::Challenge][..]));
    let proj = c.nodes.iter().find(|n| n.title.starts_with("Projeto da nave")).unwrap();
    assert_eq!(proj.title, "Projeto da nave fictícia - parte 1", "só a numeração inicial sai do título");
    assert_eq!(proj.tags, vec![Tag::Project]);
}

#[test]
fn numeric_order_1_2_before_1_10() {
    let l = synthetic_library();
    let c = l.run();
    let m2 = c.nodes.iter().find(|n| n.role == Role::Module && n.title == "Aprofundando").unwrap();
    let order = ordered_children(&c, &m2.drive_id);
    assert_eq!(order, ["Tópico 1", "Tópico 2", "Tópico 3", "Tópico 10", "Tópico 11", "Tópico 12"]);
    let root_order = ordered_children(&c, &l.root);
    assert_eq!(&root_order[..3], ["Curso Alfa de Testes", "Curso Beta", "Curso Gama"]);
    assert_eq!(&root_order[3..5], ["Curso Delta", "Curso Épsilon"], "empate desfeito pelo título");
    assert_eq!(root_order.last().unwrap(), "50 lista auxiliar", "ignoradas por último");
}

#[test]
fn originals_untouched_and_nfc_only_in_derived_fields() {
    let l = synthetic_library();
    let before = l.items.clone();
    let c = l.run();
    assert_eq!(l.items, before, "entrada não é modificada");
    let gama = c.nodes.iter().find(|n| n.role == Role::Course && n.title == "Curso Gama").unwrap();
    let gama_mod = c.nodes.iter().find(|n| n.role == Role::Module && n.parent_id.as_deref() == Some(gama.drive_id.as_str())).unwrap();
    assert_eq!(gama_mod.title, "Coração da questão");
    assert!(has(gama_mod, Reason::NfcNormalized));
    let original = l.items.iter().find(|i| i.drive_id == gama_mod.drive_id).unwrap();
    assert!(original.name.contains('\u{0327}'), "nome original continua em NFD");
}

// ---------------- propriedades ----------------

#[test]
fn deterministic_with_shuffled_input_and_overrides() {
    let l = synthetic_library();
    let ov = vec![
        Override { drive_id: "id0003".into(), field: OverrideField::Title("Título corrigido".into()) },
        Override { drive_id: "id0002".into(), field: OverrideField::Hidden(true) },
    ];
    let base = l.run_with(&ov);
    for seed in 0..25u64 {
        let mut items = l.items.clone();
        items.shuffle(&mut StdRng::seed_from_u64(seed));
        let mut ovs = ov.clone();
        ovs.shuffle(&mut StdRng::seed_from_u64(seed + 100));
        assert_eq!(classify(&l.root, &items, &ovs), base, "seed {seed}");
    }
}

#[test]
fn idempotent() {
    let l = synthetic_library();
    assert_eq!(l.run(), l.run());
}

#[test]
fn bands_follow_objective_rules() {
    // Para todas as fixtures: faixa coerente com os códigos (sem sobreposição).
    for c in [synthetic_library().run(), irregular().0.run(), materials().0.run()] {
        for n in &c.nodes {
            let blocking = n.reasons.iter().any(|r| r.severity() == Severity::Blocking);
            let warning = n.reasons.iter().any(|r| r.severity() == Severity::Warning);
            if n.review == ReviewState::Overridden {
                continue;
            }
            if blocking {
                assert_eq!((n.band, n.review), (Band::Low, ReviewState::Pending), "{n:?}");
            } else {
                assert_ne!(n.band, Band::Low, "{n:?}");
                if warning {
                    assert_eq!(n.band, Band::Medium, "{n:?}");
                }
            }
            if matches!(n.role, Role::Ignored | Role::Unknown) {
                assert_eq!(n.band, Band::Low, "ignorado/desconhecido nunca é alto: {n:?}");
            }
            if n.role == Role::MaterialGroup || n.role == Role::Collection {
                assert_ne!(n.band, Band::High, "{n:?}");
            }
            if n.role == Role::Material && n.band == Band::High {
                assert!(has(n, Reason::AttachedByBasename), "material alto só por nome-base único: {n:?}");
            }
            assert_eq!(n.confidence, n.band.value());
        }
        let pending = c.nodes.iter().filter(|n| n.review == ReviewState::Pending).count();
        assert_eq!(c.summary.pending, pending);
    }
}

// ---------------- estruturas irregulares ----------------

fn irregular() -> (Lib, Vec<String>) {
    let mut l = Lib::new("Outra Biblioteca");
    let r = l.root.clone();
    let mut ids = vec![];
    // padrões alternativos
    let c = l.folder(&r, "[07] Curso Eta");
    let m = l.folder(&c, "Módulo 1 - Começo");
    ids.push(l.video(&m, "Aula 01 - Boas-vindas.mp4")); // 0
    ids.push(l.video(&m, "Aula 02 - Instalação.mp4")); // 1
    let m = l.folder(&c, "Seção 2: Meio");
    ids.push(l.video(&m, "S01E02 - Episódio.mp4")); // 2
    // sem numeração
    let c = l.folder(&r, "Curso sem número");
    let m = l.folder(&c, "Fundamentos");
    ids.push(l.video(&m, "Visão panorâmica.mp4")); // 3
    ids.push(l.video(&m, "Conceitos básicos.mp4")); // 4
    // curso sem módulos
    let c = l.folder(&r, "08 - Curso Theta");
    ids.push(l.video(&c, "1 - Primeira.mp4")); // 5
    ids.push(l.video(&c, "2 - Segunda.mp4")); // 6
    // módulo aninhado + aula fora de módulo
    let c = l.folder(&r, "09 - Curso Iota");
    ids.push(l.video(&c, "0.1 - Abertura do curso.mp4")); // 7
    let m = l.folder(&c, "Mod 01 - Externo");
    let sub = l.folder(&m, "Mod 01 - Interno");
    ids.push(l.video(&sub, "1.1 - Aula aninhada.mp4")); // 8
    // prefixo da aula diferente do módulo
    let c = l.folder(&r, "10 - Curso Kappa");
    let m = l.folder(&c, "Mod 02 - Dois");
    ids.push(l.video(&m, "3.1 - Aula fora do lugar.mp4")); // 9
    // coleção: pasta sem número contendo cursos numerados com módulos
    let col = l.folder(&r, "Trilha de Estudos");
    let c = l.folder(&col, "01 - Curso Lambda");
    let m = l.folder(&c, "Mod 01 - Um");
    ids.push(l.video(&m, "1.1 - Aula da trilha.mp4")); // 10
    ids.push(col); // 11
    // pastas vazias e vídeo solto na raiz
    ids.push(l.folder(&r, "Pasta vazia")); // 12
    let c = l.folder(&r, "11 - Curso Mu");
    let m = l.folder(&c, "Mod 01 - Um");
    l.video(&m, "1.1 - Aula.mp4");
    ids.push(l.folder(&c, "Rascunhos")); // 13 vazia dentro do curso
    ids.push(l.video(&r, "video-solto.mp4")); // 14
    // numeração misturada no mesmo módulo
    let c = l.folder(&r, "12 - Curso Nu");
    let m = l.folder(&c, "Mod 01 - Misto");
    ids.push(l.video(&m, "1.1 - Comprovada.mp4")); // 15
    ids.push(l.video(&m, "1.2 - Comprovada.mp4")); // 16
    ids.push(l.video(&m, "Sem número.mp4")); // 17
    (l, ids)
}

#[test]
fn irregular_structures() {
    let (l, ids) = irregular();
    let c = l.run();
    let n = |i: usize| node(&c, &ids[i]);
    // alternativos → média, sem pendência
    for i in [0, 1, 2] {
        assert_eq!((n(i).role, n(i).band), (Role::Lesson, Band::Medium), "{:?}", n(i));
        assert!(has(n(i), Reason::PatternAlternative));
    }
    assert_eq!(n(0).title, "Boas-vindas");
    assert_eq!(n(2).number_path, Some(vec![1, 2]));
    // sem número → média, ordem natural
    assert!(has(n(3), Reason::UnnumberedNaturalOrder) && n(3).band == Band::Medium);
    let order = ordered_children(&c, n(3).parent_id.as_deref().unwrap());
    assert_eq!(order, ["Conceitos básicos", "Visão panorâmica"]);
    // curso sem módulos
    assert!(has(n(5), Reason::CourseWithoutModules) && n(5).role == Role::Lesson);
    // aula fora de módulo e módulo aninhado
    assert!(has(n(7), Reason::LessonOutsideModule));
    let interno = node(&c, n(8).parent_id.as_deref().unwrap());
    assert_eq!((interno.role, has(interno, Reason::NestedModule)), (Role::Module, true));
    // prefixo incompatível → pendente
    assert!(has(n(9), Reason::NumberPrefixMismatch) && n(9).review == ReviewState::Pending);
    // coleção
    assert_eq!(n(11).role, Role::Collection);
    let lambda = node(&c, n(10).course_id.as_deref().unwrap());
    assert_eq!((lambda.role, lambda.title.as_str(), lambda.parent_id.as_deref()), (Role::Course, "Curso Lambda", Some(ids[11].as_str())));
    // vazias e vídeo solto
    assert_eq!((n(12).role, has(n(12), Reason::EmptyFolder), n(12).hidden), (Role::Ignored, true, true));
    assert_eq!((n(13).role, has(n(13), Reason::EmptyFolder)), (Role::Ignored, true));
    assert_eq!((n(14).role, has(n(14), Reason::UnexpectedDepth)), (Role::Unknown, true));
    // numeração misturada: o formato minoritário recebe alerta
    assert!(!has(n(15), Reason::MixedNumberingInParent) && n(15).band == Band::High);
    assert!(has(n(17), Reason::MixedNumberingInParent) && n(17).band == Band::Medium);
    // nada descartado
    assert_eq!(c.nodes.len(), l.items.len());
}

// ---------------- materiais ----------------

// Os índices comentados ao lado de cada push documentam a fixture.
#[allow(clippy::vec_init_then_push)]
fn materials() -> (Lib, Vec<String>) {
    let mut l = Lib::new("Biblioteca com Materiais");
    let r = l.root.clone();
    let c = l.folder(&r, "01 - Curso Omicron");
    let m1 = l.folder(&c, "Mod 01 - Um");
    let m2 = l.folder(&c, "Mod 02 - Dois");
    let mut ids = vec![];
    ids.push(l.video(&m1, "1.2 - Boas-vindas ao planeta Xis.mp4")); // 0
    ids.push(l.file(&m1, "1.2 - Boas-vindas ao planeta Xis.pdf", "pdf")); // 1 nome-base
    ids.push(l.video(&m1, "1.3 - Laboratório imaginário.mp4")); // 2
    ids.push(l.file(&m1, "1.3 - slides.pdf", "pdf")); // 3 só número
    ids.push(l.video(&m1, "1.4 - Parte A.mp4")); // 4
    ids.push(l.video(&m1, "1.4 - Parte B.mp4")); // 5
    ids.push(l.file(&m1, "1.4 - notas.pdf", "pdf")); // 6 ambíguo
    ids.push(l.file(&m1, "resumo geral.pdf", "pdf")); // 7 nível do módulo
    ids.push(l.file(&m1, "1.2 - Boas-vindas ao planeta Xis.pt-BR.srt", "subtitle")); // 8 legenda
    ids.push(l.file(&m1, "2.1 - De outro módulo.pdf", "pdf")); // 9 não cruza pastas
    ids.push(l.video(&m2, "2.1 - De outro módulo.mp4")); // 10
    let mats = l.folder(&c, "Materiais"); // 11
    ids.push(mats.clone());
    ids.push(l.file(&mats, "apostila.pdf", "pdf")); // 12
    let extras = l.folder(&c, "Extras"); // 13 nome não reconhecido, sem vídeo
    ids.push(extras.clone());
    ids.push(l.file(&extras, "bonus.pdf", "pdf")); // 14
    ids.push(l.file(&m1, "dados.bin", "other")); // 15 desconhecido
    ids.push(l.file(&m1, "atalho", "shortcut")); // 16 atalho
    let ex = l.folder(&c, "Exercícios"); // 17 nome de materiais, mas com vídeo → módulo
    ids.push(ex.clone());
    ids.push(l.video(&ex, "Resolução comentada.mp4")); // 18
    ids.push(l.file(&m2, "Lista de exercícios.pdf", "pdf")); // 19 marcador
    (l, ids)
}

#[test]
fn materials_attach_safely() {
    let (l, ids) = materials();
    let c = l.run();
    let n = |i: usize| node(&c, &ids[i]);
    assert_eq!((n(1).role, n(1).attached_to.as_deref(), n(1).band), (Role::Material, Some(ids[0].as_str()), Band::High));
    assert_eq!(n(1).parent_id.as_deref(), Some(ids[0].as_str()), "anexo fica sob a aula");
    assert_eq!((n(3).attached_to.as_deref(), n(3).band), (Some(ids[2].as_str()), Band::Medium));
    assert!(has(n(3), Reason::AttachedByNumber));
    assert_eq!((n(6).attached_to.as_deref(), n(6).review), (None, ReviewState::Pending));
    assert!(has(n(6), Reason::AmbiguousAttachment));
    assert!(has(n(4), Reason::DuplicateNumberTiebreak));
    assert_eq!((n(7).attached_to.as_deref(), n(7).band), (None, Band::Medium));
    assert!(has(n(7), Reason::MaterialFolderLevel));
    assert_eq!((n(8).material_kind, n(8).attached_to.as_deref()), (Some(MaterialKind::Subtitle), Some(ids[0].as_str())));
    assert_eq!(n(9).attached_to, None, "não associa a aula de outra pasta");
    // grupo de materiais nunca é módulo
    assert_eq!((n(11).role, n(11).band), (Role::MaterialGroup, Band::Medium));
    assert!(has(n(11), Reason::MaterialsFolder));
    assert_eq!((n(12).role, n(12).parent_id.as_deref(), n(12).band), (Role::Material, Some(ids[11].as_str()), Band::Medium));
    assert_eq!(c.summary.modules, 3, "Mod 01, Mod 02 e a pasta com vídeo; 'Materiais' e 'Extras' não");
    // pasta não reconhecida sem vídeo → pendente
    assert_eq!((n(13).role, n(13).review), (Role::MaterialGroup, ReviewState::Pending));
    assert_eq!(n(14).review, ReviewState::Pending);
    // desconhecidos
    assert_eq!((n(15).role, has(n(15), Reason::UnknownExtension)), (Role::Unknown, true));
    assert_eq!((n(16).role, has(n(16), Reason::ShortcutNotFollowed)), (Role::Unknown, true));
    // pasta "Exercícios" com vídeo é módulo
    assert_eq!(n(17).role, Role::Module);
    assert_eq!(n(18).role, Role::Lesson);
    assert_eq!(n(19).tags, vec![Tag::Exercise]);
}

// ---------------- mudanças no Drive ----------------

#[test]
fn rename_and_move_keep_identity_without_duplicates() {
    let mut l = synthetic_library();
    let before = l.run();
    let lesson = before.nodes.iter().find(|n| n.title == "Boas-vindas ao planeta Xis").unwrap().drive_id.clone();
    let other_module = before.nodes.iter().find(|n| n.role == Role::Module && n.title == "Aprofundando").unwrap().drive_id.clone();
    let it = l.items.iter_mut().find(|i| i.drive_id == lesson).unwrap();
    it.name = "2.4 - Boas-vindas revisadas.mp4".into();
    it.parent_id = Some(other_module.clone());
    let after = l.run();
    assert_eq!(after.nodes.len(), before.nodes.len(), "sem duplicatas");
    let n = node(&after, &lesson);
    assert_eq!((n.title.as_str(), n.parent_id.as_deref(), n.band), ("Boas-vindas revisadas", Some(other_module.as_str()), Band::High));
    assert_eq!(ordered_children(&after, &other_module)[3], "Boas-vindas revisadas", "2.4 entra depois de 2.3");
}

// ---------------- correções manuais ----------------

#[test]
fn overrides_take_precedence_and_survive_reclassification() {
    let mut l = synthetic_library();
    let c = l.run();
    let aux = c.nodes.iter().find(|n| n.role == Role::Ignored).unwrap().drive_id.clone();
    let lesson = c.nodes.iter().find(|n| n.title == "Tópico 10").unwrap().drive_id.clone();
    let m1 = c.nodes.iter().find(|n| n.title == "Decolagem do Curso Alfa").unwrap().drive_id.clone();
    let ov = vec![
        Override { drive_id: lesson.clone(), field: OverrideField::Title("Tópico dez (corrigido)".into()) },
        Override { drive_id: lesson.clone(), field: OverrideField::Parent(m1.clone()) },
        Override { drive_id: lesson.clone(), field: OverrideField::Position(1) },
        Override { drive_id: aux.clone(), field: OverrideField::Hidden(false) },
        Override { drive_id: "nao-existe".into(), field: OverrideField::Title("x".into()) },
        Override { drive_id: m1.clone(), field: OverrideField::Parent(lesson.clone()) }, // módulo sob aula: incompatível
        Override { drive_id: aux.clone(), field: OverrideField::Role(Role::Lesson) }, // inválido p/ pasta
    ];
    let c = l.run_with(&ov);
    let n = node(&c, &lesson);
    assert_eq!((n.title.as_str(), n.parent_id.as_deref(), n.position), ("Tópico dez (corrigido)", Some(m1.as_str()), 1));
    assert_eq!((n.review, n.band), (ReviewState::Overridden, Band::High));
    assert!(has(n, Reason::OverrideApplied));
    assert_eq!(ordered_children(&c, &m1)[0], "Tópico dez (corrigido)");
    assert!(!node(&c, &aux).hidden);
    let outcome = |i: usize| &c.overrides.iter().find(|(o, _)| *o == ov[i]).unwrap().1;
    assert_eq!(*outcome(4), OverrideOutcome::Orphaned);
    assert!(matches!(outcome(5), OverrideOutcome::Rejected(_)), "módulo não pode ficar sob aula");
    assert!(matches!(outcome(6), OverrideOutcome::Rejected(_)), "papel inválido recusado");
    let orig = l.items.iter().find(|i| i.drive_id == lesson).unwrap();
    assert_eq!(orig.name, "2.10 - Tópico 10.mp4", "nome original intacto");

    // O item é renomeado no Drive: a correção continua valendo.
    l.items.iter_mut().find(|i| i.drive_id == lesson).unwrap().name = "2.10 - Outro nome.mp4".into();
    let c2 = l.run_with(&ov);
    assert_eq!(node(&c2, &lesson).title, "Tópico dez (corrigido)");
    // Removido do Drive: a correção vira órfã; ao voltar, é reaplicada.
    let saved = l.items.iter().position(|i| i.drive_id == lesson).unwrap();
    let removed = l.items.remove(saved);
    let c3 = l.run_with(&ov);
    assert_eq!(c3.overrides.iter().filter(|(o, r)| o.drive_id == lesson && *r == OverrideOutcome::Orphaned).count(), 3);
    l.items.push(removed);
    assert_eq!(node(&l.run_with(&ov), &lesson).title, "Tópico dez (corrigido)");
}

#[test]
fn role_override_reclassifies_subtree() {
    // Pasta sem padrão de curso marcada como ignorada pelo usuário → ignorada com toda a subárvore;
    // pasta ignorada marcada como curso → filhos passam a ser módulos/aulas.
    let mut l = Lib::new("Biblioteca");
    let r = l.root.clone();
    let odd = l.folder(&r, "Coisas");
    l.file(&odd, "notas.pdf", "pdf");
    let c = l.folder(&r, "01 - Curso Pi");
    let m = l.folder(&c, "Mod 01 - A");
    let v = l.video(&m, "1.1 - Aula.mp4");
    let ov = vec![
        Override { drive_id: c.clone(), field: OverrideField::Role(Role::Ignored) },
        Override { drive_id: odd.clone(), field: OverrideField::Role(Role::Course) },
    ];
    let out = l.run_with(&ov);
    assert_eq!(node(&out, &c).role, Role::Ignored);
    assert_eq!(node(&out, &c).review, ReviewState::Overridden);
    assert_ne!(node(&out, &v).role, Role::Lesson, "subárvore de pasta ignorada não vira aula");
    assert_eq!(node(&out, &odd).role, Role::Course);
    assert_eq!(out.summary.courses, 1);
}
