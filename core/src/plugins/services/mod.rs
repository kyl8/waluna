//! Servicos auxiliares disponibilizados ao runtime Lua dos plugins.
//!
//! Este modulo expoe:
//! - `PluginEventBus`: ring buffer de eventos `ui.toast`/`ui.event` para o frontend
//! - `DiscordRpcService`: cliente Discord Rich Presence (IPC local)
//! - `PlayerStateProvider`: snapshot atual do player consumido por `waluna.player.get_state`
//! - `PluginScheduler`: agenda persistente de hooks dos plugins
//! - `PluginRuntimeServices`: agregador injetado em `execute_hook`
//!
//! Servicos sao opcionais. Se um servico nao estiver disponivel, a API Lua
//! correspondente retorna erro claro para o plugin sem derrubar o core.

pub mod discord;
pub mod events;
pub mod player_state;
pub mod plugin_db;
pub mod profiles;
pub mod scheduler;
pub mod settings;
pub mod ui;

use std::sync::Arc;

pub use discord::DiscordRpcService;
pub use events::{PluginEvent, PluginEventBus};
pub use player_state::{PlayerContextSnapshot, PlayerStateProvider, PluginCommand, SkipSegment};
pub use plugin_db::PluginDbManager;
pub use profiles::{
    PackSyncProgress, ProfileAvatar, ProfileAvatarGroup, ProfileAvatarRegistry, ProfileBanner,
    ProfileBannerGroup, ProfileBannerRegistry, ProfilePackSyncService,
};
pub use scheduler::{PluginScheduleDue, PluginScheduleStatus, PluginScheduler};
pub use settings::PluginSettingsService;
pub use ui::{
    PluginNativeCursorProfile, PluginSettingsSchema, PluginUiRegistry, PluginUiSlot, PluginUiStyle,
    PluginUiView,
};

use crate::infra::{profiles::ProfileManager, CosmeticsManager, LibraryManager, SourceManager};

/// Conjunto de servicos injetados no runtime Lua para resolver as APIs
/// `waluna.ui.*`, `waluna.player.*` e `waluna.discord.*`.
#[derive(Clone, Default)]
pub struct PluginRuntimeServices {
    pub events: Option<PluginEventBus>,
    pub discord_rpc: Option<Arc<DiscordRpcService>>,
    pub player_state: Option<PlayerStateProvider>,
    pub profiles: Option<ProfileManager>,
    pub profile_avatars: Option<ProfileAvatarRegistry>,
    pub profile_banners: Option<ProfileBannerRegistry>,
    pub cosmetics: Option<CosmeticsManager>,
    pub library: Option<LibraryManager>,
    pub sources: Option<SourceManager>,
    pub settings: Option<PluginSettingsService>,
    pub ui_registry: Option<PluginUiRegistry>,
    pub scheduler: Option<PluginScheduler>,
    pub plugin_db: Option<PluginDbManager>,
}

impl PluginRuntimeServices {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with_events(mut self, events: PluginEventBus) -> Self {
        self.events = Some(events);
        self
    }

    pub fn with_discord(mut self, discord: Arc<DiscordRpcService>) -> Self {
        self.discord_rpc = Some(discord);
        self
    }

    pub fn with_player_state(mut self, player_state: PlayerStateProvider) -> Self {
        self.player_state = Some(player_state);
        self
    }

    pub fn with_profiles(mut self, profiles: ProfileManager) -> Self {
        self.profiles = Some(profiles);
        self
    }

    pub fn with_profile_avatars(mut self, profile_avatars: ProfileAvatarRegistry) -> Self {
        self.profile_avatars = Some(profile_avatars);
        self
    }

    pub fn with_profile_banners(mut self, profile_banners: ProfileBannerRegistry) -> Self {
        self.profile_banners = Some(profile_banners);
        self
    }

    pub fn with_cosmetics(mut self, cosmetics: CosmeticsManager) -> Self {
        self.cosmetics = Some(cosmetics);
        self
    }

    pub fn with_library(mut self, library: LibraryManager) -> Self {
        self.library = Some(library);
        self
    }

    pub fn with_sources(mut self, sources: SourceManager) -> Self {
        self.sources = Some(sources);
        self
    }

    pub fn with_settings(mut self, settings: PluginSettingsService) -> Self {
        self.settings = Some(settings);
        self
    }

    pub fn with_ui_registry(mut self, ui_registry: PluginUiRegistry) -> Self {
        self.ui_registry = Some(ui_registry);
        self
    }

    pub fn with_scheduler(mut self, scheduler: PluginScheduler) -> Self {
        self.scheduler = Some(scheduler);
        self
    }

    pub fn with_plugin_db(mut self, plugin_db: PluginDbManager) -> Self {
        self.plugin_db = Some(plugin_db);
        self
    }
}
