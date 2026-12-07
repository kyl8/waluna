use super::*;

impl Client {
    pub(super) async fn delete_by_torrent_name(
        &self,
        torrent_name: &str,
        trash_files: bool,
    ) -> Result<Vec<String>> {
        let mut removed_hashes = Vec::new();

        let main_ids = Self::find_torrent_ids_by_name(&self.session, torrent_name);
        for id in main_ids {
            let tid: TorrentIdOrHash = id.into();
            let resolved_hash = self
                .session
                .get(tid)
                .map(|handle| Self::info_hash_hex(&handle));
            if self.session.delete(tid, trash_files).await.is_ok() {
                if let Some(hash) = resolved_hash {
                    removed_hashes.push(hash);
                }
                let mut downloads = self.active_downloads.write().await;
                downloads.retain(|key, dl| {
                    if dl.torrent_id == id {
                        removed_hashes.push(key.clone());
                        return false;
                    }
                    true
                });
            }
        }

        Ok(removed_hashes)
    }

    pub(super) async fn finish_stop_cleanup(
        &self,
        download_id: &str,
        trash_files: bool,
        cleanup_candidates: &[String],
    ) -> Result<()> {
        self.clear_pending_download(download_id).await;

        if trash_files {
            let removed = self.cleanup_torrent_artifacts(cleanup_candidates).await?;
            if removed > 0 {
                info!(
                    download_id = %download_id,
                    removed_artifacts = removed,
                    "Artefatos de cache do torrent removidos"
                );
            }
        }

        Ok(())
    }

    pub(super) async fn clear_pending_download(&self, download_id: &str) -> bool {
        let normalized = download_id.to_ascii_lowercase();
        let mut removed = false;

        {
            let mut pending = self.pending_downloads.write().await;
            removed |= pending.remove(download_id);
            if normalized != download_id {
                removed |= pending.remove(&normalized);
            }
        }

        {
            let mut errors = self.pending_download_errors.write().await;
            removed |= errors.remove(download_id).is_some();
            if normalized != download_id {
                removed |= errors.remove(&normalized).is_some();
            }
        }

        removed
    }

    pub(super) async fn torrent_cleanup_candidates(&self, identifier: &str) -> Vec<String> {
        let mut candidates = Vec::new();
        Self::push_cleanup_candidate(&mut candidates, identifier);

        if let Some(mapped) = Self::get_torrent_name_from_mapping(identifier) {
            Self::push_cleanup_candidate(&mut candidates, &mapped);
        }

        let numeric_id = identifier.parse::<usize>().ok();
        {
            let downloads = self.active_downloads.read().await;
            for (key, dl) in downloads.iter() {
                let hash = Self::info_hash_hex(&dl.handle);
                let matched = key.eq_ignore_ascii_case(identifier)
                    || hash.eq_ignore_ascii_case(identifier)
                    || dl.torrent_name == identifier
                    || numeric_id.is_some_and(|id| id == dl.torrent_id);

                if matched {
                    Self::push_cleanup_candidate(&mut candidates, key);
                    Self::push_cleanup_candidate(&mut candidates, &hash);
                    Self::push_cleanup_candidate(&mut candidates, &dl.torrent_name);
                }
            }
        }

        if let Some(id) = numeric_id {
            let tid: TorrentIdOrHash = id.into();
            if let Some(handle) = self.session.get(tid) {
                Self::push_handle_cleanup_candidates(&mut candidates, &handle);
            }
        }

        if let Ok(tid) = TorrentIdOrHash::parse(identifier) {
            if let Some(handle) = self.session.get(tid) {
                Self::push_handle_cleanup_candidates(&mut candidates, &handle);
            }
        }

        if let Some(handle) = Self::find_session_torrent_by_name(&self.session, identifier) {
            Self::push_handle_cleanup_candidates(&mut candidates, &handle);
        }

        candidates
    }

    fn push_handle_cleanup_candidates(candidates: &mut Vec<String>, handle: &ManagedTorrentHandle) {
        Self::push_cleanup_candidate(candidates, &Self::info_hash_hex(handle));
        Self::push_cleanup_candidate(candidates, &Self::compat_torrent_name(handle));
    }

    pub(super) fn push_cleanup_candidate(candidates: &mut Vec<String>, value: &str) {
        let candidate = value.trim();
        if !Self::is_safe_cleanup_candidate(candidate) {
            return;
        }

        if candidates
            .iter()
            .any(|existing| existing.eq_ignore_ascii_case(candidate))
        {
            return;
        }

        candidates.push(candidate.to_string());
    }

    pub(super) fn is_safe_cleanup_candidate(candidate: &str) -> bool {
        if candidate.is_empty()
            || candidate == "."
            || candidate == ".."
            || candidate.contains('/')
            || candidate.contains('\\')
        {
            return false;
        }

        !matches!(
            candidate.to_ascii_lowercase().as_str(),
            "downloads" | "files" | "torrents" | ".session" | "hls" | "tmp" | "logs"
        )
    }

    pub(super) async fn cleanup_torrent_artifacts(&self, candidates: &[String]) -> Result<usize> {
        let mut all_candidates = Vec::new();
        let mut hls_streams = Vec::new();
        let mut concrete_paths = Vec::new();

        for candidate in candidates {
            Self::push_cleanup_candidate(&mut all_candidates, candidate);

            let state_path = self.cache.torrent_state_path(candidate);
            if let Ok(content) = std::fs::read_to_string(&state_path) {
                if let Ok(state) = serde_json::from_str::<TorrentCacheState>(&content) {
                    Self::push_cleanup_candidate(&mut all_candidates, &state.infohash);
                    Self::push_cleanup_candidate(&mut all_candidates, &state.name);

                    for stream_id in state.hls_sessions {
                        Self::push_cleanup_candidate(&mut hls_streams, &stream_id);
                    }

                    if let Some(path) = state.real_file_path {
                        concrete_paths.push(PathBuf::from(path));
                    }
                }
            }
        }

        let mut removed = 0;
        let download_roots = self.cache.download_search_roots();

        for path in concrete_paths {
            removed += Self::remove_path_within_any(&download_roots, &path)?;
        }

        for candidate in &all_candidates {
            for root in &download_roots {
                removed += Self::remove_path_within_root(root, &root.join(candidate))?;
            }

            removed += Self::remove_path_within_root(
                &self.cache.paths().downloads,
                &self.cache.legacy_download_meta_path(candidate),
            )?;
            removed += Self::remove_path_within_root(
                &self.cache.paths().torrents,
                &self.cache.torrent_dir(candidate),
            )?;
            removed += Self::remove_path_within_root(
                &self.cache.paths().hls,
                &self.cache.hls_stream_dir(candidate),
            )?;
        }

        for stream_id in hls_streams {
            removed += Self::remove_path_within_root(
                &self.cache.paths().hls,
                &self.cache.hls_stream_dir(&stream_id),
            )?;
        }

        Ok(removed)
    }

    fn remove_path_within_any(roots: &[PathBuf], target: &Path) -> Result<usize> {
        for root in roots {
            let removed = Self::remove_path_within_root(root, target)?;
            if removed > 0 {
                return Ok(removed);
            }
        }

        Ok(0)
    }

    fn remove_path_within_root(root: &Path, target: &Path) -> Result<usize> {
        if !target.exists() {
            return Ok(0);
        }

        let root_abs = std::fs::canonicalize(root)
            .with_context(|| format!("Falha ao resolver cache root {}", root.display()))?;
        let target_abs = std::fs::canonicalize(target)
            .with_context(|| format!("Falha ao resolver cache path {}", target.display()))?;

        if !target_abs.starts_with(&root_abs) || target_abs == root_abs {
            warn!(
                root = %root_abs.display(),
                target = %target_abs.display(),
                "Ignorando limpeza fora da raiz de cache"
            );
            return Ok(0);
        }

        if target_abs.is_dir() {
            std::fs::remove_dir_all(&target_abs)
                .with_context(|| format!("Falha ao remover diretorio {}", target_abs.display()))?;
        } else {
            std::fs::remove_file(&target_abs)
                .with_context(|| format!("Falha ao remover arquivo {}", target_abs.display()))?;
        }

        Ok(1)
    }
}
