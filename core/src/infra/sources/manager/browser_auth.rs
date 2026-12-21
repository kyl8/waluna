use super::*;
use crate::process::std_command_no_window;
#[cfg(not(windows))]
use std::process::Command;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

#[derive(Clone, Debug)]
pub(super) struct BrowserAuthSession {
    login_url: String,
    port: u16,
    pid: Option<u32>,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserAuthStart {
    pub source_id: String,
    pub profile_id: String,
    pub login_url: String,
    pub port: u16,
    pub started_at: i64,
    pub message: String,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserAuthCapture {
    pub source_id: String,
    pub profile_id: String,
    pub cookie_count: usize,
    pub domain: String,
    pub saved: SourceSession,
}

impl SourceManager {
    pub async fn start_source_auth_browser(
        &self,
        source_id: &str,
    ) -> Result<BrowserAuthStart, SourceError> {
        let source = self.get_loaded_source(source_id).await?;
        if !source.manifest.has_auth {
            return Err(SourceError::new(
                SourceErrorCode::InvalidJson,
                format!("Source '{}' não usa autenticação", source_id),
            ));
        }

        let session_source_id = self.resolve_session_source_id(source_id).await;
        let auth_config = self.resolve_auth_config(&source).await;
        let login_url = auth_config
            .as_ref()
            .and_then(|auth| auth.login_url.clone())
            .ok_or_else(|| {
                SourceError::new(
                    SourceErrorCode::InvalidJson,
                    format!("Source '{}' não declarou loginUrl", source_id),
                )
            })?;
        let profile_id = self.inner.profiles.active_profile_id().await;
        let port = auth_browser_port(&profile_id, &session_source_id);
        let user_data_dir = self
            .inner
            .profiles
            .profile_source_auth_dir(&profile_id)
            .join(format!(
                "{}.browser-profile",
                sanitize_filename(&session_source_id)
            ));
        std::fs::create_dir_all(&user_data_dir).map_err(|err| {
            SourceError::new(
                SourceErrorCode::InvalidJson,
                format!("Não foi possível criar perfil de navegador: {}", err),
            )
        })?;

        let browser = find_auth_browser().ok_or_else(|| {
            SourceError::new(
                SourceErrorCode::InvalidJson,
                "Não encontrei Chrome ou Edge para captura automática de cookies".to_string(),
            )
        })?;

        let mut command = std_command_no_window(&browser);
        command
            .arg(format!("--remote-debugging-port={}", port))
            .arg("--remote-allow-origins=*")
            .arg("--no-first-run")
            .arg("--no-default-browser-check")
            .arg(format!("--user-data-dir={}", user_data_dir.display()))
            .arg(&login_url);

        let child = command.spawn().map_err(|err| {
            SourceError::new(
                SourceErrorCode::RuntimeUnavailable,
                format!("Não foi possível abrir navegador de login: {}", err),
            )
        })?;
        let browser_pid = child.id();

        let started_at = now_ms();
        let session = BrowserAuthSession {
            login_url: login_url.clone(),
            port,
            pid: Some(browser_pid),
        };
        self.inner
            .auth_browsers
            .write()
            .await
            .insert(auth_browser_key(&profile_id, &session_source_id), session);

        // Spawn background task to auto-capture session once login completes
        let manager = self.clone();
        let sid = source_id.to_string();
        tokio::spawn(async move {
            manager.poll_and_capture_browser_auth(&sid).await;
        });

        Ok(BrowserAuthStart {
            source_id: session_source_id,
            profile_id,
            login_url,
            port,
            started_at,
            message: "Faça login na janela aberta. A sessão será capturada automaticamente."
                .to_string(),
        })
    }

    /// Kills the auth browser process and removes the session entry.
    pub(super) async fn kill_auth_browser(&self, source_id: &str) {
        let session_source_id = self.resolve_session_source_id(source_id).await;
        let profile_id = self.inner.profiles.active_profile_id().await;
        let key = auth_browser_key(&profile_id, &session_source_id);
        if let Some(session) = self.inner.auth_browsers.write().await.remove(&key) {
            if let Some(pid) = session.pid {
                #[cfg(windows)]
                {
                    let _ = std_command_no_window("taskkill")
                        .args(["/PID", &pid.to_string(), "/T", "/F"])
                        .spawn();
                }
                #[cfg(not(windows))]
                {
                    let _ = Command::new("kill").arg(pid.to_string()).spawn();
                }
            }
        }
    }

    /// Polls CDP cookies every 2s for up to 120s, auto-captures when new cookies appear.
    async fn poll_and_capture_browser_auth(&self, source_id: &str) {
        let source = match self.get_loaded_source(source_id).await {
            Ok(s) => s,
            Err(_) => return,
        };
        let session_source_id = self.resolve_session_source_id(source_id).await;
        let auth_config = self.resolve_auth_config(&source).await;
        let host = auth_config
            .as_ref()
            .and_then(|a| a.login_url.as_deref())
            .and_then(|u| url::Url::parse(u).ok())
            .and_then(|u| {
                u.query_pairs()
                    .find(|(k, _)| k == "redirect_to")
                    .and_then(|(_, v)| url::Url::parse(&v).ok())
                    .and_then(|ru| ru.host_str().map(String::from))
                    .or_else(|| u.host_str().map(String::from))
            })
            .unwrap_or_default();
        if host.is_empty() {
            return;
        }

        let profile_id = self.inner.profiles.active_profile_id().await;
        let key = auth_browser_key(&profile_id, &session_source_id);
        let port = match self.inner.auth_browsers.read().await.get(&key) {
            Some(s) => s.port,
            None => return,
        };

        if wait_for_cdp(port).await.is_err() {
            return;
        }

        // Wait for page to load and JS to set cookies
        tokio::time::sleep(Duration::from_secs(3)).await;

        // Snapshot initial cookie state for this domain
        let initial_cookies = capture_cdp_cookies(port)
            .await
            .map(|c| filter_source_cookies(c, &host))
            .unwrap_or_default();

        // If cookies already look like a session, validate them before closing.
        // OAuth providers can create transient cookies before the final login is accepted.
        let has_session_cookies = initial_cookies.iter().any(|c| {
            // Common session cookie patterns
            c.name.contains("auth-token")
                || c.name.contains("session")
                || c.name.contains("access_token")
        });

        if has_session_cookies {
            info!(
                source = source_id,
                "Existing session cookies found, validating before closing auth browser"
            );
            tokio::time::sleep(Duration::from_millis(500)).await;
            if self
                .capture_and_validate_browser_auth(source_id, "initial-session")
                .await
            {
                return;
            }
        }

        let mut last_snapshot: String = {
            let mut sorted = initial_cookies;
            sorted.sort_by(|a, b| a.name.cmp(&b.name));
            sorted
                .iter()
                .map(|c| format!("{}={}", c.name, c.value))
                .collect::<Vec<_>>()
                .join(";")
        };

        info!(source = source_id, %host, "Auto-capture polling started");

        for _ in 0..60 {
            tokio::time::sleep(Duration::from_secs(2)).await;

            if !self.inner.auth_browsers.read().await.contains_key(&key) {
                return;
            }

            let cookies = match capture_cdp_cookies(port).await {
                Ok(c) => c,
                Err(_) => return,
            };

            let mut filtered = filter_source_cookies(cookies, &host);
            filtered.sort_by(|a, b| a.name.cmp(&b.name));
            let current_snapshot: String = filtered
                .iter()
                .map(|c| format!("{}={}", c.name, c.value))
                .collect::<Vec<_>>()
                .join(";");

            if current_snapshot.is_empty() || current_snapshot == last_snapshot {
                continue;
            }

            info!(
                source = source_id,
                "Login cookie change detected, validating session"
            );
            tokio::time::sleep(Duration::from_millis(700)).await;
            if self
                .capture_and_validate_browser_auth(source_id, "cookie-change")
                .await
            {
                return;
            }
            last_snapshot = current_snapshot;
        }

        warn!(source = source_id, "Auto-capture timed out after 120s");
    }

    async fn capture_and_validate_browser_auth(&self, source_id: &str, trigger: &str) -> bool {
        match self.capture_source_auth_browser(source_id).await {
            Ok(cap) => {
                info!(
                    source = source_id,
                    cookies = cap.cookie_count,
                    trigger = trigger,
                    "Auto-captured browser auth session"
                );
                match self.test_source_auth(source_id).await {
                    Ok(_) => {
                        info!(source = source_id, trigger = trigger, "Auth validated");
                        self.kill_auth_browser(source_id).await;
                        true
                    }
                    Err(err) => {
                        warn!(
                            source = source_id,
                            trigger = trigger,
                            error = %err.message,
                            "Auth validation failed; keeping browser open"
                        );
                        false
                    }
                }
            }
            Err(err) => {
                warn!(
                    source = source_id,
                    trigger = trigger,
                    error = %err.message,
                    "Auto-capture failed; keeping browser open"
                );
                false
            }
        }
    }

    pub async fn capture_source_auth_browser(
        &self,
        source_id: &str,
    ) -> Result<BrowserAuthCapture, SourceError> {
        let source = self.get_loaded_source(source_id).await?;
        if !source.manifest.has_auth {
            return Err(SourceError::new(
                SourceErrorCode::InvalidJson,
                format!("Source '{}' não usa autenticação", source_id),
            ));
        }

        let session_source_id = self.resolve_session_source_id(source_id).await;
        let auth_config = self.resolve_auth_config(&source).await;
        let profile_id = self.inner.profiles.active_profile_id().await;
        let key = auth_browser_key(&profile_id, &session_source_id);
        let mut browser_session = self.inner.auth_browsers.read().await.get(&key).cloned();

        if browser_session.is_none() {
            if let Some(login_url) = auth_config.as_ref().and_then(|auth| auth.login_url.clone()) {
                browser_session = Some(BrowserAuthSession {
                    login_url,
                    port: auth_browser_port(&profile_id, &session_source_id),
                    pid: None,
                });
            }
        }

        let browser_session = browser_session.ok_or_else(|| {
            SourceError::new(
                SourceErrorCode::InvalidJson,
                "Abra o login antes de capturar a sessão".to_string(),
            )
        })?;
        let host = url::Url::parse(&browser_session.login_url)
            .ok()
            .and_then(|url| {
                // If loginUrl has a redirect_to param, use that host (e.g. OAuth flows)
                url.query_pairs()
                    .find(|(k, _)| k == "redirect_to")
                    .and_then(|(_, v)| url::Url::parse(&v).ok())
                    .and_then(|ru| ru.host_str().map(String::from))
                    .or_else(|| url.host_str().map(String::from))
            })
            .ok_or_else(|| {
                SourceError::new(
                    SourceErrorCode::InvalidJson,
                    "loginUrl inválida para captura de cookies".to_string(),
                )
            })?;

        let all_cookies = capture_cdp_cookies(browser_session.port)
            .await
            .map_err(|err| {
                SourceError::new(
                    SourceErrorCode::RuntimeUnavailable,
                    format!("Falha ao capturar cookies do navegador: {}", err),
                )
            })?;
        let cookies = filter_source_cookies(all_cookies, &host);
        if cookies.is_empty() {
            return Err(SourceError::new(
                SourceErrorCode::RuntimeUnavailable,
                format!(
                    "Nenhum cookie de sessão encontrado para {}. Conclua o login e tente capturar novamente.",
                    host
                ),
            ));
        }

        let expires_at = cookies.iter().filter_map(|cookie| cookie.expires_at).max();

        let (access_token, refresh_token, token_expires_at) =
            extract_supabase_tokens_from_cookies(&cookies);

        let session = SourceSession {
            profile_id: profile_id.clone(),
            source_id: session_source_id.clone(),
            cookies,
            raw_cookie: None,
            access_token,
            refresh_token,
            headers: None,
            expires_at: token_expires_at.or(expires_at),
            metadata: SourceSessionMetadata::default(),
        };
        let saved = self
            .save_source_session(&session_source_id, session)
            .await
            .map_err(|err| SourceError::new(err.code, err.message))?;

        Ok(BrowserAuthCapture {
            source_id: session_source_id,
            profile_id,
            cookie_count: saved.cookies.len(),
            domain: host,
            saved,
        })
    }
}

fn auth_browser_key(profile_id: &str, source_id: &str) -> String {
    format!("{}::{}", profile_id, source_id)
}

fn auth_browser_port(profile_id: &str, source_id: &str) -> u16 {
    let mut hash: u32 = 0;
    for byte in format!("{}:{}", profile_id, source_id).bytes() {
        hash = hash.wrapping_mul(31).wrapping_add(byte as u32);
    }
    9400 + (hash % 500) as u16
}

fn sanitize_filename(value: &str) -> String {
    let sanitized = value
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
                ch
            } else {
                '_'
            }
        })
        .collect::<String>();
    if sanitized.is_empty() {
        "source".to_string()
    } else {
        sanitized
    }
}

pub(crate) fn find_auth_browser() -> Option<String> {
    let candidates = if cfg!(windows) {
        vec![
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        ]
    } else if cfg!(target_os = "macos") {
        vec![
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "google-chrome",
            "microsoft-edge",
            "chromium",
        ]
    } else {
        vec![
            "google-chrome",
            "google-chrome-stable",
            "microsoft-edge",
            "microsoft-edge-stable",
            "chromium",
            "chromium-browser",
        ]
    };

    for candidate in candidates {
        let path = PathBuf::from(candidate);
        if path.is_absolute() {
            if path.exists() {
                return Some(candidate.to_string());
            }
        } else {
            return Some(candidate.to_string());
        }
    }
    None
}

async fn capture_cdp_cookies(port: u16) -> Result<Vec<StoredCookie>, String> {
    wait_for_cdp(port).await?;
    let targets_url = format!("http://127.0.0.1:{}/json/list", port);
    let targets = reqwest::get(&targets_url)
        .await
        .map_err(|err| format!("DevTools indisponível: {}", err))?
        .json::<Value>()
        .await
        .map_err(|err| format!("Resposta inválida do DevTools: {}", err))?;

    let targets = targets
        .as_array()
        .ok_or_else(|| "DevTools não retornou lista de páginas".to_string())?;
    let ws_url = targets
        .iter()
        .find_map(|target| {
            if target.get("type").and_then(Value::as_str) == Some("page") {
                target
                    .get("webSocketDebuggerUrl")
                    .and_then(Value::as_str)
                    .map(str::to_string)
            } else {
                None
            }
        })
        .or_else(|| {
            targets.iter().find_map(|target| {
                target
                    .get("webSocketDebuggerUrl")
                    .and_then(Value::as_str)
                    .map(str::to_string)
            })
        })
        .ok_or_else(|| "Nenhuma página de login aberta no navegador".to_string())?;

    let response = cdp_command(&ws_url, "Network.getAllCookies").await?;
    let cookies = response
        .get("result")
        .and_then(|result| result.get("cookies"))
        .and_then(Value::as_array)
        .ok_or_else(|| "CDP não retornou cookies".to_string())?;

    Ok(cookies.iter().filter_map(stored_cookie_from_cdp).collect())
}

async fn wait_for_cdp(port: u16) -> Result<(), String> {
    let version_url = format!("http://127.0.0.1:{}/json/version", port);
    let client = reqwest::Client::new();
    for _ in 0..30 {
        if let Ok(response) = client.get(&version_url).send().await {
            if response.status().is_success() {
                return Ok(());
            }
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    Err("o navegador ainda não expôs a porta de captura".to_string())
}

pub(crate) fn stored_cookie_from_cdp(value: &Value) -> Option<StoredCookie> {
    let name = value.get("name")?.as_str()?.to_string();
    let cookie_value = value.get("value")?.as_str()?.to_string();
    if name.is_empty() {
        return None;
    }

    let expires_at = value
        .get("expires")
        .and_then(Value::as_f64)
        .filter(|expires| *expires > 0.0)
        .map(|expires| (expires * 1000.0) as i64);

    Some(StoredCookie {
        name,
        value: cookie_value,
        domain: value
            .get("domain")
            .and_then(Value::as_str)
            .map(str::to_string),
        path: value
            .get("path")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or_else(|| Some("/".to_string())),
        expires_at,
        http_only: value
            .get("httpOnly")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        secure: value
            .get("secure")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        same_site: value
            .get("sameSite")
            .and_then(Value::as_str)
            .map(str::to_string),
    })
}

fn filter_source_cookies(cookies: Vec<StoredCookie>, host: &str) -> Vec<StoredCookie> {
    let host = host.trim_start_matches('.').to_ascii_lowercase();
    cookies
        .into_iter()
        .filter(|cookie| {
            cookie
                .domain
                .as_deref()
                .map(|domain| {
                    let domain = domain.trim_start_matches('.').to_ascii_lowercase();
                    host == domain
                        || host.ends_with(&format!(".{}", domain))
                        || domain.ends_with(&host)
                })
                .unwrap_or(false)
        })
        .collect()
}

async fn cdp_command(ws_url: &str, method: &str) -> Result<Value, String> {
    let url = url::Url::parse(ws_url).map_err(|err| format!("WebSocket CDP inválido: {}", err))?;
    let host = url
        .host_str()
        .ok_or_else(|| "WebSocket CDP sem host".to_string())?;
    let port = url
        .port_or_known_default()
        .ok_or_else(|| "WebSocket CDP sem porta".to_string())?;
    let path = if let Some(query) = url.query() {
        format!("{}?{}", url.path(), query)
    } else {
        url.path().to_string()
    };

    let mut stream = TcpStream::connect((host, port))
        .await
        .map_err(|err| format!("Não foi possível conectar ao CDP: {}", err))?;
    let request = format!(
        "GET {} HTTP/1.1\r\nHost: {}:{}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n",
        path, host, port
    );
    stream
        .write_all(request.as_bytes())
        .await
        .map_err(|err| format!("Handshake CDP falhou: {}", err))?;
    read_http_upgrade(&mut stream).await?;

    let payload = json!({ "id": 1, "method": method }).to_string();
    write_ws_text(&mut stream, &payload).await?;

    loop {
        let Some(message) = read_ws_text(&mut stream).await? else {
            continue;
        };
        let value = serde_json::from_str::<Value>(&message)
            .map_err(|err| format!("JSON CDP inválido: {}", err))?;
        if value.get("id").and_then(Value::as_i64) == Some(1) {
            if let Some(error) = value.get("error") {
                return Err(format!("CDP retornou erro: {}", error));
            }
            return Ok(value);
        }
    }
}

pub(crate) async fn read_http_upgrade(stream: &mut TcpStream) -> Result<(), String> {
    let mut buffer = Vec::new();
    let mut chunk = [0_u8; 512];
    loop {
        let read = stream
            .read(&mut chunk)
            .await
            .map_err(|err| format!("Falha lendo handshake CDP: {}", err))?;
        if read == 0 {
            return Err("CDP fechou conexão durante handshake".to_string());
        }
        buffer.extend_from_slice(&chunk[..read]);
        if buffer.windows(4).any(|window| window == b"\r\n\r\n") {
            break;
        }
        if buffer.len() > 8192 {
            return Err("Handshake CDP muito grande".to_string());
        }
    }
    let response = String::from_utf8_lossy(&buffer);
    if !response.starts_with("HTTP/1.1 101") && !response.starts_with("HTTP/1.0 101") {
        return Err(format!(
            "CDP recusou WebSocket: {}",
            response.lines().next().unwrap_or("sem status")
        ));
    }
    Ok(())
}

pub(crate) async fn write_ws_text(stream: &mut TcpStream, text: &str) -> Result<(), String> {
    let payload = text.as_bytes();
    let mut frame = Vec::new();
    frame.push(0x81);
    if payload.len() <= 125 {
        frame.push(0x80 | payload.len() as u8);
    } else if payload.len() <= u16::MAX as usize {
        frame.push(0x80 | 126);
        frame.extend_from_slice(&(payload.len() as u16).to_be_bytes());
    } else {
        frame.push(0x80 | 127);
        frame.extend_from_slice(&(payload.len() as u64).to_be_bytes());
    }

    let mask = [0x12_u8, 0x34, 0x56, 0x78];
    frame.extend_from_slice(&mask);
    for (index, byte) in payload.iter().enumerate() {
        frame.push(byte ^ mask[index % mask.len()]);
    }

    stream
        .write_all(&frame)
        .await
        .map_err(|err| format!("Falha enviando comando CDP: {}", err))
}

pub(crate) async fn read_ws_text(stream: &mut TcpStream) -> Result<Option<String>, String> {
    let mut header = [0_u8; 2];
    stream
        .read_exact(&mut header)
        .await
        .map_err(|err| format!("Falha lendo frame CDP: {}", err))?;

    let opcode = header[0] & 0x0f;
    let masked = header[1] & 0x80 != 0;
    let mut len = (header[1] & 0x7f) as u64;
    if len == 126 {
        let mut extended = [0_u8; 2];
        stream
            .read_exact(&mut extended)
            .await
            .map_err(|err| format!("Falha lendo tamanho CDP: {}", err))?;
        len = u16::from_be_bytes(extended) as u64;
    } else if len == 127 {
        let mut extended = [0_u8; 8];
        stream
            .read_exact(&mut extended)
            .await
            .map_err(|err| format!("Falha lendo tamanho CDP: {}", err))?;
        len = u64::from_be_bytes(extended);
    }

    let mask = if masked {
        let mut mask = [0_u8; 4];
        stream
            .read_exact(&mut mask)
            .await
            .map_err(|err| format!("Falha lendo mascara CDP: {}", err))?;
        Some(mask)
    } else {
        None
    };

    let mut payload = vec![0_u8; len as usize];
    stream
        .read_exact(&mut payload)
        .await
        .map_err(|err| format!("Falha lendo payload CDP: {}", err))?;
    if let Some(mask) = mask {
        for (index, byte) in payload.iter_mut().enumerate() {
            *byte ^= mask[index % mask.len()];
        }
    }

    match opcode {
        0x1 => String::from_utf8(payload)
            .map(Some)
            .map_err(|err| format!("Texto CDP inválido: {}", err)),
        0x8 => Err("CDP fechou a conexão".to_string()),
        0x9 | 0xA => Ok(None),
        _ => Ok(None),
    }
}
