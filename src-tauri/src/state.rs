//! Estado global do backend: banco, cache, sessão Google e proxy de streaming.

use crate::error::{CmdError, CmdResult};
use estudos_core::cache::BlockCache;
use estudos_core::drive::DriveClient;
use estudos_core::proxy::ProxyHandle;
use estudos_core::{auth, paths, proxy};
use estudos_store::{OpenReport, Store};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use std::time::Duration;

/// Limites em GB decimais (10⁹), como a interface exibe.
pub const DEFAULT_CACHE_LIMIT: u64 = 2_000_000_000;
pub const MAX_CACHE_LIMIT: u64 = 500_000_000_000;

pub mod keys {
    pub const CACHE_LIMIT: &str = "cache_limit_bytes";
    pub const ACCOUNT: &str = "account";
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
        Ok(Self {
            store: Arc::new(store),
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

        let proxy = proxy::start(drive.clone(), self.cache.clone()).await?;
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

    #[test]
    fn account_roundtrips_through_store() {
        let store = Store::open_in_memory().unwrap();
        let acc = Account { name: Some("Ana".into()), email: None };
        store.set_setting(keys::ACCOUNT, &acc).unwrap();
        assert_eq!(store.get_setting::<Account>(keys::ACCOUNT).unwrap(), Some(acc));
    }
}
