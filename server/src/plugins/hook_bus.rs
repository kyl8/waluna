use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::broadcast;

use super::context::PluginContext;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HookEvent {
    pub hook: String,
    pub ctx: PluginContext,
    #[serde(default)]
    pub payload: Value,
}

#[derive(Clone)]
pub struct HookBus {
    tx: Arc<broadcast::Sender<HookEvent>>,
}

impl HookBus {
    pub fn new(capacity: usize) -> Self {
        let (tx, _) = broadcast::channel(capacity);
        Self { tx: Arc::new(tx) }
    }

    pub fn emit(&self, event: HookEvent) {
        let _ = self.tx.send(event);
    }

    pub fn subscribe(&self) -> broadcast::Receiver<HookEvent> {
        self.tx.subscribe()
    }

    pub fn receiver_count(&self) -> usize {
        self.tx.receiver_count()
    }
}

impl Default for HookBus {
    fn default() -> Self {
        Self::new(256)
    }
}
