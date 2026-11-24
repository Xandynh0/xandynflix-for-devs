use std::path::PathBuf;

pub const APP_ID: &str = "estudos-app";

/// %APPDATA%\estudos-app — configuração (inclui o client_secret.json do OAuth).
pub fn config_dir() -> PathBuf {
    dirs::config_dir().expect("config dir").join(APP_ID)
}

/// %LOCALAPPDATA%\estudos-app — dados locais (banco, cache).
pub fn data_dir() -> PathBuf {
    dirs::data_local_dir().expect("data dir").join(APP_ID)
}

pub fn cache_dir() -> PathBuf {
    data_dir().join("cache")
}

/// Caminho do JSON do cliente OAuth "Desktop app" baixado do Google Cloud.
/// Pode ser sobrescrito por ESTUDOS_CLIENT_SECRET.
pub fn client_secret_path() -> PathBuf {
    std::env::var_os("ESTUDOS_CLIENT_SECRET")
        .map(PathBuf::from)
        .unwrap_or_else(|| config_dir().join("client_secret.json"))
}
