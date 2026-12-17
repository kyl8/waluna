use std::collections::{HashMap, HashSet, VecDeque};
use std::future::Future;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const MAX_TASKS: usize = 128;
const MAX_TIMELINE_EVENTS: usize = 200;
const MAX_RESOURCE_SAMPLES: usize = 120;
const MAX_REQUEST_SAMPLES: usize = 200;
const MAX_ERRORS: usize = 64;
const TASK_EMIT_INTERVAL: Duration = Duration::from_millis(150);
const RESOURCE_SAMPLE_INTERVAL: Duration = Duration::from_secs(10);

static MANAGER: OnceLock<Arc<ObservabilityManager>> = OnceLock::new();
static ID_COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Clone)]
struct OperationContext {
    operation_id: String,
    task_id: Option<String>,
}

tokio::task_local! {
    static OPERATION_CONTEXT: OperationContext;
}

pub async fn scope_operation<F>(
    operation_id: String,
    task_id: Option<String>,
    future: F,
) -> F::Output
where
    F: Future,
{
    OPERATION_CONTEXT
        .scope(
            OperationContext {
                operation_id,
                task_id,
            },
            future,
        )
        .await
}

fn current_operation_context() -> Option<OperationContext> {
    OPERATION_CONTEXT.try_with(Clone::clone).ok()
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ObservabilityLevel {
    Off,
    Basic,
    Detailed,
}

impl ObservabilityLevel {
    fn from_env() -> Self {
        match std::env::var("WALUNA_OBSERVABILITY")
            .unwrap_or_else(|_| "basic".to_string())
            .trim()
            .to_ascii_lowercase()
            .as_str()
        {
            "off" | "0" | "false" => Self::Off,
            "detailed" | "detail" | "2" => Self::Detailed,
            _ => Self::Basic,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TaskStatus {
    Pending,
    Running,
    Completed,
    Failed,
    Cancelled,
    Waiting,
}

impl TaskStatus {
    fn terminal(self) -> bool {
        matches!(self, Self::Completed | Self::Failed | Self::Cancelled)
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TaskCriticality {
    Critical,
    Deferred,
    Background,
}

#[derive(Debug, Clone)]
pub struct TaskSpec {
    pub id: Option<String>,
    pub parent_id: Option<String>,
    pub category: String,
    pub label: String,
    pub message: String,
    pub weight: f64,
    pub units_total: Option<u64>,
    pub criticality: TaskCriticality,
    pub correlation_id: Option<String>,
    pub waiting_for: Option<String>,
}

impl TaskSpec {
    pub fn new(category: impl Into<String>, label: impl Into<String>) -> Self {
        let label = label.into();
        Self {
            id: None,
            parent_id: None,
            category: category.into(),
            message: label.clone(),
            label,
            weight: 1.0,
            units_total: None,
            criticality: TaskCriticality::Critical,
            correlation_id: None,
            waiting_for: None,
        }
    }

    pub fn id(mut self, id: impl Into<String>) -> Self {
        self.id = Some(id.into());
        self
    }

    pub fn parent(mut self, parent_id: impl Into<String>) -> Self {
        self.parent_id = Some(parent_id.into());
        self
    }

    pub fn message(mut self, message: impl Into<String>) -> Self {
        self.message = message.into();
        self
    }

    pub fn weight(mut self, weight: f64) -> Self {
        self.weight = weight.max(0.01);
        self
    }

    pub fn units(mut self, total: u64) -> Self {
        self.units_total = Some(total);
        self
    }

    pub fn criticality(mut self, criticality: TaskCriticality) -> Self {
        self.criticality = criticality;
        self
    }

    pub fn correlation_id(mut self, correlation_id: impl Into<String>) -> Self {
        self.correlation_id = Some(correlation_id.into());
        self
    }

    pub fn waiting_for(mut self, dependency: impl Into<String>) -> Self {
        self.waiting_for = Some(dependency.into());
        self
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskRecord {
    pub id: String,
    pub parent_id: Option<String>,
    pub category: String,
    pub label: String,
    pub message: String,
    pub status: TaskStatus,
    pub progress: Option<f64>,
    pub aggregate_progress: f64,
    pub weight: f64,
    pub weight_source: &'static str,
    pub units_total: Option<u64>,
    pub units_completed: u64,
    pub started_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub completed_at: Option<DateTime<Utc>>,
    pub duration_ms: Option<u64>,
    pub error: Option<String>,
    pub criticality: TaskCriticality,
    pub correlation_id: Option<String>,
    pub waiting_for: Option<String>,
    pub revision: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelineEvent {
    pub timestamp: DateTime<Utc>,
    pub kind: String,
    pub subsystem: String,
    pub message: String,
    pub task_id: Option<String>,
    pub correlation_id: Option<String>,
    pub data: Value,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourceSample {
    pub timestamp: DateTime<Utc>,
    pub collector_duration_us: u64,
    pub cpu_percent: Option<f64>,
    pub process_cpu_ms: Option<u64>,
    pub working_set_bytes: Option<u64>,
    pub private_bytes: Option<u64>,
    pub active_tasks: usize,
    pub active_critical_tasks: usize,
    pub gpu_percent: Option<f64>,
    pub gpu_memory_bytes: Option<u64>,
    pub processes: Vec<ProcessResourceSample>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessResourceSample {
    pub pid: u32,
    pub parent_pid: Option<u32>,
    pub name: String,
    pub kind: String,
    pub threads: Option<u32>,
    pub cpu_percent: Option<f64>,
    pub working_set_bytes: Option<u64>,
    pub private_bytes: Option<u64>,
    pub gpu_percent: Option<f64>,
    pub gpu_memory_bytes: Option<u64>,
}

#[derive(Debug, Default)]
struct GpuResourceMeasurement {
    gpu_percent: f64,
    gpu_memory_bytes: u64,
    processes: HashMap<u32, ProcessGpuMeasurement>,
}

#[derive(Debug, Default)]
struct ProcessGpuMeasurement {
    gpu_percent: f64,
    gpu_memory_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestSample {
    pub timestamp: DateTime<Utc>,
    pub provider: String,
    pub method: String,
    pub endpoint: String,
    pub duration_ms: u64,
    pub status: u16,
    pub response_bytes: Option<u64>,
    pub cache: Option<String>,
    pub retry: u32,
    pub error: Option<String>,
    pub task_id: Option<String>,
    pub correlation_id: Option<String>,
}

pub struct RequestTracker {
    provider: String,
    method: String,
    endpoint: String,
    started: Instant,
    task_id: Option<String>,
    correlation_id: Option<String>,
    finished: bool,
}

impl RequestTracker {
    pub fn new(
        provider: impl Into<String>,
        method: impl Into<String>,
        endpoint: impl AsRef<str>,
    ) -> Self {
        let context = current_operation_context();
        Self {
            provider: provider.into(),
            method: method.into(),
            endpoint: sanitize_endpoint(endpoint.as_ref()),
            started: Instant::now(),
            task_id: context.as_ref().and_then(|value| value.task_id.clone()),
            correlation_id: context.map(|value| value.operation_id),
            finished: false,
        }
    }

    pub fn task_id(mut self, task_id: impl Into<String>) -> Self {
        self.task_id = Some(task_id.into());
        self
    }

    pub fn correlation_id(mut self, correlation_id: impl Into<String>) -> Self {
        self.correlation_id = Some(correlation_id.into());
        self
    }

    pub fn finish(
        mut self,
        status: u16,
        response_bytes: Option<u64>,
        cache: Option<&str>,
        retry: u32,
        error: Option<String>,
    ) {
        self.record(status, response_bytes, cache, retry, error);
    }

    pub fn fail(mut self, error: impl Into<String>) {
        self.record(0, None, None, 0, Some(error.into()));
    }

    fn record(
        &mut self,
        status: u16,
        response_bytes: Option<u64>,
        cache: Option<&str>,
        retry: u32,
        error: Option<String>,
    ) {
        if self.finished {
            return;
        }
        self.finished = true;
        manager().record_request(RequestSample {
            timestamp: Utc::now(),
            provider: self.provider.clone(),
            method: self.method.clone(),
            endpoint: self.endpoint.clone(),
            duration_ms: self.started.elapsed().as_millis() as u64,
            status,
            response_bytes,
            cache: cache.map(ToOwned::to_owned),
            retry,
            error,
            task_id: self.task_id.clone(),
            correlation_id: self.correlation_id.clone(),
        });
    }
}

impl Drop for RequestTracker {
    fn drop(&mut self) {
        if !self.finished {
            self.record(
                0,
                None,
                None,
                0,
                Some("request left scope before response accounting".to_string()),
            );
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ErrorRecord {
    pub timestamp: DateTime<Utc>,
    pub severity: String,
    pub subsystem: String,
    pub operation: String,
    pub message: String,
    pub error_chain: Vec<String>,
    pub related_task: Option<String>,
    pub duration_ms: Option<u64>,
    pub occurrences: u64,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CounterSnapshot {
    pub reads: u64,
    pub writes: u64,
    pub hits: u64,
    pub misses: u64,
    pub evictions: u64,
    pub invalidations: u64,
    pub total_time_ms: u64,
    pub slow_operations: u64,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DurationStatsSnapshot {
    pub samples: u64,
    pub average_ms: f64,
    pub ema_ms: f64,
    pub min_ms: u64,
    pub max_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummary {
    pub session_id: String,
    pub started_at: DateTime<Utc>,
    pub last_seen_at: DateTime<Utc>,
    pub version: String,
    pub platform: String,
    pub architecture: String,
    pub desktop: bool,
    pub startup_ms: Option<u64>,
    pub ttff_ms: Option<u64>,
    pub peak_private_bytes: Option<u64>,
    pub peak_cpu_percent: Option<f64>,
    pub error_count: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ObservabilitySnapshot {
    pub level: ObservabilityLevel,
    pub session_id: String,
    pub started_at: DateTime<Utc>,
    pub desktop: bool,
    pub uptime_ms: u64,
    pub revision: u64,
    pub state: &'static str,
    pub global_progress: f64,
    pub tasks: Vec<TaskRecord>,
    pub timeline: Vec<TimelineEvent>,
    pub resources: Vec<ResourceSample>,
    pub requests: Vec<RequestSample>,
    pub errors: Vec<ErrorRecord>,
    pub cache: CounterSnapshot,
    pub database: CounterSnapshot,
    pub task_durations: HashMap<String, DurationStatsSnapshot>,
    pub sessions: Vec<SessionSummary>,
}

#[derive(Default)]
struct DurationStats {
    samples: u64,
    total_ms: u64,
    ema_ms: f64,
    min_ms: u64,
    max_ms: u64,
}

impl DurationStats {
    fn record(&mut self, duration_ms: u64) {
        self.samples += 1;
        self.total_ms = self.total_ms.saturating_add(duration_ms);
        self.min_ms = if self.samples == 1 {
            duration_ms
        } else {
            self.min_ms.min(duration_ms)
        };
        self.max_ms = self.max_ms.max(duration_ms);
        self.ema_ms = if self.samples == 1 {
            duration_ms as f64
        } else {
            self.ema_ms * 0.8 + duration_ms as f64 * 0.2
        };
    }

    fn snapshot(&self) -> DurationStatsSnapshot {
        DurationStatsSnapshot {
            samples: self.samples,
            average_ms: if self.samples == 0 {
                0.0
            } else {
                self.total_ms as f64 / self.samples as f64
            },
            ema_ms: self.ema_ms,
            min_ms: self.min_ms,
            max_ms: self.max_ms,
        }
    }

    fn from_snapshot(snapshot: &DurationStatsSnapshot) -> Self {
        Self {
            samples: snapshot.samples,
            total_ms: (snapshot.average_ms * snapshot.samples as f64).round() as u64,
            ema_ms: snapshot.ema_ms,
            min_ms: snapshot.min_ms,
            max_ms: snapshot.max_ms,
        }
    }

    fn merge(&mut self, persisted: &DurationStatsSnapshot) {
        if persisted.samples == 0 {
            return;
        }
        if self.samples == 0 {
            *self = Self::from_snapshot(persisted);
            return;
        }
        let current_samples = self.samples;
        let current_total = self.total_ms;
        let current_average = current_total as f64 / current_samples as f64;
        self.samples = self.samples.saturating_add(persisted.samples);
        self.total_ms = current_total
            .saturating_add((persisted.average_ms * persisted.samples as f64).round() as u64);
        self.ema_ms = persisted.ema_ms * 0.8 + current_average * 0.2;
        self.min_ms = self.min_ms.min(persisted.min_ms);
        self.max_ms = self.max_ms.max(persisted.max_ms);
    }
}

struct StoredTask {
    record: TaskRecord,
    started: Instant,
}

struct ManagerInner {
    revision: u64,
    tasks: HashMap<String, StoredTask>,
    task_order: VecDeque<String>,
    timeline: VecDeque<TimelineEvent>,
    resources: VecDeque<ResourceSample>,
    requests: VecDeque<RequestSample>,
    errors: VecDeque<ErrorRecord>,
    durations: HashMap<String, DurationStats>,
    cache: CounterSnapshot,
    database: CounterSnapshot,
    last_resource_cpu_ms: Option<u64>,
    last_resource_at: Instant,
    process_cpu_history: HashMap<u32, u64>,
    sessions: Vec<SessionSummary>,
}

pub struct ObservabilityManager {
    level: ObservabilityLevel,
    session_id: String,
    started_at: DateTime<Utc>,
    started: Instant,
    desktop: AtomicBool,
    inner: Mutex<ManagerInner>,
    emit_times: Mutex<HashMap<String, Instant>>,
    gpu_collector: Mutex<PlatformGpuCollector>,
}

impl ObservabilityManager {
    fn new() -> Self {
        let now = Utc::now();
        Self {
            level: ObservabilityLevel::from_env(),
            session_id: format!(
                "session_{}_{}",
                now.timestamp_millis(),
                ID_COUNTER.fetch_add(1, Ordering::Relaxed)
            ),
            started_at: now,
            started: Instant::now(),
            desktop: AtomicBool::new(false),
            inner: Mutex::new(ManagerInner {
                revision: 0,
                tasks: HashMap::new(),
                task_order: VecDeque::new(),
                timeline: VecDeque::new(),
                resources: VecDeque::new(),
                requests: VecDeque::new(),
                errors: VecDeque::new(),
                durations: HashMap::new(),
                cache: CounterSnapshot::default(),
                database: CounterSnapshot::default(),
                last_resource_cpu_ms: process_cpu_time_ms(),
                last_resource_at: Instant::now(),
                process_cpu_history: HashMap::new(),
                sessions: Vec::new(),
            }),
            emit_times: Mutex::new(HashMap::new()),
            gpu_collector: Mutex::new(PlatformGpuCollector::default()),
        }
    }

    pub fn level(&self) -> ObservabilityLevel {
        self.level
    }

    pub fn enabled(&self) -> bool {
        self.level != ObservabilityLevel::Off
    }

    pub fn set_desktop(&self, desktop: bool) {
        self.desktop.store(desktop, Ordering::Relaxed);
    }

    pub fn restore_history(
        &self,
        durations: Vec<(String, DurationStatsSnapshot)>,
        sessions: Vec<SessionSummary>,
    ) {
        if !self.enabled() {
            return;
        }
        let mut inner = self.lock_inner();
        for (category, persisted) in durations {
            inner
                .durations
                .entry(category)
                .or_default()
                .merge(&persisted);
        }
        inner.sessions = sessions
            .into_iter()
            .filter(|session| session.session_id != self.session_id)
            .take(30)
            .collect();
    }

    pub fn start_task(self: &Arc<Self>, spec: TaskSpec) -> TaskHandle {
        let id = spec.id.unwrap_or_else(|| {
            format!(
                "task_{}_{}",
                Utc::now().timestamp_millis(),
                ID_COUNTER.fetch_add(1, Ordering::Relaxed)
            )
        });
        if !self.enabled() {
            return TaskHandle::disabled(id);
        }

        let now = Utc::now();
        let mut inner = self.lock_inner();
        let history_weight = inner
            .durations
            .get(&spec.category)
            .filter(|stats| stats.samples >= 3)
            .map(|stats| stats.ema_ms.max(1.0));
        let weight = history_weight.unwrap_or(spec.weight.max(0.01));
        let record = TaskRecord {
            id: id.clone(),
            parent_id: spec.parent_id,
            category: spec.category,
            label: spec.label,
            message: spec.message,
            status: if spec.waiting_for.is_some() {
                TaskStatus::Waiting
            } else {
                TaskStatus::Running
            },
            progress: spec
                .units_total
                .map(|total| if total == 0 { 1.0 } else { 0.0 }),
            aggregate_progress: 0.0,
            weight,
            weight_source: if history_weight.is_some() {
                "duration_ema"
            } else {
                "configured"
            },
            units_total: spec.units_total,
            units_completed: 0,
            started_at: now,
            updated_at: now,
            completed_at: None,
            duration_ms: None,
            error: None,
            criticality: spec.criticality,
            correlation_id: spec.correlation_id,
            waiting_for: spec.waiting_for,
            revision: 0,
        };
        if inner.tasks.contains_key(&id) {
            inner.task_order.retain(|existing| existing != &id);
        }
        inner.task_order.push_back(id.clone());
        inner.tasks.insert(
            id.clone(),
            StoredTask {
                record,
                started: Instant::now(),
            },
        );
        trim_tasks(&mut inner);
        let record = touch_task(&mut inner, &id).cloned();
        push_timeline(
            &mut inner,
            TimelineEvent {
                timestamp: now,
                kind: "task_started".to_string(),
                subsystem: record
                    .as_ref()
                    .map(|task| task.category.clone())
                    .unwrap_or_default(),
                message: record
                    .as_ref()
                    .map(|task| task.message.clone())
                    .unwrap_or_default(),
                task_id: Some(id.clone()),
                correlation_id: record.as_ref().and_then(|task| task.correlation_id.clone()),
                data: Value::Null,
            },
        );
        drop(inner);
        if let Some(record) = record {
            self.emit_task(&record, true);
        }
        TaskHandle {
            manager: Some(Arc::clone(self)),
            id,
            terminal: AtomicBool::new(false),
        }
    }

    pub fn has_task(&self, id: &str) -> bool {
        self.lock_inner().tasks.contains_key(id)
    }

    pub fn start_detached(self: &Arc<Self>, spec: TaskSpec) -> String {
        let handle = self.start_task(spec);
        let id = handle.id().to_string();
        handle.detach();
        id
    }

    pub fn complete_task(&self, id: &str) {
        self.finish_task(id, TaskStatus::Completed, None);
    }

    pub fn fail_task(&self, id: &str, error: impl Into<String>) {
        self.finish_task(id, TaskStatus::Failed, Some(error.into()));
    }

    pub fn cancel_task(&self, id: &str) {
        self.finish_task(id, TaskStatus::Cancelled, None);
    }

    pub fn mark_task_running(&self, id: &str, message: impl Into<String>) {
        self.update_task(
            id,
            TaskUpdate {
                message: Some(message.into()),
                status: Some(TaskStatus::Running),
                waiting_for: Some(None),
                ..TaskUpdate::default()
            },
            true,
        );
    }

    fn update_task(&self, id: &str, update: TaskUpdate, force_emit: bool) {
        if !self.enabled() {
            return;
        }
        let mut inner = self.lock_inner();
        let Some(task) = inner.tasks.get_mut(id) else {
            return;
        };
        if task.record.status.terminal() {
            return;
        }
        let now = Utc::now();
        let starts_now = update.status == Some(TaskStatus::Running)
            && matches!(
                task.record.status,
                TaskStatus::Pending | TaskStatus::Waiting
            );
        if starts_now {
            task.started = Instant::now();
            task.record.started_at = now;
        }
        if let Some(message) = update.message {
            task.record.message = message;
        }
        if let Some(status) = update.status {
            task.record.status = status;
        }
        if let Some(total) = update.units_total {
            task.record.units_total = Some(total);
        }
        if let Some(completed) = update.units_completed {
            task.record.units_completed = task
                .record
                .units_total
                .map(|total| completed.min(total))
                .unwrap_or(completed);
        }
        if let Some(dependency) = update.waiting_for {
            task.record.waiting_for = dependency;
        }
        task.record.progress = match task.record.units_total {
            Some(0) => Some(1.0),
            Some(total) => {
                Some((task.record.units_completed as f64 / total as f64).clamp(0.0, 1.0))
            }
            None => None,
        };
        task.record.updated_at = now;
        let record = touch_task(&mut inner, id).cloned();
        drop(inner);
        if let Some(record) = record {
            self.emit_task(&record, force_emit);
        }
    }

    fn finish_task(&self, id: &str, status: TaskStatus, error: Option<String>) {
        if !self.enabled() {
            return;
        }
        let error = error.map(|value| sanitize_observability_text(&value));
        let mut inner = self.lock_inner();
        let now = Utc::now();
        let (category, duration_ms, correlation_id, message) = {
            let Some(task) = inner.tasks.get_mut(id) else {
                return;
            };
            if task.record.status.terminal() {
                return;
            }
            let duration_ms = task.started.elapsed().as_millis() as u64;
            task.record.status = status;
            task.record.error = error.clone();
            task.record.completed_at = Some(now);
            task.record.updated_at = now;
            task.record.duration_ms = Some(duration_ms);
            if status == TaskStatus::Completed {
                if let Some(total) = task.record.units_total {
                    task.record.units_completed = total;
                    task.record.progress = Some(1.0);
                } else {
                    task.record.progress = Some(1.0);
                }
            }
            (
                task.record.category.clone(),
                duration_ms,
                task.record.correlation_id.clone(),
                task.record.message.clone(),
            )
        };
        if status == TaskStatus::Completed {
            inner
                .durations
                .entry(category.clone())
                .or_default()
                .record(duration_ms);
        }
        let record = touch_task(&mut inner, id).cloned();
        push_timeline(
            &mut inner,
            TimelineEvent {
                timestamp: now,
                kind: match status {
                    TaskStatus::Completed => "task_completed",
                    TaskStatus::Failed => "task_failed",
                    TaskStatus::Cancelled => "task_cancelled",
                    _ => "task_updated",
                }
                .to_string(),
                subsystem: category.clone(),
                message: message.clone(),
                task_id: Some(id.to_string()),
                correlation_id: correlation_id.clone(),
                data: json!({ "durationMs": duration_ms, "error": error }),
            },
        );
        if let Some(error) = error {
            push_error(
                &mut inner,
                ErrorRecord {
                    timestamp: now,
                    severity: "error".to_string(),
                    subsystem: category,
                    operation: message,
                    message: error,
                    error_chain: Vec::new(),
                    related_task: Some(id.to_string()),
                    duration_ms: Some(duration_ms),
                    occurrences: 1,
                },
            );
        }
        let mut cascaded_records = Vec::new();
        let child_ids: Vec<String> = inner
            .tasks
            .values()
            .filter(|candidate| {
                candidate.record.parent_id.as_deref() == Some(id)
                    && !candidate.record.status.terminal()
            })
            .map(|candidate| candidate.record.id.clone())
            .collect();
        let child_status = if status == TaskStatus::Completed {
            TaskStatus::Completed
        } else {
            TaskStatus::Cancelled
        };
        for child_id in child_ids {
            if let Some(child) = inner.tasks.get_mut(&child_id) {
                let child_duration = child.started.elapsed().as_millis() as u64;
                child.record.status = child_status;
                child.record.completed_at = Some(now);
                child.record.updated_at = now;
                child.record.waiting_for = None;
                child.record.duration_ms = Some(child_duration);
                if child_status == TaskStatus::Completed {
                    child.record.progress = Some(1.0);
                }
            }
            if let Some(child_record) = touch_task(&mut inner, &child_id).cloned() {
                cascaded_records.push(child_record);
            }
        }
        drop(inner);
        if let Some(record) = record {
            self.emit_task(&record, true);
        }
        for child_record in cascaded_records {
            self.emit_task(&child_record, true);
        }
    }

    pub fn record_request(&self, mut sample: RequestSample) {
        if !self.enabled() {
            return;
        }
        sample.endpoint = sanitize_endpoint(&sample.endpoint);
        sample.error = sample
            .error
            .map(|error| sanitize_observability_text(&error));
        let mut inner = self.lock_inner();
        inner.requests.push_back(sample.clone());
        while inner.requests.len() > MAX_REQUEST_SAMPLES {
            inner.requests.pop_front();
        }
        inner.revision = inner.revision.saturating_add(1);
        let revision = inner.revision;
        drop(inner);
        if self.level == ObservabilityLevel::Detailed {
            self.emit(
                "observability.request",
                sample.correlation_id.clone(),
                json!({ "revision": revision, "request": sample }),
            );
        }
    }

    pub fn record_error(&self, mut error: ErrorRecord) {
        if !self.enabled() {
            return;
        }
        error.message = sanitize_observability_text(&error.message);
        error.error_chain = error
            .error_chain
            .into_iter()
            .map(|item| sanitize_observability_text(&item))
            .collect();
        let mut inner = self.lock_inner();
        push_error(&mut inner, error.clone());
        inner.revision = inner.revision.saturating_add(1);
        let revision = inner.revision;
        drop(inner);
        self.emit(
            "observability.error",
            None,
            json!({ "revision": revision, "error": error }),
        );
    }

    pub fn record_cache(&self, hit: bool, duration_ms: u64) {
        if !self.enabled() {
            return;
        }
        let mut inner = self.lock_inner();
        inner.cache.reads = inner.cache.reads.saturating_add(1);
        inner.cache.total_time_ms = inner.cache.total_time_ms.saturating_add(duration_ms);
        if hit {
            inner.cache.hits = inner.cache.hits.saturating_add(1);
        } else {
            inner.cache.misses = inner.cache.misses.saturating_add(1);
        }
    }

    pub fn record_cache_write(&self, duration_ms: u64) {
        if !self.enabled() {
            return;
        }
        let mut inner = self.lock_inner();
        inner.cache.writes = inner.cache.writes.saturating_add(1);
        inner.cache.total_time_ms = inner.cache.total_time_ms.saturating_add(duration_ms);
    }

    pub fn record_cache_invalidation(&self, entries: u64, duration_ms: u64) {
        if !self.enabled() {
            return;
        }
        let mut inner = self.lock_inner();
        inner.cache.invalidations = inner.cache.invalidations.saturating_add(entries);
        inner.cache.total_time_ms = inner.cache.total_time_ms.saturating_add(duration_ms);
    }

    pub fn record_cache_eviction(&self, entries: u64, duration_ms: u64) {
        if !self.enabled() {
            return;
        }
        let mut inner = self.lock_inner();
        inner.cache.evictions = inner.cache.evictions.saturating_add(entries);
        inner.cache.total_time_ms = inner.cache.total_time_ms.saturating_add(duration_ms);
    }

    pub fn record_database(&self, write: bool, duration_ms: u64, slow: bool) {
        if !self.enabled() {
            return;
        }
        let mut inner = self.lock_inner();
        if write {
            inner.database.writes = inner.database.writes.saturating_add(1);
        } else {
            inner.database.reads = inner.database.reads.saturating_add(1);
        }
        inner.database.total_time_ms = inner.database.total_time_ms.saturating_add(duration_ms);
        if slow {
            inner.database.slow_operations = inner.database.slow_operations.saturating_add(1);
        }
    }

    pub fn snapshot(&self) -> ObservabilitySnapshot {
        let inner = self.lock_inner();
        let mut tasks = inner
            .task_order
            .iter()
            .filter_map(|id| inner.tasks.get(id).map(|task| task.record.clone()))
            .collect::<Vec<_>>();
        let progress_by_id = aggregate_progresses(&inner.tasks);
        for task in &mut tasks {
            task.aggregate_progress = progress_by_id.get(&task.id).copied().unwrap_or(0.0);
        }
        let global_progress = global_progress(&inner.tasks, &progress_by_id);
        ObservabilitySnapshot {
            level: self.level,
            session_id: self.session_id.clone(),
            started_at: self.started_at,
            desktop: self.desktop.load(Ordering::Relaxed),
            uptime_ms: self.started.elapsed().as_millis() as u64,
            revision: inner.revision,
            state: if tasks.iter().any(|task| {
                task.criticality == TaskCriticality::Critical && !task.status.terminal()
            }) {
                "working"
            } else {
                "running"
            },
            global_progress,
            tasks,
            timeline: inner.timeline.iter().cloned().collect(),
            resources: inner.resources.iter().cloned().collect(),
            requests: inner.requests.iter().cloned().collect(),
            errors: inner.errors.iter().cloned().collect(),
            cache: inner.cache.clone(),
            database: inner.database.clone(),
            task_durations: inner
                .durations
                .iter()
                .map(|(name, stats)| (name.clone(), stats.snapshot()))
                .collect(),
            sessions: inner.sessions.clone(),
        }
    }

    fn sample_resources(&self) {
        if !self.enabled() {
            return;
        }
        let collection_started = Instant::now();
        let gpu_measurement =
            if self.level == ObservabilityLevel::Detailed && self.desktop.load(Ordering::Relaxed) {
                let observed_pids = {
                    let inner = self.lock_inner();
                    inner
                        .resources
                        .back()
                        .map(|sample| {
                            sample
                                .processes
                                .iter()
                                .map(|process| process.pid)
                                .collect::<HashSet<_>>()
                        })
                        .unwrap_or_default()
                };
                self.gpu_collector
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner())
                    .sample(&observed_pids)
            } else {
                None
            };
        let mut inner = self.lock_inner();
        let now = Instant::now();
        let cpu_now = process_cpu_time_ms();
        let wall_ms = now.duration_since(inner.last_resource_at).as_millis() as f64;
        let logical_cpus = std::thread::available_parallelism()
            .map(|count| count.get())
            .unwrap_or(1) as f64;
        let cpu_percent = inner
            .last_resource_cpu_ms
            .zip(cpu_now)
            .map(|(previous, current)| {
                if wall_ms <= 0.0 {
                    0.0
                } else {
                    ((current.saturating_sub(previous) as f64 * 100.0) / wall_ms / logical_cpus)
                        .clamp(0.0, 100.0)
                }
            });
        inner.last_resource_cpu_ms = cpu_now;
        inner.last_resource_at = now;
        let (working_set_bytes, private_bytes) = process_memory_bytes();
        let active_tasks = inner
            .tasks
            .values()
            .filter(|task| !task.record.status.terminal())
            .count();
        let active_critical_tasks = inner
            .tasks
            .values()
            .filter(|task| {
                task.record.criticality == TaskCriticality::Critical
                    && !task.record.status.terminal()
            })
            .count();
        let mut processes = if self.level == ObservabilityLevel::Detailed {
            process_resources(
                &mut inner.process_cpu_history,
                wall_ms,
                logical_cpus,
                cpu_percent,
                working_set_bytes,
                private_bytes,
            )
        } else {
            vec![ProcessResourceSample {
                pid: std::process::id(),
                parent_pid: None,
                name: std::env::current_exe()
                    .ok()
                    .and_then(|path| {
                        path.file_name()
                            .map(|name| name.to_string_lossy().into_owned())
                    })
                    .unwrap_or_else(|| "waluna".to_string()),
                kind: "native_core".to_string(),
                threads: None,
                cpu_percent,
                working_set_bytes,
                private_bytes,
                gpu_percent: None,
                gpu_memory_bytes: None,
            }]
        };
        if let Some(gpu) = &gpu_measurement {
            for process in &mut processes {
                let process_gpu = gpu.processes.get(&process.pid);
                process.gpu_percent = Some(
                    process_gpu
                        .map(|measurement| measurement.gpu_percent)
                        .unwrap_or(0.0),
                );
                process.gpu_memory_bytes = Some(
                    process_gpu
                        .map(|measurement| measurement.gpu_memory_bytes)
                        .unwrap_or(0),
                );
            }
        }
        let sample = ResourceSample {
            timestamp: Utc::now(),
            collector_duration_us: collection_started.elapsed().as_micros() as u64,
            cpu_percent,
            process_cpu_ms: cpu_now,
            working_set_bytes,
            private_bytes,
            active_tasks,
            active_critical_tasks,
            gpu_percent: gpu_measurement
                .as_ref()
                .map(|measurement| measurement.gpu_percent),
            gpu_memory_bytes: gpu_measurement
                .as_ref()
                .map(|measurement| measurement.gpu_memory_bytes),
            processes,
        };
        inner.resources.push_back(sample.clone());
        while inner.resources.len() > MAX_RESOURCE_SAMPLES {
            inner.resources.pop_front();
        }
        inner.revision = inner.revision.saturating_add(1);
        let revision = inner.revision;
        let cache = inner.cache.clone();
        let database = inner.database.clone();
        let task_durations = inner
            .durations
            .iter()
            .map(|(name, stats)| (name.clone(), stats.snapshot()))
            .collect::<HashMap<_, _>>();
        let progress_by_id = aggregate_progresses(&inner.tasks);
        let global_progress = global_progress(&inner.tasks, &progress_by_id);
        let state = if inner.tasks.values().any(|task| {
            task.record.criticality == TaskCriticality::Critical && !task.record.status.terminal()
        }) {
            "working"
        } else {
            "running"
        };
        drop(inner);
        self.emit(
            "observability.resource",
            None,
            json!({
                "revision": revision,
                "uptimeMs": self.started.elapsed().as_millis() as u64,
                "state": state,
                "globalProgress": global_progress,
                "resource": sample,
                "cache": cache,
                "database": database,
                "taskDurations": task_durations,
            }),
        );
    }

    fn emit_task(&self, record: &TaskRecord, force: bool) {
        if !force {
            let mut emit_times = self
                .emit_times
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let now = Instant::now();
            if emit_times
                .get(&record.id)
                .is_some_and(|last| now.duration_since(*last) < TASK_EMIT_INTERVAL)
            {
                return;
            }
            emit_times.insert(record.id.clone(), now);
        }
        self.emit(
            "observability.task",
            record.correlation_id.clone(),
            json!({ "task": record }),
        );
    }

    fn emit(&self, event: &str, correlation_id: Option<String>, payload: Value) {
        crate::api::handlers::ws::socket_hub().emit(event, correlation_id, payload);
    }

    fn lock_inner(&self) -> std::sync::MutexGuard<'_, ManagerInner> {
        self.inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

pub struct TaskHandle {
    manager: Option<Arc<ObservabilityManager>>,
    id: String,
    terminal: AtomicBool,
}

impl TaskHandle {
    fn disabled(id: String) -> Self {
        Self {
            manager: None,
            id,
            terminal: AtomicBool::new(true),
        }
    }

    pub fn id(&self) -> &str {
        &self.id
    }

    pub fn set_completed(&self, completed: u64) {
        if let Some(manager) = &self.manager {
            manager.update_task(
                &self.id,
                TaskUpdate {
                    units_completed: Some(completed),
                    status: Some(TaskStatus::Running),
                    waiting_for: Some(None),
                    ..TaskUpdate::default()
                },
                false,
            );
        }
    }

    pub fn advance(&self, amount: u64) {
        let Some(manager) = &self.manager else {
            return;
        };
        let completed = {
            let inner = manager.lock_inner();
            inner
                .tasks
                .get(&self.id)
                .map(|task| task.record.units_completed.saturating_add(amount))
        };
        if let Some(completed) = completed {
            self.set_completed(completed);
        }
    }

    pub fn running(&self, message: impl Into<String>) {
        if let Some(manager) = &self.manager {
            manager.update_task(
                &self.id,
                TaskUpdate {
                    message: Some(message.into()),
                    status: Some(TaskStatus::Running),
                    waiting_for: Some(None),
                    ..TaskUpdate::default()
                },
                true,
            );
        }
    }

    pub fn waiting(&self, message: impl Into<String>, dependency: impl Into<String>) {
        if let Some(manager) = &self.manager {
            manager.update_task(
                &self.id,
                TaskUpdate {
                    message: Some(message.into()),
                    status: Some(TaskStatus::Waiting),
                    waiting_for: Some(Some(dependency.into())),
                    ..TaskUpdate::default()
                },
                true,
            );
        }
    }

    pub fn complete(&self) {
        self.finish(TaskStatus::Completed, None);
    }

    pub fn fail(&self, error: impl Into<String>) {
        self.finish(TaskStatus::Failed, Some(error.into()));
    }

    pub fn cancel(&self) {
        self.finish(TaskStatus::Cancelled, None);
    }

    pub fn detach(self) {
        self.terminal.store(true, Ordering::Release);
    }

    fn finish(&self, status: TaskStatus, error: Option<String>) {
        if self.terminal.swap(true, Ordering::AcqRel) {
            return;
        }
        if let Some(manager) = &self.manager {
            manager.finish_task(&self.id, status, error);
        }
    }
}

impl Drop for TaskHandle {
    fn drop(&mut self) {
        if !self.terminal.swap(true, Ordering::AcqRel) {
            if let Some(manager) = &self.manager {
                manager.finish_task(&self.id, TaskStatus::Cancelled, None);
            }
        }
    }
}

#[derive(Default)]
struct TaskUpdate {
    message: Option<String>,
    status: Option<TaskStatus>,
    units_total: Option<u64>,
    units_completed: Option<u64>,
    waiting_for: Option<Option<String>>,
}

pub fn manager() -> &'static Arc<ObservabilityManager> {
    MANAGER.get_or_init(|| Arc::new(ObservabilityManager::new()))
}

pub fn start_resource_monitor() {
    static STARTED: OnceLock<()> = OnceLock::new();
    if !manager().enabled() || STARTED.set(()).is_err() {
        return;
    }
    let manager = Arc::clone(manager());
    if let Err(error) = std::thread::Builder::new()
        .name("waluna-observability".to_string())
        .spawn(move || {
            let mut next_sample = Instant::now();
            loop {
                manager.sample_resources();
                next_sample += RESOURCE_SAMPLE_INTERVAL;
                std::thread::sleep(next_sample.saturating_duration_since(Instant::now()));
            }
        })
    {
        tracing::warn!(%error, "Observability resource monitor could not start");
    }
}

pub fn start_persistence(pool: sqlx::SqlitePool) {
    static STARTED: OnceLock<()> = OnceLock::new();
    if !manager().enabled() || STARTED.set(()).is_err() {
        return;
    }
    let manager = Arc::clone(manager());
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_secs(120));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            ticker.tick().await;
            let snapshot = manager.snapshot();
            if let Err(error) = crate::db::persist_observability_snapshot(&pool, &snapshot).await {
                tracing::debug!(%error, "Observability snapshot persistence skipped");
            }
        }
    });
}

fn touch_task<'a>(inner: &'a mut ManagerInner, id: &str) -> Option<&'a TaskRecord> {
    inner.revision = inner.revision.saturating_add(1);
    let revision = inner.revision;
    let task = inner.tasks.get_mut(id)?;
    task.record.revision = revision;
    Some(&task.record)
}

fn trim_tasks(inner: &mut ManagerInner) {
    while inner.tasks.len() > MAX_TASKS {
        let Some(candidate) = inner.task_order.pop_front() else {
            break;
        };
        let removable = inner
            .tasks
            .get(&candidate)
            .is_some_and(|task| task.record.status.terminal());
        if removable {
            inner.tasks.remove(&candidate);
        } else {
            inner.task_order.push_back(candidate);
            break;
        }
    }
}

fn push_timeline(inner: &mut ManagerInner, event: TimelineEvent) {
    inner.timeline.push_back(event);
    while inner.timeline.len() > MAX_TIMELINE_EVENTS {
        inner.timeline.pop_front();
    }
}

fn push_error(inner: &mut ManagerInner, error: ErrorRecord) {
    if let Some(existing) = inner.errors.iter_mut().rev().find(|existing| {
        existing.subsystem == error.subsystem
            && existing.operation == error.operation
            && existing.message == error.message
    }) {
        existing.timestamp = error.timestamp;
        existing.occurrences = existing.occurrences.saturating_add(1);
        existing.duration_ms = error.duration_ms;
        existing.related_task = error.related_task;
        return;
    }
    inner.errors.push_back(error);
    while inner.errors.len() > MAX_ERRORS {
        inner.errors.pop_front();
    }
}

fn aggregate_progresses(tasks: &HashMap<String, StoredTask>) -> HashMap<String, f64> {
    let mut children: HashMap<&str, Vec<&str>> = HashMap::new();
    for task in tasks.values() {
        if let Some(parent_id) = task.record.parent_id.as_deref() {
            children.entry(parent_id).or_default().push(&task.record.id);
        }
    }
    let mut result = HashMap::new();
    for id in tasks.keys() {
        let mut visiting = HashSet::new();
        let progress = aggregate_task_progress(id, tasks, &children, &mut visiting);
        result.insert(id.clone(), progress);
    }
    result
}

fn aggregate_task_progress(
    id: &str,
    tasks: &HashMap<String, StoredTask>,
    children: &HashMap<&str, Vec<&str>>,
    visiting: &mut HashSet<String>,
) -> f64 {
    if !visiting.insert(id.to_string()) {
        return 0.0;
    }
    let Some(task) = tasks.get(id) else {
        visiting.remove(id);
        return 0.0;
    };
    let progress = if let Some(child_ids) = children.get(id) {
        let has_critical_children = child_ids.iter().any(|child_id| {
            tasks
                .get(*child_id)
                .is_some_and(|child| child.record.criticality == TaskCriticality::Critical)
        });
        let mut weighted = 0.0;
        let mut weight = 0.0;
        for child_id in child_ids {
            let Some(child) = tasks.get(*child_id) else {
                continue;
            };
            if has_critical_children && child.record.criticality != TaskCriticality::Critical {
                continue;
            }
            weighted +=
                aggregate_task_progress(child_id, tasks, children, visiting) * child.record.weight;
            weight += child.record.weight;
        }
        if weight > 0.0 {
            weighted / weight
        } else {
            task.record.progress.unwrap_or(0.0)
        }
    } else {
        task.record.progress.unwrap_or_else(|| {
            if task.record.status == TaskStatus::Completed {
                1.0
            } else {
                0.0
            }
        })
    };
    visiting.remove(id);
    progress.clamp(0.0, 1.0)
}

fn global_progress(
    tasks: &HashMap<String, StoredTask>,
    progress_by_id: &HashMap<String, f64>,
) -> f64 {
    let mut weighted = 0.0;
    let mut weight = 0.0;
    for task in tasks.values().filter(|task| {
        task.record.parent_id.is_none()
            && task.record.criticality == TaskCriticality::Critical
            && !task.record.status.terminal()
    }) {
        weighted +=
            progress_by_id.get(&task.record.id).copied().unwrap_or(0.0) * task.record.weight;
        weight += task.record.weight;
    }
    if weight == 0.0 {
        1.0
    } else {
        (weighted / weight).clamp(0.0, 1.0)
    }
}

pub fn sanitize_endpoint(path: &str) -> String {
    let normalized = if let Ok(parsed) = url::Url::parse(path) {
        let host = parsed.host_str().unwrap_or("external");
        format!("{}://{}{}", parsed.scheme(), host, parsed.path())
    } else {
        path.split('?').next().unwrap_or(path).to_string()
    };
    normalized
        .split('/')
        .map(|segment| {
            if segment.is_empty() {
                String::new()
            } else if segment.parse::<u64>().is_ok()
                || segment.len() > 24 && segment.chars().all(|ch| ch.is_ascii_hexdigit())
            {
                ":id".to_string()
            } else {
                segment.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join("/")
}

fn sanitize_observability_text(value: &str) -> String {
    crate::logging::summarize_text(value, 1_024)
        .split_whitespace()
        .map(|token| {
            let lower = token.to_ascii_lowercase();
            if [
                "authorization",
                "api_key=",
                "apikey=",
                "token=",
                "cookie=",
                "password=",
                "ssid=",
            ]
            .iter()
            .any(|key| lower.contains(key))
            {
                return "<redacted>".to_string();
            }
            let url_start = token.find("https://").or_else(|| token.find("http://"));
            if let Some(start) = url_start {
                let prefix = &token[..start];
                let candidate =
                    token[start..].trim_end_matches(|character: char| ",;)]}".contains(character));
                if let Ok(mut parsed) = url::Url::parse(candidate) {
                    parsed.set_query(None);
                    parsed.set_fragment(None);
                    let _ = parsed.set_username("");
                    let _ = parsed.set_password(None);
                    return format!("{prefix}{parsed}");
                }
            }
            token.to_string()
        })
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(windows)]
#[derive(Default)]
struct PlatformGpuCollector {
    query: Option<WindowsGpuQuery>,
    retry_after: Option<Instant>,
}

#[cfg(windows)]
impl PlatformGpuCollector {
    fn sample(&mut self, observed_pids: &HashSet<u32>) -> Option<GpuResourceMeasurement> {
        if observed_pids.is_empty() {
            return None;
        }
        if self
            .retry_after
            .is_some_and(|retry_after| Instant::now() < retry_after)
        {
            return None;
        }
        if self.query.is_none() {
            self.query = WindowsGpuQuery::new();
            if self.query.is_none() {
                self.retry_after = Some(Instant::now() + Duration::from_secs(60));
                return None;
            }
        }
        let result = self
            .query
            .as_mut()
            .and_then(|query| query.sample(observed_pids));
        if result.is_none() {
            self.query = None;
            self.retry_after = Some(Instant::now() + Duration::from_secs(60));
        } else {
            self.retry_after = None;
        }
        result
    }
}

#[cfg(not(windows))]
#[derive(Default)]
struct PlatformGpuCollector;

#[cfg(not(windows))]
impl PlatformGpuCollector {
    fn sample(&mut self, _observed_pids: &HashSet<u32>) -> Option<GpuResourceMeasurement> {
        None
    }
}

#[cfg(windows)]
struct WindowsGpuQuery {
    query: usize,
    utilization: usize,
    dedicated_memory: usize,
    shared_memory: usize,
}

#[cfg(windows)]
impl WindowsGpuQuery {
    fn new() -> Option<Self> {
        const GPU_UTILIZATION: &str = r"\GPU Engine(*)\Utilization Percentage";
        const GPU_DEDICATED_MEMORY: &str = r"\GPU Process Memory(*)\Dedicated Usage";
        const GPU_SHARED_MEMORY: &str = r"\GPU Process Memory(*)\Shared Usage";

        unsafe {
            let mut query = std::ptr::null_mut();
            if PdhOpenQueryW(std::ptr::null(), 0, &mut query) != PDH_SUCCESS {
                return None;
            }
            let mut utilization = std::ptr::null_mut();
            let mut dedicated_memory = std::ptr::null_mut();
            let mut shared_memory = std::ptr::null_mut();
            let added = add_pdh_counter(query, GPU_UTILIZATION, &mut utilization)
                && add_pdh_counter(query, GPU_DEDICATED_MEMORY, &mut dedicated_memory)
                && add_pdh_counter(query, GPU_SHARED_MEMORY, &mut shared_memory);
            if !added {
                PdhCloseQuery(query);
                return None;
            }
            if PdhCollectQueryData(query) != PDH_SUCCESS {
                PdhCloseQuery(query);
                return None;
            }
            Some(Self {
                query: query as usize,
                utilization: utilization as usize,
                dedicated_memory: dedicated_memory as usize,
                shared_memory: shared_memory as usize,
            })
        }
    }

    fn sample(&mut self, observed_pids: &HashSet<u32>) -> Option<GpuResourceMeasurement> {
        unsafe {
            if PdhCollectQueryData(self.query as PdhHandle) != PDH_SUCCESS {
                return None;
            }
            let utilization = read_pdh_double_array(self.utilization as PdhHandle).ok();
            let dedicated = read_pdh_large_array(self.dedicated_memory as PdhHandle).ok();
            let shared = read_pdh_large_array(self.shared_memory as PdhHandle).ok();
            if utilization.is_none() && dedicated.is_none() && shared.is_none() {
                return None;
            }

            let mut measurement = GpuResourceMeasurement::default();
            let mut engine_totals = HashMap::<String, f64>::new();
            for (instance, value) in utilization.unwrap_or_default() {
                let Some(pid) = gpu_instance_pid(&instance) else {
                    continue;
                };
                if !observed_pids.contains(&pid) {
                    continue;
                }
                let value = value.max(0.0);
                let engine = gpu_engine_identity(&instance);
                *engine_totals.entry(engine).or_default() += value;
                let process = measurement.processes.entry(pid).or_default();
                process.gpu_percent = process.gpu_percent.max(value);
            }
            measurement.gpu_percent = engine_totals
                .values()
                .copied()
                .fold(0.0, f64::max)
                .clamp(0.0, 100.0);

            for (instance, value) in dedicated
                .unwrap_or_default()
                .into_iter()
                .chain(shared.unwrap_or_default())
            {
                let Some(pid) = gpu_instance_pid(&instance) else {
                    continue;
                };
                if !observed_pids.contains(&pid) {
                    continue;
                }
                let value = value.max(0) as u64;
                measurement.gpu_memory_bytes = measurement.gpu_memory_bytes.saturating_add(value);
                let process = measurement.processes.entry(pid).or_default();
                process.gpu_memory_bytes = process.gpu_memory_bytes.saturating_add(value);
            }
            Some(measurement)
        }
    }
}

#[cfg(windows)]
impl Drop for WindowsGpuQuery {
    fn drop(&mut self) {
        unsafe {
            PdhCloseQuery(self.query as PdhHandle);
        }
    }
}

#[cfg(windows)]
type PdhHandle = *mut std::ffi::c_void;

#[cfg(windows)]
const PDH_SUCCESS: u32 = 0;
#[cfg(windows)]
const PDH_MORE_DATA: u32 = 0x8000_07D2;
#[cfg(windows)]
const PDH_FMT_DOUBLE: u32 = 0x0000_0200;
#[cfg(windows)]
const PDH_FMT_LARGE: u32 = 0x0000_0400;

#[cfg(windows)]
#[repr(C)]
union PdhFmtValueData {
    long_value: i32,
    double_value: f64,
    large_value: i64,
    ansi_string_value: *mut u8,
    wide_string_value: *mut u16,
}

#[cfg(windows)]
#[repr(C)]
struct PdhFmtCounterValue {
    status: u32,
    value: PdhFmtValueData,
}

#[cfg(windows)]
#[repr(C)]
struct PdhFmtCounterValueItemW {
    name: *mut u16,
    value: PdhFmtCounterValue,
}

#[cfg(windows)]
#[link(name = "pdh")]
extern "system" {
    fn PdhOpenQueryW(data_source: *const u16, user_data: usize, query: *mut PdhHandle) -> u32;
    fn PdhAddEnglishCounterW(
        query: PdhHandle,
        full_counter_path: *const u16,
        user_data: usize,
        counter: *mut PdhHandle,
    ) -> u32;
    fn PdhCollectQueryData(query: PdhHandle) -> u32;
    fn PdhGetFormattedCounterArrayW(
        counter: PdhHandle,
        format: u32,
        buffer_size: *mut u32,
        item_count: *mut u32,
        items: *mut PdhFmtCounterValueItemW,
    ) -> u32;
    fn PdhCloseQuery(query: PdhHandle) -> u32;
}

#[cfg(windows)]
unsafe fn add_pdh_counter(query: PdhHandle, path: &str, counter: *mut PdhHandle) -> bool {
    let path = path
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect::<Vec<_>>();
    PdhAddEnglishCounterW(query, path.as_ptr(), 0, counter) == PDH_SUCCESS
}

#[cfg(windows)]
unsafe fn read_pdh_double_array(counter: PdhHandle) -> Result<Vec<(String, f64)>, ()> {
    read_pdh_array(counter, PDH_FMT_DOUBLE, |value| value.double_value)
}

#[cfg(windows)]
unsafe fn read_pdh_large_array(counter: PdhHandle) -> Result<Vec<(String, i64)>, ()> {
    read_pdh_array(counter, PDH_FMT_LARGE, |value| value.large_value)
}

#[cfg(windows)]
unsafe fn read_pdh_array<T: Copy>(
    counter: PdhHandle,
    format: u32,
    read_value: impl Fn(&PdhFmtValueData) -> T,
) -> Result<Vec<(String, T)>, ()> {
    let mut buffer_size = 0;
    let mut item_count = 0;
    let status = PdhGetFormattedCounterArrayW(
        counter,
        format,
        &mut buffer_size,
        &mut item_count,
        std::ptr::null_mut(),
    );
    if status != PDH_MORE_DATA || buffer_size == 0 {
        return if status == PDH_SUCCESS {
            Ok(Vec::new())
        } else {
            Err(())
        };
    }

    let words = (buffer_size as usize).div_ceil(std::mem::size_of::<u64>());
    let mut storage = vec![0_u64; words];
    let status = PdhGetFormattedCounterArrayW(
        counter,
        format,
        &mut buffer_size,
        &mut item_count,
        storage.as_mut_ptr().cast(),
    );
    if status != PDH_SUCCESS {
        return Err(());
    }
    let items = std::slice::from_raw_parts(
        storage.as_ptr().cast::<PdhFmtCounterValueItemW>(),
        item_count as usize,
    );
    Ok(items
        .iter()
        .filter(|item| item.value.status <= 1 && !item.name.is_null())
        .map(|item| (wide_string(item.name), read_value(&item.value.value)))
        .collect())
}

#[cfg(windows)]
unsafe fn wide_string(value: *const u16) -> String {
    let mut length = 0;
    while length < 32_768 && *value.add(length) != 0 {
        length += 1;
    }
    String::from_utf16_lossy(std::slice::from_raw_parts(value, length))
}

#[cfg(windows)]
fn gpu_instance_pid(instance: &str) -> Option<u32> {
    let start = instance.find("pid_")? + 4;
    let digits = instance[start..]
        .chars()
        .take_while(char::is_ascii_digit)
        .collect::<String>();
    (!digits.is_empty()).then(|| digits.parse().ok()).flatten()
}

#[cfg(windows)]
fn gpu_engine_identity(instance: &str) -> String {
    let Some(pid_start) = instance.find("pid_") else {
        return instance.to_string();
    };
    let after_pid = &instance[pid_start + 4..];
    let Some(separator) = after_pid.find('_') else {
        return instance.to_string();
    };
    after_pid[separator + 1..].to_string()
}

#[cfg(windows)]
fn process_resources(
    previous_cpu_ms: &mut HashMap<u32, u64>,
    wall_ms: f64,
    logical_cpus: f64,
    root_cpu_percent: Option<f64>,
    root_working_set_bytes: Option<u64>,
    root_private_bytes: Option<u64>,
) -> Vec<ProcessResourceSample> {
    #[repr(C)]
    struct ProcessEntry32W {
        size: u32,
        usage: u32,
        process_id: u32,
        default_heap_id: usize,
        module_id: u32,
        threads: u32,
        parent_process_id: u32,
        priority_class_base: i32,
        flags: u32,
        executable: [u16; 260],
    }

    #[repr(C)]
    struct FileTime {
        low: u32,
        high: u32,
    }

    #[repr(C)]
    struct ProcessMemoryCountersEx {
        cb: u32,
        page_fault_count: u32,
        peak_working_set_size: usize,
        working_set_size: usize,
        quota_peak_paged_pool_usage: usize,
        quota_paged_pool_usage: usize,
        quota_peak_non_paged_pool_usage: usize,
        quota_non_paged_pool_usage: usize,
        pagefile_usage: usize,
        peak_pagefile_usage: usize,
        private_usage: usize,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateToolhelp32Snapshot(flags: u32, process_id: u32) -> isize;
        fn Process32FirstW(snapshot: isize, entry: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(snapshot: isize, entry: *mut ProcessEntry32W) -> i32;
        fn OpenProcess(access: u32, inherit_handle: i32, process_id: u32) -> isize;
        fn CloseHandle(handle: isize) -> i32;
        fn GetProcessTimes(
            process: isize,
            creation: *mut FileTime,
            exit: *mut FileTime,
            kernel: *mut FileTime,
            user: *mut FileTime,
        ) -> i32;
    }
    #[link(name = "psapi")]
    extern "system" {
        fn GetProcessMemoryInfo(process: isize, counters: *mut u8, size: u32) -> i32;
    }

    const SNAP_PROCESS: u32 = 0x0000_0002;
    const QUERY_INFORMATION: u32 = 0x0400;
    const VM_READ: u32 = 0x0010;
    const INVALID_HANDLE: isize = -1;

    #[derive(Clone)]
    struct Entry {
        pid: u32,
        parent_pid: u32,
        threads: u32,
        name: String,
    }

    unsafe {
        let snapshot = CreateToolhelp32Snapshot(SNAP_PROCESS, 0);
        if snapshot == INVALID_HANDLE {
            return Vec::new();
        }
        let mut entries = Vec::new();
        let mut raw: ProcessEntry32W = std::mem::zeroed();
        raw.size = std::mem::size_of::<ProcessEntry32W>() as u32;
        if Process32FirstW(snapshot, &mut raw) != 0 {
            loop {
                let name_end = raw
                    .executable
                    .iter()
                    .position(|value| *value == 0)
                    .unwrap_or(raw.executable.len());
                entries.push(Entry {
                    pid: raw.process_id,
                    parent_pid: raw.parent_process_id,
                    threads: raw.threads,
                    name: String::from_utf16_lossy(&raw.executable[..name_end]),
                });
                raw = std::mem::zeroed();
                raw.size = std::mem::size_of::<ProcessEntry32W>() as u32;
                if Process32NextW(snapshot, &mut raw) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snapshot);

        let root_pid = std::process::id();
        let mut included = HashSet::from([root_pid]);
        loop {
            let before = included.len();
            for entry in &entries {
                if included.contains(&entry.parent_pid) {
                    included.insert(entry.pid);
                }
            }
            if included.len() == before {
                break;
            }
        }

        let mut samples = Vec::new();
        let mut current_cpu = HashMap::new();
        for entry in entries
            .into_iter()
            .filter(|entry| included.contains(&entry.pid))
        {
            let handle = OpenProcess(QUERY_INFORMATION | VM_READ, 0, entry.pid);
            let mut cpu_ms = None;
            let mut working_set_bytes = None;
            let mut private_bytes = None;
            if handle != 0 {
                let mut creation = FileTime { low: 0, high: 0 };
                let mut exit = FileTime { low: 0, high: 0 };
                let mut kernel = FileTime { low: 0, high: 0 };
                let mut user = FileTime { low: 0, high: 0 };
                if GetProcessTimes(handle, &mut creation, &mut exit, &mut kernel, &mut user) != 0 {
                    let ticks = ((kernel.high as u64) << 32 | kernel.low as u64)
                        .saturating_add((user.high as u64) << 32 | user.low as u64);
                    cpu_ms = Some(ticks / 10_000);
                }

                let mut memory: ProcessMemoryCountersEx = std::mem::zeroed();
                memory.cb = std::mem::size_of::<ProcessMemoryCountersEx>() as u32;
                if GetProcessMemoryInfo(
                    handle,
                    &mut memory as *mut ProcessMemoryCountersEx as *mut u8,
                    memory.cb,
                ) != 0
                {
                    working_set_bytes = Some(memory.working_set_size as u64);
                    private_bytes = Some(memory.private_usage as u64);
                }
                CloseHandle(handle);
            }

            if let Some(cpu_ms) = cpu_ms {
                current_cpu.insert(entry.pid, cpu_ms);
            }
            let cpu_percent = cpu_ms
                .and_then(|current| {
                    previous_cpu_ms
                        .get(&entry.pid)
                        .map(|previous| current.saturating_sub(*previous))
                })
                .and_then(|delta| {
                    (wall_ms > 0.0).then_some(
                        (delta as f64 * 100.0 / wall_ms / logical_cpus).clamp(0.0, 100.0),
                    )
                })
                .or_else(|| {
                    (entry.pid == root_pid)
                        .then_some(root_cpu_percent)
                        .flatten()
                });
            if entry.pid == root_pid {
                working_set_bytes = working_set_bytes.or(root_working_set_bytes);
                private_bytes = private_bytes.or(root_private_bytes);
            }
            let name_lower = entry.name.to_ascii_lowercase();
            let kind = if entry.pid == root_pid {
                "native_core"
            } else if name_lower.contains("msedgewebview2") {
                "webview2"
            } else {
                "child"
            };
            samples.push(ProcessResourceSample {
                pid: entry.pid,
                parent_pid: (entry.parent_pid != 0).then_some(entry.parent_pid),
                name: entry.name,
                kind: kind.to_string(),
                threads: Some(entry.threads),
                cpu_percent,
                working_set_bytes,
                private_bytes,
                gpu_percent: None,
                gpu_memory_bytes: None,
            });
        }
        *previous_cpu_ms = current_cpu;
        samples.sort_by_key(|sample| (sample.kind != "native_core", sample.pid));
        samples
    }
}

#[cfg(not(windows))]
fn process_resources(
    _previous_cpu_ms: &mut HashMap<u32, u64>,
    _wall_ms: f64,
    _logical_cpus: f64,
    root_cpu_percent: Option<f64>,
    root_working_set_bytes: Option<u64>,
    root_private_bytes: Option<u64>,
) -> Vec<ProcessResourceSample> {
    vec![ProcessResourceSample {
        pid: std::process::id(),
        parent_pid: None,
        name: std::env::current_exe()
            .ok()
            .and_then(|path| {
                path.file_name()
                    .map(|name| name.to_string_lossy().into_owned())
            })
            .unwrap_or_else(|| "waluna".to_string()),
        kind: "native_core".to_string(),
        threads: None,
        cpu_percent: root_cpu_percent,
        working_set_bytes: root_working_set_bytes,
        private_bytes: root_private_bytes,
        gpu_percent: None,
        gpu_memory_bytes: None,
    }]
}

#[cfg(windows)]
pub(crate) fn process_cpu_time_ms() -> Option<u64> {
    #[repr(C)]
    struct FileTime {
        low: u32,
        high: u32,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> isize;
        fn GetProcessTimes(
            process: isize,
            creation: *mut FileTime,
            exit: *mut FileTime,
            kernel: *mut FileTime,
            user: *mut FileTime,
        ) -> i32;
    }

    unsafe {
        let mut creation = FileTime { low: 0, high: 0 };
        let mut exit = FileTime { low: 0, high: 0 };
        let mut kernel = FileTime { low: 0, high: 0 };
        let mut user = FileTime { low: 0, high: 0 };
        if GetProcessTimes(
            GetCurrentProcess(),
            &mut creation,
            &mut exit,
            &mut kernel,
            &mut user,
        ) == 0
        {
            return None;
        }
        let ticks = ((kernel.high as u64) << 32 | kernel.low as u64)
            .saturating_add((user.high as u64) << 32 | user.low as u64);
        Some(ticks / 10_000)
    }
}

#[cfg(not(windows))]
pub(crate) fn process_cpu_time_ms() -> Option<u64> {
    None
}

#[cfg(windows)]
fn process_memory_bytes() -> (Option<u64>, Option<u64>) {
    #[repr(C)]
    struct ProcessMemoryCountersEx {
        cb: u32,
        page_fault_count: u32,
        peak_working_set_size: usize,
        working_set_size: usize,
        quota_peak_paged_pool_usage: usize,
        quota_paged_pool_usage: usize,
        quota_peak_non_paged_pool_usage: usize,
        quota_non_paged_pool_usage: usize,
        pagefile_usage: usize,
        peak_pagefile_usage: usize,
        private_usage: usize,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> isize;
    }
    #[link(name = "psapi")]
    extern "system" {
        fn GetProcessMemoryInfo(process: isize, counters: *mut u8, size: u32) -> i32;
    }

    unsafe {
        let mut counters: ProcessMemoryCountersEx = std::mem::zeroed();
        counters.cb = std::mem::size_of::<ProcessMemoryCountersEx>() as u32;
        if GetProcessMemoryInfo(
            GetCurrentProcess(),
            &mut counters as *mut ProcessMemoryCountersEx as *mut u8,
            counters.cb,
        ) == 0
        {
            return (None, None);
        }
        (
            Some(counters.working_set_size as u64),
            Some(counters.private_usage as u64),
        )
    }
}

#[cfg(not(windows))]
fn process_memory_bytes() -> (Option<u64>, Option<u64>) {
    (None, None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn work_units_drive_progress_without_invented_interpolation() {
        let manager = Arc::new(ObservabilityManager::new());
        let task = manager.start_task(TaskSpec::new("test.units", "Processar").units(4));
        task.advance(1);
        let snapshot = manager.snapshot();
        let record = snapshot
            .tasks
            .iter()
            .find(|item| item.id == task.id())
            .unwrap();
        assert_eq!(record.progress, Some(0.25));
        task.complete();
    }

    #[test]
    fn parent_progress_counts_children_once() {
        let manager = Arc::new(ObservabilityManager::new());
        let parent = manager.start_task(TaskSpec::new("parent", "Parent").id("parent"));
        let child_a = manager.start_task(
            TaskSpec::new("child.a", "A")
                .id("a")
                .parent("parent")
                .weight(1.0),
        );
        let child_b = manager.start_task(
            TaskSpec::new("child.b", "B")
                .id("b")
                .parent("parent")
                .weight(3.0),
        );
        child_a.complete();
        let snapshot = manager.snapshot();
        let record = snapshot
            .tasks
            .iter()
            .find(|item| item.id == "parent")
            .unwrap();
        assert_eq!(record.aggregate_progress, 0.25);
        child_b.complete();
        parent.complete();
    }

    #[test]
    fn endpoint_sanitizer_removes_ids_and_query_values() {
        assert_eq!(sanitize_endpoint("/anime/123?token=secret"), "/anime/:id");
        assert_eq!(
            sanitize_endpoint("https://api.example.test/media/123?api_key=secret"),
            "https://api.example.test/media/:id"
        );
    }

    #[test]
    fn deferred_children_do_not_block_critical_parent_progress() {
        let manager = Arc::new(ObservabilityManager::new());
        let parent = manager.start_task(TaskSpec::new("parent", "Parent").id("parent-critical"));
        let critical = manager.start_task(
            TaskSpec::new("critical", "Critical")
                .id("critical-child")
                .parent("parent-critical"),
        );
        let deferred = manager.start_task(
            TaskSpec::new("deferred", "Deferred")
                .id("deferred-child")
                .parent("parent-critical")
                .criticality(TaskCriticality::Deferred)
                .waiting_for("later"),
        );
        critical.complete();
        let snapshot = manager.snapshot();
        let record = snapshot
            .tasks
            .iter()
            .find(|item| item.id == "parent-critical")
            .unwrap();
        assert_eq!(record.aggregate_progress, 1.0);
        deferred.cancel();
        parent.complete();
    }

    #[tokio::test]
    async fn outbound_requests_inherit_async_operation_context() {
        scope_operation(
            "operation-42".to_string(),
            Some("task-42".to_string()),
            async {
                let mut tracker = RequestTracker::new(
                    "provider",
                    "GET",
                    "https://example.test/item/42?token=secret",
                );
                assert_eq!(tracker.correlation_id.as_deref(), Some("operation-42"));
                assert_eq!(tracker.task_id.as_deref(), Some("task-42"));
                tracker.finished = true;
            },
        )
        .await;
    }

    #[test]
    fn terminal_task_cannot_be_reopened_by_late_milestone() {
        let manager = Arc::new(ObservabilityManager::new());
        let task = manager.start_task(TaskSpec::new("late", "Late").id("terminal"));
        task.complete();
        manager.mark_task_running("terminal", "Late update");
        let record = manager
            .snapshot()
            .tasks
            .into_iter()
            .find(|task| task.id == "terminal")
            .unwrap();
        assert_eq!(record.status, TaskStatus::Completed);
    }

    #[test]
    fn finishing_parent_task_cascades_to_non_terminal_children() {
        let manager = Arc::new(ObservabilityManager::new());
        manager.start_detached(TaskSpec::new("player.open", "Open").id("root-cascade"));
        manager.start_detached(
            TaskSpec::new("decoder.video", "Video")
                .id("root-cascade:video")
                .parent("root-cascade")
                .waiting_for("decoder.start"),
        );
        manager.cancel_task("root-cascade");
        let snapshot = manager.snapshot();
        assert_eq!(snapshot.state, "running");
        assert!(snapshot.tasks.iter().all(|task| task.status.terminal()));
    }

    #[cfg(windows)]
    #[test]
    fn gpu_counter_instance_extracts_pid_and_stable_engine_identity() {
        let first = "pid_1234_luid_0x00000000_0x0000AABB_phys_0_eng_1_engtype_3D";
        let second = "pid_9876_luid_0x00000000_0x0000AABB_phys_0_eng_1_engtype_3D";
        assert_eq!(gpu_instance_pid(first), Some(1234));
        assert_eq!(gpu_instance_pid("not_a_gpu_instance"), None);
        assert_eq!(gpu_engine_identity(first), gpu_engine_identity(second));
    }
}
