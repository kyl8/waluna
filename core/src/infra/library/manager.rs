use std::path::PathBuf;

use anyhow::Result;
use sqlx::SqlitePool;

use crate::db::repositories::{library as lib_repo, progress as prog_repo};
use crate::infra::profiles::ProfileManager;

use super::anilist_sync::{self, OutboxPayload};
use super::backup::{
    self, BackupConfigResponse, BackupRunResult, ExportFormat, ImportAnilistRequest,
    ImportFileRequest, ImportReport, UpdateBackupConfigRequest,
};
use super::types::{
    now_ms, LibraryAnime, LibraryHistoryEntry, LibraryPageCursor, LibraryProgress,
    LibraryProgressRequest, LibraryStats, LibraryStatus, PatchLibraryAnimeRequest,
    PatchLibraryEntryRequest, ScrobbleResult, UpsertLibraryAnimeRequest,
};

#[derive(Clone)]
pub struct LibraryManager {
    pool: SqlitePool,
    profiles: ProfileManager,
    data_dir: Option<PathBuf>,
}

impl LibraryManager {
    pub fn new_with_pool(pool: SqlitePool, profiles: ProfileManager) -> Self {
        Self {
            pool,
            profiles,
            data_dir: None,
        }
    }

    pub fn new_with_pool_and_data_dir(
        pool: SqlitePool,
        profiles: ProfileManager,
        data_dir: PathBuf,
    ) -> Self {
        Self {
            pool,
            profiles,
            data_dir: Some(data_dir),
        }
    }

    pub async fn initialize_or_default(&self) -> Result<()> {
        Ok(())
    }

    async fn profile_id(&self) -> String {
        self.profiles.active_profile_id().await
    }

    fn effective_data_dir(&self) -> PathBuf {
        self.data_dir
            .clone()
            .unwrap_or_else(|| PathBuf::from(&crate::config::AppConfig::active().cache.base_dir))
    }

    pub async fn snapshot(&self) -> LibrarySnapshot {
        let profile_id = self.profile_id().await;
        let anime = self.list_anime(&profile_id).await.unwrap_or_default();
        let history = self
            .list_history(&profile_id, 200)
            .await
            .unwrap_or_default();
        LibrarySnapshot { anime, history }
    }

    pub async fn continue_watching(&self) -> Vec<LibraryAnime> {
        let profile_id = self.profile_id().await;
        let rows = lib_repo::get_continue_watching(&self.pool, &profile_id)
            .await
            .unwrap_or_default();
        rows.into_iter().map(row_to_anime).collect()
    }

    pub async fn history(&self) -> Vec<LibraryHistoryEntry> {
        let profile_id = self.profile_id().await;
        self.list_history(&profile_id, 200)
            .await
            .unwrap_or_default()
    }

    pub async fn favorites(&self) -> Vec<LibraryAnime> {
        let profile_id = self.profile_id().await;
        let rows = lib_repo::get_favorites(&self.pool, &profile_id)
            .await
            .unwrap_or_default();
        rows.into_iter().map(row_to_anime).collect()
    }

    pub async fn planned(&self) -> Vec<LibraryAnime> {
        let profile_id = self.profile_id().await;
        let rows = lib_repo::get_by_status(&self.pool, &profile_id, "PLANNING")
            .await
            .unwrap_or_default();
        rows.into_iter().map(row_to_anime).collect()
    }

    pub async fn counts(&self) -> Result<LibraryCounts> {
        let profile_id = self.profile_id().await;
        let (agg, history) = tokio::try_join!(
            lib_repo::get_aggregates(&self.pool, &profile_id),
            prog_repo::count_library_history(&self.pool, &profile_id, ""),
        )?;
        Ok(LibraryCounts {
            continue_watching: agg.continue_watching,
            watching: agg.watching,
            planned: agg.planned,
            completed: agg.completed,
            paused: agg.paused,
            dropped: agg.dropped,
            favorites: agg.favorites,
            history,
            total: agg.total_anime,
        })
    }

    pub async fn stats(&self) -> Result<LibraryStats> {
        let profile_id = self.profile_id().await;
        let (agg, history) = tokio::try_join!(
            lib_repo::get_aggregates(&self.pool, &profile_id),
            prog_repo::count_library_history(&self.pool, &profile_id, ""),
        )?;
        let mean_score = if agg.scored_count > 0 {
            ((agg.score_sum / agg.scored_count as f64) * 10.0).round() / 10.0
        } else {
            0.0
        };
        let days_watched = (((agg.total_episodes as f64) * 24.0 / 1440.0) * 10.0).round() / 10.0;
        Ok(LibraryStats {
            total_anime: agg.total_anime,
            total_episodes: agg.total_episodes,
            days_watched,
            mean_score,
            scored_count: agg.scored_count,
            continue_watching: agg.continue_watching,
            watching: agg.watching,
            planned: agg.planned,
            completed: agg.completed,
            paused: agg.paused,
            dropped: agg.dropped,
            favorites: agg.favorites,
            history,
        })
    }

    pub async fn calendar_state(&self, pairs: &[(i64, f64)]) -> Result<LibraryCalendarState> {
        let profile_id = self.profile_id().await;
        let mut anilist_ids = pairs.iter().map(|(id, _)| *id).collect::<Vec<_>>();
        anilist_ids.sort_unstable();
        anilist_ids.dedup();
        let (rows, watched) = tokio::try_join!(
            lib_repo::get_by_anilist_ids(&self.pool, &profile_id, &anilist_ids),
            prog_repo::get_watched_episode_pairs(&self.pool, &profile_id, pairs),
        )?;
        Ok(LibraryCalendarState {
            anime: rows.into_iter().map(row_to_anime).collect(),
            history: watched
                .into_iter()
                .map(|row| LibraryCalendarHistory {
                    anilist_id: row.anilist_id as i32,
                    episode_number: row.episode_number,
                })
                .collect(),
        })
    }

    pub async fn anime_cursor_page(
        &self,
        kind: lib_repo::LibraryPageKind,
        sort: lib_repo::LibrarySort,
        cursor: Option<&LibraryPageCursor>,
        limit: i64,
        search: &str,
    ) -> Result<(Vec<LibraryAnime>, Option<LibraryPageCursor>, Option<i64>)> {
        let profile_id = self.profile_id().await;
        let parsed_cursor = match (sort, cursor) {
            (lib_repo::LibrarySort::Recent, Some(c)) => {
                let id = c.tie_breaker.parse::<i64>()?;
                Some((c.sort_value, id))
            }
            (_, Some(c)) => Some((c.sort_value.max(0), 0)),
            (_, None) => None,
        };
        let fetch_limit = limit.saturating_add(1);
        let (mut rows, total) = if cursor.is_none() {
            let (rows, total) = tokio::try_join!(
                lib_repo::get_page_after(
                    &self.pool,
                    &profile_id,
                    kind,
                    sort,
                    parsed_cursor,
                    fetch_limit,
                    search,
                ),
                lib_repo::count_page(&self.pool, &profile_id, kind, search),
            )?;
            (rows, Some(total))
        } else {
            (
                lib_repo::get_page_after(
                    &self.pool,
                    &profile_id,
                    kind,
                    sort,
                    parsed_cursor,
                    fetch_limit,
                    search,
                )
                .await?,
                None,
            )
        };
        let has_more = rows.len() as i64 > limit;
        if has_more {
            rows.truncate(limit as usize);
        }
        let next_cursor = if has_more {
            match sort {
                lib_repo::LibrarySort::Recent => rows.last().map(|last| LibraryPageCursor {
                    sort_value: last.updated_at,
                    tie_breaker: last.id.to_string(),
                }),
                _ => {
                    let prev_offset = cursor.map(|c| c.sort_value.max(0)).unwrap_or(0);
                    Some(LibraryPageCursor {
                        sort_value: prev_offset.saturating_add(rows.len() as i64),
                        tie_breaker: "offset".to_string(),
                    })
                }
            }
        } else {
            None
        };
        Ok((
            rows.into_iter().map(row_to_anime).collect(),
            next_cursor,
            total,
        ))
    }

    pub async fn history_cursor_page(
        &self,
        cursor: Option<&LibraryPageCursor>,
        limit: i64,
        search: &str,
    ) -> Result<(
        Vec<LibraryHistoryEntry>,
        Option<LibraryPageCursor>,
        Option<i64>,
    )> {
        let profile_id = self.profile_id().await;
        let fetch_limit = limit.saturating_add(1);
        let db_cursor = cursor
            .map(|c| c.tie_breaker.parse::<i64>().map(|id| (c.sort_value, id)))
            .transpose()?;
        let (mut rows, total) = if cursor.is_none() {
            let (rows, total) = tokio::try_join!(
                prog_repo::get_library_history_page_after(
                    &self.pool,
                    &profile_id,
                    db_cursor,
                    fetch_limit,
                    search,
                ),
                prog_repo::count_library_history(&self.pool, &profile_id, search),
            )?;
            (rows, Some(total))
        } else {
            (
                prog_repo::get_library_history_page_after(
                    &self.pool,
                    &profile_id,
                    db_cursor,
                    fetch_limit,
                    search,
                )
                .await?,
                None,
            )
        };
        let has_more = rows.len() as i64 > limit;
        if has_more {
            rows.truncate(limit as usize);
        }
        let next_cursor = if has_more {
            rows.last().map(|last| LibraryPageCursor {
                sort_value: last.watched_at,
                tie_breaker: last.id.to_string(),
            })
        } else {
            None
        };
        Ok((
            rows.into_iter().map(history_row_to_entry).collect(),
            next_cursor,
            total,
        ))
    }

    pub async fn get_anime(&self, id: i32) -> Option<LibraryAnime> {
        let profile_id = self.profile_id().await;
        let row = lib_repo::get_item_by_anilist_or_id(&self.pool, &profile_id, id as i64)
            .await
            .ok()??;
        Some(row_to_anime(row))
    }

    pub async fn upsert_anime(&self, req: UpsertLibraryAnimeRequest) -> Result<LibraryAnime> {
        let profile_id = self.profile_id().await;
        let now = now_ms();
        let anilist_id = (req.anilist_id > 0).then_some(req.anilist_id as i64);
        let mal_id = req.mal_id.filter(|&v| v > 0);

        let mut tx = self.pool.begin().await?;
        ensure_profile_row_tx(&mut tx, &profile_id, now).await?;
        let existing =
            lib_repo::find_existing_tx(&mut tx, &profile_id, anilist_id, mal_id).await?;

        let (status, favorite_from_status) = match req.status {
            Some(LibraryStatus::Favorite) => (
                existing
                    .as_ref()
                    .map(|r| r.status.clone())
                    .unwrap_or_else(|| "PLANNING".to_string()),
                true,
            ),
            Some(other) => (other.to_db_status().to_string(), false),
            None => (
                existing
                    .as_ref()
                    .map(|r| r.status.clone())
                    .unwrap_or_else(|| "PLANNING".to_string()),
                false,
            ),
        };

        let is_favorite = match req.favorite {
            Some(true) => 1,
            Some(false) => 0,
            None => {
                if favorite_from_status {
                    1
                } else {
                    existing.as_ref().map(|r| r.is_favorite).unwrap_or(0)
                }
            }
        };

        let total_episodes = req
            .total_episodes
            .map(|v| v as i64)
            .or_else(|| existing.as_ref().and_then(|r| r.total_episodes));
        let progress = req
            .episodes_watched
            .map(|v| v.max(0) as i64)
            .or_else(|| existing.as_ref().map(|r| r.progress))
            .unwrap_or(0);
        let score = req
            .score
            .map(|s| ((s.clamp(0.0, 10.0) * 10.0).round()) / 10.0)
            .or_else(|| existing.as_ref().map(|r| r.score))
            .unwrap_or(0.0);
        let rewatch_count = req
            .rewatch_count
            .map(|v| v.max(0) as i64)
            .or_else(|| existing.as_ref().map(|r| r.rewatch_count))
            .unwrap_or(0);
        let notes = req
            .notes
            .map(|n| n.trim().to_string())
            .filter(|n| !n.is_empty())
            .or_else(|| existing.as_ref().and_then(|r| r.notes.clone()));
        let started_at = req
            .started_at
            .or_else(|| existing.as_ref().and_then(|r| r.started_at))
            .or_else(|| (status == "WATCHING" || progress > 0).then_some(now));
        let completed_at = req
            .completed_at
            .or_else(|| existing.as_ref().and_then(|r| r.completed_at))
            .or_else(|| (status == "COMPLETED").then_some(now));

        let row = lib_repo::LibraryEntryRow {
            id: existing.as_ref().map(|r| r.id).unwrap_or(0),
            profile_id: profile_id.clone(),
            anilist_id: anilist_id.or_else(|| existing.as_ref().and_then(|r| r.anilist_id)),
            mal_id: mal_id.or_else(|| existing.as_ref().and_then(|r| r.mal_id)),
            title: req.title,
            cover_url: if req.poster.is_empty() {
                existing.as_ref().and_then(|r| r.cover_url.clone())
            } else {
                Some(req.poster)
            },
            banner_url: req
                .banner
                .or_else(|| existing.as_ref().and_then(|r| r.banner_url.clone())),
            source_id: req
                .source_id
                .or_else(|| existing.as_ref().and_then(|r| r.source_id.clone())),
            status,
            progress,
            total_episodes,
            score,
            is_favorite,
            rewatch_count,
            notes,
            current_episode: existing
                .as_ref()
                .map(|r| r.current_episode.max(progress))
                .unwrap_or(progress),
            episode_title: existing.as_ref().and_then(|r| r.episode_title.clone()),
            source_episode: existing.as_ref().and_then(|r| r.source_episode.clone()),
            last_position_ms: existing.as_ref().map(|r| r.last_position_ms).unwrap_or(0),
            duration_ms: existing.as_ref().map(|r| r.duration_ms).unwrap_or(0),
            started_at,
            completed_at,
            added_at: existing.as_ref().map(|r| r.added_at).unwrap_or(now),
            updated_at: now,
        };

        let prev_progress = existing.as_ref().map(|r| r.progress).unwrap_or(0);
        let saved = lib_repo::save_entry_tx(&mut tx, &row).await?;
        if saved.status == "WATCHING" {
            lib_repo::set_continue_dismissed_tx(&mut tx, &profile_id, saved.id, false).await?;
        }
        if saved.progress > prev_progress && (existing.is_some() || saved.status == "WATCHING") {
            record_progress_delta_history_tx(
                &mut tx,
                &profile_id,
                saved.id,
                prev_progress,
                saved.progress,
                saved.duration_ms,
                now,
            )
            .await?;
        }
        tx.commit().await?;
        if let Some(aid) = saved.anilist_id.filter(|&v| v > 0) {
            crate::infra::cache_pin::spawn_sync_pin_for_anime(aid);
        }
        self.enqueue_anilist_upsert(&profile_id, &saved).await;
        Ok(row_to_anime(saved))
    }

    pub async fn patch_anime(
        &self,
        id: i32,
        patch: PatchLibraryAnimeRequest,
    ) -> Result<Option<LibraryAnime>> {
        self.patch_entry(
            id,
            PatchLibraryEntryRequest {
                base: patch,
                ..Default::default()
            },
        )
        .await
    }

    pub async fn patch_entry(
        &self,
        id: i32,
        patch: PatchLibraryEntryRequest,
    ) -> Result<Option<LibraryAnime>> {
        let profile_id = self.profile_id().await;
        let Some(mut row) =
            lib_repo::get_item_by_anilist_or_id(&self.pool, &profile_id, id as i64).await?
        else {
            return Ok(None);
        };
        let mut tx = self.pool.begin().await?;
        let prev_status = row.status.clone();
        let prev_progress = row.progress;
        let prev_score = row.score;
        let prev_rewatch = row.rewatch_count;
        let prev_notes = row.notes.clone();
        let prev_started = row.started_at;
        let prev_completed = row.completed_at;

        let now = now_ms();
        let base = patch.base;
        if let Some(title) = base.title {
            row.title = title;
        }
        if let Some(poster) = base.poster {
            row.cover_url = Some(poster);
        }
        if let Some(banner) = base.banner {
            row.banner_url = Some(banner);
        }
        if let Some(total) = base.total_episodes {
            row.total_episodes = (total > 0).then_some(total as i64);
        }
        if let Some(source_id) = base.source_id {
            row.source_id = Some(source_id);
        }
        if let Some(mal_id) = patch.mal_id {
            row.mal_id = (mal_id > 0).then_some(mal_id);
        }
        let has_progress_obj = base.progress.is_some();
        if let Some(progress_obj) = base.progress {
            if let Some(ep) = progress_obj.current_episode {
                row.current_episode = ep.round().max(0.0) as i64;
            }
            if let Some(max_w) = progress_obj
                .watched_episodes
                .iter()
                .filter(|v| v.is_finite() && **v > 0.0)
                .map(|v| v.round() as i64)
                .max()
            {
                row.progress = max_w;
            }
            if progress_obj.episode_title.is_some() {
                row.episode_title = progress_obj.episode_title;
            }
            if progress_obj.source_episode.is_some() {
                row.source_episode = progress_obj.source_episode;
            }
            if let Some(sec) = progress_obj.current_time {
                row.last_position_ms = (sec.max(0.0) * 1000.0).round() as i64;
            }
            if let Some(dur) = progress_obj.duration {
                row.duration_ms = (dur.max(0.0) * 1000.0).round() as i64;
            }
        }
        let explicit_list_save = patch.episodes_watched.is_some()
            || base.status.is_some()
            || patch.score.is_some()
            || patch.rewatch_count.is_some()
            || patch.notes.is_some()
            || patch.started_at.is_some()
            || patch.completed_at.is_some();

        if let Some(ep_watched) = patch.episodes_watched {
            let clamped = if let Some(tot) = row.total_episodes.filter(|&v| v > 0) {
                (ep_watched.max(0) as i64).min(tot)
            } else {
                ep_watched.max(0) as i64
            };
            row.progress = clamped;
            if !has_progress_obj && patch.last_position_ms.is_none() && clamped >= row.current_episode {
                row.current_episode = clamped;
                row.last_position_ms = 0;
                row.duration_ms = 0;
            } else if row.current_episode < clamped {
                row.current_episode = clamped;
            }
            if clamped > 0 && row.started_at.is_none() {
                row.started_at = Some(now);
            }
            if let Some(tot) = row.total_episodes.filter(|&v| v > 0) {
                if clamped >= tot && base.status.is_none() {
                    row.status = "COMPLETED".to_string();
                    if row.completed_at.is_none() {
                        row.completed_at = Some(now);
                    }
                }
            }
        }
        if let Some(curr) = patch.current_episode {
            row.current_episode = curr.max(0) as i64;
        }
        if let Some(pos_ms) = patch.last_position_ms {
            row.last_position_ms = pos_ms.max(0);
        }
        if let Some(dur_ms) = patch.duration_ms {
            row.duration_ms = dur_ms.max(0);
        }
        if let Some(score) = patch.score {
            row.score = ((score.clamp(0.0, 10.0) * 10.0).round()) / 10.0;
        }
        if let Some(rewatch) = patch.rewatch_count {
            row.rewatch_count = rewatch.max(0) as i64;
        }
        if let Some(notes) = patch.notes {
            let trimmed = notes.trim().to_string();
            row.notes = if trimmed.is_empty() {
                None
            } else {
                Some(trimmed)
            };
        }
        if let Some(status) = base.status {
            if status == LibraryStatus::Favorite {
                row.is_favorite = 1;
            } else {
                let db_status = status.to_db_status().to_string();
                if db_status == "WATCHING" && row.started_at.is_none() {
                    row.started_at = Some(now);
                }
                if db_status == "COMPLETED" {
                    if row.completed_at.is_none() {
                        row.completed_at = Some(now);
                    }
                    if row.started_at.is_none() {
                        row.started_at = Some(now);
                    }
                    if let Some(tot) = row.total_episodes.filter(|&v| v > 0) {
                        if row.progress < tot && patch.episodes_watched.is_none() {
                            row.progress = tot;
                        }
                    }
                }
                row.status = db_status;
            }
        }
        if let Some(fav) = base.favorite {
            row.is_favorite = if fav { 1 } else { 0 };
        }
        if let Some(started_at) = patch.started_at {
            row.started_at = started_at;
        }
        if let Some(completed_at) = patch.completed_at {
            row.completed_at = completed_at;
        }

        row.updated_at = now;
        let saved = lib_repo::save_entry_tx(&mut tx, &row).await?;
        if base.status == Some(LibraryStatus::Watching)
            || patch.last_position_ms.is_some_and(|v| v > 0)
        {
            lib_repo::set_continue_dismissed_tx(&mut tx, &profile_id, saved.id, false).await?;
        }
        if saved.progress > prev_progress {
            record_progress_delta_history_tx(
                &mut tx,
                &profile_id,
                saved.id,
                prev_progress,
                saved.progress,
                saved.duration_ms,
                now,
            )
            .await?;
        }
        tx.commit().await?;

        let list_fields_changed = saved.status != prev_status
            || saved.progress != prev_progress
            || ((saved.score * 10.0).round() as i64) != ((prev_score * 10.0).round() as i64)
            || saved.rewatch_count != prev_rewatch
            || saved.notes != prev_notes
            || saved.started_at != prev_started
            || saved.completed_at != prev_completed;
        if list_fields_changed || explicit_list_save {
            self.enqueue_anilist_upsert(&profile_id, &saved).await;
        }
        Ok(Some(row_to_anime(saved)))
    }

    pub async fn increment_episode(&self, id: i32) -> Result<Option<LibraryAnime>> {
        let profile_id = self.profile_id().await;
        let now = now_ms();
        let Some(mut row) =
            lib_repo::get_item_by_anilist_or_id(&self.pool, &profile_id, id as i64).await?
        else {
            return Ok(None);
        };
        let mut tx = self.pool.begin().await?;

        let next_ep = match row.total_episodes.filter(|&v| v > 0) {
            Some(tot) => (row.progress + 1).min(tot),
            None => row.progress + 1,
        };
        let advanced = next_ep > row.progress;
        row.progress = next_ep;
        row.current_episode = next_ep;
        row.last_position_ms = 0;

        if row.started_at.is_none() {
            row.started_at = Some(now);
        }
        if let Some(tot) = row.total_episodes.filter(|&v| v > 0) {
            if row.progress >= tot {
                row.status = "COMPLETED".to_string();
                if row.completed_at.is_none() {
                    row.completed_at = Some(now);
                }
            } else if row.status == "PLANNING" {
                row.status = "WATCHING".to_string();
            }
        } else if row.status == "PLANNING" {
            row.status = "WATCHING".to_string();
        }
        row.updated_at = now;

        let saved = lib_repo::save_entry_tx(&mut tx, &row).await?;
        lib_repo::set_continue_dismissed_tx(&mut tx, &profile_id, saved.id, false).await?;
        if advanced {
            let _ = prog_repo::append_completed_history_tx(
                &mut tx,
                &profile_id,
                saved.id,
                next_ep,
                None,
                0,
                saved.duration_ms,
                now,
            )
            .await?;
        }
        tx.commit().await?;
        self.enqueue_anilist_upsert(&profile_id, &saved).await;
        Ok(Some(row_to_anime(saved)))
    }

    pub async fn dismiss_continue_watching(&self, id: i32) -> Result<bool> {
        let profile_id = self.profile_id().await;
        lib_repo::dismiss_continue_watching(&self.pool, &profile_id, id as i64).await
    }

    pub async fn delete_anime(&self, id: i32) -> Result<bool> {
        let profile_id = self.profile_id().await;
        let existing_aid = lib_repo::get_item_by_anilist_or_id(&self.pool, &profile_id, id as i64)
            .await
            .ok()
            .flatten()
            .and_then(|row| row.anilist_id);
        let deleted = lib_repo::delete_item(&self.pool, &profile_id, id as i64).await?;
        if deleted {
            if let Some(aid) = existing_aid.filter(|&v| v > 0) {
                crate::infra::cache_pin::spawn_sync_pin_for_anime(aid);
                let _ = anilist_sync::enqueue_library_change(
                    &self.pool,
                    &profile_id,
                    aid,
                    "delete",
                    None,
                )
                .await;
            }
        }
        Ok(deleted)
    }

    async fn enqueue_anilist_upsert(
        &self,
        profile_id: &str,
        saved: &lib_repo::LibraryEntryRow,
    ) {
        let Some(aid) = saved.anilist_id.filter(|&v| v > 0) else {
            return;
        };
        let _ = anilist_sync::enqueue_library_change(
            &self.pool,
            profile_id,
            aid,
            "upsert",
            Some(OutboxPayload {
                status: saved.status.clone(),
                progress: saved.progress,
                score: saved.score,
                rewatch_count: saved.rewatch_count,
                notes: saved.notes.clone(),
                started_at: saved.started_at,
                completed_at: saved.completed_at,
            }),
        )
        .await;
    }

    pub async fn delete_history_entry(&self, history_id: i64) -> Result<bool> {
        let profile_id = self.profile_id().await;
        prog_repo::delete_history_item(&self.pool, &profile_id, history_id).await
    }

    /// Backward-compatible wrapper used by Lua runtime plugins.
    pub async fn update_progress(&self, req: LibraryProgressRequest) -> Result<LibraryAnime> {
        Ok(self.scrobble_progress(req).await?.entry)
    }

    /// Deterministic atomic scrobbler (Taiga / Seanime style).
    /// Runs in a single SQLite transaction.
    pub async fn scrobble_progress(&self, req: LibraryProgressRequest) -> Result<ScrobbleResult> {
        let profile_id = self.profile_id().await;
        let now = now_ms();
        let anilist_id = (req.anilist_id > 0).then_some(req.anilist_id as i64);
        let mal_id = req.mal_id.filter(|&v| v > 0);

        let episode = if req.episode_number.is_finite() && req.episode_number > 0.0 {
            req.episode_number.round() as i64
        } else {
            1
        };

        let position_ms = req
            .position_ms
            .unwrap_or_else(|| {
                req.current_time
                    .filter(|v| v.is_finite() && *v > 0.0)
                    .map(|secs| (secs * 1000.0).round() as i64)
                    .unwrap_or(0)
            })
            .max(0);

        let duration_ms = req
            .duration_ms
            .unwrap_or_else(|| {
                req.duration
                    .filter(|v| v.is_finite() && *v > 0.0)
                    .map(|secs| (secs * 1000.0).round() as i64)
                    .unwrap_or(0)
            })
            .max(0);

        let threshold_reached = should_scrobble(req.completed, position_ms, duration_ms);

        let mut tx = self.pool.begin().await?;
        ensure_profile_row_tx(&mut tx, &profile_id, now).await?;
        let existing =
            lib_repo::find_existing_tx(&mut tx, &profile_id, anilist_id, mal_id).await?;

        let existing_progress = existing.as_ref().map(|r| r.progress).unwrap_or(0);
        let total_episodes = req
            .total_episodes
            .filter(|&v| v > 0)
            .map(|v| v as i64)
            .or_else(|| existing.as_ref().and_then(|r| r.total_episodes));

        let implied_prior = (episode - 1).max(0);
        let new_progress = if threshold_reached {
            existing_progress.max(episode)
        } else {
            existing_progress.max(implied_prior)
        };

        let existing_status = existing
            .as_ref()
            .map(|r| r.status.as_str())
            .unwrap_or("PLANNING");

        let new_status = if threshold_reached {
            if let Some(tot) = total_episodes.filter(|&v| v > 0) {
                if new_progress >= tot {
                    "COMPLETED"
                } else if existing_status == "PLANNING" {
                    "WATCHING"
                } else {
                    existing_status
                }
            } else if existing_status == "PLANNING" {
                "WATCHING"
            } else {
                existing_status
            }
        } else if existing_status == "PLANNING" {
            "WATCHING"
        } else {
            existing_status
        };

        let started_at = existing
            .as_ref()
            .and_then(|r| r.started_at)
            .or(Some(now));
        let completed_at = if new_status == "COMPLETED" {
            existing.as_ref().and_then(|r| r.completed_at).or(Some(now))
        } else {
            existing.as_ref().and_then(|r| r.completed_at)
        };

        let stored_position_ms = if threshold_reached { 0 } else { position_ms };

        let row = lib_repo::LibraryEntryRow {
            id: existing.as_ref().map(|r| r.id).unwrap_or(0),
            profile_id: profile_id.clone(),
            anilist_id: anilist_id.or_else(|| existing.as_ref().and_then(|r| r.anilist_id)),
            mal_id: mal_id.or_else(|| existing.as_ref().and_then(|r| r.mal_id)),
            title: req.title,
            cover_url: if req.poster.is_empty() {
                existing.as_ref().and_then(|r| r.cover_url.clone())
            } else {
                Some(req.poster)
            },
            banner_url: req
                .banner
                .or_else(|| existing.as_ref().and_then(|r| r.banner_url.clone())),
            source_id: req
                .source_id
                .or_else(|| existing.as_ref().and_then(|r| r.source_id.clone())),
            status: new_status.to_string(),
            progress: new_progress,
            total_episodes,
            score: existing.as_ref().map(|r| r.score).unwrap_or(0.0),
            is_favorite: existing.as_ref().map(|r| r.is_favorite).unwrap_or(0),
            rewatch_count: existing.as_ref().map(|r| r.rewatch_count).unwrap_or(0),
            notes: existing.as_ref().and_then(|r| r.notes.clone()),
            current_episode: episode,
            episode_title: req.episode_title.clone(),
            source_episode: req
                .source_episode
                .or_else(|| existing.as_ref().and_then(|r| r.source_episode.clone())),
            last_position_ms: stored_position_ms,
            duration_ms,
            started_at,
            completed_at,
            added_at: existing.as_ref().map(|r| r.added_at).unwrap_or(now),
            updated_at: now,
        };

        let saved = lib_repo::save_entry_tx(&mut tx, &row).await?;
        lib_repo::set_continue_dismissed_tx(&mut tx, &profile_id, saved.id, false).await?;

        let mut scrobbled = false;
        if threshold_reached {
            let inserted_history = prog_repo::append_completed_history_tx(
                &mut tx,
                &profile_id,
                saved.id,
                episode,
                req.episode_title.as_deref(),
                position_ms,
                duration_ms,
                now,
            )
            .await?;
            scrobbled = inserted_history || new_progress > existing_progress;
        } else {
            if new_progress > existing_progress {
                record_progress_delta_history_tx(
                    &mut tx,
                    &profile_id,
                    saved.id,
                    existing_progress,
                    new_progress,
                    duration_ms,
                    now,
                )
                .await?;
            }
            if position_ms >= 30_000 {
                prog_repo::upsert_active_watch_history_tx(
                    &mut tx,
                    &profile_id,
                    saved.id,
                    episode,
                    req.episode_title.as_deref(),
                    position_ms,
                    duration_ms,
                    now,
                )
                .await?;
            }
        }

        tx.commit().await?;

        // Local-first scrobble rule:
        // Partial Continue Watching playback NEVER pushes to AniList before scrobble.
        // Only AFTER an episode finishes and is scrobbled locally do we enqueue a debounced
        // background push to AniList.
        if threshold_reached && scrobbled {
            self.enqueue_anilist_upsert(&profile_id, &saved).await;
        }

        let status_out = saved.status.clone();
        let progress_out = saved.progress as i32;
        let entry = row_to_anime(saved);
        Ok(ScrobbleResult {
            scrobbled,
            episode: episode as i32,
            status: status_out,
            progress: progress_out,
            entry,
        })
    }

    // ========================================================================
    // Export / Import / Backups
    // ========================================================================

    pub async fn export(&self, format: ExportFormat) -> Result<(Vec<u8>, &'static str, String)> {
        let profile_id = self.profile_id().await;
        let entries = lib_repo::get_by_profile(&self.pool, &profile_id).await?;
        let date_tag = chrono::Utc::now().format("%Y-%m-%d").to_string();
        let filename = format.filename(&date_tag);

        let bytes = match format {
            ExportFormat::MalXml => backup::export_mal_xml(&entries, "Waluna").into_bytes(),
            ExportFormat::MalXmlGz => {
                let xml = backup::export_mal_xml(&entries, "Waluna");
                backup::gzip_bytes(xml.as_bytes())?
            }
            ExportFormat::AnilistJson => {
                let history = prog_repo::get_all_history_for_profile(&self.pool, &profile_id).await?;
                backup::export_anilist_json(&profile_id, &entries, &history)?.into_bytes()
            }
        };

        Ok((bytes, format.content_type(), filename))
    }

    pub async fn preview_anilist(
        &self,
        username: &str,
    ) -> Result<backup::AnilistImportPreview> {
        backup::preview_anilist_user_list(username).await
    }

    pub async fn import_anilist(&self, req: ImportAnilistRequest) -> Result<ImportReport> {
        let profile_id = self.profile_id().await;
        let bundle = backup::fetch_anilist_user_list_filtered(&req).await?;
        backup::apply_import_bundle(&self.pool, &profile_id, bundle, req.mode).await
    }

    pub async fn clear_all(&self) -> Result<(u64, u64)> {
        let profile_id = self.profile_id().await;
        let mut tx = self.pool.begin().await?;
        let history_res = sqlx::query("DELETE FROM watch_history WHERE profile_id = ?")
            .bind(&profile_id)
            .execute(&mut *tx)
            .await?;
        let entries_res = sqlx::query("DELETE FROM library_entries WHERE profile_id = ?")
            .bind(&profile_id)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok((entries_res.rows_affected(), history_res.rows_affected()))
    }

    pub async fn import_file(&self, req: ImportFileRequest) -> Result<ImportReport> {
        let profile_id = self.profile_id().await;
        let raw_bytes = backup::decode_file_import_payload(&req)?;
        let bundle = backup::parse_import_file(&raw_bytes, req.format.as_deref())?;
        backup::apply_import_bundle(&self.pool, &profile_id, bundle, req.mode).await
    }

    pub async fn get_backup_config(&self) -> BackupConfigResponse {
        let config = backup::load_backup_config(&self.pool).await;
        let data_dir = self.effective_data_dir();
        let backups_dir = backup::backups_directory(&data_dir)
            .to_string_lossy()
            .to_string();
        let files = backup::list_backup_files(&data_dir);
        BackupConfigResponse {
            config,
            backups_dir,
            files,
        }
    }

    pub async fn update_backup_config(
        &self,
        req: UpdateBackupConfigRequest,
    ) -> Result<BackupConfigResponse> {
        let mut config = backup::load_backup_config(&self.pool).await;
        if let Some(enabled) = req.enabled {
            config.enabled = enabled;
        }
        if let Some(interval) = req.interval {
            config.interval = interval;
        }
        if let Some(format) = req.format {
            config.format = format;
        }
        if let Some(max_files) = req.max_files {
            config.max_files = max_files.clamp(5, 7);
        }
        backup::save_backup_config(&self.pool, &config).await?;
        Ok(self.get_backup_config().await)
    }

    pub async fn run_backup(&self, force: bool) -> Result<BackupRunResult> {
        let profile_id = self.profile_id().await;
        let data_dir = self.effective_data_dir();
        backup::run_backup_if_needed(&self.pool, &profile_id, &data_dir, force).await
    }

    pub async fn run_scheduled_backup_check(&self) {
        if let Err(error) = self.run_backup(false).await {
            tracing::warn!(%error, "Periodic library backup failed");
        }
    }

    async fn list_anime(&self, profile_id: &str) -> Result<Vec<LibraryAnime>> {
        let rows = lib_repo::get_by_profile(&self.pool, profile_id).await?;
        Ok(rows.into_iter().map(row_to_anime).collect())
    }

    async fn list_history(&self, profile_id: &str, limit: i64) -> Result<Vec<LibraryHistoryEntry>> {
        let rows =
            prog_repo::get_library_history_page_after(&self.pool, profile_id, None, limit, "")
                .await?;
        Ok(rows.into_iter().map(history_row_to_entry).collect())
    }
}

async fn ensure_profile_row_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    profile_id: &str,
    now: i64,
) -> Result<()> {
    sqlx::query(
        "INSERT OR IGNORE INTO profiles (id, name, created_at, updated_at) VALUES (?, 'Principal', ?, ?)",
    )
    .bind(profile_id)
    .bind(now)
    .bind(now)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

/// Records completed `watch_history` entries when progress advances via manual
/// library edits or upserts so profile Activity, Heatmap, and Streaks stay accurate.
/// Caps individual episode expansion at 12 per edit so marking a long series
/// COMPLETED does not flood a single day with dozens of synthetic events.
pub(crate) async fn record_progress_delta_history_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    profile_id: &str,
    entry_id: i64,
    prev_progress: i64,
    new_progress: i64,
    duration_ms: i64,
    watched_at: i64,
) -> Result<()> {
    let delta = new_progress - prev_progress;
    if delta <= 0 {
        return Ok(());
    }
    if delta <= 12 {
        for (offset, ep) in ((prev_progress + 1)..=new_progress).enumerate() {
            let _ = prog_repo::append_completed_history_tx(
                tx,
                profile_id,
                entry_id,
                ep,
                None,
                0,
                duration_ms,
                watched_at + offset as i64,
            )
            .await?;
        }
    } else {
        let _ = prog_repo::append_completed_history_tx(
            tx,
            profile_id,
            entry_id,
            new_progress,
            None,
            0,
            duration_ms,
            watched_at,
        )
        .await?;
    }
    Ok(())
}

pub fn should_scrobble(explicit_completed: Option<bool>, position_ms: i64, duration_ms: i64) -> bool {
    if explicit_completed == Some(true) {
        return true;
    }
    if duration_ms <= 0 {
        return false;
    }
    let percent = position_ms.saturating_mul(100) / duration_ms;
    if percent >= 85 {
        return true;
    }
    duration_ms > 180_000 && duration_ms.saturating_sub(position_ms) <= 120_000
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibrarySnapshot {
    pub anime: Vec<LibraryAnime>,
    pub history: Vec<LibraryHistoryEntry>,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryCounts {
    pub continue_watching: i64,
    pub watching: i64,
    pub planned: i64,
    pub completed: i64,
    pub paused: i64,
    pub dropped: i64,
    pub favorites: i64,
    pub history: i64,
    pub total: i64,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryCalendarState {
    pub anime: Vec<LibraryAnime>,
    pub history: Vec<LibraryCalendarHistory>,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryCalendarHistory {
    pub anilist_id: i32,
    pub episode_number: f64,
}

fn row_to_anime(row: lib_repo::LibraryEntryRow) -> LibraryAnime {
    let status = LibraryStatus::from_db_status(&row.status);
    let poster = row.cover_url.clone().unwrap_or_default();
    let watched_count = row.progress.max(0) as i32;
    let watched_episodes: Vec<f64> = if watched_count > 0 {
        (1..=watched_count.min(2000)).map(|ep| ep as f64).collect()
    } else {
        Vec::new()
    };
    let current_ep_opt = if row.current_episode > 0 {
        Some(row.current_episode as f64)
    } else if row.progress > 0 {
        Some(row.progress as f64)
    } else {
        None
    };
    let current_time_sec = (row.last_position_ms as f64) / 1000.0;
    let duration_sec = (row.duration_ms as f64) / 1000.0;
    let ep_completed = row.last_position_ms == 0
        && (row.status == "COMPLETED"
            || (row.current_episode > 0 && row.progress >= row.current_episode));
    let started = row.current_episode > 0 || row.progress > 0 || row.last_position_ms > 0;

    let progress = LibraryProgress {
        watched_episodes,
        current_episode: current_ep_opt,
        episode_title: row.episode_title.clone(),
        source_episode: row.source_episode.clone(),
        current_time: Some(current_time_sec),
        duration: Some(duration_sec),
        completed: ep_completed,
        started,
    };

    let anilist_id = row.anilist_id.unwrap_or(row.id) as i32;

    LibraryAnime {
        entry_id: row.id,
        anilist_id,
        mal_id: row.mal_id,
        title: row.title,
        poster: poster.clone(),
        cover_url: poster,
        banner: row.banner_url,
        total_episodes: row.total_episodes.map(|v| v as i32),
        source_id: row.source_id,
        progress,
        episodes_watched: watched_count,
        current_episode: row.current_episode.max(0) as i32,
        last_position_ms: row.last_position_ms.max(0),
        duration_ms: row.duration_ms.max(0),
        score: row.score,
        rewatch_count: row.rewatch_count.max(0) as i32,
        notes: row.notes,
        started_at: row.started_at,
        completed_at: row.completed_at,
        status,
        favorite: row.is_favorite != 0,
        updated_at: row.updated_at,
        created_at: row.added_at,
    }
}

fn history_row_to_entry(row: prog_repo::LibraryHistoryRow) -> LibraryHistoryEntry {
    let current_time = (row.position_ms as f64) / 1000.0;
    let duration = (row.duration_ms as f64) / 1000.0;
    let progress_percent = if row.completed != 0 {
        100.0
    } else if row.duration_ms > 0 {
        ((row.position_ms as f64 / row.duration_ms as f64) * 100.0).clamp(0.0, 100.0)
    } else {
        0.0
    };
    LibraryHistoryEntry {
        id: row.id.to_string(),
        history_id: row.id,
        entry_id: row.entry_id,
        anilist_id: row.anilist_id.unwrap_or(row.entry_id) as i32,
        mal_id: row.mal_id,
        title: row.title,
        poster: row.cover_url.clone(),
        cover_url: row.cover_url,
        banner: row.banner_url,
        episode_number: row.episode as f64,
        episode_title: row.episode_title,
        source_episode: row.source_episode,
        current_time,
        duration,
        position_ms: row.position_ms,
        duration_ms: row.duration_ms,
        progress_percent,
        completed: row.completed != 0,
        source_id: row.source_id,
        watched_at: row.watched_at,
    }
}

#[cfg(test)]
mod tests {
    use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};

    use super::*;

    async fn setup_manager() -> LibraryManager {
        let options = SqliteConnectOptions::new()
            .filename(":memory:")
            .foreign_keys(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .unwrap();
        crate::db::run_migrations(&pool).await.unwrap();
        let profiles = ProfileManager::new_with_pool(pool.clone());
        profiles.initialize_or_default().await.unwrap();
        LibraryManager::new_with_pool(pool, profiles)
    }

    #[test]
    fn scrobble_threshold_matches_85_percent_or_120s_remaining() {
        assert!(!should_scrobble(None, 500_000, 1_440_000)); // ~34%
        assert!(should_scrobble(None, 1_224_000, 1_440_000)); // 85%
        assert!(should_scrobble(None, 1_330_000, 1_440_000)); // 110s left, > 180s
        assert!(!should_scrobble(None, 80_000, 120_000)); // short video (<= 180s), 66%
        assert!(should_scrobble(Some(true), 10_000, 1_440_000)); // explicit completed
    }

    #[tokio::test]
    async fn atomic_scrobble_promotes_status_dedupes_history_and_never_regresses() {
        let mgr = setup_manager().await;

        // Add anime as PLANNING
        mgr.upsert_anime(UpsertLibraryAnimeRequest {
            anilist_id: 100,
            mal_id: Some(200),
            title: "Frieren".to_string(),
            poster: "poster.jpg".to_string(),
            banner: None,
            total_episodes: Some(2),
            source_id: Some("animefire".to_string()),
            status: Some(LibraryStatus::Planned),
            favorite: Some(false),
            score: None,
            episodes_watched: None,
            rewatch_count: None,
            notes: None,
            started_at: None,
            completed_at: None,
        })
        .await
        .unwrap();

        // Watch ep 1 to 50% -> transitions PLANNING -> WATCHING, not scrobbled
        let mid = mgr
            .scrobble_progress(LibraryProgressRequest {
                anilist_id: 100,
                mal_id: Some(200),
                title: "Frieren".to_string(),
                poster: "poster.jpg".to_string(),
                banner: None,
                total_episodes: Some(2),
                source_id: Some("animefire".to_string()),
                source_episode: None,
                episode_number: 1.0,
                episode_title: Some("Journey's End".to_string()),
                current_time: Some(720.0),
                duration: Some(1440.0),
                position_ms: None,
                duration_ms: None,
                completed: None,
            })
            .await
            .unwrap();
        assert!(!mid.scrobbled);
        assert_eq!(mid.status, "WATCHING");
        assert_eq!(mid.progress, 0);
        assert_eq!(mid.entry.last_position_ms, 720_000);
        assert!(mid.entry.started_at.is_some());

        // Reach 86% on ep 1 -> scrobbles ep 1, logs 1 history entry, resets last_position_ms
        let scrobble1 = mgr
            .scrobble_progress(LibraryProgressRequest {
                anilist_id: 100,
                mal_id: Some(200),
                title: "Frieren".to_string(),
                poster: "poster.jpg".to_string(),
                banner: None,
                total_episodes: Some(2),
                source_id: Some("animefire".to_string()),
                source_episode: None,
                episode_number: 1.0,
                episode_title: Some("Journey's End".to_string()),
                current_time: Some(1240.0),
                duration: Some(1440.0),
                position_ms: None,
                duration_ms: None,
                completed: None,
            })
            .await
            .unwrap();
        assert!(scrobble1.scrobbled);
        assert_eq!(scrobble1.progress, 1);
        assert_eq!(scrobble1.status, "WATCHING");
        assert_eq!(scrobble1.entry.last_position_ms, 0);
        assert_eq!(mgr.history().await.len(), 1);

        // Repeat scrobble within 30 minutes -> deduped (no second history row)
        let dup = mgr
            .scrobble_progress(LibraryProgressRequest {
                anilist_id: 100,
                mal_id: Some(200),
                title: "Frieren".to_string(),
                poster: "poster.jpg".to_string(),
                banner: None,
                total_episodes: Some(2),
                source_id: Some("animefire".to_string()),
                source_episode: None,
                episode_number: 1.0,
                episode_title: Some("Journey's End".to_string()),
                current_time: Some(1350.0),
                duration: Some(1440.0),
                position_ms: None,
                duration_ms: None,
                completed: None,
            })
            .await
            .unwrap();
        assert!(!dup.scrobbled);
        assert_eq!(mgr.history().await.len(), 1);

        // Finish ep 2 -> auto-promotes to COMPLETED and sets completed_at
        let scrobble2 = mgr
            .scrobble_progress(LibraryProgressRequest {
                anilist_id: 100,
                mal_id: Some(200),
                title: "Frieren".to_string(),
                poster: "poster.jpg".to_string(),
                banner: None,
                total_episodes: Some(2),
                source_id: Some("animefire".to_string()),
                source_episode: None,
                episode_number: 2.0,
                episode_title: None,
                current_time: Some(1350.0),
                duration: Some(1440.0),
                position_ms: None,
                duration_ms: None,
                completed: None,
            })
            .await
            .unwrap();
        assert!(scrobble2.scrobbled);
        assert_eq!(scrobble2.progress, 2);
        assert_eq!(scrobble2.status, "COMPLETED");
        assert!(scrobble2.entry.completed_at.is_some());

        // Rewatching ep 1 must NEVER regress progress from 2 back to 1
        let rewatch = mgr
            .scrobble_progress(LibraryProgressRequest {
                anilist_id: 100,
                mal_id: Some(200),
                title: "Frieren".to_string(),
                poster: "poster.jpg".to_string(),
                banner: None,
                total_episodes: Some(2),
                source_id: Some("animefire".to_string()),
                source_episode: None,
                episode_number: 1.0,
                episode_title: None,
                current_time: Some(1350.0),
                duration: Some(1440.0),
                position_ms: None,
                duration_ms: None,
                completed: Some(true),
            })
            .await
            .unwrap();
        assert_eq!(rewatch.progress, 2);
        assert_eq!(rewatch.status, "COMPLETED");
    }

    #[tokio::test]
    async fn continue_watching_never_pushes_to_anilist_before_local_scrobble() {
        let mgr = setup_manager().await;
        let pool = mgr.pool.clone();
        let profile_id = mgr.profile_id().await;
        let now = now_ms();
        sqlx::query(
            "INSERT OR IGNORE INTO profiles (id, name, created_at, updated_at) VALUES (?, 'Principal', ?, ?)",
        )
        .bind(&profile_id)
        .bind(now)
        .bind(now)
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            r#"
            INSERT INTO profile_anilist_sync (
                profile_id, anilist_username, anilist_user_id, access_token,
                sync_direction, conflict_policy, enabled, interval_hours, merge_mode,
                last_status, updated_at
            )
            VALUES (?, 'alice', 42, 'tok_secret', 'both', 'ask', 1, 24, 'merge', 'idle', ?)
            "#,
        )
        .bind(&profile_id)
        .bind(now)
        .execute(&pool)
        .await
        .unwrap();

        // 1. Partial progress (Continue Watching at 30%) -> saves locally ONLY, 0 outbox items!
        let partial = mgr
            .scrobble_progress(LibraryProgressRequest {
                anilist_id: 555,
                mal_id: None,
                title: "Dandadan".to_string(),
                poster: "poster.jpg".to_string(),
                banner: None,
                total_episodes: Some(12),
                source_id: None,
                source_episode: None,
                episode_number: 1.0,
                episode_title: None,
                current_time: Some(400.0),
                duration: Some(1440.0),
                position_ms: None,
                duration_ms: None,
                completed: None,
            })
            .await
            .unwrap();
        assert!(!partial.scrobbled);
        assert_eq!(partial.progress, 0);
        assert_eq!(
            anilist_sync::get_sync_status(&pool, &profile_id)
                .await
                .unwrap()
                .pending_push_count,
            0,
            "Continue Watching must NEVER enqueue to AniList outbox before scrobble"
        );

        // 2. Episode completes (>= 85%) -> scrobbles locally FIRST, then enqueues background push!
        let finished = mgr
            .scrobble_progress(LibraryProgressRequest {
                anilist_id: 555,
                mal_id: None,
                title: "Dandadan".to_string(),
                poster: "poster.jpg".to_string(),
                banner: None,
                total_episodes: Some(12),
                source_id: None,
                source_episode: None,
                episode_number: 1.0,
                episode_title: None,
                current_time: Some(1300.0),
                duration: Some(1440.0),
                position_ms: None,
                duration_ms: None,
                completed: None,
            })
            .await
            .unwrap();
        assert!(finished.scrobbled);
        assert_eq!(finished.progress, 1);
        assert_eq!(
            anilist_sync::get_sync_status(&pool, &profile_id)
                .await
                .unwrap()
                .pending_push_count,
            1,
            "Completed episode must enqueue debounced background push after local scrobble"
        );
    }

    #[tokio::test]
    async fn starting_episode_4_marks_prior_3_watched_locally_and_patch_enqueues_dates_and_notes() {
        let mgr = setup_manager().await;
        let pool = mgr.pool.clone();
        let profile_id = mgr.profile_id().await;
        let now = now_ms();
        sqlx::query(
            "INSERT OR IGNORE INTO profiles (id, name, created_at, updated_at) VALUES (?, 'Principal', ?, ?)",
        )
        .bind(&profile_id)
        .bind(now)
        .bind(now)
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            r#"
            INSERT INTO profile_anilist_sync (
                profile_id, anilist_username, anilist_user_id, access_token,
                sync_direction, conflict_policy, enabled, interval_hours, merge_mode,
                last_status, updated_at
            )
            VALUES (?, 'alice', 42, 'tok_secret', 'both', 'ask', 1, 24, 'merge', 'idle', ?)
            "#,
        )
        .bind(&profile_id)
        .bind(now)
        .execute(&pool)
        .await
        .unwrap();

        // Start watching episode 4 (partial 10%) -> eps 1..3 marked watched locally, NO AniList push yet
        let start_ep4 = mgr
            .scrobble_progress(LibraryProgressRequest {
                anilist_id: 777,
                mal_id: None,
                title: "Jujutsu Kaisen".to_string(),
                poster: "poster.jpg".to_string(),
                banner: None,
                total_episodes: Some(24),
                source_id: None,
                source_episode: None,
                episode_number: 4.0,
                episode_title: None,
                current_time: Some(120.0),
                duration: Some(1440.0),
                position_ms: None,
                duration_ms: None,
                completed: None,
            })
            .await
            .unwrap();
        assert!(!start_ep4.scrobbled);
        assert_eq!(start_ep4.progress, 3);
        assert_eq!(start_ep4.entry.episodes_watched, 3);
        assert_eq!(start_ep4.entry.current_episode, 4);
        assert_eq!(
            anilist_sync::get_sync_status(&pool, &profile_id)
                .await
                .unwrap()
                .pending_push_count,
            0
        );

        // Patching notes, started_at and completed_at enqueues outbox with those fields
        let start_ms = 1_704_067_200_000_i64;
        let finish_ms = 1_706_745_600_000_i64;
        let patched = mgr
            .patch_entry(
                777,
                PatchLibraryEntryRequest {
                    notes: Some("Muito bom".to_string()),
                    started_at: Some(Some(start_ms)),
                    completed_at: Some(Some(finish_ms)),
                    ..Default::default()
                },
            )
            .await
            .unwrap()
            .unwrap();
        assert_eq!(patched.notes.as_deref(), Some("Muito bom"));
        assert_eq!(patched.started_at, Some(start_ms));
        assert_eq!(patched.completed_at, Some(finish_ms));

        let payload_raw: String = sqlx::query_scalar(
            "SELECT payload_json FROM profile_anilist_outbox WHERE profile_id = ? AND anilist_id = 777",
        )
        .bind(&profile_id)
        .fetch_one(&pool)
        .await
        .unwrap();
        let payload: OutboxPayload = serde_json::from_str(&payload_raw).unwrap();
        assert_eq!(payload.notes.as_deref(), Some("Muito bom"));
        assert_eq!(payload.started_at, Some(start_ms));
        assert_eq!(payload.completed_at, Some(finish_ms));
    }

    #[tokio::test]
    async fn dismiss_continue_watching_keeps_completed_anime_and_skips_anilist() {
        let mgr = setup_manager().await;
        let pool = mgr.pool.clone();
        let profile_id = mgr.profile_id().await;
        let now = now_ms();

        sqlx::query("INSERT OR IGNORE INTO profiles (id, name, created_at, updated_at) VALUES (?, 'Default', ?, ?)")
            .bind(&profile_id)
            .bind(now)
            .bind(now)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            r#"
            INSERT INTO profile_anilist_sync (
                profile_id, anilist_username, anilist_user_id, access_token,
                sync_direction, conflict_policy, enabled, interval_hours, merge_mode,
                last_status, updated_at
            )
            VALUES (?, 'alice', 42, 'tok_secret', 'both', 'ask', 1, 24, 'merge', 'idle', ?)
            "#,
        )
        .bind(&profile_id)
        .bind(now)
        .execute(&pool)
        .await
        .unwrap();

        // Add a COMPLETED anime (12/12) and clear the initial upsert outbox
        mgr.upsert_anime(UpsertLibraryAnimeRequest {
            anilist_id: 901,
            mal_id: None,
            title: "Mushishi".to_string(),
            poster: "poster.jpg".to_string(),
            banner: None,
            total_episodes: Some(12),
            source_id: None,
            status: Some(LibraryStatus::Completed),
            favorite: Some(true),
            score: Some(9.5),
            episodes_watched: Some(12),
            rewatch_count: None,
            notes: Some("Obra prima".to_string()),
            started_at: None,
            completed_at: None,
        })
        .await
        .unwrap();
        sqlx::query("DELETE FROM profile_anilist_outbox")
            .execute(&pool)
            .await
            .unwrap();

        // Open episode 3 locally (partial playback) -> appears in Continue Watching while still COMPLETED
        mgr.scrobble_progress(LibraryProgressRequest {
            anilist_id: 901,
            mal_id: None,
            title: "Mushishi".to_string(),
            poster: "poster.jpg".to_string(),
            banner: None,
            total_episodes: Some(12),
            source_id: None,
            source_episode: None,
            episode_number: 3.0,
            episode_title: None,
            current_time: Some(240.0),
            duration: Some(1440.0),
            position_ms: None,
            duration_ms: None,
            completed: None,
        })
        .await
        .unwrap();
        assert_eq!(mgr.continue_watching().await.len(), 1);
        assert_eq!(mgr.counts().await.unwrap().continue_watching, 1);

        // Dismiss from local Continue Watching
        assert!(mgr.dismiss_continue_watching(901).await.unwrap());
        assert!(mgr.continue_watching().await.is_empty());
        assert_eq!(mgr.counts().await.unwrap().continue_watching, 0);

        // Anime MUST remain intact in COMPLETED locally
        let kept = mgr.get_anime(901).await.expect("anime must stay in library");
        assert_eq!(kept.status, LibraryStatus::Completed);
        assert_eq!(kept.episodes_watched, 12);
        assert_eq!(kept.last_position_ms, 0);
        assert!(kept.favorite);
        assert_eq!(kept.notes.as_deref(), Some("Obra prima"));

        // AniList outbox MUST stay completely empty (no delete, no upsert)
        let outbox_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM profile_anilist_outbox")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(outbox_count, 0);

        // Playing again brings it back into Continue Watching
        mgr.scrobble_progress(LibraryProgressRequest {
            anilist_id: 901,
            mal_id: None,
            title: "Mushishi".to_string(),
            poster: "poster.jpg".to_string(),
            banner: None,
            total_episodes: Some(12),
            source_id: None,
            source_episode: None,
            episode_number: 4.0,
            episode_title: None,
            current_time: Some(120.0),
            duration: Some(1440.0),
            position_ms: None,
            duration_ms: None,
            completed: None,
        })
        .await
        .unwrap();
        assert_eq!(mgr.continue_watching().await.len(), 1);
    }

    #[tokio::test]
    async fn manual_episode_patch_records_watch_history_and_updates_streak() {
        let mgr = setup_manager().await;
        mgr.upsert_anime(UpsertLibraryAnimeRequest {
            anilist_id: 950,
            mal_id: None,
            title: "Frieren".to_string(),
            poster: "poster.jpg".to_string(),
            banner: None,
            total_episodes: Some(28),
            source_id: None,
            status: Some(LibraryStatus::Watching),
            favorite: None,
            score: None,
            episodes_watched: Some(2),
            rewatch_count: None,
            notes: None,
            started_at: None,
            completed_at: None,
        })
        .await
        .unwrap();

        mgr.patch_entry(
            950,
            PatchLibraryEntryRequest {
                episodes_watched: Some(4),
                ..Default::default()
            },
        )
        .await
        .unwrap();

        let stats = crate::infra::profiles::analytics::compute_profile_stats(&mgr.pool, "default")
            .await
            .unwrap();
        assert_eq!(stats.current_streak_days, 1);
        assert_eq!(stats.longest_streak_days, 1);
        assert_eq!(stats.heatmap.last().unwrap().count, 4);
    }

    #[tokio::test]
    async fn partial_watch_records_activity_and_streak_then_promotes_without_duplication() {
        let mgr = setup_manager().await;
        let partial = mgr
            .scrobble_progress(LibraryProgressRequest {
                anilist_id: 951,
                mal_id: None,
                title: "Apothecary Diaries".to_string(),
                poster: "poster.jpg".to_string(),
                banner: None,
                total_episodes: Some(24),
                source_id: Some("local".to_string()),
                source_episode: None,
                episode_number: 1.0,
                episode_title: Some("Maomao".to_string()),
                current_time: None,
                duration: None,
                position_ms: Some(45_000),
                duration_ms: Some(1_440_000),
                completed: None,
            })
            .await
            .unwrap();
        assert!(!partial.scrobbled);
        assert_eq!(partial.progress, 0);

        let stats_partial =
            crate::infra::profiles::analytics::compute_profile_stats(&mgr.pool, "default")
                .await
                .unwrap();
        assert_eq!(stats_partial.current_streak_days, 1);
        assert_eq!(stats_partial.longest_streak_days, 1);
        assert_eq!(stats_partial.heatmap.last().unwrap().count, 1);

        let completed = mgr
            .scrobble_progress(LibraryProgressRequest {
                anilist_id: 951,
                mal_id: None,
                title: "Apothecary Diaries".to_string(),
                poster: "poster.jpg".to_string(),
                banner: None,
                total_episodes: Some(24),
                source_id: Some("local".to_string()),
                source_episode: None,
                episode_number: 1.0,
                episode_title: Some("Maomao".to_string()),
                current_time: None,
                duration: None,
                position_ms: Some(1_260_000),
                duration_ms: Some(1_440_000),
                completed: None,
            })
            .await
            .unwrap();
        assert!(completed.scrobbled);
        assert_eq!(completed.progress, 1);

        let stats_completed =
            crate::infra::profiles::analytics::compute_profile_stats(&mgr.pool, "default")
                .await
                .unwrap();
        assert_eq!(stats_completed.current_streak_days, 1);
        assert_eq!(stats_completed.heatmap.last().unwrap().count, 1);
    }
}
