use std::collections::HashSet;

#[derive(Debug, Clone, Default)]
pub struct PermissionSet {
    granted: HashSet<String>,
}

impl PermissionSet {
    pub fn new(values: impl IntoIterator<Item = String>) -> Self {
        Self {
            granted: values.into_iter().collect(),
        }
    }

    pub fn allows(&self, permission: &str) -> bool {
        self.granted.contains(permission)
    }

    pub fn allows_any(&self, permissions: &[&str]) -> bool {
        permissions.iter().any(|permission| self.allows(permission))
    }

    pub fn require(&self, permission: &str) -> Result<(), String> {
        if self.allows(permission) {
            Ok(())
        } else {
            Err(format!("missing plugin permission '{}'", permission))
        }
    }
}

pub fn permission_for_api(module: &str, method: &str) -> Option<&'static str> {
    match (module, method) {
        ("log", _) => Some("log:write"),
        ("time", "now") => Some("time:read"),
        ("storage", "get") => Some("storage:read"),
        ("storage", "set") => Some("storage:write"),
        ("context", "snapshot") => Some("context:read"),
        ("player", "get_state") => Some("player:read"),
        ("player", "get_tracks") => Some("player:read"),
        (
            "player",
            "play" | "pause" | "seek" | "set_volume" | "set_speed" | "next_episode"
            | "previous_episode" | "set_subtitle_track" | "set_audio_track",
        ) => Some("player:control"),
        ("anime", "get_current") => Some("anime:read"),
        ("episode", "get_current") => Some("episode:read"),
        ("stream", "get_current") => Some("stream:read"),
        ("page", "get_current") => Some("page:read"),
        (
            "profiles",
            "list" | "get_active" | "list_avatar_groups" | "list_banner_groups",
        ) => Some("profiles:read"),
        ("profiles", "create" | "update" | "activate" | "delete") => Some("profiles:write"),
        (
            "profiles",
            "register_avatar_manifest" | "register_avatar_pack" | "register_avatar_groups",
        ) => Some("profiles:avatars"),
        (
            "profiles",
            "register_banner_manifest" | "register_banner_pack" | "register_banner_groups",
        ) => Some("profiles:banners"),
        (
            "profiles",
            "register_decoration_manifest"
            | "register_decoration_pack"
            | "register_decoration_url",
        ) => Some("profiles:decorations"),
        (
            "library",
            "snapshot" | "list" | "continue_watching" | "history" | "favorites" | "planned" | "get",
        ) => Some("library:read"),
        ("library", _) => Some("library:write"),
        ("sources", "reload" | "enable" | "disable") => Some("sources:write"),
        ("sources", _) => Some("sources:read"),
        ("downloads", "list" | "status") => Some("downloads:read"),
        ("downloads", _) => Some("downloads:control"),
        ("settings", "get" | "all") => Some("settings:read"),
        ("settings", _) => Some("settings:write"),
        ("navigation", _) => Some("navigation:control"),
        ("assets", "write" | "write_base64" | "write_bytes" | "write_json") => Some("assets:write"),
        ("assets", _) => Some("assets:read"),
        ("schedule", "status") => Some("schedule:read"),
        ("schedule", _) => Some("schedule:write"),
        ("torrent", _) => Some("torrent:read"),
        ("subtitles", _) => Some("subtitles:read"),
        ("discord", _) => Some("discord:rpc"),
        ("rooms", _) => Some("rooms:sync"),
        ("ui", "toast" | "notify" | "clear_notifications") => Some("ui:toast"),
        ("ui", "navigate") => Some("navigation:control"),
        ("ui", "emit") => Some("ui:event"),
        ("ui", "open_modal" | "close_modal") => Some("ui:modal"),
        ("ui", "register_theme") => Some("ui:theme"),
        ("ui", "set_style" | "clear_style") => Some("ui:style"),
        ("ui", "set_native_cursors" | "clear_native_cursors") => Some("ui:cursor"),
        ("ui", "register_settings" | "get_settings") => Some("ui:settings"),
        ("ui", "mount_view" | "unmount_view") => Some("ui:view"),
        (
            "ui",
            "add_button" | "add_sidebar_item" | "add_player_button" | "add_anime_action"
            | "add_anime_tab" | "add_episode_tab" | "add_anime_context_item"
            | "add_episode_context_item" | "add_command" | "update_slot" | "remove_slot"
            | "set_state" | "get_state" | "set_badge",
        ) => Some("ui:slot"),
        ("skip", "get_segments" | "list") => Some("skip:read"),
        ("skip", _) => Some("skip:write"),
        ("db", "query") => Some("db:read"),
        ("db", _) => Some("db:write"),
        ("fs", "read_text" | "list_dir" | "exists") => Some("fs:read"),
        ("fs", "write_text") => Some("fs:write"),
        ("ids", _) => Some("ids:resolve"),
        ("http", _) => Some("http:request"),
        _ => None,
    }
}
