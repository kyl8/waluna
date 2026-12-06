use std::{
    collections::HashMap,
    sync::{Arc, OnceLock, Weak},
    time::{Duration, Instant},
};

use reqwest::header::HeaderMap;
use tokio::sync::{Mutex, OwnedSemaphorePermit, Semaphore};
use tracing::{debug, warn};

static PROVIDER_LOCKS: OnceLock<Mutex<HashMap<String, Weak<Mutex<()>>>>> = OnceLock::new();
static PROVIDER_BACKOFFS: OnceLock<Mutex<HashMap<String, Instant>>> = OnceLock::new();
static PROVIDER_SEMAPHORES: OnceLock<Mutex<HashMap<&'static str, Arc<Semaphore>>>> =
    OnceLock::new();

pub async fn request_lock(key: impl Into<String>) -> Arc<Mutex<()>> {
    let key = key.into();
    let locks = PROVIDER_LOCKS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut guard = locks.lock().await;
    guard.retain(|_, lock| lock.strong_count() > 0);
    if let Some(lock) = guard.get(&key).and_then(Weak::upgrade) {
        return lock;
    }
    let lock = Arc::new(Mutex::new(()));
    guard.insert(key, Arc::downgrade(&lock));
    lock
}

pub async fn acquire_permit(
    provider: &'static str,
    max_concurrent: usize,
) -> Option<OwnedSemaphorePermit> {
    let semaphores = PROVIDER_SEMAPHORES.get_or_init(|| Mutex::new(HashMap::new()));
    let semaphore = {
        let mut guard = semaphores.lock().await;
        guard
            .entry(provider)
            .or_insert_with(|| Arc::new(Semaphore::new(max_concurrent.max(1))))
            .clone()
    };
    semaphore.acquire_owned().await.ok()
}

pub async fn backoff_remaining(provider: &str) -> Option<Duration> {
    let backoffs = PROVIDER_BACKOFFS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut guard = backoffs.lock().await;
    let until = guard.get(provider).copied()?;
    let now = Instant::now();
    if until <= now {
        guard.remove(provider);
        return None;
    }
    Some(until.saturating_duration_since(now))
}

pub async fn mark_backoff(provider: &str, duration: Duration, reason: &str) {
    let duration = duration.clamp(Duration::from_secs(5), Duration::from_secs(15 * 60));
    let until = Instant::now() + duration;
    let backoffs = PROVIDER_BACKOFFS.get_or_init(|| Mutex::new(HashMap::new()));
    let mut guard = backoffs.lock().await;
    guard.insert(provider.to_string(), until);
    warn!(
        provider,
        ?duration,
        reason,
        "external provider backoff enabled"
    );
}

pub fn retry_after(headers: &HeaderMap) -> Option<Duration> {
    headers
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|value| value.to_str().ok())
        .and_then(|raw| raw.trim().parse::<u64>().ok())
        .map(Duration::from_secs)
}

pub fn default_backoff_for_status(status: reqwest::StatusCode) -> Duration {
    if status.as_u16() == 429 {
        Duration::from_secs(90)
    } else if status.is_server_error() {
        Duration::from_secs(30)
    } else {
        Duration::from_secs(10)
    }
}

pub fn log_cache(provider: &'static str, cache_key: &str, state: &'static str) {
    debug!(provider, cache_key, state, "external provider cache state");
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

    use tokio::sync::Barrier;

    use super::*;

    #[tokio::test]
    async fn keyed_lock_coalesces_concurrent_provider_loads() {
        const REQUESTS: usize = 32;
        let barrier = Arc::new(Barrier::new(REQUESTS));
        let loaded = Arc::new(AtomicBool::new(false));
        let provider_calls = Arc::new(AtomicUsize::new(0));
        let mut tasks = Vec::new();

        for _ in 0..REQUESTS {
            let barrier = barrier.clone();
            let loaded = loaded.clone();
            let provider_calls = provider_calls.clone();
            tasks.push(tokio::spawn(async move {
                let lock = request_lock("test:anime:21").await;
                barrier.wait().await;
                let _guard = lock.lock().await;
                if !loaded.load(Ordering::Acquire) {
                    provider_calls.fetch_add(1, Ordering::Relaxed);
                    loaded.store(true, Ordering::Release);
                }
            }));
        }

        for task in tasks {
            task.await.unwrap();
        }
        assert_eq!(provider_calls.load(Ordering::Relaxed), 1);
    }
}
