use std::collections::VecDeque;
use std::sync::{Mutex, OnceLock};

use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

pub const DEBUG_LOG_CAPACITY: usize = 300;
pub const PROFILER_CAPACITY: usize = 100;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DebugLogEntry {
    pub timestamp: String,
    pub level: String,
    pub module: String,
    pub target: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfilerEntry {
    pub timestamp: String,
    pub kind: String,      // "source" | "plugin"
    pub id: String,
    pub operation: String,
    pub duration_ms: u64,
    pub status: String,    // "ok" | "timeout" | "error"
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Default)]
pub struct DebugTelemetryStore {
    logs: Mutex<VecDeque<DebugLogEntry>>,
    profiler: Mutex<VecDeque<ProfilerEntry>>,
}

impl DebugTelemetryStore {
    pub fn push_log(&self, level: &str, target: &str, raw_message: impl Into<String>) -> DebugLogEntry {
        let mut message = sanitize_debug_text(&raw_message.into());
        if message.len() > 2000 {
            message.truncate(2000);
            message.push_str("...");
        }
        let entry = DebugLogEntry {
            timestamp: Utc::now().to_rfc3339(),
            level: level.to_ascii_lowercase(),
            module: classify_module(target).to_string(),
            target: target.to_string(),
            message,
        };
        let mut guard = self.logs.lock().unwrap_or_else(|e| e.into_inner());
        while guard.len() >= DEBUG_LOG_CAPACITY {
            guard.pop_front();
        }
        guard.push_back(entry.clone());
        entry
    }

    pub fn list_logs(&self) -> Vec<DebugLogEntry> {
        let guard = self.logs.lock().unwrap_or_else(|e| e.into_inner());
        guard.iter().cloned().collect()
    }

    pub fn clear_logs(&self) {
        let mut guard = self.logs.lock().unwrap_or_else(|e| e.into_inner());
        guard.clear();
    }

    pub fn record_profiler(
        &self,
        kind: &str,
        id: &str,
        operation: &str,
        duration_ms: u64,
        status: &str,
        error: Option<String>,
    ) -> ProfilerEntry {
        let entry = ProfilerEntry {
            timestamp: Utc::now().to_rfc3339(),
            kind: kind.to_string(),
            id: id.to_string(),
            operation: operation.to_string(),
            duration_ms,
            status: status.to_string(),
            error: error.map(|e| sanitize_debug_text(&e)),
        };
        let mut guard = self.profiler.lock().unwrap_or_else(|e| e.into_inner());
        while guard.len() >= PROFILER_CAPACITY {
            guard.pop_front();
        }
        guard.push_back(entry.clone());
        entry
    }

    pub fn list_profiler(&self) -> Vec<ProfilerEntry> {
        let guard = self.profiler.lock().unwrap_or_else(|e| e.into_inner());
        guard.iter().cloned().collect()
    }
}

static GLOBAL_DEBUG_TELEMETRY: OnceLock<DebugTelemetryStore> = OnceLock::new();

pub fn global_debug_telemetry() -> &'static DebugTelemetryStore {
    GLOBAL_DEBUG_TELEMETRY.get_or_init(DebugTelemetryStore::default)
}

pub fn push_log(level: &str, target: &str, message: impl Into<String>) {
    let entry = global_debug_telemetry().push_log(level, target, message);
    let hub = crate::api::handlers::ws::socket_hub();
    if hub.has_debug_subscribers() {
        hub.emit(
            "debug.log",
            None,
            serde_json::to_value(&entry).unwrap_or(Value::Null),
        );
    }
}

pub fn record_profiler(
    kind: &str,
    id: &str,
    operation: &str,
    duration_ms: u64,
    status: &str,
    error: Option<String>,
) {
    let entry = global_debug_telemetry()
        .record_profiler(kind, id, operation, duration_ms, status, error);
    let hub = crate::api::handlers::ws::socket_hub();
    if hub.has_debug_subscribers() {
        hub.emit(
            "debug.profiler",
            None,
            serde_json::to_value(&entry).unwrap_or(Value::Null),
        );
    }
}

pub fn classify_module(target: &str) -> &'static str {
    let t = target.to_ascii_lowercase();
    if t.contains("anilist_sync") || t.contains("anilist-sync") {
        "anilist-sync"
    } else if t.contains("sources") || t.contains("quickjs") {
        "sources"
    } else if t.contains("plugins") || t.contains("hook_bus") || t.contains("lua") {
        "plugins"
    } else if t.contains("torrent") || t.contains("librqbit") {
        "torrents"
    } else if t.contains("player") || t.contains("mpv") || t.contains("stream") {
        "player"
    } else if t.contains("http") || t.contains("api") || t.contains("axum") || t.contains("tower") {
        "http"
    } else {
        "core"
    }
}

pub fn is_sensitive_debug_key(key: &str) -> bool {
    let k = key.trim().to_ascii_lowercase().replace('-', "_");
    if k.starts_with("has_") || k.starts_with("has") && k.ends_with("token") {
        return false;
    }
    matches!(
        k.as_str(),
        "authorization"
            | "cookie"
            | "set_cookie"
            | "setcookie"
            | "cookies"
            | "token"
            | "access_token"
            | "accesstoken"
            | "refresh_token"
            | "refreshtoken"
            | "auth_token"
            | "authtoken"
            | "api_key"
            | "apikey"
            | "client_secret"
            | "clientsecret"
            | "secret"
            | "secrets"
            | "password"
            | "passwd"
            | "pin"
            | "pin_hash"
            | "pinhash"
            | "cf_clearance"
            | "cfclearance"
            | "session"
            | "session_id"
            | "sessionid"
            | "private_key"
            | "privatekey"
            | "tmdb_api_key"
            | "fanart_api_key"
            | "fanarttv_api_key"
    ) || k.ends_with("_token")
        || k.ends_with("_secret")
        || k.ends_with("_api_key")
        || k.ends_with("_password")
        || k.ends_with("apikey")
}

pub fn sanitize_debug_text(input: &str) -> String {
    let mut out = crate::logging::sanitize_value(input);
    let lower = out.to_ascii_lowercase();
    for needle in ["authorization:", "cookie:", "set-cookie:", "bearer ", "cf_clearance="] {
        if let Some(pos) = lower.find(needle) {
            if needle == "bearer " {
                let start = pos + needle.len();
                let end = out[start..]
                    .find(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | ',' | ';' | '}'))
                    .map(|rel| start + rel)
                    .unwrap_or(out.len());
                if end > start {
                    out.replace_range(start..end, "[REDACTED]");
                    break;
                }
            } else if needle == "cf_clearance=" {
                let start = pos + needle.len();
                let end = out[start..]
                    .find(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | ';' | '&'))
                    .map(|rel| start + rel)
                    .unwrap_or(out.len());
                if end > start {
                    out.replace_range(start..end, "[REDACTED]");
                    break;
                }
            } else {
                let start = pos + needle.len();
                out.replace_range(start.., " [REDACTED]");
                break;
            }
        }
    }
    out
}

pub fn sanitize_debug_value(value: &Value) -> Value {
    match value {
        Value::Object(map) => {
            let mut clean = Map::new();
            for (k, v) in map {
                if is_sensitive_debug_key(k) {
                    clean.insert(k.clone(), Value::String("[REDACTED]".to_string()));
                } else {
                    clean.insert(k.clone(), sanitize_debug_value(v));
                }
            }
            Value::Object(clean)
        }
        Value::Array(items) => Value::Array(items.iter().map(sanitize_debug_value).collect()),
        Value::String(s) => Value::String(sanitize_debug_text(s)),
        other => other.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn logs_and_profiler_ring_buffers_respect_limits() {
        let store = DebugTelemetryStore::default();
        for i in 0..(DEBUG_LOG_CAPACITY + 45) {
            store.push_log("info", "waluna::sources::quickjs", format!("log #{i}"));
        }
        let logs = store.list_logs();
        assert_eq!(logs.len(), DEBUG_LOG_CAPACITY);
        assert_eq!(logs[0].module, "sources");
        assert!(logs[0].message.contains("log #45"));
        assert!(logs.last().unwrap().message.contains("log #344"));

        for i in 0..(PROFILER_CAPACITY + 25) {
            store.record_profiler("plugin", "p1", &format!("filter_{i}"), 12, "ok", None);
        }
        let prof = store.list_profiler();
        assert_eq!(prof.len(), PROFILER_CAPACITY);
        assert_eq!(prof[0].operation, "filter_25");
        assert_eq!(prof.last().unwrap().operation, "filter_124");

        store.clear_logs();
        assert!(store.list_logs().is_empty());
    }

    #[test]
    fn sanitizes_tokens_cookies_and_secrets_in_report() {
        let payload = json!({
            "version": "0.1.11",
            "headers": {
                "Authorization": "Bearer super-secret-jwt-123",
                "Cookie": "cf_clearance=abcxyz999; session=foo",
                "Content-Type": "application/json"
            },
            "anilist": {
                "access_token": "al-token-secret",
                "username": "kyl"
            },
            "profile": {
                "pin_hash": "hashvalue",
                "name": "kyl"
            },
            "note": "Authorization: Bearer my-leaked-token"
        });

        let clean = sanitize_debug_value(&payload);
        assert_eq!(clean["headers"]["Authorization"], "[REDACTED]");
        assert_eq!(clean["headers"]["Cookie"], "[REDACTED]");
        assert_eq!(clean["headers"]["Content-Type"], "application/json");
        assert_eq!(clean["anilist"]["access_token"], "[REDACTED]");
        assert_eq!(clean["anilist"]["username"], "kyl");
        assert_eq!(clean["profile"]["pin_hash"], "[REDACTED]");
        assert_eq!(clean["profile"]["name"], "kyl");
        assert!(!clean["note"].as_str().unwrap().contains("my-leaked-token"));
        assert!(!clean.to_string().contains("super-secret-jwt-123"));
        assert!(!clean.to_string().contains("abcxyz999"));
        assert!(!clean.to_string().contains("al-token-secret"));
    }
}
