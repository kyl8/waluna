//! Provedor de estado atual do player e comandos realtime para o frontend.

use std::collections::HashMap;
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Arc, RwLock,
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkipSegment {
    pub start: f64,
    pub end: f64,
    #[serde(default = "default_skip_kind")]
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default)]
    pub plugin_id: String,
}

fn default_skip_kind() -> String {
    "op".to_string()
}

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
    skip_segments_by_plugin: Arc<RwLock<HashMap<String, Vec<SkipSegment>>>>,
    cmd_counter: Arc<AtomicU64>,
}

impl Default for PlayerStateProvider {
    fn default() -> Self {
        Self {
            snapshot: Arc::new(RwLock::new(PlayerContextSnapshot::default())),
            skip_segments_by_plugin: Arc::new(RwLock::new(HashMap::new())),
            cmd_counter: Arc::new(AtomicU64::new(0)),
        }
    }
}

impl PlayerStateProvider {
    pub fn new() -> Self {
        Self::default()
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

    pub fn set_skip_segments(&self, plugin_id: &str, mut segments: Vec<SkipSegment>) {
        for seg in &mut segments {
            seg.plugin_id = plugin_id.to_string();
        }
        segments.retain(|seg| seg.start.is_finite() && seg.end.is_finite() && seg.end > seg.start);
        let all = if let Ok(mut map) = self.skip_segments_by_plugin.write() {
            map.insert(plugin_id.to_string(), segments);
            flatten_skip_segments(&map)
        } else {
            return;
        };
        crate::api::handlers::ws::socket_hub().emit(
            "player.skip_segments",
            None,
            json!({ "pluginId": plugin_id, "segments": all }),
        );
    }

    pub fn clear_skip_segments(&self, plugin_id: &str) {
        let all = if let Ok(mut map) = self.skip_segments_by_plugin.write() {
            if map.remove(plugin_id).is_none() {
                return;
            }
            flatten_skip_segments(&map)
        } else {
            return;
        };
        crate::api::handlers::ws::socket_hub().emit(
            "player.skip_segments",
            None,
            json!({ "pluginId": plugin_id, "segments": all }),
        );
    }

    pub fn list_skip_segments(&self) -> Vec<SkipSegment> {
        self.skip_segments_by_plugin
            .read()
            .map(|map| flatten_skip_segments(&map))
            .unwrap_or_default()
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
            "skipSegments": self.list_skip_segments(),
        })
    }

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

fn flatten_skip_segments(map: &HashMap<String, Vec<SkipSegment>>) -> Vec<SkipSegment> {
    let mut keys: Vec<_> = map.keys().cloned().collect();
    keys.sort();
    let mut out = Vec::new();
    for key in keys {
        if let Some(items) = map.get(&key) {
            out.extend(items.iter().cloned());
        }
    }
    out.sort_by(|a, b| a.start.partial_cmp(&b.start).unwrap_or(std::cmp::Ordering::Equal));
    out
}
