use super::{apply_windows_webview_args, DesktopState};
use serde::Serialize;
use std::{
    collections::HashMap,
    sync::atomic::{AtomicU64, Ordering},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{
    window::Color, AppHandle, Emitter, Manager, Runtime, Url, WebviewUrl, WebviewWindowBuilder,
};
use waluna_back::core::{NativeApiRequest, NativeApiRouter};

const ANILIST_AUTH_WINDOW_LABEL: &str = "anilist-auth";
static ANILIST_AUTH_GENERATION: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct AnilistAuthWindowStart {
    profile_id: String,
    authorize_url: String,
    window_label: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AnilistAuthCompleteEvent {
    profile_id: String,
    ok: bool,
    cancelled: bool,
    error: Option<String>,
}

#[derive(Debug, Clone)]
enum CapturedAuthCallback {
    Token {
        access_token: String,
        expires_in_secs: Option<i64>,
    },
    Denied(String),
}

fn parse_anilist_callback(url: &Url) -> Option<CapturedAuthCallback> {
    if let Some(fragment) = url.fragment() {
        let mut access_token = None;
        let mut expires_in_secs = None;
        let mut error_msg = None;
        for (key, value) in url::form_urlencoded::parse(fragment.as_bytes()) {
            match key.as_ref() {
                "access_token" if !value.trim().is_empty() => {
                    access_token = Some(value.into_owned());
                }
                "expires_in" => {
                    expires_in_secs = value.trim().parse::<i64>().ok();
                }
                "error" | "error_description" if !value.trim().is_empty() => {
                    error_msg = Some(value.into_owned());
                }
                _ => {}
            }
        }
        if let Some(token) = access_token {
            return Some(CapturedAuthCallback::Token {
                access_token: token,
                expires_in_secs,
            });
        }
        if let Some(err) = error_msg {
            return Some(CapturedAuthCallback::Denied(err));
        }
    }

    if let Some(query) = url.query() {
        for (key, value) in url::form_urlencoded::parse(query.as_bytes()) {
            if matches!(key.as_ref(), "error" | "error_description") && !value.trim().is_empty() {
                return Some(CapturedAuthCallback::Denied(value.into_owned()));
            }
        }
    }

    None
}

async fn persist_anilist_token(
    native_api: &NativeApiRouter,
    profile_id: &str,
    access_token: String,
    expires_in_secs: Option<i64>,
    sync_direction: Option<String>,
    conflict_policy: Option<String>,
) -> Result<(), String> {
    let token_expires_at = expires_in_secs.and_then(|secs| {
        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .ok()?
            .as_millis() as i64;
        Some(now_ms.saturating_add(secs.saturating_mul(1000)))
    });

    let body = serde_json::json!({
        "accessToken": access_token,
        "tokenExpiresAt": token_expires_at,
        "syncDirection": sync_direction,
        "conflictPolicy": conflict_policy,
    })
    .to_string();

    let mut headers = HashMap::new();
    headers.insert("content-type".to_string(), "application/json".to_string());

    let response = native_api
        .request(NativeApiRequest {
            method: "POST".to_string(),
            path: format!(
                "/profiles/{}/anilist-sync/auth",
                urlencoding::encode(profile_id)
            ),
            headers,
            body: Some(body),
        })
        .await
        .map_err(|_| "Não foi possível salvar a sessão do AniList.".to_string())?;

    let ok = (200..300).contains(&response.status)
        && serde_json::from_str::<serde_json::Value>(&response.body)
            .ok()
            .and_then(|v| v["ok"].as_bool())
            .unwrap_or(false);

    if !ok {
        let err = serde_json::from_str::<serde_json::Value>(&response.body)
            .ok()
            .and_then(|v| v["error"].as_str().map(str::to_string))
            .unwrap_or_else(|| "AniList recusou o token de autenticação.".to_string());
        return Err(err);
    }

    Ok(())
}

#[tauri::command]
pub(super) async fn waluna_open_anilist_auth_window<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, DesktopState>,
    profile_id: String,
    authorize_url: String,
    sync_direction: Option<String>,
    conflict_policy: Option<String>,
) -> Result<AnilistAuthWindowStart, String> {
    let native_api = state
        .native_api
        .lock()
        .map_err(|_| "native API state lock poisoned".to_string())?
        .clone()
        .ok_or_else(|| "Waluna core não está ativo".to_string())?;

    let start_url = Url::parse(authorize_url.trim())
        .ok()
        .filter(|url| {
            url.scheme() == "https"
                && url.host_str() == Some("anilist.co")
                && url.path().starts_with("/api/v2/oauth/authorize")
        })
        .ok_or_else(|| "URL OAuth do AniList inválida".to_string())?;

    // Close any previous AniList auth window cleanly
    if let Some(existing) = app.get_webview_window(ANILIST_AUTH_WINDOW_LABEL) {
        ANILIST_AUTH_GENERATION.fetch_add(1, Ordering::SeqCst);
        let _ = existing.close();
        for _ in 0..10 {
            if app.get_webview_window(ANILIST_AUTH_WINDOW_LABEL).is_none() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(25)).await;
        }
    }

    let (callback_tx, callback_rx) = std::sync::mpsc::sync_channel::<CapturedAuthCallback>(1);
    let nav_tx = callback_tx.clone();

    let mut builder = WebviewWindowBuilder::new(
        &app,
        ANILIST_AUTH_WINDOW_LABEL,
        WebviewUrl::External(start_url.clone()),
    )
    .title("Conectar AniList")
    .inner_size(480.0, 700.0)
    .min_inner_size(400.0, 540.0)
    .background_color(Color(9, 9, 11, 255))
    .decorations(true)
    .transparent(false)
    .focused(true)
    .on_navigation(move |url| {
        if let Some(captured) = parse_anilist_callback(url) {
            let _ = nav_tx.try_send(captured);
            return false;
        }
        true
    });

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
        .map_err(|err| format!("Falha ao abrir janela do AniList: {err}"))?;

    let generation = ANILIST_AUTH_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let app_handle = app.clone();
    let target_profile_id = profile_id.clone();

    std::thread::spawn(move || {
        let started_at = Instant::now();
        let max_wait = Duration::from_secs(300);

        loop {
            std::thread::sleep(Duration::from_millis(200));
            if ANILIST_AUTH_GENERATION.load(Ordering::SeqCst) != generation {
                return;
            }
            if started_at.elapsed() > max_wait {
                if let Some(win) = app_handle.get_webview_window(ANILIST_AUTH_WINDOW_LABEL) {
                    let _ = win.close();
                }
                let _ = app_handle.emit_to(
                    "main",
                    "waluna:anilist-auth-complete",
                    AnilistAuthCompleteEvent {
                        profile_id: target_profile_id,
                        ok: false,
                        cancelled: true,
                        error: Some("Tempo limite de login esgotado.".to_string()),
                    },
                );
                return;
            }

            let Some(auth_window) = app_handle.get_webview_window(ANILIST_AUTH_WINDOW_LABEL) else {
                // Window closed manually by user
                if ANILIST_AUTH_GENERATION.load(Ordering::SeqCst) == generation {
                    let _ = app_handle.emit_to(
                        "main",
                        "waluna:anilist-auth-complete",
                        AnilistAuthCompleteEvent {
                            profile_id: target_profile_id,
                            ok: false,
                            cancelled: true,
                            error: None,
                        },
                    );
                }
                return;
            };

            // Check either on_navigation channel OR current URL fragment (handles fragment-only redirects in WebView2)
            let captured = callback_rx.try_recv().ok().or_else(|| {
                auth_window
                    .url()
                    .ok()
                    .and_then(|u| parse_anilist_callback(&u))
            });

            let Some(captured) = captured else {
                continue;
            };

            let event = match captured {
                CapturedAuthCallback::Denied(err) => AnilistAuthCompleteEvent {
                    profile_id: target_profile_id.clone(),
                    ok: false,
                    cancelled: true,
                    error: Some(format!("Autorização cancelada: {err}")),
                },
                CapturedAuthCallback::Token {
                    access_token,
                    expires_in_secs,
                } => {
                    let res = tauri::async_runtime::block_on(persist_anilist_token(
                        &native_api,
                        &target_profile_id,
                        access_token,
                        expires_in_secs,
                        sync_direction.clone(),
                        conflict_policy.clone(),
                    ));
                    AnilistAuthCompleteEvent {
                        profile_id: target_profile_id.clone(),
                        ok: res.is_ok(),
                        cancelled: false,
                        error: res.err(),
                    }
                }
            };

            if ANILIST_AUTH_GENERATION.load(Ordering::SeqCst) == generation {
                ANILIST_AUTH_GENERATION.fetch_add(1, Ordering::SeqCst);
                let _ = app_handle.emit_to("main", "waluna:anilist-auth-complete", event);
                let _ = auth_window.close();
            }
            return;
        }
    });

    Ok(AnilistAuthWindowStart {
        profile_id,
        authorize_url: start_url.to_string(),
        window_label: ANILIST_AUTH_WINDOW_LABEL,
    })
}

#[tauri::command]
pub(super) fn waluna_close_anilist_auth_window<R: Runtime>(app: AppHandle<R>) -> bool {
    ANILIST_AUTH_GENERATION.fetch_add(1, Ordering::SeqCst);
    if let Some(win) = app.get_webview_window(ANILIST_AUTH_WINDOW_LABEL) {
        let _ = win.close();
        return true;
    }
    false
}
