//! Provedor de estado atual do player e comandos realtime para o frontend.
//!
//! O backend não mantém estado do player diretamente — o player roda no
//! frontend. Este provider é atualizado via `POST /plugins/context/update`
//! e consumido por `waluna.player.get_state`, `waluna.anime.get_current`, etc.
//!
//! Também emite comandos de playback via WebSocket para o frontend.

use std::sync::{
    atomic::{AtomicU64, Ordering},
    Arc, RwLock,
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// Snapshot completo do contexto do player/página enviado pelo frontend.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerContextSnapshot {
    #[serde(default)]
    pub playback: Value,
    #[serde(default)]
    pub anime: Value,
    #[serde(default)]
    pub episode: Value,
    #[serde(default)]
    pub stream: Value,
    #[serde(default)]
    pub page: Value,
}

/// Comando emitido por um plugin para controlar o player no frontend.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginCommand {
    pub id: u64,
    pub plugin_id: String,
    pub command: String,
    #[serde(default)]
    pub payload: Value,
}

#[derive(Clone)]
pub struct PlayerStateProvider {
    snapshot: Arc<RwLock<PlayerContextSnapshot>>,
    cmd_counter: Arc<AtomicU64>,
}

impl Default for PlayerStateProvider {
    fn default() -> Self {
        Self {
            snapshot: Arc::new(RwLock::new(PlayerContextSnapshot::default())),
            cmd_counter: Arc::new(AtomicU64::new(0)),
        }
    }
}

impl PlayerStateProvider {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_snapshot(&self, value: Value) {
        if let Ok(parsed) = serde_json::from_value::<PlayerContextSnapshot>(value.clone()) {
            if let Ok(mut state) = self.snapshot.write() {
                *state = parsed;
            }
        } else {
            // Fallback: trata como playback-only para compatibilidade
            if let Ok(mut state) = self.snapshot.write() {
                state.playback = value;
            }
        }
    }

    pub fn update_playback(&self, playback: Value) {
        if let Ok(mut state) = self.snapshot.write() {
            state.playback = playback;
        }
    }

    pub fn update_anime(&self, anime: Value) {
        if let Ok(mut state) = self.snapshot.write() {
            state.anime = anime;
        }
    }

    pub fn update_episode(&self, episode: Value) {
        if let Ok(mut state) = self.snapshot.write() {
            state.episode = episode;
        }
    }

    pub fn update_stream(&self, stream: Value) {
        if let Ok(mut state) = self.snapshot.write() {
            state.stream = stream;
        }
    }

    pub fn update_page(&self, page: Value) {
        if let Ok(mut state) = self.snapshot.write() {
            state.page = page;
        }
    }

    pub fn snapshot(&self) -> Value {
        self.snapshot
            .read()
            .map(|s| serde_json::to_value(&*s).unwrap_or(Value::Null))
            .unwrap_or(Value::Null)
    }

    pub fn playback(&self) -> Value {
        self.snapshot
            .read()
            .map(|s| s.playback.clone())
            .unwrap_or(Value::Null)
    }

    pub fn anime(&self) -> Value {
        self.snapshot
            .read()
            .map(|s| s.anime.clone())
            .unwrap_or(Value::Null)
    }

    pub fn episode(&self) -> Value {
        self.snapshot
            .read()
            .map(|s| s.episode.clone())
            .unwrap_or(Value::Null)
    }

    pub fn stream(&self) -> Value {
        self.snapshot
            .read()
            .map(|s| s.stream.clone())
            .unwrap_or(Value::Null)
    }

    pub fn page(&self) -> Value {
        self.snapshot
            .read()
            .map(|s| s.page.clone())
            .unwrap_or(Value::Null)
    }

    /// Mescla snapshot global com fragmentos vindos do `PluginContext` do
    /// hook em execução.
    pub fn snapshot_with_ctx(
        &self,
        player: Option<&Value>,
        anime: Option<&Value>,
        episode: Option<&Value>,
        stream: Option<&Value>,
    ) -> Value {
        let snap = self.snapshot.read().map(|s| s.clone()).unwrap_or_default();

        let playback = player.cloned().unwrap_or_else(|| snap.playback.clone());
        let anime_val = anime.cloned().unwrap_or_else(|| snap.anime.clone());
        let episode_val = episode.cloned().unwrap_or_else(|| snap.episode.clone());
        let stream_val = stream.cloned().unwrap_or_else(|| snap.stream.clone());

        let available = !playback.is_null()
            || !anime_val.is_null()
            || !episode_val.is_null()
            || !stream_val.is_null();

        json!({
            "available": available,
            "player": playback,
            "anime": anime_val,
            "episode": episode_val,
            "stream": stream_val,
            "page": snap.page,
        })
    }

    /// Emite um comando para o frontend consumir via WebSocket.
    pub fn push_command(&self, plugin_id: String, command: String, payload: Value) -> u64 {
        let id = self.cmd_counter.fetch_add(1, Ordering::Relaxed) + 1;
        let cmd = PluginCommand {
            id,
            plugin_id,
            command,
            payload,
        };
        let ws_payload = serde_json::to_value(&cmd).unwrap_or(Value::Null);
        crate::api::handlers::ws::socket_hub().emit("plugin.command", None, ws_payload);
        id
    }
}
