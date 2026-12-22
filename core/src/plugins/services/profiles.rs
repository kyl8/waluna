use std::{
    collections::{HashMap, HashSet},
    path::{Component, Path, PathBuf},
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};

use futures::stream::{self, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::json;
use tokio::sync::{RwLock, Semaphore};
use tracing::{debug, info, warn};

use crate::infra::http_client::SharedHttpClient;

const CR_AVATAR_BASE: &str = "https://static.crunchyroll.com/assets/avatar/170x170";
const CR_BANNER_BASE: &str = "https://static.crunchyroll.com/assets/wallpaper/1920x1080";
const PACK_DOWNLOAD_CONCURRENCY: usize = 6;
const PACK_MANIFEST_FLUSH_AVATARS: usize = 20;
const PACK_MANIFEST_FLUSH_BANNERS: usize = 6;
const PACK_WS_THROTTLE_MS: u64 = 120;

const AVATAR_ACCENTS: &[&str] = &[
    "oklch(0.74 0.13 32)",
    "oklch(0.75 0.11 145)",
    "oklch(0.72 0.13 255)",
    "oklch(0.78 0.1 82)",
    "oklch(0.71 0.14 330)",
    "oklch(0.75 0.1 205)",
    "oklch(0.72 0.12 18)",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileAvatar {
    pub id: String,
    pub name: String,
    pub accent: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileAvatarGroup {
    pub title: String,
    #[serde(default)]
    pub avatars: Vec<ProfileAvatar>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_plugin: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProfileAvatarManifest {
    #[serde(default)]
    groups: Vec<ProfileAvatarGroup>,
}

#[derive(Clone, Default)]
pub struct ProfileAvatarRegistry {
    groups_by_plugin: Arc<RwLock<HashMap<String, Vec<ProfileAvatarGroup>>>>,
}

impl ProfileAvatarRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register_groups_blocking(
        &self,
        plugin_id: &str,
        groups: Vec<ProfileAvatarGroup>,
    ) -> Result<usize, String> {
        let plugin_id = plugin_id.trim();
        if plugin_id.is_empty() {
            return Err("plugin id is required".to_string());
        }

        let groups = normalize_groups(plugin_id, groups);
        let count = groups.iter().map(|group| group.avatars.len()).sum();
        self.groups_by_plugin
            .blocking_write()
            .insert(plugin_id.to_string(), groups);
        Ok(count)
    }

    pub async fn register_groups(
        &self,
        plugin_id: &str,
        groups: Vec<ProfileAvatarGroup>,
    ) -> Result<usize, String> {
        let plugin_id = plugin_id.trim();
        if plugin_id.is_empty() {
            return Err("plugin id is required".to_string());
        }

        let groups = normalize_groups(plugin_id, groups);
        let count = groups.iter().map(|group| group.avatars.len()).sum();
        self.groups_by_plugin
            .write()
            .await
            .insert(plugin_id.to_string(), groups);
        Ok(count)
    }

    pub fn register_manifest_blocking(
        &self,
        plugin_id: &str,
        plugin_dir: &Path,
        manifest_file: &str,
    ) -> Result<usize, String> {
        let manifest_path = safe_plugin_file(plugin_dir, manifest_file)?;
        let raw = std::fs::read_to_string(&manifest_path)
            .map_err(|err| format!("failed to read {}: {}", manifest_path.display(), err))?;
        let groups = parse_avatar_groups(&raw)?;
        self.register_groups_blocking(plugin_id, groups)
    }

    pub async fn list_groups(&self) -> Vec<ProfileAvatarGroup> {
        let groups_by_plugin = self.groups_by_plugin.read().await;
        let mut plugin_ids: Vec<_> = groups_by_plugin.keys().cloned().collect();
        plugin_ids.sort();

        plugin_ids
            .into_iter()
            .flat_map(|plugin_id| {
                groups_by_plugin
                    .get(&plugin_id)
                    .cloned()
                    .unwrap_or_default()
            })
            .collect()
    }

    pub async fn clear_plugin(&self, plugin_id: &str) {
        self.groups_by_plugin.write().await.remove(plugin_id);
    }
}

// ============================================================================
// Profile Banners Registry
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileBanner {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileBannerGroup {
    pub title: String,
    #[serde(default)]
    pub banners: Vec<ProfileBanner>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_plugin: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProfileBannerManifest {
    #[serde(default)]
    groups: Vec<ProfileBannerGroup>,
}

#[derive(Clone, Default)]
pub struct ProfileBannerRegistry {
    groups_by_plugin: Arc<RwLock<HashMap<String, Vec<ProfileBannerGroup>>>>,
}

impl ProfileBannerRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register_groups_blocking(
        &self,
        plugin_id: &str,
        groups: Vec<ProfileBannerGroup>,
    ) -> Result<usize, String> {
        let plugin_id = plugin_id.trim();
        if plugin_id.is_empty() {
            return Err("plugin id is required".to_string());
        }

        let groups = normalize_banner_groups(plugin_id, groups);
        let count = groups.iter().map(|group| group.banners.len()).sum();
        self.groups_by_plugin
            .blocking_write()
            .insert(plugin_id.to_string(), groups);
        Ok(count)
    }

    pub async fn register_groups(
        &self,
        plugin_id: &str,
        groups: Vec<ProfileBannerGroup>,
    ) -> Result<usize, String> {
        let plugin_id = plugin_id.trim();
        if plugin_id.is_empty() {
            return Err("plugin id is required".to_string());
        }

        let groups = normalize_banner_groups(plugin_id, groups);
        let count = groups.iter().map(|group| group.banners.len()).sum();
        self.groups_by_plugin
            .write()
            .await
            .insert(plugin_id.to_string(), groups);
        Ok(count)
    }

    pub fn register_manifest_blocking(
        &self,
        plugin_id: &str,
        plugin_dir: &Path,
        manifest_file: &str,
    ) -> Result<usize, String> {
        let manifest_path = safe_plugin_file(plugin_dir, manifest_file)?;
        let raw = std::fs::read_to_string(&manifest_path)
            .map_err(|err| format!("failed to read {}: {}", manifest_path.display(), err))?;
        let groups = parse_banner_groups(&raw)?;
        self.register_groups_blocking(plugin_id, groups)
    }

    pub async fn list_groups(&self) -> Vec<ProfileBannerGroup> {
        let groups_by_plugin = self.groups_by_plugin.read().await;
        let mut plugin_ids: Vec<_> = groups_by_plugin.keys().cloned().collect();
        plugin_ids.sort();

        plugin_ids
            .into_iter()
            .flat_map(|plugin_id| {
                groups_by_plugin
                    .get(&plugin_id)
                    .cloned()
                    .unwrap_or_default()
            })
            .collect()
    }

    pub async fn clear_plugin(&self, plugin_id: &str) {
        self.groups_by_plugin.write().await.remove(plugin_id);
    }
}

// ============================================================================
// Background Pack Sync Service (Avatars & Banners)
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackSyncProgress {
    pub plugin_id: String,
    pub label: String,
    pub status: String, // "idle" | "running" | "done" | "error"
    pub downloaded: usize,
    pub skipped: usize,
    pub failed: usize,
    pub total: usize,
    pub completed: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub current_file: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub current_group: Option<String>,
    pub percent: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub updated_at: i64,
}

impl PackSyncProgress {
    fn idle(plugin_id: &str, label: &str) -> Self {
        Self {
            plugin_id: plugin_id.to_string(),
            label: label.to_string(),
            status: "idle".to_string(),
            downloaded: 0,
            skipped: 0,
            failed: 0,
            total: 0,
            completed: 0,
            current_file: None,
            current_group: None,
            percent: 0,
            error: None,
            updated_at: chrono::Utc::now().timestamp_millis(),
        }
    }

    fn recalc(&mut self) {
        self.completed = self.downloaded + self.skipped + self.failed;
        self.percent = compute_pack_percent(self.completed, self.total);
        self.updated_at = chrono::Utc::now().timestamp_millis();
    }
}

pub fn compute_pack_percent(completed: usize, total: usize) -> u8 {
    if total == 0 {
        return 0;
    }
    let pct = ((completed as u64) * 100) / (total as u64);
    pct.min(100) as u8
}

#[derive(Debug, Clone, Deserialize)]
struct SourcePackManifest {
    #[serde(default)]
    items: Vec<SourcePackGroup>,
    #[serde(default)]
    groups: Vec<SourcePackGroup>,
}

#[derive(Debug, Clone, Deserialize)]
struct SourcePackGroup {
    #[serde(default)]
    title: String,
    #[serde(default)]
    assets: Vec<SourcePackAsset>,
    #[serde(default)]
    avatars: Vec<SourcePackAsset>,
    #[serde(default)]
    banners: Vec<SourcePackAsset>,
}

#[derive(Debug, Clone, Deserialize)]
struct SourcePackAsset {
    #[serde(default)]
    id: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    name: String,
}

#[derive(Debug, Clone)]
struct PackAssetTask {
    group_title: String,
    file_name: String,
    display_name: String,
    rel_path: String,
    url: String,
}

#[derive(Debug, Clone, Copy)]
struct PackSpec {
    plugin_id: &'static str,
    label: &'static str,
    source_manifest: &'static str,
    output_manifest: &'static str,
    asset_dir: &'static str,
    base_url: &'static str,
    is_avatar: bool,
    flush_every: usize,
}

const CR_AVATARS_SPEC: PackSpec = PackSpec {
    plugin_id: "cr_avatars",
    label: "CR Avatars",
    source_manifest: "original-avatar.json",
    output_manifest: "avatars.json",
    asset_dir: "avatars",
    base_url: CR_AVATAR_BASE,
    is_avatar: true,
    flush_every: PACK_MANIFEST_FLUSH_AVATARS,
};

const CR_BANNERS_SPEC: PackSpec = PackSpec {
    plugin_id: "cr_banners",
    label: "CR Banners",
    source_manifest: "original-banner.json",
    output_manifest: "banners.json",
    asset_dir: "banners",
    base_url: CR_BANNER_BASE,
    is_avatar: false,
    flush_every: PACK_MANIFEST_FLUSH_BANNERS,
};

fn pack_spec_for(plugin_id: &str) -> Option<PackSpec> {
    match plugin_id.trim() {
        "cr_avatars" => Some(CR_AVATARS_SPEC),
        "cr_banners" => Some(CR_BANNERS_SPEC),
        _ => None,
    }
}

#[derive(Clone)]
pub struct ProfilePackSyncService {
    avatars: ProfileAvatarRegistry,
    banners: ProfileBannerRegistry,
    states: Arc<RwLock<HashMap<String, PackSyncProgress>>>,
    running: Arc<RwLock<HashSet<String>>>,
}

impl ProfilePackSyncService {
    pub fn new(avatars: ProfileAvatarRegistry, banners: ProfileBannerRegistry) -> Self {
        let mut initial = HashMap::new();
        initial.insert(
            CR_AVATARS_SPEC.plugin_id.to_string(),
            PackSyncProgress::idle(CR_AVATARS_SPEC.plugin_id, CR_AVATARS_SPEC.label),
        );
        initial.insert(
            CR_BANNERS_SPEC.plugin_id.to_string(),
            PackSyncProgress::idle(CR_BANNERS_SPEC.plugin_id, CR_BANNERS_SPEC.label),
        );
        Self {
            avatars,
            banners,
            states: Arc::new(RwLock::new(initial)),
            running: Arc::new(RwLock::new(HashSet::new())),
        }
    }

    pub async fn status_all(&self) -> Vec<PackSyncProgress> {
        let guard = self.states.read().await;
        let mut list: Vec<_> = guard.values().cloned().collect();
        list.sort_by(|a, b| a.plugin_id.cmp(&b.plugin_id));
        list
    }

    pub async fn sync_startup_packs(&self, plugin_manager: &crate::plugins::PluginManager) {
        for spec in [CR_AVATARS_SPEC, CR_BANNERS_SPEC] {
            let Some(plugin) = plugin_manager.get_plugin(spec.plugin_id).await else {
                continue;
            };
            if !plugin.manifest.enabled {
                continue;
            }
            let _ = self
                .trigger_sync(spec.plugin_id, plugin.plugin_dir, false)
                .await;
        }
    }

    pub async fn trigger_sync(
        &self,
        plugin_id: &str,
        plugin_dir: PathBuf,
        retry_failed: bool,
    ) -> Result<bool, String> {
        let Some(spec) = pack_spec_for(plugin_id) else {
            return Err(format!("Pacote de mídia '{}' não suportado", plugin_id));
        };

        {
            let mut running = self.running.write().await;
            if running.contains(spec.plugin_id) {
                return Ok(false);
            }
            running.insert(spec.plugin_id.to_string());
        }

        let source_path = plugin_dir.join(spec.source_manifest);
        let parsed = match parse_source_pack_manifest(&source_path, spec) {
            Ok(data) => data,
            Err(err) => {
                self.running.write().await.remove(spec.plugin_id);
                let mut prog = PackSyncProgress::idle(spec.plugin_id, spec.label);
                prog.status = "error".to_string();
                prog.error = Some(err.clone());
                self.set_and_emit(prog).await;
                return Err(err);
            }
        };

        let (group_order, tasks) = parsed;
        let total = tasks.len();
        let asset_root = plugin_dir.join(spec.asset_dir);
        let _ = std::fs::create_dir_all(&asset_root);

        // Immediately index any files already present on disk so the UI renders fast.
        let mut present_files = HashSet::new();
        let mut missing_tasks = Vec::new();
        for task in &tasks {
            let disk_path = asset_root.join(&task.file_name);
            if is_valid_cached_image(&disk_path) {
                present_files.insert(task.file_name.clone());
            } else {
                missing_tasks.push(task.clone());
            }
        }

        if let Err(err) = rebuild_and_register_pack(
            spec,
            &plugin_dir,
            &group_order,
            &tasks,
            &present_files,
            &self.avatars,
            &self.banners,
        )
        .await
        {
            warn!(plugin = spec.plugin_id, error = %err, "Failed to register initial pack manifest");
        }

        // Skip re-fetching previously 404'd entries unless manually triggered.
        let known_missing: HashSet<String> = if retry_failed {
            HashSet::new()
        } else {
            load_missing_filenames(&plugin_dir.join("refresh-missing.json"))
        };
        let to_download: Vec<PackAssetTask> = missing_tasks
            .into_iter()
            .filter(|t| !known_missing.contains(&t.file_name))
            .collect();

        if to_download.is_empty() {
            let skipped = present_files.len();
            let failed = total.saturating_sub(skipped);
            let mut prog = PackSyncProgress::idle(spec.plugin_id, spec.label);
            prog.status = "done".to_string();
            prog.total = total;
            prog.skipped = skipped;
            prog.failed = failed;
            prog.recalc();
            self.running.write().await.remove(spec.plugin_id);
            self.set_and_emit(prog).await;
            return Ok(false);
        }

        let initial_skipped = present_files.len();
        let initial_failed = total
            .saturating_sub(initial_skipped)
            .saturating_sub(to_download.len());

        let mut progress = PackSyncProgress::idle(spec.plugin_id, spec.label);
        progress.status = "running".to_string();
        progress.total = total;
        progress.skipped = initial_skipped;
        progress.failed = initial_failed;
        progress.current_group = to_download.first().map(|t| t.group_title.clone());
        progress.current_file = to_download.first().map(|t| t.file_name.clone());
        progress.recalc();
        self.set_and_emit(progress.clone()).await;

        let avatars = self.avatars.clone();
        let banners = self.banners.clone();
        let states = self.states.clone();
        let running = self.running.clone();

        tokio::spawn(async move {
            run_pack_download(
                spec,
                plugin_dir,
                group_order,
                tasks,
                to_download,
                present_files,
                known_missing,
                progress,
                avatars,
                banners,
                states,
                running,
            )
            .await;
        });

        Ok(true)
    }

    async fn set_and_emit(&self, progress: PackSyncProgress) {
        emit_pack_sync_ws(&progress);
        self.states
            .write()
            .await
            .insert(progress.plugin_id.clone(), progress);
    }
}

#[allow(clippy::too_many_arguments)]
async fn run_pack_download(
    spec: PackSpec,
    plugin_dir: PathBuf,
    group_order: Vec<String>,
    all_tasks: Vec<PackAssetTask>,
    to_download: Vec<PackAssetTask>,
    mut present_files: HashSet<String>,
    known_missing: HashSet<String>,
    mut progress: PackSyncProgress,
    avatars: ProfileAvatarRegistry,
    banners: ProfileBannerRegistry,
    states: Arc<RwLock<HashMap<String, PackSyncProgress>>>,
    running: Arc<RwLock<HashSet<String>>>,
) {
    let client = SharedHttpClient::global().await;
    let asset_root = plugin_dir.join(spec.asset_dir);
    let semaphore = Arc::new(Semaphore::new(PACK_DOWNLOAD_CONCURRENCY));
    let last_emit = Arc::new(Mutex::new(Instant::now()));
    let since_flush = Arc::new(AtomicUsize::new(0));
    let mut missing_records: Vec<serde_json::Value> = known_missing
        .iter()
        .map(|file| json!({ "file": file, "error": "previous_failure" }))
        .collect();

    info!(
        plugin = spec.plugin_id,
        pending = to_download.len(),
        cached = present_files.len(),
        total = progress.total,
        "Starting background profile pack download"
    );

    let mut download_stream = stream::iter(to_download.into_iter().map(|task| {
        let client = client.clone();
        let asset_root = asset_root.clone();
        let sem = Arc::clone(&semaphore);
        async move {
            let _permit = sem.acquire().await.ok();
            let result = download_single_asset(&client, &task.url, &asset_root.join(&task.file_name)).await;
            (task, result)
        }
    }))
    .buffer_unordered(PACK_DOWNLOAD_CONCURRENCY);

    while let Some((task, result)) = download_stream.next().await {
        progress.current_group = Some(task.group_title.clone());
        progress.current_file = Some(task.file_name.clone());

        match result {
            Ok(()) => {
                progress.downloaded += 1;
                present_files.insert(task.file_name.clone());
                let count_since_flush = since_flush.fetch_add(1, Ordering::Relaxed) + 1;
                if count_since_flush >= spec.flush_every {
                    since_flush.store(0, Ordering::Relaxed);
                    if let Err(err) = rebuild_and_register_pack(
                        spec,
                        &plugin_dir,
                        &group_order,
                        &all_tasks,
                        &present_files,
                        &avatars,
                        &banners,
                    )
                    .await
                    {
                        debug!(plugin = spec.plugin_id, error = %err, "Intermediate pack manifest flush failed");
                    }
                }
            }
            Err(err) => {
                progress.failed += 1;
                missing_records.push(json!({
                    "file": task.file_name,
                    "group": task.group_title,
                    "error": err,
                }));
                debug!(plugin = spec.plugin_id, file = %task.file_name, error = %err, "Pack asset download skipped");
            }
        }

        progress.recalc();

        let should_emit = last_emit
            .lock()
            .map(|mut ts| {
                if ts.elapsed() >= Duration::from_millis(PACK_WS_THROTTLE_MS) {
                    *ts = Instant::now();
                    true
                } else {
                    false
                }
            })
            .unwrap_or(true);

        if should_emit {
            emit_pack_sync_ws(&progress);
            states
                .write()
                .await
                .insert(progress.plugin_id.clone(), progress.clone());
        }
    }

    // Final manifest build + registration
    if let Err(err) = rebuild_and_register_pack(
        spec,
        &plugin_dir,
        &group_order,
        &all_tasks,
        &present_files,
        &avatars,
        &banners,
    )
    .await
    {
        warn!(plugin = spec.plugin_id, error = %err, "Final pack manifest rebuild failed");
    }

    let missing_path = plugin_dir.join("refresh-missing.json");
    if let Ok(bytes) = serde_json::to_vec_pretty(&json!({ "missing": missing_records })) {
        let _ = std::fs::write(&missing_path, bytes);
    }

    progress.status = "done".to_string();
    progress.current_file = None;
    progress.current_group = None;
    progress.recalc();
    progress.percent = 100;

    emit_pack_sync_ws(&progress);
    states
        .write()
        .await
        .insert(progress.plugin_id.clone(), progress.clone());
    running.write().await.remove(spec.plugin_id);

    info!(
        plugin = spec.plugin_id,
        downloaded = progress.downloaded,
        skipped = progress.skipped,
        failed = progress.failed,
        "Finished background profile pack download"
    );
}

fn emit_pack_sync_ws(progress: &PackSyncProgress) {
    crate::api::handlers::ws::socket_hub().emit(
        "profile.pack_sync",
        Some(progress.plugin_id.clone()),
        serde_json::to_value(progress).unwrap_or_else(|_| json!({})),
    );
}

async fn download_single_asset(
    client: &SharedHttpClient,
    url: &str,
    dest: &Path,
) -> Result<(), String> {
    let response = client
        .get(url)
        .header("user-agent", "Mozilla/5.0")
        .header("referer", "https://www.crunchyroll.com/")
        .timeout(Duration::from_secs(25))
        .send()
        .await
        .map_err(|err| err.to_string())?;

    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status().as_u16()));
    }

    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    if content_type.contains("text/html") {
        return Err("unexpected html response".to_string());
    }

    let bytes = response.bytes().await.map_err(|err| err.to_string())?;
    if bytes.len() < 128 {
        return Err("empty or invalid image payload".to_string());
    }

    let tmp_path = dest.with_extension(format!(
        "{}.tmp",
        dest.extension()
            .and_then(|e| e.to_str())
            .unwrap_or("bin")
    ));
    tokio::fs::write(&tmp_path, &bytes)
        .await
        .map_err(|err| err.to_string())?;
    tokio::fs::rename(&tmp_path, dest)
        .await
        .map_err(|err| {
            let _ = std::fs::remove_file(&tmp_path);
            err.to_string()
        })?;
    Ok(())
}

fn is_valid_cached_image(path: &Path) -> bool {
    std::fs::metadata(path)
        .map(|meta| meta.is_file() && meta.len() >= 128)
        .unwrap_or(false)
}

fn load_missing_filenames(path: &Path) -> HashSet<String> {
    let Ok(raw) = std::fs::read_to_string(path) else {
        return HashSet::new();
    };
    let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return HashSet::new();
    };
    val.get("missing")
        .and_then(|m| m.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|entry| entry.get("file").and_then(|v| v.as_str()).map(String::from))
                .collect()
        })
        .unwrap_or_default()
}

fn sanitize_pack_filename(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let normalized = trimmed.replace('\\', "/");
    let without_query = normalized
        .split(['?', '#'])
        .next()
        .unwrap_or("")
        .trim_end_matches('/');
    let base = without_query.rsplit('/').next().unwrap_or("").trim();
    if base.is_empty() {
        return None;
    }
    let clean: String = base
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '-') {
                ch
            } else {
                '_'
            }
        })
        .collect();
    if clean.is_empty() || clean == "." || clean == ".." {
        return None;
    }
    Some(clean)
}

fn parse_source_pack_manifest(
    path: &Path,
    spec: PackSpec,
) -> Result<(Vec<String>, Vec<PackAssetTask>), String> {
    let raw = std::fs::read_to_string(path)
        .map_err(|err| format!("failed to read {}: {}", path.display(), err))?;
    let parsed: SourcePackManifest =
        serde_json::from_str(&raw).map_err(|err| format!("invalid source manifest: {}", err))?;

    let groups = if !parsed.items.is_empty() {
        parsed.items
    } else {
        parsed.groups
    };

    let mut group_order = Vec::new();
    let mut seen_groups = HashSet::new();
    let mut tasks = Vec::new();
    let mut seen_files_in_group = HashSet::new();

    for group in groups {
        let title = if group.title.trim().is_empty() {
            "Crunchyroll".to_string()
        } else {
            group.title.trim().to_string()
        };
        let assets = if !group.assets.is_empty() {
            group.assets
        } else if spec.is_avatar {
            group.avatars
        } else {
            group.banners
        };

        let mut added_any = false;
        for asset in assets {
            let source_id = if !asset.id.trim().is_empty() {
                asset.id.trim()
            } else {
                asset.url.trim()
            };
            let Some(file_name) = sanitize_pack_filename(source_id) else {
                continue;
            };
            if !seen_files_in_group.insert((title.clone(), file_name.clone())) {
                continue;
            }
            let display_name = if !asset.title.trim().is_empty() {
                asset.title.trim().to_string()
            } else if !asset.name.trim().is_empty() {
                asset.name.trim().to_string()
            } else {
                file_name.clone()
            };
            let rel_path = format!("{}/{}", spec.asset_dir, file_name);
            let url = format!("{}/{}", spec.base_url, file_name);
            tasks.push(PackAssetTask {
                group_title: title.clone(),
                file_name,
                display_name,
                rel_path,
                url,
            });
            added_any = true;
        }

        if added_any && seen_groups.insert(title.clone()) {
            group_order.push(title);
        }
    }

    Ok((group_order, tasks))
}

async fn rebuild_and_register_pack(
    spec: PackSpec,
    plugin_dir: &Path,
    group_order: &[String],
    tasks: &[PackAssetTask],
    present_files: &HashSet<String>,
    avatars: &ProfileAvatarRegistry,
    banners: &ProfileBannerRegistry,
) -> Result<usize, String> {
    let manifest_path = plugin_dir.join(spec.output_manifest);

    if spec.is_avatar {
        let mut by_group: HashMap<&str, Vec<ProfileAvatar>> = HashMap::new();
        let mut accent_idx = 0usize;
        for task in tasks {
            if !present_files.contains(&task.file_name) {
                continue;
            }
            let accent = AVATAR_ACCENTS[accent_idx % AVATAR_ACCENTS.len()].to_string();
            accent_idx += 1;
            by_group
                .entry(task.group_title.as_str())
                .or_default()
                .push(ProfileAvatar {
                    id: task.rel_path.clone(),
                    name: task.display_name.clone(),
                    accent,
                });
        }

        let groups: Vec<ProfileAvatarGroup> = group_order
            .iter()
            .filter_map(|title| {
                let items = by_group.remove(title.as_str())?;
                if items.is_empty() {
                    None
                } else {
                    Some(ProfileAvatarGroup {
                        title: title.clone(),
                        avatars: items,
                        source_plugin: None,
                    })
                }
            })
            .collect();

        if let Ok(bytes) = serde_json::to_vec_pretty(&json!({ "groups": &groups })) {
            let _ = tokio::fs::write(&manifest_path, bytes).await;
        }
        avatars.register_groups(spec.plugin_id, groups).await
    } else {
        let mut by_group: HashMap<&str, Vec<ProfileBanner>> = HashMap::new();
        for task in tasks {
            if !present_files.contains(&task.file_name) {
                continue;
            }
            by_group
                .entry(task.group_title.as_str())
                .or_default()
                .push(ProfileBanner {
                    id: task.rel_path.clone(),
                    name: task.display_name.clone(),
                });
        }

        let groups: Vec<ProfileBannerGroup> = group_order
            .iter()
            .filter_map(|title| {
                let items = by_group.remove(title.as_str())?;
                if items.is_empty() {
                    None
                } else {
                    Some(ProfileBannerGroup {
                        title: title.clone(),
                        banners: items,
                        source_plugin: None,
                    })
                }
            })
            .collect();

        if let Ok(bytes) = serde_json::to_vec_pretty(&json!({ "groups": &groups })) {
            let _ = tokio::fs::write(&manifest_path, bytes).await;
        }
        banners.register_groups(spec.plugin_id, groups).await
    }
}

// ============================================================================
// Normalization & Parsing Helpers
// ============================================================================

fn parse_avatar_groups(raw: &str) -> Result<Vec<ProfileAvatarGroup>, String> {
    if let Ok(groups) = serde_json::from_str::<Vec<ProfileAvatarGroup>>(raw) {
        return Ok(groups);
    }

    let manifest: ProfileAvatarManifest =
        serde_json::from_str(raw).map_err(|err| format!("invalid avatar manifest: {}", err))?;
    Ok(manifest.groups)
}

fn parse_banner_groups(raw: &str) -> Result<Vec<ProfileBannerGroup>, String> {
    if let Ok(groups) = serde_json::from_str::<Vec<ProfileBannerGroup>>(raw) {
        return Ok(groups);
    }

    let manifest: ProfileBannerManifest =
        serde_json::from_str(raw).map_err(|err| format!("invalid banner manifest: {}", err))?;
    Ok(manifest.groups)
}

fn normalize_groups(plugin_id: &str, groups: Vec<ProfileAvatarGroup>) -> Vec<ProfileAvatarGroup> {
    groups
        .into_iter()
        .filter_map(|mut group| {
            group.title = group.title.trim().to_string();
            group.source_plugin = Some(plugin_id.to_string());
            group.avatars = group
                .avatars
                .into_iter()
                .filter_map(|avatar| normalize_avatar(plugin_id, avatar))
                .collect();

            if group.title.is_empty() || group.avatars.is_empty() {
                None
            } else {
                Some(group)
            }
        })
        .collect()
}

fn normalize_banner_groups(
    plugin_id: &str,
    groups: Vec<ProfileBannerGroup>,
) -> Vec<ProfileBannerGroup> {
    groups
        .into_iter()
        .filter_map(|mut group| {
            group.title = group.title.trim().to_string();
            group.source_plugin = Some(plugin_id.to_string());
            group.banners = group
                .banners
                .into_iter()
                .filter_map(|banner| normalize_banner(plugin_id, banner))
                .collect();

            if group.title.is_empty() || group.banners.is_empty() {
                None
            } else {
                Some(group)
            }
        })
        .collect()
}

fn normalize_avatar(plugin_id: &str, mut avatar: ProfileAvatar) -> Option<ProfileAvatar> {
    avatar.id = avatar.id.trim().to_string();
    avatar.name = avatar.name.trim().to_string();
    avatar.accent = avatar.accent.trim().to_string();

    if avatar.id.is_empty() {
        return None;
    }
    if avatar.name.is_empty() {
        avatar.name = avatar.id.clone();
    }
    if avatar.accent.is_empty() {
        avatar.accent = "oklch(0.74 0.13 32)".to_string();
    }

    avatar.id = normalize_local_asset_id(plugin_id, "avatars", &avatar.id);
    Some(avatar)
}

fn normalize_banner(plugin_id: &str, mut banner: ProfileBanner) -> Option<ProfileBanner> {
    banner.id = banner.id.trim().to_string();
    banner.name = banner.name.trim().to_string();

    if banner.id.is_empty() {
        return None;
    }
    if banner.name.is_empty() {
        banner.name = banner.id.clone();
    }

    banner.id = normalize_local_asset_id(plugin_id, "banners", &banner.id);
    Some(banner)
}

fn normalize_local_asset_id(plugin_id: &str, folder: &str, id: &str) -> String {
    let trimmed = id.trim();
    if trimmed.starts_with("http://")
        || trimmed.starts_with("https://")
        || trimmed.starts_with("data:")
        || trimmed.starts_with("waluna://")
        || trimmed.starts_with("/plugins/")
    {
        return trimmed.to_string();
    }

    let local = trimmed.trim_start_matches('/');
    let prefix = format!("{}/", folder);
    let Some(asset_path) = local.strip_prefix(&prefix) else {
        return trimmed.to_string();
    };
    let requested = Path::new(asset_path);
    if requested.as_os_str().is_empty()
        || requested.is_absolute()
        || requested
            .components()
            .any(|part| !matches!(part, Component::Normal(_)))
    {
        return trimmed.to_string();
    }

    format!(
        "/plugins/{}/{}/{}",
        plugin_id,
        folder,
        asset_path.replace('\\', "/")
    )
}

fn safe_plugin_file(plugin_dir: &Path, file_name: &str) -> Result<PathBuf, String> {
    let requested = Path::new(file_name);
    if requested.is_absolute()
        || requested
            .components()
            .any(|part| !matches!(part, Component::Normal(_)))
    {
        return Err("pack manifest must be a file inside the plugin directory".to_string());
    }

    Ok(plugin_dir.join(requested))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_banner_paths_and_blocks_traversal() {
        assert_eq!(
            normalize_local_asset_id("cr_banners", "banners", "banners/frieren_background_01.png"),
            "/plugins/cr_banners/banners/frieren_background_01.png"
        );
        assert_eq!(
            normalize_local_asset_id("cr_banners", "banners", "banners/../secret.png"),
            "banners/../secret.png"
        );
        assert_eq!(
            normalize_local_asset_id("cr_banners", "banners", "https://example.com/a.png"),
            "https://example.com/a.png"
        );
    }

    #[test]
    fn computes_pack_percent_safely() {
        assert_eq!(compute_pack_percent(0, 0), 0);
        assert_eq!(compute_pack_percent(0, 150), 0);
        assert_eq!(compute_pack_percent(75, 150), 50);
        assert_eq!(compute_pack_percent(150, 150), 100);
        assert_eq!(compute_pack_percent(200, 150), 100);
    }

    #[test]
    fn sanitizes_filenames_for_disk_cache() {
        assert_eq!(
            sanitize_pack_filename("https://static.crunchyroll.com/x/frieren_01.png?foo=1"),
            Some("frieren_01.png".to_string())
        );
        assert_eq!(sanitize_pack_filename(".."), None);
        assert_eq!(sanitize_pack_filename("  "), None);
    }
}
