//! Player (Etapa 4.1): contexto da aula, abertura segura do vídeo, diagnóstico de falhas,
//! trechos em cache e preferências de reprodução. Nenhum comando grava progresso, e nenhum
//! devolve tokens. A URL devolvida por `player_source` contém só a chave local da sessão do
//! proxy (127.0.0.1) — nunca é registrada em logs.

use crate::error::{CmdError, CmdResult};
use crate::state::{keys, AppState};
use estudos_core::proxy::{FailureKind, RetryHint};
use estudos_store::LessonContext;
use serde::{Deserialize, Serialize};
use tauri::State;

fn root_id(state: &AppState) -> CmdResult<i64> {
    Ok(state.store.active_root()?.ok_or_else(|| CmdError::new("no_root", "Nenhuma biblioteca selecionada."))?.id)
}

/// Dados de exibição da aula e anterior/próxima no curso. Somente banco local.
#[tauri::command]
pub fn player_lesson(state: State<'_, AppState>, course_id: String, lesson_id: String) -> CmdResult<LessonContext> {
    let root = root_id(&state)?;
    state
        .store
        .lesson_context(root, &course_id, &lesson_id)?
        .ok_or_else(|| CmdError::new("not_found", "Aula não encontrada neste curso."))
}

pub fn failure_code(k: FailureKind) -> &'static str {
    match k {
        FailureKind::Network => "network",
        FailureKind::UpstreamBusy => "upstream_busy",
        FailureKind::OfflineUncached => "offline_uncached",
        FailureKind::Changed => "changed",
        FailureKind::Auth => "auth",
        FailureKind::Forbidden => "forbidden",
        FailureKind::NotFound => "not_found",
        FailureKind::Unsupported => "unsupported",
        FailureKind::Internal => "internal",
    }
}

pub fn failure_message(k: FailureKind) -> &'static str {
    match k {
        FailureKind::Network => "Não foi possível falar com o Google Drive. Verifique a conexão.",
        FailureKind::UpstreamBusy => "O Google Drive está ocupado no momento. Tente de novo em instantes.",
        FailureKind::OfflineUncached => "Sem conexão. Apenas trechos já carregados nesta máquina podem ser reproduzidos.",
        FailureKind::Changed => "Este vídeo mudou no Google Drive desde que foi aberto.",
        FailureKind::Auth => "Sua autorização do Google expirou ou foi revogada. Conecte novamente.",
        FailureKind::Forbidden => "A conta não tem permissão para baixar este vídeo.",
        FailureKind::NotFound => "Este vídeo não está mais na biblioteca. Sincronize a biblioteca.",
        FailureKind::Unsupported => "Este arquivo não pode ser reproduzido.",
        FailureKind::Internal => "Erro interno ao abrir o vídeo.",
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerSource {
    pub url: String,
    pub size_bytes: u64,
    /// Sem conexão: só trechos em cache podem tocar.
    pub cache_only: bool,
    /// Falso quando o arquivo não tem versão identificável (transmitido sem cache).
    pub cacheable: bool,
    /// O vídeo no Drive difere da última sincronização (aviso não bloqueante).
    pub changed_since_sync: bool,
}

/// Valida a aula (biblioteca ativa), fixa a versão e devolve a URL local do vídeo.
#[tauri::command]
pub async fn player_source(state: State<'_, AppState>, lesson_id: String) -> CmdResult<PlayerSource> {
    let resolver = state.resolver.clone();
    let id = lesson_id.clone();
    let allowed = tokio::task::spawn_blocking(move || resolver.lesson(&id))
        .await
        .map_err(|_| CmdError::new("internal", "Falha ao consultar a biblioteca."))??;
    if allowed.is_none() {
        return Err(CmdError::new("not_found", failure_message(FailureKind::NotFound)));
    }
    let guard = state.session.lock().await;
    let session = guard.as_ref().ok_or_else(|| CmdError::new("signed_out", "Conecte sua conta Google primeiro."))?;
    match session.proxy.state.open(&lesson_id).await {
        Ok(o) => Ok(PlayerSource {
            url: session.proxy.video_url(&lesson_id),
            size_bytes: o.size,
            cache_only: o.cache_only,
            cacheable: o.cacheable,
            changed_since_sync: o.changed_since_sync,
        }),
        Err(k) => Err(CmdError::new(failure_code(k), failure_message(k))),
    }
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Diagnosis {
    pub code: &'static str,
    pub retry: RetryHint,
    pub message: &'static str,
}

/// Última falha registrada pelo proxy para a aula (None = nenhuma desde a abertura/sucesso).
#[tauri::command]
pub async fn player_diagnose(state: State<'_, AppState>, lesson_id: String) -> CmdResult<Option<Diagnosis>> {
    let guard = state.session.lock().await;
    let Some(session) = guard.as_ref() else {
        return Ok(Some(Diagnosis { code: "signed_out", retry: RetryHint::Never, message: "Conecte sua conta Google primeiro." }));
    };
    Ok(session.proxy.state.last_failure(&lesson_id).map(|f| Diagnosis {
        code: failure_code(f.kind),
        retry: f.retry,
        message: failure_message(f.kind),
    }))
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CachedRange {
    pub start_byte: u64,
    pub end_byte: u64,
    /// Tempo aproximado (proporcional ao byte; o bitrate real varia).
    pub start_ms: Option<u64>,
    pub end_ms: Option<u64>,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CachedRanges {
    pub size_bytes: u64,
    pub duration_ms: Option<u64>,
    pub ranges: Vec<CachedRange>,
}

pub fn to_cached_ranges(size: u64, duration_ms: Option<u64>, ranges: &[(u64, u64)]) -> CachedRanges {
    let at = |b: u64| duration_ms.filter(|_| size > 0).map(|d| ((b as u128 * d as u128) / size as u128) as u64);
    CachedRanges {
        size_bytes: size,
        duration_ms,
        ranges: ranges
            .iter()
            .map(|&(s, e)| CachedRange { start_byte: s, end_byte: e, start_ms: at(s), end_ms: at(e + 1) })
            .collect(),
    }
}

/// Trechos da aula presentes no cache (para mostrar o que toca sem conexão).
#[tauri::command]
pub async fn player_cached_ranges(state: State<'_, AppState>, lesson_id: String) -> CmdResult<Option<CachedRanges>> {
    let resolver = state.resolver.clone();
    let id = lesson_id.clone();
    let Some(media) = tokio::task::spawn_blocking(move || resolver.lesson(&id))
        .await
        .map_err(|_| CmdError::new("internal", "Falha ao consultar a biblioteca."))??
    else {
        return Err(CmdError::new("not_found", failure_message(FailureKind::NotFound)));
    };
    let guard = state.session.lock().await;
    let Some(session) = guard.as_ref() else { return Ok(None) };
    let duration = media.duration_ms.and_then(|d| u64::try_from(d).ok());
    Ok(session.proxy.state.cached_ranges(&lesson_id).await.map(|(size, r)| to_cached_ranges(size, duration, &r)))
}

// ---- Preferências (D3): volume, mudo e velocidade. Não é progresso. ----

pub const RATES: [f64; 7] = [0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0];

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlayerPrefs {
    pub volume: f64,
    pub muted: bool,
    pub rate: f64,
}

impl Default for PlayerPrefs {
    fn default() -> Self {
        Self { volume: 1.0, muted: false, rate: 1.0 }
    }
}

impl PlayerPrefs {
    pub fn is_valid(&self) -> bool {
        self.volume.is_finite() && (0.0..=1.0).contains(&self.volume) && RATES.contains(&self.rate)
    }
}

#[tauri::command]
pub fn player_prefs_get(state: State<'_, AppState>) -> CmdResult<PlayerPrefs> {
    // Valor ausente, ilegível ou fora da faixa → padrão (nunca falha a abertura do player).
    let p = state.store.get_setting::<PlayerPrefs>(keys::PLAYER_PREFS).ok().flatten().filter(PlayerPrefs::is_valid);
    Ok(p.unwrap_or_default())
}

#[tauri::command]
pub fn player_prefs_set(state: State<'_, AppState>, prefs: PlayerPrefs) -> CmdResult<PlayerPrefs> {
    if !prefs.is_valid() {
        return Err(CmdError::new("invalid", "Preferências de reprodução inválidas."));
    }
    state.store.set_setting(keys::PLAYER_PREFS, &prefs)?;
    Ok(prefs)
}

/// Métricas do proxy para a validação automatizada (somente build de desenvolvimento).
#[tauri::command]
pub async fn player_debug_stats(state: State<'_, AppState>) -> CmdResult<serde_json::Value> {
    #[cfg(debug_assertions)]
    {
        let guard = state.session.lock().await;
        let stats = guard.as_ref().map(|s| s.proxy.state.stats.snapshot());
        Ok(serde_json::json!({ "stats": stats, "cache": state.cache.usage() }))
    }
    #[cfg(not(debug_assertions))]
    {
        let _ = state;
        Err(CmdError::new("unavailable", "Indisponível nesta versão."))
    }
}

/// Validação 4.5 (somente build de desenvolvimento): invalida o access token EM MEMÓRIA para
/// provar a renovação durante uma reprodução real. Não toca no refresh token nem no cofre.
#[tauri::command]
pub async fn player_debug_poison_token(state: State<'_, AppState>) -> CmdResult<()> {
    #[cfg(debug_assertions)]
    {
        let guard = state.session.lock().await;
        let s = guard.as_ref().ok_or_else(|| CmdError::new("signed_out", "Sem sessão."))?;
        s.drive.tokens().poison_for_test().await;
        Ok(())
    }
    #[cfg(not(debug_assertions))]
    {
        let _ = state;
        Err(CmdError::new("unavailable", "Indisponível nesta versão."))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn prefs_validation_and_contract() {
        assert!(PlayerPrefs::default().is_valid());
        assert!(PlayerPrefs { volume: 0.0, muted: true, rate: 2.0 }.is_valid());
        for bad in [
            PlayerPrefs { volume: 1.5, muted: false, rate: 1.0 },
            PlayerPrefs { volume: -0.1, muted: false, rate: 1.0 },
            PlayerPrefs { volume: f64::NAN, muted: false, rate: 1.0 },
            PlayerPrefs { volume: 0.5, muted: false, rate: 3.0 },
            PlayerPrefs { volume: 0.5, muted: false, rate: 1.1 },
        ] {
            assert!(!bad.is_valid(), "{bad:?}");
        }
        assert_eq!(serde_json::to_value(PlayerPrefs::default()).unwrap(), json!({"volume": 1.0, "muted": false, "rate": 1.0}));
    }

    #[test]
    fn source_and_diagnosis_contract_have_no_ids_or_tokens() {
        let s = PlayerSource { url: "http://127.0.0.1:1/k/v/x".into(), size_bytes: 1, cache_only: false, cacheable: true, changed_since_sync: false };
        let v = serde_json::to_value(&s).unwrap();
        let keys: Vec<_> = v.as_object().unwrap().keys().cloned().collect();
        assert_eq!(keys.len(), 5);
        for k in ["url", "sizeBytes", "cacheOnly", "cacheable", "changedSinceSync"] {
            assert!(v.get(k).is_some(), "{k}");
        }
        let d = Diagnosis { code: failure_code(FailureKind::Auth), retry: FailureKind::Auth.retry(), message: failure_message(FailureKind::Auth) };
        assert_eq!(serde_json::to_value(&d).unwrap()["retry"], "never");
        assert_eq!(serde_json::to_value(FailureKind::OfflineUncached.retry()).unwrap(), "when_online");
    }

    #[test]
    fn cached_ranges_map_bytes_to_approximate_time() {
        let r = to_cached_ranges(1000, Some(10_000), &[(0, 99), (500, 999)]);
        assert_eq!(r.ranges[0].start_ms, Some(0));
        assert_eq!(r.ranges[0].end_ms, Some(1000));
        assert_eq!(r.ranges[1].start_ms, Some(5000));
        assert_eq!(r.ranges[1].end_ms, Some(10_000));
        let none = to_cached_ranges(1000, None, &[(0, 99)]);
        assert_eq!(none.ranges[0].start_ms, None);
    }
}
