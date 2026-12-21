use std::collections::HashMap;
use std::time::Duration;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::SqlitePool;
use tokio::io::AsyncWriteExt;
use tokio::net::TcpStream;

use crate::config::{active_browser_config, BrowserConfig};
use crate::infra::profiles::types::StoredCookie;

use super::manager::browser_auth::{read_http_upgrade, read_ws_text, stored_cookie_from_cdp, write_ws_text};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserFetchOptions {
    #[serde(default)]
    pub wait_for_selector: Option<String>,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    #[serde(default)]
    pub return_cookies: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserCookie {
    pub name: String,
    pub value: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub domain: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserFetchResult {
    pub status: u16,
    pub url: String,
    pub html: String,
    pub cookies: Vec<BrowserCookie>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub user_agent: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CachedCfSession {
    pub domain: String,
    pub cookies: Vec<StoredCookie>,
    pub user_agent: Option<String>,
    pub updated_at: i64,
}

pub fn is_browser_available() -> bool {
    if cfg!(any(target_os = "android", target_os = "ios")) {
        return false;
    }
    let cfg = active_browser_config();
    cfg.enabled && cfg.has_backend()
}

pub fn normalize_domain(raw: &str) -> Option<String> {
    if let Ok(parsed) = url::Url::parse(raw) {
        return parsed
            .host_str()
            .map(|h| h.trim_start_matches('.').to_ascii_lowercase());
    }
    let trimmed = raw.trim().trim_start_matches('.').to_ascii_lowercase();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed)
    }
}

pub async fn save_cached_cf_session(
    pool: &SqlitePool,
    domain: &str,
    cookies: &[StoredCookie],
    user_agent: Option<&str>,
) -> Result<(), String> {
    let Some(norm_domain) = normalize_domain(domain) else {
        return Err("invalid domain".to_string());
    };
    let cookies_json =
        serde_json::to_string(cookies).map_err(|e| format!("failed to serialize cookies: {e}"))?;
    let now = Utc::now().timestamp();
    sqlx::query(
        "INSERT INTO cf_clearance_cache (domain, cookies_json, user_agent, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(domain) DO UPDATE SET
            cookies_json = excluded.cookies_json,
            user_agent = excluded.user_agent,
            updated_at = excluded.updated_at",
    )
    .bind(&norm_domain)
    .bind(&cookies_json)
    .bind(user_agent)
    .bind(now)
    .execute(pool)
    .await
    .map_err(|e| format!("failed to save cf_clearance cache: {e}"))?;
    Ok(())
}

pub async fn load_cached_cf_session(
    pool: &SqlitePool,
    url_or_domain: &str,
) -> Option<CachedCfSession> {
    let host = normalize_domain(url_or_domain)?;
    // Match exact host or parent domain (e.g. sub.example.com -> example.com)
    let mut candidates = vec![host.clone()];
    let parts: Vec<&str> = host.split('.').collect();
    if parts.len() > 2 {
        candidates.push(format!("{}.{}", parts[parts.len() - 2], parts[parts.len() - 1]));
    }
    let min_updated = Utc::now().timestamp() - (7 * 24 * 60 * 60);
    for candidate in candidates {
        let row: Option<(String, Option<String>, i64)> = sqlx::query_as(
            "SELECT cookies_json, user_agent, updated_at FROM cf_clearance_cache WHERE domain = ? AND updated_at >= ? LIMIT 1",
        )
        .bind(&candidate)
        .bind(min_updated)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten();
        if let Some((cookies_json, user_agent, updated_at)) = row {
            if let Ok(cookies) = serde_json::from_str::<Vec<StoredCookie>>(&cookies_json) {
                if !cookies.is_empty() {
                    return Some(CachedCfSession {
                        domain: candidate,
                        cookies,
                        user_agent,
                        updated_at,
                    });
                }
            }
        }
    }
    None
}

pub fn load_cached_cf_session_blocking(
    pool: &SqlitePool,
    url_or_domain: &str,
) -> Option<CachedCfSession> {
    if let Ok(handle) = tokio::runtime::Handle::try_current() {
        tokio::task::block_in_place(|| handle.block_on(load_cached_cf_session(pool, url_or_domain)))
    } else {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .ok()?;
        rt.block_on(load_cached_cf_session(pool, url_or_domain))
    }
}

pub fn cookie_header_from_stored(cookies: &[StoredCookie]) -> String {
    cookies
        .iter()
        .filter(|c| !c.name.is_empty())
        .map(|c| format!("{}={}", c.name, c.value))
        .collect::<Vec<_>>()
        .join("; ")
}

pub async fn browser_fetch(
    pool: Option<&SqlitePool>,
    url: &str,
    opts: BrowserFetchOptions,
) -> Result<BrowserFetchResult, String> {
    if cfg!(any(target_os = "android", target_os = "ios")) {
        return Err("waluna.browser is unavailable on mobile platforms".to_string());
    }
    let cfg = active_browser_config();
    if !cfg.enabled || !cfg.has_backend() {
        return Err(
            "waluna.browser is disabled or has no backend configured ([browser] in config.toml or settings)"
                .to_string(),
        );
    }
    let parsed = url::Url::parse(url).map_err(|e| format!("invalid url: {e}"))?;
    let host = parsed
        .host_str()
        .map(str::to_string)
        .ok_or_else(|| "url missing host".to_string())?;
    let timeout_ms = opts.timeout_ms.unwrap_or(30_000).clamp(1_000, 120_000);

    let (result, stored_cookies) = if !cfg.flaresolverr_url.trim().is_empty() {
        fetch_via_flaresolverr(&cfg, url, timeout_ms).await?
    } else if !cfg.cdp_url.trim().is_empty() {
        fetch_via_cdp(&cfg.cdp_url, url, &opts, timeout_ms).await?
    } else if !cfg.executable_path.trim().is_empty() {
        fetch_via_spawned_browser(&cfg.executable_path, url, &opts, timeout_ms).await?
    } else {
        return Err(
            "waluna.browser has no backend configured (flaresolverr_url, cdp_url, or executable_path)"
                .to_string(),
        );
    };

    if let Some(pool) = pool {
        if !stored_cookies.is_empty() {
            let _ = save_cached_cf_session(pool, &host, &stored_cookies, result.user_agent.as_deref())
                .await;
        }
    }

    Ok(result)
}

async fn fetch_via_flaresolverr(
    cfg: &BrowserConfig,
    url: &str,
    timeout_ms: u64,
) -> Result<(BrowserFetchResult, Vec<StoredCookie>), String> {
    let endpoint = cfg.flaresolverr_url.trim();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(timeout_ms + 5_000))
        .build()
        .map_err(|e| format!("flaresolverr client error: {e}"))?;
    let payload = json!({
        "cmd": "request.get",
        "url": url,
        "maxTimeout": timeout_ms,
    });
    let resp = client
        .post(endpoint)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("flaresolverr request failed: {e}"))?;
    let status_http = resp.status();
    let body: Value = resp
        .json()
        .await
        .map_err(|e| format!("flaresolverr invalid json: {e}"))?;
    if !status_http.is_success() || body.get("status").and_then(Value::as_str) != Some("ok") {
        let msg = body
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("unknown flaresolverr error");
        return Err(format!("flaresolverr failed: {msg}"));
    }
    let solution = body
        .get("solution")
        .ok_or_else(|| "flaresolverr response missing solution".to_string())?;
    let status = solution
        .get("status")
        .and_then(Value::as_u64)
        .unwrap_or(200) as u16;
    let final_url = solution
        .get("url")
        .and_then(Value::as_str)
        .unwrap_or(url)
        .to_string();
    let html = solution
        .get("response")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let user_agent = solution
        .get("userAgent")
        .and_then(Value::as_str)
        .map(ToString::to_string);
    let stored_cookies: Vec<StoredCookie> = solution
        .get("cookies")
        .and_then(Value::as_array)
        .map(|arr| arr.iter().filter_map(stored_cookie_from_cdp).collect())
        .unwrap_or_default();
    let cookies = stored_cookies
        .iter()
        .map(|c| BrowserCookie {
            name: c.name.clone(),
            value: c.value.clone(),
            domain: c.domain.clone(),
            path: c.path.clone(),
        })
        .collect();
    Ok((
        BrowserFetchResult {
            status,
            url: final_url,
            html,
            cookies,
            user_agent,
        },
        stored_cookies,
    ))
}

struct TempHeadlessBrowser {
    child: std::process::Child,
    profile_dir: std::path::PathBuf,
}

impl Drop for TempHeadlessBrowser {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_dir_all(&self.profile_dir);
    }
}

async fn fetch_via_spawned_browser(
    executable_path: &str,
    target_url: &str,
    opts: &BrowserFetchOptions,
    timeout_ms: u64,
) -> Result<(BrowserFetchResult, Vec<StoredCookie>), String> {
    let exe = executable_path.trim();
    if exe.is_empty() {
        return Err("browser executable_path is empty".to_string());
    }
    let port = std::net::TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("failed to reserve CDP port: {e}"))?
        .local_addr()
        .map_err(|e| format!("failed to inspect reserved CDP port: {e}"))?
        .port();
    let profile_dir = std::env::temp_dir().join(format!(
        "waluna-headless-{}-{}",
        std::process::id(),
        Utc::now().timestamp_nanos_opt().unwrap_or(0)
    ));
    std::fs::create_dir_all(&profile_dir)
        .map_err(|e| format!("failed to create temp browser profile: {e}"))?;

    #[cfg(windows)]
    let mut cmd = crate::process::std_command_no_window(exe);
    #[cfg(not(windows))]
    let mut cmd = std::process::Command::new(exe);

    let child = cmd
        .args([
            "--headless=new",
            "--disable-gpu",
            "--no-first-run",
            "--no-default-browser-check",
            &format!("--remote-debugging-port={port}"),
            &format!("--user-data-dir={}", profile_dir.display()),
            "about:blank",
        ])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|e| format!("failed to launch headless browser '{exe}': {e}"))?;

    let _guard = TempHeadlessBrowser { child, profile_dir };
    let cdp_base = format!("http://127.0.0.1:{port}");
    let version_url = format!("{cdp_base}/json/version");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(1))
        .build()
        .map_err(|e| format!("failed to build CDP probe client: {e}"))?;

    let mut ready = false;
    for _ in 0..20 {
        if client
            .get(&version_url)
            .send()
            .await
            .is_ok_and(|r| r.status().is_success())
        {
            ready = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
    if !ready {
        return Err(format!("headless browser did not expose CDP on port {port} within 5s"));
    }

    fetch_via_cdp(&cdp_base, target_url, opts, timeout_ms).await
}

async fn fetch_via_cdp(
    cdp_url: &str,
    target_url: &str,
    opts: &BrowserFetchOptions,
    timeout_ms: u64,
) -> Result<(BrowserFetchResult, Vec<StoredCookie>), String> {
    let base = cdp_url.trim().trim_end_matches('/');
    let ws_url = if base.starts_with("ws://") || base.starts_with("wss://") {
        base.to_string()
    } else {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(5))
            .build()
            .map_err(|e| format!("cdp client error: {e}"))?;
        let created = client
            .put(format!("{base}/json/new?{}", urlencoding::encode(target_url)))
            .send()
            .await;
        let tab_json: Value = match created {
            Ok(resp) if resp.status().is_success() => resp
                .json()
                .await
                .map_err(|e| format!("cdp json/new invalid: {e}"))?,
            _ => {
                let list: Value = client
                    .get(format!("{base}/json/list"))
                    .send()
                    .await
                    .map_err(|e| format!("cdp json/list failed: {e}"))?
                    .json()
                    .await
                    .map_err(|e| format!("cdp json/list invalid: {e}"))?;
                list.as_array()
                    .and_then(|arr| {
                        arr.iter()
                            .find(|item| item.get("type").and_then(Value::as_str) == Some("page"))
                            .or_else(|| arr.first())
                    })
                    .cloned()
                    .ok_or_else(|| "no CDP page target available".to_string())?
            }
        };
        tab_json
            .get("webSocketDebuggerUrl")
            .and_then(Value::as_str)
            .map(ToString::to_string)
            .ok_or_else(|| "CDP target missing webSocketDebuggerUrl".to_string())?
    };

    let parsed = url::Url::parse(&ws_url).map_err(|e| format!("invalid CDP ws url: {e}"))?;
    let host = parsed
        .host_str()
        .ok_or_else(|| "CDP ws url missing host".to_string())?;
    let port = parsed
        .port_or_known_default()
        .ok_or_else(|| "CDP ws url missing port".to_string())?;
    let path = match parsed.query() {
        Some(q) => format!("{}?{}", parsed.path(), q),
        None => parsed.path().to_string(),
    };

    let mut stream = tokio::time::timeout(
        Duration::from_millis(timeout_ms),
        TcpStream::connect((host, port)),
    )
    .await
    .map_err(|_| "CDP connect timeout".to_string())?
    .map_err(|e| format!("CDP connect failed: {e}"))?;

    let req = format!(
        "GET {path} HTTP/1.1\r\nHost: {host}:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n"
    );
    stream
        .write_all(req.as_bytes())
        .await
        .map_err(|e| format!("CDP handshake write failed: {e}"))?;
    read_http_upgrade(&mut stream).await?;

    if !opts.headers.is_empty() {
        let _ = cdp_rpc(&mut stream, 1, "Network.enable", json!({}), 5_000).await;
        let _ = cdp_rpc(
            &mut stream,
            2,
            "Network.setExtraHTTPHeaders",
            json!({ "headers": opts.headers }),
            5_000,
        )
        .await;
    }

    let _ = cdp_rpc(
        &mut stream,
        3,
        "Page.navigate",
        json!({ "url": target_url }),
        timeout_ms,
    )
    .await?;

    let wait_ms = (timeout_ms / 4).clamp(500, 4_000);
    if let Some(selector) = opts.wait_for_selector.as_deref().filter(|s| !s.is_empty()) {
        let sel_json = serde_json::to_string(selector).unwrap_or_else(|_| "\"\"".to_string());
        let deadline = std::time::Instant::now() + Duration::from_millis(timeout_ms);
        let mut id = 2_i64;
        while std::time::Instant::now() < deadline {
            let check_js = format!("Boolean(document.querySelector({sel_json}))");
            if let Ok(res) = cdp_rpc(
                &mut stream,
                id,
                "Runtime.evaluate",
                json!({ "expression": check_js, "returnByValue": true }),
                3_000,
            )
            .await
            {
                if res.pointer("/result/result/value").and_then(Value::as_bool) == Some(true) {
                    break;
                }
            }
            id += 1;
            tokio::time::sleep(Duration::from_millis(250)).await;
        }
    } else {
        tokio::time::sleep(Duration::from_millis(wait_ms)).await;
    }

    let html_res = cdp_rpc(
        &mut stream,
        100,
        "Runtime.evaluate",
        json!({
            "expression": "JSON.stringify({ html: document.documentElement ? document.documentElement.outerHTML : '', url: location.href, ua: navigator.userAgent })",
            "returnByValue": true
        }),
        timeout_ms,
    )
    .await?;
    let payload_str = html_res
        .pointer("/result/result/value")
        .and_then(Value::as_str)
        .unwrap_or("{}");
    let info: Value = serde_json::from_str(payload_str).unwrap_or_else(|_| json!({}));
    let html = info
        .get("html")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let final_url = info
        .get("url")
        .and_then(Value::as_str)
        .unwrap_or(target_url)
        .to_string();
    let user_agent = info
        .get("ua")
        .and_then(Value::as_str)
        .map(ToString::to_string);

    let cookies_res = cdp_rpc(
        &mut stream,
        101,
        "Network.getCookies",
        json!({ "urls": [target_url, final_url] }),
        5_000,
    )
    .await?;
    let stored_cookies: Vec<StoredCookie> = cookies_res
        .pointer("/result/cookies")
        .and_then(Value::as_array)
        .map(|arr| arr.iter().filter_map(stored_cookie_from_cdp).collect())
        .unwrap_or_default();
    let cookies = stored_cookies
        .iter()
        .map(|c| BrowserCookie {
            name: c.name.clone(),
            value: c.value.clone(),
            domain: c.domain.clone(),
            path: c.path.clone(),
        })
        .collect();

    Ok((
        BrowserFetchResult {
            status: 200,
            url: final_url,
            html,
            cookies,
            user_agent,
        },
        stored_cookies,
    ))
}

async fn cdp_rpc(
    stream: &mut TcpStream,
    id: i64,
    method: &str,
    params: Value,
    timeout_ms: u64,
) -> Result<Value, String> {
    let payload = json!({ "id": id, "method": method, "params": params }).to_string();
    write_ws_text(stream, &payload).await?;
    let deadline = tokio::time::Instant::now() + Duration::from_millis(timeout_ms);
    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            return Err(format!("CDP timeout waiting for {method}"));
        }
        let msg = tokio::time::timeout(remaining, read_ws_text(stream))
            .await
            .map_err(|_| format!("CDP timeout waiting for {method}"))??;
        let Some(text) = msg else {
            continue;
        };
        let value: Value =
            serde_json::from_str(&text).map_err(|e| format!("invalid CDP json: {e}"))?;
        if value.get("id").and_then(Value::as_i64) == Some(id) {
            if let Some(error) = value.get("error") {
                return Err(format!("CDP error for {method}: {error}"));
            }
            return Ok(value);
        }
    }
}
