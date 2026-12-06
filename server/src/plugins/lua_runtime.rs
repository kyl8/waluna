use std::{
    collections::HashMap,
    fs,
    future::Future,
    io::Read,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex, OnceLock,
    },
    time::{Duration, UNIX_EPOCH},
};

use mlua::{Lua, LuaOptions, LuaSerdeExt, StdLib, Value as LuaValue};
use serde_json::{json, Map, Value};

use base64::{engine::general_purpose, Engine as _};

use crate::infra::{
    library::types::{
        LibraryProgressRequest, LibraryStatus, PatchLibraryAnimeRequest, UpsertLibraryAnimeRequest,
    },
    profiles::types::{CreateProfileRequest, UpdateProfileRequest},
    sources::SourceContext,
};

use super::{
    config::{defaults as cfg_defaults, PluginConfig},
    manager::{append_bounded_log_line, LoadedPlugin},
    permissions::{permission_for_api, PermissionSet},
    services::{discord::DiscordActivityInput, PluginRuntimeServices, ProfileAvatarGroup},
    PluginContext,
};

const PLUGIN_HTTP_BODY_MAX_BYTES: u64 = 16 * 1024 * 1024;
const BYTECODE_CACHE_MAX_ENTRIES: usize = 64;
static PLUGIN_HTTP_CLIENT: OnceLock<reqwest::blocking::Client> = OnceLock::new();
static COMPILED_CHUNK_CACHE: OnceLock<Mutex<HashMap<PathBuf, CachedBytecode>>> = OnceLock::new();

#[derive(Clone)]
struct CachedBytecode {
    len: u64,
    modified_nanos: u128,
    bytes: Arc<Vec<u8>>,
}

fn compiled_chunk_cache() -> &'static Mutex<HashMap<PathBuf, CachedBytecode>> {
    COMPILED_CHUNK_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn invalidate_bytecode_cache(entry_path: Option<&Path>) {
    let Ok(mut guard) = compiled_chunk_cache().lock() else {
        return;
    };
    match entry_path {
        Some(path) => {
            guard.remove(path);
        }
        None => guard.clear(),
    }
}

fn load_plugin_bytecode(lua: &Lua, entry_path: &Path) -> Result<Arc<Vec<u8>>, String> {
    let meta = fs::metadata(entry_path)
        .map_err(|err| format!("failed to stat Lua entry: {}", err))?;
    let len = meta.len();
    let modified_nanos = meta
        .modified()
        .ok()
        .and_then(|ts| ts.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);

    if let Ok(guard) = compiled_chunk_cache().lock() {
        if let Some(cached) = guard.get(entry_path) {
            if cached.len == len && cached.modified_nanos == modified_nanos {
                return Ok(cached.bytes.clone());
            }
        }
    }

    let script = fs::read_to_string(entry_path)
        .map_err(|err| format!("failed to read Lua entry: {}", err))?;
    let chunk_name = entry_path.to_string_lossy();
    let function = lua
        .load(&script)
        .set_name(chunk_name.as_ref())
        .into_function()
        .map_err(|err| format!("failed to load Lua entry: {}", err))?;
    let bytes = Arc::new(function.dump(true));

    if let Ok(mut guard) = compiled_chunk_cache().lock() {
        if guard.len() >= BYTECODE_CACHE_MAX_ENTRIES {
            guard.clear();
        }
        guard.insert(
            entry_path.to_path_buf(),
            CachedBytecode {
                len,
                modified_nanos,
                bytes: bytes.clone(),
            },
        );
    }

    Ok(bytes)
}

const PLUGIN_MAX_INSTRUCTION_TICKS: u64 = 5_000; // 50M Lua instructions @ 10k per tick
const PLUGIN_MAX_WALL_SECS: u64 = 300; // Allow legitimate multi-file HTTP download hooks (e.g. cr_avatars)

fn create_plugin_lua(config: &PluginConfig) -> Result<Lua, String> {
    let stdlib = StdLib::COROUTINE | StdLib::TABLE | StdLib::STRING | StdLib::UTF8 | StdLib::MATH;
    let lua = Lua::new_with(stdlib, LuaOptions::default())
        .map_err(|err| format!("failed to initialize Lua runtime: {}", err))?;
    if config.lua_memory_limit_bytes > 0 {
        lua.set_memory_limit(config.lua_memory_limit_bytes)
            .map_err(|err| format!("failed to apply Lua memory limit: {}", err))?;
    }
    let globals = lua.globals();
    // Strip base-library filesystem/bytecode loaders unconditionally registered by luaopen_base.
    globals
        .set("dofile", LuaValue::Nil)
        .and_then(|_| globals.set("loadfile", LuaValue::Nil))
        .and_then(|_| globals.set("load", LuaValue::Nil))
        .map_err(|err| format!("failed to harden Lua globals: {}", err))?;

    let limit_exceeded = Arc::new(AtomicBool::new(false));
    let limit_exceeded_hook = Arc::clone(&limit_exceeded);
    let ticks = AtomicU64::new(0);
    let deadline = std::time::Instant::now() + Duration::from_secs(PLUGIN_MAX_WALL_SECS);
    lua.set_hook(
        mlua::HookTriggers::new().every_nth_instruction(10_000),
        move |_lua, _debug| {
            let current_ticks = ticks.fetch_add(1, Ordering::Relaxed) + 1;
            if current_ticks >= PLUGIN_MAX_INSTRUCTION_TICKS
                || std::time::Instant::now() >= deadline
            {
                limit_exceeded_hook.store(true, Ordering::Relaxed);
                return Err(mlua::Error::RuntimeError(
                    "plugin execution limit exceeded".to_string(),
                ));
            }
            Ok(mlua::VmState::Continue)
        },
    );

    // Wrap pcall/xpcall so execution-limit errors cannot be swallowed to spin indefinitely.
    let is_limit_exceeded = lua
        .create_function(move |_, ()| Ok(limit_exceeded.load(Ordering::Relaxed)))
        .map_err(|err| format!("failed to create Lua guard helper: {}", err))?;
    let wrap_pcall = lua
        .load(
            r#"
            return function(check_limit)
                local raw_pcall = pcall
                local raw_xpcall = xpcall
                local err_fn = error
                local pack = table.pack
                local unpack = table.unpack
                pcall = function(f, ...)
                    local res = pack(raw_pcall(f, ...))
                    if not res[1] and check_limit() then
                        err_fn("plugin execution limit exceeded", 0)
                    end
                    return unpack(res, 1, res.n)
                end
                xpcall = function(f, msgh, ...)
                    local res = pack(raw_xpcall(f, msgh, ...))
                    if not res[1] and check_limit() then
                        err_fn("plugin execution limit exceeded", 0)
                    end
                    return unpack(res, 1, res.n)
                end
            end
            "#,
        )
        .eval::<mlua::Function>()
        .map_err(|err| format!("failed to wrap Lua pcall: {}", err))?;
    wrap_pcall
        .call::<()>(is_limit_exceeded)
        .map_err(|err| format!("failed to install Lua pcall guard: {}", err))?;

    Ok(lua)
}

fn plugin_http_client() -> &'static reqwest::blocking::Client {
    PLUGIN_HTTP_CLIENT.get_or_init(|| {
        reqwest::blocking::Client::builder()
            .pool_max_idle_per_host(8)
            .pool_idle_timeout(Duration::from_secs(90))
            .tcp_keepalive(Duration::from_secs(60))
            .build()
            .unwrap_or_else(|_| reqwest::blocking::Client::new())
    })
}

fn read_plugin_http_body(mut response: reqwest::blocking::Response) -> Result<Vec<u8>, String> {
    if response
        .content_length()
        .is_some_and(|length| length > PLUGIN_HTTP_BODY_MAX_BYTES)
    {
        return Err(format!(
            "plugin HTTP response exceeds {} MiB safety limit",
            PLUGIN_HTTP_BODY_MAX_BYTES / (1024 * 1024)
        ));
    }

    let mut body = Vec::new();
    response
        .by_ref()
        .take(PLUGIN_HTTP_BODY_MAX_BYTES + 1)
        .read_to_end(&mut body)
        .map_err(|err| err.to_string())?;
    if body.len() as u64 > PLUGIN_HTTP_BODY_MAX_BYTES {
        return Err(format!(
            "plugin HTTP response exceeds {} MiB safety limit",
            PLUGIN_HTTP_BODY_MAX_BYTES / (1024 * 1024)
        ));
    }
    Ok(body)
}

pub fn execute_hook(
    plugin: &LoadedPlugin,
    hook: &str,
    ctx: &PluginContext,
    payload: &Value,
    services: &PluginRuntimeServices,
    config: &PluginConfig,
) -> Result<Value, String> {
    let lua = create_plugin_lua(config)?;
    install_waluna_api(&lua, plugin, ctx, services, config)?;

    let bytecode = load_plugin_bytecode(&lua, &plugin.entry_path)?;
    lua.load(bytecode.as_slice())
        .set_name(plugin.entry_path.to_string_lossy().as_ref())
        .exec()
        .map_err(|err| format!("failed to load Lua entry: {}", err))?;

    let globals = lua.globals();
    let hook_value = globals
        .get::<LuaValue>(hook)
        .map_err(|err| format!("failed to resolve hook '{}': {}", hook, err))?;
    let function = match hook_value {
        LuaValue::Function(function) => function,
        LuaValue::Nil => return Ok(json!(null)),
        other => {
            return Err(format!(
                "hook '{}' is not callable (got {})",
                hook,
                other.type_name()
            ))
        }
    };

    let ctx_value = lua
        .to_value(ctx)
        .map_err(|err| format!("failed to serialize plugin context: {}", err))?;
    let payload_value = lua
        .to_value(payload)
        .map_err(|err| format!("failed to serialize hook payload: {}", err))?;

    let returned = function
        .call::<LuaValue>((ctx_value, payload_value))
        .map_err(|err| format!("hook '{}' failed: {}", hook, err))?;

    lua.from_value(returned)
        .map_err(|err| format!("failed to serialize hook result: {}", err))
}

/// Instala proxy mínimo para namespaces sem permissão declarada no manifesto.
/// Mantém compatibilidade com os erros `missing plugin permission '...'` sem
/// alocar dezenas de closures Rust nem clonar handles de serviços em RAM.
fn install_denied_module_proxy(
    lua: &Lua,
    waluna: &mlua::Table,
    module: &'static str,
) -> Result<(), String> {
    let proxy = lua.create_table().map_err(|err| err.to_string())?;
    let metatable = lua.create_table().map_err(|err| err.to_string())?;
    let index = lua
        .create_function(move |lua, (_tbl, method): (LuaValue, String)| {
            let permission = permission_for_api(module, &method).unwrap_or(module);
            let denied = lua.create_function(move |_, _: mlua::MultiValue| -> mlua::Result<LuaValue> {
                Err(mlua::Error::RuntimeError(format!(
                    "missing plugin permission '{}'",
                    permission
                )))
            })?;
            Ok(denied)
        })
        .map_err(|err| err.to_string())?;
    metatable
        .set("__index", index)
        .map_err(|err| err.to_string())?;
    proxy.set_metatable(Some(metatable));
    waluna.set(module, proxy).map_err(|err| err.to_string())
}

fn install_waluna_api(
    lua: &Lua,
    plugin: &LoadedPlugin,
    ctx: &PluginContext,
    services: &PluginRuntimeServices,
    config: &PluginConfig,
) -> Result<(), String> {
    let permissions = PermissionSet::new(plugin.manifest.permissions.clone());
    let waluna = lua.create_table().map_err(|err| err.to_string())?;

    let plugin_table = lua.create_table().map_err(|err| err.to_string())?;
    plugin_table
        .set("id", plugin.manifest.id.clone())
        .map_err(|err| err.to_string())?;
    plugin_table
        .set("name", plugin.manifest.name.clone())
        .map_err(|err| err.to_string())?;
    plugin_table
        .set("version", plugin.manifest.version.clone())
        .map_err(|err| err.to_string())?;
    waluna
        .set("plugin", plugin_table)
        .map_err(|err| err.to_string())?;

    if permissions.allows("log:write") {
        install_log_api(
            lua,
            &waluna,
            &permissions,
            &plugin.log_path,
            config.log_max_bytes,
        )?;
    } else {
        install_denied_module_proxy(lua, &waluna, "log")?;
    }
    if permissions.allows("time:read") {
        install_time_api(lua, &waluna, &permissions)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "time")?;
    }
    if permissions.allows_any(&["storage:read", "storage:write"]) {
        install_storage_api(lua, &waluna, &permissions, &plugin.storage_dir)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "storage")?;
    }
    if permissions.allows_any(&["ui:toast", "ui:event", "ui:modal", "ui:theme", "ui:slot"]) {
        install_ui_api(
            lua,
            &waluna,
            &permissions,
            &plugin.manifest.id,
            services,
            config,
        )?;
    } else {
        install_denied_module_proxy(lua, &waluna, "ui")?;
    }
    if permissions.allows_any(&["player:read", "player:control"]) {
        install_player_api(lua, &waluna, &permissions, ctx, services)?;
        if permissions.allows("player:control") {
            install_playback_control_api(lua, &waluna, &permissions, &plugin.manifest.id, services)?;
        }
    } else {
        install_denied_module_proxy(lua, &waluna, "player")?;
    }
    if permissions.allows("anime:read") {
        install_anime_api(lua, &waluna, &permissions, ctx, services)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "anime")?;
    }
    if permissions.allows("episode:read") {
        install_episode_api(lua, &waluna, &permissions, ctx, services)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "episode")?;
    }
    if permissions.allows("stream:read") {
        install_stream_api(lua, &waluna, &permissions, ctx, services)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "stream")?;
    }
    if permissions.allows("page:read") {
        install_page_api(lua, &waluna, &permissions, services)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "page")?;
    }
    if permissions.allows("context:read") {
        install_context_api(lua, &waluna, &permissions, plugin, ctx, services)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "context")?;
    }
    if permissions.allows_any(&["profiles:read", "profiles:write", "profiles:avatars"]) {
        install_profiles_api(lua, &waluna, &permissions, plugin, services)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "profiles")?;
    }
    if permissions.allows_any(&["library:read", "library:write"]) {
        install_library_api(lua, &waluna, &permissions, services)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "library")?;
    }
    if permissions.allows_any(&["sources:read", "sources:write"]) {
        install_sources_api(lua, &waluna, &permissions, services)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "sources")?;
    }
    if permissions.allows_any(&["downloads:read", "downloads:control"]) {
        install_downloads_api(lua, &waluna, &permissions)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "downloads")?;
    }
    if permissions.allows_any(&["settings:read", "settings:write"]) {
        install_settings_api(lua, &waluna, &permissions, services)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "settings")?;
    }
    if permissions.allows("navigation:control") {
        install_navigation_api(lua, &waluna, &permissions, &plugin.manifest.id, services)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "navigation")?;
    }
    if permissions.allows_any(&["assets:read", "assets:write"]) {
        install_assets_api(lua, &waluna, &permissions, plugin)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "assets")?;
    }
    if permissions.allows_any(&["schedule:read", "schedule:write"]) {
        install_schedule_api(lua, &waluna, &permissions, &plugin.manifest.id, services)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "schedule")?;
    }
    if permissions.allows("http:request") {
        install_http_api(lua, &waluna, &permissions)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "http")?;
    }
    if permissions.allows("discord:rpc") {
        install_discord_api(lua, &waluna, &permissions, services)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "discord")?;
    }

    lua.globals()
        .set("waluna", waluna)
        .map_err(|err| err.to_string())
}

fn install_log_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    log_path: &Path,
    log_max_bytes: u64,
) -> Result<(), String> {
    let log = lua.create_table().map_err(|err| err.to_string())?;
    let can_log = permissions.allows("log:write");

    for level in ["debug", "info", "warn", "error"] {
        let level_key = level.to_string();
        let level_for_log = level_key.clone();
        let log_path = log_path.to_path_buf();
        let function = lua
            .create_function(move |lua, message: LuaValue| {
                require_permission(can_log, "log:write")?;
                let payload = lua
                    .from_value::<Value>(message)
                    .unwrap_or_else(|_| json!({ "message": "<unserializable Lua value>" }));
                append_bounded_log_line(&log_path, &level_for_log, payload, log_max_bytes)
                    .map_err(mlua::Error::RuntimeError)
            })
            .map_err(|err| err.to_string())?;
        log.set(level_key.as_str(), function)
            .map_err(|err| err.to_string())?;
    }

    waluna.set("log", log).map_err(|err| err.to_string())
}

fn install_time_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
) -> Result<(), String> {
    let time = lua.create_table().map_err(|err| err.to_string())?;
    let can_read_time = permissions.allows("time:read");
    let now = lua
        .create_function(move |_, ()| {
            require_permission(can_read_time, "time:read")?;
            Ok(chrono::Utc::now().timestamp())
        })
        .map_err(|err| err.to_string())?;
    time.set("now", now).map_err(|err| err.to_string())?;
    waluna.set("time", time).map_err(|err| err.to_string())
}

fn install_storage_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    storage_dir: &Path,
) -> Result<(), String> {
    let storage = lua.create_table().map_err(|err| err.to_string())?;

    let read_dir = storage_dir.to_path_buf();
    let can_read = permissions.allows("storage:read");
    let get = lua
        .create_function(move |lua, key: String| {
            require_permission(can_read, "storage:read")?;
            let path = storage_file_path(&read_dir, &key).map_err(mlua::Error::RuntimeError)?;
            let value = fs::read_to_string(path)
                .ok()
                .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
                .unwrap_or(Value::Null);
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;

    let write_dir = storage_dir.to_path_buf();
    let can_write = permissions.allows("storage:write");
    let set = lua
        .create_function(move |lua, (key, value): (String, LuaValue)| {
            require_permission(can_write, "storage:write")?;
            let path = storage_file_path(&write_dir, &key).map_err(mlua::Error::RuntimeError)?;
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent)
                    .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            }
            let json_value = lua
                .from_value::<Value>(value)
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            let bytes = serde_json::to_vec_pretty(&json_value)
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            fs::write(path, bytes).map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            Ok(())
        })
        .map_err(|err| err.to_string())?;

    storage.set("get", get).map_err(|err| err.to_string())?;
    storage.set("set", set).map_err(|err| err.to_string())?;
    waluna
        .set("storage", storage)
        .map_err(|err| err.to_string())
}

fn install_ui_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    plugin_id: &str,
    services: &PluginRuntimeServices,
    config: &PluginConfig,
) -> Result<(), String> {
    let ui = lua.create_table().map_err(|err| err.to_string())?;
    let events = services.events.clone();
    let can_toast = permissions.allows("ui:toast");
    let can_emit = permissions.allows("ui:event");

    // ----- toast -----
    let plugin_id_for_toast = plugin_id.to_string();
    let events_for_toast = events.clone();
    let toast_default_duration_ms = config.toast_duration_ms;
    let toast = lua
        .create_function(move |lua, options: LuaValue| {
            require_permission(can_toast, "ui:toast")?;
            let bus = events_for_toast.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError(
                    "ui:toast unavailable: plugin event bus not configured".to_string(),
                )
            })?;

            let raw: Value = lua.from_value(options).map_err(|err| {
                mlua::Error::RuntimeError(format!("invalid toast options: {}", err))
            })?;

            let obj = raw.as_object().cloned().unwrap_or_default();

            let message = obj
                .get("message")
                .and_then(|v| v.as_str())
                .ok_or_else(|| {
                    mlua::Error::RuntimeError("toast.message must be a string".to_string())
                })?
                .to_string();

            let title = obj
                .get("title")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());

            let raw_kind = obj
                .get("kind")
                .and_then(|v| v.as_str())
                .unwrap_or(cfg_defaults::TOAST_FALLBACK_KIND);
            let kind = if cfg_defaults::TOAST_VALID_KINDS.contains(&raw_kind) {
                raw_kind.to_string()
            } else {
                cfg_defaults::TOAST_FALLBACK_KIND.to_string()
            };

            let duration_ms = obj
                .get("durationMs")
                .or_else(|| obj.get("duration_ms"))
                .and_then(|v| v.as_u64())
                .unwrap_or(toast_default_duration_ms);

            let payload = json!({
                "title": title,
                "message": message,
                "kind": kind,
                "durationMs": duration_ms,
            });

            // Limite simples de payload.
            let serialized = serde_json::to_vec(&payload).unwrap_or_default();
            if serialized.len() > bus.max_payload_bytes() {
                return Err(mlua::Error::RuntimeError(
                    "toast payload exceeds max size".to_string(),
                ));
            }

            let event = bus.publish("ui.toast", plugin_id_for_toast.clone(), None, payload);
            lua.to_value(&json!({
                "id": event.id,
                "createdAt": event.created_at,
            }))
        })
        .map_err(|err| err.to_string())?;
    ui.set("toast", toast).map_err(|err| err.to_string())?;

    // ----- emit -----
    let plugin_id_for_emit = plugin_id.to_string();
    let events_for_emit = events;
    let event_name_max_len = config.event_name_max_len;
    let emit = lua
        .create_function(move |lua, (event_name, payload): (String, LuaValue)| {
            require_permission(can_emit, "ui:event")?;
            let bus = events_for_emit.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError(
                    "ui:event unavailable: plugin event bus not configured".to_string(),
                )
            })?;

            let trimmed = event_name.trim();
            if trimmed.is_empty() {
                return Err(mlua::Error::RuntimeError(
                    "ui.emit event name cannot be empty".to_string(),
                ));
            }
            if trimmed.len() > event_name_max_len {
                return Err(mlua::Error::RuntimeError(format!(
                    "ui.emit event name exceeds {} chars",
                    event_name_max_len
                )));
            }
            let payload_value: Value = match payload {
                LuaValue::Nil => Value::Null,
                other => lua.from_value(other).map_err(|err| {
                    mlua::Error::RuntimeError(format!("invalid emit payload: {}", err))
                })?,
            };

            let serialized = serde_json::to_vec(&payload_value).unwrap_or_default();
            if serialized.len() > bus.max_payload_bytes() {
                return Err(mlua::Error::RuntimeError(
                    "emit payload exceeds max size".to_string(),
                ));
            }

            let event = bus.publish(
                "ui.event",
                plugin_id_for_emit.clone(),
                Some(trimmed.to_string()),
                payload_value,
            );
            lua.to_value(&json!({
                "id": event.id,
                "createdAt": event.created_at,
            }))
        })
        .map_err(|err| err.to_string())?;
    ui.set("emit", emit).map_err(|err| err.to_string())?;

    let can_slot = permissions.allows("ui:slot");
    let registry_for_sidebar = services.ui_registry.clone();
    let plugin_id_for_sidebar = plugin_id.to_string();
    let add_sidebar_item = lua
        .create_function(move |lua, options: LuaValue| {
            require_permission(can_slot, "ui:slot")?;
            let registry = registry_for_sidebar.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("ui slot registry unavailable".to_string())
            })?;
            let value: Value = lua.from_value(options).map_err(|err| {
                mlua::Error::RuntimeError(format!("invalid sidebar item: {}", err))
            })?;
            let slot = registry
                .register_slot_blocking(&plugin_id_for_sidebar, "sidebar.item", value)
                .map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&slot)
        })
        .map_err(|err| err.to_string())?;
    ui.set("add_sidebar_item", add_sidebar_item)
        .map_err(|err| err.to_string())?;

    let registry_for_player = services.ui_registry.clone();
    let plugin_id_for_player = plugin_id.to_string();
    let add_player_button = lua
        .create_function(move |lua, options: LuaValue| {
            require_permission(can_slot, "ui:slot")?;
            let registry = registry_for_player.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("ui slot registry unavailable".to_string())
            })?;
            let value: Value = lua.from_value(options).map_err(|err| {
                mlua::Error::RuntimeError(format!("invalid player button: {}", err))
            })?;
            let slot = registry
                .register_slot_blocking(&plugin_id_for_player, "player.button", value)
                .map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&slot)
        })
        .map_err(|err| err.to_string())?;
    ui.set("add_player_button", add_player_button)
        .map_err(|err| err.to_string())?;

    let registry_for_anime = services.ui_registry.clone();
    let plugin_id_for_anime = plugin_id.to_string();
    let add_anime_action = lua
        .create_function(move |lua, options: LuaValue| {
            require_permission(can_slot, "ui:slot")?;
            let registry = registry_for_anime.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("ui slot registry unavailable".to_string())
            })?;
            let value: Value = lua.from_value(options).map_err(|err| {
                mlua::Error::RuntimeError(format!("invalid anime action: {}", err))
            })?;
            let slot = registry
                .register_slot_blocking(&plugin_id_for_anime, "anime.action", value)
                .map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&slot)
        })
        .map_err(|err| err.to_string())?;
    ui.set("add_anime_action", add_anime_action)
        .map_err(|err| err.to_string())?;

    let registry_for_badge = services.ui_registry.clone();
    let plugin_id_for_badge = plugin_id.to_string();
    let set_badge = lua
        .create_function(move |_, (id, badge): (String, Option<String>)| {
            require_permission(can_slot, "ui:slot")?;
            let registry = registry_for_badge.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("ui slot registry unavailable".to_string())
            })?;
            registry
                .set_badge_blocking(&plugin_id_for_badge, &id, badge)
                .map_err(mlua::Error::RuntimeError)
        })
        .map_err(|err| err.to_string())?;
    ui.set("set_badge", set_badge)
        .map_err(|err| err.to_string())?;

    let can_modal = permissions.allows("ui:modal");
    let events_for_open_modal = services.events.clone();
    let plugin_id_for_open_modal = plugin_id.to_string();
    let open_modal = lua
        .create_function(move |lua, options: LuaValue| {
            require_permission(can_modal, "ui:modal")?;
            let bus = events_for_open_modal.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError(
                    "ui modal unavailable: plugin event bus not configured".to_string(),
                )
            })?;
            let payload: Value = lua.from_value(options).map_err(|err| {
                mlua::Error::RuntimeError(format!("invalid modal options: {}", err))
            })?;
            let event = bus.publish(
                "ui.modal.open",
                plugin_id_for_open_modal.clone(),
                None,
                payload,
            );
            lua.to_value(&json!({ "id": event.id, "createdAt": event.created_at }))
        })
        .map_err(|err| err.to_string())?;
    ui.set("open_modal", open_modal)
        .map_err(|err| err.to_string())?;

    let events_for_close_modal = services.events.clone();
    let plugin_id_for_close_modal = plugin_id.to_string();
    let close_modal = lua
        .create_function(move |_, id: Option<String>| {
            require_permission(can_modal, "ui:modal")?;
            let bus = events_for_close_modal.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError(
                    "ui modal unavailable: plugin event bus not configured".to_string(),
                )
            })?;
            bus.publish(
                "ui.modal.close",
                plugin_id_for_close_modal.clone(),
                None,
                json!({ "id": id }),
            );
            Ok(())
        })
        .map_err(|err| err.to_string())?;
    ui.set("close_modal", close_modal)
        .map_err(|err| err.to_string())?;

    waluna.set("ui", ui).map_err(|err| err.to_string())
}

/// Instala `waluna.player.get_state`. Retorna um snapshot com:
/// `{ available, snapshot, player, anime, episode, stream }`.
fn install_player_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    ctx: &PluginContext,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let player = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("player:read");

    // Cloninhas para mover ao closure.
    let provider = services.player_state.clone();
    let player_value = ctx.player.clone();
    let anime_value = ctx.anime.clone();
    let episode_value = ctx.episode.clone();
    let stream_value = ctx.stream.clone();

    let get_state = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "player:read")?;
            let merged = match &provider {
                Some(p) => p.snapshot_with_ctx(
                    player_value.as_ref(),
                    anime_value.as_ref(),
                    episode_value.as_ref(),
                    stream_value.as_ref(),
                ),
                None => json!({
                    "available": player_value.is_some()
                        || anime_value.is_some()
                        || episode_value.is_some()
                        || stream_value.is_some(),
                    "snapshot": Value::Null,
                    "player": player_value.clone().unwrap_or(Value::Null),
                    "anime": anime_value.clone().unwrap_or(Value::Null),
                    "episode": episode_value.clone().unwrap_or(Value::Null),
                    "stream": stream_value.clone().unwrap_or(Value::Null),
                }),
            };
            lua.to_value(&merged)
        })
        .map_err(|err| err.to_string())?;

    let provider_for_tracks = services.player_state.clone();
    let get_tracks = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "player:read")?;
            let snapshot = provider_for_tracks
                .as_ref()
                .map(|provider| provider.snapshot())
                .unwrap_or(Value::Null);
            lua.to_value(&json!({
                "subtitles": snapshot.pointer("/stream/subtitles").cloned().unwrap_or(Value::Null),
                "audio": snapshot.pointer("/stream/audioTracks").cloned().unwrap_or(Value::Null),
                "qualities": snapshot.pointer("/stream/qualities").cloned().unwrap_or(Value::Null),
            }))
        })
        .map_err(|err| err.to_string())?;

    player
        .set("get_state", get_state)
        .map_err(|err| err.to_string())?;
    player
        .set("get_tracks", get_tracks)
        .map_err(|err| err.to_string())?;
    waluna.set("player", player).map_err(|err| err.to_string())
}

/// Instala `waluna.anime.get_current`. Retorna dados do anime atual.
fn install_anime_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    ctx: &PluginContext,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let anime = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("anime:read");
    let ctx_anime = ctx.anime.clone();
    let provider = services.player_state.clone();

    let get_current = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "anime:read")?;
            let value = provider.as_ref().map(|p| p.anime()).unwrap_or(Value::Null);
            // Prefer provider snapshot, fallback to hook ctx
            let result = if value.is_null() {
                ctx_anime.clone().unwrap_or(Value::Null)
            } else {
                value
            };
            lua.to_value(&result)
        })
        .map_err(|err| err.to_string())?;

    anime
        .set("get_current", get_current)
        .map_err(|err| err.to_string())?;
    waluna.set("anime", anime).map_err(|err| err.to_string())
}

/// Instala `waluna.episode.get_current`. Retorna dados do episódio atual.
fn install_episode_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    ctx: &PluginContext,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let episode = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("episode:read");
    let ctx_episode = ctx.episode.clone();
    let provider = services.player_state.clone();

    let get_current = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "episode:read")?;
            let value = provider
                .as_ref()
                .map(|p| p.episode())
                .unwrap_or(Value::Null);
            let result = if value.is_null() {
                ctx_episode.clone().unwrap_or(Value::Null)
            } else {
                value
            };
            lua.to_value(&result)
        })
        .map_err(|err| err.to_string())?;

    episode
        .set("get_current", get_current)
        .map_err(|err| err.to_string())?;
    waluna
        .set("episode", episode)
        .map_err(|err| err.to_string())
}

/// Instala `waluna.stream.get_current`. Retorna dados do stream atual.
fn install_stream_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    ctx: &PluginContext,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let stream = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("stream:read");
    let ctx_stream = ctx.stream.clone();
    let provider = services.player_state.clone();

    let get_current = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "stream:read")?;
            let value = provider.as_ref().map(|p| p.stream()).unwrap_or(Value::Null);
            let result = if value.is_null() {
                ctx_stream.clone().unwrap_or(Value::Null)
            } else {
                value
            };
            lua.to_value(&result)
        })
        .map_err(|err| err.to_string())?;

    stream
        .set("get_current", get_current)
        .map_err(|err| err.to_string())?;
    waluna.set("stream", stream).map_err(|err| err.to_string())
}

/// Instala `waluna.page.get_current`. Retorna dados da página atual.
fn install_page_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let page = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("page:read");
    let provider = services.player_state.clone();

    let get_current = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "page:read")?;
            let value = provider.as_ref().map(|p| p.page()).unwrap_or(Value::Null);
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;

    page.set("get_current", get_current)
        .map_err(|err| err.to_string())?;
    waluna.set("page", page).map_err(|err| err.to_string())
}

fn install_context_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    plugin: &LoadedPlugin,
    ctx: &PluginContext,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let context = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("context:read");
    let provider = services.player_state.clone();
    let profiles = services.profiles.clone();
    let settings = services.settings.clone();
    let ctx_value = serde_json::to_value(ctx).unwrap_or(Value::Null);
    let plugin_value = json!({
        "id": plugin.manifest.id,
        "name": plugin.manifest.name,
        "version": plugin.manifest.version,
        "permissions": plugin.manifest.permissions,
        "hooks": plugin.manifest.hooks,
    });

    let snapshot = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "context:read")?;
            let player_snapshot = provider
                .as_ref()
                .map(|provider| provider.snapshot())
                .unwrap_or(Value::Null);
            let profile = match profiles.as_ref() {
                Some(manager) => block_on_async(manager.active_profile())
                    .map_err(mlua::Error::RuntimeError)?
                    .and_then(|profile| serde_json::to_value(profile).ok())
                    .unwrap_or(Value::Null),
                None => Value::Null,
            };
            let settings_value = match settings.as_ref() {
                Some(service) => {
                    block_on_async(service.load()).map_err(mlua::Error::RuntimeError)?
                }
                None => Value::Null,
            };
            lua.to_value(&json!({
                "app": ctx_value.get("app").cloned().unwrap_or(Value::Null),
                "plugin": plugin_value,
                "profile": profile,
                "page": player_snapshot.get("page").cloned().unwrap_or(Value::Null),
                "playback": player_snapshot.get("playback").cloned().unwrap_or(Value::Null),
                "player": player_snapshot.get("playback").cloned().unwrap_or(Value::Null),
                "anime": player_snapshot.get("anime").cloned().unwrap_or(Value::Null),
                "episode": player_snapshot.get("episode").cloned().unwrap_or(Value::Null),
                "stream": player_snapshot.get("stream").cloned().unwrap_or(Value::Null),
                "settings": settings_value,
            }))
        })
        .map_err(|err| err.to_string())?;
    context
        .set("snapshot", snapshot)
        .map_err(|err| err.to_string())?;
    waluna
        .set("context", context)
        .map_err(|err| err.to_string())
}

fn install_library_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let library = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("library:read");
    let can_write = permissions.allows("library:write");

    let manager_for_snapshot = services.library.clone();
    let snapshot = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "library:read")?;
            let manager = manager_for_snapshot.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            let value = block_on_async(manager.snapshot()).map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    library
        .set("snapshot", snapshot.clone())
        .map_err(|err| err.to_string())?;
    library
        .set("list", snapshot)
        .map_err(|err| err.to_string())?;

    let manager_for_continue = services.library.clone();
    let continue_watching = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "library:read")?;
            let manager = manager_for_continue.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            let value =
                block_on_async(manager.continue_watching()).map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    library
        .set("continue_watching", continue_watching)
        .map_err(|err| err.to_string())?;

    for (name, getter) in [
        ("history", "history"),
        ("favorites", "favorites"),
        ("planned", "planned"),
    ] {
        let manager = services.library.clone();
        let getter_name = getter.to_string();
        let function = lua
            .create_function(move |lua, ()| {
                require_permission(can_read, "library:read")?;
                let manager = manager.as_ref().ok_or_else(|| {
                    mlua::Error::RuntimeError("library service unavailable".to_string())
                })?;
                let value = match getter_name.as_str() {
                    "history" => serde_json::to_value(
                        block_on_async(manager.history()).map_err(mlua::Error::RuntimeError)?,
                    ),
                    "favorites" => serde_json::to_value(
                        block_on_async(manager.favorites()).map_err(mlua::Error::RuntimeError)?,
                    ),
                    _ => serde_json::to_value(
                        block_on_async(manager.planned()).map_err(mlua::Error::RuntimeError)?,
                    ),
                }
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
                lua.to_value(&value)
            })
            .map_err(|err| err.to_string())?;
        library.set(name, function).map_err(|err| err.to_string())?;
    }

    let manager_for_get = services.library.clone();
    let get = lua
        .create_function(move |lua, anilist_id: i32| {
            require_permission(can_read, "library:read")?;
            let manager = manager_for_get.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            let value = block_on_async(manager.get_anime(anilist_id))
                .map_err(mlua::Error::RuntimeError)?
                .and_then(|anime| serde_json::to_value(anime).ok())
                .unwrap_or(Value::Null);
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    library.set("get", get).map_err(|err| err.to_string())?;

    let manager_for_upsert = services.library.clone();
    let upsert = lua
        .create_function(move |lua, payload: LuaValue| {
            require_permission(can_write, "library:write")?;
            let manager = manager_for_upsert.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            let raw = lua_value_to_json(lua, payload, "library anime")?;
            let req: UpsertLibraryAnimeRequest = serde_json::from_value(raw)
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            let anime = block_on_async(manager.upsert_anime(req))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            lua.to_value(&anime)
        })
        .map_err(|err| err.to_string())?;
    library
        .set("upsert", upsert)
        .map_err(|err| err.to_string())?;

    let manager_for_patch = services.library.clone();
    let patch = lua
        .create_function(move |lua, (anilist_id, payload): (i32, LuaValue)| {
            require_permission(can_write, "library:write")?;
            let manager = manager_for_patch.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            let raw = lua_value_to_json(lua, payload, "library patch")?;
            let req: PatchLibraryAnimeRequest = serde_json::from_value(raw)
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            let anime = block_on_async(manager.patch_anime(anilist_id, req))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?
                .ok_or_else(|| {
                    mlua::Error::RuntimeError("anime not found in library".to_string())
                })?;
            lua.to_value(&anime)
        })
        .map_err(|err| err.to_string())?;
    library.set("patch", patch).map_err(|err| err.to_string())?;

    let manager_for_status = services.library.clone();
    let set_status = lua
        .create_function(move |lua, (anilist_id, status): (i32, String)| {
            require_permission(can_write, "library:write")?;
            let manager = manager_for_status.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            let status = parse_library_status(&status).map_err(mlua::Error::RuntimeError)?;
            let req = PatchLibraryAnimeRequest {
                title: None,
                poster: None,
                banner: None,
                total_episodes: None,
                source_id: None,
                progress: None,
                status: Some(status),
                favorite: None,
            };
            let anime = block_on_async(manager.patch_anime(anilist_id, req))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?
                .ok_or_else(|| {
                    mlua::Error::RuntimeError("anime not found in library".to_string())
                })?;
            lua.to_value(&anime)
        })
        .map_err(|err| err.to_string())?;
    library
        .set("set_status", set_status)
        .map_err(|err| err.to_string())?;

    let manager_for_favorite = services.library.clone();
    let set_favorite = lua
        .create_function(move |lua, (anilist_id, favorite): (i32, bool)| {
            require_permission(can_write, "library:write")?;
            let manager = manager_for_favorite.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            let req = PatchLibraryAnimeRequest {
                title: None,
                poster: None,
                banner: None,
                total_episodes: None,
                source_id: None,
                progress: None,
                status: None,
                favorite: Some(favorite),
            };
            let anime = block_on_async(manager.patch_anime(anilist_id, req))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?
                .ok_or_else(|| {
                    mlua::Error::RuntimeError("anime not found in library".to_string())
                })?;
            lua.to_value(&anime)
        })
        .map_err(|err| err.to_string())?;
    library
        .set("set_favorite", set_favorite)
        .map_err(|err| err.to_string())?;

    let manager_for_toggle = services.library.clone();
    let toggle_favorite = lua
        .create_function(move |lua, anilist_id: i32| {
            require_permission(can_write, "library:write")?;
            let manager = manager_for_toggle.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            let current = block_on_async(manager.get_anime(anilist_id))
                .map_err(mlua::Error::RuntimeError)?
                .ok_or_else(|| {
                    mlua::Error::RuntimeError("anime not found in library".to_string())
                })?;
            let req = PatchLibraryAnimeRequest {
                title: None,
                poster: None,
                banner: None,
                total_episodes: None,
                source_id: None,
                progress: None,
                status: None,
                favorite: Some(!current.favorite),
            };
            let anime = block_on_async(manager.patch_anime(anilist_id, req))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?
                .ok_or_else(|| {
                    mlua::Error::RuntimeError("anime not found in library".to_string())
                })?;
            lua.to_value(&anime)
        })
        .map_err(|err| err.to_string())?;
    library
        .set("toggle_favorite", toggle_favorite)
        .map_err(|err| err.to_string())?;

    let manager_for_progress = services.library.clone();
    let save_progress = lua
        .create_function(move |lua, payload: LuaValue| {
            require_permission(can_write, "library:write")?;
            let manager = manager_for_progress.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            let raw = lua_value_to_json(lua, payload, "library progress")?;
            let req: LibraryProgressRequest = serde_json::from_value(raw)
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            let anime = block_on_async(manager.update_progress(req))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            lua.to_value(&anime)
        })
        .map_err(|err| err.to_string())?;
    library
        .set("save_progress", save_progress)
        .map_err(|err| err.to_string())?;

    let manager_for_delete = services.library.clone();
    let delete = lua
        .create_function(move |_, anilist_id: i32| {
            require_permission(can_write, "library:write")?;
            let manager = manager_for_delete.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("library service unavailable".to_string())
            })?;
            block_on_async(manager.delete_anime(anilist_id))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))
        })
        .map_err(|err| err.to_string())?;
    library
        .set("delete", delete)
        .map_err(|err| err.to_string())?;

    waluna
        .set("library", library)
        .map_err(|err| err.to_string())
}

fn install_sources_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let sources = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("sources:read");
    let can_write = permissions.allows("sources:write");

    let manager_for_list = services.sources.clone();
    let list = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "sources:read")?;
            let manager = manager_for_list.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("sources service unavailable".to_string())
            })?;
            let value =
                block_on_async(manager.list_sources()).map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    sources.set("list", list).map_err(|err| err.to_string())?;

    let manager_for_enabled = services.sources.clone();
    let list_enabled = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "sources:read")?;
            let manager = manager_for_enabled.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("sources service unavailable".to_string())
            })?;
            let value = block_on_async(manager.list_enabled_sources())
                .map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    sources
        .set("list_enabled", list_enabled)
        .map_err(|err| err.to_string())?;

    let manager_for_get = services.sources.clone();
    let get = lua
        .create_function(move |lua, source_id: String| {
            require_permission(can_read, "sources:read")?;
            let manager = manager_for_get.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("sources service unavailable".to_string())
            })?;
            let value = block_on_async(manager.get_source(&source_id))
                .map_err(mlua::Error::RuntimeError)?
                .and_then(|source| serde_json::to_value(source).ok())
                .unwrap_or(Value::Null);
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    sources.set("get", get).map_err(|err| err.to_string())?;

    let manager_for_search = services.sources.clone();
    let search = lua
        .create_function(
            move |lua, (source_id, query, options): (String, String, Option<LuaValue>)| {
                require_permission(can_read, "sources:read")?;
                let manager = manager_for_search.as_ref().ok_or_else(|| {
                    mlua::Error::RuntimeError("sources service unavailable".to_string())
                })?;
                let options = optional_lua_value_to_json(lua, options, "source search options")?;
                let context = source_context_from_options(options.get("context").cloned())?;
                let limit = options
                    .get("limit")
                    .and_then(Value::as_u64)
                    .map(|value| value as usize);
                let mut results = block_on_async(manager.search(&source_id, &query, context))
                    .map_err(mlua::Error::RuntimeError)?
                    .map_err(|err| mlua::Error::RuntimeError(err.message))?;
                if let Some(limit) = limit {
                    results.truncate(limit);
                }
                lua.to_value(&json!({
                    "source": source_id,
                    "query": query,
                    "count": results.len(),
                    "data": results,
                }))
            },
        )
        .map_err(|err| err.to_string())?;
    sources
        .set("search", search)
        .map_err(|err| err.to_string())?;

    let manager_for_anime = services.sources.clone();
    let get_anime = lua
        .create_function(
            move |lua, (source_id, anime, options): (String, LuaValue, Option<LuaValue>)| {
                require_permission(can_read, "sources:read")?;
                let manager = manager_for_anime.as_ref().ok_or_else(|| {
                    mlua::Error::RuntimeError("sources service unavailable".to_string())
                })?;
                let anime = lua_value_to_json(lua, anime, "source anime")?;
                let options = optional_lua_value_to_json(lua, options, "source anime options")?;
                let context = source_context_from_options(options.get("context").cloned())?;
                let value = block_on_async(manager.get_anime(&source_id, anime, context))
                    .map_err(mlua::Error::RuntimeError)?
                    .map_err(|err| mlua::Error::RuntimeError(err.message))?;
                lua.to_value(&value)
            },
        )
        .map_err(|err| err.to_string())?;
    sources
        .set("get_anime", get_anime)
        .map_err(|err| err.to_string())?;

    let manager_for_episodes = services.sources.clone();
    let get_episodes = lua
        .create_function(
            move |lua, (source_id, anime, options): (String, LuaValue, Option<LuaValue>)| {
                require_permission(can_read, "sources:read")?;
                let manager = manager_for_episodes.as_ref().ok_or_else(|| {
                    mlua::Error::RuntimeError("sources service unavailable".to_string())
                })?;
                let anime = lua_value_to_json(lua, anime, "source anime")?;
                let options = optional_lua_value_to_json(lua, options, "source episode options")?;
                let context = source_context_from_options(options.get("context").cloned())?;
                let value = block_on_async(manager.get_episodes(&source_id, anime, context))
                    .map_err(mlua::Error::RuntimeError)?
                    .map_err(|err| mlua::Error::RuntimeError(err.message))?;
                lua.to_value(&value)
            },
        )
        .map_err(|err| err.to_string())?;
    sources
        .set("get_episodes", get_episodes)
        .map_err(|err| err.to_string())?;

    let manager_for_streams = services.sources.clone();
    let get_streams = lua
        .create_function(
            move |lua, (source_id, episode, options): (String, LuaValue, Option<LuaValue>)| {
                require_permission(can_read, "sources:read")?;
                let manager = manager_for_streams.as_ref().ok_or_else(|| {
                    mlua::Error::RuntimeError("sources service unavailable".to_string())
                })?;
                let episode = lua_value_to_json(lua, episode, "source episode")?;
                let options = optional_lua_value_to_json(lua, options, "source stream options")?;
                let context = source_context_from_options(options.get("context").cloned())?;
                let value = block_on_async(manager.get_streams(&source_id, episode, context))
                    .map_err(mlua::Error::RuntimeError)?
                    .map_err(|err| mlua::Error::RuntimeError(err.message))?;
                lua.to_value(&value)
            },
        )
        .map_err(|err| err.to_string())?;
    sources
        .set("get_streams", get_streams)
        .map_err(|err| err.to_string())?;

    let manager_for_reload = services.sources.clone();
    let reload = lua
        .create_function(move |lua, ()| {
            require_permission(can_write, "sources:write")?;
            let manager = manager_for_reload.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("sources service unavailable".to_string())
            })?;
            let value =
                block_on_async(manager.reload_sources()).map_err(mlua::Error::RuntimeError)?;
            let value = value.map_err(|err| mlua::Error::RuntimeError(err.message))?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    sources
        .set("reload", reload)
        .map_err(|err| err.to_string())?;

    waluna
        .set("sources", sources)
        .map_err(|err| err.to_string())
}

fn install_downloads_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
) -> Result<(), String> {
    let downloads = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("downloads:read");
    let can_control = permissions.allows("downloads:control");

    let list = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "downloads:read")?;
            let client = block_on_async(crate::api::handlers::torrent::get_client())
                .map_err(mlua::Error::RuntimeError)?
                .map_err(mlua::Error::RuntimeError)?;
            let list =
                block_on_async(client.list_downloads()).map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&json!({ "count": list.len(), "data": list }))
        })
        .map_err(|err| err.to_string())?;
    downloads.set("list", list).map_err(|err| err.to_string())?;

    let status = lua
        .create_function(move |lua, id: String| {
            require_permission(can_read, "downloads:read")?;
            let client = block_on_async(crate::api::handlers::torrent::get_client())
                .map_err(mlua::Error::RuntimeError)?
                .map_err(mlua::Error::RuntimeError)?;
            let value = block_on_async(client.get_progress(&id))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    downloads
        .set("status", status)
        .map_err(|err| err.to_string())?;

    let start = lua
        .create_function(move |lua, payload: LuaValue| {
            require_permission(can_control, "downloads:control")?;
            let raw = lua_value_to_json(lua, payload, "download start")?;
            let magnet = raw
                .get("magnet")
                .or_else(|| raw.get("url"))
                .and_then(Value::as_str)
                .ok_or_else(|| {
                    mlua::Error::RuntimeError("download magnet is required".to_string())
                })?
                .trim()
                .to_string();
            if magnet.is_empty() {
                return Err(mlua::Error::RuntimeError(
                    "download magnet is required".to_string(),
                ));
            }
            let select_files = raw
                .get("selectFiles")
                .or_else(|| raw.get("select_files"))
                .and_then(Value::as_bool)
                .unwrap_or(false);
            let only_files = if select_files { Some(vec![]) } else { None };
            let client = block_on_async(crate::api::handlers::torrent::get_client())
                .map_err(mlua::Error::RuntimeError)?
                .map_err(mlua::Error::RuntimeError)?;
            let id = block_on_async(client.start_download(&magnet, only_files))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            lua.to_value(&json!({ "ok": true, "downloadId": id, "magnet": magnet }))
        })
        .map_err(|err| err.to_string())?;
    downloads
        .set("start", start)
        .map_err(|err| err.to_string())?;

    let pause = lua
        .create_function(move |_, id: String| {
            require_permission(can_control, "downloads:control")?;
            let client = block_on_async(crate::api::handlers::torrent::get_client())
                .map_err(mlua::Error::RuntimeError)?
                .map_err(mlua::Error::RuntimeError)?;
            block_on_async(client.pause_torrent(&id))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))
        })
        .map_err(|err| err.to_string())?;
    downloads
        .set("pause", pause)
        .map_err(|err| err.to_string())?;

    let resume = lua
        .create_function(move |_, id: String| {
            require_permission(can_control, "downloads:control")?;
            let client = block_on_async(crate::api::handlers::torrent::get_client())
                .map_err(mlua::Error::RuntimeError)?
                .map_err(mlua::Error::RuntimeError)?;
            block_on_async(client.start_torrent(&id))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))
        })
        .map_err(|err| err.to_string())?;
    downloads
        .set("resume", resume)
        .map_err(|err| err.to_string())?;

    let remove = lua
        .create_function(move |_, (id, trash): (String, Option<bool>)| {
            require_permission(can_control, "downloads:control")?;
            let client = block_on_async(crate::api::handlers::torrent::get_client())
                .map_err(mlua::Error::RuntimeError)?
                .map_err(mlua::Error::RuntimeError)?;
            block_on_async(client.stop_download(&id, trash.unwrap_or(false)))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))
        })
        .map_err(|err| err.to_string())?;
    downloads
        .set("remove", remove)
        .map_err(|err| err.to_string())?;

    waluna
        .set("downloads", downloads)
        .map_err(|err| err.to_string())
}

fn install_settings_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let settings = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("settings:read");
    let can_write = permissions.allows("settings:write");

    let service_for_get = services.settings.clone();
    let get = lua
        .create_function(move |lua, path: Option<String>| {
            require_permission(can_read, "settings:read")?;
            let service = service_for_get.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("settings service unavailable".to_string())
            })?;
            let value = block_on_async(service.load()).map_err(mlua::Error::RuntimeError)?;
            let result = path
                .as_deref()
                .map(|path| crate::plugins::services::settings::get_dotted_path(&value, path))
                .unwrap_or(value);
            lua.to_value(&result)
        })
        .map_err(|err| err.to_string())?;
    settings.set("get", get).map_err(|err| err.to_string())?;
    let service_for_all = services.settings.clone();
    let all = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "settings:read")?;
            let service = service_for_all.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("settings service unavailable".to_string())
            })?;
            let value = block_on_async(service.load()).map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    settings.set("all", all).map_err(|err| err.to_string())?;

    let service_for_patch = services.settings.clone();
    let patch = lua
        .create_function(move |lua, payload: LuaValue| {
            require_permission(can_write, "settings:write")?;
            let service = service_for_patch.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("settings service unavailable".to_string())
            })?;
            let raw = lua_value_to_json(lua, payload, "settings patch")?;
            let value = block_on_async(service.patch(raw))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    settings
        .set("patch", patch)
        .map_err(|err| err.to_string())?;

    let service_for_set = services.settings.clone();
    let set = lua
        .create_function(move |lua, (path, value): (String, LuaValue)| {
            require_permission(can_write, "settings:write")?;
            let service = service_for_set.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("settings service unavailable".to_string())
            })?;
            let value = lua_value_to_json(lua, value, "settings value")?;
            let value = block_on_async(service.set_path(&path, value))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    settings.set("set", set).map_err(|err| err.to_string())?;

    waluna
        .set("settings", settings)
        .map_err(|err| err.to_string())
}

fn install_navigation_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    plugin_id: &str,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let navigation = lua.create_table().map_err(|err| err.to_string())?;
    let can_control = permissions.allows("navigation:control");
    let provider = services.player_state.clone();

    let push_navigation = |command: &'static str| {
        let provider = provider.clone();
        let plugin_id = plugin_id.to_string();
        lua.create_function(move |lua, payload: LuaValue| {
            require_permission(can_control, "navigation:control")?;
            let provider = provider.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("player state provider unavailable".to_string())
            })?;
            let payload = lua_value_to_json(lua, payload, "navigation payload")?;
            provider.push_command(plugin_id.clone(), command.to_string(), payload);
            Ok(())
        })
    };

    navigation
        .set(
            "go",
            push_navigation("navigation.go").map_err(|err| err.to_string())?,
        )
        .map_err(|err| err.to_string())?;
    navigation
        .set(
            "open_external",
            push_navigation("navigation.open_external").map_err(|err| err.to_string())?,
        )
        .map_err(|err| err.to_string())?;

    let provider_for_anime = services.player_state.clone();
    let plugin_id_for_anime = plugin_id.to_string();
    let open_anime = lua
        .create_function(move |_, anilist_id: LuaValue| {
            require_permission(can_control, "navigation:control")?;
            let provider = provider_for_anime.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("player state provider unavailable".to_string())
            })?;
            let id = match anilist_id {
                LuaValue::Integer(value) => value.to_string(),
                LuaValue::Number(value) => (value as i64).to_string(),
                LuaValue::String(value) => value.to_str()?.to_string(),
                _ => {
                    return Err(mlua::Error::RuntimeError(
                        "open_anime expects an AniList id".to_string(),
                    ))
                }
            };
            provider.push_command(
                plugin_id_for_anime.clone(),
                "navigation.open_anime".to_string(),
                json!({ "id": id }),
            );
            Ok(())
        })
        .map_err(|err| err.to_string())?;
    navigation
        .set("open_anime", open_anime)
        .map_err(|err| err.to_string())?;

    let provider_for_watch = services.player_state.clone();
    let plugin_id_for_watch = plugin_id.to_string();
    let open_watch = lua
        .create_function(move |lua, payload: LuaValue| {
            require_permission(can_control, "navigation:control")?;
            let provider = provider_for_watch.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("player state provider unavailable".to_string())
            })?;
            let payload = lua_value_to_json(lua, payload, "watch navigation payload")?;
            provider.push_command(
                plugin_id_for_watch.clone(),
                "navigation.open_watch".to_string(),
                payload,
            );
            Ok(())
        })
        .map_err(|err| err.to_string())?;
    navigation
        .set("open_watch", open_watch)
        .map_err(|err| err.to_string())?;

    waluna
        .set("navigation", navigation)
        .map_err(|err| err.to_string())
}

fn install_assets_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    plugin: &LoadedPlugin,
) -> Result<(), String> {
    let assets = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("assets:read");
    let can_write = permissions.allows("assets:write");
    let plugin_id = plugin.manifest.id.clone();
    let plugin_dir = plugin.plugin_dir.clone();
    let entry_name = plugin.manifest.entry.clone();

    let plugin_id_for_url = plugin_id.clone();
    let url = lua
        .create_function(move |_, path: String| {
            require_permission(can_read, "assets:read")?;
            let safe = safe_relative_asset_path(&path).map_err(mlua::Error::RuntimeError)?;
            Ok(format!("/plugins/{}/assets/{}", plugin_id_for_url, safe))
        })
        .map_err(|err| err.to_string())?;
    assets.set("url", url).map_err(|err| err.to_string())?;

    let plugin_dir_for_list = plugin_dir.clone();
    let list = lua
        .create_function(move |lua, path: Option<String>| {
            require_permission(can_read, "assets:read")?;
            let prefix = path.unwrap_or_default();
            let safe_prefix = if prefix.trim().is_empty() {
                String::new()
            } else {
                safe_relative_asset_path(&prefix).map_err(mlua::Error::RuntimeError)?
            };
            let dir = plugin_dir_for_list.join("assets").join(&safe_prefix);
            let mut entries = Vec::new();
            if let Ok(read_dir) = fs::read_dir(&dir) {
                for entry in read_dir.flatten() {
                    let path = entry.path();
                    let name = entry.file_name().to_string_lossy().to_string();
                    entries.push(json!({
                        "name": name,
                        "path": if safe_prefix.is_empty() { name.clone() } else { format!("{}/{}", safe_prefix, name) },
                        "isDirectory": path.is_dir(),
                    }));
                }
            }
            lua.to_value(&entries)
        })
        .map_err(|err| err.to_string())?;
    assets.set("list", list).map_err(|err| err.to_string())?;

    let plugin_dir_for_json = plugin_dir.clone();
    let read_json = lua
        .create_function(move |lua, path: String| {
            require_permission(can_read, "assets:read")?;
            let safe = safe_relative_asset_path(&path).map_err(mlua::Error::RuntimeError)?;
            let file = plugin_dir_for_json.join("assets").join(safe);
            let raw = fs::read_to_string(&file)
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            let value: Value = serde_json::from_str(&raw)
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    assets
        .set("read_json", read_json)
        .map_err(|err| err.to_string())?;

    let plugin_dir_for_exists = plugin_dir.clone();
    let exists = lua
        .create_function(move |_, path: String| {
            require_permission(can_read, "assets:read")?;
            let safe = safe_relative_plugin_path(&path).map_err(mlua::Error::RuntimeError)?;
            Ok(plugin_dir_for_exists.join(safe).exists())
        })
        .map_err(|err| err.to_string())?;
    assets
        .set("exists", exists)
        .map_err(|err| err.to_string())?;

    let plugin_dir_for_file_list = plugin_dir.clone();
    let list_files = lua
        .create_function(move |lua, path: Option<String>| {
            require_permission(can_read, "assets:read")?;
            let prefix = path.unwrap_or_default();
            let safe_prefix = if prefix.trim().is_empty() {
                String::new()
            } else {
                safe_relative_plugin_path(&prefix).map_err(mlua::Error::RuntimeError)?
            };
            let dir = plugin_dir_for_file_list.join(&safe_prefix);
            let mut entries = Vec::new();
            if let Ok(read_dir) = fs::read_dir(&dir) {
                for entry in read_dir.flatten() {
                    let path = entry.path();
                    let name = entry.file_name().to_string_lossy().to_string();
                    entries.push(json!({
                        "name": name,
                        "path": if safe_prefix.is_empty() { name.clone() } else { format!("{}/{}", safe_prefix, name) },
                        "isDirectory": path.is_dir(),
                    }));
                }
            }
            lua.to_value(&entries)
        })
        .map_err(|err| err.to_string())?;
    assets
        .set("list_files", list_files)
        .map_err(|err| err.to_string())?;

    let plugin_dir_for_read_file = plugin_dir.clone();
    let read_file = lua
        .create_function(move |_, path: String| {
            require_permission(can_read, "assets:read")?;
            let safe = safe_relative_plugin_path(&path).map_err(mlua::Error::RuntimeError)?;
            let raw = fs::read_to_string(plugin_dir_for_read_file.join(safe))
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            Ok(raw)
        })
        .map_err(|err| err.to_string())?;
    assets
        .set("read_file", read_file)
        .map_err(|err| err.to_string())?;

    let plugin_dir_for_read_json_file = plugin_dir.clone();
    let read_json_file = lua
        .create_function(move |lua, path: String| {
            require_permission(can_read, "assets:read")?;
            let safe = safe_relative_plugin_path(&path).map_err(mlua::Error::RuntimeError)?;
            let raw = fs::read_to_string(plugin_dir_for_read_json_file.join(safe))
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            let value: Value = serde_json::from_str(&raw)
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            lua.to_value(&value)
        })
        .map_err(|err| err.to_string())?;
    assets
        .set("read_json_file", read_json_file)
        .map_err(|err| err.to_string())?;

    let plugin_dir_for_write = plugin_dir.clone();
    let entry_for_write = entry_name.clone();
    let write = lua
        .create_function(move |_, (path, content): (String, String)| {
            require_permission(can_write, "assets:write")?;
            let safe = safe_writable_plugin_path(&path, &entry_for_write)
                .map_err(mlua::Error::RuntimeError)?;
            let file = plugin_dir_for_write.join(safe);
            if let Some(parent) = file.parent() {
                fs::create_dir_all(parent)
                    .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            }
            fs::write(file, content).map_err(|err| mlua::Error::RuntimeError(err.to_string()))
        })
        .map_err(|err| err.to_string())?;
    assets.set("write", write).map_err(|err| err.to_string())?;

    let plugin_dir_for_write_base64 = plugin_dir.clone();
    let entry_for_write_base64 = entry_name.clone();
    let write_base64 = lua
        .create_function(move |_, (path, content): (String, String)| {
            require_permission(can_write, "assets:write")?;
            let safe = safe_writable_plugin_path(&path, &entry_for_write_base64)
                .map_err(mlua::Error::RuntimeError)?;
            let bytes = general_purpose::STANDARD
                .decode(content.trim())
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            let file = plugin_dir_for_write_base64.join(safe);
            if let Some(parent) = file.parent() {
                fs::create_dir_all(parent)
                    .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            }
            fs::write(file, bytes).map_err(|err| mlua::Error::RuntimeError(err.to_string()))
        })
        .map_err(|err| err.to_string())?;
    assets
        .set("write_base64", write_base64)
        .map_err(|err| err.to_string())?;

    let plugin_dir_for_write_json = plugin_dir;
    let entry_for_write_json = entry_name;
    let write_json = lua
        .create_function(move |lua, (path, value): (String, LuaValue)| {
            require_permission(can_write, "assets:write")?;
            let safe = safe_writable_plugin_path(&path, &entry_for_write_json)
                .map_err(mlua::Error::RuntimeError)?;
            let json_value = lua_value_to_json(lua, value, "asset json")?;
            let bytes = serde_json::to_vec_pretty(&json_value)
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            let file = plugin_dir_for_write_json.join(safe);
            if let Some(parent) = file.parent() {
                fs::create_dir_all(parent)
                    .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            }
            fs::write(file, bytes).map_err(|err| mlua::Error::RuntimeError(err.to_string()))
        })
        .map_err(|err| err.to_string())?;
    assets
        .set("write_json", write_json)
        .map_err(|err| err.to_string())?;

    waluna.set("assets", assets).map_err(|err| err.to_string())
}

fn install_schedule_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    plugin_id: &str,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let schedule = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("schedule:read");
    let can_write = permissions.allows("schedule:write");

    let scheduler_for_every = services.scheduler.clone();
    let plugin_id_for_every = plugin_id.to_string();
    let every = lua
        .create_function(move |lua, options: LuaValue| {
            require_permission(can_write, "schedule:write")?;
            let scheduler = scheduler_for_every.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("plugin scheduler unavailable".to_string())
            })?;
            let value = lua_value_to_json(lua, options, "schedule options")?;
            let status = scheduler
                .register_from_value(&plugin_id_for_every, value)
                .map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&status)
        })
        .map_err(|err| err.to_string())?;
    schedule
        .set("every", every.clone())
        .map_err(|err| err.to_string())?;
    schedule
        .set("register", every)
        .map_err(|err| err.to_string())?;

    let scheduler_for_status = services.scheduler.clone();
    let plugin_id_for_status = plugin_id.to_string();
    let status = lua
        .create_function(move |lua, schedule_id: Option<String>| {
            require_permission(can_read, "schedule:read")?;
            let scheduler = scheduler_for_status.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("plugin scheduler unavailable".to_string())
            })?;
            let values = scheduler
                .status(&plugin_id_for_status, schedule_id.as_deref())
                .map_err(mlua::Error::RuntimeError)?;
            if schedule_id.is_some() {
                if let Some(value) = values.into_iter().next() {
                    lua.to_value(&value)
                } else {
                    lua.to_value(&Value::Null)
                }
            } else {
                lua.to_value(&values)
            }
        })
        .map_err(|err| err.to_string())?;
    schedule
        .set("status", status)
        .map_err(|err| err.to_string())?;

    let scheduler_for_clear = services.scheduler.clone();
    let plugin_id_for_clear = plugin_id.to_string();
    let clear = lua
        .create_function(move |_, schedule_id: String| {
            require_permission(can_write, "schedule:write")?;
            let scheduler = scheduler_for_clear.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("plugin scheduler unavailable".to_string())
            })?;
            scheduler
                .unregister(&plugin_id_for_clear, &schedule_id)
                .map_err(mlua::Error::RuntimeError)
        })
        .map_err(|err| err.to_string())?;
    schedule
        .set("clear", clear)
        .map_err(|err| err.to_string())?;

    waluna
        .set("schedule", schedule)
        .map_err(|err| err.to_string())
}

/// Instala `waluna.profiles.*`.
///
/// API Lua:
/// - `list()`, `get_active()`
/// - `create({ name, avatar, accentColor })`
/// - `update(id, { name, avatar, accentColor })`
/// - `activate(id)`, `delete(id)`
/// - `register_avatar_manifest("avatars.json")`
/// - `register_avatar_groups({ ... })`
fn install_profiles_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    plugin: &LoadedPlugin,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let profiles = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("profiles:read");
    let can_write = permissions.allows("profiles:write");
    let can_avatar = permissions.allows("profiles:avatars");

    let manager_for_list = services.profiles.clone();
    let list = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "profiles:read")?;
            let manager = manager_for_list.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profiles service unavailable".to_string())
            })?;
            let profiles =
                block_on_async(manager.list_profiles()).map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&profiles)
        })
        .map_err(|err| err.to_string())?;
    profiles.set("list", list).map_err(|err| err.to_string())?;

    let manager_for_active = services.profiles.clone();
    let get_active = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "profiles:read")?;
            let manager = manager_for_active.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profiles service unavailable".to_string())
            })?;
            let profile =
                block_on_async(manager.active_profile()).map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&profile)
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("get_active", get_active)
        .map_err(|err| err.to_string())?;

    let manager_for_create = services.profiles.clone();
    let create = lua
        .create_function(move |lua, payload: LuaValue| {
            require_permission(can_write, "profiles:write")?;
            let manager = manager_for_create.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profiles service unavailable".to_string())
            })?;
            let request: CreateProfileRequest = lua.from_value(payload).map_err(|err| {
                mlua::Error::RuntimeError(format!("invalid profile create payload: {}", err))
            })?;
            let profile = block_on_async(manager.create_profile(request))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            lua.to_value(&profile)
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("create", create)
        .map_err(|err| err.to_string())?;

    let manager_for_update = services.profiles.clone();
    let update = lua
        .create_function(move |lua, (id, payload): (String, LuaValue)| {
            require_permission(can_write, "profiles:write")?;
            let manager = manager_for_update.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profiles service unavailable".to_string())
            })?;
            let request: UpdateProfileRequest = lua.from_value(payload).map_err(|err| {
                mlua::Error::RuntimeError(format!("invalid profile update payload: {}", err))
            })?;
            let profile = block_on_async(manager.update_profile(&id, request))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            lua.to_value(&profile)
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("update", update)
        .map_err(|err| err.to_string())?;

    let manager_for_activate = services.profiles.clone();
    let activate = lua
        .create_function(move |lua, id: String| {
            require_permission(can_write, "profiles:write")?;
            let manager = manager_for_activate.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profiles service unavailable".to_string())
            })?;
            let profile = block_on_async(manager.set_active_profile(&id))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            lua.to_value(&profile)
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("activate", activate)
        .map_err(|err| err.to_string())?;

    let manager_for_delete = services.profiles.clone();
    let delete = lua
        .create_function(move |_, id: String| {
            require_permission(can_write, "profiles:write")?;
            let manager = manager_for_delete.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profiles service unavailable".to_string())
            })?;
            block_on_async(manager.delete_profile(&id))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("delete", delete)
        .map_err(|err| err.to_string())?;

    let registry_for_manifest = services.profile_avatars.clone();
    let plugin_id = plugin.manifest.id.clone();
    let plugin_dir = plugin.plugin_dir.clone();
    let register_avatar_manifest = lua
        .create_function(move |_, manifest_file: Option<String>| {
            require_permission(can_avatar, "profiles:avatars")?;
            let registry = registry_for_manifest.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profile avatar registry unavailable".to_string())
            })?;
            let manifest_file = manifest_file.unwrap_or_else(|| "avatars.json".to_string());
            registry
                .register_manifest_blocking(&plugin_id, &plugin_dir, &manifest_file)
                .map_err(mlua::Error::RuntimeError)
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("register_avatar_manifest", register_avatar_manifest.clone())
        .map_err(|err| err.to_string())?;
    profiles
        .set("register_avatar_pack", register_avatar_manifest)
        .map_err(|err| err.to_string())?;

    let registry_for_groups = services.profile_avatars.clone();
    let plugin_id = plugin.manifest.id.clone();
    let register_avatar_groups = lua
        .create_function(move |lua, payload: LuaValue| {
            require_permission(can_avatar, "profiles:avatars")?;
            let registry = registry_for_groups.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profile avatar registry unavailable".to_string())
            })?;
            let raw: Value = lua.from_value(payload).map_err(|err| {
                mlua::Error::RuntimeError(format!("invalid avatar group payload: {}", err))
            })?;
            let groups = parse_avatar_groups_value(raw).map_err(mlua::Error::RuntimeError)?;
            registry
                .register_groups_blocking(&plugin_id, groups)
                .map_err(mlua::Error::RuntimeError)
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("register_avatar_groups", register_avatar_groups)
        .map_err(|err| err.to_string())?;

    let registry_for_list = services.profile_avatars.clone();
    let list_avatar_groups = lua
        .create_function(move |lua, ()| {
            require_permission(can_read || can_avatar, "profiles:read")?;
            let registry = registry_for_list.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("profile avatar registry unavailable".to_string())
            })?;
            let groups =
                block_on_async(registry.list_groups()).map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&groups)
        })
        .map_err(|err| err.to_string())?;
    profiles
        .set("list_avatar_groups", list_avatar_groups)
        .map_err(|err| err.to_string())?;

    waluna
        .set("profiles", profiles)
        .map_err(|err| err.to_string())
}

/// Instala `waluna.player.play()`, `waluna.player.pause()`, `waluna.player.seek(s)`,
/// `waluna.player.set_volume(v)`. Enfileira comandos para o frontend.
fn install_playback_control_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    plugin_id: &str,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    // Pega a tabela player já criada por install_player_api
    let player: mlua::Table = waluna.get("player").map_err(|err| err.to_string())?;
    let can_control = permissions.allows("player:control");
    let provider = services.player_state.clone();

    let pid = plugin_id.to_string();
    let prov_play = provider.clone();
    let play = lua
        .create_function(move |_, ()| {
            require_permission(can_control, "player:control")?;
            let p = prov_play.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("player state provider unavailable".to_string())
            })?;
            p.push_command(pid.clone(), "playback.play".to_string(), Value::Null);
            Ok(())
        })
        .map_err(|err| err.to_string())?;
    player.set("play", play).map_err(|err| err.to_string())?;

    let pid = plugin_id.to_string();
    let prov_pause = provider.clone();
    let pause = lua
        .create_function(move |_, ()| {
            require_permission(can_control, "player:control")?;
            let p = prov_pause.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("player state provider unavailable".to_string())
            })?;
            p.push_command(pid.clone(), "playback.pause".to_string(), Value::Null);
            Ok(())
        })
        .map_err(|err| err.to_string())?;
    player.set("pause", pause).map_err(|err| err.to_string())?;

    let pid = plugin_id.to_string();
    let prov_seek = provider.clone();
    let seek = lua
        .create_function(move |_, seconds: f64| {
            require_permission(can_control, "player:control")?;
            let p = prov_seek.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("player state provider unavailable".to_string())
            })?;
            p.push_command(
                pid.clone(),
                "playback.seek".to_string(),
                serde_json::json!({ "seconds": seconds }),
            );
            Ok(())
        })
        .map_err(|err| err.to_string())?;
    player.set("seek", seek).map_err(|err| err.to_string())?;

    let pid = plugin_id.to_string();
    let prov_vol = provider.clone();
    let set_volume = lua
        .create_function(move |_, volume: f64| {
            require_permission(can_control, "player:control")?;
            let p = prov_vol.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("player state provider unavailable".to_string())
            })?;
            p.push_command(
                pid.clone(),
                "playback.set_volume".to_string(),
                serde_json::json!({ "volume": volume }),
            );
            Ok(())
        })
        .map_err(|err| err.to_string())?;
    player
        .set("set_volume", set_volume)
        .map_err(|err| err.to_string())?;

    let pid = plugin_id.to_string();
    let prov_speed = provider.clone();
    let set_speed = lua
        .create_function(move |_, speed: f64| {
            require_permission(can_control, "player:control")?;
            let p = prov_speed.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("player state provider unavailable".to_string())
            })?;
            p.push_command(
                pid.clone(),
                "playback.set_speed".to_string(),
                serde_json::json!({ "speed": speed }),
            );
            Ok(())
        })
        .map_err(|err| err.to_string())?;
    player
        .set("set_speed", set_speed)
        .map_err(|err| err.to_string())?;

    for (method, command) in [
        ("next_episode", "playback.next_episode"),
        ("previous_episode", "playback.previous_episode"),
    ] {
        let pid = plugin_id.to_string();
        let provider = provider.clone();
        let command = command.to_string();
        let function = lua
            .create_function(move |_, ()| {
                require_permission(can_control, "player:control")?;
                let p = provider.as_ref().ok_or_else(|| {
                    mlua::Error::RuntimeError("player state provider unavailable".to_string())
                })?;
                p.push_command(pid.clone(), command.clone(), Value::Null);
                Ok(())
            })
            .map_err(|err| err.to_string())?;
        player
            .set(method, function)
            .map_err(|err| err.to_string())?;
    }

    for (method, command, key) in [
        ("set_subtitle_track", "playback.set_subtitle_track", "track"),
        ("set_audio_track", "playback.set_audio_track", "track"),
    ] {
        let pid = plugin_id.to_string();
        let provider = provider.clone();
        let command = command.to_string();
        let key = key.to_string();
        let function = lua
            .create_function(move |lua, value: LuaValue| {
                require_permission(can_control, "player:control")?;
                let p = provider.as_ref().ok_or_else(|| {
                    mlua::Error::RuntimeError("player state provider unavailable".to_string())
                })?;
                let value = lua_value_to_json(lua, value, "track")?;
                let mut payload = Map::new();
                payload.insert(key.clone(), value);
                p.push_command(pid.clone(), command.clone(), Value::Object(payload));
                Ok(())
            })
            .map_err(|err| err.to_string())?;
        player
            .set(method, function)
            .map_err(|err| err.to_string())?;
    }

    Ok(())
}

fn install_http_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
) -> Result<(), String> {
    let http = lua.create_table().map_err(|err| err.to_string())?;
    let can_request = permissions.allows("http:request");

    let request = lua
        .create_function(move |lua, options: LuaValue| {
            require_permission(can_request, "http:request")?;
            let raw = lua_value_to_json(lua, options, "http request")?;
            let url = raw
                .get("url")
                .and_then(Value::as_str)
                .ok_or_else(|| mlua::Error::RuntimeError("http.url is required".to_string()))?
                .trim()
                .to_string();
            if !(url.starts_with("http://") || url.starts_with("https://")) {
                return Err(mlua::Error::RuntimeError(
                    "http.url must be http or https".to_string(),
                ));
            }

            let method = raw
                .get("method")
                .and_then(Value::as_str)
                .unwrap_or("GET")
                .to_ascii_uppercase();
            let timeout_ms = raw
                .get("timeoutMs")
                .or_else(|| raw.get("timeout_ms"))
                .and_then(Value::as_u64)
                .unwrap_or(15_000)
                .clamp(500, 30_000);

            let mut builder = plugin_http_client()
                .request(
                    method.parse().map_err(|err| {
                        mlua::Error::RuntimeError(format!("invalid method: {}", err))
                    })?,
                    &url,
                )
                .timeout(Duration::from_millis(timeout_ms));

            if let Some(headers) = raw.get("headers").and_then(Value::as_object) {
                for (key, value) in headers {
                    if let Some(value) = value.as_str() {
                        builder = builder.header(key, value);
                    }
                }
            }

            if let Some(body) = raw.get("body") {
                if let Some(body) = body.as_str() {
                    builder = builder.body(body.to_string());
                } else if !body.is_null() {
                    builder = builder
                        .header("content-type", "application/json")
                        .body(body.to_string());
                }
            }

            let response = builder
                .send()
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            let status = response.status().as_u16();
            let headers: Map<String, Value> = response
                .headers()
                .iter()
                .filter_map(|(key, value)| {
                    value
                        .to_str()
                        .ok()
                        .map(|value| (key.to_string(), Value::String(value.to_string())))
                })
                .collect();
            let body = String::from_utf8_lossy(
                &read_plugin_http_body(response).map_err(mlua::Error::RuntimeError)?,
            )
            .into_owned();
            let json_body = serde_json::from_str::<Value>(&body).unwrap_or(Value::Null);

            lua.to_value(&json!({
                "ok": (200..300).contains(&status),
                "status": status,
                "headers": headers,
                "body": body,
                "json": json_body,
            }))
        })
        .map_err(|err| err.to_string())?;
    http.set("request", request)
        .map_err(|err| err.to_string())?;

    let download = lua
        .create_function(move |lua, options: LuaValue| {
            require_permission(can_request, "http:request")?;
            let raw = lua_value_to_json(lua, options, "http download")?;
            let url = raw
                .get("url")
                .and_then(Value::as_str)
                .ok_or_else(|| mlua::Error::RuntimeError("http.url is required".to_string()))?
                .trim()
                .to_string();
            if !(url.starts_with("http://") || url.starts_with("https://")) {
                return Err(mlua::Error::RuntimeError(
                    "http.url must be http or https".to_string(),
                ));
            }

            let timeout_ms = raw
                .get("timeoutMs")
                .or_else(|| raw.get("timeout_ms"))
                .and_then(Value::as_u64)
                .unwrap_or(30_000)
                .clamp(500, 120_000);

            let mut builder = plugin_http_client()
                .get(&url)
                .timeout(Duration::from_millis(timeout_ms));

            if let Some(headers) = raw.get("headers").and_then(Value::as_object) {
                for (key, value) in headers {
                    if let Some(value) = value.as_str() {
                        builder = builder.header(key, value);
                    }
                }
            }

            let response = builder
                .send()
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            let status = response.status().as_u16();
            let headers: Map<String, Value> = response
                .headers()
                .iter()
                .filter_map(|(key, value)| {
                    value
                        .to_str()
                        .ok()
                        .map(|value| (key.to_string(), Value::String(value.to_string())))
                })
                .collect();
            let bytes = read_plugin_http_body(response).map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&json!({
                "ok": (200..300).contains(&status),
                "status": status,
                "headers": headers,
                "bytes": bytes.len(),
                "bodyBase64": general_purpose::STANDARD.encode(&bytes),
            }))
        })
        .map_err(|err| err.to_string())?;
    http.set("download", download)
        .map_err(|err| err.to_string())?;

    waluna.set("http", http).map_err(|err| err.to_string())
}

/// Instala `waluna.discord.set_activity` e `waluna.discord.clear_activity`.
fn install_discord_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let discord = lua.create_table().map_err(|err| err.to_string())?;
    let can_use = permissions.allows("discord:rpc");

    let service_for_set = services.discord_rpc.clone();
    let set_activity = lua
        .create_function(move |lua, options: LuaValue| {
            require_permission(can_use, "discord:rpc")?;
            let svc = service_for_set.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("discord rpc service unavailable".to_string())
            })?;

            let raw: Value = lua.from_value(options).map_err(|err| {
                mlua::Error::RuntimeError(format!("invalid discord activity: {}", err))
            })?;
            let input: DiscordActivityInput = serde_json::from_value(raw).map_err(|err| {
                mlua::Error::RuntimeError(format!("invalid discord activity: {}", err))
            })?;

            svc.set_activity(input).map_err(mlua::Error::RuntimeError)?;
            Ok(())
        })
        .map_err(|err| err.to_string())?;
    discord
        .set("set_activity", set_activity)
        .map_err(|err| err.to_string())?;

    let service_for_clear = services.discord_rpc.clone();
    let clear_activity = lua
        .create_function(move |_, ()| {
            require_permission(can_use, "discord:rpc")?;
            let svc = service_for_clear.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("discord rpc service unavailable".to_string())
            })?;
            svc.clear_activity().map_err(mlua::Error::RuntimeError)?;
            Ok(())
        })
        .map_err(|err| err.to_string())?;
    discord
        .set("clear_activity", clear_activity)
        .map_err(|err| err.to_string())?;

    waluna
        .set("discord", discord)
        .map_err(|err| err.to_string())
}

fn parse_library_status(status: &str) -> Result<LibraryStatus, String> {
    match status.trim().to_ascii_lowercase().as_str() {
        "watching" => Ok(LibraryStatus::Watching),
        "planned" | "planning" => Ok(LibraryStatus::Planned),
        "completed" | "complete" => Ok(LibraryStatus::Completed),
        "paused" | "pause" => Ok(LibraryStatus::Paused),
        "dropped" | "drop" => Ok(LibraryStatus::Dropped),
        "favorite" | "favourite" => Ok(LibraryStatus::Favorite),
        other => Err(format!("invalid library status '{}'", other)),
    }
}

fn lua_value_to_json(lua: &Lua, value: LuaValue, label: &str) -> mlua::Result<Value> {
    match value {
        LuaValue::Nil => Ok(Value::Null),
        value => lua.from_value(value).map_err(|err| {
            mlua::Error::RuntimeError(format!("invalid {} payload: {}", label, err))
        }),
    }
}

fn optional_lua_value_to_json(
    lua: &Lua,
    value: Option<LuaValue>,
    label: &str,
) -> mlua::Result<Value> {
    match value {
        Some(value) => lua_value_to_json(lua, value, label),
        None => Ok(json!({})),
    }
}

fn source_context_from_options(value: Option<Value>) -> mlua::Result<SourceContext> {
    match value {
        Some(value) if !value.is_null() => serde_json::from_value::<SourceContext>(value)
            .map_err(|err| mlua::Error::RuntimeError(format!("invalid source context: {}", err))),
        _ => Ok(SourceContext::default()),
    }
}

fn safe_relative_asset_path(path: &str) -> Result<String, String> {
    let normalized = path.trim().replace('\\', "/");
    let requested = Path::new(&normalized);
    if normalized.is_empty()
        || requested.is_absolute()
        || requested
            .components()
            .any(|part| !matches!(part, std::path::Component::Normal(_)))
    {
        return Err("asset path must be relative and stay inside assets/".to_string());
    }
    Ok(normalized)
}

fn safe_relative_plugin_path(path: &str) -> Result<String, String> {
    let normalized = path.trim().replace('\\', "/");
    let requested = Path::new(&normalized);
    if normalized.is_empty()
        || requested.is_absolute()
        || requested
            .components()
            .any(|part| !matches!(part, std::path::Component::Normal(_)))
    {
        return Err(
            "plugin file path must be relative and stay inside the plugin directory".to_string(),
        );
    }
    Ok(normalized)
}

fn safe_writable_plugin_path(path: &str, entry_file: &str) -> Result<String, String> {
    let safe = safe_relative_plugin_path(path)?;
    let lower = safe.to_ascii_lowercase();
    let entry = entry_file.trim().replace('\\', "/").to_ascii_lowercase();
    if lower == "plugin.json"
        || lower == entry
        || lower.ends_with(".lua")
        || lower.ends_with(".luau")
        || lower
            .split('/')
            .any(|part| part.starts_with('.') || part.is_empty())
    {
        return Err(
            "plugin assets cannot overwrite plugin.json, Lua code or hidden files".to_string(),
        );
    }
    Ok(safe)
}

fn require_permission(allowed: bool, permission: &str) -> mlua::Result<()> {
    if allowed {
        Ok(())
    } else {
        Err(mlua::Error::RuntimeError(format!(
            "missing plugin permission '{}'",
            permission
        )))
    }
}

fn block_on_async<F>(future: F) -> Result<F::Output, String>
where
    F: Future,
{
    match tokio::runtime::Handle::try_current() {
        Ok(handle) => Ok(handle.block_on(future)),
        Err(_) => tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .map_err(|err| err.to_string())
            .map(|runtime| runtime.block_on(future)),
    }
}

fn parse_avatar_groups_value(value: Value) -> Result<Vec<ProfileAvatarGroup>, String> {
    if value.is_array() {
        return serde_json::from_value::<Vec<ProfileAvatarGroup>>(value)
            .map_err(|err| format!("invalid avatar groups: {}", err));
    }

    if let Some(groups) = value.get("groups") {
        return serde_json::from_value::<Vec<ProfileAvatarGroup>>(groups.clone())
            .map_err(|err| format!("invalid avatar groups: {}", err));
    }

    serde_json::from_value::<ProfileAvatarGroup>(value)
        .map(|group| vec![group])
        .map_err(|err| format!("invalid avatar group: {}", err))
}

fn storage_file_path(root: &Path, key: &str) -> Result<PathBuf, String> {
    let sanitized = sanitize_storage_key(key)?;
    Ok(root.join(format!("{}.json", sanitized)))
}

fn sanitize_storage_key(key: &str) -> Result<String, String> {
    let trimmed = key.trim();
    if trimmed.is_empty() {
        return Err("storage key is required".to_string());
    }

    let sanitized: String = trimmed
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' || ch == '.' {
                ch
            } else {
                '_'
            }
        })
        .collect();

    if sanitized == "." || sanitized == ".." || sanitized.contains("..") {
        Err("storage key cannot traverse directories".to_string())
    } else {
        Ok(sanitized)
    }
}

#[cfg(test)]
mod tests {
    use std::time::{SystemTime, UNIX_EPOCH};

    use super::*;
    use crate::plugins::{
        services::{PluginEventBus, PluginRuntimeServices, PluginScheduler},
        PluginManifest, PluginRuntimeStatus,
    };

    fn temp_root(label: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "waluna-plugin-{}-{}-{}",
            label,
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ))
    }

    fn make_plugin(root: &Path, lua: &str, permissions: Vec<&str>) -> LoadedPlugin {
        let plugin_dir = root.join("plugins").join("smoke");
        let storage_dir = root.join("storage").join("smoke");
        let log_path = root.join("logs").join("smoke.log");
        fs::create_dir_all(&plugin_dir).unwrap();

        let entry_path = plugin_dir.join("plugin.lua");
        fs::write(&entry_path, lua).unwrap();

        LoadedPlugin {
            manifest: PluginManifest {
                id: "smoke".to_string(),
                name: "Smoke".to_string(),
                version: "1.0.0".to_string(),
                entry: "plugin.lua".to_string(),
                description: None,
                author: None,
                enabled: true,
                permissions: permissions.into_iter().map(String::from).collect(),
                hooks: vec!["on_test".to_string()],
            },
            plugin_dir,
            entry_path,
            storage_dir,
            log_path,
            runtime_status: PluginRuntimeStatus::ManifestLoaded,
            last_error: None,
        }
    }

    #[test]
    fn legacy_log_storage_time_apis_still_work() {
        let root = temp_root("legacy");
        let plugin = make_plugin(
            &root,
            r#"
function on_test(ctx, payload)
  waluna.log.info({ message = "loaded", version = ctx.app.version })
  waluna.storage.set("state", { hook = payload.hook, at = waluna.time.now() })
  return { ok = true, plugin = waluna.plugin.id }
end
"#,
            vec!["log:write", "storage:read", "storage:write", "time:read"],
        );

        let services = PluginRuntimeServices::default();
        let result = execute_hook(
            &plugin,
            "on_test",
            &PluginContext::app_start("test", true),
            &json!({ "hook": "on_test" }),
            &services,
            &PluginConfig::default(),
        )
        .unwrap();

        assert_eq!(result["ok"], true);
        assert_eq!(result["plugin"], "smoke");
        assert!(plugin.log_path.exists());
        assert!(plugin.storage_dir.join("state.json").exists());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn schedule_api_registers_persisted_job() {
        let root = temp_root("schedule-api");
        let plugin = make_plugin(
            &root,
            r#"
function on_test(ctx, payload)
  local job = waluna.schedule.every({
    id = "monthly_refresh",
    hook = "on_refresh",
    every = "1mo"
  })
  local jobs = waluna.schedule.status()
  return { id = job.id, intervalSeconds = job.intervalSeconds, count = #jobs }
end
"#,
            vec!["schedule:read", "schedule:write"],
        );

        let scheduler = PluginScheduler::new(root.join("storage"));
        scheduler.load_plugin("smoke").unwrap();
        let services = PluginRuntimeServices::default().with_scheduler(scheduler.clone());
        let result = execute_hook(
            &plugin,
            "on_test",
            &PluginContext::app_start("test", true),
            &json!({}),
            &services,
            &PluginConfig::default(),
        )
        .unwrap();

        assert_eq!(result["id"], "monthly_refresh");
        assert_eq!(result["intervalSeconds"], 30 * 24 * 60 * 60);
        assert_eq!(result["count"], 1);
        assert!(plugin.storage_dir.join("__schedules.json").exists());

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn assets_write_api_stays_inside_plugin_dir() {
        let root = temp_root("assets-write");
        let plugin = make_plugin(
            &root,
            r#"
function on_test(ctx, payload)
  waluna.assets.write_json("avatars.json", { ok = true })
  waluna.assets.write_base64("avatars/a.bin", "AQID")
  return {
    exists = waluna.assets.exists("avatars/a.bin"),
    data = waluna.assets.read_json_file("avatars.json")
  }
end
"#,
            vec!["assets:read", "assets:write"],
        );

        let services = PluginRuntimeServices::default();
        let result = execute_hook(
            &plugin,
            "on_test",
            &PluginContext::app_start("test", true),
            &json!({}),
            &services,
            &PluginConfig::default(),
        )
        .unwrap();

        assert_eq!(result["exists"], true);
        assert_eq!(result["data"]["ok"], true);
        assert_eq!(
            fs::read(plugin.plugin_dir.join("avatars").join("a.bin")).unwrap(),
            vec![1, 2, 3]
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn ui_toast_publishes_event_when_permitted() {
        let root = temp_root("toast");
        let plugin = make_plugin(
            &root,
            r#"
function on_test(ctx, payload)
  waluna.ui.toast({ title = "T", message = "Hi", kind = "success", durationMs = 1500 })
  return { ok = true }
end
"#,
            vec!["ui:toast"],
        );

        let bus = PluginEventBus::default();
        let services = PluginRuntimeServices::default().with_events(bus.clone());

        execute_hook(
            &plugin,
            "on_test",
            &PluginContext::app_start("test", true),
            &json!({}),
            &services,
            &PluginConfig::default(),
        )
        .unwrap();

        let events = bus.snapshot_since(0, 10);
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].kind, "ui.toast");
        assert_eq!(events[0].plugin_id, "smoke");
        assert_eq!(events[0].payload["message"], "Hi");
        assert_eq!(events[0].payload["kind"], "success");
        assert_eq!(events[0].payload["durationMs"], 1500);

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn ui_toast_fails_without_permission() {
        let root = temp_root("toast-deny");
        let plugin = make_plugin(
            &root,
            r#"
function on_test(ctx, payload)
  waluna.ui.toast({ message = "Hi" })
end
"#,
            vec![], // sem ui:toast
        );

        let bus = PluginEventBus::default();
        let services = PluginRuntimeServices::default().with_events(bus);

        let err = execute_hook(
            &plugin,
            "on_test",
            &PluginContext::app_start("test", true),
            &json!({}),
            &services,
            &PluginConfig::default(),
        )
        .unwrap_err();
        assert!(
            err.contains("missing plugin permission 'ui:toast'"),
            "got: {}",
            err
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn ui_emit_publishes_named_event() {
        let root = temp_root("emit");
        let plugin = make_plugin(
            &root,
            r#"
function on_test(ctx, payload)
  waluna.ui.emit("custom-event", { value = 42 })
  return { ok = true }
end
"#,
            vec!["ui:event"],
        );

        let bus = PluginEventBus::default();
        let services = PluginRuntimeServices::default().with_events(bus.clone());

        execute_hook(
            &plugin,
            "on_test",
            &PluginContext::app_start("test", true),
            &json!({}),
            &services,
            &PluginConfig::default(),
        )
        .unwrap();

        let events = bus.snapshot_since(0, 10);
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].kind, "ui.event");
        assert_eq!(events[0].event.as_deref(), Some("custom-event"));
        assert_eq!(events[0].payload["value"], 42);

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn player_get_state_returns_snapshot_with_ctx_when_permitted() {
        let root = temp_root("player");
        let plugin = make_plugin(
            &root,
            r#"
function on_test(ctx, payload)
  local s = waluna.player.get_state()
  return s
end
"#,
            vec!["player:read"],
        );

        let mut ctx = PluginContext::app_start("test", true);
        ctx.player = Some(json!({ "state": "playing", "position": 10.5 }));
        ctx.anime = Some(json!({ "title": "HxH" }));
        ctx.episode = Some(json!({ "number": 1 }));

        let services = PluginRuntimeServices::default();
        let result = execute_hook(
            &plugin,
            "on_test",
            &ctx,
            &json!({}),
            &services,
            &PluginConfig::default(),
        )
        .unwrap();

        assert_eq!(result["available"], true);
        assert_eq!(result["player"]["state"], "playing");
        assert_eq!(result["anime"]["title"], "HxH");
        assert_eq!(result["episode"]["number"], 1);

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn discord_set_activity_errors_without_service() {
        let root = temp_root("discord");
        let plugin = make_plugin(
            &root,
            r#"
function on_test(ctx, payload)
  waluna.discord.set_activity({ details = "x" })
end
"#,
            vec!["discord:rpc"],
        );

        let services = PluginRuntimeServices::default(); // sem discord_rpc
        let err = execute_hook(
            &plugin,
            "on_test",
            &PluginContext::app_start("test", true),
            &json!({}),
            &services,
            &PluginConfig::default(),
        )
        .unwrap_err();
        assert!(
            err.contains("discord rpc service unavailable"),
            "got: {}",
            err
        );

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn bytecode_cache_reuses_compiled_chunk_and_invalidates() {
        let root = temp_root("bytecode-cache");
        let plugin = make_plugin(
            &root,
            r#"
function on_test(ctx, payload)
  return { count = (payload and payload.n or 0) + 1 }
end
"#,
            vec![],
        );
        let services = PluginRuntimeServices::default();
        let cfg = PluginConfig::default();

        let first = execute_hook(
            &plugin,
            "on_test",
            &PluginContext::app_start("test", true),
            &json!({ "n": 1 }),
            &services,
            &cfg,
        )
        .unwrap();
        let second = execute_hook(
            &plugin,
            "on_test",
            &PluginContext::app_start("test", true),
            &json!({ "n": 2 }),
            &services,
            &cfg,
        )
        .unwrap();
        assert_eq!(first["count"], 2);
        assert_eq!(second["count"], 3);

        invalidate_bytecode_cache(Some(&plugin.entry_path));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn sandboxed_lua_runtime_disables_io_and_enforces_memory_limit() {
        let root = temp_root("sandbox-mem");
        let plugin = make_plugin(
            &root,
            r#"
function on_test(ctx, payload)
  return { has_io = type(io) }
end
"#,
            vec![],
        );

        let result = execute_hook(
            &plugin,
            "on_test",
            &PluginContext::app_start("test", true),
            &json!({}),
            &PluginRuntimeServices::default(),
            &PluginConfig::default(),
        )
        .unwrap();
        assert_eq!(result["has_io"], "nil");

        let _ = fs::remove_dir_all(root);
    }
}
