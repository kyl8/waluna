//! Compatibility facade for the original performance spans.
//!
//! Runtime accounting now lives in `observability`; callers can keep using
//! `TaskSpan` while the task is exposed through the same native task tree.

use crate::observability::{manager, TaskHandle, TaskSpec};

pub fn enabled() -> bool {
    manager().enabled()
}

pub struct TaskSpan {
    handle: Option<TaskHandle>,
}

impl TaskSpan {
    pub fn new(name: &'static str, reason: impl Into<String>) -> Self {
        let reason = reason.into();
        let handle = manager().start_task(TaskSpec::new(name, reason).message(name));
        Self {
            handle: Some(handle),
        }
    }

    pub fn from_spec(spec: TaskSpec) -> Self {
        Self {
            handle: Some(manager().start_task(spec)),
        }
    }

    pub fn id(&self) -> Option<&str> {
        self.handle.as_ref().map(TaskHandle::id)
    }
}

impl Drop for TaskSpan {
    fn drop(&mut self) {
        if let Some(handle) = self.handle.take() {
            handle.complete();
        }
    }
}

pub type PerformanceSnapshot = crate::observability::ObservabilitySnapshot;

pub fn snapshot() -> PerformanceSnapshot {
    manager().snapshot()
}

pub fn start_process_sampler() {
    crate::observability::start_resource_monitor();
}
