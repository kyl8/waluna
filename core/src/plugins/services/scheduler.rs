use std::{
    collections::{HashMap, HashSet},
    fs,
    path::PathBuf,
    sync::{Arc, RwLock},
};

use std::str::FromStr;

use cron::Schedule;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::plugins::types::validate_plugin_id;

const SCHEDULES_FILE: &str = "__schedules.json";
const MIN_INTERVAL_SECONDS: u64 = 60;
const MAX_INTERVAL_SECONDS: u64 = 366 * 24 * 60 * 60;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginScheduleStatus {
    pub id: String,
    pub hook: String,
    pub interval_seconds: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cron: Option<String>,
    #[serde(default)]
    pub run_on_register: bool,
    pub registered_at: i64,
    pub updated_at: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_run_at: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_run_at: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_success_at: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_error_at: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_error: Option<String>,
    #[serde(default)]
    pub run_count: u64,
    #[serde(default)]
    pub success_count: u64,
    #[serde(default)]
    pub failure_count: u64,
    #[serde(default)]
    pub running: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginScheduleDue {
    pub plugin_id: String,
    pub schedule: PluginScheduleStatus,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PluginScheduleRegisterInput {
    id: String,
    hook: String,
    #[serde(default)]
    every: Option<String>,
    #[serde(default)]
    interval_seconds: Option<u64>,
    #[serde(default)]
    every_seconds: Option<u64>,
    #[serde(default)]
    seconds: Option<u64>,
    #[serde(default)]
    cron: Option<String>,
    #[serde(default)]
    run_on_register: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PluginScheduleFile {
    #[serde(default)]
    schedules: Vec<PluginScheduleStatus>,
}

#[derive(Clone)]
pub struct PluginScheduler {
    storage_root: PathBuf,
    schedules_by_plugin: Arc<RwLock<HashMap<String, HashMap<String, PluginScheduleStatus>>>>,
}

impl PluginScheduler {
    pub fn new(storage_root: impl Into<PathBuf>) -> Self {
        Self {
            storage_root: storage_root.into(),
            schedules_by_plugin: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    pub fn load_plugin(&self, plugin_id: &str) -> Result<(), String> {
        validate_plugin_id(plugin_id)?;
        let now = now_ts();
        let path = self.schedule_file(plugin_id);
        let mut schedules = if path.exists() {
            let raw = fs::read_to_string(&path)
                .map_err(|err| format!("failed to read {}: {}", path.display(), err))?;
            let file: PluginScheduleFile = serde_json::from_str(&raw)
                .map_err(|err| format!("invalid schedule file {}: {}", path.display(), err))?;
            file.schedules
        } else {
            Vec::new()
        };

        for schedule in &mut schedules {
            if schedule.running {
                schedule.running = false;
                schedule.last_error_at = Some(now);
                schedule.last_error =
                    Some("schedule was interrupted before completion".to_string());
                schedule.failure_count = schedule.failure_count.saturating_add(1);
                schedule.next_run_at = Some(now);
                schedule.updated_at = now;
            }
        }

        let map = schedules
            .into_iter()
            .filter_map(|schedule| {
                if validate_schedule_id(&schedule.id).is_ok()
                    && validate_hook_name(&schedule.hook).is_ok()
                {
                    Some((schedule.id.clone(), schedule))
                } else {
                    None
                }
            })
            .collect::<HashMap<_, _>>();

        self.schedules_by_plugin
            .write()
            .map_err(|_| "plugin scheduler lock poisoned".to_string())?
            .insert(plugin_id.to_string(), map);

        Ok(())
    }

    pub fn retain_plugins(&self, plugin_ids: impl IntoIterator<Item = String>) {
        let keep = plugin_ids.into_iter().collect::<HashSet<_>>();
        if let Ok(mut schedules_by_plugin) = self.schedules_by_plugin.write() {
            schedules_by_plugin.retain(|plugin_id, _| keep.contains(plugin_id));
        }
    }

    pub fn clear_plugin(&self, plugin_id: &str) {
        if let Ok(mut schedules_by_plugin) = self.schedules_by_plugin.write() {
            schedules_by_plugin.remove(plugin_id);
        }
    }

    pub fn register_from_value(
        &self,
        plugin_id: &str,
        value: Value,
    ) -> Result<PluginScheduleStatus, String> {
        let input: PluginScheduleRegisterInput = serde_json::from_value(value)
            .map_err(|err| format!("invalid schedule options: {}", err))?;
        self.register(plugin_id, input)
    }

    pub fn unregister(&self, plugin_id: &str, schedule_id: &str) -> Result<bool, String> {
        validate_plugin_id(plugin_id)?;
        let schedule_id = validate_schedule_id(schedule_id)?;
        let schedules = {
            let mut schedules_by_plugin = self
                .schedules_by_plugin
                .write()
                .map_err(|_| "plugin scheduler lock poisoned".to_string())?;
            let schedules = schedules_by_plugin
                .entry(plugin_id.to_string())
                .or_default();
            let removed = schedules.remove(&schedule_id).is_some();
            if !removed {
                return Ok(false);
            }
            schedules.values().cloned().collect::<Vec<_>>()
        };
        self.persist(plugin_id, schedules)?;
        Ok(true)
    }

    pub fn status(
        &self,
        plugin_id: &str,
        schedule_id: Option<&str>,
    ) -> Result<Vec<PluginScheduleStatus>, String> {
        validate_plugin_id(plugin_id)?;
        let schedules_by_plugin = self
            .schedules_by_plugin
            .read()
            .map_err(|_| "plugin scheduler lock poisoned".to_string())?;
        let Some(schedules) = schedules_by_plugin.get(plugin_id) else {
            return Ok(Vec::new());
        };

        let mut values = if let Some(schedule_id) = schedule_id {
            let schedule_id = validate_schedule_id(schedule_id)?;
            schedules
                .get(&schedule_id)
                .cloned()
                .into_iter()
                .collect::<Vec<_>>()
        } else {
            schedules.values().cloned().collect::<Vec<_>>()
        };
        values.sort_by(|a, b| a.id.cmp(&b.id));
        Ok(values)
    }

    pub fn due(&self, now: i64) -> Vec<PluginScheduleDue> {
        let schedules_by_plugin = match self.schedules_by_plugin.read() {
            Ok(schedules) => schedules,
            Err(_) => return Vec::new(),
        };

        let mut due = schedules_by_plugin
            .iter()
            .flat_map(|(plugin_id, schedules)| {
                schedules.values().filter_map(move |schedule| {
                    if schedule.running {
                        return None;
                    }
                    let next_run_at = schedule.next_run_at?;
                    if next_run_at <= now {
                        Some(PluginScheduleDue {
                            plugin_id: plugin_id.clone(),
                            schedule: schedule.clone(),
                        })
                    } else {
                        None
                    }
                })
            })
            .collect::<Vec<_>>();
        due.sort_by(|a, b| {
            a.schedule
                .next_run_at
                .cmp(&b.schedule.next_run_at)
                .then_with(|| a.plugin_id.cmp(&b.plugin_id))
                .then_with(|| a.schedule.id.cmp(&b.schedule.id))
        });
        due
    }

    pub fn mark_running(
        &self,
        plugin_id: &str,
        schedule_id: &str,
        now: i64,
    ) -> Result<Option<PluginScheduleStatus>, String> {
        validate_plugin_id(plugin_id)?;
        let schedule_id = validate_schedule_id(schedule_id)?;
        let (status, schedules) = {
            let mut schedules_by_plugin = self
                .schedules_by_plugin
                .write()
                .map_err(|_| "plugin scheduler lock poisoned".to_string())?;
            let Some(schedules) = schedules_by_plugin.get_mut(plugin_id) else {
                return Ok(None);
            };
            let Some(schedule) = schedules.get_mut(&schedule_id) else {
                return Ok(None);
            };
            if schedule.running {
                return Ok(None);
            }
            schedule.running = true;
            schedule.last_run_at = Some(now);
            schedule.run_count = schedule.run_count.saturating_add(1);
            schedule.updated_at = now;
            let status = schedule.clone();
            let schedules = schedules.values().cloned().collect::<Vec<_>>();
            (status, schedules)
        };

        self.persist(plugin_id, schedules)?;
        Ok(Some(status))
    }

    pub fn mark_success_with_reschedule(
        &self,
        plugin_id: &str,
        schedule_id: &str,
        now: i64,
        reschedule: bool,
    ) -> Result<Option<PluginScheduleStatus>, String> {
        self.update_schedule(plugin_id, schedule_id, |schedule| {
            schedule.running = false;
            schedule.last_success_at = Some(now);
            schedule.last_error = None;
            schedule.success_count = schedule.success_count.saturating_add(1);
            if reschedule {
                schedule.next_run_at = Some(next_run_for_schedule(
                    now,
                    schedule.interval_seconds,
                    schedule.cron.as_deref(),
                ));
            }
            schedule.updated_at = now;
        })
    }

    pub fn mark_error_with_reschedule(
        &self,
        plugin_id: &str,
        schedule_id: &str,
        now: i64,
        error: String,
        reschedule: bool,
    ) -> Result<Option<PluginScheduleStatus>, String> {
        self.update_schedule(plugin_id, schedule_id, |schedule| {
            schedule.running = false;
            schedule.last_error_at = Some(now);
            schedule.last_error = Some(trim_error(&error));
            schedule.failure_count = schedule.failure_count.saturating_add(1);
            if reschedule {
                schedule.next_run_at = Some(next_run_for_schedule(
                    now,
                    schedule.interval_seconds,
                    schedule.cron.as_deref(),
                ));
            }
            schedule.updated_at = now;
        })
    }

    fn register(
        &self,
        plugin_id: &str,
        input: PluginScheduleRegisterInput,
    ) -> Result<PluginScheduleStatus, String> {
        validate_plugin_id(plugin_id)?;
        let id = validate_schedule_id(&input.id)?;
        let hook = validate_hook_name(&input.hook)?;
        let cron_expr = match input.cron.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(expr) => {
                let normalized = normalize_cron_expr(expr)?;
                Schedule::from_str(&normalized)
                    .map_err(|e| format!("invalid cron expression '{expr}': {e}"))?;
                Some(normalized)
            }
            None => None,
        };
        let interval_seconds = if cron_expr.is_some() {
            input
                .interval_seconds
                .or(input.every_seconds)
                .or(input.seconds)
                .unwrap_or(0)
        } else {
            parse_interval_seconds(&input)?
        };
        let now = now_ts();

        let (status, schedules) = {
            let mut schedules_by_plugin = self
                .schedules_by_plugin
                .write()
                .map_err(|_| "plugin scheduler lock poisoned".to_string())?;
            let schedules = schedules_by_plugin
                .entry(plugin_id.to_string())
                .or_default();
            let status = match schedules.get_mut(&id) {
                Some(existing) => {
                    existing.hook = hook;
                    existing.interval_seconds = interval_seconds;
                    existing.cron = cron_expr;
                    existing.run_on_register = input.run_on_register;
                    existing.updated_at = now;
                    if existing.next_run_at.is_none() {
                        existing.next_run_at = Some(next_run_for_schedule(
                            now,
                            interval_seconds,
                            existing.cron.as_deref(),
                        ));
                    }
                    existing.clone()
                }
                None => {
                    let next = if input.run_on_register {
                        now
                    } else {
                        next_run_for_schedule(now, interval_seconds, cron_expr.as_deref())
                    };
                    let status = PluginScheduleStatus {
                        id: id.clone(),
                        hook,
                        interval_seconds,
                        cron: cron_expr,
                        run_on_register: input.run_on_register,
                        registered_at: now,
                        updated_at: now,
                        next_run_at: Some(next),
                        last_run_at: None,
                        last_success_at: None,
                        last_error_at: None,
                        last_error: None,
                        run_count: 0,
                        success_count: 0,
                        failure_count: 0,
                        running: false,
                    };
                    schedules.insert(id, status.clone());
                    status
                }
            };
            let schedules = schedules.values().cloned().collect::<Vec<_>>();
            (status, schedules)
        };

        self.persist(plugin_id, schedules)?;
        Ok(status)
    }

    fn update_schedule(
        &self,
        plugin_id: &str,
        schedule_id: &str,
        update: impl FnOnce(&mut PluginScheduleStatus),
    ) -> Result<Option<PluginScheduleStatus>, String> {
        validate_plugin_id(plugin_id)?;
        let schedule_id = validate_schedule_id(schedule_id)?;
        let (status, schedules) = {
            let mut schedules_by_plugin = self
                .schedules_by_plugin
                .write()
                .map_err(|_| "plugin scheduler lock poisoned".to_string())?;
            let Some(schedules) = schedules_by_plugin.get_mut(plugin_id) else {
                return Ok(None);
            };
            let Some(schedule) = schedules.get_mut(&schedule_id) else {
                return Ok(None);
            };
            update(schedule);
            let status = schedule.clone();
            let schedules = schedules.values().cloned().collect::<Vec<_>>();
            (status, schedules)
        };

        self.persist(plugin_id, schedules)?;
        Ok(Some(status))
    }

    fn schedule_file(&self, plugin_id: &str) -> PathBuf {
        self.storage_root.join(plugin_id).join(SCHEDULES_FILE)
    }

    fn persist(
        &self,
        plugin_id: &str,
        mut schedules: Vec<PluginScheduleStatus>,
    ) -> Result<(), String> {
        schedules.sort_by(|a, b| a.id.cmp(&b.id));
        let path = self.schedule_file(plugin_id);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|err| err.to_string())?;
        }
        let file = PluginScheduleFile { schedules };
        let bytes = serde_json::to_vec_pretty(&file).map_err(|err| err.to_string())?;
        fs::write(&path, bytes)
            .map_err(|err| format!("failed to write {}: {}", path.display(), err))
    }
}

fn now_ts() -> i64 {
    chrono::Utc::now().timestamp()
}

fn next_run_at(now: i64, interval_seconds: u64) -> i64 {
    now.saturating_add(interval_seconds.min(i64::MAX as u64) as i64)
}

fn normalize_cron_expr(expr: &str) -> Result<String, String> {
    let parts: Vec<&str> = expr.split_whitespace().collect();
    match parts.len() {
        5 => Ok(format!("0 {}", parts.join(" "))),
        6 | 7 => Ok(parts.join(" ")),
        _ => Err(format!(
            "cron expression must have 5, 6, or 7 fields (got {})",
            parts.len()
        )),
    }
}

fn next_run_for_schedule(now: i64, interval_seconds: u64, cron_expr: Option<&str>) -> i64 {
    if let Some(expr) = cron_expr {
        if let Ok(schedule) = Schedule::from_str(expr) {
            if let Some(dt) = chrono::DateTime::<chrono::Utc>::from_timestamp(now, 0) {
                if let Some(next) = schedule.after(&dt).next() {
                    return next.timestamp();
                }
            }
        }
    }
    next_run_at(now, interval_seconds.max(MIN_INTERVAL_SECONDS))
}

fn validate_schedule_id(id: &str) -> Result<String, String> {
    let trimmed = id.trim();
    if trimmed.is_empty() {
        return Err("schedule.id is required".to_string());
    }
    if trimmed.len() > 80 {
        return Err("schedule.id is too long".to_string());
    }
    if !trimmed
        .chars()
        .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.'))
    {
        return Err(
            "schedule.id must contain only letters, numbers, dots, hyphens or underscores"
                .to_string(),
        );
    }
    Ok(trimmed.to_string())
}

fn validate_hook_name(hook: &str) -> Result<String, String> {
    let trimmed = hook.trim();
    if trimmed.is_empty() {
        return Err("schedule.hook is required".to_string());
    }
    if trimmed.len() > 120 {
        return Err("schedule.hook is too long".to_string());
    }
    if !trimmed
        .chars()
        .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-' | '.'))
    {
        return Err("schedule.hook contains invalid characters".to_string());
    }
    Ok(trimmed.to_string())
}

fn parse_interval_seconds(input: &PluginScheduleRegisterInput) -> Result<u64, String> {
    let value = input
        .interval_seconds
        .or(input.every_seconds)
        .or(input.seconds)
        .or_else(|| {
            input
                .every
                .as_deref()
                .and_then(|value| parse_duration_seconds(value).ok())
        })
        .ok_or_else(|| "schedule.every or schedule.intervalSeconds is required".to_string())?;

    if !(MIN_INTERVAL_SECONDS..=MAX_INTERVAL_SECONDS).contains(&value) {
        return Err(format!(
            "schedule interval must be between {} and {} seconds",
            MIN_INTERVAL_SECONDS, MAX_INTERVAL_SECONDS
        ));
    }
    Ok(value)
}

fn parse_duration_seconds(value: &str) -> Result<u64, String> {
    let trimmed = value.trim().to_ascii_lowercase();
    if trimmed.is_empty() {
        return Err("empty duration".to_string());
    }
    if let Ok(seconds) = trimmed.parse::<u64>() {
        return Ok(seconds);
    }

    let mut digits = String::new();
    let mut unit = String::new();
    for ch in trimmed.chars() {
        if ch.is_ascii_digit() {
            if !unit.trim().is_empty() {
                return Err("invalid duration".to_string());
            }
            digits.push(ch);
        } else if !ch.is_whitespace() {
            unit.push(ch);
        }
    }

    let amount = digits
        .parse::<u64>()
        .map_err(|_| "duration amount is required".to_string())?;
    let multiplier = match unit.as_str() {
        "s" | "sec" | "secs" | "second" | "seconds" => 1,
        "m" | "min" | "mins" | "minute" | "minutes" => 60,
        "h" | "hr" | "hrs" | "hour" | "hours" => 60 * 60,
        "d" | "day" | "days" => 24 * 60 * 60,
        "w" | "week" | "weeks" => 7 * 24 * 60 * 60,
        "mo" | "month" | "months" | "mes" | "meses" => 30 * 24 * 60 * 60,
        _ => return Err(format!("unsupported duration unit '{}'", unit)),
    };
    amount
        .checked_mul(multiplier)
        .ok_or_else(|| "duration is too large".to_string())
}

fn trim_error(error: &str) -> String {
    const MAX_ERROR_LEN: usize = 800;
    let trimmed = error.trim();
    if trimmed.chars().count() <= MAX_ERROR_LEN {
        trimmed.to_string()
    } else {
        format!(
            "{}...",
            trimmed.chars().take(MAX_ERROR_LEN).collect::<String>()
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_root(label: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "waluna-plugin-scheduler-{}-{}-{}",
            label,
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ))
    }

    #[test]
    fn registers_and_persists_monthly_schedule() {
        let root = temp_root("register");
        let scheduler = PluginScheduler::new(&root);
        scheduler.load_plugin("cr_avatars").unwrap();

        let status = scheduler
            .register_from_value(
                "cr_avatars",
                serde_json::json!({
                    "id": "refresh",
                    "hook": "on_refresh",
                    "every": "1mo"
                }),
            )
            .unwrap();

        assert_eq!(status.interval_seconds, 30 * 24 * 60 * 60);
        assert!(root.join("cr_avatars").join(SCHEDULES_FILE).exists());

        let reloaded = PluginScheduler::new(&root);
        reloaded.load_plugin("cr_avatars").unwrap();
        assert_eq!(reloaded.status("cr_avatars", None).unwrap().len(), 1);

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn run_on_register_is_immediately_due() {
        let root = temp_root("due");
        let scheduler = PluginScheduler::new(&root);
        scheduler.load_plugin("p").unwrap();
        scheduler
            .register_from_value(
                "p",
                serde_json::json!({
                    "id": "job",
                    "hook": "on_job",
                    "intervalSeconds": 60,
                    "runOnRegister": true
                }),
            )
            .unwrap();

        assert_eq!(scheduler.due(now_ts()).len(), 1);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn manual_success_preserves_next_run_at() {
        let root = temp_root("manual");
        let scheduler = PluginScheduler::new(&root);
        scheduler.load_plugin("p").unwrap();
        let status = scheduler
            .register_from_value(
                "p",
                serde_json::json!({
                    "id": "job",
                    "hook": "on_job",
                    "intervalSeconds": 3600
                }),
            )
            .unwrap();
        let next_run_at = status.next_run_at.unwrap();

        scheduler
            .mark_running("p", "job", now_ts())
            .unwrap()
            .unwrap();
        let finished_at = now_ts().saturating_add(5);
        let status = scheduler
            .mark_success_with_reschedule("p", "job", finished_at, false)
            .unwrap()
            .unwrap();

        assert_eq!(status.next_run_at, Some(next_run_at));
        assert_eq!(status.last_success_at, Some(finished_at));
        assert!(!status.running);
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn registers_cron_schedule_with_five_fields() {
        let root = temp_root("cron");
        let scheduler = PluginScheduler::new(&root);
        scheduler.load_plugin("cron_plugin").unwrap();
        let status = scheduler
            .register_from_value(
                "cron_plugin",
                serde_json::json!({
                    "id": "hourly",
                    "hook": "on_hourly",
                    "cron": "0 * * * *"
                }),
            )
            .unwrap();
        assert_eq!(status.cron.as_deref(), Some("0 0 * * * *"));
        assert!(status.next_run_at.unwrap() > now_ts());
        scheduler.clear_plugin("cron_plugin");
        assert!(scheduler.status("cron_plugin", None).unwrap().is_empty());
        let _ = fs::remove_dir_all(root);
    }
}
