use std::future::Future;
use std::pin::Pin;
use std::sync::{Arc, OnceLock, RwLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::broadcast;

use crate::infra::extension_logs::global_extension_logs;

use super::context::PluginContext;

pub const DEFAULT_INTERCEPT_TIMEOUT_MS: u64 = 400;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HookEvent {
    pub hook: String,
    pub ctx: PluginContext,
    #[serde(default)]
    pub payload: Value,
}

#[derive(Debug, Clone, PartialEq)]
pub enum InterceptResult {
    Continue(Value),
    Cancelled,
}

pub type InterceptCallback = Arc<
    dyn Fn(
            String,
            PluginContext,
            Value,
            Duration,
        ) -> Pin<Box<dyn Future<Output = Result<Value, String>> + Send>>
        + Send
        + Sync,
>;

#[derive(Clone)]
pub struct RegisteredInterceptor {
    pub plugin_id: String,
    pub hook: String,
    pub priority: i32,
    pub callback: InterceptCallback,
}

#[derive(Clone)]
pub struct HookBus {
    tx: Arc<broadcast::Sender<HookEvent>>,
    interceptors: Arc<RwLock<Vec<RegisteredInterceptor>>>,
}

static GLOBAL_HOOK_BUS: OnceLock<RwLock<Option<HookBus>>> = OnceLock::new();

pub fn set_global_hook_bus(bus: HookBus) {
    let slot = GLOBAL_HOOK_BUS.get_or_init(|| RwLock::new(None));
    if let Ok(mut guard) = slot.write() {
        *guard = Some(bus);
    }
}

pub fn global_hook_bus() -> Option<HookBus> {
    GLOBAL_HOOK_BUS
        .get()
        .and_then(|slot| slot.read().ok().and_then(|g| g.clone()))
}

impl HookBus {
    pub fn new(capacity: usize) -> Self {
        let (tx, _) = broadcast::channel(capacity);
        Self {
            tx: Arc::new(tx),
            interceptors: Arc::new(RwLock::new(Vec::new())),
        }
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

    pub fn register_interceptor(&self, interceptor: RegisteredInterceptor) {
        if let Ok(mut guard) = self.interceptors.write() {
            guard.push(interceptor);
            guard.sort_by(|a, b| a.priority.cmp(&b.priority).then(a.plugin_id.cmp(&b.plugin_id)));
        }
    }

    pub fn replace_interceptors(&self, mut interceptors: Vec<RegisteredInterceptor>) {
        interceptors
            .sort_by(|a, b| a.priority.cmp(&b.priority).then(a.plugin_id.cmp(&b.plugin_id)));
        if let Ok(mut guard) = self.interceptors.write() {
            *guard = interceptors;
        }
    }

    pub fn has_interceptors(&self, hook: &str) -> bool {
        self.interceptors
            .read()
            .ok()
            .is_some_and(|guard| guard.iter().any(|item| item.hook == hook))
    }

    pub async fn intercept(
        &self,
        hook: &str,
        ctx: PluginContext,
        payload: Value,
        timeout_ms: u64,
    ) -> InterceptResult {
        self.intercept_excluding(hook, ctx, payload, timeout_ms, None)
            .await
    }

    pub async fn intercept_excluding(
        &self,
        hook: &str,
        ctx: PluginContext,
        payload: Value,
        timeout_ms: u64,
        exclude_plugin_id: Option<&str>,
    ) -> InterceptResult {
        let matching: Vec<RegisteredInterceptor> = self
            .interceptors
            .read()
            .ok()
            .map(|guard| {
                guard
                    .iter()
                    .filter(|item| {
                        item.hook == hook
                            && exclude_plugin_id.is_none_or(|ex| ex != item.plugin_id.as_str())
                    })
                    .cloned()
                    .collect()
            })
            .unwrap_or_default();

        if matching.is_empty() {
            return InterceptResult::Continue(payload);
        }

        let timeout = Duration::from_millis(if timeout_ms == 0 {
            DEFAULT_INTERCEPT_TIMEOUT_MS
        } else {
            timeout_ms
        });
        let mut current = payload;

        for entry in matching {
            let started_at = std::time::Instant::now();
            let fut = (entry.callback)(
                hook.to_string(),
                ctx.clone(),
                current.clone(),
                timeout,
            );
            match tokio::time::timeout(timeout, fut).await {
                Ok(Ok(Value::Null)) => {
                    crate::debug_telemetry::record_profiler(
                        "plugin",
                        &entry.plugin_id,
                        hook,
                        started_at.elapsed().as_millis() as u64,
                        "ok",
                        None,
                    );
                }
                Ok(Ok(next)) => {
                    crate::debug_telemetry::record_profiler(
                        "plugin",
                        &entry.plugin_id,
                        hook,
                        started_at.elapsed().as_millis() as u64,
                        "ok",
                        None,
                    );
                    if next
                        .as_object()
                        .and_then(|o| o.get("__cancel"))
                        .and_then(Value::as_bool)
                        == Some(true)
                    {
                        return InterceptResult::Cancelled;
                    }
                    current = next;
                }
                Ok(Err(err)) => {
                    crate::debug_telemetry::record_profiler(
                        "plugin",
                        &entry.plugin_id,
                        hook,
                        started_at.elapsed().as_millis() as u64,
                        "error",
                        Some(err.clone()),
                    );
                    global_extension_logs().push(
                        "plugin",
                        &entry.plugin_id,
                        "error",
                        format!("interceptor {hook} failed: {err}"),
                        None,
                    );
                }
                Err(_) => {
                    let msg = format!(
                        "interceptor {hook} timed out after {}ms",
                        timeout.as_millis()
                    );
                    crate::debug_telemetry::record_profiler(
                        "plugin",
                        &entry.plugin_id,
                        hook,
                        started_at.elapsed().as_millis() as u64,
                        "timeout",
                        Some(msg.clone()),
                    );
                    global_extension_logs().push(
                        "plugin",
                        &entry.plugin_id,
                        "error",
                        msg,
                        None,
                    );
                }
            }
        }

        InterceptResult::Continue(current)
    }
}

impl Default for HookBus {
    fn default() -> Self {
        Self::new(256)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[tokio::test]
    async fn intercept_chains_by_priority_handles_nil_error_timeout_and_cancel() {
        let bus = HookBus::default();
        bus.register_interceptor(RegisteredInterceptor {
            plugin_id: "second".to_string(),
            hook: "filter_test".to_string(),
            priority: 20,
            callback: Arc::new(|_, _, mut payload, _| {
                Box::pin(async move {
                    if let Some(arr) = payload["steps"].as_array_mut() {
                        arr.push(json!("second"));
                    }
                    Ok(payload)
                })
            }),
        });
        bus.register_interceptor(RegisteredInterceptor {
            plugin_id: "first".to_string(),
            hook: "filter_test".to_string(),
            priority: 10,
            callback: Arc::new(|_, _, mut payload, _| {
                Box::pin(async move {
                    payload["steps"] = json!(["first"]);
                    Ok(payload)
                })
            }),
        });
        bus.register_interceptor(RegisteredInterceptor {
            plugin_id: "nil_pass".to_string(),
            hook: "filter_test".to_string(),
            priority: 25,
            callback: Arc::new(|_, _, _, _| Box::pin(async { Ok(Value::Null) })),
        });
        bus.register_interceptor(RegisteredInterceptor {
            plugin_id: "boom_err".to_string(),
            hook: "filter_test".to_string(),
            priority: 30,
            callback: Arc::new(|_, _, _, _| Box::pin(async { Err("boom".to_string()) })),
        });
        bus.register_interceptor(RegisteredInterceptor {
            plugin_id: "slow_timeout".to_string(),
            hook: "filter_test".to_string(),
            priority: 35,
            callback: Arc::new(|_, _, _, _| {
                Box::pin(async {
                    tokio::time::sleep(Duration::from_millis(200)).await;
                    Ok(json!({ "steps": ["late"] }))
                })
            }),
        });

        let result = bus
            .intercept(
                "filter_test",
                PluginContext::default_for_test(),
                json!({ "steps": [] }),
                40,
            )
            .await;

        assert_eq!(result, InterceptResult::Continue(json!({ "steps": ["first", "second"] })));
        assert!(!global_extension_logs().list("plugin", "boom_err").is_empty());
        assert!(!global_extension_logs().list("plugin", "slow_timeout").is_empty());
        global_extension_logs().clear("plugin", "boom_err");
        global_extension_logs().clear("plugin", "slow_timeout");

        bus.register_interceptor(RegisteredInterceptor {
            plugin_id: "canceller".to_string(),
            hook: "filter_test".to_string(),
            priority: 5,
            callback: Arc::new(|_, _, _, _| Box::pin(async { Ok(json!({ "__cancel": true })) })),
        });
        let cancelled = bus
            .intercept(
                "filter_test",
                PluginContext::default_for_test(),
                json!({ "steps": [] }),
                40,
            )
            .await;
        assert_eq!(cancelled, InterceptResult::Cancelled);
    }
}
