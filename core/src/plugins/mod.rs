pub mod config;
pub mod context;
pub mod hook_bus;
#[cfg(feature = "plugins")]
pub mod lua_runtime;
#[cfg(not(feature = "plugins"))]
pub mod lua_runtime {
    use std::path::Path;
    use std::time::Duration;
    use serde_json::Value;
    use super::{LoadedPlugin, PluginConfig, PluginContext, PluginRuntimeServices};

    pub fn invalidate_bytecode_cache(_entry_path: Option<&Path>) {}

    pub fn execute_hook(
        _plugin: &LoadedPlugin,
        _hook: &str,
        _ctx: &PluginContext,
        _payload: &Value,
        _services: &PluginRuntimeServices,
        _config: &PluginConfig,
    ) -> Result<Value, String> {
        Ok(Value::Null)
    }

    pub fn execute_hook_with_timeout(
        _plugin: &LoadedPlugin,
        _hook: &str,
        _ctx: &PluginContext,
        _payload: &Value,
        _services: &PluginRuntimeServices,
        _config: &PluginConfig,
        _timeout_override: Option<Duration>,
    ) -> Result<Value, String> {
        Ok(Value::Null)
    }

    pub fn eval_ephemeral_plugin(
        _plugin_id: &str,
        _lua_code: &str,
        _hook: &str,
        _ctx: &PluginContext,
        _payload: &Value,
        _services: &PluginRuntimeServices,
        _config: &PluginConfig,
    ) -> (
        Result<Value, String>,
        Vec<crate::infra::extension_logs::ExtensionLogEntry>,
        u64,
    ) {
        (
            Err("Lua plugins are disabled in this build (feature `plugins` off)".to_string()),
            Vec::new(),
            0,
        )
    }
}
pub mod manager;
pub mod permissions;
pub mod services;
pub mod types;

pub use config::{resolve_bundled_plugins_dir, PluginConfig};
pub use context::{PluginAppContext, PluginContext};
pub use hook_bus::{
    global_hook_bus, set_global_hook_bus, HookBus, HookEvent, InterceptCallback, InterceptResult,
    RegisteredInterceptor,
};
pub use manager::{LoadedPlugin, PluginLoadReport, PluginManager};
pub use permissions::{permission_for_api, PermissionSet};
pub use services::{
    DiscordRpcService, PlayerContextSnapshot, PlayerStateProvider, PluginCommand, PluginEvent,
    PluginEventBus, PluginRuntimeServices, PluginScheduleStatus, PluginScheduler,
};
pub use types::{
    host_matches_domain_allowlist, validate_allowed_fs_path, PluginAllowConfig, PluginManifest,
    PluginRuntimeStatus,
};
