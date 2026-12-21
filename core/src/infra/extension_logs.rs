use std::collections::{HashMap, VecDeque};
use std::sync::{Mutex, OnceLock};

use chrono::Utc;
use serde::{Deserialize, Serialize};

pub const EXTENSION_LOG_CAPACITY: usize = 50;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionLogEntry {
    pub timestamp: String,
    pub level: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stack: Option<String>,
}

#[derive(Default)]
pub struct ExtensionLogStore {
    entries: Mutex<HashMap<(String, String), VecDeque<ExtensionLogEntry>>>,
}

impl ExtensionLogStore {
    pub fn push(
        &self,
        kind: &str,
        id: &str,
        level: &str,
        message: impl Into<String>,
        stack: Option<String>,
    ) {
        let mut message = message.into();
        if message.len() > 4000 {
            message.truncate(4000);
            message.push_str("...");
        }
        let stack = stack.map(|mut s| {
            if s.len() > 4000 {
                s.truncate(4000);
                s.push_str("...");
            }
            s
        });
        let entry = ExtensionLogEntry {
            timestamp: Utc::now().to_rfc3339(),
            level: level.to_ascii_lowercase(),
            message,
            stack,
        };
        let mut guard = self.entries.lock().unwrap_or_else(|e| e.into_inner());
        let buf = guard
            .entry((kind.to_ascii_lowercase(), id.to_string()))
            .or_default();
        while buf.len() >= EXTENSION_LOG_CAPACITY {
            buf.pop_front();
        }
        buf.push_back(entry);
    }

    pub fn push_redacted(
        &self,
        kind: &str,
        id: &str,
        level: &str,
        message: impl Into<String>,
        stack: Option<String>,
        secrets: &[String],
    ) {
        let redacted_msg = redact_secrets(&message.into(), secrets);
        let redacted_stack = stack.map(|s| redact_secrets(&s, secrets));
        self.push(kind, id, level, redacted_msg, redacted_stack);
    }

    pub fn count(&self, kind: &str, id: &str) -> usize {
        let guard = self.entries.lock().unwrap_or_else(|e| e.into_inner());
        guard
            .get(&(kind.to_ascii_lowercase(), id.to_string()))
            .map(|buf| buf.len())
            .unwrap_or(0)
    }

    pub fn list(&self, kind: &str, id: &str) -> Vec<ExtensionLogEntry> {
        let guard = self.entries.lock().unwrap_or_else(|e| e.into_inner());
        guard
            .get(&(kind.to_ascii_lowercase(), id.to_string()))
            .map(|buf| buf.iter().cloned().collect())
            .unwrap_or_default()
    }

    pub fn clear(&self, kind: &str, id: &str) {
        let mut guard = self.entries.lock().unwrap_or_else(|e| e.into_inner());
        guard.remove(&(kind.to_ascii_lowercase(), id.to_string()));
    }
}

pub fn redact_secrets(text: &str, secrets: &[String]) -> String {
    let mut out = text.to_string();
    for secret in secrets {
        if !secret.is_empty() && secret.len() >= 3 && out.contains(secret.as_str()) {
            out = out.replace(secret.as_str(), "[REDACTED]");
        }
    }
    out
}

static GLOBAL_LOG_STORE: OnceLock<ExtensionLogStore> = OnceLock::new();

pub fn global_extension_logs() -> &'static ExtensionLogStore {
    GLOBAL_LOG_STORE.get_or_init(ExtensionLogStore::default)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ring_buffer_caps_at_50_and_redacts_secrets() {
        let store = ExtensionLogStore::default();
        for i in 0..60 {
            store.push_redacted(
                "source",
                "ring-test",
                "info",
                format!("msg {i} secret-token-123"),
                None,
                &["secret-token-123".to_string()],
            );
        }
        let logs = store.list("source", "ring-test");
        assert_eq!(logs.len(), EXTENSION_LOG_CAPACITY);
        assert!(logs[0].message.starts_with("msg 10 "));
        assert!(logs[0].message.contains("[REDACTED]"));
        assert!(!logs[0].message.contains("secret-token-123"));
        store.clear("source", "ring-test");
        assert!(store.list("source", "ring-test").is_empty());
    }
}
