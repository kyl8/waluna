//! Bus de eventos emitidos por plugins (ex: `ui.toast`, `ui.event`).
//!
//! Modelo simples: cada `publish` adiciona o evento a um ring buffer
//! protegido por `RwLock` e publica o mesmo evento no WebSocket local.
//!
//! Capacidade do buffer e tamanho maximo de payload sao configuraveis em
//! `PluginConfig` (ver `plugins/config.rs`).

use std::{
    collections::VecDeque,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, RwLock,
    },
};

use serde::Serialize;
use serde_json::Value;

use crate::plugins::config::PluginConfig;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginEvent {
    pub id: u64,
    pub created_at: i64,
    /// `ui.toast` ou `ui.event`.
    #[serde(rename = "type")]
    pub kind: String,
    pub plugin_id: String,
    /// Apenas para `ui.event`: nome do evento custom.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub event: Option<String>,
    pub payload: Value,
}

#[derive(Clone)]
pub struct PluginEventBus {
    inner: Arc<EventBusInner>,
}

struct EventBusInner {
    next_id: AtomicU64,
    buffer: RwLock<VecDeque<PluginEvent>>,
    capacity: usize,
    max_payload_bytes: usize,
}

impl Default for PluginEventBus {
    fn default() -> Self {
        Self::from_config(&PluginConfig::default())
    }
}

impl PluginEventBus {
    pub fn from_config(cfg: &PluginConfig) -> Self {
        Self::with_limits(cfg.event_buffer_capacity, cfg.event_payload_max_bytes)
    }

    pub fn with_limits(capacity: usize, max_payload_bytes: usize) -> Self {
        let capacity = capacity.max(8);
        Self {
            inner: Arc::new(EventBusInner {
                next_id: AtomicU64::new(1),
                buffer: RwLock::new(VecDeque::with_capacity(capacity)),
                capacity,
                max_payload_bytes: max_payload_bytes.max(256),
            }),
        }
    }

    /// Limite (em bytes) de payload aceito por `publish`. Use no Lua API
    /// para rejeitar payloads abusivos antes de serializar.
    pub fn max_payload_bytes(&self) -> usize {
        self.inner.max_payload_bytes
    }

    /// Capacidade atual do ring buffer.
    pub fn capacity(&self) -> usize {
        self.inner.capacity
    }

    /// Registra um evento. `payload` e `event` podem ser opcionais.
    /// Retorna o evento gerado (com id e timestamp) para conveniencia
    /// do chamador (Lua ou test-hook).
    pub fn publish(
        &self,
        kind: impl Into<String>,
        plugin_id: impl Into<String>,
        event: Option<String>,
        payload: Value,
    ) -> PluginEvent {
        let id = self.inner.next_id.fetch_add(1, Ordering::Relaxed);
        let event = PluginEvent {
            id,
            created_at: chrono::Utc::now().timestamp(),
            kind: kind.into(),
            plugin_id: plugin_id.into(),
            event,
            payload,
        };

        if let Ok(mut buffer) = self.inner.buffer.write() {
            if buffer.len() >= self.inner.capacity {
                buffer.pop_front();
            }
            buffer.push_back(event.clone());
        }

        crate::api::handlers::ws::socket_hub().emit(
            "plugin.event",
            None,
            serde_json::to_value(&event).unwrap_or(Value::Null),
        );

        event
    }

    /// Retorna eventos cujo `id` seja maior que `since`. Limitado a `limit`.
    /// Usado por testes e inspeção interna.
    pub fn snapshot_since(&self, since: u64, limit: usize) -> Vec<PluginEvent> {
        let buffer = match self.inner.buffer.read() {
            Ok(buffer) => buffer,
            Err(_) => return Vec::new(),
        };
        buffer
            .iter()
            .filter(|event| event.id > since)
            .take(limit)
            .cloned()
            .collect()
    }

    /// Cursor atual (maior id ja emitido). Usado pelo frontend para
    /// inicializar `since` na primeira chamada.
    pub fn current_cursor(&self) -> u64 {
        self.inner.next_id.load(Ordering::Relaxed).saturating_sub(1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn publish_and_snapshot() {
        let bus = PluginEventBus::with_limits(8, 1024);
        let a = bus.publish("ui.toast", "pid", None, json!({ "message": "hi" }));
        let b = bus.publish(
            "ui.event",
            "pid",
            Some("my-event".to_string()),
            json!({ "value": 1 }),
        );

        let events = bus.snapshot_since(0, 100);
        assert_eq!(events.len(), 2);
        assert_eq!(events[0].id, a.id);
        assert_eq!(events[1].id, b.id);

        let after = bus.snapshot_since(a.id, 100);
        assert_eq!(after.len(), 1);
        assert_eq!(after[0].id, b.id);
    }

    #[test]
    fn ring_buffer_drops_oldest() {
        let cap = 8;
        let bus = PluginEventBus::with_limits(cap, 1024);
        let total = cap * 2;
        for i in 0..total {
            bus.publish("ui.toast", "pid", None, json!({ "i": i }));
        }
        let events = bus.snapshot_since(0, total);
        assert!(events.len() <= cap);
        // Oldest should be dropped: ids no buffer devem ser > total - cap.
        let cutoff = (total - cap) as u64;
        assert!(events.iter().all(|e| e.id > cutoff));
    }

    #[test]
    fn config_drives_limits() {
        let cfg = PluginConfig {
            event_buffer_capacity: 32,
            event_payload_max_bytes: 2048,
            ..PluginConfig::default()
        };
        let bus = PluginEventBus::from_config(&cfg);
        assert_eq!(bus.capacity(), 32);
        assert_eq!(bus.max_payload_bytes(), 2048);
    }
}
