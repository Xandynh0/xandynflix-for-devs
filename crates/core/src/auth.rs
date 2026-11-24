//! OAuth 2.0 para app instalado (PKCE + redirect loopback) e provedor de tokens.
//!
//! - O refresh token fica no Gerenciador de Credenciais do Windows (keyring).
//! - O access token vive só em memória e é renovado automaticamente.
//! - Nenhum token é exposto à interface: só o processo Rust o usa.

use anyhow::{anyhow, bail, Context, Result};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::Mutex;

pub const SCOPE: &str = "https://www.googleapis.com/auth/drive.readonly";
const AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const KEYRING_SERVICE: &str = "estudos-app";
const KEYRING_USER: &str = "google-refresh-token";

#[derive(Debug, Clone, Deserialize)]
pub struct ClientConfig {
    pub client_id: String,
    pub client_secret: String,
}

#[derive(Deserialize)]
struct ClientFile {
    installed: Option<ClientConfig>,
}

impl ClientConfig {
    pub fn load(path: &Path) -> Result<Self> {
        let raw = std::fs::read_to_string(path).with_context(|| {
            format!(
                "não encontrei o JSON do cliente OAuth em {} (veja docs/stage0.md)",
                path.display()
            )
        })?;
        let f: ClientFile = serde_json::from_str(&raw).context("JSON do cliente OAuth inválido")?;
        f.installed
            .ok_or_else(|| anyhow!("o cliente OAuth precisa ser do tipo \"Desktop app\" (chave \"installed\")"))
    }
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: u64,
    refresh_token: Option<String>,
}

fn random_b64(n: usize) -> String {
    let mut buf = vec![0u8; n];
    rand::thread_rng().fill_bytes(&mut buf);
    URL_SAFE_NO_PAD.encode(buf)
}

fn keyring_entry() -> Result<keyring::Entry> {
    Ok(keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)?)
}

pub fn stored_refresh_token() -> Result<Option<String>> {
    match keyring_entry()?.get_password() {
        Ok(t) => Ok(Some(t)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

pub fn logout() -> Result<()> {
    match keyring_entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.into()),
    }
}

/// Fluxo interativo: abre o navegador, recebe o código no loopback, troca por tokens
/// e grava o refresh token no Gerenciador de Credenciais.
pub async fn login(client: &ClientConfig) -> Result<()> {
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();
    let redirect_uri = format!("http://127.0.0.1:{port}");
    let verifier = random_b64(48);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let state = random_b64(16);

    let mut url = url::Url::parse(AUTH_URL)?;
    url.query_pairs_mut()
        .append_pair("client_id", &client.client_id)
        .append_pair("redirect_uri", &redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", SCOPE)
        .append_pair("code_challenge", &challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("state", &state)
        .append_pair("access_type", "offline")
        .append_pair("prompt", "consent");

    println!("Abrindo o navegador para login no Google...");
    println!("Se não abrir, acesse:\n{url}\n");
    let _ = open::that(url.as_str());

    let code = tokio::time::timeout(Duration::from_secs(300), accept_redirect(&listener, &state))
        .await
        .map_err(|_| anyhow!("tempo esgotado aguardando o login (5 min)"))??;

    let resp: TokenResponse = reqwest::Client::new()
        .post(TOKEN_URL)
        .form(&[
            ("client_id", client.client_id.as_str()),
            ("client_secret", client.client_secret.as_str()),
            ("code", code.as_str()),
            ("code_verifier", verifier.as_str()),
            ("grant_type", "authorization_code"),
            ("redirect_uri", redirect_uri.as_str()),
        ])
        .send()
        .await?
        .error_for_status()
        .context("falha ao trocar o código por tokens")?
        .json()
        .await?;

    let refresh = resp
        .refresh_token
        .ok_or_else(|| anyhow!("o Google não devolveu refresh token"))?;
    keyring_entry()?.set_password(&refresh)?;
    Ok(())
}

async fn accept_redirect(listener: &TcpListener, expected_state: &str) -> Result<String> {
    loop {
        let (mut sock, _) = listener.accept().await?;
        let mut buf = vec![0u8; 8192];
        let n = sock.read(&mut buf).await?;
        let req = String::from_utf8_lossy(&buf[..n]);
        let path = req
            .lines()
            .next()
            .and_then(|l| l.split_whitespace().nth(1))
            .unwrap_or("/");
        let parsed = url::Url::parse(&format!("http://127.0.0.1{path}"))?;
        let get = |k: &str| {
            parsed
                .query_pairs()
                .find(|(key, _)| key == k)
                .map(|(_, v)| v.into_owned())
        };
        // Ignora requisições que não são o redirect (ex.: /favicon.ico).
        if get("code").is_none() && get("error").is_none() {
            let _ = sock.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n").await;
            continue;
        }
        let (status, body, result) = if let Some(err) = get("error") {
            ("400 Bad Request", "Login cancelado. Pode fechar esta aba.", Err(anyhow!("login recusado: {err}")))
        } else if get("state").as_deref() != Some(expected_state) {
            ("400 Bad Request", "Estado inválido. Tente novamente.", Err(anyhow!("state OAuth não confere")))
        } else {
            ("200 OK", "Login concluído. Pode fechar esta aba e voltar ao aplicativo.", Ok(get("code").unwrap()))
        };
        let html = format!("<!doctype html><meta charset=utf-8><body style=\"font-family:sans-serif;padding:40px\">{body}</body>");
        let resp = format!(
            "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{html}",
            html.len()
        );
        let _ = sock.write_all(resp.as_bytes()).await;
        return result;
    }
}

struct Cached {
    token: String,
    expires_at: Instant,
}

/// Fornece access tokens válidos, renovando quando faltam < 2 min.
pub struct TokenProvider {
    /// Token fixo (somente testes com servidor simulado).
    fixed: Option<String>,
    client: ClientConfig,
    refresh_token: String,
    http: reqwest::Client,
    cached: Mutex<Option<Cached>>,
}

impl TokenProvider {
    pub fn from_keyring(client: ClientConfig) -> Result<Arc<Self>> {
        let Some(refresh_token) = stored_refresh_token()? else {
            bail!("nenhuma conta conectada — rode o login primeiro");
        };
        Ok(Arc::new(Self {
            fixed: None,
            client,
            refresh_token,
            http: reqwest::Client::new(),
            cached: Mutex::new(None),
        }))
    }

    /// Provedor com token fixo, para testes contra servidor simulado.
    pub fn fixed_for_test(token: &str) -> Arc<Self> {
        Arc::new(Self {
            fixed: Some(token.to_string()),
            client: ClientConfig { client_id: String::new(), client_secret: String::new() },
            refresh_token: String::new(),
            http: reqwest::Client::new(),
            cached: Mutex::new(None),
        })
    }

    pub async fn access_token(&self) -> Result<String> {
        let mut guard = self.cached.lock().await;
        if let Some(c) = guard.as_ref() {
            if c.expires_at > Instant::now() + Duration::from_secs(120) {
                return Ok(c.token.clone());
            }
        }
        let fresh = self.refresh().await?;
        let token = fresh.token.clone();
        *guard = Some(fresh);
        Ok(token)
    }

    /// Descarta o token em memória (usado após um 401).
    pub async fn invalidate(&self) {
        *self.cached.lock().await = None;
    }

    /// Só para testes: troca o token em memória por um inválido que "parece" válido,
    /// simulando expiração no meio da reprodução.
    pub async fn poison_for_test(&self) {
        *self.cached.lock().await = Some(Cached {
            token: "invalid-access-token-for-test".into(),
            expires_at: Instant::now() + Duration::from_secs(3600),
        });
    }

    async fn refresh(&self) -> Result<Cached> {
        if let Some(t) = &self.fixed {
            return Ok(Cached { token: t.clone(), expires_at: Instant::now() + Duration::from_secs(3600) });
        }
        let resp = self
            .http
            .post(TOKEN_URL)
            .form(&[
                ("client_id", self.client.client_id.as_str()),
                ("client_secret", self.client.client_secret.as_str()),
                ("refresh_token", self.refresh_token.as_str()),
                ("grant_type", "refresh_token"),
            ])
            .send()
            .await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            if body.contains("invalid_grant") {
                bail!("autorização revogada ou expirada — faça login novamente ({status})");
            }
            bail!("falha ao renovar token: {status} {body}");
        }
        let t: TokenResponse = resp.json().await?;
        Ok(Cached {
            token: t.access_token,
            expires_at: Instant::now() + Duration::from_secs(t.expires_in),
        })
    }
}
