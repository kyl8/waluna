#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod twicestans_auth;
mod mpv;

use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    window::Color,
    webview::PageLoadEvent,
    AppHandle, Emitter, Manager, Runtime, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};
use waluna_back::config::AppConfig;
use waluna_back::core::{
    self, CoreOptions, CoreRuntimePaths, NativeApiRequest, NativeApiResponse, NativeApiRouter,
};
use waluna_back::infra::external::metadata_cache;
use waluna_back::infra::torrent::providers::{
    secrets::{self, TorrentBootstrapConfig},
    NekoBtConnectionStatus, NekoBtProvider, TorrentProviderId,
};
use waluna_back::logging;
use waluna_back::network::PortInspectionReport;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopBackendInfo {
    api_url: String,
    data_dir: String,
    cache_dir: String,
    logs_dir: String,
    database_path: String,
    plugins_dir: String,
    port_report: PortInspectionReport,
}

#[derive(Debug)]
struct DesktopState {
    backend_info: Mutex<Option<DesktopBackendInfo>>,
    native_api: Mutex<Option<NativeApiRouter>>,
    preferences_path: PathBuf,
}

#[derive(Debug)]
struct StartedDesktopBackend {
    info: DesktopBackendInfo,
    native_api: NativeApiRouter,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopPreferences {
    storage_dir: Option<String>,
    #[serde(default)]
    cache_dir: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopApiKeys {
    fanart_tv: Option<String>,
    tmdb: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DesktopApiKeyChange {
    name: String,
    value: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopApiKeyStatus {
    fanart_tv: bool,
    tmdb: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DesktopTorrentConfig {
    provider: String,
    api_key: Option<String>,
    fallback_enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopNekoBtTestResult {
    ok: bool,
    code: &'static str,
    message: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CacheSetupInfo {
    data_dir: String,
    default_storage_dir: String,
    default_cache_dir: String,
    preferences_path: String,
    candidates: Vec<StorageCandidate>,
    suggested_cache_dirs: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct StorageCandidate {
    path: String,
    label: String,
    description: String,
    free_bytes: Option<u64>,
    total_bytes: Option<u64>,
    free_label: String,
    recommended: bool,
    is_default: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SourceAuthWindowStart {
    source_id: String,
    session_source_id: String,
    login_url: String,
    window_label: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SourceAuthCompleteEvent {
    source_id: String,
    requested_source_id: String,
    ok: bool,
    cancelled: bool,
    cookie_count: usize,
    error: Option<String>,
}

const SOURCE_AUTH_WINDOW_LABEL: &str = "source-auth";
const SOURCE_AUTH_COOKIE_URLS: &[&str] = &[
    "https://twicestans.moe/",
    "https://nuvem.twicestans.moe/",
    "https://auth.twicestans.moe/",
];
const DISCORD_COOKIE_URLS: &[&str] = &["https://discord.com/", "https://canary.discord.com/"];

static SOURCE_AUTH_GENERATION: AtomicU64 = AtomicU64::new(0);

struct ResolvedSourceAuthTarget {
    session_source_id: String,
    source_name: String,
    login_url: String,
    test_url: Option<String>,
}

async fn resolve_source_auth_target(
    native_api: &NativeApiRouter,
    source_id: &str,
) -> Result<ResolvedSourceAuthTarget, String> {
    let response = native_api
        .request(NativeApiRequest {
            method: "GET".to_string(),
            path: "/sources/auth".to_string(),
            headers: HashMap::new(),
            body: None,
        })
        .await
        .map_err(|error| error.to_string())?;

    let payload: serde_json::Value =
        serde_json::from_str(&response.body).map_err(|error| error.to_string())?;
    let item = payload
        .get("data")
        .and_then(|d| d.as_array())
        .and_then(|items| {
            items.iter().find(|entry| {
                entry.get("sourceId").and_then(|v| v.as_str()) == Some(source_id)
            })
        })
        .ok_or_else(|| format!("Source '{}' não encontrada", source_id))?;

    if !item.get("hasAuth").and_then(|v| v.as_bool()).unwrap_or(false) {
        return Err(format!("Source '{}' não usa autenticação", source_id));
    }

    let session_source_id = item
        .get("authSessionSource")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(source_id)
        .to_string();
    let source_name = item
        .get("sourceName")
        .and_then(|v| v.as_str())
        .unwrap_or(source_id)
        .to_string();
    let login_url = item
        .get("loginUrl")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|u| !u.is_empty())
        .ok_or_else(|| format!("Source '{}' não declarou URL de login", source_id))?
        .to_string();
    let test_url = item
        .get("testUrl")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|u| !u.is_empty())
        .map(ToString::to_string);

    Ok(ResolvedSourceAuthTarget {
        session_source_id,
        source_name,
        login_url,
        test_url,
    })
}

fn clear_webview_cookies_for_urls<R: Runtime>(webview: &WebviewWindow<R>, urls: &[String]) {
    for raw_url in urls {
        let Ok(url) = Url::parse(raw_url) else {
            continue;
        };
        let Ok(cookies) = webview.cookies_for_url(url) else {
            continue;
        };
        for cookie in cookies {
            let _ = webview.delete_cookie(cookie);
        }
    }
}

fn collect_webview_cookies_for_urls<R: Runtime>(
    webview: &WebviewWindow<R>,
    urls: &[String],
) -> Vec<serde_json::Value> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw_url in urls {
        let Ok(url) = Url::parse(raw_url) else {
            continue;
        };
        let Ok(cookies) = webview.cookies_for_url(url) else {
            continue;
        };
        for cookie in cookies {
            let domain = cookie.domain().unwrap_or_default().to_string();
            let path = cookie.path().unwrap_or("/").to_string();
            let key = format!("{}|{}|{}", cookie.name(), domain, path);
            if !seen.insert(key) {
                continue;
            }
            out.push(serde_json::json!({
                "name": cookie.name(),
                "value": cookie.value(),
                "domain": if domain.is_empty() { serde_json::Value::Null } else { serde_json::Value::String(domain) },
                "path": path,
                "httpOnly": cookie.http_only().unwrap_or(false),
                "secure": cookie.secure().unwrap_or(false),
                "sameSite": cookie.same_site().map(|s| format!("{:?}", s).to_ascii_lowercase()),
            }));
        }
    }
    out
}

fn parse_oauth_fragment(url: &Url) -> Option<(String, Option<String>, Option<i64>)> {
    let fragment = url.fragment()?;
    let synthetic = Url::parse(&format!("https://waluna.invalid/?{}", fragment)).ok()?;
    let mut access_token: Option<String> = None;
    let mut refresh_token: Option<String> = None;
    let mut expires_at_sec: Option<i64> = None;
    let mut expires_in_sec: Option<i64> = None;

    for (key, value) in synthetic.query_pairs() {
        match key.as_ref() {
            "access_token" if !value.trim().is_empty() => access_token = Some(value.into_owned()),
            "refresh_token" if !value.trim().is_empty() => refresh_token = Some(value.into_owned()),
            "expires_at" => expires_at_sec = value.parse::<i64>().ok(),
            "expires_in" => expires_in_sec = value.parse::<i64>().ok(),
            _ => {}
        }
    }

    let access_token = access_token?;
    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    let expires_at = expires_at_sec
        .filter(|v| *v > 0)
        .map(|v| v * 1000)
        .or_else(|| expires_in_sec.filter(|v| *v > 0).map(|v| now_ms + v * 1000));

    Some((access_token, refresh_token, expires_at))
}

fn cookie_snapshot_fingerprint(
    cookies: &[serde_json::Value],
    token_fragment: Option<&(String, Option<String>, Option<i64>)>,
) -> String {
    let mut pairs: Vec<String> = cookies
        .iter()
        .filter_map(|cookie| {
            let name = cookie.get("name")?.as_str()?;
            let value = cookie.get("value")?.as_str()?;
            Some(format!("{}={}", name, value))
        })
        .collect();
    pairs.sort();
    if let Some((access_token, _, _)) = token_fragment {
        pairs.push(format!("__fragment={}", access_token));
    }
    pairs.join(";")
}

fn has_candidate_auth_cookies(
    cookies: &[serde_json::Value],
    current_url: Option<&Url>,
    login_url: &Url,
) -> bool {
    let has_supabase_cookie = cookies.iter().any(|cookie| {
        cookie
            .get("name")
            .and_then(|v| v.as_str())
            .is_some_and(|name| name.starts_with("sb-") && name.contains("-auth-token"))
    });
    if has_supabase_cookie {
        let pending_pkce_exchange = current_url
            .and_then(|url| url.query())
            .is_some_and(|query| query.contains("code="));
        return !pending_pkce_exchange;
    }

    // Generic browser-cookie sources without Supabase: wait until navigated back onto target host
    // away from the initial login route and carrying non-empty session cookies.
    let same_host = current_url
        .and_then(|u| u.host_str())
        .zip(login_url.host_str())
        .is_some_and(|(cur, target)| cur == target || cur.ends_with(&format!(".{}", target)));
    let on_login_path = current_url.is_some_and(|u| u.path() == login_url.path());
    same_host && !on_login_path && !cookies.is_empty()
}

async fn persist_twicestans_session(
    native_api: &NativeApiRouter,
    source_id: &str,
    payload: serde_json::Value,
) -> Result<(), String> {
    for (action, body) in [("session", Some(payload.to_string())), ("test", None)] {
        let response = native_api.request(NativeApiRequest {
            method: "POST".into(),
            path: format!("/sources/{source_id}/auth/{action}"),
            headers: [("content-type".into(), "application/json".into())].into_iter().collect(),
            body,
        }).await.map_err(|_| "Não foi possível acessar a sessão local.".to_string())?;
        let ok = (200..300).contains(&response.status)
            && serde_json::from_str::<serde_json::Value>(&response.body)
                .ok().and_then(|response| response["ok"].as_bool()).unwrap_or(false);
        if !ok {
            return Err(if action == "session" {
                "Não foi possível salvar a sessão da Twicestans.".into()
            } else {
                "Login recebido, mas a nuvem da Twicestans não aceitou a sessão.".into()
            });
        }
    }
    Ok(())
}

#[tauri::command]
async fn waluna_open_source_auth_window<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, DesktopState>,
    source_id: String,
    switch_account: Option<bool>,
) -> Result<SourceAuthWindowStart, String> {
    let native_api = state
        .native_api
        .lock()
        .map_err(|_| "native API state lock poisoned".to_string())?
        .clone()
        .ok_or_else(|| "Waluna core is not running yet".to_string())?;

    let target = resolve_source_auth_target(&native_api, &source_id).await?;
    let reset_cookies = switch_account.unwrap_or(false);
    let twicestans = target.session_source_id == "anitsu";

    if let Some(existing) = app.get_webview_window(SOURCE_AUTH_WINDOW_LABEL) {
        if !reset_cookies {
            let _ = existing.unminimize();
            let _ = existing.show();
            let _ = existing.set_focus();
            return Ok(SourceAuthWindowStart {
                source_id,
                session_source_id: target.session_source_id,
                login_url: target.login_url,
                window_label: SOURCE_AUTH_WINDOW_LABEL,
            });
        }
        let _ = existing.close();
        for _ in 0..10 {
            if app.get_webview_window(SOURCE_AUTH_WINDOW_LABEL).is_none() {
                break;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
    }

    let mut cookie_urls: Vec<String> = if twicestans {
        SOURCE_AUTH_COOKIE_URLS.iter().map(|s| (*s).to_string()).collect()
    } else {
        Vec::new()
    };
    cookie_urls.push(target.login_url.clone());
    if let Some(ref test_url) = target.test_url {
        cookie_urls.push(test_url.clone());
    }

    if reset_cookies {
        if let Some(main_window) = app.get_webview_window("main") {
            let mut clear_urls = cookie_urls.clone();
            clear_urls.extend(DISCORD_COOKIE_URLS.iter().map(|s| (*s).to_string()));
            let _ = tauri::async_runtime::spawn_blocking(move || {
                clear_webview_cookies_for_urls(&main_window, &clear_urls);
            })
            .await;
        }
    }

    let (start_url, verifier) = if twicestans {
        let (url, verifier) = twicestans_auth::authorize()?;
        (url, Some(verifier))
    } else {
        let url = Url::parse(&target.login_url)
            .map_err(|err| format!("URL de login inválida: {err}"))?;
        (url, None)
    };
    let (callback_tx, callback_rx) = std::sync::mpsc::sync_channel(1);
    let source_icon = if twicestans { twicestans_auth::icon().await } else { None };

    let mut builder = WebviewWindowBuilder::new(
        &app,
        SOURCE_AUTH_WINDOW_LABEL,
        WebviewUrl::External(start_url.clone()),
    )
    .title(format!("Conectar {}", target.source_name))
    .inner_size(480.0, 700.0)
    .min_inner_size(400.0, 540.0)
    .background_color(Color(9, 9, 11, 255))
    .decorations(true)
    .transparent(false)
    .focused(true);

    if twicestans {
        builder = builder.on_navigation(move |url| {
            if let Some(result) = twicestans_auth::callback(url) {
                let _ = callback_tx.try_send(result);
                return false;
            }
            true
        });
        if let Some(icon) = source_icon {
            builder = builder.icon(icon).map_err(|err| err.to_string())?;
        }
    }

    if let Some(main_win) = app.get_webview_window("main") {
        if let (Ok(pos), Ok(size), Ok(scale)) = (
            main_win.outer_position(),
            main_win.outer_size(),
            main_win.scale_factor(),
        ) {
            let logical_x = pos.x as f64 / scale;
            let logical_y = pos.y as f64 / scale;
            let logical_w = size.width as f64 / scale;
            let logical_h = size.height as f64 / scale;
            let target_x = logical_x + ((logical_w - 480.0) / 2.0).max(0.0);
            let target_y = logical_y + ((logical_h - 700.0) / 2.0).max(0.0);
            builder = builder.position(target_x, target_y);
        } else {
            builder = builder.center();
        }
    } else {
        builder = builder.center();
    }

    apply_windows_webview_args(builder)
        .build()
        .map_err(|err| format!("Falha ao abrir janela de login: {}", err))?;

    let generation = SOURCE_AUTH_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let app_handle = app.clone();
    let requested_source_id = source_id.clone();
    let session_source_id = target.session_source_id.clone();

    // Dedicated OS thread: WebView2 cookie queries deadlock if executed on UI/handler threads.
    std::thread::spawn(move || {
        let started_at = Instant::now();
        let max_wait = Duration::from_secs(300);
        let mut last_rejected_fingerprint = String::new();
        let mut stale_reset_done = false;

        loop {
            std::thread::sleep(Duration::from_millis(450));
            if SOURCE_AUTH_GENERATION.load(Ordering::SeqCst) != generation {
                return;
            }
            if started_at.elapsed() > max_wait {
                break;
            }
            let Some(auth_window) = app_handle.get_webview_window(SOURCE_AUTH_WINDOW_LABEL) else {
                break;
            };

            if let Some(verifier) = verifier.as_ref() {
                let Ok(result) = callback_rx.try_recv() else {
                    continue;
                };
                let outcome = tauri::async_runtime::block_on(async {
                    let payload = twicestans_auth::exchange(&result?, verifier).await?;
                    if SOURCE_AUTH_GENERATION.load(Ordering::SeqCst) != generation
                        || app_handle.get_webview_window(SOURCE_AUTH_WINDOW_LABEL).is_none()
                    {
                        return Err("A janela de autenticação foi fechada.".to_string());
                    }
                    persist_twicestans_session(&native_api, &session_source_id, payload).await
                });
                if SOURCE_AUTH_GENERATION.load(Ordering::SeqCst) == generation {
                    let _ = app_handle.emit_to("main", "waluna:source-auth-complete", SourceAuthCompleteEvent {
                        source_id: session_source_id.clone(),
                        requested_source_id: requested_source_id.clone(),
                        ok: outcome.is_ok(),
                        cancelled: false,
                        cookie_count: 0,
                        error: outcome.err(),
                    });
                    let _ = auth_window.close();
                }
                return;
            }

            let current_url = auth_window.url().ok();
            let token_fragment = current_url.as_ref().and_then(parse_oauth_fragment);
            let cookies = collect_webview_cookies_for_urls(&auth_window, &cookie_urls);

            let ready = token_fragment.is_some()
                || has_candidate_auth_cookies(&cookies, current_url.as_ref(), &start_url);
            if !ready {
                continue;
            }

            let fingerprint = cookie_snapshot_fingerprint(&cookies, token_fragment.as_ref());
            if fingerprint.is_empty() || fingerprint == last_rejected_fingerprint {
                continue;
            }

            // Allow @supabase/ssr a brief beat to finish writing any chunked cookies.
            std::thread::sleep(Duration::from_millis(260));
            let cookies = collect_webview_cookies_for_urls(&auth_window, &cookie_urls);
            let captured_cookie_count = cookies.len();
            let current_url = auth_window.url().ok();
            let token_fragment = current_url.as_ref().and_then(parse_oauth_fragment);

            let session_payload = if let Some((access_token, refresh_token, expires_at)) =
                token_fragment.as_ref()
            {
                serde_json::json!({
                    "cookies": cookies,
                    "accessToken": access_token,
                    "refreshToken": refresh_token,
                    "expiresAt": expires_at,
                })
            } else {
                serde_json::json!({
                    "cookies": cookies,
                })
            };

            let save_res = tauri::async_runtime::block_on(native_api.request(NativeApiRequest {
                method: "POST".to_string(),
                path: format!("/sources/{}/auth/session", session_source_id),
                headers: [("content-type".to_string(), "application/json".to_string())]
                    .into_iter()
                    .collect(),
                body: Some(session_payload.to_string()),
            }));
            if save_res.is_err() {
                last_rejected_fingerprint = fingerprint;
                continue;
            }

            let test_res = tauri::async_runtime::block_on(native_api.request(NativeApiRequest {
                method: "POST".to_string(),
                path: format!("/sources/{}/auth/test", session_source_id),
                headers: HashMap::new(),
                body: None,
            }));

            let test_ok = test_res
                .as_ref()
                .ok()
                .and_then(|resp| serde_json::from_str::<serde_json::Value>(&resp.body).ok())
                .and_then(|json| json.get("ok").and_then(|v| v.as_bool()))
                .unwrap_or(false);

            if test_ok {
                let _ = app_handle.emit_to(
                    "main",
                    "waluna:source-auth-complete",
                    SourceAuthCompleteEvent {
                        source_id: session_source_id.clone(),
                        requested_source_id: requested_source_id.clone(),
                        ok: true,
                        cancelled: false,
                        cookie_count: captured_cookie_count,
                        error: None,
                    },
                );
                let _ = auth_window.close();
                return;
            }

            last_rejected_fingerprint = fingerprint;
            if !stale_reset_done && started_at.elapsed() < Duration::from_secs(4) {
                stale_reset_done = true;
                clear_webview_cookies_for_urls(&auth_window, &cookie_urls);
                let _ = auth_window.navigate(start_url.clone());
            }
        }

        if SOURCE_AUTH_GENERATION.load(Ordering::SeqCst) == generation {
            if let Some(auth_window) = app_handle.get_webview_window(SOURCE_AUTH_WINDOW_LABEL) {
                let _ = auth_window.close();
            }
            let _ = app_handle.emit_to(
                "main",
                "waluna:source-auth-complete",
                SourceAuthCompleteEvent {
                    source_id: session_source_id,
                    requested_source_id,
                    ok: false,
                    cancelled: true,
                    cookie_count: 0,
                    error: None,
                },
            );
        }
    });

    Ok(SourceAuthWindowStart {
        source_id,
        session_source_id: target.session_source_id,
        login_url: target.login_url,
        window_label: SOURCE_AUTH_WINDOW_LABEL,
    })
}

#[tauri::command]
fn waluna_focus_source_auth_window<R: Runtime>(app: AppHandle<R>) -> bool {
    let Some(window) = app.get_webview_window(SOURCE_AUTH_WINDOW_LABEL) else {
        return false;
    };
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
    true
}

#[tauri::command]
fn waluna_close_source_auth_window<R: Runtime>(app: AppHandle<R>) -> bool {
    let Some(window) = app.get_webview_window(SOURCE_AUTH_WINDOW_LABEL) else {
        return false;
    };
    let _ = window.close();
    true
}

#[tauri::command]
async fn waluna_clear_source_auth_cookies<R: Runtime>(
    app: AppHandle<R>,
    include_discord: Option<bool>,
) -> Result<(), String> {
    let Some(main_window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let mut urls: Vec<String> = SOURCE_AUTH_COOKIE_URLS
        .iter()
        .map(|s| (*s).to_string())
        .collect();
    if include_discord.unwrap_or(false) {
        urls.extend(DISCORD_COOKIE_URLS.iter().map(|s| (*s).to_string()));
    }
    let _ = tauri::async_runtime::spawn_blocking(move || {
        clear_webview_cookies_for_urls(&main_window, &urls);
    })
    .await;
    Ok(())
}

#[tauri::command]
async fn waluna_native_api(
    state: tauri::State<'_, DesktopState>,
    request: NativeApiRequest,
) -> Result<NativeApiResponse, String> {
    let native_api = state
        .native_api
        .lock()
        .map_err(|_| "native API state lock poisoned".to_string())?
        .clone()
        .ok_or_else(|| "Waluna core is not running yet".to_string())?;

    native_api.request(request).await.map_err(|error| {
        tracing::warn!(error = %error, "native API request failed");
        error.to_string()
    })
}

#[tauri::command]
fn waluna_cache_setup_info<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, DesktopState>,
) -> Result<CacheSetupInfo, String> {
    build_cache_setup_info(&app, &state.preferences_path).map_err(|err| err.to_string())
}

#[tauri::command]
async fn waluna_save_api_keys<R: Runtime>(
    app: AppHandle<R>,
    keys: DesktopApiKeys,
) -> Result<(), String> {
    let path = api_keys_path(&app).map_err(|err| err.to_string())?;
    let previous_tmdb = read_user_key(&path, "tmdb");
    let previous_fanart = read_user_key(&path, "fanartTv");
    let next_tmdb = clean_key(keys.tmdb.as_deref());
    let next_fanart = clean_key(keys.fanart_tv.as_deref());

    write_user_keys_file(&path, &keys).map_err(|err| err.to_string())?;

    if previous_tmdb != next_tmdb {
        match metadata_cache::invalidate_tmdb_dependent().await {
            Ok(affected) => tracing::info!(affected, "TMDB-dependent SQLite cache invalidated"),
            Err(error) => tracing::warn!(%error, "TMDB cache invalidation skipped"),
        }
    }
    if previous_fanart != next_fanart {
        match metadata_cache::invalidate_fanarttv_dependent().await {
            Ok(affected) => tracing::info!(affected, "Fanart-dependent SQLite cache invalidated"),
            Err(error) => tracing::warn!(%error, "Fanart cache invalidation skipped"),
        }
    }
    Ok(())
}

#[tauri::command]
async fn waluna_update_api_keys<R: Runtime>(
    app: AppHandle<R>,
    changes: Vec<DesktopApiKeyChange>,
) -> Result<DesktopApiKeyStatus, String> {
    let path = api_keys_path(&app).map_err(|err| err.to_string())?;
    let previous_tmdb = read_user_key(&path, "tmdb");
    let previous_fanart = read_user_key(&path, "fanartTv");
    update_user_keys_file(&path, &changes).map_err(|err| err.to_string())?;
    let next_tmdb = read_user_key(&path, "tmdb");
    let next_fanart = read_user_key(&path, "fanartTv");

    if previous_tmdb != next_tmdb {
        match metadata_cache::invalidate_tmdb_dependent().await {
            Ok(affected) => tracing::info!(affected, "TMDB-dependent SQLite cache invalidated"),
            Err(error) => tracing::warn!(%error, "TMDB cache invalidation skipped"),
        }
    }
    if previous_fanart != next_fanart {
        match metadata_cache::invalidate_fanarttv_dependent().await {
            Ok(affected) => tracing::info!(affected, "Fanart-dependent SQLite cache invalidated"),
            Err(error) => tracing::warn!(%error, "Fanart cache invalidation skipped"),
        }
    }

    read_user_keys_status(&path).map_err(|err| err.to_string())
}

#[tauri::command]
fn waluna_api_keys_status<R: Runtime>(app: AppHandle<R>) -> Result<DesktopApiKeyStatus, String> {
    read_user_keys_status(&api_keys_path(&app).map_err(|err| err.to_string())?)
        .map_err(|err| err.to_string())
}

#[tauri::command]
async fn waluna_test_api_key<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, DesktopState>,
    name: String,
    value: Option<String>,
) -> Result<serde_json::Value, String> {
    let (storage_name, provider) = match name.as_str() {
        "tmdb" => ("tmdb", "tmdb"),
        "fanartTv" => ("fanartTv", "fanarttv"),
        _ => return Err("Teste não disponível para esta integração".to_string()),
    };
    let key = clean_key(value.as_deref())
        .or_else(|| {
            api_keys_path(&app)
                .ok()
                .and_then(|path| read_user_key(&path, storage_name))
        })
        .ok_or_else(|| "Chave não configurada".to_string())?;
    let native_api = state
        .native_api
        .lock()
        .map_err(|_| "native API state lock poisoned".to_string())?
        .clone()
        .ok_or_else(|| "Waluna core is not running yet".to_string())?;
    let response = native_api
        .request(NativeApiRequest {
            method: "POST".to_string(),
            path: "/config/test_api_key".to_string(),
            headers: [("content-type".to_string(), "application/json".to_string())]
                .into_iter()
                .collect(),
            body: Some(serde_json::json!({ "provider": provider, "key": key }).to_string()),
        })
        .await
        .map_err(|error| error.to_string())?;
    serde_json::from_str(&response.body).map_err(|error| error.to_string())
}

#[tauri::command]
fn waluna_save_torrent_config<R: Runtime>(
    app: AppHandle<R>,
    config: DesktopTorrentConfig,
) -> Result<(), String> {
    let provider = match config.provider.trim().to_ascii_lowercase().as_str() {
        "nekobt" => TorrentProviderId::NekoBt,
        "nyaa" => TorrentProviderId::Nyaa,
        _ => return Err("Fonte de torrents inv\u{00e1}lida.".to_string()),
    };
    let path = api_keys_path(&app).map_err(|err| err.to_string())?;
    secrets::write_torrent_bootstrap_config(
        Some(&path),
        TorrentBootstrapConfig {
            provider,
            fallback_enabled: provider == TorrentProviderId::NekoBt && config.fallback_enabled,
        },
    )
    .map_err(|_| "Falha ao armazenar configura\u{00e7}\u{00e3}o de torrents.".to_string())?;

    if provider == TorrentProviderId::NekoBt {
        let api_key = clean_key(config.api_key.as_deref())
            .ok_or_else(|| "API key do nekoBT obrigat\u{00f3}ria.".to_string())?;
        secrets::write_nekobt_api_key(Some(&path), Some(&api_key))
            .map_err(|_| "Falha ao armazenar API key.".to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn waluna_test_nekobt_api_key(api_key: String) -> DesktopNekoBtTestResult {
    let Some(api_key) = clean_key(Some(&api_key)) else {
        return DesktopNekoBtTestResult {
            ok: false,
            code: "missing_api_key",
            message: "Informe a API key.",
        };
    };
    match NekoBtProvider::test_api_key(&api_key).await {
        NekoBtConnectionStatus::Connected => DesktopNekoBtTestResult {
            ok: true,
            code: "connected",
            message: "Conex\u{00e3}o realizada com sucesso.",
        },
        NekoBtConnectionStatus::InvalidApiKey => DesktopNekoBtTestResult {
            ok: false,
            code: "invalid_api_key",
            message: "API key inv\u{00e1}lida.",
        },
        NekoBtConnectionStatus::RateLimited | NekoBtConnectionStatus::Unavailable => {
            DesktopNekoBtTestResult {
                ok: false,
                code: "temporary",
                message: "nekoBT temporariamente indispon\u{00ed}vel.",
            }
        }
    }
}

static APPLYING_CACHE_DIR: AtomicBool = AtomicBool::new(false);

struct ResetBoolGuard(&'static AtomicBool);
impl Drop for ResetBoolGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

#[tauri::command]
async fn waluna_apply_cache_dir<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, DesktopState>,
    cache_dir: String,
) -> Result<DesktopBackendInfo, String> {
    if let Ok(existing) = current_backend_info(&state) {
        return Ok(existing);
    }
    if APPLYING_CACHE_DIR
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("Inicialização do armazenamento já está em andamento.".into());
    }
    let _in_flight = ResetBoolGuard(&APPLYING_CACHE_DIR);

    let cache_dir = validate_storage_root(normalize_storage_dir_input(&cache_dir))
        .map_err(|err| err.to_string())?;
    write_preferences(
        &state.preferences_path,
        &DesktopPreferences {
            storage_dir: Some(cache_dir.to_string_lossy().to_string()),
            cache_dir: Some(cache_dir.to_string_lossy().to_string()),
        },
    )
    .map_err(|err| err.to_string())?;

    MAIN_WINDOW_REVEALED.store(false, Ordering::SeqCst);
    MAIN_PAGE_LOADED.store(false, Ordering::SeqCst);
    let _ = create_splash_window(&app);

    let backend = match start_integrated_backend(&app, Some(cache_dir)).await {
        Ok(backend) => backend,
        Err(err) => {
            if let Some(splash) = app.get_webview_window("splashscreen") {
                let _ = splash.hide();
            }
            return Err(err.to_string());
        }
    };
    store_backend(&state, backend.info.clone(), backend.native_api)?;
    if let Err(err) = create_main_window(&app, &backend.info) {
        if let Some(splash) = app.get_webview_window("splashscreen") {
            let _ = splash.hide();
        }
        return Err(err.to_string());
    }

    if let Some(window) = app.get_webview_window("cache-setup") {
        let _ = window.close();
    }
    if let Some(window) = app.get_webview_window("setup") {
        let _ = window.close();
    }

    Ok(backend.info)
}

#[tauri::command]
fn waluna_clear_storage_preference(state: tauri::State<'_, DesktopState>) -> Result<(), String> {
    if state.preferences_path.exists() {
        fs::remove_file(&state.preferences_path).map_err(|err| err.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn waluna_relaunch<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
        let exe = std::env::current_exe().map_err(|err| err.to_string())?;
        let args: Vec<std::ffi::OsString> = std::env::args_os().skip(1).collect();
        std::process::Command::new(exe)
            .args(args)
            .creation_flags(CREATE_BREAKAWAY_FROM_JOB)
            .spawn()
            .map_err(|err| format!("Falha ao reiniciar Waluna: {err}"))?;
        app.exit(0);
        return Ok(());
    }
    #[cfg(not(windows))]
    {
        app.request_restart();
        Ok(())
    }
}

// ─── Setup Wizard Commands ──────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PathValidationResult {
    valid: bool,
    path: String,
    writable: bool,
    exists: bool,
    free_bytes: Option<u64>,
    free_label: String,
    error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DiagnosticCheck {
    id: String,
    label: String,
    status: String,
    message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SetupDiagnostics {
    os: String,
    arch: String,
    checks: Vec<DiagnosticCheck>,
    blocking_errors: u32,
    warnings: u32,
}

#[tauri::command]
fn setup_validate_path(path: String) -> Result<PathValidationResult, String> {
    let path = path.trim().to_string();
    if path.is_empty() {
        return Ok(PathValidationResult {
            valid: false,
            path,
            writable: false,
            exists: false,
            free_bytes: None,
            free_label: String::new(),
            error: Some("Informe um caminho para continuar.".into()),
        });
    }

    let normalized = normalize_storage_dir_input(&path);
    let path_str = normalized.to_string_lossy().to_string();

    #[cfg(windows)]
    {
        let invalid_chars = ['<', '>', '|', '?', '*'];
        if path_str.chars().any(|c| invalid_chars.contains(&c)) {
            return Ok(PathValidationResult {
                valid: false,
                path: path_str,
                writable: false,
                exists: false,
                free_bytes: None,
                free_label: String::new(),
                error: Some("O caminho contém caracteres inválidos (< > | ? *).".into()),
            });
        }
    }

    let exists = normalized.exists();
    let (free_bytes, _total) = disk_space_for_path(&normalized).unwrap_or((None, None));
    let free_label = free_bytes.map(format_bytes).unwrap_or_default();

    let writable = match fs::create_dir_all(&normalized) {
        Ok(_) => {
            let test_file = normalized.join(".waluna-write-test");
            let can_write = fs::write(&test_file, b"ok").is_ok();
            let _ = fs::remove_file(&test_file);
            can_write
        }
        Err(_) => false,
    };

    let error = if !writable {
        Some("Não foi possível escrever nesse diretório. Escolha uma pasta com permissão de leitura e escrita.".into())
    } else {
        None
    };

    Ok(PathValidationResult {
        valid: writable,
        path: path_str,
        writable,
        exists,
        free_bytes,
        free_label,
        error,
    })
}

#[tauri::command]
fn setup_run_diagnostics<R: Runtime>(app: AppHandle<R>) -> Result<SetupDiagnostics, String> {
    let mut checks = Vec::new();
    let os = if cfg!(windows) {
        "Windows"
    } else if cfg!(target_os = "macos") {
        "macOS"
    } else {
        "Linux"
    };
    let arch = std::env::consts::ARCH;

    let data_dir = app.path().app_data_dir().ok();
    checks.push(DiagnosticCheck {
        id: "app_data_dir".into(),
        label: "Diretório de dados do app".into(),
        status: if data_dir.is_some() { "ok" } else { "error" }.into(),
        message: data_dir
            .as_ref()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or("Não encontrado".into()),
    });

    if let Some(ref dir) = data_dir {
        let _ = fs::create_dir_all(dir);
        let test = dir.join(".waluna-diag-test");
        let writable = fs::write(&test, b"ok").is_ok();
        let _ = fs::remove_file(&test);
        checks.push(DiagnosticCheck {
            id: "write_permission".into(),
            label: "Permissão de escrita".into(),
            status: if writable { "ok" } else { "error" }.into(),
            message: if writable {
                "OK".into()
            } else {
                "Sem permissão de escrita".into()
            },
        });
    }

    let port_available =
        cfg!(not(debug_assertions)) || std::net::TcpListener::bind("127.0.0.1:8080").is_ok();
    checks.push(DiagnosticCheck {
        id: "port_8080".into(),
        label: if cfg!(debug_assertions) {
            "Porta 8080 (servidor local)"
        } else {
            "Porta local dinâmica"
        }
        .into(),
        status: if port_available { "ok" } else { "warn" }.into(),
        message: if cfg!(not(debug_assertions)) {
            "Selecionada automaticamente ao iniciar".into()
        } else if port_available {
            "Disponível".into()
        } else {
            "Em uso — outra porta será usada".into()
        },
    });

    let libmpv_found = mpv::runtime_available(&app);
    checks.push(DiagnosticCheck {
        id: "libmpv".into(),
        label: "libmpv (reprodução desktop)".into(),
        status: if libmpv_found { "ok" } else { "warn" }.into(),
        message: if libmpv_found {
            "Encontrado".into()
        } else {
            "Não encontrado — instale o runtime libmpv para reproduzir vídeos".into()
        },
    });

    let (free, _) = disk_space_for_path(&PathBuf::from(if cfg!(windows) { "C:\\" } else { "/" }))
        .unwrap_or((None, None));
    let low_space = free.map(|f| f < 1_073_741_824).unwrap_or(false);
    checks.push(DiagnosticCheck {
        id: "disk_space".into(),
        label: "Espaço em disco (sistema)".into(),
        status: if low_space { "warn" } else { "ok" }.into(),
        message: free.map(format_bytes).unwrap_or("Não verificado".into()),
    });

    let blocking_errors = checks.iter().filter(|c| c.status == "error").count() as u32;
    let warnings = checks.iter().filter(|c| c.status == "warn").count() as u32;

    Ok(SetupDiagnostics {
        os: os.into(),
        arch: arch.into(),
        checks,
        blocking_errors,
        warnings,
    })
}

// ─── Main ───────────────────────────────────────────────────────────────────────

static MAIN_WINDOW_REVEALED: AtomicBool = AtomicBool::new(false);
static MAIN_PAGE_LOADED: AtomicBool = AtomicBool::new(false);

fn main() {
    if let Err(error) = bind_children_to_process_lifetime() {
        eprintln!("Warning: could not attach child-lifetime job: {error}");
    }

    tauri::Builder::default()
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    suspend_and_hide_main_window(window.app_handle());
                    return;
                }
            }

            if window.label() == "splashscreen"
                && matches!(event, WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed)
                && !MAIN_WINDOW_REVEALED.load(Ordering::Relaxed)
            {
                waluna_back::infra::media::kill_all_ffmpeg();
                window.app_handle().exit(0);
                return;
            }

            // When any window is closing or destroyed, force-kill every FFmpeg
            // child the integrated backend spawned. The backend runs in-process,
            // so a transcode still running at exit would otherwise orphan an
            // `ffmpeg.exe` that keeps consuming CPU/RAM after the app is gone.
            if matches!(event, WindowEvent::Destroyed)
                && matches!(window.label(), "main" | "setup" | "splashscreen")
            {
                waluna_back::infra::media::kill_all_ffmpeg();
            }
        })
        .setup(|app| {
            let preferences_path = app.path().app_data_dir()?.join("desktop-preferences.json");
            let api_keys_path = api_keys_path(app)?;
            std::env::set_var("WALUNA_USER_KEYS_FILE", &api_keys_path);
            let startup_cache_dir = resolve_startup_cache_dir(app, &preferences_path)?;
            let log_dir = resolve_startup_log_dir(app, startup_cache_dir.as_ref())?;
            let logging_init = core::init_tracing_with_log_dir(log_dir);
            tracing::info!(
                log_dir = %logging_init.log_dir.display(),
                installed = logging_init.installed,
                already_initialized = logging_init.already_initialized,
                "Waluna desktop setup started"
            );
            app.manage(mpv::DesktopMpv::default());
            app.manage(DesktopState {
                backend_info: Mutex::new(None),
                native_api: Mutex::new(None),
                preferences_path: preferences_path.clone(),
            });
            setup_tray(app)?;

            if let Some(cache_dir) = startup_cache_dir {
                create_splash_window(app)?;
                let app_handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    match start_integrated_backend(&app_handle, Some(cache_dir)).await {
                        Ok(backend) => {
                            let state = app_handle.state::<DesktopState>();
                            if let Err(err) = store_backend(&state, backend.info.clone(), backend.native_api) {
                                tracing::error!(error = %err, "Failed to store integrated backend state");
                                app_handle.exit(1);
                                return;
                            }
                            let window_handle = app_handle.clone();
                            let backend_info = backend.info;
                            if let Err(err) = app_handle.run_on_main_thread(move || {
                                if let Err(window_err) = create_main_window(&window_handle, &backend_info) {
                                    tracing::error!(error = %window_err, "Failed to create main window");
                                    window_handle.exit(1);
                                }
                            }) {
                                tracing::error!(error = %err, "Failed to schedule main window creation");
                                app_handle.exit(1);
                            }
                        }
                        Err(err) => {
                            tracing::error!(error = %err, "Failed to start integrated backend");
                            app_handle.exit(1);
                        }
                    }
                });
            } else {
                create_cache_setup_window(app, &preferences_path)?;
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            mpv::waluna_mpv_open,
            mpv::waluna_mpv_frame,
            mpv::waluna_mpv_state,
            mpv::waluna_mpv_control,
            mpv::waluna_mpv_close,
            waluna_native_api,
            waluna_reveal_main_window,
            waluna_cache_setup_info,
            waluna_save_api_keys,
            waluna_update_api_keys,
            waluna_api_keys_status,
            waluna_test_api_key,
            waluna_save_torrent_config,
            waluna_test_nekobt_api_key,
            waluna_apply_cache_dir,
            waluna_clear_storage_preference,
            waluna_open_source_auth_window,
            waluna_focus_source_auth_window,
            waluna_close_source_auth_window,
            waluna_clear_source_auth_cookies,
            waluna_relaunch,
            setup_validate_path,
            setup_run_diagnostics
        ])
        .run(tauri::generate_context!())
        .expect("error while running Waluna desktop");
}

fn setup_tray(app: &mut tauri::App) -> anyhow::Result<()> {
    let open = MenuItem::with_id(app, "open", "Abrir Waluna", true, None::<&str>)?;
    let library = MenuItem::with_id(app, "library", "Biblioteca", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Configurações", true, None::<&str>)?;
    let separator_one = PredefinedMenuItem::separator(app)?;
    let hide = MenuItem::with_id(app, "hide", "Ocultar", true, None::<&str>)?;
    let separator_two = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Sair do Waluna", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &open,
            &library,
            &settings,
            &separator_one,
            &hide,
            &separator_two,
            &quit,
        ],
    )?;

    let icon = app
        .default_window_icon()
        .cloned()
        .ok_or_else(|| anyhow::anyhow!("default window icon unavailable"))?;

    TrayIconBuilder::with_id("waluna-tray")
        .icon(icon)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main_window(app),
            "library" => show_main_route(app, "/library"),
            "settings" => show_main_route(app, "/settings"),
            "hide" => {
                suspend_and_hide_main_window(app);
            }
            "quit" => {
                waluna_back::infra::media::kill_all_ffmpeg();
                tauri::async_runtime::block_on(waluna_back::api::handlers::torrent::shutdown());
                app.exit(0);
            }
            _ => {}
        })
        .build(app)?;

    // Future custom Steam-like quick-menu hook:
    // create a hidden, borderless `quick-menu` WebviewWindow here and toggle it
    // from `on_tray_icon_event` instead of relying only on the native tray menu.

    Ok(())
}

fn suspend_and_hide_main_window<R: Runtime>(app: &AppHandle<R>) {
    // Closing to tray must not leave a hidden player, CSS animation, or media
    // pipeline consuming CPU. Dispatch normal pause events so React/player
    // lifecycle handlers persist progress before the WebView is hidden.
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let _ = window.eval(
        r#"document.documentElement.setAttribute("data-waluna-window-hidden", "true");
window.dispatchEvent(new CustomEvent("waluna:desktop-hidden"));
document.querySelectorAll("video").forEach(function(video) {
  try { video.pause(); } catch (_) {}
});"#,
    );
    waluna_back::infra::media::kill_all_ffmpeg();
    let _ = window.hide();
}

fn show_main_route<R: Runtime>(app: &AppHandle<R>, route: &str) {
    show_main_window(app);
    if let Some(window) = app.get_webview_window("main") {
        let script = format!(
            "window.location.href = {};",
            serde_json::to_string(route).unwrap_or_else(|_| "\"/\"".to_string())
        );
        let _ = window.eval(&script);
    }
}

fn reveal_main_and_close_splash<R: Runtime>(app: &AppHandle<R>) {
    MAIN_WINDOW_REVEALED.store(true, Ordering::SeqCst);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
        let _ = window.eval(
            r#"document.documentElement.removeAttribute("data-waluna-window-hidden");
window.dispatchEvent(new CustomEvent("waluna:desktop-shown"));"#,
        );
    }
    if let Some(splash) = app.get_webview_window("splashscreen") {
        let _ = splash.close();
    }
}

#[tauri::command]
fn waluna_reveal_main_window<R: Runtime>(app: AppHandle<R>) {
    reveal_main_and_close_splash(&app);
}

fn show_main_window<R: Runtime>(app: &AppHandle<R>) {
    reveal_main_and_close_splash(app);
}

// ─── Process-tree lifetime cleanup ─────────────────────────────────────────────

/// Binds Waluna and every descendant (WebView2, FFmpeg and ffprobe) to one
/// Windows Job Object with `KILL_ON_JOB_CLOSE`, so closing the desktop app
/// terminates all children cleanly without leaving orphan background processes
/// or artificially capping WebView2/FFmpeg memory or CPU.
#[cfg(windows)]
fn bind_children_to_process_lifetime() -> Result<(), String> {
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_BREAKAWAY_OK, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    use windows_sys::Win32::System::Threading::GetCurrentProcess;

    unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() {
            return Err(format!(
                "CreateJobObjectW failed with Windows error {}",
                GetLastError()
            ));
        }

        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        info.BasicLimitInformation.LimitFlags =
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_BREAKAWAY_OK;

        if SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &info as *const _ as *const std::ffi::c_void,
            std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        ) == 0
        {
            let error = GetLastError();
            CloseHandle(job);
            return Err(format!(
                "setting KILL_ON_JOB_CLOSE failed with Windows error {}",
                error
            ));
        }

        if AssignProcessToJobObject(job, GetCurrentProcess()) == 0 {
            let error = GetLastError();
            CloseHandle(job);
            return Err(format!(
                "assigning Waluna to its lifetime job failed with Windows error {}",
                error
            ));
        }

        // Intentionally keep the handle open for the lifetime of the process.
        // Children inherit membership, not the handle itself.
        Ok(())
    }
}

#[cfg(not(windows))]
fn bind_children_to_process_lifetime() -> Result<(), String> {
    Ok(())
}

// ─── WebView Media Config ───────────────────────────────────────────────────────

#[cfg(windows)]
fn windows_webview_media_browser_args() -> String {
    const ENV_KEY: &str = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS";
    const FEATURE_ENV_KEY: &str = "WALUNA_WEBVIEW2_MEDIA_FEATURES";
    const GPU_MODE_ENV_KEY: &str = "WALUNA_GPU_MODE";
    let existing = std::env::var(ENV_KEY).unwrap_or_default();
    let extra_features = std::env::var(FEATURE_ENV_KEY).unwrap_or_default();
    let gpu_mode = parse_waluna_gpu_mode(std::env::var(GPU_MODE_ENV_KEY).ok().as_deref());
    build_windows_webview_media_browser_args(&existing, &extra_features, gpu_mode)
}

#[cfg(windows)]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum WalunaGpuMode {
    /// Let WebView2 and the installed graphics driver select supported paths.
    Auto,
    /// Opt-in benchmark mode. Never bypasses Chromium's driver blocklist.
    Experimental,
}

#[cfg(windows)]
fn parse_waluna_gpu_mode(value: Option<&str>) -> WalunaGpuMode {
    match value.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
        Some("experimental") => WalunaGpuMode::Experimental,
        _ => WalunaGpuMode::Auto,
    }
}

#[cfg(windows)]
fn build_windows_webview_media_browser_args(
    existing: &str,
    extra_features: &str,
    gpu_mode: WalunaGpuMode,
) -> String {
    const DEFAULT_DISABLED_FEATURES: &[&str] = &["msWebOOUI", "msPdfOOUI"];
    const MEDIA_FEATURES: &[&str] = &["PlatformHEVCDecoderSupport"];
    const EXPERIMENTAL_FLAGS: &[&str] = &["--enable-gpu-rasterization", "--enable-zero-copy"];

    let mut args: Vec<String> = existing
        .split_whitespace()
        .filter(|a| !a.trim().is_empty())
        .map(ToOwned::to_owned)
        .collect();

    for feature in DEFAULT_DISABLED_FEATURES {
        append_comma_flag_value(&mut args, "--disable-features=", feature);
    }

    let mut features: Vec<String> = MEDIA_FEATURES.iter().map(|f| f.to_string()).collect();
    features.extend(
        extra_features
            .split(',')
            .map(str::trim)
            .filter(|f| !f.is_empty())
            .map(ToOwned::to_owned),
    );
    for feature in features {
        append_comma_flag_value(&mut args, "--enable-features=", &feature);
    }

    if gpu_mode == WalunaGpuMode::Experimental {
        for flag in EXPERIMENTAL_FLAGS {
            if !args.iter().any(|a| a == flag) {
                args.push((*flag).to_string());
            }
        }
    }

    args.join(" ")
}

#[cfg(windows)]
fn append_comma_flag_value(args: &mut Vec<String>, prefix: &str, value: &str) {
    if let Some(flag) = args.iter_mut().find(|a| a.starts_with(prefix)) {
        let values = flag.strip_prefix(prefix).unwrap_or_default();
        if !values.split(',').map(str::trim).any(|e| e == value) {
            if !flag.ends_with('=') {
                flag.push(',');
            }
            flag.push_str(value);
        }
    } else {
        args.push(format!("{}{}", prefix, value));
    }
}

// ─── Window Creation ────────────────────────────────────────────────────────────

fn apply_windows_webview_args<'a, R: Runtime, M: Manager<R>>(
    builder: WebviewWindowBuilder<'a, R, M>,
) -> WebviewWindowBuilder<'a, R, M> {
    // WebView2 requires every window sharing Waluna's user data directory to
    // pass identical browser arguments, otherwise creating the second WebView
    // fails with HRESULT 0x8007139F.
    #[cfg(windows)]
    {
        builder.additional_browser_args(&windows_webview_media_browser_args())
    }
    #[cfg(not(windows))]
    {
        builder
    }
}

fn create_splash_window<R: Runtime, M: Manager<R>>(app: &M) -> anyhow::Result<()> {
    if app.get_webview_window("splashscreen").is_some() {
        return Ok(());
    }

    let builder = WebviewWindowBuilder::new(app, "splashscreen", WebviewUrl::App("splash.html".into()))
        .title("Waluna")
        .inner_size(340.0, 260.0)
        .resizable(false)
        .center()
        .background_color(Color(9, 9, 11, 255))
        .decorations(false)
        .transparent(false)
        .shadow(true);

    apply_windows_webview_args(builder).build()?;

    Ok(())
}

fn create_main_window<R: Runtime, M: Manager<R>>(
    app: &M,
    backend_info: &DesktopBackendInfo,
) -> anyhow::Result<()> {
    if app.get_webview_window("main").is_some() {
        return Ok(());
    }

    let init_script = format!(
        r#"window.__WALUNA_DESKTOP = true; window.__WALUNA_DESKTOP_SETUP_DONE__ = true; window.__WALUNA_DESKTOP_API_URL__ = {}; window.__WALUNA_BACKEND_INFO__ = {};
// Inject window controls immediately before React loads
(function(){{
  var interactiveSel = "button,a,input,textarea,select,summary,[role='button'],[role='link'],[contenteditable='true'],[data-waluna-no-window-drag]";
  function canEarlyDrag(e) {{
    if (document.documentElement && document.documentElement.dataset.walunaWindowControls === 'on') return false;
    if (e.defaultPrevented || e.button !== 0 || e.clientY > 40) return false;
    var t = e.target;
    return !(t && t.closest && t.closest(interactiveSel));
  }}
  function onEarlyMouseDown(e) {{
    if (e.detail > 1 || !canEarlyDrag(e)) return;
    e.preventDefault();
    var w = window.__TAURI__ && window.__TAURI__.window;
    if (w && w.getCurrentWindow) w.getCurrentWindow().startDragging();
  }}
  function onEarlyDblClick(e) {{
    if (!canEarlyDrag(e)) return;
    e.preventDefault();
    var w = window.__TAURI__ && window.__TAURI__.window;
    if (w && w.getCurrentWindow) w.getCurrentWindow().toggleMaximize();
  }}
  window.addEventListener('mousedown', onEarlyMouseDown, true);
  window.addEventListener('dblclick', onEarlyDblClick, true);

  function mountEarlyControls() {{
    if (window.__walunaEarlyMounted || !document.documentElement || !document.body) return;
    if (document.documentElement.dataset.walunaWindowControls === 'on') return;
    window.__walunaEarlyMounted = true;
    var css = document.createElement('style');
    css.textContent = `
      .__wc{{position:fixed;top:8px;right:8px;z-index:99999;display:flex;gap:4px;-webkit-app-region:no-drag}}
      .__wc button{{width:32px;height:32px;display:flex;align-items:center;justify-content:center;border-radius:6px;background:transparent;border:none;color:#d4d4d8;cursor:pointer;transition:background .12s,color .12s}}
      .__wc button:hover{{background:rgba(255,255,255,.1);color:#fff}}
      .__wc .x:hover{{background:rgba(239,68,68,.8);color:#fff}}
    `;
    (document.head||document.documentElement).appendChild(css);

    var div = document.createElement('div');
    div.className = '__wc';
    div.setAttribute('data-waluna-early-controls','1');
    div.innerHTML = '<button><svg width=16 height=16 viewBox="0 0 24 24" fill=none stroke=currentColor stroke-width=2 stroke-linecap=round stroke-linejoin=round><path d="M5 12h14"/></svg></button><button><svg width=16 height=16 viewBox="0 0 24 24" fill=none stroke=currentColor stroke-width=2 stroke-linecap=round stroke-linejoin=round><rect width=18 height=18 x=3 y=3 rx=2"/></svg></button><button class=x><svg width=16 height=16 viewBox="0 0 24 24" fill=none stroke=currentColor stroke-width=2 stroke-linecap=round stroke-linejoin=round><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>';
    document.body.appendChild(div);

    window.__wMin = function(){{ var w=window.__TAURI__&&window.__TAURI__.window; if(w)w.getCurrentWindow().minimize(); }};
    window.__wMax = function(){{ var w=window.__TAURI__&&window.__TAURI__.window; if(w)w.getCurrentWindow().toggleMaximize(); }};
    window.__wClose = function(){{ var w=window.__TAURI__&&window.__TAURI__.window; if(w)w.getCurrentWindow().close(); }};
    div.children[0].addEventListener('click', window.__wMin);
    div.children[1].addEventListener('click', window.__wMax);
    div.children[2].addEventListener('click', window.__wClose);

    var cleanup = function() {{
      if (document.documentElement.dataset.walunaWindowControls !== 'on') return false;
      div.remove();
      css.remove();
      window.removeEventListener('mousedown', onEarlyMouseDown, true);
      window.removeEventListener('dblclick', onEarlyDblClick, true);
      return true;
    }};
    if (!cleanup()) {{
      var obs = new MutationObserver(function(){{ if (cleanup()) obs.disconnect(); }});
      obs.observe(document.documentElement, {{attributes:true,attributeFilter:['data-waluna-window-controls'],subtree:false}});
    }}
  }}
  if (document.documentElement && document.body) mountEarlyControls();
  else document.addEventListener('DOMContentLoaded', mountEarlyControls, {{once:true}});
}})();"#,
        serde_json::to_string(&backend_info.api_url)?,
        serde_json::to_string(backend_info)?
    );

    MAIN_WINDOW_REVEALED.store(false, Ordering::SeqCst);
    MAIN_PAGE_LOADED.store(false, Ordering::SeqCst);

    let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Waluna Desktop")
        .inner_size(1280.0, 720.0)
        .min_inner_size(960.0, 600.0)
        .visible(false)
        .background_color(Color(9, 9, 11, 255))
        .decorations(false)
        .transparent(false)
        .on_page_load(|window, payload| {
            if matches!(payload.event(), PageLoadEvent::Started) {
                mpv::close_document(window.app_handle().clone());
            }
            if matches!(payload.event(), PageLoadEvent::Finished) {
                MAIN_PAGE_LOADED.store(true, Ordering::SeqCst);
            }
        })
        .initialization_script(init_script);

    apply_windows_webview_args(builder).build()?;

    let handle = app.app_handle().clone();
    std::thread::spawn(move || {
        // Never yank away the splash screen while Vite / WebView2 is still loading
        // index.html (which leaves a blank #09090b window with no drag controls).
        // Wait for the document to load plus a grace window for React's reveal IPC,
        // capped only by an extended hard timeout in case WebView2 itself stalls.
        let started = Instant::now();
        let mut page_loaded_at: Option<Instant> = None;
        let post_load_grace = Duration::from_secs(8);
        let hard_cap = if cfg!(debug_assertions) {
            Duration::from_secs(45)
        } else {
            Duration::from_secs(15)
        };

        loop {
            if MAIN_WINDOW_REVEALED.load(Ordering::Relaxed) {
                return;
            }
            if MAIN_PAGE_LOADED.load(Ordering::Relaxed) && page_loaded_at.is_none() {
                page_loaded_at = Some(Instant::now());
            }
            let loaded_grace_expired = page_loaded_at
                .is_some_and(|loaded_at| loaded_at.elapsed() >= post_load_grace);
            if loaded_grace_expired || started.elapsed() >= hard_cap {
                tracing::warn!(
                    page_loaded = MAIN_PAGE_LOADED.load(Ordering::Relaxed),
                    elapsed_ms = started.elapsed().as_millis() as u64,
                    "Revealing main window via fallback timeout"
                );
                reveal_main_and_close_splash(&handle);
                return;
            }
            std::thread::sleep(Duration::from_millis(200));
        }
    });
    Ok(())
}

fn create_cache_setup_window<R: Runtime, M: Manager<R>>(
    app: &M,
    preferences_path: &Path,
) -> anyhow::Result<()> {
    let setup_info = build_cache_setup_info(app, preferences_path)?;
    let init_script = format!(
        r#"window.__WALUNA_CACHE_SETUP__ = {};"#,
        serde_json::to_string(&setup_info)?
    );

    let builder = WebviewWindowBuilder::new(app, "setup", WebviewUrl::App("setup.html".into()))
        .title("Waluna Setup")
        .inner_size(920.0, 700.0)
        .min_inner_size(780.0, 620.0)
        .resizable(true)
        .center()
        .background_color(Color(7, 7, 9, 255))
        .decorations(false)
        .transparent(false)
        .initialization_script(&init_script);

    apply_windows_webview_args(builder).build()?;
    Ok(())
}

// ─── Backend Startup ────────────────────────────────────────────────────────────

async fn start_integrated_backend<R: Runtime, M: Manager<R>>(
    app: &M,
    storage_dir: Option<PathBuf>,
) -> anyhow::Result<StartedDesktopBackend> {
    let mut config = AppConfig::load();
    apply_resource_overrides(app, &mut config);

    // Packaged desktop builds use an OS-assigned loopback port. Port 8080 is
    // intentionally kept for `tauri dev`, where a stable URL helps debugging.
    #[cfg(not(debug_assertions))]
    {
        config.server.port = 0;
    }

    let paths = resolve_core_paths(app, storage_dir)?;
    migrate_legacy_desktop_database(app, &paths)?;
    let options = CoreOptions::desktop(config, paths.clone());
    let server = core::spawn_integrated_http(options).await?;
    let logs_dir = logging::active_log_dir().unwrap_or_else(|| paths.data_dir.join("logs"));

    Ok(StartedDesktopBackend {
        info: DesktopBackendInfo {
            api_url: server.api_url.clone(),
            data_dir: paths.data_dir.to_string_lossy().to_string(),
            cache_dir: paths.cache_dir.to_string_lossy().to_string(),
            logs_dir: logs_dir.to_string_lossy().to_string(),
            database_path: paths.database_path.to_string_lossy().to_string(),
            plugins_dir: paths.plugins_dir.to_string_lossy().to_string(),
            port_report: server.port_report.clone(),
        },
        native_api: server.native_api,
    })
}

fn resolve_core_paths<R: Runtime, M: Manager<R>>(
    app: &M,
    storage_dir_override: Option<PathBuf>,
) -> anyhow::Result<CoreRuntimePaths> {
    let default_data_dir = app.path().app_data_dir()?;
    let default_cache_dir = app.path().app_cache_dir()?;
    let (data_dir, cache_dir) = if let Some(storage_dir) = storage_dir_override {
        (storage_dir.clone(), storage_dir.join("cache"))
    } else {
        (default_data_dir, default_cache_dir)
    };
    let mut paths = CoreRuntimePaths::desktop(data_dir.clone(), cache_dir);

    let user_sources_dir = data_dir.join("sources");
    let debug_project_sources_dir = if cfg!(debug_assertions) {
        find_project_dir("sources")
    } else {
        None
    };

    if debug_project_sources_dir.is_none() && !user_sources_dir.exists() {
        if let Some(bundled) = find_resource_or_project_dir(app, "sources") {
            if let Err(e) = copy_dir_recursive(&bundled, &user_sources_dir) {
                tracing::warn!(
                    bundled = %bundled.display(),
                    target = %user_sources_dir.display(),
                    error = %e,
                    "failed to seed sources directory"
                );
            }
        }
    }

    if let Some(sources_dir) = debug_project_sources_dir {
        paths.sources_dir = Some(sources_dir);
    } else if user_sources_dir.exists() {
        if let Err(error) = twicestans_auth::migrate_sources(&user_sources_dir) {
            tracing::warn!(%error, "failed to migrate Twicestans sources");
        }
        paths.sources_dir = Some(user_sources_dir);
    } else if let Some(sources_dir) = find_resource_or_project_dir(app, "sources") {
        paths.sources_dir = Some(sources_dir);
    }

    Ok(paths)
}

fn resolve_startup_cache_dir<R: Runtime, M: Manager<R>>(
    _app: &M,
    preferences_path: &Path,
) -> anyhow::Result<Option<PathBuf>> {
    if let Ok(raw) = std::env::var("WALUNA_STORAGE_DIR") {
        let raw = raw.trim();
        if !raw.is_empty() {
            return validate_storage_root(normalize_storage_dir_input(raw)).map(Some);
        }
    }

    if let Ok(raw) = std::env::var("WALUNA_CACHE_DIR") {
        let raw = raw.trim();
        if !raw.is_empty() {
            return validate_storage_root(legacy_cache_dir_to_storage_root(
                normalize_storage_dir_input(raw),
            ))
            .map(Some);
        }
    }

    if let Ok(preferences) = read_preferences(preferences_path) {
        if let Some(storage_dir) = preferences.storage_dir.filter(|p| !p.trim().is_empty()) {
            let configured_path = normalize_storage_dir_input(storage_dir.trim());
            if !configured_path.exists() {
                return Ok(None);
            }
            match validate_storage_root(configured_path) {
                Ok(path) => return Ok(Some(path)),
                Err(_) => return Ok(None),
            }
        } else if preferences
            .cache_dir
            .as_deref()
            .map(|p| !p.trim().is_empty())
            .unwrap_or(false)
        {
            return Ok(None);
        }
    }

    Ok(None)
}

fn resolve_startup_log_dir<R: Runtime, M: Manager<R>>(
    app: &M,
    startup_storage_dir: Option<&PathBuf>,
) -> anyhow::Result<PathBuf> {
    if let Ok(raw) = std::env::var("WALUNA_LOG_DIR") {
        let raw = raw.trim();
        if !raw.is_empty() {
            return Ok(PathBuf::from(raw));
        }
    }

    Ok(startup_storage_dir
        .map(|dir| dir.join("logs"))
        .unwrap_or(app.path().app_data_dir()?.join("logs")))
}

fn api_keys_path<R: Runtime, M: Manager<R>>(app: &M) -> anyhow::Result<PathBuf> {
    Ok(app.path().app_data_dir()?.join("userkeys.json"))
}

fn write_user_keys_file(path: &Path, keys: &DesktopApiKeys) -> anyhow::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }

    let mut root = fs::read_to_string(path)
        .ok()
        .and_then(|content| serde_json::from_str::<serde_json::Value>(&content).ok())
        .and_then(|value| value.as_object().cloned())
        .unwrap_or_default();
    update_user_key(&mut root, "fanartTv", keys.fanart_tv.as_deref());
    update_user_key(&mut root, "tmdb", keys.tmdb.as_deref());
    root.remove("omdb");
    root.remove("tvdb");
    fs::write(
        path,
        serde_json::to_vec_pretty(&serde_json::Value::Object(root))?,
    )?;
    Ok(())
}

fn update_user_keys_file(path: &Path, changes: &[DesktopApiKeyChange]) -> anyhow::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }

    let mut root = fs::read_to_string(path)
        .ok()
        .and_then(|content| serde_json::from_str::<serde_json::Value>(&content).ok())
        .and_then(|value| value.as_object().cloned())
        .unwrap_or_default();

    root.remove("omdb");
    root.remove("tvdb");

    for change in changes {
        let storage_name = match change.name.as_str() {
            "fanartTv" => "fanartTv",
            "tmdb" => "tmdb",
            _ => anyhow::bail!("unknown API key integration"),
        };
        update_user_key(&mut root, storage_name, change.value.as_deref());
    }

    fs::write(
        path,
        serde_json::to_vec_pretty(&serde_json::Value::Object(root))?,
    )?;
    Ok(())
}

fn read_user_keys_status(path: &Path) -> anyhow::Result<DesktopApiKeyStatus> {
    let root = fs::read_to_string(path)
        .ok()
        .and_then(|content| serde_json::from_str::<serde_json::Value>(&content).ok())
        .unwrap_or_default();

    Ok(DesktopApiKeyStatus {
        fanart_tv: has_user_key(&root, "fanartTv"),
        tmdb: has_user_key(&root, "tmdb"),
    })
}

fn read_user_key(path: &Path, name: &str) -> Option<String> {
    let root = fs::read_to_string(path)
        .ok()
        .and_then(|content| serde_json::from_str::<serde_json::Value>(&content).ok())?;
    clean_key(
        root.get(name)
            .and_then(|section| section.get("apiKey"))
            .and_then(serde_json::Value::as_str),
    )
}

fn has_user_key(root: &serde_json::Value, name: &str) -> bool {
    root.get(name)
        .and_then(|section| section.get("apiKey"))
        .and_then(serde_json::Value::as_str)
        .is_some_and(|key| !key.trim().is_empty())
}

fn update_user_key(
    root: &mut serde_json::Map<String, serde_json::Value>,
    name: &str,
    value: Option<&str>,
) {
    if let Some(api_key) = clean_key(value) {
        root.insert(name.to_string(), serde_json::json!({ "apiKey": api_key }));
    } else {
        root.remove(name);
    }
}

fn clean_key(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
}

// ─── Cache Setup Info ───────────────────────────────────────────────────────────

fn build_cache_setup_info<R: Runtime, M: Manager<R>>(
    app: &M,
    preferences_path: &Path,
) -> anyhow::Result<CacheSetupInfo> {
    let data_dir = app.path().app_data_dir()?;
    let default_cache_dir = app.path().app_cache_dir()?;
    let default_storage_dir = data_dir.clone();
    let candidates = storage_candidates(&default_storage_dir, &default_cache_dir);
    let suggested_cache_dirs = candidates.iter().map(|c| c.path.clone()).collect();

    Ok(CacheSetupInfo {
        data_dir: data_dir.to_string_lossy().to_string(),
        default_storage_dir: default_storage_dir.to_string_lossy().to_string(),
        default_cache_dir: default_cache_dir.to_string_lossy().to_string(),
        preferences_path: preferences_path.to_string_lossy().to_string(),
        candidates,
        suggested_cache_dirs,
    })
}

fn storage_candidates(
    default_storage_dir: &Path,
    default_cache_dir: &Path,
) -> Vec<StorageCandidate> {
    let mut paths = Vec::new();

    if cfg!(windows) {
        for drive in ["D", "E", "F", "G", "C"] {
            if Path::new(&format!("{}:\\", drive)).exists() {
                paths.push(PathBuf::from(format!("{}:\\Waluna", drive)));
            }
        }
    } else {
        if let Ok(home) = std::env::var("HOME") {
            let home = PathBuf::from(home);
            paths.push(home.join(".local").join("share").join("waluna"));
            paths.push(home.join("Waluna"));
        }
    }
    paths.push(default_storage_dir.to_path_buf());

    let mut candidates: Vec<_> = dedupe_paths(paths)
        .into_iter()
        .map(|p| build_storage_candidate(p, default_storage_dir, default_cache_dir))
        .collect();

    let best = candidates
        .iter()
        .filter(|c| !c.is_default)
        .filter_map(|c| c.free_bytes.map(|f| (c.path.clone(), f)))
        .max_by_key(|(_, f)| *f)
        .map(|(p, _)| p);

    if let Some(best_path) = best {
        for c in &mut candidates {
            c.recommended = c.path == best_path;
        }
    } else if let Some(first) = candidates.first_mut() {
        first.recommended = true;
    }

    candidates
}

fn build_storage_candidate(
    path: PathBuf,
    default_storage_dir: &Path,
    default_cache_dir: &Path,
) -> StorageCandidate {
    let path_string = path.to_string_lossy().to_string();
    let is_default = normalize_path(path.clone())
        == normalize_path(default_storage_dir.to_path_buf())
        || normalize_path(path.clone()) == normalize_path(default_cache_dir.to_path_buf());
    let (free_bytes, total_bytes) = disk_space_for_path(&path).unwrap_or((None, None));
    let label = if is_default {
        "Padrão do sistema".to_string()
    } else if let Some(drive) = windows_drive_label(&path) {
        format!("Disco {}", drive)
    } else {
        "Pasta local".to_string()
    };
    let description = if is_default {
        "AppData do usuário atual".to_string()
    } else {
        "Storage do Waluna".to_string()
    };

    StorageCandidate {
        path: path_string,
        label,
        description,
        free_bytes,
        total_bytes,
        free_label: free_bytes
            .map(format_bytes)
            .unwrap_or_else(|| "Espaço indisponível".to_string()),
        recommended: false,
        is_default,
    }
}

// ─── Path Utilities ─────────────────────────────────────────────────────────────

fn validate_storage_root(path: PathBuf) -> anyhow::Result<PathBuf> {
    if path.as_os_str().is_empty() {
        anyhow::bail!("storage path is empty");
    }
    fs::create_dir_all(&path)?;
    let resolved = strip_windows_verbatim_prefix(path.canonicalize().unwrap_or(path));
    for dir in [
        resolved.join("data"),
        resolved.join("data").join("plugins"),
        resolved.join("cache"),
        resolved.join("cache").join("downloads"),
        resolved.join("cache").join("hls"),
        resolved.join("cache").join("subtitles"),
        resolved.join("cache").join("tmdb"),
        resolved.join("cache").join("direct"),
        resolved.join("cache").join("images"),
        resolved.join("cache").join("metadata"),
        resolved.join("logs"),
    ] {
        fs::create_dir_all(dir)?;
    }

    let write_test = resolved.join(".waluna-write-test");
    fs::write(&write_test, b"ok")?;
    let _ = fs::remove_file(write_test);
    Ok(resolved)
}

fn normalize_storage_dir_input(raw: &str) -> PathBuf {
    let trimmed = raw.trim().trim_matches('"');
    if cfg!(windows) && trimmed.len() == 2 {
        let bytes = trimmed.as_bytes();
        if bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
            return PathBuf::from(format!("{}\\Waluna", trimmed.to_ascii_uppercase()));
        }
    }
    PathBuf::from(trimmed)
}

fn legacy_cache_dir_to_storage_root(path: PathBuf) -> PathBuf {
    if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
        if name.eq_ignore_ascii_case("cache") {
            if let Some(parent) = path.parent() {
                return parent.to_path_buf();
            }
        }
    }
    path
}

fn dedupe_paths(values: Vec<PathBuf>) -> Vec<PathBuf> {
    let mut deduped: Vec<PathBuf> = Vec::new();
    for value in values {
        let normalized = normalize_path(value.clone());
        if !deduped
            .iter()
            .any(|item| normalize_path(item.clone()) == normalized)
        {
            deduped.push(value);
        }
    }
    deduped
}

fn normalize_path(path: PathBuf) -> PathBuf {
    strip_windows_verbatim_prefix(path.canonicalize().unwrap_or(path))
}

fn strip_windows_verbatim_prefix(path: PathBuf) -> PathBuf {
    if !cfg!(windows) {
        return path;
    }
    let raw = path.to_string_lossy();
    if let Some(stripped) = raw.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{}", stripped));
    }
    if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        return PathBuf::from(stripped);
    }
    path
}

// ─── Disk Space ─────────────────────────────────────────────────────────────────

fn disk_space_for_path(path: &Path) -> Option<(Option<u64>, Option<u64>)> {
    disk_space_for_path_inner(path).map(|(free, total)| (Some(free), Some(total)))
}

#[cfg(windows)]
fn disk_space_for_path_inner(path: &Path) -> Option<(u64, u64)> {
    use std::{ffi::OsStr, iter::once, os::windows::ffi::OsStrExt};
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;

    let drive = windows_drive_label(path)?;
    let root: Vec<u16> = OsStr::new(&format!("{drive}:\\"))
        .encode_wide()
        .chain(once(0))
        .collect();
    let mut free_for_user = 0_u64;
    let mut total = 0_u64;

    // Query the filesystem directly. The former PowerShell/CIM probe spawned a
    // console process for every storage candidate during first-run setup, which
    // was both expensive and could visibly flash a terminal on some Windows PCs.
    let success = unsafe {
        GetDiskFreeSpaceExW(
            root.as_ptr(),
            &mut free_for_user,
            &mut total,
            std::ptr::null_mut(),
        )
    };
    if success == 0 {
        return None;
    }
    Some((free_for_user, total))
}

#[cfg(not(windows))]
fn disk_space_for_path_inner(path: &Path) -> Option<(u64, u64)> {
    let probe = path
        .ancestors()
        .find(|c| c.exists())
        .unwrap_or_else(|| Path::new("/"));
    let output = std::process::Command::new("df")
        .args(["-k", probe.to_str()?])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let line = stdout.lines().nth(1)?;
    let parts: Vec<_> = line.split_whitespace().collect();
    let total_kb = parts.get(1)?.parse::<u64>().ok()?;
    let free_kb = parts.get(3)?.parse::<u64>().ok()?;
    Some((free_kb * 1024, total_kb * 1024))
}

fn windows_drive_label(path: &Path) -> Option<String> {
    let raw = path.to_string_lossy();
    let bytes = raw.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Some((bytes[0] as char).to_ascii_uppercase().to_string());
    }
    None
}

fn format_bytes(bytes: u64) -> String {
    const GIB: f64 = 1024.0 * 1024.0 * 1024.0;
    const TIB: f64 = GIB * 1024.0;
    let b = bytes as f64;
    if b >= TIB {
        format!("{:.1} TB livres", b / TIB)
    } else {
        format!("{:.1} GB livres", b / GIB)
    }
}

// ─── Preferences & State ────────────────────────────────────────────────────────

fn read_preferences(path: &Path) -> anyhow::Result<DesktopPreferences> {
    let content = fs::read_to_string(path)?;
    Ok(serde_json::from_str(&content)?)
}

fn write_preferences(path: &Path, preferences: &DesktopPreferences) -> anyhow::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, serde_json::to_vec_pretty(preferences)?)?;
    Ok(())
}

fn current_backend_info(state: &DesktopState) -> Result<DesktopBackendInfo, String> {
    state
        .backend_info
        .lock()
        .map_err(|_| "backend state lock poisoned".to_string())?
        .clone()
        .ok_or_else(|| "Waluna core is not running yet".to_string())
}

fn store_backend(
    state: &DesktopState,
    backend_info: DesktopBackendInfo,
    native_api: NativeApiRouter,
) -> Result<(), String> {
    {
        let mut guard = state
            .backend_info
            .lock()
            .map_err(|_| "backend state lock poisoned".to_string())?;
        *guard = Some(backend_info);
    }
    {
        let mut guard = state
            .native_api
            .lock()
            .map_err(|_| "native API state lock poisoned".to_string())?;
        *guard = Some(native_api);
    }
    Ok(())
}

// ─── Resource & Project Discovery ───────────────────────────────────────────────

fn apply_resource_overrides<R: Runtime, M: Manager<R>>(app: &M, config: &mut AppConfig) {
    if let Some(ffmpeg_dir) = find_resource_or_project_dir(app, "ffmpeg") {
        config.media.ffmpeg_path = ffmpeg_dir
            .join("bin")
            .join(executable_name("ffmpeg"))
            .to_string_lossy()
            .to_string();
        config.media.ffprobe_path = ffmpeg_dir
            .join("bin")
            .join(executable_name("ffprobe"))
            .to_string_lossy()
            .to_string();
    }
    if let Some(bundled_path) = find_bundled_resource(app, "config.toml") {
        if let Some(bundled) = AppConfig::load_from(&bundled_path) {
            if config
                .discord
                .app_id
                .as_deref()
                .unwrap_or("")
                .trim()
                .is_empty()
            {
                config.discord.app_id = bundled.discord.app_id;
            }
        }
    }
}

fn find_bundled_resource<R: Runtime, M: Manager<R>>(app: &M, name: &str) -> Option<PathBuf> {
    if let Ok(resource_dir) = app.path().resource_dir() {
        let candidate = resource_dir.join(name);
        if candidate.exists() {
            return Some(candidate);
        }
    }
    None
}

fn executable_name(name: &str) -> String {
    if cfg!(windows) {
        format!("{}.exe", name)
    } else {
        name.to_string()
    }
}

fn find_resource_or_project_dir<R: Runtime, M: Manager<R>>(app: &M, name: &str) -> Option<PathBuf> {
    if let Ok(resource_dir) = app.path().resource_dir() {
        let candidate = resource_dir.join(name);
        if candidate.exists() {
            return Some(candidate);
        }
    }
    find_project_dir(name)
}

fn find_project_dir(name: &str) -> Option<PathBuf> {
    // In debug builds, prefer the real project directory over any copy Tauri
    // bundles next to the executable (e.g. `target/debug/sources`). Using the
    // project copy means editing a source file takes effect on app restart
    // without needing a full rebuild to refresh the bundled resources.
    if cfg!(debug_assertions) {
        let manifest_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        if let Some(project_root) = manifest_dir.parent().and_then(|p| p.parent()) {
            let candidate = project_root.join(name);
            if candidate.exists() {
                return Some(normalize_path(candidate));
            }
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            let mut dir = exe_dir.to_path_buf();
            for _ in 0..6 {
                let candidate = dir.join(name);
                // Skip copies that live inside a build output directory so a stale
                // bundled copy never shadows the real project sources.
                let inside_target = candidate
                    .components()
                    .any(|component| component.as_os_str() == "target");
                if candidate.exists() && !inside_target {
                    return Some(normalize_path(candidate));
                }
                if !dir.pop() {
                    break;
                }
            }
        }
    }

    let manifest_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    if let Some(project_root) = manifest_dir.parent().and_then(|p| p.parent()) {
        let candidate = project_root.join(name);
        if candidate.exists() {
            return Some(normalize_path(candidate));
        }
    }

    let cwd = std::env::current_dir().ok()?;
    [
        cwd.join(name),
        cwd.join("..").join(name),
        cwd.join("..").join("..").join(name),
        cwd.join("server").join(name),
        cwd.join("..").join("server").join(name),
        cwd.join("..").join("..").join("server").join(name),
    ]
    .into_iter()
    .map(normalize_path)
    .find(|p| p.exists())
}

// ─── Migration & Misc ───────────────────────────────────────────────────────────

fn migrate_legacy_desktop_database<R: Runtime, M: Manager<R>>(
    app: &M,
    paths: &CoreRuntimePaths,
) -> anyhow::Result<()> {
    if !legacy_data_import_enabled() {
        return Ok(());
    }
    let legacy_db = app.path().app_data_dir()?.join("data").join("waluna.db");
    if normalize_path(legacy_db.clone()) == normalize_path(paths.database_path.clone()) {
        return Ok(());
    }
    if paths.database_path.exists() || !legacy_db.exists() {
        return Ok(());
    }
    if let Some(parent) = paths.database_path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::copy(&legacy_db, &paths.database_path)?;
    for suffix in ["-wal", "-shm"] {
        let src = PathBuf::from(format!("{}{}", legacy_db.to_string_lossy(), suffix));
        let dst = PathBuf::from(format!(
            "{}{}",
            paths.database_path.to_string_lossy(),
            suffix
        ));
        if src.exists() && !dst.exists() {
            let _ = fs::copy(src, dst);
        }
    }
    Ok(())
}

fn legacy_data_import_enabled() -> bool {
    std::env::var("WALUNA_IMPORT_LEGACY_DATA")
        .ok()
        .map(|v| matches!(v.trim(), "1" | "true" | "TRUE" | "yes" | "YES"))
        .unwrap_or(false)
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let dest_path = dst.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir_recursive(&entry.path(), &dest_path)?;
        } else {
            fs::copy(entry.path(), &dest_path)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn webview_gpu_auto_does_not_force_or_disable_acceleration() {
        let args = build_windows_webview_media_browser_args(
            "--remote-debugging-port=9222",
            "",
            WalunaGpuMode::Auto,
        );

        assert!(args.contains("--remote-debugging-port=9222"));
        assert!(args.contains("PlatformHEVCDecoderSupport"));
        assert!(!args.contains("--disable-gpu-rasterization"));
        assert!(!args.contains("--disable-gpu-memory-buffer-video-frames"));
        assert!(!args.contains("--enable-gpu-rasterization"));
        assert!(!args.contains("--enable-zero-copy"));
        assert!(!args.contains("--ignore-gpu-blocklist"));
    }

    #[cfg(windows)]
    #[test]
    fn webview_gpu_experimental_is_explicit_and_keeps_driver_safety() {
        let args = build_windows_webview_media_browser_args(
            "--remote-debugging-port=9222",
            "WebCodecsVideoFrame",
            WalunaGpuMode::Experimental,
        );

        assert!(args.contains("--enable-gpu-rasterization"));
        assert!(args.contains("--enable-zero-copy"));
        assert!(args.contains("WebCodecsVideoFrame"));
        assert!(!args.contains("--ignore-gpu-blocklist"));
        assert_eq!(parse_waluna_gpu_mode(None), WalunaGpuMode::Auto);
        assert_eq!(
            parse_waluna_gpu_mode(Some("experimental")),
            WalunaGpuMode::Experimental
        );
        assert_eq!(parse_waluna_gpu_mode(Some("unsafe")), WalunaGpuMode::Auto);
    }

    #[test]
    fn generic_key_update_preserves_torrent_secrets() {
        let mut root = serde_json::json!({
            "nekobt": { "apiKey": "secret" },
            "torrent": { "provider": "nekobt" }
        })
        .as_object()
        .unwrap()
        .clone();
        update_user_key(&mut root, "tmdb", Some("tmdb-key"));
        assert_eq!(root["nekobt"]["apiKey"], "secret");
        assert_eq!(root["torrent"]["provider"], "nekobt");
        assert_eq!(root["tmdb"]["apiKey"], "tmdb-key");
    }

    #[cfg(windows)]
    #[test]
    fn disk_space_probe_uses_native_windows_api() {
        let system_drive = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".to_string());
        let root = PathBuf::from(format!("{}\\", system_drive.trim_end_matches('\\')));
        let (free, total) =
            disk_space_for_path_inner(&root).expect("system drive must be queryable");

        assert!(total > 0);
        assert!(free <= total);
    }

    #[test]
    fn parses_oauth_hash_fragment_and_auth_cookies() {
        let callback = Url::parse(
            "https://anitsu.moe/#access_token=jwt.token&refresh_token=rt.value&expires_at=1900000000",
        )
        .unwrap();
        let (access, refresh, expires_at) = parse_oauth_fragment(&callback).unwrap();
        assert_eq!(access, "jwt.token");
        assert_eq!(refresh.as_deref(), Some("rt.value"));
        assert_eq!(expires_at, Some(1_900_000_000_000));

        let login_url = Url::parse("https://anitsu.moe/login/").unwrap();
        let ready_url = Url::parse("https://anitsu.moe/").unwrap();
        let pkce_url = Url::parse("https://anitsu.moe/?code=123").unwrap();
        let cookies = vec![serde_json::json!({
            "name": "sb-auth-auth-token",
            "value": "base64-abc"
        })];

        assert!(has_candidate_auth_cookies(&cookies, Some(&ready_url), &login_url));
        assert!(!has_candidate_auth_cookies(&cookies, Some(&pkce_url), &login_url));
        assert!(!cookie_snapshot_fingerprint(&cookies, None).is_empty());
    }
}
