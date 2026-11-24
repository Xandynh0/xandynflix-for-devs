use estudos_store::{latest_version, Store, StoreError, MIGRATIONS};
use rusqlite::Connection;

fn tmp_db(name: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("estudos-store-{name}-{}", rand::random::<u32>()));
    std::fs::create_dir_all(&dir).unwrap();
    dir.join("app.db")
}

#[test]
fn fresh_db_reaches_latest_and_is_idempotent() {
    let path = tmp_db("fresh");
    let (s, r) = Store::open(&path).unwrap();
    assert_eq!((r.from_version, r.to_version), (0, latest_version()));
    assert!(r.backup.is_none(), "banco novo não precisa de backup");
    assert_eq!(s.schema_version().unwrap(), latest_version());
    drop(s);
    let (s, r) = Store::open(&path).unwrap();
    assert_eq!(r.from_version, latest_version());
    assert_eq!(s.schema_version().unwrap(), latest_version());
}

#[test]
fn settings_persist_across_reopen() {
    let path = tmp_db("settings");
    {
        let (s, _) = Store::open(&path).unwrap();
        s.set_setting("cache_limit_bytes", &2_147_483_648u64).unwrap();
        s.set_setting("account", &serde_json::json!({"name": "Fulano"})).unwrap();
        s.set_setting("cache_limit_bytes", &1_073_741_824u64).unwrap(); // upsert
    }
    let (s, _) = Store::open(&path).unwrap();
    assert_eq!(s.get_setting::<u64>("cache_limit_bytes").unwrap(), Some(1_073_741_824));
    assert_eq!(s.get_setting::<serde_json::Value>("account").unwrap().unwrap()["name"], "Fulano");
    assert_eq!(s.get_setting::<u64>("inexistente").unwrap(), None);
    s.delete_setting("account").unwrap();
    assert_eq!(s.get_setting::<serde_json::Value>("account").unwrap(), None);
    // tipo errado vira erro explícito, não pânico
    assert!(matches!(s.get_setting::<u64>("cache_limit_bytes").map(|_| ()), Ok(())));
    s.set_setting("cache_limit_bytes", &"texto").unwrap();
    assert!(matches!(s.get_setting::<u64>("cache_limit_bytes"), Err(StoreError::Value { .. })));
}

#[test]
fn refuses_newer_schema() {
    let path = tmp_db("newer");
    {
        let c = Connection::open(&path).unwrap();
        c.pragma_update(None, "user_version", latest_version() + 5).unwrap();
    }
    match Store::open(&path) {
        Err(StoreError::TooNew { found, .. }) => assert_eq!(found, latest_version() + 5),
        Err(other) => panic!("esperava TooNew, veio {other}"),
        Ok(_) => panic!("esperava TooNew, abriu normalmente"),
    }
}

fn with_extra(extra: &[(&'static str, &'static str)]) -> Vec<(&'static str, &'static str)> {
    MIGRATIONS.iter().copied().chain(extra.iter().copied()).collect()
}

#[test]
fn upgrade_creates_backup_and_keeps_data() {
    let path = tmp_db("upgrade");
    {
        let (s, _) = Store::open(&path).unwrap();
        s.set_setting("progresso_importante", &123).unwrap();
    }
    let v2 = with_extra(&[("nova_tabela", "CREATE TABLE exemplo (id INTEGER PRIMARY KEY);")]);
    let (s, r) = Store::open_with_migrations(&path, &v2).unwrap();
    assert_eq!((r.from_version, r.to_version), (latest_version(), latest_version() + 1));
    let backup = r.backup.expect("upgrade deve gerar backup");
    assert!(backup.exists());
    assert_eq!(s.get_setting::<i32>("progresso_importante").unwrap(), Some(123));
    // o backup é um banco válido na versão anterior, com os dados
    let (b, _) = Store::open(&backup).unwrap();
    assert_eq!(b.schema_version().unwrap(), latest_version());
    assert_eq!(b.get_setting::<i32>("progresso_importante").unwrap(), Some(123));
}

#[test]
fn failed_migration_rolls_back_atomically() {
    let path = tmp_db("rollback");
    drop(Store::open(&path).unwrap());
    let bad = with_extra(&[(
        "quebrada",
        "CREATE TABLE t2 (y INTEGER); INSERT INTO tabela_que_nao_existe VALUES (1);",
    )]);
    match Store::open_with_migrations(&path, &bad) {
        Err(StoreError::Migration { version, .. }) => assert_eq!(version, latest_version() + 1),
        Err(e) => panic!("erro inesperado: {e}"),
        Ok(_) => panic!("a migração quebrada deveria falhar"),
    }
    let c = Connection::open(&path).unwrap();
    let ver: u32 = c.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
    assert_eq!(ver, latest_version(), "versão não pode avançar");
    let t2: i64 = c.query_row("SELECT count(*) FROM sqlite_master WHERE name = 't2'", [], |r| r.get(0)).unwrap();
    assert_eq!(t2, 0, "t2 deveria ter sido desfeita pelo rollback");
    // o app atual continua abrindo normalmente
    assert!(Store::open(&path).is_ok());
}

#[test]
fn backup_is_consistent_copy() {
    let path = tmp_db("backup");
    let (s, _) = Store::open(&path).unwrap();
    s.set_setting("k", &42).unwrap();
    let dest = path.with_file_name("copia.db");
    s.backup_to(&dest).unwrap();
    let (copy, _) = Store::open(&dest).unwrap();
    assert_eq!(copy.get_setting::<i32>("k").unwrap(), Some(42));
}

#[test]
fn rejects_invalid_json_at_db_level() {
    let s = Store::open_in_memory().unwrap();
    // A CHECK(json_valid) protege contra gravações diretas malformadas.
    let path = tmp_db("check");
    let (_s2, _) = Store::open(&path).unwrap();
    drop(_s2);
    let c = Connection::open(&path).unwrap();
    assert!(c.execute("INSERT INTO settings (key, value) VALUES ('x', 'não é json')", []).is_err());
    drop(s);
}
