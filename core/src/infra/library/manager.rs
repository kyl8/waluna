use anyhow::Result;
use sqlx::SqlitePool;

use crate::db::repositories::{library as lib_repo, progress as prog_repo};
use crate::infra::profiles::ProfileManager;

use super::types::{
    LibraryAnime, LibraryHistoryEntry, LibraryPageCursor, LibraryProgress, LibraryProgressRequest,
    LibraryStatus, PatchLibraryAnimeRequest, UpsertLibraryAnimeRequest,
};

fn gen_id() -> String {
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};
    static SEQ: AtomicU64 = AtomicU64::new(0);
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let seq = SEQ.fetch_add(1, Ordering::Relaxed);
    format!("{:x}-{:x}", ts, seq)
}

#[derive(Clone)]
pub struct LibraryManager {
    pool: SqlitePool,
    profiles: ProfileManager,
}

impl LibraryManager {
    pub fn new_with_pool(pool: SqlitePool, profiles: ProfileManager) -> Self {
        Self { pool, profiles }
    }

    pub async fn initialize_or_default(&self) -> Result<()> {
        Ok(())
    }

    async fn profile_id(&self) -> String {
        self.profiles.active_profile_id().await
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

    pub async fn favorites_page(
        &self,
        offset: i64,
        limit: i64,
        search: &str,
    ) -> Result<(Vec<LibraryAnime>, i64)> {
        self.anime_page(lib_repo::LibraryPageKind::Favorites, offset, limit, search)
            .await
    }

    pub async fn counts(&self) -> Result<LibraryCounts> {
        let profile_id = self.profile_id().await;
        let (favorites, planned, history) = tokio::try_join!(
            lib_repo::count_page(
                &self.pool,
                &profile_id,
                lib_repo::LibraryPageKind::Favorites,
                "",
            ),
            lib_repo::count_page(
                &self.pool,
                &profile_id,
                lib_repo::LibraryPageKind::Planned,
                "",
            ),
            prog_repo::count_library_history(&self.pool, &profile_id, ""),
        )?;
        Ok(LibraryCounts {
            favorites,
            planned,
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

    pub async fn planned(&self) -> Vec<LibraryAnime> {
        let profile_id = self.profile_id().await;
        let rows = lib_repo::get_by_status(&self.pool, &profile_id, "planned")
            .await
            .unwrap_or_default();
        rows.into_iter().map(row_to_anime).collect()
    }

    pub async fn planned_page(
        &self,
        offset: i64,
        limit: i64,
        search: &str,
    ) -> Result<(Vec<LibraryAnime>, i64)> {
        self.anime_page(lib_repo::LibraryPageKind::Planned, offset, limit, search)
            .await
    }

    pub async fn favorites_cursor_page(
        &self,
        cursor: Option<&LibraryPageCursor>,
        limit: i64,
        search: &str,
    ) -> Result<(Vec<LibraryAnime>, Option<LibraryPageCursor>, Option<i64>)> {
        self.anime_cursor_page(lib_repo::LibraryPageKind::Favorites, cursor, limit, search)
            .await
    }

    pub async fn planned_cursor_page(
        &self,
        cursor: Option<&LibraryPageCursor>,
        limit: i64,
        search: &str,
    ) -> Result<(Vec<LibraryAnime>, Option<LibraryPageCursor>, Option<i64>)> {
        self.anime_cursor_page(lib_repo::LibraryPageKind::Planned, cursor, limit, search)
            .await
    }

    async fn anime_cursor_page(
        &self,
        kind: lib_repo::LibraryPageKind,
        cursor: Option<&LibraryPageCursor>,
        limit: i64,
        search: &str,
    ) -> Result<(Vec<LibraryAnime>, Option<LibraryPageCursor>, Option<i64>)> {
        let profile_id = self.profile_id().await;
        let parsed_cursor = cursor
            .map(|cursor| {
                cursor
                    .tie_breaker
                    .parse::<i64>()
                    .map(|id| (cursor.sort_value, id))
            })
            .transpose()?;
        let fetch_limit = limit.saturating_add(1);
        let (mut rows, total) = if cursor.is_none() {
            let (rows, total) = tokio::try_join!(
                lib_repo::get_page_after(
                    &self.pool,
                    &profile_id,
                    kind,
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
        let next_cursor = has_more.then(|| {
            let last = rows
                .last()
                .expect("cursor page cannot be empty when has_more");
            LibraryPageCursor {
                sort_value: last.updated_at,
                tie_breaker: last.anilist_id.to_string(),
            }
        });
        Ok((
            rows.into_iter().map(row_to_anime).collect(),
            next_cursor,
            total,
        ))
    }

    async fn anime_page(
        &self,
        kind: lib_repo::LibraryPageKind,
        offset: i64,
        limit: i64,
        search: &str,
    ) -> Result<(Vec<LibraryAnime>, i64)> {
        let profile_id = self.profile_id().await;
        let (rows, total) = tokio::try_join!(
            lib_repo::get_page(&self.pool, &profile_id, kind, offset, limit, search),
            lib_repo::count_page(&self.pool, &profile_id, kind, search),
        )?;
        Ok((rows.into_iter().map(row_to_anime).collect(), total))
    }

    pub async fn history_page(
        &self,
        offset: i64,
        limit: i64,
        search: &str,
    ) -> Result<(Vec<LibraryHistoryEntry>, i64)> {
        let profile_id = self.profile_id().await;
        let (rows, total) = tokio::try_join!(
            prog_repo::get_library_history_page(&self.pool, &profile_id, offset, limit, search,),
            prog_repo::count_library_history(&self.pool, &profile_id, search),
        )?;
        Ok((rows.into_iter().map(history_row_to_entry).collect(), total))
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
        let db_cursor = cursor.map(|cursor| (cursor.sort_value, cursor.tie_breaker.as_str()));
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
        let next_cursor = has_more.then(|| {
            let last = rows
                .last()
                .expect("cursor page cannot be empty when has_more");
            LibraryPageCursor {
                sort_value: last.watched_at,
                tie_breaker: last.id.clone(),
            }
        });
        Ok((
            rows.into_iter().map(history_row_to_entry).collect(),
            next_cursor,
            total,
        ))
    }

    pub async fn get_anime(&self, anilist_id: i32) -> Option<LibraryAnime> {
        let profile_id = self.profile_id().await;
        let row = lib_repo::get_item(&self.pool, &profile_id, anilist_id as i64)
            .await
            .ok()??;
        Some(row_to_anime(row))
    }

    pub async fn upsert_anime(&self, req: UpsertLibraryAnimeRequest) -> Result<LibraryAnime> {
        let profile_id = self.profile_id().await;
        let now = super::types::now_ms();

        let existing = lib_repo::get_item(&self.pool, &profile_id, req.anilist_id as i64).await?;

        let status = req
            .status
            .map(|value| value.to_string_value())
            .or_else(|| existing.as_ref().map(|r| r.status.clone()))
            .unwrap_or_else(|| LibraryStatus::Watching.to_string_value());
        let is_favorite = match req.favorite {
            Some(true) => 1,
            Some(false) => 0,
            None => existing.as_ref().map(|r| r.is_favorite).unwrap_or(0),
        };

        let row = lib_repo::LibraryItemRow {
            id: existing
                .as_ref()
                .map(|r| r.id.clone())
                .unwrap_or_else(gen_id),
            profile_id: profile_id.clone(),
            anilist_id: req.anilist_id as i64,
            title: req.title,
            poster: Some(req.poster),
            banner: req
                .banner
                .or_else(|| existing.as_ref().and_then(|r| r.banner.clone())),
            total_episodes: req
                .total_episodes
                .map(|v| v as i64)
                .or_else(|| existing.as_ref().and_then(|r| r.total_episodes)),
            source_id: req
                .source_id
                .or_else(|| existing.as_ref().and_then(|r| r.source_id.clone())),
            status,
            is_favorite,
            progress_json: existing
                .as_ref()
                .map(|r| r.progress_json.clone())
                .unwrap_or_else(|| "{}".to_string()),
            added_at: existing.as_ref().map(|r| r.added_at).unwrap_or(now),
            updated_at: now,
        };

        lib_repo::upsert_item(&self.pool, &row).await?;
        Ok(row_to_anime(row))
    }

    pub async fn patch_anime(
        &self,
        anilist_id: i32,
        patch: PatchLibraryAnimeRequest,
    ) -> Result<Option<LibraryAnime>> {
        let profile_id = self.profile_id().await;
        let Some(mut row) = lib_repo::get_item(&self.pool, &profile_id, anilist_id as i64).await?
        else {
            return Ok(None);
        };

        let now = super::types::now_ms();
        if let Some(title) = patch.title {
            row.title = title;
        }
        if let Some(poster) = patch.poster {
            row.poster = Some(poster);
        }
        if let Some(banner) = patch.banner {
            row.banner = Some(banner);
        }
        if let Some(total) = patch.total_episodes {
            row.total_episodes = Some(total as i64);
        }
        if let Some(source_id) = patch.source_id {
            row.source_id = Some(source_id);
        }
        if let Some(progress) = patch.progress {
            row.progress_json = serde_json::to_string(&progress).unwrap_or_default();
        }
        if let Some(status) = patch.status {
            row.status = status.to_string_value();
        }
        if let Some(fav) = patch.favorite {
            row.is_favorite = if fav { 1 } else { 0 };
        }
        row.updated_at = now;

        lib_repo::upsert_item(&self.pool, &row).await?;
        Ok(Some(row_to_anime(row)))
    }

    pub async fn delete_anime(&self, anilist_id: i32) -> Result<bool> {
        let profile_id = self.profile_id().await;
        let deleted_item =
            lib_repo::delete_item(&self.pool, &profile_id, anilist_id as i64).await?;
        let deleted_progress =
            prog_repo::delete_for_anime(&self.pool, &profile_id, anilist_id as i64).await?;
        Ok(deleted_item || deleted_progress > 0)
    }

    pub async fn update_progress(&self, req: LibraryProgressRequest) -> Result<LibraryAnime> {
        let profile_id = self.profile_id().await;
        let now = super::types::now_ms();

        let current_time = req.current_time.unwrap_or(0.0);
        let duration = req.duration.unwrap_or(0.0);
        let progress_percent = if duration > 0.0 {
            (current_time / duration * 100.0).min(100.0)
        } else {
            0.0
        };
        let completed = req.completed.unwrap_or(progress_percent >= 90.0);

        // Save watch progress entry
        let progress_row = prog_repo::WatchProgressRow {
            id: gen_id(),
            profile_id: profile_id.clone(),
            anilist_id: req.anilist_id as i64,
            episode_number: req.episode_number,
            episode_title: req.episode_title.clone(),
            source_episode: req.source_episode.clone(),
            current_time,
            duration: Some(duration),
            progress_percent: Some(progress_percent),
            completed: if completed { 1 } else { 0 },
            source_id: req.source_id.clone(),
            watched_at: now,
        };
        prog_repo::upsert_progress(&self.pool, &progress_row).await?;

        // Upsert library item
        let existing = lib_repo::get_item(&self.pool, &profile_id, req.anilist_id as i64).await?;

        let mut progress: LibraryProgress = existing
            .as_ref()
            .and_then(|r| serde_json::from_str(&r.progress_json).ok())
            .unwrap_or_default();

        progress.current_episode = Some(req.episode_number);
        progress.episode_title = req.episode_title;
        progress.source_episode = req.source_episode;
        progress.current_time = Some(current_time);
        progress.duration = Some(duration);
        progress.started = true;
        progress.completed = completed;

        if completed && !progress.watched_episodes.contains(&req.episode_number) {
            progress.watched_episodes.push(req.episode_number);
            progress
                .watched_episodes
                .sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        }

        let status = if completed {
            let total = req.total_episodes.or(existing
                .as_ref()
                .and_then(|r| r.total_episodes.map(|v| v as i32)));
            if let Some(total) = total.filter(|&count| count > 0) {
                if progress.watched_episodes.len() >= total as usize {
                    "completed"
                } else {
                    "watching"
                }
            } else {
                "watching"
            }
        } else {
            match existing.as_ref().map(|r| r.status.as_str()) {
                Some("planned") | None => "watching",
                Some(other) => other,
            }
        };

        let row = lib_repo::LibraryItemRow {
            id: existing
                .as_ref()
                .map(|r| r.id.clone())
                .unwrap_or_else(gen_id),
            profile_id: profile_id.clone(),
            anilist_id: req.anilist_id as i64,
            title: req.title,
            poster: Some(req.poster),
            banner: req
                .banner
                .or_else(|| existing.as_ref().and_then(|r| r.banner.clone())),
            total_episodes: req
                .total_episodes
                .map(|v| v as i64)
                .or(existing.as_ref().and_then(|r| r.total_episodes)),
            source_id: req
                .source_id
                .or(existing.as_ref().and_then(|r| r.source_id.clone())),
            status: status.to_string(),
            is_favorite: existing.as_ref().map(|r| r.is_favorite).unwrap_or(0),
            progress_json: serde_json::to_string(&progress).unwrap_or_else(|_| "{}".to_string()),
            added_at: existing.as_ref().map(|r| r.added_at).unwrap_or(now),
            updated_at: now,
        };

        lib_repo::upsert_item(&self.pool, &row).await?;
        Ok(row_to_anime(row))
    }

    async fn list_anime(&self, profile_id: &str) -> Result<Vec<LibraryAnime>> {
        let rows = lib_repo::get_by_profile(&self.pool, profile_id).await?;
        Ok(rows.into_iter().map(row_to_anime).collect())
    }

    async fn list_history(&self, profile_id: &str, limit: i64) -> Result<Vec<LibraryHistoryEntry>> {
        let rows =
            prog_repo::get_library_history_page(&self.pool, profile_id, 0, limit, "").await?;
        Ok(rows.into_iter().map(history_row_to_entry).collect())
    }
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
    pub favorites: i64,
    pub planned: i64,
    pub history: i64,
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

fn row_to_anime(row: lib_repo::LibraryItemRow) -> LibraryAnime {
    let progress: LibraryProgress = serde_json::from_str(&row.progress_json).unwrap_or_default();
    let status = parse_status(&row.status);

    LibraryAnime {
        anilist_id: row.anilist_id as i32,
        title: row.title,
        poster: row.poster.unwrap_or_default(),
        banner: row.banner,
        total_episodes: row.total_episodes.map(|v| v as i32),
        source_id: row.source_id,
        progress,
        status,
        favorite: row.is_favorite != 0,
        updated_at: row.updated_at,
        created_at: row.added_at,
    }
}

fn history_row_to_entry(row: prog_repo::LibraryHistoryRow) -> LibraryHistoryEntry {
    LibraryHistoryEntry {
        id: row.id,
        anilist_id: row.anilist_id as i32,
        title: row.title,
        poster: row.poster,
        banner: row.banner,
        episode_number: row.episode_number,
        episode_title: row.episode_title,
        source_episode: row.source_episode,
        current_time: row.current_time,
        duration: row.duration.unwrap_or(0.0),
        progress_percent: row.progress_percent.unwrap_or(0.0),
        source_id: row.source_id,
        watched_at: row.watched_at,
    }
}

fn parse_status(s: &str) -> LibraryStatus {
    match s {
        "watching" => LibraryStatus::Watching,
        "planned" => LibraryStatus::Planned,
        "completed" => LibraryStatus::Completed,
        "paused" => LibraryStatus::Paused,
        "dropped" => LibraryStatus::Dropped,
        "favorite" => LibraryStatus::Favorite,
        _ => LibraryStatus::Watching,
    }
}

impl LibraryStatus {
    pub fn to_string_value(&self) -> String {
        match self {
            Self::Watching => "watching",
            Self::Planned => "planned",
            Self::Completed => "completed",
            Self::Paused => "paused",
            Self::Dropped => "dropped",
            Self::Favorite => "favorite",
        }
        .to_string()
    }
}
