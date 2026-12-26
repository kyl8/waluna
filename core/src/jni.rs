#![cfg(feature = "mobile")]

use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

use jni::objects::{JClass, JString};
use jni::sys::{jboolean, jint, jlong, jstring, JNI_FALSE, JNI_TRUE};
use jni::JNIEnv;
use serde_json::json;
use tokio::runtime::Runtime;
use tokio::sync::oneshot;

use crate::config::AppConfig;
use crate::core::{self, CoreOptions, CoreRuntimePaths};
use crate::human_logs::{clear_human_logs, emit_human_log, recent_human_logs, HumanLogTag};
use crate::server_identity::current_server_identity;

struct MobileServerState {
    runtime: Runtime,
    shutdown_tx: Option<oneshot::Sender<()>>,
    running: bool,
    bound_port: u16,
    allow_lan: bool,
    started_at_ms: i64,
    last_error: Option<String>,
}

static MOBILE_SERVER: OnceLock<Mutex<Option<MobileServerState>>> = OnceLock::new();

fn state_lock() -> &'static Mutex<Option<MobileServerState>> {
    MOBILE_SERVER.get_or_init(|| Mutex::new(None))
}

fn jstring_to_rust(env: &mut JNIEnv, input: JString) -> Result<String, String> {
    env.get_string(&input)
        .map(|s| s.into())
        .map_err(|e| format!("invalid jstring: {e}"))
}

fn rust_to_jstring(env: &mut JNIEnv, value: &str) -> jstring {
    env.new_string(value)
        .map(|s| s.into_raw())
        .unwrap_or(std::ptr::null_mut())
}

#[no_mangle]
pub extern "system" fn Java_app_waluna_server_WalunaNativeBridge_startServer(
    mut env: JNIEnv,
    _class: JClass,
    data_dir: JString,
    cache_dir: JString,
    port: jint,
    allow_lan: jboolean,
) -> jint {
    let Ok(data_dir_str) = jstring_to_rust(&mut env, data_dir) else {
        return -1;
    };
    let Ok(cache_dir_str) = jstring_to_rust(&mut env, cache_dir) else {
        return -2;
    };
    let requested_port = if (1024..=65535).contains(&port) {
        port as u16
    } else {
        8080
    };
    let lan_enabled = allow_lan == JNI_TRUE;

    let mut guard = match state_lock().lock() {
        Ok(g) => g,
        Err(poisoned) => poisoned.into_inner(),
    };

    if let Some(existing) = guard.as_ref() {
        if existing.running {
            return existing.bound_port as jint;
        }
    }

    let runtime = match tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .worker_threads(2)
        .thread_name("waluna-mobile-core")
        .build()
    {
        Ok(rt) => rt,
        Err(err) => {
            emit_human_log(HumanLogTag::ERR, format!("Falha ao iniciar runtime: {err}"));
            return -3;
        }
    };

    let data_path = PathBuf::from(&data_dir_str);
    let cache_path = PathBuf::from(&cache_dir_str);
    std::env::set_var("WALUNA_USER_KEYS_FILE", data_path.join("userkeys.json"));
    // Android apps do not define HOME / XDG_* by default; crates like librqbit
    // and directories rely on them for DHT/cache paths.
    if std::env::var_os("HOME").is_none() {
        std::env::set_var("HOME", &data_path);
    }
    if std::env::var_os("XDG_CACHE_HOME").is_none() {
        std::env::set_var("XDG_CACHE_HOME", &cache_path);
    }
    if std::env::var_os("XDG_DATA_HOME").is_none() {
        std::env::set_var("XDG_DATA_HOME", &data_path);
    }
    let mut app_config = AppConfig::default();
    app_config.server.port = requested_port;
    app_config.server.host = if lan_enabled {
        "0.0.0.0".to_string()
    } else {
        "127.0.0.1".to_string()
    };
    app_config.cache.base_dir = cache_dir_str.clone();
    app_config.cache.downloads_dir = cache_path
        .join("downloads")
        .to_string_lossy()
        .to_string();

    let paths = CoreRuntimePaths::mobile(data_path, cache_path);
    let options = CoreOptions::mobile(app_config, paths, lan_enabled);

    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
    match runtime.block_on(core::spawn_mobile_http(options, shutdown_rx)) {
        Ok(bound_addr) => {
            let bound_port = bound_addr.port();
            let started_at_ms = chrono::Utc::now().timestamp_millis();
            *guard = Some(MobileServerState {
                runtime,
                shutdown_tx: Some(shutdown_tx),
                running: true,
                bound_port,
                allow_lan: lan_enabled,
                started_at_ms,
                last_error: None,
            });
            bound_port as jint
        }
        Err(err) => {
            emit_human_log(
                HumanLogTag::ERR,
                format!("Falha ao iniciar servidor na porta {requested_port}: {err}"),
            );
            -4
        }
    }
}

#[no_mangle]
pub extern "system" fn Java_app_waluna_server_WalunaNativeBridge_stopServer(
    _env: JNIEnv,
    _class: JClass,
) {
    let taken = match state_lock().lock() {
        Ok(mut g) => g.take(),
        Err(poisoned) => poisoned.into_inner().take(),
    };
    if let Some(mut state) = taken {
        if let Some(tx) = state.shutdown_tx.take() {
            let _ = tx.send(());
        }
        emit_human_log(HumanLogTag::INFO, "Servidor encerrado");
        state.runtime.shutdown_timeout(std::time::Duration::from_secs(2));
    }
}

#[no_mangle]
pub extern "system" fn Java_app_waluna_server_WalunaNativeBridge_isRunning(
    _env: JNIEnv,
    _class: JClass,
) -> jboolean {
    let running = state_lock()
        .lock()
        .ok()
        .and_then(|g| g.as_ref().map(|s| s.running))
        .unwrap_or(false);
    if running {
        JNI_TRUE
    } else {
        JNI_FALSE
    }
}

#[no_mangle]
pub extern "system" fn Java_app_waluna_server_WalunaNativeBridge_getServerStatusJson(
    mut env: JNIEnv,
    _class: JClass,
) -> jstring {
    let identity = current_server_identity();
    let payload = match state_lock().lock() {
        Ok(guard) => match guard.as_ref() {
            Some(state) if state.running => json!({
                "running": true,
                "port": state.bound_port,
                "allowLan": state.allow_lan,
                "startedAtMs": state.started_at_ms,
                "serverId": identity.server_id,
                "name": identity.name,
                "platform": identity.platform,
                "version": identity.version,
                "lastError": state.last_error,
            }),
            _ => json!({
                "running": false,
                "port": 0,
                "allowLan": false,
                "startedAtMs": 0,
                "serverId": identity.server_id,
                "name": identity.name,
                "platform": identity.platform,
                "version": identity.version,
                "lastError": serde_json::Value::Null,
            }),
        },
        Err(_) => json!({ "running": false }),
    };
    rust_to_jstring(&mut env, &payload.to_string())
}

#[no_mangle]
pub extern "system" fn Java_app_waluna_server_WalunaNativeBridge_getRecentLogsJson(
    mut env: JNIEnv,
    _class: JClass,
    since_id: jlong,
) -> jstring {
    let logs = recent_human_logs(since_id.max(0) as u64);
    let json_str = serde_json::to_string(&logs).unwrap_or_else(|_| "[]".to_string());
    rust_to_jstring(&mut env, &json_str)
}

#[no_mangle]
pub extern "system" fn Java_app_waluna_server_WalunaNativeBridge_clearLogs(
    _env: JNIEnv,
    _class: JClass,
) {
    clear_human_logs();
}
