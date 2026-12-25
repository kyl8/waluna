use std::collections::VecDeque;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};

use chrono::Local;
use serde::Serialize;
use serde_json::json;

use crate::api::handlers::ws::socket_hub;

const MAX_HUMAN_LOGS: usize = 400;

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
pub enum HumanLogTag {
    OK,
    INFO,
    NET,
    SRC,
    WARN,
    ERR,
}

impl HumanLogTag {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::OK => "OK",
            Self::INFO => "INFO",
            Self::NET => "NET",
            Self::SRC => "SRC",
            Self::WARN => "WARN",
            Self::ERR => "ERR",
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HumanLogEntry {
    pub id: u64,
    pub tag: String,
    pub timestamp_ms: i64,
    pub formatted_time: String,
    pub message: String,
    pub line: String,
}

struct HumanLogStore {
    next_id: AtomicU64,
    entries: Mutex<VecDeque<HumanLogEntry>>,
}

impl HumanLogStore {
    fn new() -> Self {
        Self {
            next_id: AtomicU64::new(1),
            entries: Mutex::new(VecDeque::with_capacity(MAX_HUMAN_LOGS)),
        }
    }

    fn push(&self, tag: HumanLogTag, message: impl Into<String>) -> HumanLogEntry {
        let now = Local::now();
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let formatted_time = now.format("%d/%m %H:%M").to_string();
        let msg = message.into();
        let tag_str = tag.as_str().to_string();
        let line = format!("[{tag_str}] {formatted_time} - {msg}");
        let entry = HumanLogEntry {
            id,
            tag: tag_str,
            timestamp_ms: now.timestamp_millis(),
            formatted_time,
            message: msg,
            line,
        };

        if let Ok(mut guard) = self.entries.lock() {
            if guard.len() >= MAX_HUMAN_LOGS {
                guard.pop_front();
            }
            guard.push_back(entry.clone());
        }

        socket_hub().emit("server.log", None, json!(entry));
        entry
    }

    fn since(&self, since_id: u64) -> Vec<HumanLogEntry> {
        self.entries
            .lock()
            .map(|guard| {
                guard
                    .iter()
                    .filter(|e| e.id > since_id)
                    .cloned()
                    .collect()
            })
            .unwrap_or_default()
    }

    fn clear(&self) {
        if let Ok(mut guard) = self.entries.lock() {
            guard.clear();
        }
    }
}

static STORE: OnceLock<HumanLogStore> = OnceLock::new();

fn store() -> &'static HumanLogStore {
    STORE.get_or_init(HumanLogStore::new)
}

pub fn emit_human_log(tag: HumanLogTag, message: impl Into<String>) -> HumanLogEntry {
    store().push(tag, message)
}

pub fn recent_human_logs(since_id: u64) -> Vec<HumanLogEntry> {
    store().since(since_id)
}

pub fn clear_human_logs() {
    store().clear();
}
