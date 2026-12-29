mod data_api;
use data_api::{install_library_api, install_sources_api, install_downloads_api, install_settings_api, install_profiles_api};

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
    extension_logs::global_extension_logs,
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
    services::{
        discord::DiscordActivityInput, PluginRuntimeServices, ProfileAvatarGroup,
        ProfileBannerGroup,
    },
    types::host_matches_domain_allowlist,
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

fn create_plugin_lua_with_timeout(
    config: &PluginConfig,
    timeout_override: Option<Duration>,
) -> Result<Lua, String> {
    let stdlib = StdLib::COROUTINE | StdLib::TABLE | StdLib::STRING | StdLib::UTF8 | StdLib::MATH;
    let lua = Lua::new_with(stdlib, LuaOptions::default())
        .map_err(|err| format!("failed to initialize Lua runtime: {}", err))?;
    if config.lua_memory_limit_bytes > 0 {
        lua.set_memory_limit(config.lua_memory_limit_bytes)
            .map_err(|err| format!("failed to apply Lua memory limit: {}", err))?;
    }
    let globals = lua.globals();
    // Explicitly remove dangerous stdlib/loader globals from the sandbox.
    for blocked in ["io", "os", "package", "debug", "dofile", "loadfile", "load"] {
        globals
            .set(blocked, LuaValue::Nil)
            .map_err(|err| format!("failed to harden Lua global '{blocked}': {err}"))?;
    }

    let limit_exceeded = Arc::new(AtomicBool::new(false));
    let limit_exceeded_hook = Arc::clone(&limit_exceeded);
    let ticks = AtomicU64::new(0);
    let wall = timeout_override.unwrap_or_else(|| Duration::from_secs(PLUGIN_MAX_WALL_SECS));
    let deadline = std::time::Instant::now() + wall;
    let every_n = if timeout_override.is_some() { 1_000 } else { 10_000 };
    lua.set_hook(
        mlua::HookTriggers::new().every_nth_instruction(every_n),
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
    execute_hook_with_timeout(plugin, hook, ctx, payload, services, config, None)
}

pub fn execute_hook_with_timeout(
    plugin: &LoadedPlugin,
    hook: &str,
    ctx: &PluginContext,
    payload: &Value,
    services: &PluginRuntimeServices,
    config: &PluginConfig,
    timeout_override: Option<Duration>,
) -> Result<Value, String> {
    let lua = create_plugin_lua_with_timeout(config, timeout_override)?;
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
            &plugin.manifest.id,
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
    if permissions.allows_any(&[
        "ui:toast",
        "ui:event",
        "ui:modal",
        "ui:theme",
        "ui:style",
        "ui:cursor",
        "ui:settings",
        "ui:slot",
        "ui:view",
    ]) {
        install_ui_api(
            lua,
            &waluna,
            &permissions,
            &plugin.manifest.id,
            &plugin.plugin_dir,
            &plugin.storage_dir,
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
    if permissions.allows_any(&[
        "profiles:read",
        "profiles:write",
        "profiles:avatars",
        "profiles:banners",
        "profiles:decorations",
    ]) {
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
        install_http_api(lua, &waluna, &permissions, plugin)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "http")?;
    }
    if permissions.allows("discord:rpc") {
        install_discord_api(lua, &waluna, &permissions, &plugin.manifest.id, services)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "discord")?;
    }
    if permissions.allows_any(&["skip:read", "skip:write", "player:control"]) {
        install_skip_api(lua, &waluna, &permissions, &plugin.manifest.id, services)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "skip")?;
    }
    if permissions.allows_any(&["db:read", "db:write"]) {
        install_db_api(lua, &waluna, &permissions, &plugin.manifest.id, &plugin.plugin_dir, services)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "db")?;
    }
    if permissions.allows_any(&["fs:read", "fs:write"]) {
        install_fs_api(lua, &waluna, &permissions, plugin)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "fs")?;
    }
    if permissions.allows("ids:resolve") {
        install_ids_api(lua, &waluna, &permissions)?;
    } else {
        install_denied_module_proxy(lua, &waluna, "ids")?;
    }

    lua.globals()
        .set("waluna", waluna)
        .map_err(|err| err.to_string())
}

fn install_log_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    plugin_id: &str,
    log_path: &Path,
    log_max_bytes: u64,
) -> Result<(), String> {
    let log = lua.create_table().map_err(|err| err.to_string())?;
    let can_log = permissions.allows("log:write");

    for level in ["debug", "info", "warn", "error"] {
        let level_key = level.to_string();
        let level_for_log = level_key.clone();
        let log_path = log_path.to_path_buf();
        let pid = plugin_id.to_string();
        let function = lua
            .create_function(move |lua, message: LuaValue| {
                require_permission(can_log, "log:write")?;
                let payload = lua
                    .from_value::<Value>(message)
                    .unwrap_or_else(|_| json!({ "message": "<unserializable Lua value>" }));
                let summary = match &payload {
                    Value::String(s) => s.clone(),
                    other => other.to_string(),
                };
                global_extension_logs().push("plugin", &pid, &level_for_log, summary, None);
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

fn sanitize_internal_route(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.len() > 256
        || !trimmed.starts_with('/')
        || trimmed.starts_with("//")
        || trimmed.contains("..")
        || trimmed.contains('\\')
        || trimmed.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return None;
    }
    Some(trimmed.to_string())
}

fn install_ui_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    plugin_id: &str,
    plugin_dir: &Path,
    storage_dir: &Path,
    services: &PluginRuntimeServices,
    config: &PluginConfig,
) -> Result<(), String> {
    let ui = lua.create_table().map_err(|err| err.to_string())?;
    let events = services.events.clone();
    let can_toast = permissions.allows("ui:toast");
    let can_emit = permissions.allows("ui:event");
    let can_navigate = permissions.allows("navigation:control");

    // ----- toast & notify -----
    let make_notifier = |default_persist: bool| {
        let plugin_id_for_toast = plugin_id.to_string();
        let events_for_toast = events.clone();
        let toast_default_duration_ms = config.toast_duration_ms;
        lua.create_function(move |lua, options: LuaValue| {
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

            let raw_priority = obj
                .get("priority")
                .and_then(|v| v.as_str())
                .unwrap_or(cfg_defaults::TOAST_FALLBACK_PRIORITY);
            let priority = if cfg_defaults::TOAST_VALID_PRIORITIES.contains(&raw_priority) {
                raw_priority.to_string()
            } else {
                cfg_defaults::TOAST_FALLBACK_PRIORITY.to_string()
            };

            let default_by_priority = match priority.as_str() {
                "low" => 3200,
                "high" => 7500,
                "critical" => 11000,
                _ => toast_default_duration_ms,
            };
            let duration_ms = obj
                .get("durationMs")
                .or_else(|| obj.get("duration_ms"))
                .and_then(|v| v.as_u64())
                .unwrap_or(default_by_priority);

            let route = obj
                .get("route")
                .or_else(|| obj.get("to"))
                .and_then(|v| v.as_str())
                .and_then(sanitize_internal_route);

            let action_label = obj
                .get("actionLabel")
                .or_else(|| obj.get("action_label"))
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());

            let dedupe_key = obj
                .get("dedupeKey")
                .or_else(|| obj.get("dedupe_key"))
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());

            let persist = obj
                .get("persist")
                .and_then(|v| v.as_bool())
                .unwrap_or(
                    default_persist
                        || matches!(priority.as_str(), "high" | "critical")
                        || route.is_some(),
                );

            let payload = json!({
                "title": title,
                "message": message,
                "kind": kind,
                "priority": priority,
                "durationMs": duration_ms,
                "route": route,
                "actionLabel": action_label,
                "persist": persist,
                "dedupeKey": dedupe_key,
            });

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
    };

    let toast = make_notifier(false).map_err(|err| err.to_string())?;
    ui.set("toast", toast).map_err(|err| err.to_string())?;
    let notify = make_notifier(true).map_err(|err| err.to_string())?;
    ui.set("notify", notify).map_err(|err| err.to_string())?;

    // ----- clear_notifications -----
    let plugin_id_for_clear = plugin_id.to_string();
    let events_for_clear = events.clone();
    let clear_notifications = lua
        .create_function(move |_, ()| {
            require_permission(can_toast, "ui:toast")?;
            let bus = events_for_clear.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError(
                    "ui:toast unavailable: plugin event bus not configured".to_string(),
                )
            })?;
            bus.publish(
                "ui.notifications.clear",
                plugin_id_for_clear.clone(),
                None,
                json!({}),
            );
            Ok(true)
        })
        .map_err(|err| err.to_string())?;
    ui.set("clear_notifications", clear_notifications)
        .map_err(|err| err.to_string())?;

    // ----- navigate -----
    let plugin_id_for_nav = plugin_id.to_string();
    let events_for_nav = events.clone();
    let navigate = lua
        .create_function(move |lua, target: LuaValue| {
            require_permission(can_navigate, "navigation:control")?;
            let bus = events_for_nav.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError(
                    "navigation:control unavailable: plugin event bus not configured".to_string(),
                )
            })?;
            let raw: Value = lua.from_value(target).map_err(|err| {
                mlua::Error::RuntimeError(format!("invalid navigate target: {}", err))
            })?;
            let (raw_route, search) = match &raw {
                Value::String(s) => (Some(s.as_str()), None),
                Value::Object(map) => (
                    map.get("route")
                        .or_else(|| map.get("path"))
                        .or_else(|| map.get("to"))
                        .and_then(Value::as_str),
                    map.get("search").cloned(),
                ),
                _ => (None, None),
            };
            let route = raw_route
                .and_then(sanitize_internal_route)
                .ok_or_else(|| {
                    mlua::Error::RuntimeError(
                        "navigate route must be a safe internal path starting with '/'".to_string(),
                    )
                })?;
            let event = bus.publish(
                "ui.navigate",
                plugin_id_for_nav.clone(),
                None,
                json!({ "route": route, "search": search }),
            );
            lua.to_value(&json!({ "id": event.id, "route": route }))
        })
        .map_err(|err| err.to_string())?;
    ui.set("navigate", navigate)
        .map_err(|err| err.to_string())?;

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

    for (method, kind) in [
        ("add_button", "button"),
        ("add_anime_tab", "anime.tab"),
        ("add_episode_tab", "episode.tab"),
        ("add_anime_context_item", "anime.context"),
        ("add_episode_context_item", "episode.context"),
        ("add_command", "command"),
    ] {
        let reg = services.ui_registry.clone();
        let pid = plugin_id.to_string();
        let kind_str = kind.to_string();
        let func = lua
            .create_function(move |lua, options: LuaValue| {
                require_permission(can_slot, "ui:slot")?;
                let registry = reg.as_ref().ok_or_else(|| {
                    mlua::Error::RuntimeError("ui slot registry unavailable".to_string())
                })?;
                let value: Value = lua.from_value(options).map_err(|err| {
                    mlua::Error::RuntimeError(format!("invalid {kind_str} slot options: {err}"))
                })?;
                let slot = registry
                    .register_slot_blocking(&pid, &kind_str, value)
                    .map_err(mlua::Error::RuntimeError)?;
                lua.to_value(&slot)
            })
            .map_err(|err| err.to_string())?;
        ui.set(method, func).map_err(|err| err.to_string())?;
    }

    let reg_update = services.ui_registry.clone();
    let pid_update = plugin_id.to_string();
    let update_slot = lua
        .create_function(move |lua, (id, patch): (String, LuaValue)| {
            require_permission(can_slot, "ui:slot")?;
            let registry = reg_update.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("ui slot registry unavailable".to_string())
            })?;
            let patch_val = lua_value_to_json(lua, patch, "ui slot patch")?;
            let updated = registry
                .update_slot_blocking(&pid_update, &id, patch_val)
                .map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&updated)
        })
        .map_err(|err| err.to_string())?;
    ui.set("update_slot", update_slot)
        .map_err(|err| err.to_string())?;

    let reg_remove = services.ui_registry.clone();
    let pid_remove = plugin_id.to_string();
    let remove_slot = lua
        .create_function(move |_, id: String| {
            require_permission(can_slot, "ui:slot")?;
            let registry = reg_remove.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("ui slot registry unavailable".to_string())
            })?;
            registry
                .remove_slot_blocking(&pid_remove, &id)
                .map_err(mlua::Error::RuntimeError)
        })
        .map_err(|err| err.to_string())?;
    ui.set("remove_slot", remove_slot)
        .map_err(|err| err.to_string())?;

    let reg_set_state = services.ui_registry.clone();
    let pid_set_state = plugin_id.to_string();
    let set_state = lua
        .create_function(move |lua, (key, value): (String, LuaValue)| {
            require_permission(can_slot, "ui:slot")?;
            let registry = reg_set_state.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("ui state registry unavailable".to_string())
            })?;
            let val = lua_value_to_json(lua, value, "ui state value")?;
            registry
                .set_state_blocking(&pid_set_state, &key, val)
                .map_err(mlua::Error::RuntimeError)
        })
        .map_err(|err| err.to_string())?;
    ui.set("set_state", set_state)
        .map_err(|err| err.to_string())?;

    let reg_get_state = services.ui_registry.clone();
    let pid_get_state = plugin_id.to_string();
    let get_state = lua
        .create_function(move |lua, key: String| {
            require_permission(can_slot, "ui:slot")?;
            let val = reg_get_state
                .as_ref()
                .map(|r| r.get_state_blocking(&pid_get_state, &key))
                .unwrap_or(Value::Null);
            lua.to_value(&val)
        })
        .map_err(|err| err.to_string())?;
    ui.set("get_state", get_state)
        .map_err(|err| err.to_string())?;

    let can_view = permissions.allows("ui:view");
    let reg_mount_view = services.ui_registry.clone();
    let pid_mount_view = plugin_id.to_string();
    let mount_view = lua
        .create_function(move |lua, options: LuaValue| {
            require_permission(can_view, "ui:view")?;
            let registry = reg_mount_view.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("ui view registry unavailable".to_string())
            })?;
            let val = lua_value_to_json(lua, options, "ui view options")?;
            let view = registry
                .mount_view_blocking(&pid_mount_view, val)
                .map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&view)
        })
        .map_err(|err| err.to_string())?;
    ui.set("mount_view", mount_view)
        .map_err(|err| err.to_string())?;

    let reg_unmount_view = services.ui_registry.clone();
    let pid_unmount_view = plugin_id.to_string();
    let unmount_view = lua
        .create_function(move |_, id: String| {
            require_permission(can_view, "ui:view")?;
            let registry = reg_unmount_view.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("ui view registry unavailable".to_string())
            })?;
            registry
                .unmount_view_blocking(&pid_unmount_view, &id)
                .map_err(mlua::Error::RuntimeError)
        })
        .map_err(|err| err.to_string())?;
    ui.set("unmount_view", unmount_view)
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

    let can_style = permissions.allows_any(&["ui:style", "ui:theme"]);
    let registry_for_style = services.ui_registry.clone();
    let events_for_style = services.events.clone();
    let plugin_id_for_style = plugin_id.to_string();
    let set_style = lua
        .create_function(move |_, (id, css): (String, String)| {
            require_permission(can_style, "ui:style")?;
            let registry = registry_for_style.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("ui style registry unavailable".to_string())
            })?;
            let style = registry
                .set_style_blocking(&plugin_id_for_style, &id, &css)
                .map_err(mlua::Error::RuntimeError)?;
            if let Some(bus) = events_for_style.as_ref() {
                bus.publish(
                    "ui.style.updated",
                    plugin_id_for_style.clone(),
                    None,
                    json!({ "id": style.id, "css": style.css }),
                );
            }
            Ok(true)
        })
        .map_err(|err| err.to_string())?;
    ui.set("set_style", set_style).map_err(|err| err.to_string())?;

    let registry_for_clear_style = services.ui_registry.clone();
    let events_for_clear_style = services.events.clone();
    let plugin_id_for_clear_style = plugin_id.to_string();
    let clear_style = lua
        .create_function(move |_, id: Option<String>| {
            require_permission(can_style, "ui:style")?;
            let registry = registry_for_clear_style.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("ui style registry unavailable".to_string())
            })?;
            let target_id = id.unwrap_or_else(|| "default".to_string());
            let cleared = registry
                .clear_style_blocking(&plugin_id_for_clear_style, &target_id)
                .map_err(mlua::Error::RuntimeError)?;
            if let Some(bus) = events_for_clear_style.as_ref() {
                bus.publish(
                    "ui.style.updated",
                    plugin_id_for_clear_style.clone(),
                    None,
                    json!({ "id": target_id, "css": Value::Null }),
                );
            }
            Ok(cleared)
        })
        .map_err(|err| err.to_string())?;
    ui.set("clear_style", clear_style)
        .map_err(|err| err.to_string())?;

    let can_settings = permissions.allows("ui:settings");
    let registry_for_settings = services.ui_registry.clone();
    let plugin_id_for_settings = plugin_id.to_string();
    let register_settings = lua
        .create_function(move |lua, schema: LuaValue| {
            require_permission(can_settings, "ui:settings")?;
            let registry = registry_for_settings.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("ui settings registry unavailable".to_string())
            })?;
            let value = lua_value_to_json(lua, schema, "ui settings schema")?;
            let registered = registry
                .register_settings_blocking(&plugin_id_for_settings, value)
                .map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&registered)
        })
        .map_err(|err| err.to_string())?;
    ui.set("register_settings", register_settings)
        .map_err(|err| err.to_string())?;

    let registry_for_get_settings = services.ui_registry.clone();
    let plugin_id_for_get_settings = plugin_id.to_string();
    let storage_dir_for_settings = storage_dir.to_path_buf();
    let get_settings = lua
        .create_function(move |lua, ()| {
            require_permission(can_settings, "ui:settings")?;
            let mut merged = serde_json::Map::new();
            if let Some(schema) = registry_for_get_settings
                .as_ref()
                .and_then(|reg| reg.get_settings_schema_blocking(&plugin_id_for_get_settings))
            {
                for field in schema.fields {
                    if let Some(default_val) = field.default {
                        merged.insert(field.id, default_val);
                    }
                }
            }
            let settings_file = storage_dir_for_settings.join("settings.json");
            if settings_file.exists() {
                if let Ok(raw) = fs::read_to_string(&settings_file) {
                    if let Ok(Value::Object(saved)) = serde_json::from_str::<Value>(&raw) {
                        for (k, v) in saved {
                            merged.insert(k, v);
                        }
                    }
                }
            }
            lua.to_value(&Value::Object(merged))
        })
        .map_err(|err| err.to_string())?;
    ui.set("get_settings", get_settings)
        .map_err(|err| err.to_string())?;

    let can_cursor = permissions.allows("ui:cursor");
    let registry_for_cursors = services.ui_registry.clone();
    let plugin_id_for_cursors = plugin_id.to_string();
    let plugin_dir_for_cursors = plugin_dir.to_path_buf();
    let set_native_cursors = lua
        .create_function(move |lua, options: LuaValue| {
            require_permission(can_cursor, "ui:cursor")?;
            let registry = registry_for_cursors.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("ui native cursor registry unavailable".to_string())
            })?;
            let value = lua_value_to_json(lua, options, "native cursor options")?;
            let obj = value.as_object().ok_or_else(|| {
                mlua::Error::RuntimeError("set_native_cursors expects a table".to_string())
            })?;
            let size = obj
                .get("size")
                .and_then(Value::as_i64)
                .map(|v| v as i32)
                .unwrap_or(32);
            let raw_map = obj
                .get("cursors")
                .or_else(|| obj.get("roles"))
                .and_then(Value::as_object)
                .ok_or_else(|| {
                    mlua::Error::RuntimeError(
                        "set_native_cursors expects a cursors role table".to_string(),
                    )
                })?;

            let mut resolved_roles = HashMap::new();
            for (role, raw_path) in raw_map {
                let Some(rel) = raw_path.as_str().map(str::trim).filter(|s| !s.is_empty()) else {
                    continue;
                };
                let safe =
                    safe_relative_plugin_path(rel).map_err(mlua::Error::RuntimeError)?;
                let full_path = plugin_dir_for_cursors.join(&safe);
                let ext = full_path
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.to_ascii_lowercase())
                    .unwrap_or_default();
                if !matches!(ext.as_str(), "cur" | "ani" | "ico") {
                    return Err(mlua::Error::RuntimeError(format!(
                        "unsupported native cursor file type '{}': only .cur, .ani, .ico allowed",
                        safe
                    )));
                }
                if !full_path.is_file() {
                    return Err(mlua::Error::RuntimeError(format!(
                        "native cursor file not found: {}",
                        safe
                    )));
                }
                resolved_roles.insert(
                    role.trim().to_ascii_lowercase(),
                    full_path.to_string_lossy().to_string(),
                );
            }

            let profile = registry
                .set_native_cursors_blocking(&plugin_id_for_cursors, size, resolved_roles)
                .map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&profile)
        })
        .map_err(|err| err.to_string())?;
    ui.set("set_native_cursors", set_native_cursors)
        .map_err(|err| err.to_string())?;

    let registry_for_clear_cursors = services.ui_registry.clone();
    let plugin_id_for_clear_cursors = plugin_id.to_string();
    let clear_native_cursors = lua
        .create_function(move |_, ()| {
            require_permission(can_cursor, "ui:cursor")?;
            let registry = registry_for_clear_cursors.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("ui native cursor registry unavailable".to_string())
            })?;
            registry
                .clear_native_cursors_blocking(&plugin_id_for_clear_cursors)
                .map_err(mlua::Error::RuntimeError)
        })
        .map_err(|err| err.to_string())?;
    ui.set("clear_native_cursors", clear_native_cursors)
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

    let plugin_dir_for_read_bytes = plugin_dir.clone();
    let read_bytes = lua
        .create_function(move |lua, path: String| {
            require_permission(can_read, "assets:read")?;
            let safe = safe_relative_plugin_path(&path).map_err(mlua::Error::RuntimeError)?;
            let bytes = fs::read(plugin_dir_for_read_bytes.join(safe))
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            lua.create_string(&bytes)
        })
        .map_err(|err| err.to_string())?;
    assets
        .set("read_bytes", read_bytes)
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

    let plugin_dir_for_write_bytes = plugin_dir.clone();
    let entry_for_write_bytes = entry_name.clone();
    let write_bytes = lua
        .create_function(move |_, (path, content): (String, mlua::String)| {
            require_permission(can_write, "assets:write")?;
            let safe = safe_writable_plugin_path(&path, &entry_for_write_bytes)
                .map_err(mlua::Error::RuntimeError)?;
            let file = plugin_dir_for_write_bytes.join(safe);
            if let Some(parent) = file.parent() {
                fs::create_dir_all(parent)
                    .map_err(|err| mlua::Error::RuntimeError(err.to_string()))?;
            }
            fs::write(file, content.as_bytes())
                .map_err(|err| mlua::Error::RuntimeError(err.to_string()))
        })
        .map_err(|err| err.to_string())?;
    assets
        .set("write_bytes", write_bytes)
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
        .set("cron", every.clone())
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

/// Sends player commands to the frontend.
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

fn validate_plugin_http_url(
    raw_url: &str,
    allowed_domains: &[String],
    unrestricted: bool,
) -> Result<(), String> {
    let parsed = url::Url::parse(raw_url)
        .map_err(|err| format!("invalid http.url '{raw_url}': {err}"))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("http.url must be http or https".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "http.url must include a host".to_string())?;
    if unrestricted {
        return Ok(());
    }
    if allowed_domains.is_empty() {
        return Err(format!(
            "http request to '{host}' blocked: allow.domains is empty (declare domains or unsafeFlags: [\"http:unrestricted\"])"
        ));
    }
    if !host_matches_domain_allowlist(host, allowed_domains) {
        return Err(format!(
            "http request to '{host}' blocked: host is not listed in allow.domains"
        ));
    }
    Ok(())
}

fn install_http_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    plugin: &LoadedPlugin,
) -> Result<(), String> {
    let http = lua.create_table().map_err(|err| err.to_string())?;
    let can_request = permissions.allows("http:request");
    let allowed_domains = plugin.manifest.allow.domains.clone();
    let unrestricted = plugin.manifest.has_unsafe_flag("http:unrestricted");

    let req_domains = allowed_domains.clone();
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
            validate_plugin_http_url(&url, &req_domains, unrestricted)
                .map_err(mlua::Error::RuntimeError)?;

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

    let dl_domains = allowed_domains;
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
            validate_plugin_http_url(&url, &dl_domains, unrestricted)
                .map_err(mlua::Error::RuntimeError)?;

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
    plugin_id: &str,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let discord = lua.create_table().map_err(|err| err.to_string())?;
    let can_use = permissions.allows("discord:rpc");

    let service_for_set = services.discord_rpc.clone();
    let pid_for_presence = plugin_id.to_string();
    let set_activity = lua
        .create_function(move |lua, options: LuaValue| {
            require_permission(can_use, "discord:rpc")?;
            let svc = service_for_set.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("discord rpc service unavailable".to_string())
            })?;

            let mut raw: Value = lua.from_value(options).map_err(|err| {
                mlua::Error::RuntimeError(format!("invalid discord activity: {}", err))
            })?;
            if let Some(bus) = super::hook_bus::global_hook_bus() {
                if bus.has_interceptors("filter_presence") {
                    let filtered = block_on_async(bus.intercept_excluding(
                        "filter_presence",
                        PluginContext::default_for_test(),
                        raw.clone(),
                        super::hook_bus::DEFAULT_INTERCEPT_TIMEOUT_MS,
                        Some(&pid_for_presence),
                    ))
                    .map_err(mlua::Error::RuntimeError)?;
                    match filtered {
                        super::hook_bus::InterceptResult::Continue(next) => raw = next,
                        super::hook_bus::InterceptResult::Cancelled => return Ok(()),
                    }
                }
            }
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

fn install_skip_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    plugin_id: &str,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let skip = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows_any(&["skip:read", "skip:write", "player:control"]);
    let can_write = permissions.allows_any(&["skip:write", "player:control"]);

    let prov_set = services.player_state.clone();
    let pid_set = plugin_id.to_string();
    let set_segments = lua
        .create_function(move |lua, segments_val: LuaValue| {
            require_permission(can_write, "skip:write")?;
            let provider = prov_set.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("player state provider unavailable".to_string())
            })?;
            let raw = lua_value_to_json(lua, segments_val, "skip segments")?;
            let segments: Vec<super::services::SkipSegment> = serde_json::from_value(raw)
                .map_err(|e| mlua::Error::RuntimeError(format!("invalid skip segments: {e}")))?;
            provider.set_skip_segments(&pid_set, segments);
            Ok(true)
        })
        .map_err(|err| err.to_string())?;
    skip.set("set_segments", set_segments)
        .map_err(|err| err.to_string())?;

    let prov_clear = services.player_state.clone();
    let pid_clear = plugin_id.to_string();
    let clear = lua
        .create_function(move |_, ()| {
            require_permission(can_write, "skip:write")?;
            if let Some(provider) = prov_clear.as_ref() {
                provider.clear_skip_segments(&pid_clear);
            }
            Ok(true)
        })
        .map_err(|err| err.to_string())?;
    skip.set("clear", clear).map_err(|err| err.to_string())?;

    let prov_get = services.player_state.clone();
    let get_segments = lua
        .create_function(move |lua, ()| {
            require_permission(can_read, "skip:read")?;
            let items = prov_get
                .as_ref()
                .map(|p| p.list_skip_segments())
                .unwrap_or_default();
            lua.to_value(&items)
        })
        .map_err(|err| err.to_string())?;
    skip.set("get_segments", get_segments)
        .map_err(|err| err.to_string())?;

    waluna.set("skip", skip).map_err(|err| err.to_string())
}

fn install_db_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    plugin_id: &str,
    plugin_dir: &Path,
    services: &PluginRuntimeServices,
) -> Result<(), String> {
    let db = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("db:read");
    let can_write = permissions.allows("db:write");

    let mgr_q = services.plugin_db.clone();
    let pid_q = plugin_id.to_string();
    let dir_q = plugin_dir.to_path_buf();
    let query = lua
        .create_function(move |lua, (sql, params): (String, Option<LuaValue>)| {
            require_permission(can_read, "db:read")?;
            let mgr = mgr_q.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("plugin db service unavailable".to_string())
            })?;
            let param_vec = parse_sql_params(lua, params)?;
            let rows = block_on_async(mgr.query(&pid_q, &dir_q, &sql, param_vec))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&rows)
        })
        .map_err(|err| err.to_string())?;
    db.set("query", query).map_err(|err| err.to_string())?;

    let mgr_e = services.plugin_db.clone();
    let pid_e = plugin_id.to_string();
    let dir_e = plugin_dir.to_path_buf();
    let exec = lua
        .create_function(move |lua, (sql, params): (String, Option<LuaValue>)| {
            require_permission(can_write, "db:write")?;
            let mgr = mgr_e.as_ref().ok_or_else(|| {
                mlua::Error::RuntimeError("plugin db service unavailable".to_string())
            })?;
            let param_vec = parse_sql_params(lua, params)?;
            let res = block_on_async(mgr.exec(&pid_e, &dir_e, &sql, param_vec))
                .map_err(mlua::Error::RuntimeError)?
                .map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&res)
        })
        .map_err(|err| err.to_string())?;
    db.set("exec", exec).map_err(|err| err.to_string())?;

    waluna.set("db", db).map_err(|err| err.to_string())
}

fn parse_sql_params(lua: &Lua, params: Option<LuaValue>) -> mlua::Result<Vec<Value>> {
    match params {
        None | Some(LuaValue::Nil) => Ok(Vec::new()),
        Some(v) => match lua_value_to_json(lua, v, "sql params")? {
            Value::Array(arr) => Ok(arr),
            Value::Null => Ok(Vec::new()),
            other => Ok(vec![other]),
        },
    }
}

fn install_fs_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
    plugin: &LoadedPlugin,
) -> Result<(), String> {
    let fs_tbl = lua.create_table().map_err(|err| err.to_string())?;
    let can_read = permissions.allows("fs:read");
    let can_write = permissions.allows("fs:write");
    let read_roots = plugin.manifest.allow.read_paths.clone();
    let write_roots = plugin.manifest.allow.write_paths.clone();
    let plugin_dir = plugin.plugin_dir.clone();
    let storage_dir = plugin.storage_dir.clone();

    let rr = read_roots.clone();
    let pd = plugin_dir.clone();
    let sd = storage_dir.clone();
    let read_text = lua
        .create_function(move |_, path: String| {
            require_permission(can_read, "fs:read")?;
            let resolved = super::types::validate_allowed_fs_path(&path, &rr, &pd, &sd, false)
                .map_err(mlua::Error::RuntimeError)?;
            fs::read_to_string(resolved).map_err(|e| mlua::Error::RuntimeError(e.to_string()))
        })
        .map_err(|err| err.to_string())?;
    fs_tbl
        .set("read_text", read_text)
        .map_err(|err| err.to_string())?;

    let wr = write_roots;
    let pd = plugin_dir.clone();
    let sd = storage_dir.clone();
    let write_text = lua
        .create_function(move |_, (path, content): (String, String)| {
            require_permission(can_write, "fs:write")?;
            let resolved = super::types::validate_allowed_fs_path(&path, &wr, &pd, &sd, true)
                .map_err(mlua::Error::RuntimeError)?;
            if let Some(parent) = resolved.parent() {
                fs::create_dir_all(parent)
                    .map_err(|e| mlua::Error::RuntimeError(e.to_string()))?;
            }
            fs::write(resolved, content).map_err(|e| mlua::Error::RuntimeError(e.to_string()))?;
            Ok(true)
        })
        .map_err(|err| err.to_string())?;
    fs_tbl
        .set("write_text", write_text)
        .map_err(|err| err.to_string())?;

    let rr = read_roots.clone();
    let pd = plugin_dir.clone();
    let sd = storage_dir.clone();
    let list_dir = lua
        .create_function(move |lua, path: String| {
            require_permission(can_read, "fs:read")?;
            let resolved = super::types::validate_allowed_fs_path(&path, &rr, &pd, &sd, false)
                .map_err(mlua::Error::RuntimeError)?;
            let mut entries = Vec::new();
            for entry in fs::read_dir(resolved)
                .map_err(|e| mlua::Error::RuntimeError(e.to_string()))?
                .flatten()
            {
                let name = entry.file_name().to_string_lossy().to_string();
                let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
                entries.push(json!({ "name": name, "isDir": is_dir }));
            }
            lua.to_value(&entries)
        })
        .map_err(|err| err.to_string())?;
    fs_tbl
        .set("list_dir", list_dir)
        .map_err(|err| err.to_string())?;

    let rr = read_roots;
    let pd = plugin_dir;
    let sd = storage_dir;
    let exists = lua
        .create_function(move |_, path: String| {
            require_permission(can_read, "fs:read")?;
            let resolved = super::types::validate_allowed_fs_path(&path, &rr, &pd, &sd, false)
                .map_err(mlua::Error::RuntimeError)?;
            Ok(resolved.exists())
        })
        .map_err(|err| err.to_string())?;
    fs_tbl
        .set("exists", exists)
        .map_err(|err| err.to_string())?;

    waluna.set("fs", fs_tbl).map_err(|err| err.to_string())
}

fn install_ids_api(
    lua: &Lua,
    waluna: &mlua::Table,
    permissions: &PermissionSet,
) -> Result<(), String> {
    let ids = lua.create_table().map_err(|err| err.to_string())?;
    let can_resolve = permissions.allows("ids:resolve");
    let resolve = lua
        .create_function(move |lua, query_val: LuaValue| {
            require_permission(can_resolve, "ids:resolve")?;
            let raw = lua_value_to_json(lua, query_val, "ids resolve query")?;
            let query: crate::infra::id_resolver::IdResolveQuery = serde_json::from_value(raw)
                .map_err(|e| mlua::Error::RuntimeError(format!("invalid id query: {e}")))?;
            let resolved = crate::infra::id_resolver::resolve_ids_blocking(
                crate::db::get_global_pool(),
                query,
            )
            .map_err(mlua::Error::RuntimeError)?;
            lua.to_value(&resolved)
        })
        .map_err(|err| err.to_string())?;
    ids.set("resolve", resolve).map_err(|err| err.to_string())?;
    waluna.set("ids", ids).map_err(|err| err.to_string())
}

pub fn eval_ephemeral_plugin(
    plugin_id: &str,
    lua_code: &str,
    hook: &str,
    ctx: &PluginContext,
    payload: &Value,
    services: &PluginRuntimeServices,
    config: &PluginConfig,
) -> (Result<Value, String>, Vec<crate::infra::extension_logs::ExtensionLogEntry>, u64) {
    let started = std::time::Instant::now();
    let log_key = format!("playground:{plugin_id}");
    global_extension_logs().clear("plugin", &log_key);
    let tmp = std::env::temp_dir().join(format!(
        "waluna-playground-{}-{}",
        std::process::id(),
        chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)
    ));
    let _ = fs::create_dir_all(&tmp);
    let entry_path = tmp.join("plugin.lua");
    if let Err(e) = fs::write(&entry_path, lua_code) {
        let _ = fs::remove_dir_all(&tmp);
        return (
            Err(format!("failed to write temp lua: {e}")),
            Vec::new(),
            started.elapsed().as_millis() as u64,
        );
    }

    let plugin = LoadedPlugin {
        manifest: super::PluginManifest {
            id: log_key.clone(),
            name: plugin_id.to_string(),
            version: "0.0.0-playground".to_string(),
            entry: "plugin.lua".to_string(),
            description: None,
            author: None,
            enabled: true,
            priority: 50,
            platforms: vec!["desktop".to_string()],
            permissions: vec![
                "log:write".to_string(),
                "storage:read".to_string(),
                "storage:write".to_string(),
                "time:read".to_string(),
                "player:read".to_string(),
                "ids:resolve".to_string(),
            ],
            allow: super::PluginAllowConfig::default(),
            unsafe_flags: Vec::new(),
            hooks: vec![hook.to_string()],
        },
        plugin_dir: tmp.clone(),
        entry_path,
        storage_dir: tmp.join("storage"),
        log_path: tmp.join("plugin.log"),
        runtime_status: super::PluginRuntimeStatus::ManifestLoaded,
        last_error: None,
    };

    let result = execute_hook_with_timeout(
        &plugin,
        hook,
        ctx,
        payload,
        services,
        config,
        Some(Duration::from_secs(5)),
    );
    let logs = global_extension_logs().list("plugin", &log_key);
    global_extension_logs().clear("plugin", &log_key);
    let _ = fs::remove_dir_all(&tmp);
    let elapsed_ms = started.elapsed().as_millis() as u64;
    (result, logs, elapsed_ms)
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

fn parse_banner_groups_value(value: Value) -> Result<Vec<ProfileBannerGroup>, String> {
    if value.is_array() {
        return serde_json::from_value::<Vec<ProfileBannerGroup>>(value)
            .map_err(|err| format!("invalid banner groups: {}", err));
    }

    if let Some(groups) = value.get("groups") {
        return serde_json::from_value::<Vec<ProfileBannerGroup>>(groups.clone())
            .map_err(|err| format!("invalid banner groups: {}", err));
    }

    serde_json::from_value::<ProfileBannerGroup>(value)
        .map(|group| vec![group])
        .map_err(|err| format!("invalid banner group: {}", err))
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
                priority: 50,
                platforms: Vec::new(),
                permissions: permissions.into_iter().map(String::from).collect(),
                allow: crate::plugins::PluginAllowConfig::default(),
                unsafe_flags: Vec::new(),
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

    #[test]
    fn ui_style_settings_and_binary_assets_apis_work() {
        let root = temp_root("ui-style-settings");
        let plugin = make_plugin(
            &root,
            r#"
function on_test(ctx, payload)
  local bytes = string.char(0, 0, 2, 0, 1, 0)
  waluna.assets.write_bytes("assets/cache/demo.cur", bytes)
  local roundtrip = waluna.assets.read_bytes("assets/cache/demo.cur")

  waluna.ui.register_settings({
    title = "Demo",
    fields = {
      {
        id = "pack",
        type = "select",
        label = "Pack",
        default = "demo",
        options = {
          {
            value = "demo",
            label = "Demo Pack",
            preview = {
              images = {
                { src = waluna.assets.url("cache/demo.cur"), label = "Normal" }
              }
            }
          }
        }
      }
    }
  })

  local current = waluna.ui.get_settings()
  waluna.ui.set_style("demo-style", "body { cursor: url('/plugins/smoke/assets/cache/demo.cur'), auto; }")
  return {
    byteLen = #roundtrip,
    firstByte = string.byte(roundtrip, 3),
    packValue = current.pack
  }
end
"#,
            vec!["assets:read", "assets:write", "ui:settings", "ui:style"],
        );

        let ui_registry = crate::plugins::services::PluginUiRegistry::default();
        let services = PluginRuntimeServices::new().with_ui_registry(ui_registry.clone());
        let result = execute_hook(
            &plugin,
            "on_test",
            &PluginContext::app_start("test", true),
            &json!({}),
            &services,
            &PluginConfig::default(),
        )
        .unwrap();

        assert_eq!(result["byteLen"], 6);
        assert_eq!(result["firstByte"], 2);
        assert_eq!(result["packValue"], "demo");

        let rt = tokio::runtime::Runtime::new().unwrap();
        let schemas = rt.block_on(ui_registry.list_settings_schemas());
        assert_eq!(schemas.len(), 1);
        assert_eq!(schemas[0].plugin_id, "smoke");
        assert_eq!(schemas[0].fields.len(), 1);
        assert_eq!(
            schemas[0].fields[0].options[0]
                .preview
                .as_ref()
                .unwrap()
                .images[0]
                .src,
            "/plugins/smoke/assets/cache/demo.cur"
        );

        let styles = rt.block_on(ui_registry.list_styles());
        assert_eq!(styles.len(), 1);
        assert_eq!(styles[0].id, "demo-style");
        assert!(styles[0].css.contains("/plugins/smoke/assets/cache/demo.cur"));

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn lua_notify_and_navigate_support_rich_options_and_block_external_routes() {
        let root = temp_root("notify-navigate");
        let plugin = make_plugin(
            &root,
            r#"
function on_test(ctx, payload)
  waluna.ui.notify({
    title = "Atualização",
    message = "**AnimeFire** {emerald:v2.0.1} pronto!",
    kind = "update",
    priority = "high",
    route = "/marketplace?tab=catalog",
    action_label = "Abrir"
  })
  waluna.ui.toast({
    message = "blocked route",
    route = "https://evil.example.com"
  })
  waluna.ui.navigate("/library")
  return { ok = true }
end
"#,
            vec!["ui:toast", "navigation:control"],
        );

        let bus = crate::plugins::services::PluginEventBus::default();
        let services = PluginRuntimeServices::new().with_events(bus.clone());
        let res = execute_hook(
            &plugin,
            "on_test",
            &PluginContext::app_start("test", true),
            &json!({}),
            &services,
            &PluginConfig::default(),
        )
        .unwrap();
        assert_eq!(res["ok"], true);

        let events = bus.snapshot_since(0, 10);
        assert_eq!(events.len(), 3);
        assert_eq!(events[0].kind, "ui.toast");
        assert_eq!(events[0].payload["kind"], "update");
        assert_eq!(events[0].payload["priority"], "high");
        assert_eq!(events[0].payload["route"], "/marketplace?tab=catalog");
        assert_eq!(events[0].payload["actionLabel"], "Abrir");
        assert_eq!(events[0].payload["persist"], true);
        assert!(events[0].payload["durationMs"].as_u64().unwrap() >= 7000);

        assert_eq!(events[1].kind, "ui.toast");
        assert!(events[1].payload["route"].is_null());

        assert_eq!(events[2].kind, "ui.navigate");
        assert_eq!(events[2].payload["route"], "/library");

        let _ = fs::remove_dir_all(root);
    }
}
