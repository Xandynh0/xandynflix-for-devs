//! Construtor de bibliotecas fictícias (nenhum nome real). IDs determinísticos.
#![allow(dead_code)]

use estudos_catalog::{classify, Classification, Item, Node, Override};

pub struct Lib {
    pub items: Vec<Item>,
    pub root: String,
    n: u32,
}

impl Lib {
    pub fn new(root_name: &str) -> Self {
        let mut l = Lib { items: vec![], root: String::new(), n: 0 };
        l.root = l.push(None, root_name, "folder", "application/vnd.google-apps.folder", None, None);
        l
    }

    fn push(&mut self, parent: Option<&str>, name: &str, kind: &str, mime: &str, size: Option<i64>, dur: Option<i64>) -> String {
        self.n += 1;
        let id = format!("id{:04}", self.n);
        self.items.push(Item {
            drive_id: id.clone(),
            parent_id: parent.map(str::to_string),
            name: name.to_string(),
            mime_type: mime.to_string(),
            kind: kind.to_string(),
            size,
            duration_ms: dur,
        });
        id
    }

    pub fn folder(&mut self, parent: &str, name: &str) -> String {
        self.push(Some(parent), name, "folder", "application/vnd.google-apps.folder", None, None)
    }
    pub fn video(&mut self, parent: &str, name: &str) -> String {
        self.push(Some(parent), name, "video", "video/mp4", Some(10_000_000), Some(480_000))
    }
    pub fn file(&mut self, parent: &str, name: &str, kind: &str) -> String {
        let mime = match kind {
            "pdf" => "application/pdf",
            "subtitle" => "application/x-subrip",
            "text" => "text/plain",
            "shortcut" => "application/vnd.google-apps.shortcut",
            _ => "application/octet-stream",
        };
        self.push(Some(parent), name, kind, mime, Some(1000), None)
    }
    pub fn run(&self) -> Classification {
        classify(&self.root, &self.items, &[])
    }
    pub fn run_with(&self, ov: &[Override]) -> Classification {
        classify(&self.root, &self.items, ov)
    }
}

pub fn node<'a>(c: &'a Classification, id: &str) -> &'a Node {
    c.nodes.iter().find(|n| n.drive_id == id).unwrap_or_else(|| panic!("nó {id} ausente"))
}

/// Filhos lógicos de `parent` na ordem de `position`.
pub fn ordered_children(c: &Classification, parent: &str) -> Vec<String> {
    let mut v: Vec<&Node> = c.nodes.iter().filter(|n| n.parent_id.as_deref() == Some(parent)).collect();
    v.sort_by_key(|n| n.position);
    v.into_iter().map(|n| n.title.clone()).collect()
}

/// Biblioteca sintética no MESMO FORMATO da biblioteca real (padrões comprovados),
/// com nomes fictícios: deve sair 100% alta em cursos, módulos e aulas.
pub fn synthetic_library() -> Lib {
    let mut l = Lib::new("Biblioteca Fictícia");
    let r = l.root.clone();

    // "NN - Título (Nh)" + "Mod MM - Título" + "M.A - Título": lacunas, começa em 2, 1.10 vs 1.2
    let c1 = l.folder(&r, "01 - Curso Alfa de Testes (10h)");
    let m1 = l.folder(&c1, "Mod 01 - Decolagem do Curso Alfa");
    for n in ["1.2 - Boas-vindas ao planeta Xis.mp4", "1.3 - Montando o laboratório imaginário.mp4", "1.5 - Fechamento fictício.mp4"] {
        l.video(&m1, n);
    }
    let m2 = l.folder(&c1, "Mod 02 - Aprofundando");
    for a in [1, 2, 3, 10, 11, 12] {
        l.video(&m2, &format!("2.{a} - Tópico {a}.mp4"));
    }

    // "NN - Título" + "Mod CC.MM - Título" + "CC.MM.AA - Título", com Desafio/Projeto
    let c2 = l.folder(&r, "02 - Curso Beta");
    let m = l.folder(&c2, "Mod 02.01 - Ponto de partida");
    l.video(&m, "02.01.01 - Visão geral.mp4");
    l.video(&m, "02.01.03 - Primeiro exemplo.mp4");
    let m = l.folder(&c2, "Mod 02.02 - Prática");
    l.video(&m, "02.02.01 - Desafio: montar uma calculadora.mp4");
    l.video(&m, "02.02.02 - Projeto da nave fictícia - parte 1.mp4");

    // Acentos decompostos (NFD) nos nomes originais
    let c3 = l.folder(&r, "03 - Curso Gama (8h)");
    let m = l.folder(&c3, "Mod 01 - Corac\u{0327}a\u{0303}o da questa\u{0303}o");
    l.video(&m, "1.1 - Lic\u{0327}o\u{0303}es do Curso Gama.mp4");
    l.video(&m, "1.2 - Sessa\u{0303}o extra do Curso Gama.mp4");

    // Números de curso repetidos (desempate determinístico)
    for title in ["04 - Curso Delta", "04 - Curso Épsilon"] {
        let c = l.folder(&r, title);
        let m = l.folder(&c, "Mod 01 - Base");
        l.video(&m, "1.1 - Aula única.mp4");
    }

    // Nome longo, possivelmente truncado na origem
    let long = format!("05 - Curso Zeta com um nome muito comprido que foi cortado no fim {}", "de propósito");
    let c6 = l.folder(&r, &long);
    let m = l.folder(&c6, "Mod 01 - Início");
    l.video(&m, "1.1 - Abertura.mp4");
    l.video(&m, "1.2 - Despedida do Curso Zeta.mp4");

    // Pasta auxiliar sem vídeos (deve ficar oculta e pendente)
    let aux = l.folder(&r, "50 lista auxiliar");
    l.file(&aux, "lista.txt", "text");
    l
}
