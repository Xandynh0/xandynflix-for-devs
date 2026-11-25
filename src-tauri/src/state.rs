//! Estado global do backend: banco, cache, sessão Google e proxy de streaming.

use crate::error::{CmdError, CmdResult};
use estudos_core::cache::BlockCache;
use estudos_core::drive::DriveClient;
use estudos_core::proxy::{MediaInfo, MediaResolver, ProxyConfig, ProxyHandle};
use estudos_core::{auth, paths, proxy};
use estudos_store::{OpenReport, PlayableMedia, Store};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

/// Limites em GB decimais (10⁹), como a interface exibe.
pub const DEFAULT_CACHE_LIMIT: u64 = 2_000_000_000;
pub const MAX_CACHE_LIMIT: u64 = 500_000_000_000;

pub mod keys {
    pub const CACHE_LIMIT: &str = "cache_limit_bytes";
    pub const ACCOUNT: &str = "account";
    pub const PLAYER_PREFS: &str = "player_prefs";
}

/// Lista de permissão do proxy a partir do banco: só aulas visíveis da biblioteca ATIVA.
/// Reconstruída quando a raiz ativa, a última sincronização ou a última classificação mudam
/// (verificado a cada consulta; custo: uma consulta indexada).
pub struct LibraryResolver {
    store: Arc<Store>,
    snapshot: std::sync::Mutex<Option<(Generation, Lessons)>>,
}

/// (raiz ativa, última sincronização concluída, última classificação concluída).
type Generation = (i64, Option<i64>, Option<i64>);
type Lessons = Arc<HashMap<String, PlayableMedia>>;

impl LibraryResolver {
    pub fn new(store: Arc<Store>) -> Self {
        Self { store, snapshot: std::sync::Mutex::new(None) }
    }

    /// Aulas permitidas agora (vazio sem biblioteca ativa).
    pub fn lessons(&self) -> anyhow::Result<Lessons> {
        let Some(root) = self.store.active_root()? else { return Ok(Arc::new(HashMap::new())) };
        let (sync, class) = self.store.catalog_generation(root.id)?;
        let generation = (root.id, sync, class);
        if let Some((g, m)) = self.snapshot.lock().unwrap().as_ref() {
            if *g == generation {
                return Ok(m.clone());
            }
        }
        let m = Arc::new(self.store.playable_lessons(root.id)?);
        *self.snapshot.lock().unwrap() = Some((generation, m.clone()));
        Ok(m)
    }

    pub fn lesson(&self, id: &str) -> anyhow::Result<Option<PlayableMedia>> {
        Ok(self.lessons()?.get(id).cloned())
    }
}

impl MediaResolver for LibraryResolver {
    fn resolve(&self, file_id: &str) -> anyhow::Result<Option<MediaInfo>> {
        Ok(self.lesson(file_id)?.map(|m| MediaInfo {
            size: m.size.and_then(|s| u64::try_from(s).ok()),
            md5: m.md5,
            head_revision_id: m.head_revision_id,
            extension: m.extension,
            mime_type: m.mime_type,
        }))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub name: Option<String>,
    pub email: Option<String>,
}

pub struct Session {
    pub drive: DriveClient,
    pub proxy: ProxyHandle,
    pub account: Account,
    pub offline: bool,
}

/// O que a interface sabe sobre a autenticação. Sem tokens.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum AuthStatus {
    /// Falta o arquivo do cliente OAuth (client_secret.json).
    NeedsClientConfig,
    SignedOut { notice: Option<String> },
    SignedIn { account: Account, offline: bool },
}

/// Sincronização em andamento (no máximo uma).
pub struct RunningSync {
    pub cancel: tokio_util::sync::CancellationToken,
    pub progress: tokio::sync::watch::Receiver<estudos_sync::Progress>,
}

pub struct AppState {
    pub store: Arc<Store>,
    pub cache: Arc<BlockCache>,
    pub resolver: Arc<LibraryResolver>,
    pub db_report: OpenReport,
    pub session: tokio::sync::Mutex<Option<Session>>,
    pub login_cancel: std::sync::Mutex<Option<tokio::sync::oneshot::Sender<()>>>,
    /// Serializa tentativas de conexão (a interface pode pedir o status em paralelo).
    pub connect_lock: tokio::sync::Mutex<()>,
    pub sync: tokio::sync::Mutex<Option<RunningSync>>,
}

impl AppState {
    pub fn init() -> anyhow::Result<Self> {
        let db_path = paths::data_dir().join("xandynflix.db");
        let (store, db_report) = Store::open(&db_path)?;
        let interrupted = store.mark_interrupted_runs()?;
        if interrupted > 0 {
            tracing::warn!("{interrupted} sincronização(ões) interrompida(s) marcada(s)");
        }
        let interrupted = store.mark_interrupted_classifications()?;
        if interrupted > 0 {
            tracing::warn!("{interrupted} classificação(ões) interrompida(s) marcada(s); será feita nova tentativa");
        }
        let limit = store.get_setting::<u64>(keys::CACHE_LIMIT)?.unwrap_or(DEFAULT_CACHE_LIMIT);
        let cache = BlockCache::open(paths::cache_dir(), limit)?;
        let store = Arc::new(store);
        Ok(Self {
            resolver: Arc::new(LibraryResolver::new(store.clone())),
            store,
            cache: Arc::new(cache),
            db_report,
            session: tokio::sync::Mutex::new(None),
            login_cancel: std::sync::Mutex::new(None),
            connect_lock: tokio::sync::Mutex::new(()),
            sync: tokio::sync::Mutex::new(None),
        })
    }

    pub fn has_client_config(&self) -> bool {
        auth::ClientConfig::load(&paths::client_secret_path()).is_ok()
    }

    pub fn cached_account(&self) -> Option<Account> {
        self.store.get_setting::<Account>(keys::ACCOUNT).ok().flatten()
    }

    /// Calcula o status sem efeitos colaterais além de (re)conectar a sessão
    /// quando existe credencial salva e ainda não há sessão.
    pub async fn status(&self) -> AuthStatus {
        if let Some(s) = self.session.lock().await.as_ref() {
            return AuthStatus::SignedIn { account: s.account.clone(), offline: s.offline };
        }
        if !self.has_client_config() {
            return AuthStatus::NeedsClientConfig;
        }
        let _guard = self.connect_lock.lock().await;
        // Outra chamada pode ter conectado enquanto esperávamos.
        if let Some(s) = self.session.lock().await.as_ref() {
            return AuthStatus::SignedIn { account: s.account.clone(), offline: s.offline };
        }
        match auth::stored_refresh_token() {
            Ok(Some(_)) => match self.connect().await {
                Ok(st) => st,
                Err(e) => AuthStatus::SignedOut { notice: Some(e.message) },
            },
            Ok(None) => AuthStatus::SignedOut { notice: None },
            Err(e) => AuthStatus::SignedOut { notice: Some(format!("Não foi possível ler o cofre de credenciais do Windows: {e}")) },
        }
    }

    /// Cria a sessão a partir da credencial salva: identifica a conta e sobe o proxy.
    /// Sem internet, entra em modo offline com a última conta conhecida.
    pub async fn connect(&self) -> CmdResult<AuthStatus> {
        let client = auth::ClientConfig::load(&paths::client_secret_path())
            .map_err(|e| CmdError::new("client_config", format!("{e:#}")))?;
        let tokens = auth::TokenProvider::from_keyring(client)
            .map_err(|e| CmdError::new("signed_out", format!("{e:#}")))?;
        let drive = DriveClient::new(tokens);

        let (account, offline) = match tokio::time::timeout(Duration::from_secs(15), drive.about_user()).await {
            Ok(Ok(u)) => {
                let acc = Account { name: u.display_name, email: u.email_address };
                self.store.set_setting(keys::ACCOUNT, &acc)?;
                (acc, false)
            }
            Ok(Err(e)) => {
                let msg = format!("{e:#}");
                if msg.contains("faça login novamente") || msg.contains("invalid_grant") {
                    // Autorização revogada/expirada: limpa e pede novo login.
                    let _ = auth::logout();
                    return Err(CmdError::new("signed_out", "Sua autorização do Google expirou ou foi revogada. Conecte novamente."));
                }
                if msg.contains("403") || msg.contains("insufficient") {
                    return Err(CmdError::new("permission", "A conta não concedeu acesso de leitura ao Drive. Conecte novamente e marque a permissão solicitada."));
                }
                tracing::warn!("sem conexão com o Google: {msg}");
                (self.cached_account().unwrap_or(Account { name: None, email: None }), true)
            }
            Err(_) => (self.cached_account().unwrap_or(Account { name: None, email: None }), true),
        };

        // Proxy restrito às aulas da biblioteca ativa; sem conexão, serve só o cache.
        let config = ProxyConfig { resolver: Some(self.resolver.clone()), offline, diagnostics: false };
        let proxy = proxy::start_with(drive.clone(), self.cache.clone(), config).await?;
        let status = AuthStatus::SignedIn { account: account.clone(), offline };
        let mut guard = self.session.lock().await;
        if let Some(old) = guard.take() {
            old.proxy.stop();
        }
        *guard = Some(Session { drive, proxy, account, offline });
        Ok(status)
    }

    /// Classifica a raiz localmente (sem rede) numa thread de bloqueio. Nunca propaga erro:
    /// uma falha fica registrada em `classification_runs` e o catálogo anterior permanece.
    pub async fn classify(
        store: Arc<Store>,
        root_id: i64,
        trigger: estudos_store::Trigger,
        sync_run_id: Option<i64>,
    ) -> Option<estudos_store::ClassificationOutcome> {
        let joined = tokio::task::spawn_blocking(move || store.classify_root(root_id, trigger, sync_run_id)).await;
        match joined {
            Ok(Ok(o)) => Some(o),
            Ok(Err(e)) => {
                tracing::warn!("classificação ({}) não concluída; o catálogo anterior foi mantido: {e}", trigger.as_str());
                None
            }
            Err(e) => {
                tracing::error!("classificação ({}) abortada: {e}", trigger.as_str());
                None
            }
        }
    }

    /// Na abertura: se o catálogo da raiz ativa estiver desatualizado (sincronização mais nova,
    /// regras novas, correções alteradas ou execução interrompida), reclassifica localmente.
    pub async fn classify_if_stale(store: Arc<Store>) {
        let root = match store.active_root() {
            Ok(Some(r)) => r,
            Ok(None) => return,
            Err(e) => {
                tracing::warn!("não foi possível ler a raiz ativa para verificar a classificação: {e}");
                return;
            }
        };
        match store.classification_staleness(root.id) {
            Ok(s) if s.needs_run() => {
                tracing::info!("catálogo desatualizado ({s:?}); reclassificando");
                Self::classify(store, root.id, estudos_store::Trigger::Startup, None).await;
            }
            Ok(_) => {}
            Err(e) => tracing::warn!("não foi possível verificar o estado da classificação: {e}"),
        }
    }

    /// Cancela a sincronização em andamento (se houver) e espera ela encerrar.
    pub async fn cancel_sync_and_wait(&self) {
        if let Some(r) = self.sync.lock().await.as_ref() {
            r.cancel.cancel();
        }
        for _ in 0..100 {
            if self.sync.lock().await.is_none() {
                return;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }

    pub async fn disconnect(&self) {
        if let Some(s) = self.session.lock().await.take() {
            s.proxy.stop();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// Contrato com `src/lib/ipc.ts` (tipo AuthStatus): mudar aqui exige mudar lá.
    #[test]
    fn auth_status_json_contract() {
        assert_eq!(serde_json::to_value(AuthStatus::NeedsClientConfig).unwrap(), json!({"state": "needs_client_config"}));
        assert_eq!(
            serde_json::to_value(AuthStatus::SignedOut { notice: None }).unwrap(),
            json!({"state": "signed_out", "notice": null})
        );
        let acc = Account { name: Some("Ana".into()), email: Some("a@b.c".into()) };
        assert_eq!(
            serde_json::to_value(AuthStatus::SignedIn { account: acc, offline: true }).unwrap(),
            json!({"state": "signed_in", "account": {"name": "Ana", "email": "a@b.c"}, "offline": true})
        );
    }

    /// A lista de permissão segue a biblioteca ATIVA e só contém aulas.
    #[test]
    fn library_resolver_allows_only_lessons_of_active_root() {
        use estudos_store::{CatalogItem, CommitRequest, Trigger};
        use std::collections::HashMap;
        let item = |id: &str, parent: Option<&str>, name: &str, video: bool| CatalogItem {
            drive_id: id.into(),
            parent_drive_id: parent.map(Into::into),
            name: name.into(),
            mime_type: if video { "video/mp4" } else { "application/vnd.google-apps.folder" }.into(),
            kind: if video { "video" } else { "folder" }.into(),
            size: video.then_some(10),
            md5: video.then(|| "m".into()),
            modified_time: None,
            head_revision_id: video.then(|| "r".into()),
            extension: video.then(|| "mp4".into()),
            duration_ms: None,
            width: None,
            height: None,
            can_download: Some(true),
            shortcut_target_id: None,
        };
        let store = Arc::new(Store::open_in_memory().unwrap());
        let root = store.set_active_root("R", "Acervo").unwrap();
        let run = store.begin_run(root.id, "full").unwrap();
        let items: HashMap<String, CatalogItem> = [
            item("R", None, "Acervo", false),
            item("C", Some("R"), "01 - Curso Fictício", false),
            item("M", Some("C"), "Mod 01 - Um", false),
            item("V", Some("M"), "1.1 - Aula fictícia.mp4", true),
        ]
        .into_iter()
        .map(|i| (i.drive_id.clone(), i))
        .collect();
        store
            .commit_sync(&CommitRequest { root_id: root.id, run_id: run, effective_mode: "full", new_token: "t", changes_seen: 0, requests: 1, note: None, root_name: "Acervo" }, &items)
            .unwrap();
        store.classify_root(root.id, Trigger::AfterSync, Some(run)).unwrap();
        let r = LibraryResolver::new(store.clone());
        let info = r.resolve("V").unwrap().unwrap();
        assert_eq!((info.size, info.head_revision_id.as_deref()), (Some(10), Some("r")));
        assert!(r.resolve("M").unwrap().is_none(), "módulo não é aula");
        assert!(r.resolve("desconhecido").unwrap().is_none());
        // troca de biblioteca: a aula da raiz anterior deixa de ser permitida na hora
        store.set_active_root("R2", "Outro").unwrap();
        assert!(r.resolve("V").unwrap().is_none());
    }

    #[test]
    fn account_roundtrips_through_store() {
        let store = Store::open_in_memory().unwrap();
        let acc = Account { name: Some("Ana".into()), email: None };
        store.set_setting(keys::ACCOUNT, &acc).unwrap();
        assert_eq!(store.get_setting::<Account>(keys::ACCOUNT).unwrap(), Some(acc));
    }
}
