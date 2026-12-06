use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Once, OnceLock},
    time::{Duration, SystemTime},
};

use tokio::io::{AsyncRead, AsyncReadExt};
use tracing::field::{Field, Visit};
use tracing::{Event, Subscriber};
use tracing_appender::non_blocking::WorkerGuard;
use tracing_error::ErrorLayer;
use tracing_subscriber::{
    filter::LevelFilter, fmt, layer::SubscriberExt, util::SubscriberInitExt, EnvFilter, Layer,
};
use url::Url;

pub const APP_NAME: &str = "Waluna";
pub const LOG_RETENTION_DAYS: u64 = 14;
pub const MAX_LOG_DIR_BYTES: u64 = 256 * 1024 * 1024;
pub const MAX_SUBPROCESS_STDERR_BYTES: usize = 16 * 1024;
pub const MAX_SANITIZED_VALUE_CHARS: usize = 512;

static ACTIVE_LOG_DIR: OnceLock<PathBuf> = OnceLock::new();
static LOGGING_GUARD: OnceLock<LoggingGuard> = OnceLock::new();
static PANIC_HOOK: Once = Once::new();

#[derive(Debug, Clone, Default)]
pub struct LoggingOptions {
    pub log_dir: Option<PathBuf>,
}

impl LoggingOptions {
    pub fn with_log_dir(log_dir: PathBuf) -> Self {
        Self {
            log_dir: Some(log_dir),
        }
    }
}

#[derive(Debug, Clone)]
pub struct LoggingInit {
    pub log_dir: PathBuf,
    pub installed: bool,
    pub already_initialized: bool,
}

#[derive(Debug)]
struct LoggingGuard {
    _guards: Vec<WorkerGuard>,
}

pub fn init(options: LoggingOptions) -> LoggingInit {
    install_panic_hook();

    if let Some(active) = ACTIVE_LOG_DIR.get() {
        return LoggingInit {
            log_dir: active.clone(),
            installed: false,
            already_initialized: true,
        };
    }

    let log_dir = options.log_dir.unwrap_or_else(default_log_dir);
    if let Err(err) = fs::create_dir_all(&log_dir) {
        eprintln!(
            "[waluna] failed to create log directory {}: {}",
            log_dir.display(),
            err
        );
    }
    cleanup_log_dir(&log_dir, LOG_RETENTION_DAYS, MAX_LOG_DIR_BYTES);

    let filter =
        EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new(default_filter()));
    let file_appender = tracing_appender::rolling::daily(&log_dir, "waluna.log");
    let error_appender = tracing_appender::rolling::daily(&log_dir, "waluna-error.log");
    let (file_writer, file_guard) = tracing_appender::non_blocking(file_appender);
    let (error_writer, error_guard) = tracing_appender::non_blocking(error_appender);

    let file_layer = fmt::layer()
        .with_ansi(false)
        .with_target(true)
        .with_thread_ids(false)
        .with_thread_names(false)
        .with_writer(file_writer);

    let error_layer = fmt::layer()
        .with_ansi(false)
        .with_target(true)
        .with_writer(error_writer)
        .with_filter(LevelFilter::ERROR);

    let console_layer = fmt::layer()
        .with_ansi(cfg!(debug_assertions))
        .with_target(true)
        .with_thread_ids(false)
        .with_thread_names(false)
        .with_writer(std::io::stderr);

    let subscriber = tracing_subscriber::registry()
        .with(filter)
        .with(ErrorLayer::default())
        .with(ObservabilityLogLayer)
        .with(file_layer)
        .with(error_layer)
        .with(console_layer);

    match subscriber.try_init() {
        Ok(()) => {
            let _ = LOGGING_GUARD.set(LoggingGuard {
                _guards: vec![file_guard, error_guard],
            });
            let _ = ACTIVE_LOG_DIR.set(log_dir.clone());
            tracing::info!(
                log_dir = %log_dir.display(),
                retention_days = LOG_RETENTION_DAYS,
                max_dir_mb = MAX_LOG_DIR_BYTES / 1024 / 1024,
                "Waluna logging initialized"
            );
            LoggingInit {
                log_dir,
                installed: true,
                already_initialized: false,
            }
        }
        Err(err) => {
            eprintln!("[waluna] tracing subscriber already initialized or failed: {err}");
            LoggingInit {
                log_dir,
                installed: false,
                already_initialized: true,
            }
        }
    }
}

struct ObservabilityLogLayer;

impl<S> Layer<S> for ObservabilityLogLayer
where
    S: Subscriber,
{
    fn on_event(&self, event: &Event<'_>, _context: tracing_subscriber::layer::Context<'_, S>) {
        let metadata = event.metadata();
        if *metadata.level() != tracing::Level::ERROR && *metadata.level() != tracing::Level::WARN {
            return;
        }
        let mut visitor = ObservabilityEventVisitor::default();
        event.record(&mut visitor);
        let message = visitor
            .message
            .or(visitor.error.clone())
            .unwrap_or_else(|| metadata.name().to_string());
        crate::observability::manager().record_error(crate::observability::ErrorRecord {
            timestamp: chrono::Utc::now(),
            severity: metadata.level().as_str().to_ascii_lowercase(),
            subsystem: metadata.target().to_string(),
            operation: metadata.name().to_string(),
            message,
            error_chain: visitor.error.into_iter().collect(),
            related_task: None,
            duration_ms: None,
            occurrences: 1,
        });
    }
}

#[derive(Default)]
struct ObservabilityEventVisitor {
    message: Option<String>,
    error: Option<String>,
}

impl Visit for ObservabilityEventVisitor {
    fn record_debug(&mut self, field: &Field, value: &dyn std::fmt::Debug) {
        let value = format!("{value:?}");
        match field.name() {
            "message" => self.message = Some(value.trim_matches('"').to_string()),
            "error" | "error.message" => self.error = Some(value.trim_matches('"').to_string()),
            _ => {}
        }
    }

    fn record_str(&mut self, field: &Field, value: &str) {
        match field.name() {
            "message" => self.message = Some(value.to_string()),
            "error" | "error.message" => self.error = Some(value.to_string()),
            _ => {}
        }
    }
}

pub fn active_log_dir() -> Option<PathBuf> {
    ACTIVE_LOG_DIR.get().cloned()
}

pub fn default_filter() -> &'static str {
    if cfg!(debug_assertions) {
        "waluna=debug,waluna_back=debug,waluna_desktop=debug,tauri=info,wry=warn,librqbit=warn,librqbit_core=warn,tower_http=warn,hyper=warn,sqlx=warn"
    } else {
        "waluna=info,waluna_back=info,waluna_desktop=info,tauri=info,wry=warn,librqbit=warn,librqbit_core=warn,tower_http=warn,hyper=warn,sqlx=warn"
    }
}

pub fn sanitize_value(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return String::new();
    }

    let mut value = if let Ok(mut parsed) = Url::parse(trimmed) {
        if parsed.query().is_some() {
            let query = parsed
                .query_pairs()
                .map(|(key, value)| {
                    if is_sensitive_key(&key) {
                        format!("{key}=<redacted>")
                    } else {
                        format!("{key}={}", truncate_middle(&value, 80))
                    }
                })
                .collect::<Vec<_>>()
                .join("&");
            if query.is_empty() {
                parsed.set_query(None);
            } else {
                parsed.set_query(Some(&query));
            }
        }
        parsed.to_string()
    } else {
        redact_home_path(trimmed)
    };

    if looks_like_sensitive_header(&value) {
        value = redact_header_value(&value);
    }

    truncate_middle(&value, MAX_SANITIZED_VALUE_CHARS)
}

pub fn sanitize_command(program: &Path, args: &[String]) -> String {
    let program = program
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("process");

    let mut parts = Vec::with_capacity(args.len() + 1);
    parts.push(program.to_string());
    parts.extend(args.iter().map(|arg| quote_arg(&sanitize_value(arg))));
    parts.join(" ")
}

pub fn summarize_stderr(stderr: &str) -> String {
    summarize_text(stderr, MAX_SUBPROCESS_STDERR_BYTES)
}

pub fn summarize_text(value: &str, max_chars: usize) -> String {
    let normalized = value.replace('\r', "");
    let count = normalized.chars().count();
    if count <= max_chars {
        return normalized.trim().to_string();
    }

    let tail = normalized
        .chars()
        .skip(count.saturating_sub(max_chars))
        .collect::<String>();
    format!("<truncated {} chars>\n{}", count - max_chars, tail.trim())
}

pub async fn read_limited_to_string<R>(mut reader: R, limit: usize) -> String
where
    R: AsyncRead + Unpin,
{
    let mut tail = Vec::with_capacity(limit.min(8192));
    let mut buffer = [0u8; 8192];

    loop {
        match reader.read(&mut buffer).await {
            Ok(0) => break,
            Ok(read) => append_tail_bytes(&mut tail, &buffer[..read], limit),
            Err(_) => break,
        }
    }

    String::from_utf8_lossy(&tail).to_string()
}

fn append_tail_bytes(tail: &mut Vec<u8>, incoming: &[u8], limit: usize) {
    if limit == 0 {
        tail.clear();
        return;
    }

    if incoming.len() >= limit {
        tail.clear();
        tail.extend_from_slice(&incoming[incoming.len() - limit..]);
        return;
    }

    let overflow = tail
        .len()
        .saturating_add(incoming.len())
        .saturating_sub(limit);
    if overflow > 0 {
        tail.drain(0..overflow.min(tail.len()));
    }
    tail.extend_from_slice(incoming);
}

fn install_panic_hook() {
    PANIC_HOOK.call_once(|| {
        let previous = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |panic_info| {
            let thread = std::thread::current();
            let thread_name = thread.name().unwrap_or("unnamed");
            let location = panic_info
                .location()
                .map(|loc| format!("{}:{}:{}", loc.file(), loc.line(), loc.column()))
                .unwrap_or_else(|| "unknown".to_string());
            let payload = panic_info
                .payload()
                .downcast_ref::<&str>()
                .copied()
                .or_else(|| {
                    panic_info
                        .payload()
                        .downcast_ref::<String>()
                        .map(String::as_str)
                })
                .unwrap_or("panic payload unavailable");
            let backtrace = std::backtrace::Backtrace::force_capture();

            tracing::error!(
                thread = thread_name,
                location = %location,
                payload = %payload,
                backtrace = %backtrace,
                "Waluna panic captured"
            );
            previous(panic_info);
        }));
    });
}

fn default_log_dir() -> PathBuf {
    if let Ok(raw) = std::env::var("WALUNA_LOG_DIR") {
        let raw = raw.trim();
        if !raw.is_empty() {
            return PathBuf::from(raw);
        }
    }

    if cfg!(windows) {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            return PathBuf::from(local_app_data).join(APP_NAME).join("logs");
        }
    } else if cfg!(target_os = "macos") {
        if let Ok(home) = std::env::var("HOME") {
            return PathBuf::from(home)
                .join("Library")
                .join("Logs")
                .join(APP_NAME);
        }
    } else if let Ok(state_home) = std::env::var("XDG_STATE_HOME") {
        return PathBuf::from(state_home).join("waluna").join("logs");
    } else if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home)
            .join(".local")
            .join("state")
            .join("waluna")
            .join("logs");
    }

    PathBuf::from("logs")
}

fn cleanup_log_dir(log_dir: &Path, retention_days: u64, max_dir_bytes: u64) {
    let cutoff = SystemTime::now().checked_sub(Duration::from_secs(
        retention_days.saturating_mul(24 * 60 * 60),
    ));

    if let Ok(entries) = fs::read_dir(log_dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !is_waluna_log_file(&path) {
                continue;
            }

            let remove_old = cutoff
                .and_then(|cutoff| entry.metadata().ok()?.modified().ok().map(|m| m < cutoff))
                .unwrap_or(false);

            if remove_old {
                let _ = fs::remove_file(path);
            }
        }
    }

    prune_log_dir_size(log_dir, max_dir_bytes);
}

fn prune_log_dir_size(log_dir: &Path, max_dir_bytes: u64) {
    let Ok(entries) = fs::read_dir(log_dir) else {
        return;
    };

    let mut files = entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            if !is_waluna_log_file(&path) {
                return None;
            }
            let metadata = entry.metadata().ok()?;
            Some((path, metadata.len(), metadata.modified().ok()))
        })
        .collect::<Vec<_>>();

    let mut total = files.iter().map(|(_, len, _)| *len).sum::<u64>();
    if total <= max_dir_bytes {
        return;
    }

    files.sort_by_key(|(_, _, modified)| *modified);
    for (path, len, _) in files {
        if total <= max_dir_bytes {
            break;
        }
        if fs::remove_file(&path).is_ok() {
            total = total.saturating_sub(len);
        }
    }
}

fn is_waluna_log_file(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .map(|name| name.starts_with("waluna.log") || name.starts_with("waluna-error.log"))
        .unwrap_or(false)
}

fn is_sensitive_key(key: &str) -> bool {
    let key = key.to_ascii_lowercase();
    [
        "token",
        "signature",
        "cookie",
        "auth",
        "key",
        "secret",
        "password",
        "credential",
        "session",
    ]
    .iter()
    .any(|needle| key.contains(needle))
}

fn looks_like_sensitive_header(value: &str) -> bool {
    let value = value.to_ascii_lowercase();
    value.contains("authorization:")
        || value.contains("cookie:")
        || value.contains("x-api-key:")
        || value.contains("set-cookie:")
}

fn redact_header_value(value: &str) -> String {
    ["authorization:", "cookie:", "x-api-key:", "set-cookie:"]
        .iter()
        .fold(value.to_string(), |current, marker| {
            redact_inline_header(&current, marker)
        })
}

fn redact_inline_header(value: &str, marker: &str) -> String {
    let lower = value.to_ascii_lowercase();
    let value_bytes = value.as_bytes();
    let mut redacted = String::with_capacity(value.len());
    let mut cursor = 0;
    let mut changed = false;

    while let Some(relative_start) = lower[cursor..].find(marker) {
        let start = cursor + relative_start;
        let mut end = value.len();
        for (idx, byte) in value_bytes.iter().enumerate().skip(start + marker.len()) {
            if matches!(*byte, b'\r' | b'\n') {
                end = idx;
                break;
            }
        }

        redacted.push_str(&value[cursor..start + marker.len()]);
        redacted.push_str(" <redacted>");
        cursor = end;
        changed = true;
    }

    if !changed {
        return value.to_string();
    }

    redacted.push_str(&value[cursor..]);
    redacted
}

fn redact_home_path(value: &str) -> String {
    let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME"));
    match home {
        Ok(home) if !home.trim().is_empty() => value.replace(&home, "~"),
        _ => value.to_string(),
    }
}

fn truncate_middle(value: &str, max_chars: usize) -> String {
    let count = value.chars().count();
    if count <= max_chars {
        return value.to_string();
    }

    let keep_each_side = max_chars.saturating_sub(16) / 2;
    let start = value.chars().take(keep_each_side).collect::<String>();
    let end = value
        .chars()
        .skip(count.saturating_sub(keep_each_side))
        .collect::<String>();
    format!("{start}...<truncated>...{end}")
}

fn quote_arg(value: &str) -> String {
    if value.chars().any(char::is_whitespace) {
        format!("\"{}\"", value.replace('"', "\\\""))
    } else {
        value.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::sanitize_value;

    #[test]
    fn sanitizes_inline_sensitive_headers() {
        let value = "accept: */*user-agent: Waluna authorization: Bearer secret-token";
        let sanitized = sanitize_value(value);
        assert!(sanitized.contains("authorization: <redacted>"));
        assert!(!sanitized.contains("secret-token"));
    }
}
