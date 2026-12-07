use super::{apply_windows_webview_args, current_backend_info, source_auth_pkce, DesktopState};
use serde::Serialize;
use std::{
    collections::{HashMap, HashSet},
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{
    window::Color, AppHandle, Emitter, Manager, Runtime, Url, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};
use waluna_back::core::{NativeApiRequest, NativeApiRouter};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct SourceAuthWindowStart {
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

static SOURCE_AUTH_GENERATION: AtomicU64 = AtomicU64::new(0);
static SOURCE_AUTH_TARGET: Mutex<Option<String>> = Mutex::new(None);

struct ResolvedSourceAuthTarget {
    session_source_id: String,
    source_name: String,
    login_url: String,
    icon_url: Option<String>,
    auth: waluna_back::infra::sources::types::SourceAuthConfig,
}

impl ResolvedSourceAuthTarget {
    fn cookie_urls(&self) -> Vec<String> {
        std::iter::once(&self.login_url)
            .chain(self.auth.test_url.iter())
            .chain(self.auth.renew_url.iter())
            .cloned()
            .collect()
    }
}

async fn source_info(
    native_api: &NativeApiRouter,
    source_id: &str,
) -> Result<waluna_back::infra::sources::SourceInfo, String> {
    let response = native_api
        .request(NativeApiRequest {
            method: "GET".to_string(),
            path: format!("/sources/{}", urlencoding::encode(source_id)),
            headers: HashMap::new(),
            body: None,
        })
        .await
        .map_err(|error| error.to_string())?;
    let payload: serde_json::Value =
        serde_json::from_str(&response.body).map_err(|error| error.to_string())?;
    serde_json::from_value(payload["data"].clone())
        .map_err(|_| format!("Source '{}' não encontrada", source_id))
}

async fn resolve_source_auth_target(
    native_api: &NativeApiRouter,
    source_id: &str,
) -> Result<ResolvedSourceAuthTarget, String> {
    let source = source_info(native_api, source_id).await?;
    if !source.has_auth {
        return Err(format!("Source '{}' não usa autenticação", source_id));
    }
    let session_source_id = source
        .auth_session_source
        .filter(|id| !id.trim().is_empty())
        .unwrap_or_else(|| source.id.clone());
    let auth = if session_source_id == source.id
        || source
            .auth
            .as_ref()
            .is_some_and(|auth| auth.desktop.is_some())
    {
        source.auth
    } else {
        source_info(native_api, &session_source_id)
            .await?
            .auth
            .or(source.auth)
    }
    .ok_or_else(|| "A source não declarou autenticação.".to_string())?;
    let login_url = auth
        .login_url
        .clone()
        .filter(|url| !url.trim().is_empty())
        .ok_or_else(|| format!("Source '{}' não declarou URL de login", source_id))?;
    Ok(ResolvedSourceAuthTarget {
        session_source_id,
        source_name: source.name,
        login_url,
        icon_url: source.icon_url,
        auth,
    })
}

async fn source_window_icon(api_url: &str, icon_url: &str) -> Option<tauri::image::Image<'static>> {
    let mut endpoint = Url::parse(api_url).ok()?.join("/images/proxy").ok()?;
    endpoint.query_pairs_mut().append_pair("url", icon_url);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .ok()?;
    let bytes = client
        .get(endpoint)
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?
        .bytes()
        .await
        .ok()?;
    tauri::image::Image::from_bytes(&bytes)
        .ok()
        .map(tauri::image::Image::to_owned)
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
        .and_then(|v| v.checked_mul(1000))
        .or_else(|| {
            let lifetime = expires_in_sec.filter(|v| *v > 0)?.checked_mul(1000)?;
            now_ms.checked_add(lifetime)
        });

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

async fn persist_source_session(
    native_api: &NativeApiRouter,
    source_id: &str,
    payload: serde_json::Value,
) -> Result<(), String> {
    for (action, body) in [("session", Some(payload.to_string())), ("test", None)] {
        let response = native_api
            .request(NativeApiRequest {
                method: "POST".into(),
                path: format!("/sources/{}/auth/{action}", urlencoding::encode(source_id)),
                headers: [("content-type".into(), "application/json".into())]
                    .into_iter()
                    .collect(),
                body,
            })
            .await
            .map_err(|_| "Não foi possível acessar a sessão local.".to_string())?;
        let ok = (200..300).contains(&response.status)
            && serde_json::from_str::<serde_json::Value>(&response.body)
                .ok()
                .and_then(|response| response["ok"].as_bool())
                .unwrap_or(false);
        if !ok {
            return Err(if action == "session" {
                "Não foi possível salvar a sessão da source.".into()
            } else {
                "Login recebido, mas a source não aceitou a sessão.".into()
            });
        }
    }
    Ok(())
}

#[tauri::command]
pub(super) async fn waluna_open_source_auth_window<R: Runtime>(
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
    let pkce = source_auth_pkce::PkceLogin::from_source(&target.auth)?;

    if let Some(existing) = app.get_webview_window(SOURCE_AUTH_WINDOW_LABEL) {
        let same_source = SOURCE_AUTH_TARGET
            .lock()
            .ok()
            .is_some_and(|id| id.as_deref() == Some(source_id.as_str()));
        if same_source && !reset_cookies {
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
        SOURCE_AUTH_GENERATION.fetch_add(1, Ordering::SeqCst);
        let _ = existing.close();
        for _ in 0..10 {
            if app.get_webview_window(SOURCE_AUTH_WINDOW_LABEL).is_none() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }

    let cookie_urls = target.cookie_urls();
    let cookie_origins: Vec<_> = cookie_urls
        .iter()
        .filter_map(|url| Url::parse(url).ok().map(|url| url.origin()))
        .collect();

    if reset_cookies {
        if let Some(main_window) = app.get_webview_window("main") {
            let mut clear_urls = cookie_urls.clone();
            if let Some(account_url) = target
                .auth
                .desktop
                .as_ref()
                .and_then(|auth| auth.account_url.clone())
            {
                clear_urls.push(account_url);
            }
            let _ = tauri::async_runtime::spawn_blocking(move || {
                clear_webview_cookies_for_urls(&main_window, &clear_urls);
            })
            .await;
        }
    }

    let start_url = match &pkce {
        Some(login) => login.authorization_url.clone(),
        None => Url::parse(&target.login_url)
            .ok()
            .filter(|url| matches!(url.scheme(), "http" | "https") && url.host().is_some())
            .ok_or_else(|| "URL de login inválida.".to_string())?,
    };
    let (callback_tx, callback_rx) = std::sync::mpsc::sync_channel(1);
    let source_icon = match (
        current_backend_info(&state).ok(),
        target.icon_url.as_deref(),
    ) {
        (Some(backend), Some(icon)) => source_window_icon(&backend.api_url, icon).await,
        _ => None,
    };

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

    if let Some(redirect_url) = pkce.as_ref().map(|login| login.redirect_url.clone()) {
        builder = builder.on_navigation(move |url| {
            if let Some(result) = source_auth_pkce::callback(&redirect_url, url) {
                let _ = callback_tx.try_send(result);
                return false;
            }
            true
        });
    }
    if let Some(icon) = source_icon {
        builder = builder.icon(icon).map_err(|err| err.to_string())?;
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

    if let Ok(mut open) = SOURCE_AUTH_TARGET.lock() {
        *open = Some(source_id.clone());
    }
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

            if let Some(login) = pkce.as_ref() {
                let Ok(result) = callback_rx.try_recv() else {
                    continue;
                };
                let outcome = tauri::async_runtime::block_on(async {
                    let payload = login.exchange(&result?).await?;
                    if SOURCE_AUTH_GENERATION.load(Ordering::SeqCst) != generation
                        || app_handle
                            .get_webview_window(SOURCE_AUTH_WINDOW_LABEL)
                            .is_none()
                    {
                        return Err("A janela de autenticação foi fechada.".to_string());
                    }
                    persist_source_session(&native_api, &session_source_id, payload).await
                });
                if SOURCE_AUTH_GENERATION.load(Ordering::SeqCst) == generation {
                    let _ = app_handle.emit_to(
                        "main",
                        "waluna:source-auth-complete",
                        SourceAuthCompleteEvent {
                            source_id: session_source_id.clone(),
                            requested_source_id: requested_source_id.clone(),
                            ok: outcome.is_ok(),
                            cancelled: false,
                            cookie_count: 0,
                            error: outcome.err(),
                        },
                    );
                    let _ = auth_window.close();
                }
                return;
            }

            let current_url = auth_window.url().ok();
            let token_fragment = current_url
                .as_ref()
                .filter(|url| cookie_origins.contains(&url.origin()))
                .and_then(parse_oauth_fragment);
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
            let token_fragment = current_url
                .as_ref()
                .filter(|url| cookie_origins.contains(&url.origin()))
                .and_then(parse_oauth_fragment);

            let session_payload =
                if let Some((access_token, refresh_token, expires_at)) = token_fragment.as_ref() {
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

            if SOURCE_AUTH_GENERATION.load(Ordering::SeqCst) != generation {
                return;
            }
            if tauri::async_runtime::block_on(persist_source_session(
                &native_api,
                &session_source_id,
                session_payload,
            ))
            .is_ok()
            {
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
pub(super) fn waluna_focus_source_auth_window<R: Runtime>(app: AppHandle<R>) -> bool {
    let Some(window) = app.get_webview_window(SOURCE_AUTH_WINDOW_LABEL) else {
        return false;
    };
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
    true
}

#[tauri::command]
pub(super) fn waluna_close_source_auth_window<R: Runtime>(app: AppHandle<R>) -> bool {
    let Some(window) = app.get_webview_window(SOURCE_AUTH_WINDOW_LABEL) else {
        return false;
    };
    let _ = window.close();
    true
}

#[tauri::command]
pub(super) async fn waluna_clear_source_auth_cookies<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, DesktopState>,
    source_id: String,
) -> Result<(), String> {
    let Some(main_window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let native_api = state
        .native_api
        .lock()
        .map_err(|_| "native API state lock poisoned".to_string())?
        .clone()
        .ok_or_else(|| "Waluna core is not running yet".to_string())?;
    let urls = resolve_source_auth_target(&native_api, &source_id)
        .await?
        .cookie_urls();
    let _ = tauri::async_runtime::spawn_blocking(move || {
        clear_webview_cookies_for_urls(&main_window, &urls);
    })
    .await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_oauth_hash_fragment_and_auth_cookies() {
        let callback = Url::parse(
            "https://source.example.invalid/#access_token=jwt.token&refresh_token=rt.value&expires_at=1900000000",
        )
        .unwrap();
        let (access, refresh, expires_at) = parse_oauth_fragment(&callback).unwrap();
        assert_eq!(access, "jwt.token");
        assert_eq!(refresh.as_deref(), Some("rt.value"));
        assert_eq!(expires_at, Some(1_900_000_000_000));

        let login_url = Url::parse("https://source.example.invalid/login/").unwrap();
        let ready_url = Url::parse("https://source.example.invalid/").unwrap();
        let pkce_url = Url::parse("https://source.example.invalid/?code=123").unwrap();
        let cookies = vec![serde_json::json!({
            "name": "sb-auth-auth-token",
            "value": "base64-abc"
        })];

        assert!(has_candidate_auth_cookies(
            &cookies,
            Some(&ready_url),
            &login_url
        ));
        assert!(!has_candidate_auth_cookies(
            &cookies,
            Some(&pkce_url),
            &login_url
        ));
        assert!(!cookie_snapshot_fingerprint(&cookies, None).is_empty());
    }
}
