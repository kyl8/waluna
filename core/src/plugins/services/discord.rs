//! Wrapper sobre `discord-rich-presence` (IPC local com Discord Desktop).
//!
//! Importante: serenity (sugerido pelo usuario) e uma framework de Discord
//! BOTS (gateway/HTTP API com bot token). Para Rich Presence personalizado
//! no perfil do usuario o protocolo e IPC local com o app Discord Desktop.
//! Por isso usamos `discord-rich-presence`.
//!
//! O servico e cross-platform. Nao crasha o core caso o Discord Desktop
//! esteja fechado: retorna erro string para o plugin Lua.

use std::sync::Mutex;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
use discord_rich_presence::{
    activity::{
        Activity, ActivityType, Assets, Button, Party, Secrets, StatusDisplayType, Timestamps,
    },
    DiscordIpc, DiscordIpcClient,
};
use serde::{Deserialize, Serialize};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use tracing::{debug, warn};

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordActivityButtonInput {
    pub label: String,
    pub url: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordActivityInput {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub activity_type: Option<String>,
    #[serde(default)]
    pub status_display_type: Option<String>,
    #[serde(default)]
    pub details: Option<String>,
    #[serde(default)]
    pub details_url: Option<String>,
    #[serde(default)]
    pub state: Option<String>,
    #[serde(default)]
    pub state_url: Option<String>,
    #[serde(default)]
    pub large_image_key: Option<String>,
    #[serde(default)]
    pub large_image_text: Option<String>,
    #[serde(default)]
    pub large_image_url: Option<String>,
    #[serde(default)]
    pub small_image_key: Option<String>,
    #[serde(default)]
    pub small_image_text: Option<String>,
    #[serde(default)]
    pub small_image_url: Option<String>,
    #[serde(default)]
    pub start_timestamp: Option<i64>,
    #[serde(default)]
    pub end_timestamp: Option<i64>,
    #[serde(default)]
    pub party_id: Option<String>,
    #[serde(default)]
    pub party_current_size: Option<i32>,
    #[serde(default)]
    pub party_max_size: Option<i32>,
    #[serde(default)]
    pub join_secret: Option<String>,
    #[serde(default)]
    pub spectate_secret: Option<String>,
    #[serde(default)]
    pub match_secret: Option<String>,
    #[serde(default)]
    pub buttons: Vec<DiscordActivityButtonInput>,
}

pub struct DiscordRpcService {
    /// `None` significa "Discord App ID nao configurado" -> servico retorna
    /// erro ao plugin avisando para configurar `WALUNA_DISCORD_APP_ID`.
    app_id: Option<String>,
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    state: Mutex<DiscordRpcState>,
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
struct DiscordRpcState {
    client: Option<DiscordIpcClient>,
    connected: bool,
    last_activity_signature: Option<String>,
}

#[cfg(any(target_os = "android", target_os = "ios"))]
impl DiscordRpcService {
    pub fn new(app_id: Option<String>) -> Self {
        Self { app_id }
    }

    pub fn app_id(&self) -> Option<&str> {
        self.app_id.as_deref()
    }

    pub fn connect(&self) -> Result<(), String> {
        Ok(())
    }

    pub fn set_activity(&self, _input: DiscordActivityInput) -> Result<(), String> {
        Ok(())
    }

    pub fn clear_activity(&self) -> Result<(), String> {
        Ok(())
    }

    pub fn clear_and_disconnect(&self) -> Result<(), String> {
        Ok(())
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
impl DiscordRpcService {
    pub fn new(app_id: Option<String>) -> Self {
        Self {
            app_id,
            state: Mutex::new(DiscordRpcState {
                client: None,
                connected: false,
                last_activity_signature: None,
            }),
        }
    }

    pub fn app_id(&self) -> Option<&str> {
        self.app_id.as_deref()
    }

    /// Conecta (ou reconecta) com Discord Desktop. Retorna erro string
    /// caso Discord nao esteja aberto ou o IPC esteja inacessivel.
    pub fn connect(&self) -> Result<(), String> {
        let app_id = self.app_id.as_deref().ok_or_else(|| {
            "Discord App ID nao configurado (defina WALUNA_DISCORD_APP_ID)".to_string()
        })?;

        let mut state = self
            .state
            .lock()
            .map_err(|err| format!("discord rpc lock poisoned: {}", err))?;

        if state.connected && state.client.is_some() {
            return Ok(());
        }

        let mut client = DiscordIpcClient::new(app_id);
        client
            .connect()
            .map_err(|err| format!("discord ipc connect failed: {}", err))?;

        state.client = Some(client);
        state.connected = true;
        debug!("Discord RPC conectado");
        Ok(())
    }

    pub fn set_activity(&self, input: DiscordActivityInput) -> Result<(), String> {
        let signature = activity_signature(&input);

        {
            let state = self
                .state
                .lock()
                .map_err(|err| format!("discord rpc lock poisoned: {}", err))?;
            if state.connected
                && state.client.is_some()
                && state.last_activity_signature.as_deref() == Some(signature.as_str())
            {
                return Ok(());
            }
        }

        // Garantir conexao (lazy connect). Se falhar, o plugin recebe erro claro.
        self.connect()?;

        let mut state = self
            .state
            .lock()
            .map_err(|err| format!("discord rpc lock poisoned: {}", err))?;
        if state.connected
            && state.client.is_some()
            && state.last_activity_signature.as_deref() == Some(signature.as_str())
        {
            return Ok(());
        }
        let client = state
            .client
            .as_mut()
            .ok_or_else(|| "discord rpc not connected".to_string())?;

        let activity = build_activity(&input);

        match client.set_activity(activity) {
            Ok(_) => {
                state.last_activity_signature = Some(signature);
                Ok(())
            }
            Err(first_err) => {
                // Se o IPC caiu (ex.: Discord reiniciado), reconecta uma vez imediatamente
                // antes de desistir e entrar em backoff no plugin Lua.
                if let Some(mut stale) = state.client.take() {
                    let _ = stale.close();
                }
                state.connected = false;
                state.last_activity_signature = None;
                drop(state);

                if self.connect().is_ok() {
                    if let Ok(mut retry_state) = self.state.lock() {
                        if let Some(retry_client) = retry_state.client.as_mut() {
                            if retry_client.set_activity(build_activity(&input)).is_ok() {
                                retry_state.last_activity_signature = Some(signature);
                                return Ok(());
                            }
                            if let Some(mut stale) = retry_state.client.take() {
                                let _ = stale.close();
                            }
                            retry_state.connected = false;
                            retry_state.last_activity_signature = None;
                        }
                    }
                }

                warn!(
                    ?first_err,
                    "discord set_activity falhou mesmo apos reconexao"
                );
                Err(format!("discord set_activity failed: {}", first_err))
            }
        }
    }

    pub fn clear_activity(&self) -> Result<(), String> {
        {
            let mut state = self
                .state
                .lock()
                .map_err(|err| format!("discord rpc lock poisoned: {}", err))?;
            if self.app_id.is_none() || !state.connected || state.client.is_none() {
                state.client = None;
                state.connected = false;
                state.last_activity_signature = None;
                return Ok(());
            }
        }

        self.connect()?;

        let mut state = self
            .state
            .lock()
            .map_err(|err| format!("discord rpc lock poisoned: {}", err))?;
        let Some(client) = state.client.as_mut() else {
            state.connected = false;
            state.last_activity_signature = None;
            return Ok(());
        };
        match client.clear_activity() {
            Ok(_) => {
                state.last_activity_signature = None;
                Ok(())
            }
            Err(err) => {
                state.connected = false;
                state.client = None;
                state.last_activity_signature = None;
                warn!(
                    ?err,
                    "discord clear_activity falhou; reconexao sera tentada"
                );
                Err(format!("discord clear_activity failed: {}", err))
            }
        }
    }

    pub fn clear_and_disconnect(&self) -> Result<(), String> {
        let clear_result = self.clear_activity();
        let mut state = self
            .state
            .lock()
            .map_err(|err| format!("discord rpc lock poisoned: {}", err))?;
        if let Some(mut client) = state.client.take() {
            let _ = client.close();
        }
        state.connected = false;
        state.last_activity_signature = None;
        clear_result
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
const DISCORD_TEXT_LIMIT: usize = 128;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
const DISCORD_ASSET_LIMIT: usize = 512;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
const DISCORD_BUTTON_LABEL_LIMIT: usize = 32;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
const DISCORD_URL_LIMIT: usize = 512;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
use desktop_ipc_helpers::{activity_signature, build_activity};

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod desktop_ipc_helpers {
    use super::*;

    pub(super) fn build_activity(input: &DiscordActivityInput) -> Activity<'_> {
    let mut activity = Activity::new();
    if let Some(name) = clean_text(input.name.as_deref(), DISCORD_TEXT_LIMIT) {
        activity = activity.name(name);
    }
    if let Some(activity_type) = input.activity_type.as_deref().and_then(parse_activity_type) {
        activity = activity.activity_type(activity_type);
    }
    if let Some(display_type) = input
        .status_display_type
        .as_deref()
        .and_then(parse_status_display_type)
    {
        activity = activity.status_display_type(display_type);
    }
    if let Some(details) = clean_text(input.details.as_deref(), DISCORD_TEXT_LIMIT) {
        activity = activity.details(details);
    }
    if let Some(details_url) = clean_http_url(input.details_url.as_deref()) {
        activity = activity.details_url(details_url);
    }
    if let Some(s) = clean_text(input.state.as_deref(), DISCORD_TEXT_LIMIT) {
        activity = activity.state(s);
    }
    if let Some(state_url) = clean_http_url(input.state_url.as_deref()) {
        activity = activity.state_url(state_url);
    }
    let start_timestamp = input.start_timestamp.and_then(normalize_unix_seconds);
    let end_timestamp = input
        .end_timestamp
        .and_then(normalize_unix_seconds)
        .filter(|end| start_timestamp.map_or(true, |start| *end > start));
    if start_timestamp.is_some() || end_timestamp.is_some() {
        let mut ts = Timestamps::new();
        if let Some(start) = start_timestamp {
            ts = ts.start(start);
        }
        if let Some(end) = end_timestamp {
            ts = ts.end(end);
        }
        activity = activity.timestamps(ts);
    }
    if input.large_image_key.is_some()
        || input.large_image_text.is_some()
        || input.large_image_url.is_some()
        || input.small_image_key.is_some()
        || input.small_image_text.is_some()
        || input.small_image_url.is_some()
    {
        let mut assets = Assets::new();
        let mut has_assets = false;
        if let Some(value) = clean_text(input.large_image_key.as_deref(), DISCORD_ASSET_LIMIT) {
            assets = assets.large_image(value);
            has_assets = true;
        }
        if let Some(value) = clean_text(input.large_image_text.as_deref(), DISCORD_TEXT_LIMIT) {
            assets = assets.large_text(value);
            has_assets = true;
        }
        if let Some(value) = clean_http_url(input.large_image_url.as_deref()) {
            assets = assets.large_url(value);
            has_assets = true;
        }
        if let Some(value) = clean_text(input.small_image_key.as_deref(), DISCORD_ASSET_LIMIT) {
            assets = assets.small_image(value);
            has_assets = true;
        }
        if let Some(value) = clean_text(input.small_image_text.as_deref(), DISCORD_TEXT_LIMIT) {
            assets = assets.small_text(value);
            has_assets = true;
        }
        if let Some(value) = clean_http_url(input.small_image_url.as_deref()) {
            assets = assets.small_url(value);
            has_assets = true;
        }
        if has_assets {
            activity = activity.assets(assets);
        }
    }

    if input.party_id.is_some()
        || input.party_current_size.is_some()
        || input.party_max_size.is_some()
    {
        let mut party = Party::new();
        let mut has_party = false;
        if let Some(value) = clean_text(input.party_id.as_deref(), DISCORD_TEXT_LIMIT) {
            party = party.id(value);
            has_party = true;
        }
        if let Some(current) = input.party_current_size.filter(|value| *value > 0) {
            let max = input
                .party_max_size
                .filter(|value| *value > 0)
                .unwrap_or(current)
                .max(current);
            party = party.size([current, max]);
            has_party = true;
        }
        if has_party {
            activity = activity.party(party);
        }
    }

    if input.join_secret.is_some()
        || input.spectate_secret.is_some()
        || input.match_secret.is_some()
    {
        let mut secrets = Secrets::new();
        let mut has_secrets = false;
        if let Some(value) = clean_text(input.join_secret.as_deref(), DISCORD_TEXT_LIMIT) {
            secrets = secrets.join(value);
            has_secrets = true;
        }
        if let Some(value) = clean_text(input.spectate_secret.as_deref(), DISCORD_TEXT_LIMIT) {
            secrets = secrets.spectate(value);
            has_secrets = true;
        }
        if let Some(value) = clean_text(input.match_secret.as_deref(), DISCORD_TEXT_LIMIT) {
            secrets = secrets.r#match(value);
            has_secrets = true;
        }
        if has_secrets {
            activity = activity.secrets(secrets);
        }
    }

    if !input.buttons.is_empty() {
        let mut valid_buttons: Vec<Button> = Vec::new();
        for btn in input.buttons.iter().take(2) {
            let label = clean_text(Some(btn.label.as_str()), DISCORD_BUTTON_LABEL_LIMIT);
            let url = clean_http_url(Some(btn.url.as_str()));
            let (Some(label), Some(url)) = (label, url) else {
                warn!(label = %btn.label, "discord button ignored: empty label or url");
                continue;
            };
            valid_buttons.push(Button::new(label, url));
        }
        if !valid_buttons.is_empty() {
            activity = activity.buttons(valid_buttons);
        }
    }

    activity
}

fn normalize_unix_seconds(value: i64) -> Option<i64> {
    if value <= 0 {
        return None;
    }
    if value >= 1_000_000_000_000 {
        Some(value / 1000)
    } else {
        Some(value)
    }
}

fn clean_text(value: Option<&str>, limit: usize) -> Option<String> {
    let trimmed = value?.trim();
    if trimmed.is_empty() {
        return None;
    }
    Some(trimmed.chars().take(limit).collect())
}

fn clean_http_url(value: Option<&str>) -> Option<String> {
    let trimmed = value?.trim();
    if trimmed.is_empty() || trimmed.len() > DISCORD_URL_LIMIT {
        return None;
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        Some(trimmed.to_string())
    } else {
        None
    }
}

fn parse_activity_type(value: &str) -> Option<ActivityType> {
    match value.trim().to_ascii_lowercase().as_str() {
        "playing" | "play" | "game" | "0" => Some(ActivityType::Playing),
        "listening" | "listen" | "music" | "2" => Some(ActivityType::Listening),
        "watching" | "watch" | "anime" | "3" => Some(ActivityType::Watching),
        "competing" | "compete" | "5" => Some(ActivityType::Competing),
        _ => None,
    }
}

fn parse_status_display_type(value: &str) -> Option<StatusDisplayType> {
    match value.trim().to_ascii_lowercase().as_str() {
        "name" | "0" => Some(StatusDisplayType::Name),
        "state" | "1" => Some(StatusDisplayType::State),
        "details" | "detail" | "2" => Some(StatusDisplayType::Details),
        _ => None,
    }
}

pub(super) fn activity_signature(input: &DiscordActivityInput) -> String {
    serde_json::to_string(input).unwrap_or_else(|_| format!("{:?}", input))
}

impl Drop for DiscordRpcService {
    fn drop(&mut self) {
        if let Ok(mut state) = self.state.lock() {
            if let Some(mut client) = state.client.take() {
                let _ = client.close();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base_input() -> DiscordActivityInput {
        DiscordActivityInput {
            name: Some("Waluna".to_string()),
            activity_type: Some("watching".to_string()),
            status_display_type: Some("details".to_string()),
            details: Some("Sousou no Frieren".to_string()),
            details_url: None,
            state: Some("Ep. 1".to_string()),
            state_url: None,
            large_image_key: None,
            large_image_text: None,
            large_image_url: None,
            small_image_key: None,
            small_image_text: None,
            small_image_url: None,
            start_timestamp: None,
            end_timestamp: None,
            party_id: None,
            party_current_size: None,
            party_max_size: None,
            join_secret: None,
            spectate_secret: None,
            match_secret: None,
            buttons: Vec::new(),
        }
    }

    #[test]
    fn normalizes_timestamps_to_unix_seconds() {
        let mut secs_input = base_input();
        secs_input.start_timestamp = Some(1_765_100_000);
        secs_input.end_timestamp = Some(1_765_101_440);
        let serialized = serde_json::to_value(build_activity(&secs_input)).unwrap();
        assert_eq!(serialized["timestamps"]["start"], 1_765_100_000);
        assert_eq!(serialized["timestamps"]["end"], 1_765_101_440);

        let mut ms_input = base_input();
        ms_input.start_timestamp = Some(1_765_100_000_999);
        ms_input.end_timestamp = Some(1_765_101_440_500);
        let serialized_ms = serde_json::to_value(build_activity(&ms_input)).unwrap();
        assert_eq!(serialized_ms["timestamps"]["start"], 1_765_100_000);
        assert_eq!(serialized_ms["timestamps"]["end"], 1_765_101_440);

        let mut non_positive = base_input();
        non_positive.start_timestamp = Some(0);
        non_positive.end_timestamp = Some(-50);
        let serialized_zero = serde_json::to_value(build_activity(&non_positive)).unwrap();
        assert!(serialized_zero.get("timestamps").is_none());

        let mut inverted = base_input();
        inverted.start_timestamp = Some(1_765_100_500);
        inverted.end_timestamp = Some(1_765_100_500);
        let serialized_inv = serde_json::to_value(build_activity(&inverted)).unwrap();
        assert_eq!(serialized_inv["timestamps"]["start"], 1_765_100_500);
        assert!(serialized_inv["timestamps"].get("end").is_none());
    }

    #[test]
    fn clear_activity_is_noop_when_disconnected() {
        let service = DiscordRpcService::new(Some("123456789012345678".to_string()));
        assert!(service.clear_activity().is_ok());
    }
}
}
