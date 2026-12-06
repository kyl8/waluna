use std::{
    collections::HashSet,
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
    process::Command,
    sync::OnceLock,
    time::{Duration, SystemTime},
};

use anyhow::{Context, Result};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tracing::{debug, info, warn};

use crate::config::CacheConfig;
use crate::process::std_command_no_window;

const SESSION_LOCK_STALE_SECS: u64 = 6 * 60 * 60;
const SESSION_TMP_STALE_SECS: u64 = 30 * 60;
const TMP_TTL_SECS: u64 = 6 * 60 * 60;
const FAILED_HLS_TTL_SECS: u64 = 24 * 60 * 60;
const HLS_TTL_SECS: u64 = 7 * 24 * 60 * 60;

static GLOBAL_CACHE_MANAGER: OnceLock<CacheManager> = OnceLock::new();

#[derive(Clone, Debug, Serialize)]
pub struct CachePaths {
    pub base: PathBuf,
    pub downloads: PathBuf,
    pub download_files: PathBuf,
    pub session: PathBuf,
    pub torrents: PathBuf,
    pub hls: PathBuf,
    pub tmp: PathBuf,
    pub logs: PathBuf,
    pub subtitles: PathBuf,
}

#[derive(Clone, Debug)]
pub struct CacheManager {
    paths: CachePaths,
}

#[derive(Debug, Serialize)]
pub struct CachePermissionReport {
    pub path: String,
    pub exists: bool,
    pub writable: bool,
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct CacheDebugReport {
    pub base_dir: String,
    pub paths: CachePaths,
    pub total_size_bytes: u64,
    pub downloads_active: usize,
    pub downloads_complete: usize,
    pub hls_generated: usize,
    pub tmp_files: usize,
    pub saved_sessions: usize,
    pub corrupt_sessions: usize,
    pub orphan_files: Vec<String>,
    pub locks_active: Vec<SessionLockInfo>,
    pub permissions: Vec<CachePermissionReport>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheCleanupRequest {
    #[serde(default = "default_true")]
    pub clean_tmp: bool,
    #[serde(default = "default_true")]
    pub clean_old_hls: bool,
    #[serde(default = "default_true")]
    pub clean_failed_hls: bool,
    #[serde(default)]
    pub clean_orphan_downloads: bool,
    #[serde(default = "default_true")]
    pub clean_corrupt_sessions: bool,
    #[serde(default = "default_true")]
    pub keep_active_torrents: bool,
}

impl Default for CacheCleanupRequest {
    fn default() -> Self {
        Self {
            clean_tmp: true,
            clean_old_hls: true,
            clean_failed_hls: true,
            clean_orphan_downloads: false,
            clean_corrupt_sessions: true,
            keep_active_torrents: true,
        }
    }
}

#[derive(Debug, Serialize)]
pub struct CacheCleanupReport {
    pub removed_files: usize,
    pub removed_dirs: usize,
    pub freed_bytes: u64,
    pub removed: Vec<String>,
    pub skipped: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct SessionLockInfo {
    pub pid: u32,
    pub created_at: String,
    pub cache_dir: String,
    pub executable: Option<String>,
}

#[derive(Debug)]
pub struct SessionLockGuard {
    path: PathBuf,
    pid: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TorrentCacheFile {
    pub index: usize,
    pub path: String,
    pub size: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TorrentCacheState {
    pub infohash: String,
    pub name: String,
    pub source: String,
    pub file_index: Option<usize>,
    pub files: Vec<TorrentCacheFile>,
    pub progress: f64,
    pub bytes_downloaded: u64,
    pub total_bytes: u64,
    pub created_at: String,
    pub updated_at: String,
    pub last_accessed_at: String,
    pub status: String,
    pub real_file_path: Option<String>,
    pub hls_sessions: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HlsCacheState {
    pub stream_id: String,
    pub infohash: String,
    pub file_index: Option<usize>,
    pub input_path: String,
    pub status: String,
    pub tracks_detected: Vec<String>,
    pub conversion_mode: Option<String>,
    pub playlists_generated: Vec<String>,
    pub segments_generated: usize,
    pub created_at: String,
    pub updated_at: String,
    pub last_accessed_at: String,
    pub error: Option<String>,
}

fn default_true() -> bool {
    true
}

impl Default for CacheManager {
    fn default() -> Self {
        Self::from_base("./cache")
    }
}

pub fn set_global_cache_manager(manager: CacheManager) {
    let _ = GLOBAL_CACHE_MANAGER.set(manager);
}

impl CacheManager {
    pub fn global() -> Self {
        GLOBAL_CACHE_MANAGER
            .get_or_init(CacheManager::default)
            .clone()
    }

    pub fn from_config(config: &CacheConfig) -> Self {
        let base = normalize_path(&config.base_dir);
        let downloads = normalize_path(&config.downloads_dir);
        let hls = normalize_path(&config.hls_dir);
        let subtitles = normalize_path(&config.subtitles_dir);

        Self::from_resolved_dirs(base, downloads, hls, subtitles)
    }

    pub fn from_base(base: impl AsRef<Path>) -> Self {
        let base = normalize_path(base);
        let downloads = base.join("downloads");
        let hls = base.join("hls");
        let subtitles = base.join("subtitles");
        Self::from_resolved_dirs(base, downloads, hls, subtitles)
    }

    fn from_resolved_dirs(
        base: PathBuf,
        downloads: PathBuf,
        hls: PathBuf,
        subtitles: PathBuf,
    ) -> Self {
        Self {
            paths: CachePaths {
                download_files: downloads.join("files"),
                session: downloads.join(".session"),
                torrents: downloads.join("torrents"),
                tmp: base.join("tmp"),
                logs: base.join("logs"),
                base,
                downloads,
                hls,
                subtitles,
            },
        }
    }

    pub fn paths(&self) -> &CachePaths {
        &self.paths
    }

    pub fn hls_stream_dir(&self, stream_id: &str) -> PathBuf {
        self.paths.hls.join(sanitize_cache_key(stream_id))
    }

    pub fn torrent_dir(&self, infohash: &str) -> PathBuf {
        self.paths.torrents.join(sanitize_cache_key(infohash))
    }

    pub fn torrent_state_path(&self, infohash: &str) -> PathBuf {
        self.torrent_dir(infohash).join("state.json")
    }

    pub fn hls_state_path(&self, stream_id: &str) -> PathBuf {
        self.hls_stream_dir(stream_id).join("state.json")
    }

    pub fn legacy_download_meta_path(&self, download_id: &str) -> PathBuf {
        self.paths
            .downloads
            .join(format!("{}.meta", sanitize_cache_key(download_id)))
    }

    pub fn download_search_roots(&self) -> Vec<PathBuf> {
        vec![
            self.paths.download_files.clone(),
            self.paths.downloads.clone(),
        ]
    }

    pub fn prepare_startup(&self) -> Result<()> {
        self.ensure_layout()?;
        self.recover_session_tmp()?;
        self.validate_session_json()?;
        self.cleanup_stale_tmp_files()?;
        self.recover_hls_states()?;

        let permissions = self.permissions_report();
        info!(
            cache_dir = %self.paths.base.display(),
            session_dir = %self.paths.session.display(),
            downloads_dir = %self.paths.download_files.display(),
            hls_dir = %self.paths.hls.display(),
            "CacheManager inicializado"
        );
        for permission in permissions {
            if permission.writable {
                debug!(path = %permission.path, "Cache path gravável");
            } else {
                warn!(
                    path = %permission.path,
                    error = ?permission.error,
                    "Cache path sem permissão de escrita"
                );
            }
        }

        Ok(())
    }

    pub fn ensure_layout(&self) -> Result<()> {
        for dir in [
            &self.paths.base,
            &self.paths.downloads,
            &self.paths.download_files,
            &self.paths.session,
            &self.paths.torrents,
            &self.paths.hls,
            &self.paths.tmp,
            &self.paths.logs,
            &self.paths.subtitles,
        ] {
            fs::create_dir_all(dir).with_context(|| {
                format!(
                    "Não foi possível criar diretório de cache {}",
                    dir.display()
                )
            })?;
            ensure_writable_dir(dir)?;
        }
        Ok(())
    }

    pub fn acquire_session_lock(&self) -> Result<SessionLockGuard> {
        self.acquire_session_lock_inner(0)
    }

    fn acquire_session_lock_inner(&self, attempt: u8) -> Result<SessionLockGuard> {
        self.ensure_layout()?;
        let lock_path = self.paths.session.join("lock");
        let pid = std::process::id();
        let lock_info = SessionLockInfo {
            pid,
            created_at: Utc::now().to_rfc3339(),
            cache_dir: self.paths.base.to_string_lossy().to_string(),
            executable: std::env::current_exe()
                .ok()
                .map(|path| path.to_string_lossy().to_string()),
        };

        match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&lock_path)
        {
            Ok(mut file) => {
                let content = serde_json::to_vec_pretty(&lock_info)?;
                file.write_all(&content)?;
                file.sync_all().ok();
                info!(
                    lock = %lock_path.display(),
                    pid,
                    "Lock de sessão torrent adquirido"
                );
                Ok(SessionLockGuard {
                    path: lock_path,
                    pid,
                })
            }
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => {
                let existing = read_lock_info(&lock_path);
                let active = existing
                    .as_ref()
                    .map(|info| info.pid != pid && process_is_alive(info.pid))
                    .unwrap_or(false);
                let age = file_age(&lock_path).unwrap_or(Duration::from_secs(u64::MAX));
                let stale = !active || age.as_secs() > SESSION_LOCK_STALE_SECS;

                if stale && attempt < 3 {
                    warn!(
                        lock = %lock_path.display(),
                        existing = ?existing,
                        age_secs = age.as_secs(),
                        attempt,
                        "Lock de sessão torrent stale; recuperando"
                    );
                    fs::remove_file(&lock_path).with_context(|| {
                        format!(
                            "Lock stale encontrado em {}, mas não foi possível removê-lo",
                            lock_path.display()
                        )
                    })?;
                    return self.acquire_session_lock_inner(attempt + 1);
                }

                anyhow::bail!(
                    "Outra instância está usando o cache torrent em {} (lock {}, pid {:?}). Feche a outra instância ou remova o lock se ela morreu.",
                    self.paths.base.display(),
                    lock_path.display(),
                    existing.map(|info| info.pid)
                );
            }
            Err(err) => Err(err).with_context(|| {
                format!(
                    "Não foi possível criar lock de sessão torrent em {}",
                    lock_path.display()
                )
            }),
        }
    }

    pub fn recover_session_tmp(&self) -> Result<()> {
        let session = self.paths.session.join("session.json");
        let tmp = self.paths.session.join("session.json.tmp");
        if !tmp.exists() {
            return Ok(());
        }

        let age = file_age(&tmp).unwrap_or(Duration::from_secs(u64::MAX));
        let tmp_valid = read_json_value(&tmp).is_ok();

        if !session.exists() && tmp_valid {
            info!(
                tmp = %tmp.display(),
                final_path = %session.display(),
                "Recuperando session.json a partir do tmp válido"
            );
            replace_file(&tmp, &session)?;
            return Ok(());
        }

        if age.as_secs() >= SESSION_TMP_STALE_SECS || session.exists() {
            warn!(
                tmp = %tmp.display(),
                age_secs = age.as_secs(),
                session_exists = session.exists(),
                valid_json = tmp_valid,
                "Removendo session.json.tmp pendente"
            );
            fs::remove_file(&tmp).with_context(|| {
                format!("Não foi possível remover tmp de sessão {}", tmp.display())
            })?;
        } else {
            warn!(
                tmp = %tmp.display(),
                age_secs = age.as_secs(),
                "session.json.tmp recente encontrado; ignorando para não bloquear startup"
            );
        }

        Ok(())
    }

    pub fn validate_session_json(&self) -> Result<()> {
        let session = self.paths.session.join("session.json");
        if !session.exists() {
            info!(
                path = %session.display(),
                "Nenhuma sessão torrent persistida encontrada; uma sessão limpa será criada"
            );
            return Ok(());
        }

        match read_json_value(&session) {
            Ok(_) => {
                info!(
                    path = %session.display(),
                    "Sessão torrent persistida validada"
                );
                Ok(())
            }
            Err(err) => {
                let backup = self.paths.session.join(format!(
                    "session.json.corrupt.{}",
                    Utc::now().format("%Y%m%d%H%M%S")
                ));
                warn!(
                    path = %session.display(),
                    backup = %backup.display(),
                    error = %err,
                    "Sessão torrent corrompida; preservando backup e criando sessão limpa"
                );
                fs::rename(&session, &backup).with_context(|| {
                    format!(
                        "session.json está corrompido, mas não foi possível renomear para {}",
                        backup.display()
                    )
                })?;
                Ok(())
            }
        }
    }

    pub fn atomic_write_json<T: Serialize>(&self, path: &Path, value: &T) -> Result<()> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .with_context(|| format!("Não foi possível criar {}", parent.display()))?;
        }

        let tmp = tmp_sibling(path);
        let json = serde_json::to_vec_pretty(value)?;
        let write_result = (|| -> Result<()> {
            let mut file = OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(&tmp)
                .with_context(|| format!("error opening {:?}", tmp))?;
            file.write_all(&json)
                .with_context(|| format!("error writing {:?}", tmp))?;
            file.sync_all().ok();
            Ok(())
        })();
        if let Err(err) = write_result {
            let _ = fs::remove_file(&tmp);
            return Err(err);
        }

        if let Err(err) = replace_file(&tmp, path) {
            let _ = fs::remove_file(&tmp);
            return Err(err).with_context(|| {
                format!(
                    "Não foi possível salvar atomicamente {} usando tmp {}",
                    path.display(),
                    tmp.display()
                )
            });
        }

        debug!(tmp = %tmp.display(), final_path = %path.display(), "JSON salvo atomicamente");
        Ok(())
    }

    pub fn save_torrent_state(&self, state: &TorrentCacheState) -> Result<()> {
        let dir = self.torrent_dir(&state.infohash);
        fs::create_dir_all(&dir)?;
        self.atomic_write_json(&dir.join("state.json"), state)?;
        self.atomic_write_json(
            &dir.join("metadata.json"),
            &serde_json::json!({
                "infohash": state.infohash,
                "name": state.name,
                "source": state.source,
                "createdAt": state.created_at,
                "updatedAt": state.updated_at,
            }),
        )?;
        self.atomic_write_json(&dir.join("files.json"), &state.files)?;
        Ok(())
    }

    pub fn save_hls_state(&self, state: &HlsCacheState) -> Result<()> {
        let dir = self.hls_stream_dir(&state.stream_id);
        fs::create_dir_all(&dir)?;
        self.atomic_write_json(&dir.join("state.json"), state)
    }

    pub fn append_hls_session_to_torrent(&self, infohash: &str, stream_id: &str) -> Result<()> {
        let path = self.torrent_state_path(infohash);
        let mut state = match fs::read_to_string(&path)
            .ok()
            .and_then(|content| serde_json::from_str::<TorrentCacheState>(&content).ok())
        {
            Some(state) => state,
            None => return Ok(()),
        };

        if state.hls_sessions.iter().any(|id| id == stream_id) {
            return Ok(());
        }
        state.hls_sessions.push(stream_id.to_string());
        state.updated_at = Utc::now().to_rfc3339();
        state.last_accessed_at = state.updated_at.clone();
        self.save_torrent_state(&state)
    }

    pub fn debug_report(
        &self,
        downloads_active: usize,
        downloads_complete: usize,
    ) -> CacheDebugReport {
        let locks_active = self
            .session_lock_info()
            .into_iter()
            .filter(|info| process_is_alive(info.pid))
            .collect();

        CacheDebugReport {
            base_dir: self.paths.base.to_string_lossy().to_string(),
            paths: self.paths.clone(),
            total_size_bytes: dir_size(&self.paths.base),
            downloads_active,
            downloads_complete,
            hls_generated: count_child_dirs(&self.paths.hls),
            tmp_files: count_files(&self.paths.tmp)
                + count_matching_files(&self.paths.session, ".tmp"),
            saved_sessions: usize::from(self.paths.session.join("session.json").exists()),
            corrupt_sessions: count_matching_files(&self.paths.session, ".corrupt."),
            orphan_files: self.list_orphans(),
            locks_active,
            permissions: self.permissions_report(),
        }
    }

    pub fn cleanup(
        &self,
        options: &CacheCleanupRequest,
        active_torrents: &HashSet<String>,
        active_hls: &HashSet<String>,
    ) -> CacheCleanupReport {
        let mut report = CacheCleanupReport {
            removed_files: 0,
            removed_dirs: 0,
            freed_bytes: 0,
            removed: Vec::new(),
            skipped: Vec::new(),
        };

        if options.clean_tmp {
            self.cleanup_dir_files_older_than(&self.paths.tmp, TMP_TTL_SECS, &mut report);
            self.cleanup_session_tmp(&mut report);
        }

        if options.clean_corrupt_sessions {
            self.cleanup_corrupt_sessions(&mut report);
        }

        if options.clean_old_hls || options.clean_failed_hls {
            self.cleanup_hls(options, active_hls, &mut report);
        }

        if options.clean_orphan_downloads {
            self.cleanup_orphan_torrent_metadata(options, active_torrents, &mut report);
        }

        info!(
            removed_files = report.removed_files,
            removed_dirs = report.removed_dirs,
            freed_bytes = report.freed_bytes,
            "Limpeza segura de cache concluída"
        );

        report
    }

    fn recover_hls_states(&self) -> Result<()> {
        let Ok(entries) = fs::read_dir(&self.paths.hls) else {
            return Ok(());
        };

        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }

            let state_path = path.join("state.json");
            let Some(stream_id) = path.file_name().and_then(|name| name.to_str()) else {
                continue;
            };

            if !state_path.exists() {
                continue;
            }

            let Ok(content) = fs::read_to_string(&state_path) else {
                continue;
            };
            let Ok(mut state) = serde_json::from_str::<HlsCacheState>(&content) else {
                self.backup_corrupt_file(&state_path)?;
                continue;
            };

            if matches!(
                state.status.as_str(),
                "preparing" | "downloading" | "transcoding"
            ) {
                state.status = if path.join("playlist.m3u8").exists() {
                    "preparing".to_string()
                } else {
                    "failed".to_string()
                };
                state.error = Some("Processo anterior encerrou antes de finalizar HLS".to_string());
                state.updated_at = Utc::now().to_rfc3339();
                warn!(
                    stream_id,
                    status = %state.status,
                    "Sessão HLS incompleta recuperada no startup"
                );
                self.save_hls_state(&state)?;
            }
        }

        Ok(())
    }

    fn cleanup_stale_tmp_files(&self) -> Result<()> {
        self.cleanup_stale_tmp_in_dir(&self.paths.tmp, TMP_TTL_SECS)?;
        self.cleanup_stale_tmp_in_dir(&self.paths.session, SESSION_TMP_STALE_SECS)?;
        Ok(())
    }

    fn cleanup_stale_tmp_in_dir(&self, dir: &Path, ttl_secs: u64) -> Result<()> {
        let Ok(entries) = fs::read_dir(dir) else {
            return Ok(());
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            if !name.ends_with(".tmp") {
                continue;
            }
            if file_age(&path)
                .map(|age| age.as_secs() >= ttl_secs)
                .unwrap_or(false)
            {
                warn!(path = %path.display(), "Removendo tmp stale no startup");
                fs::remove_file(path).ok();
            }
        }
        Ok(())
    }

    fn backup_corrupt_file(&self, path: &Path) -> Result<()> {
        let backup = path.with_file_name(format!(
            "{}.corrupt.{}",
            path.file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("state.json"),
            Utc::now().format("%Y%m%d%H%M%S")
        ));
        fs::rename(path, backup)?;
        Ok(())
    }

    fn permissions_report(&self) -> Vec<CachePermissionReport> {
        [
            &self.paths.base,
            &self.paths.downloads,
            &self.paths.download_files,
            &self.paths.session,
            &self.paths.torrents,
            &self.paths.hls,
            &self.paths.tmp,
            &self.paths.logs,
        ]
        .into_iter()
        .map(|path| match ensure_writable_dir(path) {
            Ok(()) => CachePermissionReport {
                path: path.to_string_lossy().to_string(),
                exists: path.exists(),
                writable: true,
                error: None,
            },
            Err(err) => CachePermissionReport {
                path: path.to_string_lossy().to_string(),
                exists: path.exists(),
                writable: false,
                error: Some(err.to_string()),
            },
        })
        .collect()
    }

    fn session_lock_info(&self) -> Vec<SessionLockInfo> {
        read_lock_info(&self.paths.session.join("lock"))
            .into_iter()
            .collect()
    }

    fn list_orphans(&self) -> Vec<String> {
        let mut orphans = Vec::new();

        if let Ok(entries) = fs::read_dir(&self.paths.hls) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() && !path.join("state.json").exists() {
                    orphans.push(path.to_string_lossy().to_string());
                }
            }
        }

        if let Ok(entries) = fs::read_dir(&self.paths.torrents) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() && !path.join("state.json").exists() {
                    orphans.push(path.to_string_lossy().to_string());
                }
            }
        }

        orphans
    }

    fn cleanup_dir_files_older_than(
        &self,
        dir: &Path,
        ttl_secs: u64,
        report: &mut CacheCleanupReport,
    ) {
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };

        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                self.cleanup_dir_files_older_than(&path, ttl_secs, report);
                continue;
            }

            let old_enough = file_age(&path)
                .map(|age| age.as_secs() >= ttl_secs)
                .unwrap_or(false);
            if old_enough {
                remove_path(&path, false, report);
            }
        }
    }

    fn cleanup_session_tmp(&self, report: &mut CacheCleanupReport) {
        let Ok(entries) = fs::read_dir(&self.paths.session) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            if name.ends_with(".tmp")
                && file_age(&path)
                    .map(|age| age.as_secs() >= SESSION_TMP_STALE_SECS)
                    .unwrap_or(false)
            {
                remove_path(&path, false, report);
            }
        }
    }

    fn cleanup_corrupt_sessions(&self, report: &mut CacheCleanupReport) {
        let Ok(entries) = fs::read_dir(&self.paths.session) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            if path.is_file() && name.contains(".corrupt.") {
                remove_path(&path, false, report);
            }
        }
    }

    fn cleanup_hls(
        &self,
        options: &CacheCleanupRequest,
        active_hls: &HashSet<String>,
        report: &mut CacheCleanupReport,
    ) {
        let Ok(entries) = fs::read_dir(&self.paths.hls) else {
            return;
        };

        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            let stream_id = path
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("")
                .to_string();

            if active_hls.contains(&stream_id) {
                report
                    .skipped
                    .push(format!("HLS ativo: {}", path.display()));
                continue;
            }

            let state = fs::read_to_string(path.join("state.json"))
                .ok()
                .and_then(|content| serde_json::from_str::<HlsCacheState>(&content).ok());
            let status = state
                .as_ref()
                .map(|state| state.status.as_str())
                .unwrap_or("");
            let last_accessed = state
                .as_ref()
                .and_then(|state| parse_rfc3339(&state.last_accessed_at))
                .map(|dt| Utc::now().signed_duration_since(dt).num_seconds().max(0) as u64);
            let dir_age = file_age(&path).map(|age| age.as_secs()).unwrap_or(0);
            let age_secs = last_accessed.unwrap_or(dir_age);

            let remove_failed =
                options.clean_failed_hls && status == "failed" && age_secs >= FAILED_HLS_TTL_SECS;
            let remove_old = options.clean_old_hls && age_secs >= HLS_TTL_SECS;

            if remove_failed || remove_old {
                remove_path(&path, true, report);
            }
        }
    }

    fn cleanup_orphan_torrent_metadata(
        &self,
        options: &CacheCleanupRequest,
        active_torrents: &HashSet<String>,
        report: &mut CacheCleanupReport,
    ) {
        let Ok(entries) = fs::read_dir(&self.paths.torrents) else {
            return;
        };

        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            let infohash = path
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("")
                .to_string();

            if options.keep_active_torrents && active_torrents.contains(&infohash) {
                report
                    .skipped
                    .push(format!("Torrent ativo: {}", path.display()));
                continue;
            }

            if !path.join("state.json").exists() {
                remove_path(&path, true, report);
            }
        }
    }
}

impl Drop for SessionLockGuard {
    fn drop(&mut self) {
        let current = read_lock_info(&self.path);
        if current.as_ref().map(|info| info.pid) == Some(self.pid) {
            if let Err(err) = fs::remove_file(&self.path) {
                warn!(
                    lock = %self.path.display(),
                    error = %err,
                    "Falha ao remover lock de sessão torrent"
                );
            }
        }
    }
}

fn normalize_path(path: impl AsRef<Path>) -> PathBuf {
    let path = path.as_ref();
    let joined = if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir()
            .unwrap_or_else(|_| PathBuf::from("."))
            .join(path)
    };

    let mut normalized = PathBuf::new();
    for component in joined.components() {
        normalized.push(component.as_os_str());
    }
    normalized
}

fn sanitize_cache_key(key: &str) -> String {
    key.chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.') {
                ch
            } else {
                '_'
            }
        })
        .collect()
}

fn ensure_writable_dir(dir: &Path) -> Result<()> {
    fs::create_dir_all(dir)?;
    let probe = dir.join(".waluna_write_test");
    {
        let mut file = OpenOptions::new()
            .create(true)
            .truncate(true)
            .write(true)
            .open(&probe)
            .with_context(|| format!("sem permissão de escrita em {}", dir.display()))?;
        file.write_all(b"ok")?;
        file.sync_all().ok();
    }
    fs::remove_file(probe).ok();
    Ok(())
}

fn read_json_value(path: &Path) -> Result<Value> {
    let mut content = String::new();
    File::open(path)
        .with_context(|| format!("error opening {:?}", path))?
        .read_to_string(&mut content)?;
    serde_json::from_str(&content).with_context(|| format!("JSON inválido em {}", path.display()))
}

fn read_lock_info(path: &Path) -> Option<SessionLockInfo> {
    fs::read_to_string(path)
        .ok()
        .and_then(|content| serde_json::from_str::<SessionLockInfo>(&content).ok())
}

fn process_is_alive(pid: u32) -> bool {
    if pid == std::process::id() {
        return true;
    }

    if cfg!(windows) {
        let filter = format!("PID eq {}", pid);
        let output = std_command_no_window("tasklist")
            .args(["/FI", &filter, "/FO", "CSV", "/NH"])
            .output();
        return output
            .ok()
            .and_then(|output| String::from_utf8(output.stdout).ok())
            .map(|stdout| stdout.contains(&pid.to_string()))
            .unwrap_or(false);
    }

    Command::new("ps")
        .args(["-p", &pid.to_string()])
        .status()
        .map(|status| status.success())
        .unwrap_or(false)
}

fn file_age(path: &Path) -> Option<Duration> {
    fs::metadata(path)
        .ok()
        .and_then(|metadata| metadata.modified().ok())
        .and_then(|modified| SystemTime::now().duration_since(modified).ok())
}

fn tmp_sibling(path: &Path) -> PathBuf {
    static TMP_COUNTER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let seq = TMP_COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let pid = std::process::id();
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("state.json");
    path.with_file_name(format!("{file_name}.{pid}.{seq}.tmp"))
}

fn replace_file(tmp: &Path, final_path: &Path) -> Result<()> {
    if cfg!(windows) && final_path.exists() {
        fs::remove_file(final_path).with_context(|| {
            format!(
                "Não foi possível remover arquivo antigo antes do rename {}",
                final_path.display()
            )
        })?;
    }
    fs::rename(tmp, final_path)?;
    Ok(())
}

fn dir_size(path: &Path) -> u64 {
    if path.is_file() {
        return fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    }

    let Ok(entries) = fs::read_dir(path) else {
        return 0;
    };

    entries.flatten().map(|entry| dir_size(&entry.path())).sum()
}

fn count_child_dirs(path: &Path) -> usize {
    fs::read_dir(path)
        .map(|entries| {
            entries
                .flatten()
                .filter(|entry| entry.path().is_dir())
                .count()
        })
        .unwrap_or(0)
}

fn count_files(path: &Path) -> usize {
    fs::read_dir(path)
        .map(|entries| {
            entries
                .flatten()
                .map(|entry| {
                    let path = entry.path();
                    if path.is_dir() {
                        count_files(&path)
                    } else {
                        1
                    }
                })
                .sum()
        })
        .unwrap_or(0)
}

fn count_matching_files(path: &Path, needle: &str) -> usize {
    fs::read_dir(path)
        .map(|entries| {
            entries
                .flatten()
                .filter(|entry| {
                    entry.path().is_file()
                        && entry
                            .file_name()
                            .to_str()
                            .map(|name| name.contains(needle))
                            .unwrap_or(false)
                })
                .count()
        })
        .unwrap_or(0)
}

fn remove_path(path: &Path, recursive_dir: bool, report: &mut CacheCleanupReport) {
    let size = dir_size(path);
    let result = if path.is_dir() {
        if recursive_dir {
            fs::remove_dir_all(path)
        } else {
            fs::remove_dir(path)
        }
    } else {
        fs::remove_file(path)
    };

    match result {
        Ok(()) => {
            if path.is_dir() {
                report.removed_dirs += 1;
            } else {
                report.removed_files += 1;
            }
            report.freed_bytes += size;
            report.removed.push(path.to_string_lossy().to_string());
        }
        Err(err) => report.skipped.push(format!("{} ({})", path.display(), err)),
    }
}

fn parse_rfc3339(value: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value)
        .ok()
        .map(|dt| dt.with_timezone(&Utc))
}
