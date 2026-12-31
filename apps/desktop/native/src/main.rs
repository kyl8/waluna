#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod anilist_auth;
mod source_auth;
mod source_auth_pkce;
mod source_browser;
mod mpv;
mod native_cursors;
mod system_metrics;
mod network_addresses;
mod tray_menu;

use std::{
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Mutex,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use futures::FutureExt;
use serde::{Deserialize, Serialize};
use tauri::{
    window::Color,
    webview::PageLoadEvent,
    AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindowBuilder,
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopBackendInfo {
    api_url: String,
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
    plugin_ui_registry: waluna_back::plugins::services::PluginUiRegistry,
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

#[derive(Debug, Clone)]
struct SavedPipWindowState {
    was_maximized: bool,
    was_fullscreen: bool,
    position: Option<tauri::PhysicalPosition<i32>>,
    size: Option<tauri::PhysicalSize<u32>>,
}

static PIP_WINDOW_STATE: Mutex<Option<SavedPipWindowState>> = Mutex::new(None);
static PIP_LAST_SIZE: Mutex<Option<(u32, u32)>> = Mutex::new(None);
static PIP_TRANSITION_UNTIL_MS: AtomicU64 = AtomicU64::new(0);
static PIP_GEN: AtomicU64 = AtomicU64::new(0);
static PIP_ACTIVE: AtomicBool = AtomicBool::new(false);
static LAST_INTENTIONAL_SWITCH_MS: AtomicU64 = AtomicU64::new(0);
static LAST_OTHER_MINIMIZE_MS: AtomicU64 = AtomicU64::new(0);
#[cfg(windows)]
static PIP_MAIN_HWND: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);
#[cfg(windows)]
static PIP_EVENT_HOOK: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);

fn now_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn mark_pip_transition(duration_ms: u64) {
    PIP_TRANSITION_UNTIL_MS.store(now_epoch_ms().saturating_add(duration_ms), Ordering::Release);
}

fn mark_intentional_pip_focus() {
    LAST_INTENTIONAL_SWITCH_MS.store(now_epoch_ms(), Ordering::Release);
}

#[cfg(windows)]
fn is_shell_switcher_or_taskbar_class(hwnd: windows_sys::Win32::Foundation::HWND) -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::GetClassNameW;
    if hwnd.is_null() {
        return false;
    }
    let mut buf = [0u16; 96];
    // SAFETY: valid buffer passed to GetClassNameW.
    let len = unsafe { GetClassNameW(hwnd, buf.as_mut_ptr(), buf.len() as i32) };
    if len <= 0 {
        return false;
    }
    let class = String::from_utf16_lossy(&buf[..len as usize]);
    matches!(
        class.as_str(),
        "XamlExplorerHostIslandWindow"
            | "MultitaskingViewFrame"
            | "TaskSwitcherWnd"
            | "Shell_TrayWnd"
            | "Shell_SecondaryTrayWnd"
            | "TaskListThumbnailWnd"
            | "MSTaskListWClass"
            | "MSTaskSwWClass"
            | "NotifyIconOverflowWindow"
    )
}

#[cfg(windows)]
unsafe extern "system" fn pip_win_event_proc(
    _hook: windows_sys::Win32::UI::Accessibility::HWINEVENTHOOK,
    event: u32,
    hwnd: windows_sys::Win32::Foundation::HWND,
    _id_object: i32,
    _id_child: i32,
    _event_thread: u32,
    _event_time: u32,
) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_MINIMIZESTART, EVENT_SYSTEM_SWITCHEND,
        EVENT_SYSTEM_SWITCHSTART,
    };
    match event {
        EVENT_SYSTEM_SWITCHSTART | EVENT_SYSTEM_SWITCHEND => {
            LAST_INTENTIONAL_SWITCH_MS.store(now_epoch_ms(), Ordering::Release);
        }
        EVENT_SYSTEM_MINIMIZESTART => {
            let main_hwnd =
                PIP_MAIN_HWND.load(Ordering::Acquire) as windows_sys::Win32::Foundation::HWND;
            if !hwnd.is_null() && hwnd != main_hwnd {
                LAST_OTHER_MINIMIZE_MS.store(now_epoch_ms(), Ordering::Release);
            }
        }
        EVENT_SYSTEM_FOREGROUND => {
            if is_shell_switcher_or_taskbar_class(hwnd) {
                LAST_INTENTIONAL_SWITCH_MS.store(now_epoch_ms(), Ordering::Release);
            }
        }
        _ => {}
    }
}

#[cfg(windows)]
fn install_pip_event_hook(main_hwnd: windows_sys::Win32::Foundation::HWND) {
    use windows_sys::Win32::UI::{
        Accessibility::{SetWinEventHook, UnhookWinEvent},
        WindowsAndMessaging::{
            EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_MINIMIZESTART, WINEVENT_OUTOFCONTEXT,
        },
    };
    PIP_MAIN_HWND.store(main_hwnd as isize, Ordering::Release);
    let prev = PIP_EVENT_HOOK.swap(0, Ordering::AcqRel);
    if prev != 0 {
        // SAFETY: prev is a valid HWINEVENTHOOK installed on this UI thread.
        unsafe {
            let _ = UnhookWinEvent(prev as _);
        }
    }
    // SAFETY: runs on the UI thread; WINEVENT_OUTOFCONTEXT requires no DLL injection.
    let hook = unsafe {
        SetWinEventHook(
            EVENT_SYSTEM_FOREGROUND,
            EVENT_SYSTEM_MINIMIZESTART,
            std::ptr::null_mut(),
            Some(pip_win_event_proc),
            0,
            0,
            WINEVENT_OUTOFCONTEXT,
        )
    };
    PIP_EVENT_HOOK.store(hook as isize, Ordering::Release);
}

#[cfg(windows)]
fn uninstall_pip_event_hook() {
    use windows_sys::Win32::UI::Accessibility::UnhookWinEvent;
    let prev = PIP_EVENT_HOOK.swap(0, Ordering::AcqRel);
    if prev != 0 {
        // SAFETY: prev is a valid HWINEVENTHOOK installed on this UI thread.
        unsafe {
            let _ = UnhookWinEvent(prev as _);
        }
    }
}

#[cfg(windows)]
fn cursor_is_over_taskbar() -> bool {
    use windows_sys::Win32::{
        Foundation::POINT,
        UI::WindowsAndMessaging::{GetAncestor, GetCursorPos, WindowFromPoint, GA_ROOT},
    };
    let mut pt = POINT { x: 0, y: 0 };
    // SAFETY: valid POINT struct passed to Win32 APIs.
    unsafe {
        if GetCursorPos(&mut pt) == 0 {
            return false;
        }
        let hit = WindowFromPoint(pt);
        if hit.is_null() {
            return false;
        }
        if is_shell_switcher_or_taskbar_class(hit) {
            return true;
        }
        let root = GetAncestor(hit, GA_ROOT);
        is_shell_switcher_or_taskbar_class(root)
    }
}

#[cfg(windows)]
fn is_intentional_pip_focus() -> bool {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_MENU, VK_TAB};
    let now = now_epoch_ms();
    // If another app was just minimized, Windows automatically activates the topmost PiP window
    // by Z-order fallback — never treat that as an intentional switch back to Waluna.
    if now.saturating_sub(LAST_OTHER_MINIMIZE_MS.load(Ordering::Acquire)) < 700 {
        return false;
    }
    if now.saturating_sub(LAST_INTENTIONAL_SWITCH_MS.load(Ordering::Acquire)) < 800 {
        return true;
    }
    if cursor_is_over_taskbar() {
        return true;
    }
    // SAFETY: GetAsyncKeyState is safe to query at any time.
    unsafe {
        if (GetAsyncKeyState(VK_MENU as i32) as u16 & 0x8000) != 0
            || (GetAsyncKeyState(VK_TAB as i32) as u16 & 0x8000) != 0
        {
            return true;
        }
    }
    false
}

#[cfg(windows)]
fn hand_focus_to_window_underneath(main_hwnd: windows_sys::Win32::Foundation::HWND) {
    use windows_sys::Win32::{
        Foundation::RECT,
        Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED},
        UI::WindowsAndMessaging::{
            GetWindow, GetWindowLongPtrW, GetWindowRect, GetWindowThreadProcessId, IsIconic,
            IsWindowVisible, SetForegroundWindow, GWL_EXSTYLE, GW_HWNDNEXT, WS_EX_NOACTIVATE,
            WS_EX_TOOLWINDOW, WS_EX_TOPMOST,
        },
    };
    let self_pid = std::process::id();
    // SAFETY: read-only window enumeration + SetForegroundWindow on UI thread.
    unsafe {
        let mut cursor = GetWindow(main_hwnd, GW_HWNDNEXT);
        let mut steps = 0usize;
        while !cursor.is_null() && steps < 128 {
            steps += 1;
            let mut pid = 0u32;
            GetWindowThreadProcessId(cursor, &mut pid);
            if pid != 0 && pid != self_pid && IsWindowVisible(cursor) != 0 && IsIconic(cursor) == 0
            {
                let ex_style = GetWindowLongPtrW(cursor, GWL_EXSTYLE) as u32;
                let skip_style = (ex_style & WS_EX_TOOLWINDOW) != 0
                    || (ex_style & WS_EX_NOACTIVATE) != 0
                    || (ex_style & WS_EX_TOPMOST) != 0;
                if !skip_style && !is_shell_switcher_or_taskbar_class(cursor) {
                    let mut cloaked: u32 = 0;
                    let _ = DwmGetWindowAttribute(
                        cursor,
                        DWMWA_CLOAKED as u32,
                        (&mut cloaked as *mut u32).cast(),
                        std::mem::size_of::<u32>() as u32,
                    );
                    let mut rect = RECT {
                        left: 0,
                        top: 0,
                        right: 0,
                        bottom: 0,
                    };
                    let has_area = GetWindowRect(cursor, &mut rect) != 0
                        && (rect.right - rect.left) > 80
                        && (rect.bottom - rect.top) > 80;
                    if cloaked == 0 && has_area {
                        mark_pip_transition(260);
                        let _ = SetForegroundWindow(cursor);
                        return;
                    }
                }
            }
            cursor = GetWindow(cursor, GW_HWNDNEXT);
        }
    }
}

#[tauri::command]
fn waluna_window_start_resize_se<R: Runtime>(
    window: tauri::WebviewWindow<R>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Janela inválida para redimensionar".into());
    }
    #[cfg(windows)]
    {
        use windows_sys::Win32::{
            Foundation::{HWND, LPARAM, POINT, WPARAM},
            UI::{
                Input::KeyboardAndMouse::ReleaseCapture,
                WindowsAndMessaging::{GetCursorPos, PostMessageW, HTBOTTOMRIGHT, WM_NCLBUTTONDOWN},
            },
        };
        let win_clone = window.clone();
        window
            .run_on_main_thread(move || {
                if let Ok(raw) = win_clone.hwnd() {
                    let hwnd = raw.0 as HWND;
                    let mut pt = POINT { x: 0, y: 0 };
                    // SAFETY: runs on the UI thread owning `main`; starts native OS SE resize drag.
                    unsafe {
                        let _ = GetCursorPos(&mut pt);
                        ReleaseCapture();
                        let lparam = (((pt.y as i16 as u16) as u32) << 16
                            | ((pt.x as i16 as u16) as u32)) as isize as LPARAM;
                        PostMessageW(hwnd, WM_NCLBUTTONDOWN, HTBOTTOMRIGHT as WPARAM, lparam);
                    }
                }
            })
            .map_err(|err| err.to_string())?;
        return Ok(());
    }
    #[cfg(not(windows))]
    {
        window
            .start_resize_dragging(tauri::window::ResizeDirection::SouthEast)
            .map_err(|err| err.to_string())
    }
}

#[tauri::command]
fn waluna_window_set_pip<R: Runtime>(
    window: tauri::WebviewWindow<R>,
    enabled: bool,
    width: Option<u32>,
    height: Option<u32>,
    no_activate: Option<bool>,
) -> Result<bool, String> {
    if window.label() != "main" {
        return Err("Janela inválida para Picture-in-Picture".into());
    }
    let no_activate = no_activate.unwrap_or(false);
    let gen = PIP_GEN.fetch_add(1, Ordering::AcqRel) + 1;
    if enabled {
        PIP_ACTIVE.store(true, Ordering::Release);
        mark_pip_transition(500);
        let mut slot = PIP_WINDOW_STATE
            .lock()
            .map_err(|_| "Estado PiP indisponível".to_string())?;
        let mut was_fullscreen = false;
        let mut was_maximized = false;
        if slot.is_none() {
            was_fullscreen =
                NATIVE_FULLSCREEN.load(Ordering::Acquire) || window.is_fullscreen().unwrap_or(false);
            was_maximized = window.is_maximized().unwrap_or(false);
            let position = window.outer_position().ok();
            let size = window.inner_size().ok();
            *slot = Some(SavedPipWindowState {
                was_maximized,
                was_fullscreen,
                position,
                size,
            });
            if was_fullscreen {
                #[cfg(windows)]
                {
                    let win_fs = window.clone();
                    let _ = window.run_on_main_thread(move || {
                        if let Ok(raw) = win_fs.hwnd() {
                            unsafe {
                                set_windows_borderless_fullscreen(raw.0 as _, false);
                            }
                        }
                    });
                }
                #[cfg(not(windows))]
                {
                    let _ = window.set_fullscreen(false);
                }
            }
            // Only unmaximize via Tauri when activating manually; on Windows with no_activate,
            // calling window.unmaximize() triggers SW_RESTORE and steals focus from the user's app.
            #[cfg(not(windows))]
            if was_maximized {
                let _ = window.unmaximize();
            }
            #[cfg(windows)]
            if was_maximized && !no_activate {
                let _ = window.unmaximize();
            }
        }
        drop(slot);
        let remembered = PIP_LAST_SIZE.lock().ok().and_then(|g| *g);
        let pip_w = width
            .or_else(|| remembered.map(|(w, _)| w))
            .unwrap_or(480)
            .clamp(280, 960);
        let pip_h = height
            .or_else(|| remembered.map(|(_, h)| h))
            .unwrap_or(270)
            .clamp(158, 540);
        let _ = window.set_min_size(Some(tauri::Size::Logical(tauri::LogicalSize {
            width: 280.0,
            height: 158.0,
        })));
        let target_rect = window.current_monitor().ok().flatten().map(|monitor| {
            let scale = monitor.scale_factor();
            let work = monitor.work_area();
            let margin = (20.0 * scale).round() as i32;
            let pw = (pip_w as f64 * scale).round() as i32;
            let ph = (pip_h as f64 * scale).round() as i32;
            let x = work.position.x + (work.size.width as i32 - pw - margin).max(0);
            let y = work.position.y + (work.size.height as i32 - ph - margin).max(0);
            (x, y, pw, ph)
        });
        #[cfg(windows)]
        {
            use windows_sys::Win32::{
                Foundation::HWND,
                UI::WindowsAndMessaging::{
                    GetForegroundWindow, SetForegroundWindow, SetWindowPos, ShowWindow,
                    HWND_TOPMOST, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_SHOWWINDOW, SW_RESTORE,
                    SW_SHOWNOACTIVATE,
                },
            };
            let win_clone = window.clone();
            let _ = window.run_on_main_thread(move || {
                if PIP_GEN.load(Ordering::Acquire) != gen {
                    return;
                }
                mark_pip_transition(450);
                if let Ok(raw) = win_clone.hwnd() {
                    let hwnd = raw.0 as HWND;
                    install_pip_event_hook(hwnd);
                    // SAFETY: runs on the UI thread owning `main`. When `no_activate` is set
                    // (Alt+Tab auto-PiP), SW_SHOWNOACTIVATE + SWP_NOACTIVATE transition to PiP
                    // without ever stealing foreground focus from the newly focused application.
                    unsafe {
                        let prev_fg = GetForegroundWindow();
                        if no_activate {
                            if was_maximized || was_fullscreen {
                                ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                            }
                            if let Some((x, y, pw, ph)) = target_rect {
                                SetWindowPos(
                                    hwnd,
                                    HWND_TOPMOST,
                                    x,
                                    y,
                                    pw,
                                    ph,
                                    SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW,
                                );
                            }
                            if !prev_fg.is_null()
                                && prev_fg != hwnd
                                && GetForegroundWindow() == hwnd
                            {
                                SetForegroundWindow(prev_fg);
                            }
                        } else {
                            ShowWindow(hwnd, SW_RESTORE);
                            if let Some((x, y, pw, ph)) = target_rect {
                                SetWindowPos(
                                    hwnd,
                                    HWND_TOPMOST,
                                    x,
                                    y,
                                    pw,
                                    ph,
                                    SWP_FRAMECHANGED | SWP_SHOWWINDOW,
                                );
                            }
                        }
                    }
                }
                mpv::sync_surface(win_clone.app_handle());
            });
            return Ok(true);
        }
        #[cfg(not(windows))]
        {
            let _ = (was_maximized, was_fullscreen, no_activate, gen);
            let _ = window.set_size(tauri::Size::Logical(tauri::LogicalSize {
                width: pip_w as f64,
                height: pip_h as f64,
            }));
            if let Some((x, y, _, _)) = target_rect {
                let _ = window.set_position(tauri::Position::Physical(tauri::PhysicalPosition {
                    x,
                    y,
                }));
            }
            let _ = window.set_always_on_top(true);
            mpv::sync_surface(window.app_handle());
            return Ok(true);
        }
    }

    PIP_ACTIVE.store(false, Ordering::Release);
    mark_pip_transition(500);
    // Remember the user's last resized PiP dimensions before restoring the main window.
    if let (Ok(inner), Ok(scale)) = (window.inner_size(), window.scale_factor()) {
        if scale.is_finite() && scale > 0.0 {
            let lw = (inner.width as f64 / scale).round() as u32;
            let lh = (inner.height as f64 / scale).round() as u32;
            if (280..=960).contains(&lw) && (158..=540).contains(&lh) {
                if let Ok(mut guard) = PIP_LAST_SIZE.lock() {
                    *guard = Some((lw, lh));
                }
            }
        }
    }
    let saved = PIP_WINDOW_STATE
        .lock()
        .ok()
        .and_then(|mut guard| guard.take());
    #[cfg(windows)]
    {
        use windows_sys::Win32::{
            Foundation::HWND,
            UI::WindowsAndMessaging::{
                SetWindowPos, HWND_NOTOPMOST, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE,
                SWP_NOSIZE,
            },
        };
        let win_clone = window.clone();
        let _ = window.run_on_main_thread(move || {
            if PIP_GEN.load(Ordering::Acquire) != gen {
                return;
            }
            mark_pip_transition(450);
            uninstall_pip_event_hook();
            if let Ok(raw) = win_clone.hwnd() {
                let hwnd = raw.0 as HWND;
                // SAFETY: runs on the UI thread owning `main`; explicitly clears WS_EX_TOPMOST
                // regardless of tao's cached always_on_top flag so Alt+Tab behaves normally again.
                unsafe {
                    SetWindowPos(
                        hwnd,
                        HWND_NOTOPMOST,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED,
                    );
                }
            }
            let _ = win_clone.set_always_on_top(false);
            let _ = win_clone.set_min_size(Some(tauri::Size::Logical(tauri::LogicalSize {
                width: 960.0,
                height: 600.0,
            })));
            if let Some(prev) = saved {
                if let Some(size) = prev.size {
                    let _ = win_clone.set_size(tauri::Size::Physical(size));
                }
                if let Some(pos) = prev.position {
                    let _ = win_clone.set_position(tauri::Position::Physical(pos));
                }
                if prev.was_maximized {
                    let _ = win_clone.maximize();
                }
                if prev.was_fullscreen {
                    if let Ok(raw) = win_clone.hwnd() {
                        unsafe {
                            set_windows_borderless_fullscreen(raw.0 as _, true);
                        }
                    }
                }
            }
            mpv::sync_surface(win_clone.app_handle());
        });
        return Ok(false);
    }
    #[cfg(not(windows))]
    {
        let _ = gen;
        let _ = window.set_always_on_top(false);
        let _ = window.set_min_size(Some(tauri::Size::Logical(tauri::LogicalSize {
            width: 960.0,
            height: 600.0,
        })));
        if let Some(prev) = saved {
            if let Some(size) = prev.size {
                let _ = window.set_size(tauri::Size::Physical(size));
            }
            if let Some(pos) = prev.position {
                let _ = window.set_position(tauri::Position::Physical(pos));
            }
            if prev.was_maximized {
                let _ = window.maximize();
            }
            if prev.was_fullscreen {
                let _ = window.set_fullscreen(true);
            }
        }
        mpv::sync_surface(window.app_handle());
        Ok(false)
    }
}

static MAIN_WINDOW_REVEALED: AtomicBool = AtomicBool::new(false);
static MAIN_PAGE_LOADED: AtomicBool = AtomicBool::new(false);
static PENDING_ROOM_INVITE: Mutex<Option<String>> = Mutex::new(None);

/// Strictly validates a `waluna://room/<base64url-ticket>` deep link.
/// Rejects arbitrary schemes, whitespace, control characters, quotes, or oversized payloads.
fn parse_safe_room_invite_uri(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let rest = trimmed
        .strip_prefix("waluna://room/")
        .or_else(|| trimmed.strip_prefix("WALUNA://room/"))?;
    let ticket = rest.trim_end_matches('/');
    let valid = (8..=4096).contains(&ticket.len())
        && ticket
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_');
    if valid {
        Some(format!("waluna://room/{ticket}"))
    } else {
        None
    }
}

fn extract_safe_room_invite_from_args() -> Option<String> {
    std::env::args()
        .skip(1)
        .find_map(|arg| parse_safe_room_invite_uri(&arg))
}

fn emit_pending_room_invite<R: Runtime>(app: &AppHandle<R>) {
    let invite = PENDING_ROOM_INVITE
        .lock()
        .ok()
        .and_then(|mut slot| slot.take());
    if let Some(uri) = invite {
        let _ = app.emit("waluna://room-invite", uri);
    }
}

fn main() {
    if let Some(invite) = extract_safe_room_invite_from_args() {
        if let Ok(mut slot) = PENDING_ROOM_INVITE.lock() {
            *slot = Some(invite);
        }
    }
    let prev_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        native_cursors::restore_system_cursors();
        prev_hook(info);
    }));

    #[cfg(windows)]
    disable_windows_efficiency_mode();

    if let Err(error) = bind_children_to_process_lifetime() {
        eprintln!("Warning: could not attach child-lifetime job: {error}");
    }

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .on_window_event(|window, event| {
            if window.label() == "main" {
                match event {
                    WindowEvent::Focused(focused) => {
                        native_cursors::wake_watcher();
                        mpv::sync_surface(window.app_handle());
                        if now_epoch_ms() < PIP_TRANSITION_UNTIL_MS.load(Ordering::Acquire) {
                            return;
                        }
                        if let Some(webview) = window.app_handle().get_webview_window("main") {
                            if *focused {
                                set_webview_low_memory(&webview, false);
                                let via_click = mpv::last_activation_was_click();
                                #[cfg(windows)]
                                if PIP_ACTIVE.load(Ordering::Acquire)
                                    && !via_click
                                    && !is_intentional_pip_focus()
                                {
                                    // Accidental OS Z-order fallback activation (e.g., user minimized or
                                    // closed a window behind/above PiP). Keep PiP intact and pass focus
                                    // cleanly to the next visible app window underneath.
                                    if let Ok(raw) = webview.hwnd() {
                                        hand_focus_to_window_underneath(raw.0 as _);
                                    }
                                    return;
                                }
                                let _ = webview.eval(&format!(
                                    "window.dispatchEvent(new CustomEvent('waluna:window-focus', {{ detail: {{ viaClick: {via_click}, intentional: true }} }}));"
                                ));
                            } else {
                                let minimized = window.is_minimized().unwrap_or(false);
                                let _ = webview.eval(&format!(
                                    "window.dispatchEvent(new CustomEvent('waluna:window-blur', {{ detail: {{ minimized: {minimized} }} }}));"
                                ));
                            }
                        }
                    }
                    WindowEvent::Moved(_) => {
                        mpv::sync_surface(window.app_handle());
                    }
                    WindowEvent::Resized(size) => {
                        #[cfg(windows)]
                        if let Some(webview) = window.app_handle().get_webview_window("main") {
                            apply_windows_window_corners(&webview);
                        }
                        mpv::resize_surface(window.app_handle(), size.width, size.height);
                    }
                    WindowEvent::Destroyed => {
                        #[cfg(windows)]
                        uninstall_pip_event_hook();
                        native_cursors::restore_system_cursors();
                        mpv::destroy_surface(window.app_handle());
                    }
                    WindowEvent::CloseRequested { api, .. } => {
                        native_cursors::restore_system_cursors();
                        api.prevent_close();
                        suspend_and_hide_main_window(window.app_handle());
                        return;
                    }
                    _ => {}
                }
            }

            if window.label() == "splashscreen"
                && matches!(event, WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed)
                && !MAIN_WINDOW_REVEALED.load(Ordering::Relaxed)
            {
                window.app_handle().exit(0);
                return;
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
            tray_menu::setup(app)?;

            if let Some(cache_dir) = startup_cache_dir {
                create_splash_window(app)?;
                let app_handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    let startup = std::panic::AssertUnwindSafe(
                        start_integrated_backend(&app_handle, Some(cache_dir)),
                    )
                    .catch_unwind()
                    .await;
                    match startup {
                        Ok(Ok(backend)) => {
                            let state = app_handle.state::<DesktopState>();
                            if let Err(err) = store_backend(&state, backend.info.clone(), backend.native_api) {
                                tracing::error!(error = %err, "Failed to store integrated backend state");
                                show_startup_error(&app_handle, &err.to_string());
                                return;
                            }
                            native_cursors::attach_registry(backend.plugin_ui_registry);
                            let window_handle = app_handle.clone();
                            let backend_info = backend.info;
                            if let Err(err) = app_handle.run_on_main_thread(move || {
                                if let Err(window_err) = create_main_window(&window_handle, &backend_info) {
                                    tracing::error!(error = %window_err, "Failed to create main window");
                                    show_startup_error(&window_handle, &window_err.to_string());
                                }
                            }) {
                                tracing::error!(error = %err, "Failed to schedule main window creation");
                                show_startup_error(&app_handle, &err.to_string());
                            }
                        }
                        Ok(Err(err)) => {
                            tracing::error!(error = %err, "Failed to start integrated backend");
                            show_startup_error(&app_handle, &err.to_string());
                        }
                        Err(_) => {
                            tracing::error!("Integrated backend startup panicked");
                            show_startup_error(
                                &app_handle,
                                "O backend falhou com um erro interno. Consulte waluna-error.log na pasta de dados do app.",
                            );
                        }
                    }
                });
            } else {
                create_cache_setup_window(app, &preferences_path)?;
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            tray_menu::waluna_tray_action,
            mpv::waluna_mpv_open,
            mpv::waluna_mpv_frame,
            mpv::waluna_mpv_state,
            mpv::waluna_mpv_control,
            mpv::waluna_mpv_set_viewport,
            mpv::waluna_mpv_screenshot,
            mpv::waluna_mpv_thumb,
            mpv::waluna_mpv_close,
            waluna_window_set_pip,
            waluna_window_set_fullscreen,
            waluna_window_is_fullscreen,
            waluna_window_start_resize_se,
            system_metrics::waluna_system_metrics,
            network_addresses::waluna_network_addresses,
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
            source_auth::waluna_open_source_auth_window,
            source_auth::waluna_focus_source_auth_window,
            source_auth::waluna_close_source_auth_window,
            source_auth::waluna_clear_source_auth_cookies,
            anilist_auth::waluna_open_anilist_auth_window,
            anilist_auth::waluna_close_anilist_auth_window,
            waluna_relaunch,
            waluna_open_external_url,
            waluna_is_portable,
            setup_validate_path,
            setup_run_diagnostics
        ])
        .build(tauri::generate_context!())
        .expect("error while building Waluna desktop");

    app.run(|_app_handle, event| {
        if matches!(
            event,
            tauri::RunEvent::Exit | tauri::RunEvent::ExitRequested { .. }
        ) {
            native_cursors::restore_system_cursors();
        }
    });
}

static NATIVE_FULLSCREEN: AtomicBool = AtomicBool::new(false);

#[cfg(windows)]
struct SavedFullscreenState {
    placement: windows_sys::Win32::UI::WindowsAndMessaging::WINDOWPLACEMENT,
    style: isize,
    ex_style: isize,
    rect: windows_sys::Win32::Foundation::RECT,
    was_maximized: bool,
}

#[cfg(windows)]
static SAVED_FULLSCREEN_STATE: Mutex<Option<SavedFullscreenState>> = Mutex::new(None);

#[cfg(windows)]
unsafe fn set_windows_borderless_fullscreen(
    hwnd: windows_sys::Win32::Foundation::HWND,
    enabled: bool,
) {
    use windows_sys::Win32::{
        Foundation::RECT,
        Graphics::{
            Dwm::{
                DwmSetWindowAttribute, DWMWA_TRANSITIONS_FORCEDISABLED,
                DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND, DWMWCP_ROUND,
            },
            Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST},
        },
        UI::WindowsAndMessaging::{
            GetWindowLongPtrW, GetWindowPlacement, GetWindowRect, IsZoomed, SetWindowLongPtrW,
            SetWindowPlacement, SetWindowPos, GWL_EXSTYLE, GWL_STYLE, HWND_TOP, SWP_FRAMECHANGED,
            SWP_NOCOPYBITS, SWP_NOMOVE, SWP_NOOWNERZORDER, SWP_NOSIZE, SWP_NOZORDER,
            SW_SHOWMAXIMIZED, WINDOWPLACEMENT, WS_BORDER, WS_CAPTION, WS_DLGFRAME,
            WS_EX_APPWINDOW, WS_EX_CLIENTEDGE, WS_EX_DLGMODALFRAME, WS_EX_STATICEDGE,
            WS_EX_WINDOWEDGE, WS_MAXIMIZE, WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_POPUP,
            WS_SYSMENU, WS_THICKFRAME,
        },
    };

    let disable: i32 = 1;
    let _ = DwmSetWindowAttribute(
        hwnd,
        DWMWA_TRANSITIONS_FORCEDISABLED as u32,
        (&disable as *const i32).cast(),
        std::mem::size_of::<i32>() as u32,
    );

    if enabled {
        mpv::set_fullscreen_active(true);
        if !NATIVE_FULLSCREEN.swap(true, Ordering::AcqRel) {
            let mut placement: WINDOWPLACEMENT = std::mem::zeroed();
            placement.length = std::mem::size_of::<WINDOWPLACEMENT>() as u32;
            GetWindowPlacement(hwnd, &mut placement);
            let mut rect = RECT {
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
            };
            GetWindowRect(hwnd, &mut rect);
            let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let was_maximized = IsZoomed(hwnd) != 0;
            if let Ok(mut guard) = SAVED_FULLSCREEN_STATE.lock() {
                *guard = Some(SavedFullscreenState {
                    placement,
                    style,
                    ex_style,
                    rect,
                    was_maximized,
                });
            }
        }

        let no_round: u32 = DWMWCP_DONOTROUND as u32;
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE as u32,
            (&no_round as *const u32).cast(),
            std::mem::size_of::<u32>() as u32,
        );

        let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        let mut mi: MONITORINFO = std::mem::zeroed();
        mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(monitor, &mut mi) != 0 {
            let rc = mi.rcMonitor;
            let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
            let chrome_mask = (WS_CAPTION
                | WS_THICKFRAME
                | WS_BORDER
                | WS_DLGFRAME
                | WS_MINIMIZEBOX
                | WS_MAXIMIZEBOX
                | WS_SYSMENU
                | WS_MAXIMIZE) as isize;
            let fs_style = (style & !chrome_mask) | (WS_POPUP as isize);
            if fs_style != style {
                SetWindowLongPtrW(hwnd, GWL_STYLE, fs_style);
            }
            let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
            let ex_mask =
                (WS_EX_DLGMODALFRAME | WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE | WS_EX_STATICEDGE)
                    as isize;
            // Preserve WS_EX_APPWINDOW so Chrome / Google Meet window pickers
            // keep listing "Waluna Desktop" while in borderless fullscreen.
            let fs_ex_style = (ex_style & !ex_mask) | (WS_EX_APPWINDOW as isize);
            if fs_ex_style != ex_style {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, fs_ex_style);
            }
            SetWindowPos(
                hwnd,
                HWND_TOP,
                rc.left,
                rc.top,
                rc.right - rc.left,
                rc.bottom - rc.top,
                SWP_FRAMECHANGED | SWP_NOOWNERZORDER | SWP_NOCOPYBITS,
            );
        }
    } else {
        NATIVE_FULLSCREEN.store(false, Ordering::Release);
        mpv::set_fullscreen_active(false);
        let saved = SAVED_FULLSCREEN_STATE.lock().ok().and_then(|mut g| g.take());
        if let Some(mut state) = saved {
            let base_style = state.style & !(WS_MAXIMIZE as isize);
            SetWindowLongPtrW(hwnd, GWL_STYLE, base_style);
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, state.ex_style);
            if state.was_maximized {
                let no_round: u32 = DWMWCP_DONOTROUND as u32;
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_WINDOW_CORNER_PREFERENCE as u32,
                    (&no_round as *const u32).cast(),
                    std::mem::size_of::<u32>() as u32,
                );
                state.placement.showCmd = SW_SHOWMAXIMIZED as u32;
                SetWindowPlacement(hwnd, &state.placement);
                SetWindowPos(
                    hwnd,
                    std::ptr::null_mut(),
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_FRAMECHANGED,
                );
            } else {
                let round: u32 = DWMWCP_ROUND as u32;
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_WINDOW_CORNER_PREFERENCE as u32,
                    (&round as *const u32).cast(),
                    std::mem::size_of::<u32>() as u32,
                );
                let r = state.rect;
                SetWindowPos(
                    hwnd,
                    HWND_TOP,
                    r.left,
                    r.top,
                    (r.right - r.left).max(960),
                    (r.bottom - r.top).max(600),
                    SWP_FRAMECHANGED | SWP_NOOWNERZORDER | SWP_NOCOPYBITS,
                );
            }
        }
    }

    let reenable: i32 = 0;
    let _ = DwmSetWindowAttribute(
        hwnd,
        DWMWA_TRANSITIONS_FORCEDISABLED as u32,
        (&reenable as *const i32).cast(),
        std::mem::size_of::<i32>() as u32,
    );
}

#[tauri::command]
fn waluna_window_is_fullscreen<R: Runtime>(window: tauri::WebviewWindow<R>) -> bool {
    #[cfg(windows)]
    {
        NATIVE_FULLSCREEN.load(Ordering::Acquire) || window.is_fullscreen().unwrap_or(false)
    }
    #[cfg(not(windows))]
    {
        window.is_fullscreen().unwrap_or(false)
    }
}

#[tauri::command]
fn waluna_window_set_fullscreen<R: Runtime>(
    window: tauri::WebviewWindow<R>,
    enabled: bool,
) -> Result<bool, String> {
    if window.label() != "main" {
        return Err("Comando disponível apenas na janela principal.".into());
    }
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::HWND;
        let win_clone = window.clone();
        let (tx, rx) = std::sync::mpsc::sync_channel::<Result<bool, String>>(1);
        window
            .run_on_main_thread(move || {
                let res = (|| -> Result<bool, String> {
                    if let Ok(raw) = win_clone.hwnd() {
                        // SAFETY: runs on the UI thread owning `main` with a live HWND.
                        unsafe {
                            set_windows_borderless_fullscreen(raw.0 as HWND, enabled);
                        }
                    }
                    mpv::sync_surface(win_clone.app_handle());
                    Ok(enabled)
                })();
                let _ = tx.send(res);
            })
            .map_err(|err| err.to_string())?;
        return rx
            .recv_timeout(std::time::Duration::from_secs(2))
            .unwrap_or(Ok(enabled));
    }
    #[cfg(not(windows))]
    {
        NATIVE_FULLSCREEN.store(enabled, Ordering::Release);
        window.set_fullscreen(enabled).map_err(|err| err.to_string())?;
        mpv::sync_surface(window.app_handle());
        Ok(enabled)
    }
}

#[cfg(windows)]
fn apply_windows_window_corners<R: Runtime>(window: &tauri::WebviewWindow<R>) {
    use windows_sys::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWCP_DONOTROUND, DWMWCP_ROUND, DWMWA_BORDER_COLOR,
        DWMWA_WINDOW_CORNER_PREFERENCE,
    };

    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    let flush = NATIVE_FULLSCREEN.load(Ordering::Acquire)
        || window.is_maximized().unwrap_or(false)
        || window.is_fullscreen().unwrap_or(false);
    let preference: u32 = if flush {
        DWMWCP_DONOTROUND as u32
    } else {
        DWMWCP_ROUND as u32
    };
    // DWMWA_COLOR_NONE (0xFFFFFFFE) hides the bright default Win11 frame line on dark surfaces.
    let border_none: u32 = 0xFFFF_FFFE;
    // SAFETY: `hwnd.0` is a valid HWND owned by Tauri and both attributes point to stack `u32`s.
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd.0 as _,
            DWMWA_WINDOW_CORNER_PREFERENCE as u32,
            (&preference as *const u32).cast(),
            std::mem::size_of::<u32>() as u32,
        );
        let _ = DwmSetWindowAttribute(
            hwnd.0 as _,
            DWMWA_BORDER_COLOR as u32,
            (&border_none as *const u32).cast(),
            std::mem::size_of::<u32>() as u32,
        );
    }
}

#[cfg(windows)]
pub(crate) fn set_webview_low_memory<R: Runtime>(window: &tauri::WebviewWindow<R>, low: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;

    let level = if low {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
    } else {
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
    };
    let _ = window.with_webview(move |webview| {
        // SAFETY: Tauri's with_webview runs on the WebView2 UI thread with a live controller.
        unsafe {
            if let Ok(core) = webview.controller().CoreWebView2() {
                if let Ok(core19) = core.cast::<ICoreWebView2_19>() {
                    let _ = core19.SetMemoryUsageTargetLevel(level);
                }
            }
        }
    });
}

#[cfg(not(windows))]
pub(crate) fn set_webview_low_memory<R: Runtime>(_window: &tauri::WebviewWindow<R>, _low: bool) {}

fn suspend_and_hide_main_window<R: Runtime>(app: &AppHandle<R>) {
    native_cursors::restore_system_cursors();
    mpv::hide_surface(app);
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

fn show_startup_error<R: Runtime>(app: &AppHandle<R>, error: &str) {
    let Some(splash) = app.get_webview_window("splashscreen") else {
        return;
    };
    let error = serde_json::to_string(error).unwrap_or_else(|_| "\"Erro desconhecido\"".into());
    let script = format!(
        r#"(function() {{
  function showError() {{
    var art = document.querySelector('.waluna-boot-art');
    var panel = document.getElementById('waluna-startup-error');
    var details = document.getElementById('waluna-startup-error-details');
    if (!panel || !details) return;
    if (art) art.style.display = 'none';
    details.textContent = {error};
    panel.hidden = false;
  }}
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', showError, {{ once: true }});
  else showError();
}})();"#
    );
    let _ = splash.show();
    let _ = splash.set_focus();
    let _ = splash.eval(&script);
}

fn reveal_main_and_close_splash<R: Runtime>(app: &AppHandle<R>) {
    mark_intentional_pip_focus();
    MAIN_WINDOW_REVEALED.store(true, Ordering::SeqCst);
    if let Some(window) = app.get_webview_window("main") {
        set_webview_low_memory(&window, false);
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
fn waluna_open_external_url(url: String) -> Result<(), String> {
    open_external_url(&url)
}

fn is_portable_install() -> bool {
    if std::env::var_os("WALUNA_PORTABLE")
        .is_some_and(|v| v == "1" || v.eq_ignore_ascii_case("true"))
    {
        return true;
    }
    let Ok(exe_path) = std::env::current_exe() else {
        return false;
    };
    let Some(exe_dir) = exe_path.parent() else {
        return false;
    };
    if exe_dir.join(".portable").exists() || exe_dir.join("portable.txt").exists() {
        return true;
    }
    #[cfg(windows)]
    {
        let has_uninstaller = exe_dir.join("uninstall.exe").exists()
            || exe_dir.join("unins000.exe").exists();
        let has_portable_layout = exe_dir.join("config.toml").exists()
            && exe_dir.join("mpv").join("libmpv-2.dll").exists();
        if has_portable_layout && !has_uninstaller {
            return true;
        }
    }
    false
}

#[tauri::command]
fn waluna_is_portable() -> bool {
    is_portable_install()
}

fn open_external_url(raw: &str) -> Result<(), String> {
    let parsed = url::Url::parse(raw.trim()).map_err(|err| format!("URL inválida: {err}"))?;
    match parsed.scheme() {
        "http" | "https" | "mailto" => {}
        other => return Err(format!("Esquema não permitido: {other}")),
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", parsed.as_str()])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|err| format!("Falha ao abrir link no navegador: {err}"))?;
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(parsed.as_str())
            .spawn()
            .map_err(|err| format!("Falha ao abrir link no navegador: {err}"))?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(parsed.as_str())
            .spawn()
            .map_err(|err| format!("Falha ao abrir link no navegador: {err}"))?;
    }

    Ok(())
}

#[tauri::command]
fn waluna_reveal_main_window<R: Runtime>(app: AppHandle<R>) {
    reveal_main_and_close_splash(&app);
    emit_pending_room_invite(&app);
}

fn show_main_window<R: Runtime>(app: &AppHandle<R>) {
    reveal_main_and_close_splash(app);
}

// ─── Process-tree lifetime cleanup ─────────────────────────────────────────────

/// Attaches a WebView2 `ProcessFailed` handler to the main window so if the
/// GPU or renderer process ever exits or hangs (e.g., AMD D3D11 driver reset
/// or low system commit), Waluna logs the event and recovers cleanly.
#[cfg(windows)]
fn install_webview_process_failed_handler<R: Runtime>(window: &tauri::WebviewWindow<R>) {
    use std::sync::atomic::AtomicU64;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED,
        COREWEBVIEW2_PROCESS_FAILED_KIND_FRAME_RENDER_PROCESS_EXITED,
        COREWEBVIEW2_PROCESS_FAILED_KIND_GPU_PROCESS_EXITED,
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE,
    };
    use webview2_com::ProcessFailedEventHandler;

    static LAST_RELOAD_MS: AtomicU64 = AtomicU64::new(0);

    let _ = window.with_webview(|webview| {
        // SAFETY: Runs on WebView2's UI thread with a live controller.
        unsafe {
            let Ok(core) = webview.controller().CoreWebView2() else {
                return;
            };
            let mut token = 0i64;
            let handler = ProcessFailedEventHandler::create(Box::new(move |sender, args| {
                let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND_GPU_PROCESS_EXITED;
                if let Some(args) = args {
                    let _ = args.ProcessFailedKind(&mut kind);
                }
                tracing::warn!(
                    kind = kind.0,
                    "WebView2 process failure detected on main window"
                );
                let should_reload = kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
                    || kind == COREWEBVIEW2_PROCESS_FAILED_KIND_FRAME_RENDER_PROCESS_EXITED
                    || kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE
                    || kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED;
                if should_reload {
                    let now = now_epoch_ms();
                    let prev = LAST_RELOAD_MS.load(Ordering::Acquire);
                    if now.saturating_sub(prev) >= 5_000 {
                        LAST_RELOAD_MS.store(now, Ordering::Release);
                        if let Some(core) = sender {
                            let _ = core.Reload();
                        }
                    }
                }
                Ok(())
            }));
            let _ = core.add_ProcessFailed(&handler, &mut token);
        }
    });
}

#[cfg(all(windows, target_pointer_width = "64"))]
#[repr(C)]
struct UnicodeString {
    length: u16,
    maximum_length: u16,
    _pad: u32,
    buffer: *const u16,
}

#[cfg(all(windows, target_pointer_width = "64"))]
#[repr(C)]
struct SystemProcessInformation {
    next_entry_offset: u32,
    number_of_threads: u32,
    _reserved1: [i64; 3],
    create_time: i64,
    user_time: i64,
    kernel_time: i64,
    image_name: UnicodeString,
    base_priority: i32,
    _pad1: u32,
    unique_process_id: usize,
    inherited_from_unique_process_id: usize,
    handle_count: u32,
    session_id: u32,
    unique_process_key: usize,
    _counters: [usize; 18],
}

#[cfg(all(windows, target_pointer_width = "64"))]
#[repr(C)]
struct SystemThreadInformation {
    kernel_time: i64,
    user_time: i64,
    create_time: i64,
    wait_time: u32,
    _pad0: u32,
    start_address: usize,
    client_process: usize,
    client_thread: usize,
    priority: i32,
    base_priority: i32,
    context_switches: u32,
    thread_state: u32,
    wait_reason: u32,
    _pad1: u32,
}

/// Returns `(pid, create_time, thread_count)` for any descendant `msedgewebview2.exe`
/// of `root_pid` whose threads are 100% in `WaitReason::Suspended` (5).
/// A healthy running/idle WebView2 process never has all threads suspended; this
/// specifically identifies Crashpad-deadlocked GPU/renderer zombies.
#[cfg(all(windows, target_pointer_width = "64"))]
fn find_fully_suspended_webview_children(root_pid: u32) -> Vec<(u32, i64, u32)> {
    use std::collections::{HashMap, HashSet};
    use windows_sys::Win32::System::LibraryLoader::{GetModuleHandleA, GetProcAddress};

    type NtQuerySystemInformationFn = unsafe extern "system" fn(
        system_information_class: u32,
        system_information: *mut std::ffi::c_void,
        system_information_length: u32,
        return_length: *mut u32,
    ) -> i32;

    const SYSTEM_PROCESS_INFORMATION_CLASS: u32 = 5;
    const STATUS_INFO_LENGTH_MISMATCH: i32 = 0xC000_0004u32 as i32;
    const THREAD_STATE_WAIT: u32 = 5;
    const WAIT_REASON_SUSPENDED: u32 = 5;

    let nt_query: NtQuerySystemInformationFn = unsafe {
        let ntdll = GetModuleHandleA(b"ntdll.dll\0".as_ptr());
        if ntdll.is_null() {
            return Vec::new();
        }
        let Some(sym) = GetProcAddress(ntdll, b"NtQuerySystemInformation\0".as_ptr()) else {
            return Vec::new();
        };
        std::mem::transmute(sym)
    };

    let mut buf_size: usize = 512 * 1024;
    let mut buffer: Vec<u8> = vec![0u8; buf_size];
    let mut ret_len: u32 = 0;

    for _ in 0..4 {
        let status = unsafe {
            nt_query(
                SYSTEM_PROCESS_INFORMATION_CLASS,
                buffer.as_mut_ptr().cast(),
                buffer.len() as u32,
                &mut ret_len,
            )
        };
        if status == 0 {
            break;
        }
        if status == STATUS_INFO_LENGTH_MISMATCH {
            buf_size = (ret_len as usize).saturating_add(128 * 1024).max(buf_size * 2);
            if buf_size > 32 * 1024 * 1024 {
                return Vec::new();
            }
            buffer.resize(buf_size, 0);
            continue;
        }
        return Vec::new();
    }

    let mut parent_map: HashMap<u32, u32> = HashMap::new();
    let mut candidates: Vec<(u32, i64, u32)> = Vec::new();
    let mut offset: usize = 0;
    let proc_hdr_size = std::mem::size_of::<SystemProcessInformation>();
    let thread_size = std::mem::size_of::<SystemThreadInformation>();

    while offset + proc_hdr_size <= buffer.len() {
        // SAFETY: `offset + proc_hdr_size <= buffer.len()` and we use `read_unaligned`.
        let info = unsafe {
            std::ptr::read_unaligned(
                buffer.as_ptr().add(offset).cast::<SystemProcessInformation>(),
            )
        };
        let pid = info.unique_process_id as u32;
        let ppid = info.inherited_from_unique_process_id as u32;
        parent_map.insert(pid, ppid);

        if info.number_of_threads > 0
            && info.image_name.length > 0
            && !info.image_name.buffer.is_null()
        {
            let name_ptr = info.image_name.buffer as usize;
            let buf_start = buffer.as_ptr() as usize;
            let buf_end = buf_start + buffer.len();
            let byte_len = info.image_name.length as usize;
            if name_ptr >= buf_start && name_ptr + byte_len <= buf_end {
                let slice = unsafe {
                    std::slice::from_raw_parts(info.image_name.buffer, byte_len / 2)
                };
                let name = String::from_utf16_lossy(slice);
                if name.eq_ignore_ascii_case("msedgewebview2.exe") {
                    let threads_start = offset + proc_hdr_size;
                    let threads_bytes = (info.number_of_threads as usize).saturating_mul(thread_size);
                    if threads_start + threads_bytes <= buffer.len() {
                        let mut all_suspended = true;
                        for idx in 0..(info.number_of_threads as usize) {
                            let t = unsafe {
                                std::ptr::read_unaligned(
                                    buffer
                                        .as_ptr()
                                        .add(threads_start + idx * thread_size)
                                        .cast::<SystemThreadInformation>(),
                                )
                            };
                            if t.thread_state != THREAD_STATE_WAIT
                                || t.wait_reason != WAIT_REASON_SUSPENDED
                            {
                                all_suspended = false;
                                break;
                            }
                        }
                        if all_suspended {
                            candidates.push((pid, info.create_time, info.number_of_threads));
                        }
                    }
                }
            }
        }

        if info.next_entry_offset == 0 {
            break;
        }
        offset = offset.saturating_add(info.next_entry_offset as usize);
    }

    let is_descendant = |start_pid: u32| -> bool {
        let mut current = start_pid;
        let mut visited = HashSet::new();
        for _ in 0..8 {
            if !visited.insert(current) {
                return false;
            }
            let Some(&parent) = parent_map.get(&current) else {
                return false;
            };
            if parent == root_pid {
                return true;
            }
            if parent == 0 || parent == current {
                return false;
            }
            current = parent;
        }
        false
    };

    candidates
        .into_iter()
        .filter(|(pid, _, _)| is_descendant(*pid))
        .collect()
}

#[cfg(windows)]
fn spawn_webview_zombie_watchdog<R: Runtime>(app: AppHandle<R>) {
    static STARTED: AtomicBool = AtomicBool::new(false);
    if STARTED.swap(true, Ordering::SeqCst) {
        return;
    }

    #[cfg(target_pointer_width = "64")]
    std::thread::spawn(move || {
        use std::collections::HashMap;
        use windows_sys::Win32::Foundation::CloseHandle;
        use windows_sys::Win32::System::Threading::{
            OpenProcess, TerminateProcess, PROCESS_TERMINATE,
        };

        let self_pid = std::process::id();
        let mut strikes: HashMap<(u32, i64), u8> = HashMap::new();

        loop {
            std::thread::sleep(Duration::from_secs(4));

            let visible = app
                .get_webview_window("main")
                .and_then(|win| win.is_visible().ok())
                .unwrap_or(false);
            if !visible {
                strikes.clear();
                continue;
            }

            let suspended = find_fully_suspended_webview_children(self_pid);
            let mut next_strikes: HashMap<(u32, i64), u8> = HashMap::new();

            for (pid, create_time, threads) in suspended {
                let count = strikes.get(&(pid, create_time)).copied().unwrap_or(0) + 1;
                if count >= 2 {
                    tracing::warn!(
                        pid,
                        threads,
                        "Terminating zombie suspended WebView2 child process so Chromium respawns it cleanly"
                    );
                    // SAFETY: Opening only a verified descendant msedgewebview2.exe PID to
                    // unblock a Crashpad-deadlocked GPU/renderer zombie.
                    unsafe {
                        let handle = OpenProcess(PROCESS_TERMINATE, 0, pid);
                        if !handle.is_null() {
                            let _ = TerminateProcess(handle, 1);
                            let _ = CloseHandle(handle);
                        }
                    }
                } else {
                    next_strikes.insert((pid, create_time), count);
                }
            }
            strikes = next_strikes;
        }
    });
}

/// Explicitly opts Waluna out of Windows 11 Efficiency Mode (EcoQoS) and
/// timer-resolution throttling so the OS never suspends/throttles the desktop
/// host, embedded backend, or WebView2 IPC with the Task Manager green leaf.
#[cfg(windows)]
fn disable_windows_efficiency_mode() {
    use windows_sys::Win32::System::Threading::{
        GetCurrentProcess, ProcessPowerThrottling, SetProcessInformation,
        PROCESS_POWER_THROTTLING_CURRENT_VERSION, PROCESS_POWER_THROTTLING_EXECUTION_SPEED,
        PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION, PROCESS_POWER_THROTTLING_STATE,
    };

    let state = PROCESS_POWER_THROTTLING_STATE {
        Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
        ControlMask: PROCESS_POWER_THROTTLING_EXECUTION_SPEED
            | PROCESS_POWER_THROTTLING_IGNORE_TIMER_RESOLUTION,
        StateMask: 0,
    };
    // SAFETY: `state` is a valid repr(C) Win32 struct and `GetCurrentProcess()` returns the
    // pseudo-handle for this process.
    unsafe {
        let _ = SetProcessInformation(
            GetCurrentProcess(),
            ProcessPowerThrottling,
            (&state as *const PROCESS_POWER_THROTTLING_STATE).cast(),
            std::mem::size_of::<PROCESS_POWER_THROTTLING_STATE>() as u32,
        );
    }
}

/// Binds Waluna and every descendant (WebView2 and helper processes) to one
/// Windows Job Object with `KILL_ON_JOB_CLOSE`, so closing the desktop app
/// terminates all children cleanly without leaving orphan background processes
/// or artificially capping WebView2 memory or CPU.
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
    // Disable Windows Efficiency Mode (EcoQoS) and native occlusion throttling
    // on WebView2 child processes — transparent Tauri windows + embedded libmpv
    // surfaces otherwise cause Edge WebView2 to mark the renderer as occluded
    // and suspend/throttle it (green leaf in Task Manager), freezing the UI.
    const DEFAULT_DISABLED_FEATURES: &[&str] = &[
        "msWebOOUI",
        "msPdfOOUI",
        "CalculateNativeWinOcclusion",
        "UseEcoQoSForBackgroundProcess",
        "IntensiveWakeUpThrottling",
        "DirectCompositionUseNV12DecodeSwapChain",
    ];
    const ANTI_THROTTLE_FLAGS: &[&str] = &[
        "--disable-background-timer-throttling",
        "--disable-renderer-backgrounding",
        "--disable-backgrounding-occluded-windows",
        "--disable-gpu-process-crash-limit",
        "--disable-crash-reporter",
        "--disable-breakpad",
    ];
    const MEDIA_FEATURES: &[&str] = &[
        "PlatformHEVCDecoderSupport",
        "DisableVideoOverlayIfMoving",
    ];
    const EXPERIMENTAL_FLAGS: &[&str] = &["--enable-gpu-rasterization", "--enable-zero-copy"];

    let mut args: Vec<String> = existing
        .split_whitespace()
        .filter(|a| !a.trim().is_empty())
        .map(ToOwned::to_owned)
        .collect();

    for flag in ANTI_THROTTLE_FLAGS {
        if !args.iter().any(|a| a == flag) {
            args.push((*flag).to_string());
        }
    }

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
        .background_color(Color(0, 0, 0, 0))
        .decorations(false)
        .transparent(true)
        .shadow(false);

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

    let portable_mode = is_portable_install();
    let init_script = format!(
        r#"window.__WALUNA_DESKTOP = true; window.__WALUNA_DESKTOP_SETUP_DONE__ = true; window.__WALUNA_PORTABLE__ = {}; window.__WALUNA_DESKTOP_API_URL__ = {};
// Inject window controls immediately before React loads
(function(){{
  var interactiveSel = "button,a,input,textarea,select,summary,[role='button'],[role='link'],[contenteditable='true'],[data-waluna-no-window-drag]";
  function canEarlyDrag(e) {{
    if (document.documentElement && document.documentElement.dataset.walunaWindowControls === 'on') return false;
    if (e.defaultPrevented || e.button !== 0 || e.clientY > 40) return false;
    var t = e.target;
    return !(t && t.closest && t.closest(interactiveSel));
  }}
  var dragStart = null;
  function clearEarlyDrag() {{
    if (!dragStart) return;
    window.removeEventListener('mousemove', onEarlyMouseMove, true);
    window.removeEventListener('mouseup', clearEarlyDrag, true);
    window.removeEventListener('blur', clearEarlyDrag);
    dragStart = null;
  }}
  function onEarlyMouseMove(e) {{
    if (!dragStart) return;
    if ((e.buttons & 1) !== 1) {{ clearEarlyDrag(); return; }}
    if (Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) < 5) return;
    clearEarlyDrag();
    var w = window.__TAURI__ && window.__TAURI__.window;
    if (w && w.getCurrentWindow) w.getCurrentWindow().startDragging();
  }}
  function onEarlyMouseDown(e) {{
    if (e.detail > 1 || !canEarlyDrag(e)) return;
    clearEarlyDrag();
    dragStart = {{ x: e.clientX, y: e.clientY }};
    window.addEventListener('mousemove', onEarlyMouseMove, true);
    window.addEventListener('mouseup', clearEarlyDrag, true);
    window.addEventListener('blur', clearEarlyDrag);
  }}
  function onEarlyDblClick(e) {{
    clearEarlyDrag();
    if (!canEarlyDrag(e)) return;
    e.preventDefault();
    var w = window.__TAURI__ && window.__TAURI__.window;
    if (w && w.getCurrentWindow) w.getCurrentWindow().toggleMaximize();
  }}
  window.addEventListener('mousedown', onEarlyMouseDown, true);
  window.addEventListener('dblclick', onEarlyDblClick, true);

  // Replace Chromium's hardcoded middle-click panning bitmap with native OS 'move' cursor scrolling.
  var panState = null;
  function stopMiddlePan() {{
    if (!panState) return;
    cancelAnimationFrame(panState.raf);
    document.documentElement.style.removeProperty('cursor');
    window.removeEventListener('mousemove', onMiddleMove, true);
    window.removeEventListener('mouseup', onMiddleUp, true);
    window.removeEventListener('keydown', onMiddleKey, true);
    window.removeEventListener('blur', stopMiddlePan);
    panState = null;
  }}
  function tickMiddlePan() {{
    if (!panState) return;
    var dx = panState.curX - panState.startX;
    var dy = panState.curY - panState.startY;
    var sx = Math.abs(dx) > 6 ? (dx - Math.sign(dx) * 6) * 0.22 : 0;
    var sy = Math.abs(dy) > 6 ? (dy - Math.sign(dy) * 6) * 0.22 : 0;
    if (sx || sy) {{
      if (panState.scroller === document.scrollingElement || panState.scroller === document.documentElement || panState.scroller === document.body) {{
        window.scrollBy(sx, sy);
      }} else {{
        panState.scroller.scrollBy(sx, sy);
      }}
    }}
    panState.raf = requestAnimationFrame(tickMiddlePan);
  }}
  function onMiddleMove(ev) {{
    if (!panState) return;
    panState.curX = ev.clientX;
    panState.curY = ev.clientY;
    if (Math.hypot(ev.clientX - panState.startX, ev.clientY - panState.startY) > 6) {{
      panState.moved = true;
    }}
  }}
  function onMiddleUp(ev) {{
    if (!panState) return;
    if (ev.button === 1 && !panState.moved && !panState.toggleMode) {{
      panState.toggleMode = true;
      return;
    }}
    stopMiddlePan();
  }}
  function onMiddleKey(ev) {{
    if (ev.key === 'Escape') stopMiddlePan();
  }}
  function findScrollTarget(el) {{
    var node = el;
    while (node && node !== document.documentElement) {{
      if (node.nodeType === 1) {{
        var cs = getComputedStyle(node);
        var canY = /(auto|scroll)/.test(cs.overflowY) && node.scrollHeight > node.clientHeight;
        var canX = /(auto|scroll)/.test(cs.overflowX) && node.scrollWidth > node.clientWidth;
        if (canY || canX) return node;
      }}
      node = node.parentElement;
    }}
    return document.scrollingElement || document.documentElement;
  }}
  window.addEventListener('mousedown', function(e) {{
    if (panState && e.button !== 1) {{ stopMiddlePan(); return; }}
    if (e.button !== 1) return;
    if (panState) {{ stopMiddlePan(); e.preventDefault(); return; }}
    var t = e.target;
    if (t && t.closest && t.closest('a[href],input,textarea')) return;
    e.preventDefault();
    panState = {{
      startX: e.clientX,
      startY: e.clientY,
      curX: e.clientX,
      curY: e.clientY,
      moved: false,
      toggleMode: false,
      scroller: findScrollTarget(t),
      raf: 0,
    }};
    document.documentElement.style.setProperty('cursor', 'move', 'important');
    window.addEventListener('mousemove', onMiddleMove, true);
    window.addEventListener('mouseup', onMiddleUp, true);
    window.addEventListener('keydown', onMiddleKey, true);
    window.addEventListener('blur', stopMiddlePan);
    panState.raf = requestAnimationFrame(tickMiddlePan);
  }}, true);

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
        portable_mode,
        serde_json::to_string(&backend_info.api_url)?
    );

    MAIN_WINDOW_REVEALED.store(false, Ordering::SeqCst);
    MAIN_PAGE_LOADED.store(false, Ordering::SeqCst);

    let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Waluna Desktop")
        .inner_size(1280.0, 720.0)
        .min_inner_size(960.0, 600.0)
        .visible(false)
        .skip_taskbar(false)
        .background_color(Color(0, 0, 0, 0))
        .decorations(false)
        .transparent(true)
        .on_new_window(|url, _features| {
            let _ = open_external_url(url.as_str());
            tauri::webview::NewWindowResponse::Deny
        })
        .on_page_load(|window, payload| {
            if matches!(payload.event(), PageLoadEvent::Started) {
                mpv::close_document(window.app_handle().clone());
            }
            if matches!(payload.event(), PageLoadEvent::Finished) {
                MAIN_PAGE_LOADED.store(true, Ordering::SeqCst);
            }
        })
        .initialization_script(init_script);

    let window = apply_windows_webview_args(builder).build()?;
    #[cfg(windows)]
    if let Ok(hwnd) = window.hwnd() {
        native_cursors::set_main_hwnd(hwnd.0 as isize);
        mpv::attach_main_window(&window);
        apply_windows_window_corners(&window);
    }
    #[cfg(windows)]
    {
        install_webview_process_failed_handler(&window);
        spawn_webview_zombie_watchdog(app.app_handle().clone());
    }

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
    let inspector = std::sync::Arc::new(source_browser::TauriBrowserInspector::new(
        app.app_handle().clone(),
    ));
    let options = CoreOptions::desktop(config, paths.clone()).with_browser_inspector(inspector);
    let server = core::spawn_integrated_http(options).await?;

    Ok(StartedDesktopBackend {
        info: DesktopBackendInfo {
            api_url: server.api_url.clone(),
        },
        native_api: server.native_api,
        plugin_ui_registry: server.plugin_ui_registry,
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
    paths.bundled_plugins_dir = paths
        .bundled_plugins_dir
        .or_else(|| find_bundled_resource(app, "plugins"));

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
    let project_root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let relocated = match name {
        "sources" => Some(project_root.join("core/bundled/sources")),
        _ => None,
    };
    if let Some(dir) = relocated.filter(|dir| dir.is_dir()) {
        return Some(normalize_path(dir));
    }
    // In debug builds, prefer the real project directory over any copy Tauri
    // bundles next to the executable (e.g. `target/debug/sources`). Using the
    // project copy means editing a source file takes effect on app restart
    // without needing a full rebuild to refresh the bundled resources.
    if cfg!(debug_assertions) {
        let candidate = project_root.join(name);
        if candidate.exists() {
            return Some(normalize_path(candidate));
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

    let candidate = project_root.join(name);
    if candidate.exists() {
        return Some(normalize_path(candidate));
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
        assert!(args.contains("--disable-background-timer-throttling"));
        assert!(args.contains("--disable-renderer-backgrounding"));
        assert!(args.contains("--disable-backgrounding-occluded-windows"));
        assert!(args.contains("--disable-gpu-process-crash-limit"));
        assert!(args.contains("--disable-crash-reporter"));
        assert!(args.contains("CalculateNativeWinOcclusion"));
        assert!(args.contains("UseEcoQoSForBackgroundProcess"));
        assert!(args.contains("DirectCompositionUseNV12DecodeSwapChain"));
        assert!(args.contains("DisableVideoOverlayIfMoving"));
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
    fn room_deep_link_parser_accepts_only_valid_base64url_tickets() {
        assert_eq!(
            parse_safe_room_invite_uri("waluna://room/AbCdEfGh_0123-4567"),
            Some("waluna://room/AbCdEfGh_0123-4567".to_string())
        );
        assert_eq!(parse_safe_room_invite_uri("waluna://room/short"), None);
        assert_eq!(
            parse_safe_room_invite_uri("waluna://room/valid12345;calc.exe"),
            None
        );
        assert_eq!(
            parse_safe_room_invite_uri("waluna://room/../../etc/passwd"),
            None
        );
        assert_eq!(
            parse_safe_room_invite_uri("javascript:alert(1)"),
            None
        );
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

    #[cfg(all(windows, target_pointer_width = "64"))]
    #[test]
    fn windows_system_process_info_abi_layout_matches_x64() {
        assert_eq!(std::mem::size_of::<SystemProcessInformation>(), 0x100);
        assert_eq!(std::mem::size_of::<SystemThreadInformation>(), 0x50);
        let _ = find_fully_suspended_webview_children(std::process::id());
    }
}
