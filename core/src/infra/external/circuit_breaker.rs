use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use reqwest::header::HeaderMap;
use reqwest::StatusCode;
use serde::Serialize;
use tracing::{info, warn};

/// Short defensive per-request timeout so an unresponsive external provider never stalls the UI.
pub const PROVIDER_REQUEST_TIMEOUT: Duration = Duration::from_secs(6);
pub const DEFAULT_FAILURE_THRESHOLD: u32 = 3;
pub const DEFAULT_OPEN_COOLDOWN: Duration = Duration::from_secs(60);
const MIN_COOLDOWN: Duration = Duration::from_secs(5);
const MAX_COOLDOWN: Duration = Duration::from_secs(15 * 60);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ProviderId {
    Anilist,
    Tmdb,
    Fanart,
    IdMapping,
    KaraMoe,
}

impl ProviderId {
    pub const ALL: [ProviderId; 5] = [
        ProviderId::Anilist,
        ProviderId::Tmdb,
        ProviderId::Fanart,
        ProviderId::IdMapping,
        ProviderId::KaraMoe,
    ];

    pub const fn as_str(self) -> &'static str {
        match self {
            ProviderId::Anilist => "anilist",
            ProviderId::Tmdb => "tmdb",
            ProviderId::Fanart => "fanart",
            ProviderId::IdMapping => "id_mapping",
            ProviderId::KaraMoe => "kara.moe",
        }
    }

    pub fn from_name(name: &str) -> Option<Self> {
        match name.trim().to_ascii_lowercase().as_str() {
            "anilist" => Some(ProviderId::Anilist),
            "tmdb" => Some(ProviderId::Tmdb),
            "fanart" | "fanarttv" | "fanart.tv" => Some(ProviderId::Fanart),
            "id_mapping" | "id-mapping" | "anizip" | "ids" => Some(ProviderId::IdMapping),
            "kara.moe" | "karamoe" | "kara_moe" | "ost" => Some(ProviderId::KaraMoe),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum CircuitHealth {
    Ok,
    Degraded,
    Open,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderCircuitSnapshot {
    pub provider: &'static str,
    pub state: CircuitHealth,
    pub retry_in_sec: u64,
    pub consecutive_failures: u32,
    pub total_failures: u64,
    pub total_successes: u64,
    pub last_error: Option<String>,
}

#[derive(Debug)]
enum BreakerPhase {
    Closed,
    Open { until: Instant },
    HalfOpen { probe_in_flight: bool },
}

#[derive(Debug)]
struct BreakerInner {
    phase: BreakerPhase,
    consecutive_failures: u32,
    total_failures: u64,
    total_successes: u64,
    last_error: Option<String>,
}

impl Default for BreakerInner {
    fn default() -> Self {
        Self {
            phase: BreakerPhase::Closed,
            consecutive_failures: 0,
            total_failures: 0,
            total_successes: 0,
            last_error: None,
        }
    }
}

/// Independent, lock-light per-provider circuit breaker.
/// Opens after `failure_threshold` consecutive transient failures (network, timeout, HTTP 5xx/429)
/// for `open_cooldown` (or `Retry-After`), failing fast in <1ms while open, then permits a single
/// half-open probe once cooldown elapses.
#[derive(Debug)]
pub struct ProviderCircuitBreaker {
    provider: ProviderId,
    failure_threshold: u32,
    open_cooldown: Duration,
    inner: Mutex<BreakerInner>,
}

/// Guard returned when a request is permitted. If a half-open probe is dropped without recording
/// either success or failure (e.g., task cancelled), `Drop` releases the half-open slot cleanly.
pub struct CircuitPermit<'a> {
    breaker: &'a ProviderCircuitBreaker,
    is_half_open_probe: bool,
    settled: bool,
}

impl<'a> CircuitPermit<'a> {
    pub fn record_success(mut self) {
        self.settled = true;
        self.breaker.record_success();
    }

    pub fn record_failure(mut self, reason: impl Into<String>, retry_after: Option<Duration>) {
        self.settled = true;
        self.breaker.record_failure(reason, retry_after);
    }

    pub fn record_status(mut self, status: StatusCode, headers: &HeaderMap) {
        self.settled = true;
        if status.is_success() || status == StatusCode::NOT_FOUND {
            self.breaker.record_success();
        } else if status == StatusCode::TOO_MANY_REQUESTS || status.is_server_error() {
            let retry = if status == StatusCode::TOO_MANY_REQUESTS {
                parse_retry_after(headers)
            } else {
                None
            };
            self.breaker
                .record_failure(format!("HTTP {}", status.as_u16()), retry);
        } else {
            // Non-transient 4xx (e.g. 400/401/403) shouldn't permanently hold a half-open probe.
            self.breaker.release_half_open_without_change();
        }
    }
}

impl Drop for CircuitPermit<'_> {
    fn drop(&mut self) {
        if !self.settled && self.is_half_open_probe {
            self.breaker.release_half_open_without_change();
        }
    }
}

impl ProviderCircuitBreaker {
    pub fn new(provider: ProviderId) -> Self {
        Self::with_config(provider, DEFAULT_FAILURE_THRESHOLD, DEFAULT_OPEN_COOLDOWN)
    }

    pub fn with_config(
        provider: ProviderId,
        failure_threshold: u32,
        open_cooldown: Duration,
    ) -> Self {
        Self {
            provider,
            failure_threshold: failure_threshold.max(1),
            open_cooldown: open_cooldown.clamp(MIN_COOLDOWN, MAX_COOLDOWN),
            inner: Mutex::new(BreakerInner::default()),
        }
    }

    pub fn provider(&self) -> ProviderId {
        self.provider
    }

    /// Fast (<1ms) check before dispatching an upstream call.
    /// Returns `Ok(permit)` if allowed, or `Err(retry_in_sec)` if the circuit is currently open.
    pub fn try_acquire(&self) -> Result<CircuitPermit<'_>, u64> {
        let now = Instant::now();
        let mut guard = self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        match guard.phase {
            BreakerPhase::Closed => Ok(CircuitPermit {
                breaker: self,
                is_half_open_probe: false,
                settled: false,
            }),
            BreakerPhase::Open { until } => {
                if now < until {
                    let retry_in = until
                        .saturating_duration_since(now)
                        .as_secs()
                        .max(1);
                    return Err(retry_in);
                }
                guard.phase = BreakerPhase::HalfOpen {
                    probe_in_flight: true,
                };
                Ok(CircuitPermit {
                    breaker: self,
                    is_half_open_probe: true,
                    settled: false,
                })
            }
            BreakerPhase::HalfOpen { probe_in_flight } => {
                if probe_in_flight {
                    Err(1)
                } else {
                    guard.phase = BreakerPhase::HalfOpen {
                        probe_in_flight: true,
                    };
                    Ok(CircuitPermit {
                        breaker: self,
                        is_half_open_probe: true,
                        settled: false,
                    })
                }
            }
        }
    }

    /// Lightweight read-only check whether the circuit is currently open.
    pub fn is_open(&self) -> bool {
        let now = Instant::now();
        let guard = self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        matches!(guard.phase, BreakerPhase::Open { until } if now < until)
    }

    pub fn record_success(&self) {
        let mut guard = self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let was_open_or_half = !matches!(guard.phase, BreakerPhase::Closed);
        guard.phase = BreakerPhase::Closed;
        guard.consecutive_failures = 0;
        guard.total_successes = guard.total_successes.saturating_add(1);
        guard.last_error = None;
        if was_open_or_half {
            info!(provider = self.provider.as_str(), "circuit breaker closed (provider recovered)");
        }
    }

    pub fn record_failure(&self, reason: impl Into<String>, retry_after: Option<Duration>) {
        let reason = reason.into();
        let now = Instant::now();
        let mut guard = self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        guard.consecutive_failures = guard.consecutive_failures.saturating_add(1);
        guard.total_failures = guard.total_failures.saturating_add(1);
        guard.last_error = Some(reason.clone());

        let was_half_open = matches!(guard.phase, BreakerPhase::HalfOpen { .. });
        let is_explicit_rate_limit = retry_after.is_some();

        if was_half_open
            || guard.consecutive_failures >= self.failure_threshold
            || is_explicit_rate_limit
        {
            let cooldown = retry_after
                .unwrap_or(self.open_cooldown)
                .clamp(MIN_COOLDOWN, MAX_COOLDOWN);
            guard.phase = BreakerPhase::Open {
                until: now + cooldown,
            };
            warn!(
                provider = self.provider.as_str(),
                consecutive_failures = guard.consecutive_failures,
                cooldown_secs = cooldown.as_secs(),
                reason = %reason,
                "circuit breaker opened"
            );
        }
    }

    fn release_half_open_without_change(&self) {
        let mut guard = self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let BreakerPhase::HalfOpen { probe_in_flight } = &mut guard.phase {
            *probe_in_flight = false;
        }
    }

    pub fn reset(&self) {
        let mut guard = self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.phase = BreakerPhase::Closed;
        guard.consecutive_failures = 0;
        guard.last_error = None;
    }

    pub fn snapshot(&self) -> ProviderCircuitSnapshot {
        let now = Instant::now();
        let guard = self
            .inner
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        let (state, retry_in_sec) = match guard.phase {
            BreakerPhase::Open { until } if now < until => (
                CircuitHealth::Open,
                until.saturating_duration_since(now).as_secs().max(1),
            ),
            BreakerPhase::Open { .. } | BreakerPhase::HalfOpen { .. } => {
                (CircuitHealth::Degraded, 0)
            }
            BreakerPhase::Closed if guard.consecutive_failures > 0 => {
                (CircuitHealth::Degraded, 0)
            }
            BreakerPhase::Closed => (CircuitHealth::Ok, 0),
        };

        ProviderCircuitSnapshot {
            provider: self.provider.as_str(),
            state,
            retry_in_sec,
            consecutive_failures: guard.consecutive_failures,
            total_failures: guard.total_failures,
            total_successes: guard.total_successes,
            last_error: guard.last_error.clone(),
        }
    }
}

pub struct ProviderCircuitRegistry {
    pub anilist: ProviderCircuitBreaker,
    pub tmdb: ProviderCircuitBreaker,
    pub fanart: ProviderCircuitBreaker,
    pub id_mapping: ProviderCircuitBreaker,
    pub kara_moe: ProviderCircuitBreaker,
}

impl ProviderCircuitRegistry {
    fn new() -> Self {
        Self {
            anilist: ProviderCircuitBreaker::new(ProviderId::Anilist),
            tmdb: ProviderCircuitBreaker::new(ProviderId::Tmdb),
            fanart: ProviderCircuitBreaker::new(ProviderId::Fanart),
            id_mapping: ProviderCircuitBreaker::new(ProviderId::IdMapping),
            kara_moe: ProviderCircuitBreaker::new(ProviderId::KaraMoe),
        }
    }

    pub fn get(&self, provider: ProviderId) -> &ProviderCircuitBreaker {
        match provider {
            ProviderId::Anilist => &self.anilist,
            ProviderId::Tmdb => &self.tmdb,
            ProviderId::Fanart => &self.fanart,
            ProviderId::IdMapping => &self.id_mapping,
            ProviderId::KaraMoe => &self.kara_moe,
        }
    }

    pub fn any_open(&self) -> bool {
        self.anilist.is_open()
            || self.tmdb.is_open()
            || self.fanart.is_open()
            || self.id_mapping.is_open()
    }

    pub fn reset_all(&self) {
        self.anilist.reset();
        self.tmdb.reset();
        self.fanart.reset();
        self.id_mapping.reset();
        self.kara_moe.reset();
    }

    pub fn reset_provider(&self, provider: ProviderId) {
        self.get(provider).reset();
    }

    pub fn snapshot(&self) -> HashMap<&'static str, ProviderCircuitSnapshot> {
        let mut map = HashMap::with_capacity(5);
        for id in ProviderId::ALL {
            map.insert(id.as_str(), self.get(id).snapshot());
        }
        map
    }
}

static REGISTRY: OnceLock<ProviderCircuitRegistry> = OnceLock::new();

pub fn circuit_breakers() -> &'static ProviderCircuitRegistry {
    REGISTRY.get_or_init(ProviderCircuitRegistry::new)
}

pub fn parse_retry_after(headers: &HeaderMap) -> Option<Duration> {
    let raw = headers
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|value| value.to_str().ok())
        .map(str::trim)?;
    if let Ok(seconds) = raw.parse::<u64>() {
        return Some(Duration::from_secs(seconds.max(1)));
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn independent_breakers_isolate_provider_outages() {
        let registry = ProviderCircuitRegistry::new();

        // Fail Fanart 3 times consecutively -> opens Fanart only
        for i in 0..DEFAULT_FAILURE_THRESHOLD {
            let permit = registry.fanart.try_acquire().expect("fanart closed");
            permit.record_failure(format!("timeout #{i}"), None);
        }

        assert_eq!(registry.fanart.snapshot().state, CircuitHealth::Open);
        assert!(registry.fanart.try_acquire().is_err());

        // AniList, TMDB and id_mapping MUST stay completely unaffected
        assert_eq!(registry.anilist.snapshot().state, CircuitHealth::Ok);
        assert_eq!(registry.tmdb.snapshot().state, CircuitHealth::Ok);
        assert_eq!(registry.id_mapping.snapshot().state, CircuitHealth::Ok);
        assert!(registry.anilist.try_acquire().is_ok());
        assert!(registry.tmdb.try_acquire().is_ok());
        assert!(registry.id_mapping.try_acquire().is_ok());
    }

    #[test]
    fn opens_after_threshold_and_closes_after_half_open_success() {
        let breaker =
            ProviderCircuitBreaker::with_config(ProviderId::Anilist, 3, Duration::from_secs(5));

        breaker.try_acquire().unwrap().record_failure("err1", None);
        assert_eq!(breaker.snapshot().state, CircuitHealth::Degraded);

        breaker.try_acquire().unwrap().record_failure("err2", None);
        assert_eq!(breaker.snapshot().state, CircuitHealth::Degraded);

        breaker.try_acquire().unwrap().record_failure("err3", None);
        let snap = breaker.snapshot();
        assert_eq!(snap.state, CircuitHealth::Open);
        assert!(snap.retry_in_sec >= 1);
        assert!(breaker.try_acquire().is_err());

        // Force cooldown expiry to exercise half-open probe
        {
            let mut inner = breaker.inner.lock().unwrap();
            inner.phase = BreakerPhase::Open {
                until: Instant::now() - Duration::from_secs(1),
            };
        }

        let probe = breaker.try_acquire().expect("half-open allows 1 probe");
        // Second concurrent caller rejected while probe is in flight
        assert!(breaker.try_acquire().is_err());

        probe.record_success();
        assert_eq!(breaker.snapshot().state, CircuitHealth::Ok);
        assert_eq!(breaker.snapshot().consecutive_failures, 0);
        assert!(breaker.try_acquire().is_ok());
    }

    #[test]
    fn respects_retry_after_header_on_429() {
        let breaker = ProviderCircuitBreaker::new(ProviderId::Tmdb);
        let mut headers = HeaderMap::new();
        headers.insert(reqwest::header::RETRY_AFTER, "120".parse().unwrap());

        breaker
            .try_acquire()
            .unwrap()
            .record_status(StatusCode::TOO_MANY_REQUESTS, &headers);

        let snap = breaker.snapshot();
        assert_eq!(snap.state, CircuitHealth::Open);
        assert!(snap.retry_in_sec >= 115 && snap.retry_in_sec <= 120);
    }
}
