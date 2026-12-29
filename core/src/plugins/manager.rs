use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs::{self, File, OpenOptions},
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::Instant,
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::sync::RwLock;
use tracing::{debug, info, warn};

use crate::infra::extension_logs::global_extension_logs;

use super::{
    config::PluginConfig,
    context::PluginContext,
    hook_bus::{HookBus, HookEvent},
    lua_runtime,
    permissions::PermissionSet,
    services::{PluginRuntimeServices, PluginScheduleStatus, PluginScheduler},
    types::{validate_plugin_id, PluginManifest, PluginRuntimeStatus},
};

const APP_START_HOOK: &str = "on_app_start";
const PLUGIN_DISABLED_HOOK: &str = "on_plugin_disabled";
const BUNDLED_STATE_FILE: &str = ".waluna-bundled.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BundledPluginState {
    version: String,
    files: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedPlugin {
    pub manifest: PluginManifest,
    pub plugin_dir: PathBuf,
    pub entry_path: PathBuf,
    pub storage_dir: PathBuf,
    pub log_path: PathBuf,
    pub runtime_status: PluginRuntimeStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginLoadReport {
    pub loaded: usize,
    pub disabled: usize,
    pub failed: usize,
    pub errors: Vec<String>,
}

#[derive(Clone)]
pub struct PluginManager {
    root_dir: PathBuf,
    storage_root: PathBuf,
    log_root: PathBuf,
    bundled_dir: Option<PathBuf>,
    local_dir: Option<PathBuf>,
    installed_dir: Option<PathBuf>,
    db: Option<sqlx::SqlitePool>,
    plugins: Arc<RwLock<HashMap<String, LoadedPlugin>>>,
    subscribed_hooks: Arc<RwLock<HashSet<String>>>,
    scheduler_started: Arc<AtomicBool>,
    hook_bus: HookBus,
    services: PluginRuntimeServices,
    config: PluginConfig,
    desktop: bool,
}

impl PluginManager {
    pub fn new(
        root_dir: impl Into<PathBuf>,
        storage_root: impl Into<PathBuf>,
        log_root: impl Into<PathBuf>,
        hook_bus: HookBus,
    ) -> Self {
        Self {
            root_dir: root_dir.into(),
            storage_root: storage_root.into(),
            log_root: log_root.into(),
            bundled_dir: None,
            local_dir: None,
            installed_dir: None,
            db: None,
            plugins: Arc::new(RwLock::new(HashMap::new())),
            subscribed_hooks: Arc::new(RwLock::new(HashSet::new())),
            scheduler_started: Arc::new(AtomicBool::new(false)),
            hook_bus,
            services: PluginRuntimeServices::default(),
            config: PluginConfig::default(),
            desktop: false,
        }
    }

    pub fn with_db(mut self, db: sqlx::SqlitePool) -> Self {
        self.db = Some(db);
        self
    }

    pub fn with_local_dir(mut self, local_dir: Option<PathBuf>) -> Self {
        self.local_dir = local_dir;
        self
    }

    pub fn with_installed_dir(mut self, installed_dir: Option<PathBuf>) -> Self {
        self.installed_dir = installed_dir;
        self
    }

    pub fn with_desktop(mut self, desktop: bool) -> Self {
        self.desktop = desktop;
        self
    }

    pub fn with_services(mut self, services: PluginRuntimeServices) -> Self {
        self.services = services;
        self
    }

    pub fn with_config(mut self, config: PluginConfig) -> Self {
        self.config = config;
        self
    }

    pub fn config(&self) -> &PluginConfig {
        &self.config
    }

    pub fn with_bundled_dir(mut self, bundled: Option<PathBuf>) -> Self {
        self.bundled_dir = bundled;
        self
    }

    pub fn root_dir(&self) -> &Path {
        &self.root_dir
    }

    pub fn storage_root(&self) -> &Path {
        &self.storage_root
    }

    pub fn log_root(&self) -> &Path {
        &self.log_root
    }

    pub fn services(&self) -> &PluginRuntimeServices {
        &self.services
    }

    pub fn plugin_schedule_statuses(
        &self,
        plugin_id: &str,
    ) -> Vec<super::services::PluginScheduleStatus> {
        self.services
            .scheduler
            .as_ref()
            .and_then(|scheduler| scheduler.status(plugin_id, None).ok())
            .unwrap_or_default()
    }

    pub fn hook_bus(&self) -> HookBus {
        self.hook_bus.clone()
    }

    pub async fn load_installed(&self) -> PluginLoadReport {
        let mut report = PluginLoadReport::default();
        let mut loaded = HashMap::new();

        for dir in [&self.root_dir, &self.storage_root, &self.log_root] {
            if let Err(err) = fs::create_dir_all(dir) {
                report.failed += 1;
                report
                    .errors
                    .push(format!("failed to create {}: {}", dir.display(), err));
                return report;
            }
        }

        // Seed bundled plugins (apenas plugins que ainda nao existem em root_dir).
        let (auto_approved_bundled, existing_stock_bundled) =
            self.seed_bundled_plugins(&mut report);
        if let Some(pool) = self.db.as_ref() {
            let now = chrono::Utc::now().timestamp_millis();
            for (plugin_id, hash) in auto_approved_bundled {
                let _ = sqlx::query(
                    "INSERT INTO plugin_approvals (plugin_id, permissions_hash, approved_at)
                     VALUES (?, ?, ?)
                     ON CONFLICT(plugin_id) DO UPDATE SET
                        permissions_hash = excluded.permissions_hash,
                        approved_at = excluded.approved_at",
                )
                .bind(&plugin_id)
                .bind(&hash)
                .bind(now)
                .execute(pool)
                .await;
            }
            for (plugin_id, hash) in existing_stock_bundled {
                let _ = sqlx::query(
                    "INSERT OR IGNORE INTO plugin_approvals (plugin_id, permissions_hash, approved_at)
                     VALUES (?, ?, ?)",
                )
                .bind(&plugin_id)
                .bind(&hash)
                .bind(now)
                .execute(pool)
                .await;
            }
        }

        let previous_plugins = self.plugins.read().await.clone();

        // Precedence: root_dir (bundled/legacy) < installed_dir (marketplace) < local_dir (dev)
        let mut scan_dirs = vec![self.root_dir.clone()];
        if let Some(dir) = self.installed_dir.as_ref() {
            let _ = fs::create_dir_all(dir);
            scan_dirs.push(dir.clone());
        }
        if let Some(dir) = self.local_dir.as_ref() {
            let _ = fs::create_dir_all(dir);
            scan_dirs.push(dir.clone());
        }

        for dir in scan_dirs {
            let Ok(entries) = fs::read_dir(&dir) else {
                continue;
            };
            for entry in entries.flatten() {
                let plugin_dir = entry.path();
                if !plugin_dir.is_dir() {
                    continue;
                }
                let manifest_path = plugin_dir.join("plugin.json");
                if !manifest_path.exists() {
                    continue;
                }
                match self.load_manifest(&plugin_dir, &manifest_path) {
                    Ok(mut plugin) => {
                        if plugin.manifest.enabled && !self.is_plugin_approved(&plugin).await {
                            plugin.runtime_status = PluginRuntimeStatus::PendingApproval;
                            plugin.last_error = None;
                        }
                        if matches!(plugin.runtime_status, PluginRuntimeStatus::Disabled) {
                            report.disabled += 1;
                        } else if matches!(
                            plugin.runtime_status,
                            PluginRuntimeStatus::ManifestLoaded
                                | PluginRuntimeStatus::Loaded
                                | PluginRuntimeStatus::PendingApproval
                        ) {
                            report.loaded += 1;
                        }
                        loaded.insert(plugin.manifest.id.clone(), plugin);
                    }
                    Err(err) => {
                        report.failed += 1;
                        report
                            .errors
                            .push(format!("{}: {}", manifest_path.display(), err));
                    }
                }
            }
        }

        let active_ids = loaded
            .values()
            .filter(|plugin| {
                plugin.manifest.enabled
                    && !matches!(
                        plugin.runtime_status,
                        PluginRuntimeStatus::PendingApproval | PluginRuntimeStatus::Disabled
                    )
            })
            .map(|plugin| plugin.manifest.id.clone())
            .collect::<Vec<_>>();
        let active_set: HashSet<&str> = active_ids.iter().map(String::as_str).collect();

        for (prev_id, prev_plugin) in &previous_plugins {
            if !active_set.contains(prev_id.as_str()) {
                self.cleanup_plugin_resources(prev_id, &prev_plugin.manifest.permissions)
                    .await;
            }
        }

        if let Some(scheduler) = self.services.scheduler.as_ref() {
            for plugin_id in &active_ids {
                if let Err(err) = scheduler.load_plugin(plugin_id) {
                    report.errors.push(format!(
                        "failed to load plugin schedules for {}: {}",
                        plugin_id, err
                    ));
                }
            }
            scheduler.retain_plugins(active_ids.clone());
        }
        if let Some(ui_registry) = self.services.ui_registry.as_ref() {
            ui_registry.retain_plugins(&active_ids).await;
        }
        lua_runtime::invalidate_bytecode_cache(None);

        *self.plugins.write().await = loaded;
        self.rebuild_subscribed_hooks().await;
        crate::api::handlers::ws::socket_hub().emit(
            "extensions.plugins.changed",
            None,
            json!({
                "loaded": report.loaded,
                "disabled": report.disabled,
                "failed": report.failed
            }),
        );
        info!(
            loaded = report.loaded,
            disabled = report.disabled,
            failed = report.failed,
            "Plugin manifests loaded"
        );
        report
    }

    async fn is_plugin_approved(&self, plugin: &LoadedPlugin) -> bool {
        let Some(pool) = self.db.as_ref() else {
            return true;
        };
        let expected_hash = plugin.manifest.permissions_hash();
        let row: Option<(String,)> = sqlx::query_as(
            "SELECT permissions_hash FROM plugin_approvals WHERE plugin_id = ? LIMIT 1",
        )
        .bind(&plugin.manifest.id)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten();
        row.is_some_and(|(stored,)| stored == expected_hash)
    }

    pub async fn approve_plugin(&self, plugin_id: &str) -> Result<LoadedPlugin, String> {
        validate_plugin_id(plugin_id)?;
        let plugin = self
            .get_plugin(plugin_id)
            .await
            .ok_or_else(|| format!("plugin '{}' not found", plugin_id))?;
        let hash = plugin.manifest.permissions_hash();
        if let Some(pool) = self.db.as_ref() {
            let now = chrono::Utc::now().timestamp_millis();
            sqlx::query(
                "INSERT INTO plugin_approvals (plugin_id, permissions_hash, approved_at)
                 VALUES (?, ?, ?)
                 ON CONFLICT(plugin_id) DO UPDATE SET
                    permissions_hash = excluded.permissions_hash,
                    approved_at = excluded.approved_at",
            )
            .bind(plugin_id)
            .bind(&hash)
            .bind(now)
            .execute(pool)
            .await
            .map_err(|e| format!("failed to persist plugin approval: {e}"))?;
        }

        let mut updated = plugin.clone();
        if updated.manifest.enabled {
            updated.runtime_status = if updated.entry_path.exists() {
                PluginRuntimeStatus::ManifestLoaded
            } else {
                PluginRuntimeStatus::Error
            };
        } else {
            updated.runtime_status = PluginRuntimeStatus::Disabled;
        }
        updated.last_error = None;
        self.plugins
            .write()
            .await
            .insert(plugin_id.to_string(), updated.clone());
        if let Some(scheduler) = self.services.scheduler.as_ref() {
            let _ = scheduler.load_plugin(plugin_id);
        }
        self.rebuild_subscribed_hooks().await;
        if updated.manifest.enabled {
            self.execute_lifecycle_hook(
                updated.clone(),
                APP_START_HOOK,
                json!({
                    "enabled": true,
                    "reason": "approved",
                    "pluginId": plugin_id,
                    "hook": APP_START_HOOK,
                }),
            )
            .await;
        }
        Ok(updated)
    }

    pub async fn cleanup_plugin_resources(&self, plugin_id: &str, permissions: &[String]) {
        if let Some(registry) = self.services.profile_avatars.as_ref() {
            registry.clear_plugin(plugin_id).await;
        }
        if let Some(registry) = self.services.profile_banners.as_ref() {
            registry.clear_plugin(plugin_id).await;
        }
        if let Some(cosmetics) = self.services.cosmetics.as_ref() {
            cosmetics.unregister_plugin_pack(plugin_id).await;
        }
        if let Some(registry) = self.services.ui_registry.as_ref() {
            registry.clear_plugin(plugin_id).await;
        }
        if let Some(scheduler) = self.services.scheduler.as_ref() {
            scheduler.clear_plugin(plugin_id);
        }
        if let Some(player_state) = self.services.player_state.as_ref() {
            player_state.clear_skip_segments(plugin_id);
        }
        if let Some(plugin_db) = self.services.plugin_db.as_ref() {
            plugin_db.close_plugin(plugin_id).await;
        }
        if let Some(bus) = self.services.events.as_ref() {
            bus.publish(
                "ui.style.updated",
                plugin_id.to_string(),
                None,
                json!({ "clearAll": true }),
            );
        }
        crate::api::handlers::ws::socket_hub().emit(
            "plugin.cleanup",
            None,
            json!({ "pluginId": plugin_id }),
        );
        crate::api::handlers::ws::socket_hub().emit(
            "plugin.ui.slots",
            None,
            json!({ "pluginId": plugin_id, "cleared": true }),
        );

        let perms = PermissionSet::new(permissions.iter().cloned());
        if perms.allows("discord:rpc") {
            if let Some(discord) = self.services.discord_rpc.as_ref() {
                let _ = discord.clear_and_disconnect();
            }
        }
    }

    /// Copia plugins bundled (ex: ./plugins/api-showcase) para `root_dir` se
    /// ainda nao existirem e atualiza copias stock quando uma nova versao do
    /// Waluna traz alteracoes, sem sobrescrever customizacoes do usuario nem
    /// perder `enabled` ou o `plugin-storage`.
    fn seed_bundled_plugins(
        &self,
        report: &mut PluginLoadReport,
    ) -> (Vec<(String, String)>, Vec<(String, String)>) {
        let mut auto_approved = Vec::new();
        let mut existing_stock = Vec::new();
        let Some(bundled) = self.bundled_dir.as_ref() else {
            return (auto_approved, existing_stock);
        };
        if !bundled.exists() {
            return (auto_approved, existing_stock);
        }
        let entries = match fs::read_dir(bundled) {
            Ok(entries) => entries,
            Err(err) => {
                report.errors.push(format!(
                    "failed to read bundled plugin dir {}: {}",
                    bundled.display(),
                    err
                ));
                return (auto_approved, existing_stock);
            }
        };
        for entry in entries.flatten() {
            let src = entry.path();
            if !src.is_dir() {
                continue;
            }
            let manifest_path = src.join("plugin.json");
            if !manifest_path.exists() {
                continue;
            }
            let Some(name) = src.file_name() else {
                continue;
            };
            let Ok(bundled_raw) = fs::read_to_string(&manifest_path) else {
                continue;
            };
            let Ok(bundled_manifest) = serde_json::from_str::<PluginManifest>(&bundled_raw) else {
                continue;
            };
            if bundled_manifest.validate().is_err() {
                continue;
            }
            let Ok(bundled_hashes) = collect_plugin_file_hashes(&src) else {
                continue;
            };

            let dest = self.root_dir.join(name);
            if !dest.exists() {
                if let Err(err) = copy_dir_recursive(&src, &dest) {
                    report.errors.push(format!(
                        "failed to seed bundled plugin {}: {}",
                        src.display(),
                        err
                    ));
                } else {
                    let _ = write_bundled_state(
                        &dest.join(BUNDLED_STATE_FILE),
                        &BundledPluginState {
                            version: bundled_manifest.version.clone(),
                            files: bundled_hashes,
                        },
                    );
                    auto_approved.push((
                        bundled_manifest.id.clone(),
                        bundled_manifest.permissions_hash(),
                    ));
                    info!(plugin = ?name, "Seeded bundled plugin");
                }
                continue;
            }

            let dest_manifest_path = dest.join("plugin.json");
            let Ok(dest_raw) = fs::read_to_string(&dest_manifest_path) else {
                continue;
            };
            let Ok(installed_manifest) = serde_json::from_str::<PluginManifest>(&dest_raw) else {
                continue;
            };
            if installed_manifest.id != bundled_manifest.id {
                continue;
            }

            let state_path = dest.join(BUNDLED_STATE_FILE);
            let existing_state = fs::read_to_string(&state_path)
                .ok()
                .and_then(|raw| serde_json::from_str::<BundledPluginState>(&raw).ok());

            let obsolete_files: Vec<String>;
            if let Some(state) = existing_state {
                if state.version == bundled_manifest.version && state.files == bundled_hashes {
                    existing_stock.push((
                        bundled_manifest.id.clone(),
                        bundled_manifest.permissions_hash(),
                    ));
                    continue;
                }
                if !tracked_files_match(&dest, &state.files) {
                    debug!(
                        plugin = %bundled_manifest.id,
                        "Skipping bundled plugin update because user customized installed files"
                    );
                    continue;
                }
                obsolete_files = state
                    .files
                    .keys()
                    .filter(|rel| !bundled_hashes.contains_key(*rel))
                    .cloned()
                    .collect();
            } else if tracked_files_match(&dest, &bundled_hashes) {
                let _ = write_bundled_state(
                    &state_path,
                    &BundledPluginState {
                        version: bundled_manifest.version.clone(),
                        files: bundled_hashes,
                    },
                );
                existing_stock.push((
                    bundled_manifest.id.clone(),
                    bundled_manifest.permissions_hash(),
                ));
                continue;
            } else {
                let entry_path = installed_manifest.entry_path(&dest);
                let Ok(entry_bytes) = fs::read(&entry_path) else {
                    continue;
                };
                let entry_hash = hash_plugin_file(&installed_manifest.entry, &entry_bytes);
                if installed_manifest.version == bundled_manifest.version
                    || !is_known_legacy_bundled_entry(&bundled_manifest.id, &entry_hash)
                {
                    debug!(
                        plugin = %bundled_manifest.id,
                        "Skipping legacy bundled plugin update because it differs from known stock releases"
                    );
                    continue;
                }
                obsolete_files = Vec::new();
            }

            let installed_enabled = installed_manifest.enabled;
            if let Err(err) = copy_dir_recursive(&src, &dest) {
                report.errors.push(format!(
                    "failed to update bundled plugin {}: {}",
                    src.display(),
                    err
                ));
                continue;
            }
            for rel in obsolete_files {
                let _ = fs::remove_file(dest.join(&rel));
            }
            if installed_enabled != bundled_manifest.enabled {
                if let Err(err) = patch_manifest_enabled(&dest_manifest_path, installed_enabled) {
                    report.errors.push(format!(
                        "failed to preserve enabled flag for plugin {}: {}",
                        bundled_manifest.id, err
                    ));
                }
            }
            let _ = write_bundled_state(
                &state_path,
                &BundledPluginState {
                    version: bundled_manifest.version.clone(),
                    files: bundled_hashes,
                },
            );
            info!(
                plugin = %bundled_manifest.id,
                from = %installed_manifest.version,
                to = %bundled_manifest.version,
                "Updated bundled plugin"
            );
            auto_approved.push((
                bundled_manifest.id.clone(),
                bundled_manifest.permissions_hash(),
            ));
        }

        // Remove unmodified seeded copies whose bundled folder was deleted by the user.
        if let Ok(root_entries) = fs::read_dir(&self.root_dir) {
            for entry in root_entries.flatten() {
                let dest = entry.path();
                if !dest.is_dir() {
                    continue;
                }
                let Some(name) = dest.file_name() else {
                    continue;
                };
                if bundled.join(name).exists() {
                    continue;
                }
                let state_path = dest.join(BUNDLED_STATE_FILE);
                let Some(state) = fs::read_to_string(&state_path)
                    .ok()
                    .and_then(|raw| serde_json::from_str::<BundledPluginState>(&raw).ok())
                else {
                    continue;
                };
                if tracked_files_match(&dest, &state.files) {
                    if let Err(err) = fs::remove_dir_all(&dest) {
                        warn!(plugin = ?name, error = %err, "Failed to prune removed bundled plugin");
                    } else {
                        info!(plugin = ?name, "Pruned deleted bundled plugin copy");
                    }
                }
            }
        }
        (auto_approved, existing_stock)
    }

    fn load_manifest(
        &self,
        plugin_dir: &Path,
        manifest_path: &Path,
    ) -> Result<LoadedPlugin, String> {
        let raw = fs::read_to_string(manifest_path)
            .map_err(|err| format!("failed to read manifest: {}", err))?;
        let manifest: PluginManifest =
            serde_json::from_str(&raw).map_err(|err| format!("invalid JSON: {}", err))?;
        manifest.validate()?;

        let entry_path = manifest.entry_path(plugin_dir);
        let mut runtime_status = if manifest.enabled {
            PluginRuntimeStatus::ManifestLoaded
        } else {
            PluginRuntimeStatus::Disabled
        };
        let mut last_error = None;

        if manifest.enabled && !entry_path.exists() {
            runtime_status = PluginRuntimeStatus::Error;
            last_error = Some(format!("entry file not found: {}", entry_path.display()));
            warn!(
                plugin = %manifest.id,
                entry = %entry_path.display(),
                "Plugin entry file missing"
            );
        }

        let storage_dir = self.storage_root.join(&manifest.id);
        let log_path = self.log_root.join(format!("{}.log", manifest.id));
        let _ = fs::create_dir_all(&storage_dir);

        Ok(LoadedPlugin {
            manifest,
            plugin_dir: plugin_dir.to_path_buf(),
            entry_path,
            storage_dir,
            log_path,
            runtime_status,
            last_error,
        })
    }

    pub async fn list_plugins(&self) -> Vec<LoadedPlugin> {
        let mut plugins: Vec<_> = self.plugins.read().await.values().cloned().collect();
        plugins.sort_by(|a, b| a.manifest.name.cmp(&b.manifest.name));
        plugins
    }

    pub async fn get_plugin(&self, plugin_id: &str) -> Option<LoadedPlugin> {
        self.plugins.read().await.get(plugin_id).cloned()
    }

    /// Persiste o flag `enabled` em `plugin.json`, atualiza o estado em
    /// memoria e executa hooks de lifecycle para ativacao/desativacao em
    /// tempo real.
    pub async fn set_plugin_enabled(
        &self,
        plugin_id: &str,
        enabled: bool,
    ) -> Result<LoadedPlugin, String> {
        validate_plugin_id(plugin_id)?;
        let existing = {
            let plugins = self.plugins.read().await;
            plugins
                .get(plugin_id)
                .cloned()
                .ok_or_else(|| format!("plugin '{}' not found", plugin_id))?
        };
        let was_enabled = existing.manifest.enabled;
        let plugin_dir = existing.plugin_dir.clone();

        let manifest_path = plugin_dir.join("plugin.json");
        let raw = fs::read_to_string(&manifest_path)
            .map_err(|err| format!("failed to read manifest: {}", err))?;
        let mut value: Value =
            serde_json::from_str(&raw).map_err(|err| format!("invalid manifest JSON: {}", err))?;
        if let Some(map) = value.as_object_mut() {
            map.insert("enabled".to_string(), Value::Bool(enabled));
        } else {
            return Err("manifest is not a JSON object".to_string());
        }
        let pretty = serde_json::to_string_pretty(&value)
            .map_err(|err| format!("failed to serialize manifest: {}", err))?;
        fs::write(&manifest_path, pretty)
            .map_err(|err| format!("failed to write manifest: {}", err))?;

        // Recarrega o plugin individualmente.
        let mut reloaded = self
            .load_manifest(&plugin_dir, &manifest_path)
            .map_err(|err| format!("failed to reload manifest: {}", err))?;
        if reloaded.manifest.enabled && !self.is_plugin_approved(&reloaded).await {
            reloaded.runtime_status = PluginRuntimeStatus::PendingApproval;
            reloaded.last_error = None;
        }
        let mut plugins = self.plugins.write().await;
        plugins.insert(plugin_id.to_string(), reloaded.clone());
        drop(plugins);
        lua_runtime::invalidate_bytecode_cache(Some(&existing.entry_path));
        self.rebuild_subscribed_hooks().await;

        match (was_enabled, enabled) {
            (true, false) => {
                self.execute_lifecycle_hook(
                    existing.clone(),
                    PLUGIN_DISABLED_HOOK,
                    json!({
                        "enabled": false,
                        "reason": "disabled",
                        "pluginId": plugin_id,
                    }),
                )
                .await;
                self.cleanup_disabled_plugin(&existing).await;
            }
            (false, true) => {
                if !matches!(reloaded.runtime_status, PluginRuntimeStatus::PendingApproval) {
                    self.execute_lifecycle_hook(
                        reloaded.clone(),
                        APP_START_HOOK,
                        json!({
                            "enabled": true,
                            "reason": "enabled",
                            "pluginId": plugin_id,
                            "hook": APP_START_HOOK,
                        }),
                    )
                    .await;
                    let manager = self.clone();
                    tokio::spawn(async move {
                        let _ = manager.run_due_schedules_once().await;
                    });
                }
            }
            _ => {}
        }
        Ok(reloaded)
    }

    pub fn start_scheduler(&self) {
        if self.services.scheduler.is_none() {
            return;
        }
        if self.scheduler_started.swap(true, Ordering::SeqCst) {
            return;
        }

        let manager = self.clone();
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(10)).await;
            loop {
                if manager.has_enabled_plugins().await {
                    let _ = manager.run_due_schedules_once().await;
                }
                tokio::time::sleep(std::time::Duration::from_secs(60)).await;
            }
        });
    }

    pub fn storage_path(&self, plugin_id: &str) -> PathBuf {
        self.storage_root.join(plugin_id)
    }

    pub async fn save_plugin_settings(
        &self,
        plugin_id: &str,
        values: Value,
    ) -> Result<(Option<crate::plugins::services::PluginSettingsSchema>, Value), String> {
        validate_plugin_id(plugin_id)?;
        let Some(plugin) = self.get_plugin(plugin_id).await else {
            return Err(format!("plugin '{}' not found", plugin_id));
        };
        let mut merged = serde_json::Map::new();
        let schema = match self.services.ui_registry.as_ref() {
            Some(reg) => reg.get_settings_schema(plugin_id).await,
            None => None,
        };
        if let Some(ref s) = schema {
            for field in &s.fields {
                if let Some(default_val) = &field.default {
                    merged.insert(field.id.clone(), default_val.clone());
                }
            }
        }
        let settings_file = plugin.storage_dir.join("settings.json");
        if settings_file.exists() {
            if let Ok(raw) = fs::read_to_string(&settings_file) {
                if let Ok(Value::Object(existing)) = serde_json::from_str::<Value>(&raw) {
                    for (k, v) in existing {
                        merged.insert(k, v);
                    }
                }
            }
        }
        let incoming = values
            .as_object()
            .ok_or_else(|| "settings payload must be a JSON object".to_string())?;
        for (k, v) in incoming {
            merged.insert(k.clone(), v.clone());
        }
        let final_value = Value::Object(merged);
        if let Some(parent) = settings_file.parent() {
            fs::create_dir_all(parent).map_err(|err| err.to_string())?;
        }
        let bytes = serde_json::to_vec_pretty(&final_value).map_err(|err| err.to_string())?;
        fs::write(&settings_file, bytes).map_err(|err| err.to_string())?;

        if plugin.manifest.enabled
            && plugin
                .manifest
                .hooks
                .iter()
                .any(|hook| hook == "on_settings_change")
        {
            let payload = json!({
                "pluginId": plugin_id,
                "values": final_value.clone(),
                "settings": final_value.clone(),
            });
            self.execute_lifecycle_hook(plugin, "on_settings_change", payload)
                .await;
        }

        Ok((schema, final_value))
    }

    pub async fn get_plugin_settings(
        &self,
        plugin_id: &str,
    ) -> Result<(Option<crate::plugins::services::PluginSettingsSchema>, Value), String> {
        validate_plugin_id(plugin_id)?;
        let Some(plugin) = self.get_plugin(plugin_id).await else {
            return Err(format!("plugin '{}' not found", plugin_id));
        };
        let mut merged = serde_json::Map::new();
        let schema = match self.services.ui_registry.as_ref() {
            Some(reg) => reg.get_settings_schema(plugin_id).await,
            None => None,
        };
        if let Some(ref s) = schema {
            for field in &s.fields {
                if let Some(default_val) = &field.default {
                    merged.insert(field.id.clone(), default_val.clone());
                }
            }
        }
        let settings_file = plugin.storage_dir.join("settings.json");
        if settings_file.exists() {
            if let Ok(raw) = fs::read_to_string(&settings_file) {
                if let Ok(Value::Object(existing)) = serde_json::from_str::<Value>(&raw) {
                    for (k, v) in existing {
                        merged.insert(k, v);
                    }
                }
            }
        }
        Ok((schema, Value::Object(merged)))
    }

    pub async fn has_hook_subscriber(&self, hook: &str) -> bool {
        self.subscribed_hooks.read().await.contains(hook)
    }

    pub async fn has_enabled_plugins(&self) -> bool {
        self.plugins
            .read()
            .await
            .values()
            .any(|plugin| plugin.manifest.enabled)
    }

    async fn rebuild_subscribed_hooks(&self) {
        let plugins_snapshot = self.plugins.read().await;
        let active: Vec<LoadedPlugin> = plugins_snapshot
            .values()
            .filter(|plugin| {
                plugin.manifest.enabled
                    && !matches!(
                        plugin.runtime_status,
                        PluginRuntimeStatus::PendingApproval | PluginRuntimeStatus::Disabled
                    )
            })
            .cloned()
            .collect();
        drop(plugins_snapshot);

        let next: HashSet<String> = active
            .iter()
            .flat_map(|plugin| plugin.manifest.hooks.iter().cloned())
            .collect();
        *self.subscribed_hooks.write().await = next;

        let mut interceptors = Vec::new();
        for plugin in active {
            for hook in plugin
                .manifest
                .hooks
                .iter()
                .filter(|h| h.starts_with("filter_"))
            {
                let plugin_for_cb = plugin.clone();
                let services = self.services.clone();
                let config = self.config.clone();
                let callback: super::hook_bus::InterceptCallback = Arc::new(
                    move |hook_name, ctx, payload, timeout| {
                        let plugin_clone = plugin_for_cb.clone();
                        let services_clone = services.clone();
                        let config_clone = config.clone();
                        Box::pin(async move {
                            tokio::task::spawn_blocking(move || {
                                lua_runtime::execute_hook_with_timeout(
                                    &plugin_clone,
                                    &hook_name,
                                    &ctx,
                                    &payload,
                                    &services_clone,
                                    &config_clone,
                                    Some(timeout),
                                )
                            })
                            .await
                            .map_err(|e| format!("interceptor task panicked: {e}"))?
                        })
                    },
                );
                interceptors.push(super::hook_bus::RegisteredInterceptor {
                    plugin_id: plugin.manifest.id.clone(),
                    hook: hook.clone(),
                    priority: plugin.manifest.priority,
                    callback,
                });
            }
        }
        self.hook_bus.replace_interceptors(interceptors);
    }

    pub async fn run_due_schedules_once(&self) -> usize {
        let Some(scheduler) = self.services.scheduler.as_ref().cloned() else {
            return 0;
        };
        let due = scheduler.due(chrono::Utc::now().timestamp());
        let mut ran = 0;

        for due in due {
            let Some(plugin) = self.get_plugin(&due.plugin_id).await else {
                continue;
            };
            if !plugin.manifest.enabled {
                continue;
            }
            if self
                .execute_scheduled_hook(scheduler.clone(), plugin, due.schedule, "schedule", true)
                .await
                .is_ok()
            {
                ran += 1;
            }
        }

        ran
    }

    pub async fn run_plugin_schedule(
        &self,
        plugin_id: &str,
        schedule_id: &str,
    ) -> Result<Value, String> {
        validate_plugin_id(plugin_id)?;
        let scheduler = self
            .services
            .scheduler
            .as_ref()
            .cloned()
            .ok_or_else(|| "plugin scheduler service is not available".to_string())?;
        let plugin = self
            .get_plugin(plugin_id)
            .await
            .ok_or_else(|| format!("plugin '{}' not found", plugin_id))?;

        if !plugin.manifest.enabled {
            return Err(format!("plugin '{}' is disabled", plugin_id));
        }

        let schedule = scheduler
            .status(plugin_id, Some(schedule_id))?
            .into_iter()
            .next()
            .ok_or_else(|| {
                format!(
                    "schedule '{}' not found for plugin '{}'",
                    schedule_id, plugin_id
                )
            })?;

        self.execute_scheduled_hook(scheduler, plugin, schedule, "schedule:manual", false)
            .await
    }

    async fn execute_scheduled_hook(
        &self,
        scheduler: PluginScheduler,
        plugin: LoadedPlugin,
        schedule: PluginScheduleStatus,
        trigger: &str,
        reschedule: bool,
    ) -> Result<Value, String> {
        let plugin_id = plugin.manifest.id.clone();
        let schedule_id = schedule.id.clone();
        let hook = schedule.hook.clone();

        if !plugin
            .manifest
            .hooks
            .iter()
            .any(|declared| declared == &hook)
        {
            let err = format!("scheduled hook '{}' is not declared in plugin.json", hook);
            let finished_at = chrono::Utc::now().timestamp();
            let schedule = scheduler
                .mark_error_with_reschedule(
                    &plugin_id,
                    &schedule_id,
                    finished_at,
                    err.clone(),
                    reschedule,
                )
                .ok()
                .flatten();
            let _ = self.append_plugin_log(
                &plugin_id,
                "error",
                json!({
                    "hook": hook,
                    "status": "error",
                    "trigger": trigger,
                    "scheduleId": schedule_id,
                    "schedule": schedule,
                    "error": err,
                }),
            );
            return Err(err);
        }

        if !plugin.entry_path.exists() {
            let err = format!("entry file not found: {}", plugin.entry_path.display());
            let finished_at = chrono::Utc::now().timestamp();
            let schedule = scheduler
                .mark_error_with_reschedule(
                    &plugin_id,
                    &schedule_id,
                    finished_at,
                    err.clone(),
                    reschedule,
                )
                .ok()
                .flatten();
            let _ = self.append_plugin_log(
                &plugin_id,
                "error",
                json!({
                    "hook": hook,
                    "status": "error",
                    "trigger": trigger,
                    "scheduleId": schedule_id,
                    "schedule": schedule,
                    "error": err,
                }),
            );
            return Err(err);
        }

        let now = chrono::Utc::now().timestamp();
        let running_schedule = scheduler
            .mark_running(&plugin_id, &schedule_id, now)?
            .ok_or_else(|| {
                format!(
                    "schedule '{}' for plugin '{}' is already running or not found",
                    schedule_id, plugin_id
                )
            })?;

        let payload = json!({
            "trigger": trigger,
            "hook": hook,
            "pluginId": plugin_id,
            "schedule": running_schedule,
            "manual": trigger == "schedule:manual",
        });
        let _ = self.append_plugin_log(
            &plugin_id,
            "hook",
            json!({
                "hook": hook,
                "status": "running",
                "trigger": trigger,
                "scheduleId": schedule_id,
            }),
        );

        let plugin_clone = plugin.clone();
        let ctx = PluginContext::default_for_test();
        let services = self.services.clone();
        let config = self.config.clone();
        let hook_str = hook.clone();
        let result = tokio::task::spawn_blocking(move || {
            lua_runtime::execute_hook(&plugin_clone, &hook_str, &ctx, &payload, &services, &config)
        })
        .await;

        let finished_at = chrono::Utc::now().timestamp();
        match result {
            Ok(Ok(value)) => {
                self.update_runtime_status(&plugin_id, PluginRuntimeStatus::Loaded, None)
                    .await;
                let schedule = scheduler
                    .mark_success_with_reschedule(&plugin_id, &schedule_id, finished_at, reschedule)
                    .ok()
                    .flatten();
                let _ = self.append_plugin_log(
                    &plugin_id,
                    "hook",
                    json!({
                        "hook": hook,
                        "status": "ok",
                        "trigger": trigger,
                        "scheduleId": schedule_id,
                        "schedule": schedule,
                        "result": value,
                    }),
                );
                Ok(json!({
                    "hook": hook,
                    "schedule": schedule,
                    "result": value,
                }))
            }
            Ok(Err(err)) => {
                self.update_runtime_status(
                    &plugin_id,
                    PluginRuntimeStatus::Error,
                    Some(err.clone()),
                )
                .await;
                let schedule = scheduler
                    .mark_error_with_reschedule(
                        &plugin_id,
                        &schedule_id,
                        finished_at,
                        err.clone(),
                        reschedule,
                    )
                    .ok()
                    .flatten();
                let _ = self.append_plugin_log(
                    &plugin_id,
                    "error",
                    json!({
                        "hook": hook,
                        "status": "error",
                        "trigger": trigger,
                        "scheduleId": schedule_id,
                        "schedule": schedule,
                        "error": err,
                    }),
                );
                Err(err)
            }
            Err(join_err) => {
                let err = format!("plugin task panicked: {}", join_err);
                self.update_runtime_status(
                    &plugin_id,
                    PluginRuntimeStatus::Error,
                    Some(err.clone()),
                )
                .await;
                let schedule = scheduler
                    .mark_error_with_reschedule(
                        &plugin_id,
                        &schedule_id,
                        finished_at,
                        err.clone(),
                        reschedule,
                    )
                    .ok()
                    .flatten();
                let _ = self.append_plugin_log(
                    &plugin_id,
                    "error",
                    json!({
                        "hook": hook,
                        "status": "panic",
                        "trigger": trigger,
                        "scheduleId": schedule_id,
                        "schedule": schedule,
                        "error": err,
                    }),
                );
                Err(err)
            }
        }
    }

    async fn cleanup_disabled_plugin(&self, plugin: &LoadedPlugin) {
        self.cleanup_plugin_resources(&plugin.manifest.id, &plugin.manifest.permissions)
            .await;
    }

    async fn execute_lifecycle_hook(&self, plugin: LoadedPlugin, hook: &str, payload: Value) {
        if !plugin.entry_path.exists() {
            return;
        }

        let plugin_id = plugin.manifest.id.clone();
        let hook_str = hook.to_string();
        let ctx = PluginContext::app_start(env!("CARGO_PKG_VERSION"), self.desktop);
        let services = self.services.clone();
        let config = self.config.clone();
        let result = tokio::task::spawn_blocking(move || {
            lua_runtime::execute_hook(&plugin, &hook_str, &ctx, &payload, &services, &config)
        })
        .await;

        match result {
            Ok(Ok(value)) => {
                let _ = self.append_plugin_log(
                    &plugin_id,
                    "hook",
                    json!({ "hook": hook, "status": "ok", "trigger": "lifecycle", "result": value }),
                );
            }
            Ok(Err(err)) => {
                warn!(
                    plugin = %plugin_id,
                    hook = %hook,
                    error = %err,
                    "Plugin lifecycle hook failed; continuing"
                );
                let _ = self.append_plugin_log(
                    &plugin_id,
                    "error",
                    json!({ "hook": hook, "status": "error", "trigger": "lifecycle", "error": err }),
                );
            }
            Err(err) => {
                warn!(
                    plugin = %plugin_id,
                    hook = %hook,
                    error = %err,
                    "Plugin lifecycle task panicked; continuing"
                );
                let _ = self.append_plugin_log(
                    &plugin_id,
                    "error",
                    json!({ "hook": hook, "status": "panic", "trigger": "lifecycle", "error": err.to_string() }),
                );
            }
        }
    }

    /// Emite hook para todos os plugins inscritos. Cada execucao Lua roda em
    /// `tokio::task::spawn_blocking` para nao travar o runtime async durante
    /// scripts longos.
    pub async fn emit_hook(&self, hook: &str, ctx: PluginContext, payload: Value) -> usize {
        if self.hook_bus.receiver_count() > 0 {
            self.hook_bus.emit(HookEvent {
                hook: hook.to_string(),
                ctx: ctx.clone(),
                payload: payload.clone(),
            });
        }

        if !self.has_hook_subscriber(hook).await {
            return 0;
        }

        let plugins: Vec<LoadedPlugin> = self
            .plugins
            .read()
            .await
            .values()
            .filter(|plugin| {
                plugin.manifest.enabled
                    && !matches!(
                        plugin.runtime_status,
                        PluginRuntimeStatus::PendingApproval | PluginRuntimeStatus::Disabled
                    )
                    && plugin.manifest.hooks.iter().any(|h| h == hook)
            })
            .cloned()
            .collect();

        let emit_started = Instant::now();
        let mut interested = 0;
        for plugin in plugins {
            interested += 1;
            let plugin_started = Instant::now();

            let plugin_clone = plugin.clone();
            let hook_str = hook.to_string();
            let ctx_clone = ctx.clone();
            let payload_clone = payload.clone();
            let services = self.services.clone();
            let config = self.config.clone();

            // Lua e bloqueante: rodar em pool dedicado para nao travar o runtime async.
            let result = tokio::task::spawn_blocking(move || {
                lua_runtime::execute_hook(
                    &plugin_clone,
                    &hook_str,
                    &ctx_clone,
                    &payload_clone,
                    &services,
                    &config,
                )
            })
            .await;

            match result {
                Ok(Ok(value)) => {
                    let elapsed_ms = plugin_started.elapsed().as_millis() as u64;
                    self.update_runtime_status(
                        &plugin.manifest.id,
                        PluginRuntimeStatus::Loaded,
                        None,
                    )
                    .await;
                    let _ = self.append_plugin_log(
                        &plugin.manifest.id,
                        "hook",
                        json!({ "hook": hook, "status": "ok", "elapsedMs": elapsed_ms, "result": value }),
                    );
                    debug!(
                        plugin = %plugin.manifest.id,
                        hook = %hook,
                        elapsed_ms,
                        "Plugin hook completed"
                    );
                }
                Ok(Err(err)) => {
                    let elapsed_ms = plugin_started.elapsed().as_millis() as u64;
                    self.update_runtime_status(
                        &plugin.manifest.id,
                        PluginRuntimeStatus::Error,
                        Some(err.clone()),
                    )
                    .await;
                    let _ = self.append_plugin_log(
                        &plugin.manifest.id,
                        "error",
                        json!({ "hook": hook, "status": "error", "elapsedMs": elapsed_ms, "error": err }),
                    );
                    warn!(
                        plugin = %plugin.manifest.id,
                        hook = %hook,
                        elapsed_ms,
                        "Plugin hook failed"
                    );
                }
                Err(join_err) => {
                    let elapsed_ms = plugin_started.elapsed().as_millis() as u64;
                    let err = format!("plugin task panicked: {}", join_err);
                    self.update_runtime_status(
                        &plugin.manifest.id,
                        PluginRuntimeStatus::Error,
                        Some(err.clone()),
                    )
                    .await;
                    let _ = self.append_plugin_log(
                        &plugin.manifest.id,
                        "error",
                        json!({ "hook": hook, "status": "panic", "elapsedMs": elapsed_ms, "error": err }),
                    );
                    warn!(
                        plugin = %plugin.manifest.id,
                        hook = %hook,
                        elapsed_ms,
                        "Plugin hook panicked"
                    );
                }
            }
        }
        debug!(
            hook = %hook,
            plugins = interested,
            elapsed_ms = emit_started.elapsed().as_millis() as u64,
            "Plugin hook emitted"
        );
        interested
    }

    /// Executa um hook em um unico plugin (usado por `POST /plugins/:id/test-hook`).
    /// Retorna `(runtime_status, result_or_error)`. Nao depende do plugin estar
    /// inscrito no hook.
    pub async fn execute_test_hook(
        &self,
        plugin_id: &str,
        hook: &str,
        ctx: PluginContext,
        payload: Value,
    ) -> Result<Value, String> {
        let plugin = self
            .get_plugin(plugin_id)
            .await
            .ok_or_else(|| format!("plugin '{}' not found", plugin_id))?;

        if !plugin.manifest.enabled {
            return Err(format!("plugin '{}' is disabled", plugin_id));
        }

        let plugin_clone = plugin.clone();
        let hook_str = hook.to_string();
        let services = self.services.clone();
        let config = self.config.clone();

        let _ = self.append_plugin_log(
            &plugin.manifest.id,
            "hook",
            json!({ "hook": hook, "status": "running", "trigger": "test" }),
        );

        let result = tokio::task::spawn_blocking(move || {
            lua_runtime::execute_hook(&plugin_clone, &hook_str, &ctx, &payload, &services, &config)
        })
        .await
        .map_err(|err| format!("plugin task panicked: {}", err))?;

        match &result {
            Ok(value) => {
                self.update_runtime_status(plugin_id, PluginRuntimeStatus::Loaded, None)
                    .await;
                let _ = self.append_plugin_log(
                    plugin_id,
                    "hook",
                    json!({ "hook": hook, "status": "ok", "trigger": "test", "result": value }),
                );
            }
            Err(err) => {
                self.update_runtime_status(
                    plugin_id,
                    PluginRuntimeStatus::Error,
                    Some(err.clone()),
                )
                .await;
                let _ = self.append_plugin_log(
                    plugin_id,
                    "error",
                    json!({ "hook": hook, "status": "error", "trigger": "test", "error": err }),
                );
            }
        }
        result
    }

    async fn update_runtime_status(
        &self,
        plugin_id: &str,
        status: PluginRuntimeStatus,
        last_error: Option<String>,
    ) {
        let mut plugins = self.plugins.write().await;
        if let Some(plugin) = plugins.get_mut(plugin_id) {
            plugin.runtime_status = status;
            plugin.last_error = last_error;
        }
    }

    pub fn plugin_storage_file(&self, plugin_id: &str, key: &str) -> Result<PathBuf, String> {
        validate_plugin_id(plugin_id)?;
        let safe_key = sanitize_storage_key(key)?;
        Ok(self
            .storage_root
            .join(plugin_id)
            .join(format!("{}.json", safe_key)))
    }

    pub fn append_plugin_log(
        &self,
        plugin_id: &str,
        level: &str,
        payload: Value,
    ) -> Result<(), String> {
        validate_plugin_id(plugin_id)?;
        let summary = payload
            .get("error")
            .and_then(Value::as_str)
            .map(ToString::to_string)
            .unwrap_or_else(|| payload.to_string());
        if level.eq_ignore_ascii_case("error") || level.eq_ignore_ascii_case("warn") {
            global_extension_logs().push("plugin", plugin_id, level, summary, None);
        }
        let log_path = self.log_root.join(format!("{}.log", plugin_id));
        append_bounded_log_line(&log_path, level, payload, self.config.log_max_bytes)
    }

    pub fn clear_plugin_logs(&self, plugin_id: &str) -> Result<(), String> {
        validate_plugin_id(plugin_id)?;
        let log_path = self.log_root.join(format!("{}.log", plugin_id));
        if log_path.exists() {
            fs::write(&log_path, "").map_err(|err| err.to_string())?;
        }
        Ok(())
    }

    pub fn read_plugin_log_tail(
        &self,
        plugin_id: &str,
        max_lines: usize,
    ) -> Result<Vec<String>, String> {
        validate_plugin_id(plugin_id)?;
        let log_path = self.log_root.join(format!("{}.log", plugin_id));
        if !log_path.exists() {
            return Ok(Vec::new());
        }
        read_tail_lines(&log_path, max_lines, self.config.log_max_bytes)
    }

    pub fn delete_plugin_storage(
        &self,
        plugin_id: &str,
        key: Option<&str>,
    ) -> Result<usize, String> {
        validate_plugin_id(plugin_id)?;
        let dir = self.storage_root.join(plugin_id);
        if !dir.exists() {
            return Ok(0);
        }

        if let Some(key) = key {
            let file = self.plugin_storage_file(plugin_id, key)?;
            if file.exists() {
                fs::remove_file(file).map_err(|err| err.to_string())?;
                return Ok(1);
            }
            return Ok(0);
        }

        let mut removed = 0;
        for entry in fs::read_dir(&dir).map_err(|err| err.to_string())?.flatten() {
            let path = entry.path();
            if path.extension().and_then(|s| s.to_str()) != Some("json") {
                continue;
            }
            // Keep scheduled job definitions intact unless a single key is explicitly removed.
            if path.file_name().and_then(|s| s.to_str()) == Some("__schedules.json") {
                continue;
            }
            if fs::remove_file(path).is_ok() {
                removed += 1;
            }
        }
        Ok(removed)
    }

    pub fn list_plugin_storage(&self, plugin_id: &str) -> Result<Vec<(String, Value)>, String> {
        validate_plugin_id(plugin_id)?;
        let dir = self.storage_root.join(plugin_id);
        if !dir.exists() {
            return Ok(Vec::new());
        }
        let mut items = Vec::new();
        for entry in fs::read_dir(&dir).map_err(|err| err.to_string())?.flatten() {
            let path = entry.path();
            if path.extension().and_then(|s| s.to_str()) != Some("json") {
                continue;
            }
            let name = path
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_default();
            let value = fs::read_to_string(&path)
                .ok()
                .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
                .unwrap_or(Value::Null);
            items.push((name, value));
        }
        items.sort_by(|a, b| a.0.cmp(&b.0));
        Ok(items)
    }
}

pub(crate) fn append_bounded_log_line(
    log_path: &Path,
    level: &str,
    payload: Value,
    max_bytes: u64,
) -> Result<(), String> {
    if let Some(parent) = log_path.parent() {
        fs::create_dir_all(parent).map_err(|err| err.to_string())?;
    }

    let line = json!({
        "ts": chrono::Utc::now().to_rfc3339(),
        "level": level,
        "payload": payload,
    })
    .to_string();

    if max_bytes > 0 {
        if let Ok(meta) = fs::metadata(log_path) {
            if meta.len() > max_bytes {
                compact_log_file(log_path, (max_bytes / 2).max(8 * 1024));
            }
        }
    }

    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_path)
        .map_err(|err| err.to_string())?;
    writeln!(file, "{}", line).map_err(|err| err.to_string())
}

fn compact_log_file(log_path: &Path, keep_bytes: u64) {
    let Ok(tail) = read_tail_bytes(log_path, keep_bytes) else {
        return;
    };
    let start = tail
        .iter()
        .position(|byte| *byte == b'\n')
        .map(|idx| idx + 1)
        .unwrap_or(0);
    let _ = fs::write(log_path, &tail[start..]);
}

fn read_tail_bytes(path: &Path, max_bytes: u64) -> Result<Vec<u8>, String> {
    let mut file = File::open(path).map_err(|err| err.to_string())?;
    let len = file.metadata().map_err(|err| err.to_string())?.len();
    let window = len.min(max_bytes.max(1));
    let offset = len.saturating_sub(window);
    file.seek(SeekFrom::Start(offset))
        .map_err(|err| err.to_string())?;
    let mut buf = Vec::with_capacity(window as usize);
    file.read_to_end(&mut buf).map_err(|err| err.to_string())?;
    Ok(buf)
}

fn read_tail_lines(
    path: &Path,
    max_lines: usize,
    max_bytes: u64,
) -> Result<Vec<String>, String> {
    let tail_window = max_bytes.clamp(64 * 1024, 512 * 1024);
    let bytes = read_tail_bytes(path, tail_window)?;
    let raw = String::from_utf8_lossy(&bytes);
    let mut lines: Vec<String> = raw.lines().map(str::to_string).collect();
    if bytes.len() as u64 >= tail_window && !lines.is_empty() {
        // First partial line at seek offset could be truncated mid-JSON.
        lines.remove(0);
    }
    if lines.len() > max_lines {
        let drop = lines.len() - max_lines;
        lines.drain(0..drop);
    }
    Ok(lines)
}

fn copy_dir_recursive(src: &Path, dest: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dest)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let from = entry.path();
        let to = dest.join(entry.file_name());
        if from.is_dir() {
            copy_dir_recursive(&from, &to)?;
        } else {
            fs::copy(&from, &to)?;
        }
    }
    Ok(())
}

fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    digest.iter().map(|b| format!("{:02x}", b)).collect()
}

fn canonicalize_json(value: &Value) -> Value {
    match value {
        Value::Object(map) => {
            let sorted: BTreeMap<&String, &Value> = map.iter().collect();
            let mut out = serde_json::Map::new();
            for (k, v) in sorted {
                out.insert((*k).clone(), canonicalize_json(v));
            }
            Value::Object(out)
        }
        Value::Array(items) => Value::Array(items.iter().map(canonicalize_json).collect()),
        _ => value.clone(),
    }
}

fn hash_plugin_file(rel_path: &str, bytes: &[u8]) -> String {
    if rel_path == "plugin.json" {
        if let Ok(mut value) = serde_json::from_slice::<Value>(bytes) {
            if let Some(obj) = value.as_object_mut() {
                obj.remove("enabled");
            }
            let canonical = canonicalize_json(&value);
            if let Ok(serialized) = serde_json::to_vec(&canonical) {
                return sha256_hex(&serialized);
            }
        }
    }
    let lower = rel_path.to_ascii_lowercase();
    if lower.ends_with(".lua")
        || lower.ends_with(".luau")
        || lower.ends_with(".json")
        || lower.ends_with(".txt")
        || lower.ends_with(".md")
    {
        let text = String::from_utf8_lossy(bytes);
        let normalized = text.replace("\r\n", "\n");
        return sha256_hex(normalized.as_bytes());
    }
    sha256_hex(bytes)
}

fn collect_plugin_file_hashes_inner(
    root: &Path,
    dir: &Path,
    out: &mut BTreeMap<String, String>,
) -> std::io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            collect_plugin_file_hashes_inner(root, &path, out)?;
        } else if path.is_file() {
            let rel = path
                .strip_prefix(root)
                .unwrap_or(&path)
                .to_string_lossy()
                .replace('\\', "/");
            let bytes = fs::read(&path)?;
            out.insert(rel.clone(), hash_plugin_file(&rel, &bytes));
        }
    }
    Ok(())
}

fn collect_plugin_file_hashes(dir: &Path) -> std::io::Result<BTreeMap<String, String>> {
    let mut out = BTreeMap::new();
    collect_plugin_file_hashes_inner(dir, dir, &mut out)?;
    Ok(out)
}

fn tracked_files_match(dir: &Path, files: &BTreeMap<String, String>) -> bool {
    files.iter().all(|(rel, expected_hash)| {
        let Ok(bytes) = fs::read(dir.join(rel)) else {
            return false;
        };
        hash_plugin_file(rel, &bytes) == *expected_hash
    })
}

fn is_known_legacy_bundled_entry(plugin_id: &str, entry_hash: &str) -> bool {
    plugin_id == "discord-rpc"
        && matches!(
            entry_hash,
            "70c1b6cb4b32bdc7f53bba6d013fd01ebeb33fddea807b7bed7427517fad0f9d"
                | "268efb9fb2ab065f6e621aba362dae0e2b685000636730786ed27e6cfa083d8d"
        )
}

fn write_bundled_state(path: &Path, state: &BundledPluginState) -> std::io::Result<()> {
    let pretty = serde_json::to_vec_pretty(state)
        .map_err(|err| std::io::Error::new(std::io::ErrorKind::Other, err))?;
    fs::write(path, pretty)
}

fn patch_manifest_enabled(manifest_path: &Path, enabled: bool) -> std::io::Result<()> {
    let raw = fs::read_to_string(manifest_path)?;
    let mut value: Value = serde_json::from_str(&raw)
        .map_err(|err| std::io::Error::new(std::io::ErrorKind::InvalidData, err))?;
    if let Some(obj) = value.as_object_mut() {
        obj.insert("enabled".to_string(), Value::Bool(enabled));
    }
    let pretty = serde_json::to_string_pretty(&value)
        .map_err(|err| std::io::Error::new(std::io::ErrorKind::Other, err))?;
    fs::write(manifest_path, pretty)
}

fn sanitize_storage_key(key: &str) -> Result<String, String> {
    let trimmed = key.trim();
    if trimmed.is_empty() {
        return Err("storage key is required".to_string());
    }

    let sanitized: String = trimmed
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' || ch == '.' {
                ch
            } else {
                '_'
            }
        })
        .collect();

    if sanitized == "." || sanitized == ".." || sanitized.contains("..") {
        Err("storage key cannot traverse directories".to_string())
    } else {
        Ok(sanitized)
    }
}

#[cfg(test)]
mod tests {
    use std::time::{SystemTime, UNIX_EPOCH};

    use super::*;
    use crate::plugins::services::PluginScheduler;

    fn temp_root(label: &str) -> PathBuf {
        std::env::temp_dir().join(format!(
            "waluna-plugin-manager-{}-{}-{}",
            label,
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ))
    }

    fn write_plugin(plugin_dir: &Path, manifest: Value, lua: &str) {
        fs::create_dir_all(plugin_dir).unwrap();
        fs::write(
            plugin_dir.join("plugin.json"),
            serde_json::to_vec_pretty(&manifest).unwrap(),
        )
        .unwrap();
        fs::write(plugin_dir.join("plugin.lua"), lua).unwrap();
    }

    #[tokio::test]
    async fn loads_manifest_and_executes_real_lua_plugin_hook() {
        let root = temp_root("smoke");
        let plugins_root = root.join("plugins");
        let storage_root = root.join("storage");
        let log_root = root.join("logs");

        write_plugin(
            &plugins_root.join("real"),
            json!({
                "id": "real",
                "name": "Real Plugin",
                "version": "1.0.0",
                "entry": "plugin.lua",
                "enabled": true,
                "permissions": ["log:write", "storage:write", "time:read"],
                "hooks": ["on_app_start"]
            }),
            r#"
function on_app_start(ctx, payload)
  waluna.log.info({ message = "started", desktop = ctx.app.desktop })
  waluna.storage.set("last_hook", { hook = payload.hook, at = waluna.time.now() })
  return { ok = true, plugin = waluna.plugin.id }
end
"#,
        );

        let manager = PluginManager::new(
            plugins_root,
            storage_root.clone(),
            log_root.clone(),
            HookBus::default(),
        );

        let report = manager.load_installed().await;
        assert_eq!(report.loaded, 1);
        assert_eq!(report.failed, 0);

        let ran = manager
            .emit_hook(
                "on_app_start",
                PluginContext::app_start("test", true),
                json!({ "hook": "on_app_start" }),
            )
            .await;

        assert_eq!(ran, 1);
        assert!(storage_root.join("real").join("last_hook.json").exists());
        assert!(log_root.join("real.log").exists());

        let plugins = manager.list_plugins().await;
        assert!(matches!(
            plugins[0].runtime_status,
            PluginRuntimeStatus::Loaded
        ));
        assert!(plugins[0].last_error.is_none());

        let _ = fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn due_schedule_executes_real_lua_hook() {
        let root = temp_root("schedule-due");
        let plugins_root = root.join("plugins");
        let storage_root = root.join("storage");
        let scheduler = PluginScheduler::new(&storage_root);

        write_plugin(
            &plugins_root.join("timer"),
            json!({
                "id": "timer",
                "name": "Timer",
                "version": "1.0.0",
                "entry": "plugin.lua",
                "enabled": true,
                "permissions": ["log:write", "schedule:write", "assets:write"],
                "hooks": ["on_app_start", "on_timer_tick"]
            }),
            r#"
function on_app_start(ctx, payload)
  waluna.schedule.every({
    id = "minute",
    hook = "on_timer_tick",
    intervalSeconds = 60,
    runOnRegister = true
  })
  return { ok = true }
end

function on_timer_tick(ctx, payload)
  waluna.assets.write_json("timer-ran.json", {
    ok = true,
    trigger = payload.trigger,
    scheduleId = payload.schedule.id
  })
  return { ok = true, trigger = payload.trigger }
end
"#,
        );

        let manager = PluginManager::new(
            plugins_root.clone(),
            storage_root.clone(),
            root.join("logs"),
            HookBus::default(),
        )
        .with_services(PluginRuntimeServices::new().with_scheduler(scheduler.clone()));

        let report = manager.load_installed().await;
        assert_eq!(report.loaded, 1);
        assert_eq!(report.failed, 0);

        let registered = manager
            .emit_hook(
                "on_app_start",
                PluginContext::app_start("test", true),
                json!({ "hook": "on_app_start" }),
            )
            .await;
        assert_eq!(registered, 1);

        let ran = manager.run_due_schedules_once().await;
        assert_eq!(ran, 1);
        assert!(plugins_root.join("timer").join("timer-ran.json").exists());

        let status = scheduler
            .status("timer", Some("minute"))
            .unwrap()
            .into_iter()
            .next()
            .unwrap();
        assert_eq!(status.success_count, 1);
        assert_eq!(status.failure_count, 0);

        let _ = fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn manual_schedule_run_preserves_next_run_at() {
        let root = temp_root("schedule-manual");
        let plugins_root = root.join("plugins");
        let storage_root = root.join("storage");
        let scheduler = PluginScheduler::new(&storage_root);

        write_plugin(
            &plugins_root.join("timer"),
            json!({
                "id": "timer",
                "name": "Timer",
                "version": "1.0.0",
                "entry": "plugin.lua",
                "enabled": true,
                "permissions": ["log:write", "schedule:write", "assets:write"],
                "hooks": ["on_app_start", "on_timer_tick"]
            }),
            r#"
function on_app_start(ctx, payload)
  waluna.schedule.every({
    id = "monthly",
    hook = "on_timer_tick",
    every = "1mo",
    runOnRegister = false
  })
  return { ok = true }
end

function on_timer_tick(ctx, payload)
  waluna.assets.write_json("manual-ran.json", {
    ok = true,
    trigger = payload.trigger,
    manual = payload.manual
  })
  return { ok = true, trigger = payload.trigger, manual = payload.manual }
end
"#,
        );

        let manager = PluginManager::new(
            plugins_root.clone(),
            storage_root.clone(),
            root.join("logs"),
            HookBus::default(),
        )
        .with_services(PluginRuntimeServices::new().with_scheduler(scheduler.clone()));

        manager.load_installed().await;
        manager
            .emit_hook(
                "on_app_start",
                PluginContext::app_start("test", true),
                json!({ "hook": "on_app_start" }),
            )
            .await;

        let before = scheduler
            .status("timer", Some("monthly"))
            .unwrap()
            .into_iter()
            .next()
            .unwrap()
            .next_run_at;

        let result = manager
            .run_plugin_schedule("timer", "monthly")
            .await
            .unwrap();
        assert_eq!(result["result"]["manual"], json!(true));
        assert!(plugins_root.join("timer").join("manual-ran.json").exists());

        let after = scheduler
            .status("timer", Some("monthly"))
            .unwrap()
            .into_iter()
            .next()
            .unwrap();
        assert_eq!(after.next_run_at, before);
        assert_eq!(after.success_count, 1);

        let _ = fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn set_plugin_enabled_persists_to_manifest() {
        let root = temp_root("toggle");
        let plugins_root = root.join("plugins");

        write_plugin(
            &plugins_root.join("toggle"),
            json!({
                "id": "toggle",
                "name": "Toggle",
                "version": "1.0.0",
                "entry": "plugin.lua",
                "enabled": true,
                "permissions": [],
                "hooks": []
            }),
            "function on_app_start() end",
        );

        let manager = PluginManager::new(
            plugins_root.clone(),
            root.join("storage"),
            root.join("logs"),
            HookBus::default(),
        );
        manager.load_installed().await;

        manager.set_plugin_enabled("toggle", false).await.unwrap();
        let raw = fs::read_to_string(plugins_root.join("toggle").join("plugin.json")).unwrap();
        let value: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(value["enabled"], false);

        let plugin = manager.get_plugin("toggle").await.unwrap();
        assert!(matches!(
            plugin.runtime_status,
            PluginRuntimeStatus::Disabled
        ));

        manager.set_plugin_enabled("toggle", true).await.unwrap();
        let plugin = manager.get_plugin("toggle").await.unwrap();
        assert!(matches!(
            plugin.runtime_status,
            PluginRuntimeStatus::ManifestLoaded
        ));

        let _ = fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn set_plugin_enabled_runs_disable_lifecycle_hook() {
        let root = temp_root("disable-hook");
        let plugins_root = root.join("plugins");
        let storage_root = root.join("storage");

        write_plugin(
            &plugins_root.join("toggle"),
            json!({
                "id": "toggle",
                "name": "Toggle",
                "version": "1.0.0",
                "entry": "plugin.lua",
                "enabled": true,
                "permissions": ["storage:write"],
                "hooks": []
            }),
            r#"
function on_plugin_disabled(ctx, payload)
  waluna.storage.set("teardown", {
    pluginId = payload.pluginId,
    reason = payload.reason,
    enabled = payload.enabled
  })
end
"#,
        );

        let manager = PluginManager::new(
            plugins_root.clone(),
            storage_root.clone(),
            root.join("logs"),
            HookBus::default(),
        );
        manager.load_installed().await;

        let plugin = manager.set_plugin_enabled("toggle", false).await.unwrap();
        assert!(matches!(
            plugin.runtime_status,
            PluginRuntimeStatus::Disabled
        ));

        let raw = fs::read_to_string(storage_root.join("toggle").join("teardown.json")).unwrap();
        let value: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(value["pluginId"], "toggle");
        assert_eq!(value["reason"], "disabled");
        assert_eq!(value["enabled"], false);

        let _ = fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn seeds_bundled_plugins_into_root_dir() {
        let root = temp_root("seed");
        let bundled = root.join("bundled");
        let plugins_root = root.join("plugins");

        write_plugin(
            &bundled.join("seedy"),
            json!({
                "id": "seedy",
                "name": "Seedy",
                "version": "1.0.0",
                "entry": "plugin.lua",
                "enabled": true,
                "permissions": [],
                "hooks": []
            }),
            "function on_app_start() end",
        );

        let manager = PluginManager::new(
            plugins_root.clone(),
            root.join("storage"),
            root.join("logs"),
            HookBus::default(),
        )
        .with_bundled_dir(Some(bundled));

        let report = manager.load_installed().await;
        assert_eq!(report.failed, 0);
        assert!(plugins_root.join("seedy").join("plugin.json").exists());
        assert!(plugins_root.join("seedy").join("plugin.lua").exists());
        assert!(plugins_root
            .join("seedy")
            .join(BUNDLED_STATE_FILE)
            .exists());

        let _ = fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn updates_unmodified_bundled_plugin_preserving_enabled_and_storage() {
        let root = temp_root("bundled-update");
        let bundled = root.join("bundled");
        let plugins_root = root.join("plugins");
        let storage_root = root.join("storage");

        write_plugin(
            &bundled.join("seedy"),
            json!({
                "id": "seedy",
                "name": "Seedy",
                "version": "1.0.0",
                "entry": "plugin.lua",
                "enabled": true,
                "permissions": [],
                "hooks": []
            }),
            "function on_app_start() return { v = 1 } end",
        );

        let manager = PluginManager::new(
            plugins_root.clone(),
            storage_root.clone(),
            root.join("logs"),
            HookBus::default(),
        )
        .with_bundled_dir(Some(bundled.clone()));

        manager.load_installed().await;
        manager.set_plugin_enabled("seedy", false).await.unwrap();
        fs::create_dir_all(storage_root.join("seedy")).unwrap();
        fs::write(
            storage_root.join("seedy").join("config.json"),
            r#"{"privacyMode":true}"#,
        )
        .unwrap();

        write_plugin(
            &bundled.join("seedy"),
            json!({
                "id": "seedy",
                "name": "Seedy",
                "version": "1.1.0",
                "entry": "plugin.lua",
                "enabled": true,
                "permissions": [],
                "hooks": ["on_player_timeupdate"]
            }),
            "function on_app_start() return { v = 2 } end",
        );

        let report = manager.load_installed().await;
        assert_eq!(report.failed, 0);
        let loaded = manager.get_plugin("seedy").await.unwrap();
        assert_eq!(loaded.manifest.version, "1.1.0");
        assert!(!loaded.manifest.enabled);
        assert!(loaded
            .manifest
            .hooks
            .contains(&"on_player_timeupdate".to_string()));
        let lua = fs::read_to_string(plugins_root.join("seedy").join("plugin.lua")).unwrap();
        assert!(lua.contains("v = 2"));
        let config_raw =
            fs::read_to_string(storage_root.join("seedy").join("config.json")).unwrap();
        assert_eq!(config_raw, r#"{"privacyMode":true}"#);

        let _ = fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn skips_bundled_update_when_user_customized_plugin() {
        let root = temp_root("bundled-custom-skip");
        let bundled = root.join("bundled");
        let plugins_root = root.join("plugins");

        write_plugin(
            &bundled.join("seedy"),
            json!({
                "id": "seedy",
                "name": "Seedy",
                "version": "1.0.0",
                "entry": "plugin.lua",
                "enabled": true,
                "permissions": [],
                "hooks": []
            }),
            "function on_app_start() return { v = 1 } end",
        );

        let manager = PluginManager::new(
            plugins_root.clone(),
            root.join("storage"),
            root.join("logs"),
            HookBus::default(),
        )
        .with_bundled_dir(Some(bundled.clone()));

        manager.load_installed().await;
        fs::write(
            plugins_root.join("seedy").join("plugin.lua"),
            "function on_app_start() return { custom = true } end",
        )
        .unwrap();

        write_plugin(
            &bundled.join("seedy"),
            json!({
                "id": "seedy",
                "name": "Seedy",
                "version": "1.1.0",
                "entry": "plugin.lua",
                "enabled": true,
                "permissions": [],
                "hooks": []
            }),
            "function on_app_start() return { v = 2 } end",
        );

        manager.load_installed().await;
        let loaded = manager.get_plugin("seedy").await.unwrap();
        assert_eq!(loaded.manifest.version, "1.0.0");
        let lua = fs::read_to_string(plugins_root.join("seedy").join("plugin.lua")).unwrap();
        assert!(lua.contains("custom = true"));

        let _ = fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn upgrades_legacy_unmarked_discord_rpc_without_losing_privacy_config() {
        let root = temp_root("legacy-discord-rpc");
        let bundled = root.join("bundled");
        let plugins_root = root.join("plugins");
        let storage_root = root.join("storage");

        let legacy_lua = include_str!("../../tests/fixtures/discord-rpc-0.4.3.lua");
        write_plugin(
            &plugins_root.join("discord-rpc"),
            json!({
                "id": "discord-rpc",
                "name": "Discord RPC",
                "version": "0.4.3",
                "entry": "plugin.lua",
                "enabled": false,
                "permissions": ["discord:rpc", "storage:read", "storage:write"],
                "hooks": ["on_app_start"]
            }),
            legacy_lua,
        );
        fs::create_dir_all(storage_root.join("discord-rpc")).unwrap();
        fs::write(
            storage_root.join("discord-rpc").join("config.json"),
            r#"{"privacyMode":true}"#,
        )
        .unwrap();

        write_plugin(
            &bundled.join("discord-rpc"),
            json!({
                "id": "discord-rpc",
                "name": "Discord RPC",
                "version": "0.5.0",
                "entry": "plugin.lua",
                "enabled": true,
                "permissions": ["discord:rpc", "storage:read", "storage:write"],
                "hooks": ["on_app_start", "on_player_timeupdate"]
            }),
            "function on_app_start() return { upgraded = true } end",
        );

        let manager = PluginManager::new(
            plugins_root.clone(),
            storage_root.clone(),
            root.join("logs"),
            HookBus::default(),
        )
        .with_bundled_dir(Some(bundled));

        let report = manager.load_installed().await;
        assert_eq!(report.failed, 0);

        let loaded = manager.get_plugin("discord-rpc").await.unwrap();
        assert_eq!(loaded.manifest.version, "0.5.0");
        assert!(!loaded.manifest.enabled);
        assert!(loaded
            .manifest
            .hooks
            .contains(&"on_player_timeupdate".to_string()));
        assert!(plugins_root
            .join("discord-rpc")
            .join(BUNDLED_STATE_FILE)
            .exists());
        let config_raw =
            fs::read_to_string(storage_root.join("discord-rpc").join("config.json")).unwrap();
        assert_eq!(config_raw, r#"{"privacyMode":true}"#);

        let _ = fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn executes_bundled_discord_rpc_hooks_under_lua_sandbox() {
        let root = temp_root("discord-rpc-smoke");
        let plugins_root = root.join("plugins");
        let storage_root = root.join("storage");
        let log_root = root.join("logs");

        let bundled_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("core/bundled/plugins/discord-rpc");
        let manifest_raw = fs::read_to_string(bundled_dir.join("plugin.json")).unwrap();
        let manifest: Value = serde_json::from_str(&manifest_raw).unwrap();
        let lua = fs::read_to_string(bundled_dir.join("plugin.lua")).unwrap();
        write_plugin(&plugins_root.join("discord-rpc"), manifest, &lua);

        let player_state = crate::plugins::services::PlayerStateProvider::new();
        let discord_rpc = Arc::new(crate::plugins::services::DiscordRpcService::new(None));
        let services = PluginRuntimeServices::new()
            .with_player_state(player_state.clone())
            .with_discord(discord_rpc);

        let manager = PluginManager::new(
            plugins_root,
            storage_root.clone(),
            log_root,
            HookBus::default(),
        )
        .with_services(services);

        let report = manager.load_installed().await;
        assert_eq!(report.loaded, 1);
        assert_eq!(report.failed, 0);

        let ctx = PluginContext::app_start("0.1.5", true);
        let start_res = manager
            .execute_test_hook("discord-rpc", "on_app_start", ctx.clone(), json!({}))
            .await
            .unwrap();
        assert_eq!(start_res["ok"], true);

        player_state.update_page(json!({ "route": "/calendar", "search": "?tab=episodes" }));
        let page_res = manager
            .execute_test_hook(
                "discord-rpc",
                "on_page_changed",
                ctx.clone(),
                json!({ "page": { "route": "/calendar", "search": "?tab=episodes" } }),
            )
            .await
            .unwrap();
        assert_eq!(page_res["ok"], true);

        player_state.update_page(json!({ "route": "/watch/1", "watching": true }));
        player_state.update_anime(json!({ "title": "Frieren", "anilistId": 154587 }));
        player_state.update_episode(json!({ "number": 1, "title": "O Fim da Jornada" }));
        player_state.update_playback(json!({
            "currentTime": 120.0,
            "duration": 1440.0,
            "paused": false
        }));

        let watch_res = manager
            .execute_test_hook("discord-rpc", "on_stream_started", ctx.clone(), json!({}))
            .await
            .unwrap();
        assert_eq!(watch_res["ok"], true);

        let time_res = manager
            .execute_test_hook("discord-rpc", "on_player_timeupdate", ctx.clone(), json!({}))
            .await
            .unwrap();
        assert_eq!(time_res["ok"], true);

        let end_res = manager
            .execute_test_hook("discord-rpc", "on_player_ended", ctx, json!({}))
            .await
            .unwrap();
        assert_eq!(end_res["ok"], true);

        assert!(storage_root.join("discord-rpc").join("config.json").exists());
        let _ = fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn executes_bundled_custom_cursors_and_parses_inf_and_ani() {
        let root = temp_root("bundled-custom-cursors");
        let plugins_root = root.join("plugins");
        let storage_root = root.join("storage");
        let log_root = root.join("logs");
        let bundled_src = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("core")
            .join("bundled")
            .join("plugins")
            .join("custom-cursors");
        let plugin_dest = plugins_root.join("custom-cursors");
        copy_dir_recursive(&bundled_src, &plugin_dest).unwrap();

        let ui_registry = crate::plugins::services::PluginUiRegistry::default();
        let events = crate::plugins::services::PluginEventBus::with_limits(64, 65_536);
        let services = PluginRuntimeServices::new()
            .with_ui_registry(ui_registry.clone())
            .with_events(events);

        let manager = PluginManager::new(
            plugins_root.clone(),
            storage_root.clone(),
            log_root,
            HookBus::default(),
        )
        .with_desktop(true)
        .with_services(services);

        let report = manager.load_installed().await;
        assert_eq!(report.loaded, 1);
        assert_eq!(report.failed, 0);

        let ctx = PluginContext::app_start("0.1.5", true);
        let start_res = manager
            .execute_test_hook("custom-cursors", "on_app_start", ctx, json!({}))
            .await
            .unwrap();
        assert_eq!(start_res["ok"], true);
        assert_eq!(start_res["packCount"], 4);
        assert_eq!(start_res["applied"]["pack"], "classic");
        assert_eq!(start_res["applied"]["name"], "Classic Navi");
        assert_eq!(start_res["applied"]["mode"], "native");
        assert_eq!(start_res["applied"]["size"], 32);

        let schemas = ui_registry.list_settings_schemas().await;
        assert_eq!(schemas.len(), 1);
        let pack_field = schemas[0]
            .fields
            .iter()
            .find(|f| f.id == "pack")
            .expect("pack field");
        let labels: Vec<&str> = pack_field
            .options
            .iter()
            .map(|o| o.label.as_str())
            .collect();
        assert_eq!(
            labels,
            vec!["Classic Navi", "Pixel Cyber", "Navi Refined", "Mini Lains"]
        );
        for opt in &pack_field.options {
            let images = &opt.preview.as_ref().expect("preview").images;
            assert!(
                !images.is_empty(),
                "expected preview images for {}",
                opt.label
            );
        }

        assert!(plugin_dest
            .join("assets")
            .join("cache")
            .join("mini-lains")
            .join("pointer.cur")
            .exists());

        let native_classic = ui_registry
            .current_native_cursors()
            .expect("native cursor profile");
        assert_eq!(native_classic.size, 32);
        assert!(native_classic.roles["pointer"].ends_with("01_normal.cur"));

        let styles = ui_registry.list_styles().await;
        assert_eq!(styles.len(), 1);
        assert!(styles[0].css.contains(".cursor-none"));

        let saved = manager
            .save_plugin_settings(
                "custom-cursors",
                json!({ "enabled": true, "pack": "mini lains", "size": 48, "applyTextCursor": false }),
            )
            .await
            .unwrap();
        assert_eq!(saved.1["pack"], "mini lains");
        assert_eq!(saved.1["size"], 48);

        let native_lain = ui_registry
            .current_native_cursors()
            .expect("updated native cursor profile");
        assert_eq!(native_lain.size, 48);
        assert!(native_lain.roles["pointer"].ends_with("normal select.ani"));
        assert_eq!(native_lain.roles["text"], native_lain.roles["pointer"]);

        manager.set_plugin_enabled("custom-cursors", false).await.unwrap();
        assert!(ui_registry.list_styles().await.is_empty());
        assert!(ui_registry.current_native_cursors().is_none());

        let _ = fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn phase2_hardening_allowlist_pending_approval_and_cleanup() {
        use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};
        let options = SqliteConnectOptions::new()
            .filename(":memory:")
            .create_if_missing(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .unwrap();
        crate::db::run_migrations(&pool).await.unwrap();

        let root = temp_root("phase2-security");
        let plugins_root = root.join("plugins");
        let storage_root = root.join("storage");
        let log_root = root.join("logs");

        // 1. Sandbox strips io/os/package/debug/dofile/loadfile/load + blocks http without allow.domains
        write_plugin(
            &plugins_root.join("sec-test"),
            json!({
                "id": "sec-test",
                "name": "Security Test",
                "version": "1.0.0",
                "entry": "plugin.lua",
                "enabled": true,
                "permissions": ["http:request", "ui:slot"],
                "allow": { "domains": [] },
                "hooks": ["on_app_start", "on_check"]
            }),
            r#"
function on_app_start(ctx, payload)
  waluna.ui.add_sidebar_item({ id = "s1", label = "Sec" })
  local ok_http, http_err = pcall(function()
    waluna.http.request({ url = "https://example.com/data" })
  end)
  return {
    io_type = type(io),
    os_type = type(os),
    pkg_type = type(package),
    dbg_type = type(debug),
    dofile_type = type(dofile),
    loadfile_type = type(loadfile),
    load_type = type(load),
    http_ok = ok_http,
    http_err = tostring(http_err),
  }
end
"#,
        );

        let ui_registry = crate::plugins::services::PluginUiRegistry::default();
        let manager = PluginManager::new(
            plugins_root.clone(),
            storage_root.clone(),
            log_root,
            HookBus::default(),
        )
        .with_db(pool.clone())
        .with_services(PluginRuntimeServices::new().with_ui_registry(ui_registry.clone()));

        let report = manager.load_installed().await;
        assert_eq!(report.loaded, 1);
        let p = manager.get_plugin("sec-test").await.unwrap();
        assert_eq!(p.runtime_status, PluginRuntimeStatus::PendingApproval);
        assert_eq!(
            manager
                .emit_hook("on_app_start", PluginContext::app_start("0.1.10", true), json!({}))
                .await,
            0
        );

        let approved = manager.approve_plugin("sec-test").await.unwrap();
        assert_eq!(approved.runtime_status, PluginRuntimeStatus::ManifestLoaded);
        let res = manager
            .execute_test_hook(
                "sec-test",
                "on_app_start",
                PluginContext::app_start("0.1.10", true),
                json!({}),
            )
            .await
            .unwrap();
        assert_eq!(res["io_type"], "nil");
        assert_eq!(res["os_type"], "nil");
        assert_eq!(res["pkg_type"], "nil");
        assert_eq!(res["dbg_type"], "nil");
        assert_eq!(res["dofile_type"], "nil");
        assert_eq!(res["loadfile_type"], "nil");
        assert_eq!(res["load_type"], "nil");
        assert_eq!(res["http_ok"], false);
        assert!(res["http_err"].as_str().unwrap().contains("allow.domains"));
        assert_eq!(ui_registry.list_slots().await.len(), 1);

        // Auto-cleanup on disable
        manager.set_plugin_enabled("sec-test", false).await.unwrap();
        assert!(ui_registry.list_slots().await.is_empty());

        // Changing allow.domains re-gates into PendingApproval
        write_plugin(
            &plugins_root.join("sec-test"),
            json!({
                "id": "sec-test",
                "name": "Security Test",
                "version": "1.0.1",
                "entry": "plugin.lua",
                "enabled": true,
                "permissions": ["http:request", "ui:slot"],
                "allow": { "domains": ["*.anilist.co"] },
                "hooks": ["on_app_start"]
            }),
            "function on_app_start() return { ok = true } end",
        );
        manager.load_installed().await;
        assert_eq!(
            manager.get_plugin("sec-test").await.unwrap().runtime_status,
            PluginRuntimeStatus::PendingApproval
        );

        assert!(crate::plugins::host_matches_domain_allowlist(
            "graphql.anilist.co",
            &["*.anilist.co".to_string()]
        ));
        assert!(!crate::plugins::host_matches_domain_allowlist(
            "evil-anilist.co",
            &["*.anilist.co".to_string()]
        ));

        let _ = fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn phase3_lua_filter_chain_mutates_and_cancels() {
        let root = temp_root("phase3-filters");
        let plugins_root = root.join("plugins");
        let storage_root = root.join("storage");
        let log_root = root.join("logs");

        write_plugin(
            &plugins_root.join("p-high"),
            json!({
                "id": "p-high",
                "name": "High",
                "version": "1.0.0",
                "entry": "plugin.lua",
                "enabled": true,
                "priority": 10,
                "permissions": [],
                "hooks": ["filter_episodes"]
            }),
            r#"
function filter_episodes(ctx, payload)
  payload.tag = (payload.tag or "") .. "A"
  return payload
end
"#,
        );
        write_plugin(
            &plugins_root.join("p-low"),
            json!({
                "id": "p-low",
                "name": "Low",
                "version": "1.0.0",
                "entry": "plugin.lua",
                "enabled": true,
                "priority": 20,
                "permissions": [],
                "hooks": ["filter_episodes"]
            }),
            r#"
function filter_episodes(ctx, payload)
  payload.tag = (payload.tag or "") .. "B"
  return payload
end
"#,
        );

        let bus = HookBus::default();
        let manager = PluginManager::new(plugins_root, storage_root, log_root, bus.clone());
        manager.load_installed().await;

        let out = bus
            .intercept(
                "filter_episodes",
                PluginContext::default_for_test(),
                json!({ "episodes": [] }),
                400,
            )
            .await;
        assert_eq!(
            out,
            super::super::hook_bus::InterceptResult::Continue(
                json!({ "episodes": [], "tag": "AB" })
            )
        );
        let _ = fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn phase4_skip_db_fs_ids_and_reactive_ui_handles_work() {
        let root = temp_root("phase4-modules");
        let plugins_root = root.join("plugins");
        let storage_root = root.join("storage");
        let log_root = root.join("logs");
        let allowed_dir = storage_root.join("deep").join("sandbox");
        fs::create_dir_all(&allowed_dir).unwrap();

        write_plugin(
            &plugins_root.join("deep"),
            json!({
                "id": "deep",
                "name": "Deep SDK",
                "version": "1.0.0",
                "entry": "plugin.lua",
                "enabled": true,
                "permissions": ["skip:write", "db:read", "db:write", "fs:read", "fs:write", "ui:slot", "ui:view"],
                "allow": {
                    "domains": [],
                    "readPaths": ["$STORAGE_DIR/sandbox"],
                    "writePaths": ["$STORAGE_DIR/sandbox"]
                },
                "hooks": ["on_deep"]
            }),
            r#"
function on_deep(ctx, payload)
  waluna.skip.set_segments({ { start = 90, ["end"] = 180, kind = "op", label = "Abertura" } })
  waluna.db.exec("CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, body TEXT)", {})
  waluna.db.exec("INSERT INTO notes (body) VALUES (?)", { "hello" })
  local rows = waluna.db.query("SELECT body FROM notes", {})
  local ok_attach = pcall(function() waluna.db.exec("ATTACH DATABASE 'other.db' AS x", {}) end)

  waluna.fs.write_text("sandbox/note.txt", "ok-fs")
  local fs_txt = waluna.fs.read_text("sandbox/note.txt")
  local ok_trav = pcall(function() waluna.fs.read_text("sandbox/../../secret.txt") end)

  local slot = waluna.ui.add_command({ id = "cmd1", label = "Abrir", shortcut = "Ctrl+J" })
  local updated = waluna.ui.update_slot("cmd1", { label = "Abrindo", loading = true })
  waluna.ui.set_state("counter", 7)
  local st = waluna.ui.get_state("counter")
  local view = waluna.ui.mount_view({ id = "panel", title = "Panel", entry = "panel.html" })
  return {
    rows = rows,
    ok_attach = ok_attach,
    fs_txt = fs_txt,
    ok_trav = ok_trav,
    slot_id = slot.id,
    updated_label = updated.label,
    updated_loading = updated.loading,
    state_val = st,
    view_url = view.entryUrl,
  }
end
"#,
        );

        let player_state = crate::plugins::services::PlayerStateProvider::new();
        let ui_registry = crate::plugins::services::PluginUiRegistry::default();
        let plugin_db = crate::plugins::services::PluginDbManager::new();
        let services = PluginRuntimeServices::new()
            .with_player_state(player_state.clone())
            .with_ui_registry(ui_registry.clone())
            .with_plugin_db(plugin_db.clone());
        let manager = PluginManager::new(
            plugins_root.clone(),
            storage_root,
            log_root,
            HookBus::default(),
        )
        .with_services(services);
        manager.load_installed().await;

        let res = manager
            .execute_test_hook("deep", "on_deep", PluginContext::default_for_test(), json!({}))
            .await
            .unwrap();
        assert_eq!(res["rows"][0]["body"], "hello");
        assert_eq!(res["ok_attach"], false);
        assert_eq!(res["fs_txt"], "ok-fs");
        assert_eq!(res["ok_trav"], false);
        assert_eq!(res["slot_id"], "cmd1");
        assert_eq!(res["updated_label"], "Abrindo");
        assert_eq!(res["updated_loading"], true);
        assert_eq!(res["state_val"], 7);
        assert_eq!(res["view_url"], "/plugins/deep/view/panel.html");
        assert_eq!(player_state.list_skip_segments().len(), 1);
        assert_eq!(ui_registry.list_views().await.len(), 1);
        assert!(plugins_root.join("deep").join("plugin.db").exists());

        // Auto-cleanup clears skip segments, views, slots, state
        manager.set_plugin_enabled("deep", false).await.unwrap();
        assert!(player_state.list_skip_segments().is_empty());
        assert!(ui_registry.list_views().await.is_empty());
        assert!(ui_registry.list_slots().await.is_empty());
        assert!(ui_registry.list_state().await.is_empty());

        let _ = fs::remove_dir_all(root);
    }
}
