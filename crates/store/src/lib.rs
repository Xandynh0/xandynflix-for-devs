//! Persistência local em SQLite.
//!
//! - Versionamento de schema por `PRAGMA user_version` + tabela `schema_migrations`.
//! - Cada migração roda numa transação: falhou, nada muda.
//! - Antes de migrar um banco existente, é feito backup consistente (API de backup
//!   do SQLite) ao lado do arquivo: `<nome>.bak-v<versão>`.
//! - Banco de versão mais nova que o app é recusado (protege contra downgrade).
//! - WAL + synchronous=NORMAL: durável a quedas do app, rápido para gravações frequentes
//!   (progresso de vídeo nas próximas etapas).

use rusqlite::{params, Connection, OptionalExtension};
use serde::de::DeserializeOwned;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

/// Migrações em ordem. Nunca editar/remover uma entrada já distribuída: só acrescentar.
pub const MIGRATIONS: &[(&str, &str)] = &[
    ("init", include_str!("migrations/0001_init.sql")),
    ("catalog", include_str!("migrations/0002_catalog.sql")),
    ("classification", include_str!("migrations/0003_classification.sql")),
    ("progress", include_str!("migrations/0004_progress.sql")),
];

pub mod catalog;
pub use catalog::{CatalogItem, CommitRequest, CommitStats, FolderSummary, Root, SyncRun, SyncState, Totals};

pub mod catalog_view;
pub use catalog_view::{
    pending_category, CourseCard, CourseDetail, DriveEntry, DriveListing, LessonView, MaterialGroupView, MaterialView, ModuleView,
    PendingItem, PENDING_CATEGORIES,
};

pub mod knowledge;
pub use knowledge::{UnavailableCourse, FOLLOWED_TRAIL_KEY};

pub mod player_view;
pub use player_view::{LessonContext, LessonRef, ModuleRef, PlayableMedia};

pub mod study_time;

pub mod gamification;

pub mod progress;
pub use progress::{AchievementState, CourseProgress, CourseSummary, DayStat, GameEvent, LastWatched, LessonProgress, PulseInput, PulseOutcome, StudyRaw, StudyStats};

pub mod classification;
pub use classification::{CatalogNodeRow, ClassificationOutcome, ClassificationRun, Staleness, Trigger};

pub fn latest_version() -> u32 {
    MIGRATIONS.len() as u32
}

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("banco de dados: {0}")]
    Sql(#[from] rusqlite::Error),
    #[error("o banco está na versão {found}, mais nova que a suportada por este app ({supported})")]
    TooNew { found: u32, supported: u32 },
    #[error("falha na migração {version} ({name}): {source}")]
    Migration { version: u32, name: String, source: rusqlite::Error },
    #[error("verificação de integridade falhou: {0}")]
    Corrupt(String),
    #[error("valor inválido para '{key}': {source}")]
    Value { key: String, source: serde_json::Error },
    #[error("E/S: {0}")]
    Io(#[from] std::io::Error),
    /// Pedido inconsistente vindo da interface (ex.: aula fora do curso, sessão de outra aula).
    #[error("{0}")]
    Invalid(String),
}

pub type Result<T> = std::result::Result<T, StoreError>;

#[derive(Debug, Clone, serde::Serialize)]
pub struct OpenReport {
    pub path: PathBuf,
    pub from_version: u32,
    pub to_version: u32,
    pub backup: Option<PathBuf>,
}

pub struct Store {
    conn: Mutex<Connection>,
    path: PathBuf,
    /// Serializa classificações (uma por vez), sem bloquear leituras/escritas comuns.
    pub(crate) classify_lock: Mutex<()>,
}

impl Store {
    /// Abre (criando se preciso), verifica integridade e aplica migrações pendentes.
    pub fn open(path: impl AsRef<Path>) -> Result<(Self, OpenReport)> {
        Self::open_with_migrations(path, MIGRATIONS)
    }

    /// Igual a `open`, com lista de migrações explícita (usado nos testes de upgrade).
    #[doc(hidden)]
    pub fn open_with_migrations(path: impl AsRef<Path>, migrations: &[(&str, &str)]) -> Result<(Self, OpenReport)> {
        let path = path.as_ref().to_path_buf();
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let mut conn = Connection::open(&path)?;
        configure(&conn)?;
        let check: String = conn.query_row("PRAGMA quick_check", [], |r| r.get(0))?;
        if check != "ok" {
            return Err(StoreError::Corrupt(check));
        }
        let report = migrate(&mut conn, &path, migrations)?;
        Ok((Self { conn: Mutex::new(conn), path, classify_lock: Mutex::new(()) }, report))
    }

    /// Banco em memória (testes).
    pub fn open_in_memory() -> Result<Self> {
        let mut conn = Connection::open_in_memory()?;
        configure(&conn)?;
        migrate(&mut conn, Path::new(":memory:"), MIGRATIONS)?;
        Ok(Self { conn: Mutex::new(conn), path: PathBuf::from(":memory:"), classify_lock: Mutex::new(()) })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub(crate) fn conn(&self) -> MutexGuard<'_, Connection> {
        // Um painel que entrou em pânico segurando o lock não deve derrubar o app.
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn schema_version(&self) -> Result<u32> {
        Ok(self.conn().query_row("PRAGMA user_version", [], |r| r.get(0))?)
    }

    pub fn get_setting<T: DeserializeOwned>(&self, key: &str) -> Result<Option<T>> {
        let raw: Option<String> = self
            .conn()
            .query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get(0))
            .optional()?;
        raw.map(|s| serde_json::from_str(&s).map_err(|e| StoreError::Value { key: key.into(), source: e }))
            .transpose()
    }

    pub fn set_setting<T: Serialize>(&self, key: &str, value: &T) -> Result<()> {
        let json = serde_json::to_string(value).map_err(|e| StoreError::Value { key: key.into(), source: e })?;
        self.conn().execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value,
               updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
            params![key, json],
        )?;
        Ok(())
    }

    pub fn delete_setting(&self, key: &str) -> Result<()> {
        self.conn().execute("DELETE FROM settings WHERE key = ?1", [key])?;
        Ok(())
    }

    /// Cópia consistente do banco (mesmo com o app em uso).
    pub fn backup_to(&self, dest: impl AsRef<Path>) -> Result<()> {
        let conn = self.conn();
        backup_conn(&conn, dest.as_ref())
    }
}

fn configure(conn: &Connection) -> Result<()> {
    conn.busy_timeout(Duration::from_secs(5))?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    // Em memória o journal_mode fica "memory"; não é erro.
    let _: String = conn.query_row("PRAGMA journal_mode = WAL", [], |r| r.get(0))?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    Ok(())
}

fn backup_conn(conn: &Connection, dest: &Path) -> Result<()> {
    let mut out = Connection::open(dest)?;
    let b = rusqlite::backup::Backup::new(conn, &mut out)?;
    b.run_to_completion(256, Duration::from_millis(0), None)?;
    Ok(())
}

fn migrate(conn: &mut Connection, path: &Path, migrations: &[(&str, &str)]) -> Result<OpenReport> {
    let current: u32 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    let latest = migrations.len() as u32;
    if current > latest {
        return Err(StoreError::TooNew { found: current, supported: latest });
    }
    let mut backup = None;
    if current > 0 && current < latest && path != Path::new(":memory:") {
        let b = path.with_extension(format!("bak-v{current}"));
        backup_conn(conn, &b)?;
        tracing::info!("backup antes da migração: {}", b.display());
        backup = Some(b);
    }
    for (i, (name, sql)) in migrations.iter().enumerate().skip(current as usize) {
        let version = i as u32 + 1;
        let tx = conn.transaction()?;
        let apply = (|| -> rusqlite::Result<()> {
            tx.execute_batch(sql)?;
            tx.execute("INSERT INTO schema_migrations (version, name) VALUES (?1, ?2)", params![version, name])?;
            tx.pragma_update(None, "user_version", version)?;
            Ok(())
        })();
        match apply {
            Ok(()) => tx.commit()?,
            Err(e) => {
                // drop(tx) faz rollback
                return Err(StoreError::Migration { version, name: name.to_string(), source: e });
            }
        }
        tracing::info!("migração {version} ({name}) aplicada");
    }
    Ok(OpenReport { path: path.to_path_buf(), from_version: current, to_version: latest, backup })
}
