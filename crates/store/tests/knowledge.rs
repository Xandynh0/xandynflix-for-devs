//! Etapa 7: cursos indisponíveis (pastas sem vídeos) e trilha seguida. Fixtures fictícias.

use estudos_store::{CatalogItem, CommitRequest, Store, Trigger, UnavailableCourse, FOLLOWED_TRAIL_KEY};
use std::collections::HashMap;

fn item(id: &str, parent: Option<&str>, name: &str, kind: &str) -> CatalogItem {
    CatalogItem {
        drive_id: id.into(),
        parent_drive_id: parent.map(Into::into),
        name: name.into(),
        mime_type: if kind == "folder" { "application/vnd.google-apps.folder".into() } else { "video/mp4".into() },
        kind: kind.into(),
        size: if kind == "folder" { None } else { Some(1_000) },
        md5: None,
        modified_time: None,
        head_revision_id: None,
        extension: None,
        duration_ms: if kind == "video" { Some(60_000) } else { None },
        width: None,
        height: None,
        can_download: Some(true),
        shortcut_target_id: None,
    }
}

/// Raiz com 2 cursos completos, 2 cursos vazios (89 e 95), uma pasta auxiliar numerada sem
/// separador e uma pasta vazia DENTRO de um curso (não é curso indisponível).
fn library() -> Vec<CatalogItem> {
    vec![
        item("R", None, "Biblioteca de Testes", "folder"),
        item("C1", Some("R"), "01 - Curso Órion (4h)", "folder"),
        item("M11", Some("C1"), "Mod 01 - Partida", "folder"),
        item("V111", Some("M11"), "1.1 - Contagem regressiva.mp4", "video"),
        item("M12", Some("C1"), "Mod 02 - Vazio", "folder"),
        item("C2", Some("R"), "02 - Curso Vega", "folder"),
        item("V21", Some("C2"), "1 - Pouso.mp4", "video"),
        item("E89", Some("R"), "89 - Curso Sem Vídeos", "folder"),
        item("E95", Some("R"), "95 - Outro Curso Vazio", "folder"),
        item("E95M", Some("E95"), "Mod 01 - Também vazio", "folder"),
        item("AUX", Some("R"), "50 cursos", "folder"),
        CatalogItem { mime_type: "text/plain".into(), ..item("TXT", Some("AUX"), "anotacoes.txt", "text") },
    ]
}

fn setup() -> (Store, i64) {
    let s = Store::open_in_memory().unwrap();
    let root = s.set_active_root("R", "Biblioteca de Testes").unwrap();
    let run = s.begin_run(root.id, "incremental").unwrap();
    let items: HashMap<String, CatalogItem> = library().into_iter().map(|i| (i.drive_id.clone(), i)).collect();
    s.commit_sync(
        &CommitRequest { root_id: root.id, run_id: run, effective_mode: "incremental", new_token: "t1", changes_seen: 0, requests: 1, note: None, root_name: "Biblioteca de Testes" },
        &items,
    )
    .unwrap();
    s.classify_root(root.id, Trigger::AfterSync, Some(run)).unwrap();
    (s, root.id)
}

#[test]
fn lista_so_os_numeros_dos_cursos_sem_videos_na_raiz() {
    let (s, root) = setup();
    let un = s.catalog_unavailable(root).unwrap();
    assert_eq!(un, vec![UnavailableCourse { number: "89".into() }, UnavailableCourse { number: "95".into() }]);
    // os visíveis continuam no catálogo e não aparecem como indisponíveis
    let visible: Vec<_> = s.catalog_courses(root).unwrap().into_iter().map(|c| c.number).collect();
    assert_eq!(visible, vec![Some("1".to_string()), Some("2".to_string())]);
}

#[test]
fn seguir_trocar_e_deixar_de_seguir_sem_tocar_no_progresso() {
    let (s, root) = setup();
    let before = s.progress_overview(root).unwrap();
    assert_eq!(s.followed_trail().unwrap(), None);
    assert_eq!(s.set_followed_trail(Some("ux-design")).unwrap(), Some("ux-design".into()));
    assert_eq!(s.followed_trail().unwrap(), Some("ux-design".into()));
    // trocar substitui (só existe uma trilha atual)
    s.set_followed_trail(Some("banco-de-dados")).unwrap();
    assert_eq!(s.followed_trail().unwrap(), Some("banco-de-dados".into()));
    // slug inválido é recusado e não altera a escolha
    assert!(s.set_followed_trail(Some("Banco de Dados")).is_err());
    assert_eq!(s.followed_trail().unwrap(), Some("banco-de-dados".into()));
    // deixar de seguir
    assert_eq!(s.set_followed_trail(None).unwrap(), None);
    assert_eq!(s.followed_trail().unwrap(), None);
    assert_eq!(s.get_setting::<String>(FOLLOWED_TRAIL_KEY).unwrap(), None);
    // valor malformado gravado por fora é ignorado
    s.set_setting(FOLLOWED_TRAIL_KEY, &"../x").unwrap();
    assert_eq!(s.followed_trail().unwrap(), None);
    assert_eq!(s.progress_overview(root).unwrap(), before, "progresso idêntico");
}
