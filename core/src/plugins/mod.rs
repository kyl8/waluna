pub mod config;
pub mod context;
pub mod hook_bus;
pub mod lua_runtime;
pub mod manager;
pub mod permissions;
pub mod services;
pub mod types;

pub use config::{resolve_bundled_plugins_dir, PluginConfig};
pub use context::{PluginAppContext, PluginContext};
pub use hook_bus::{HookBus, HookEvent};
pub use manager::{LoadedPlugin, PluginLoadReport, PluginManager};
pub use permissions::{permission_for_api, PermissionSet};
pub use services::{
    DiscordRpcService, PlayerContextSnapshot, PlayerStateProvider, PluginCommand, PluginEvent,
    PluginEventBus, PluginRuntimeServices, PluginScheduleStatus, PluginScheduler,
};
pub use types::{PluginManifest, PluginRuntimeStatus};
