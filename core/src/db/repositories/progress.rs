use anyhow::Result;
use sqlx::{QueryBuilder, Sqlite, SqlitePool, Transaction};
use std::time::Instant;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct WatchHistoryRow {
    pub id: i64,
    pub profile_id: String,
    pub entry_id: i64,
    pub episode: i64,
    pub episode_title: Option<String>,
    pub position_ms: i64,
    pub duration_ms: i64,
    pub completed: i64,
    pub watched_at: i64,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct LibraryHistoryRow {
    pub id: i64,
    pub entry_id: i64,
    pub anilist_id: Option<i64>,
    pub mal_id: Option<i64>,
    pub title: String,
    pub cover_url: String,
    pub banner_url: Option<String>,
    pub source_id: Option<String>,
    pub source_episode: Option<String>,
    pub episode: i64,
    pub episode_title: Option<String>,
    pub position_ms: i64,
    pub duration_ms: i64,
    pub completed: i64,
    pub watched_at: i64,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct WatchedEpisodeRow {
    pub anilist_id: i64,
    pub episode_number: f64,
}

pub const DEDUPE_WINDOW_MS: i64 = 30 * 60 * 1000;
const SESSION_PROMOTE_WINDOW_MS: i64 = 12 * 60 * 60 * 1000;

/// Append a completed history row, promoting an in-progress row for the same
/// `(entry_id, episode)` if one was logged recently, or deduplicating if a
/// completed row already exists within the last 30 minutes.
/// Returns `Ok(true)` if a new completion was recorded.
pub async fn append_completed_history_tx(
    tx: &mut Transaction<'_, Sqlite>,
    profile_id: &str,
    entry_id: i64,
    episode: i64,
    episode_title: Option<&str>,
    position_ms: i64,
    duration_ms: i64,
    watched_at: i64,
) -> Result<bool> {
    let cutoff = watched_at.saturating_sub(DEDUPE_WINDOW_MS);
    let existing_completed: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM watch_history
         WHERE profile_id = ? AND entry_id = ? AND episode = ? AND completed = 1 AND watched_at >= ?
         LIMIT 1",
    )
    .bind(profile_id)
    .bind(entry_id)
    .bind(episode)
    .bind(cutoff)
    .fetch_optional(&mut **tx)
    .await?;

    if existing_completed.is_some() {
        return Ok(false);
    }

    let promote_cutoff = watched_at.saturating_sub(SESSION_PROMOTE_WINDOW_MS);
    let existing_partial: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM watch_history
         WHERE profile_id = ? AND entry_id = ? AND episode = ? AND completed = 0 AND watched_at >= ?
         ORDER BY watched_at DESC
         LIMIT 1",
    )
    .bind(profile_id)
    .bind(entry_id)
    .bind(episode)
    .bind(promote_cutoff)
    .fetch_optional(&mut **tx)
    .await?;

    if let Some(row_id) = existing_partial {
        sqlx::query(
            "UPDATE watch_history
             SET completed = 1,
                 episode_title = COALESCE(?, episode_title),
                 position_ms = ?,
                 duration_ms = CASE WHEN ? > 0 THEN ? ELSE duration_ms END,
                 watched_at = ?
             WHERE id = ?",
        )
        .bind(episode_title)
        .bind(position_ms)
        .bind(duration_ms)
        .bind(duration_ms)
        .bind(watched_at)
        .bind(row_id)
        .execute(&mut **tx)
        .await?;
        return Ok(true);
    }

    sqlx::query(
        "INSERT INTO watch_history
         (profile_id, entry_id, episode, episode_title, position_ms, duration_ms, completed, watched_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)",
    )
    .bind(profile_id)
    .bind(entry_id)
    .bind(episode)
    .bind(episode_title)
    .bind(position_ms)
    .bind(duration_ms)
    .bind(watched_at)
    .execute(&mut **tx)
    .await?;

    Ok(true)
}

/// Records or updates an in-progress (`completed = 0`) watch activity row for the
/// current session so profile Activity Heatmap, Timeline, and Streaks immediately
/// reflect real watching even before the 85% scrobble threshold is reached.
/// Deduplicated per `(profile_id, entry_id, episode)` within the last 12 hours, and
/// upgraded in-place to `completed = 1` when `append_completed_history_tx` runs.
pub async fn upsert_active_watch_history_tx(
    tx: &mut Transaction<'_, Sqlite>,
    profile_id: &str,
    entry_id: i64,
    episode: i64,
    episode_title: Option<&str>,
    position_ms: i64,
    duration_ms: i64,
    watched_at: i64,
) -> Result<()> {
    let cutoff = watched_at.saturating_sub(SESSION_PROMOTE_WINDOW_MS);
    let existing: Option<(i64, i64)> = sqlx::query_as(
        "SELECT id, completed FROM watch_history
         WHERE profile_id = ? AND entry_id = ? AND episode = ? AND watched_at >= ?
         ORDER BY watched_at DESC
         LIMIT 1",
    )
    .bind(profile_id)
    .bind(entry_id)
    .bind(episode)
    .bind(cutoff)
    .fetch_optional(&mut **tx)
    .await?;

    match existing {
        Some((_, 1)) => {
            // Already marked completed in this window; never downgrade or duplicate.
            Ok(())
        }
        Some((row_id, _)) => {
            sqlx::query(
                "UPDATE watch_history
                 SET episode_title = COALESCE(?, episode_title),
                     position_ms = MAX(position_ms, ?),
                     duration_ms = CASE WHEN ? > 0 THEN ? ELSE duration_ms END,
                     watched_at = ?
                 WHERE id = ?",
            )
            .bind(episode_title)
            .bind(position_ms)
            .bind(duration_ms)
            .bind(duration_ms)
            .bind(watched_at)
            .bind(row_id)
            .execute(&mut **tx)
            .await?;
            Ok(())
        }
        None => {
            sqlx::query(
                "INSERT INTO watch_history
                 (profile_id, entry_id, episode, episode_title, position_ms, duration_ms, completed, watched_at)
                 VALUES (?, ?, ?, ?, ?, ?, 0, ?)",
            )
            .bind(profile_id)
            .bind(entry_id)
            .bind(episode)
            .bind(episode_title)
            .bind(position_ms)
            .bind(duration_ms)
            .bind(watched_at)
            .execute(&mut **tx)
            .await?;
            Ok(())
        }
    }
}

pub async fn insert_raw_history_tx(
    tx: &mut Transaction<'_, Sqlite>,
    profile_id: &str,
    entry_id: i64,
    episode: i64,
    episode_title: Option<&str>,
    position_ms: i64,
    duration_ms: i64,
    completed: bool,
    watched_at: i64,
) -> Result<()> {
    sqlx::query(
        "INSERT INTO watch_history
         (profile_id, entry_id, episode, episode_title, position_ms, duration_ms, completed, watched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(profile_id)
    .bind(entry_id)
    .bind(episode)
    .bind(episode_title)
    .bind(position_ms)
    .bind(duration_ms)
    .bind(if completed { 1_i64 } else { 0_i64 })
    .bind(watched_at)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

pub async fn get_watched_episode_pairs(
    pool: &SqlitePool,
    profile_id: &str,
    pairs: &[(i64, f64)],
) -> Result<Vec<WatchedEpisodeRow>> {
    if pairs.is_empty() {
        return Ok(Vec::new());
    }
    let mut anilist_ids = pairs.iter().map(|(id, _)| *id).collect::<Vec<_>>();
    anilist_ids.sort_unstable();
    anilist_ids.dedup();
    if anilist_ids.is_empty() {
        return Ok(Vec::new());
    }
    let started = Instant::now();
    let mut query = QueryBuilder::<Sqlite>::new(
        "SELECT DISTINCT l.anilist_id AS anilist_id, CAST(h.episode AS REAL) AS episode_number
         FROM watch_history h
         INNER JOIN library_entries l ON l.id = h.entry_id
         WHERE h.profile_id = ",
    );
    query
        .push_bind(profile_id)
        .push(" AND h.completed = 1 AND l.anilist_id IN (");
    let mut separated = query.separated(", ");
    for anilist_id in anilist_ids {
        separated.push_bind(anilist_id);
    }
    separated.push_unseparated(")");
    let rows = query
        .build_query_as::<WatchedEpisodeRow>()
        .fetch_all(pool)
        .await;
    record_query(started, false);
    Ok(rows?)
}

pub async fn get_library_history_page_after(
    pool: &SqlitePool,
    profile_id: &str,
    cursor: Option<(i64, i64)>,
    limit: i64,
    search: &str,
) -> Result<Vec<LibraryHistoryRow>> {
    let started = Instant::now();
    let pattern = escaped_like_pattern(search);
    let rows = if let Some((watched_at, id)) = cursor {
        sqlx::query_as::<_, LibraryHistoryRow>(
            "SELECT h.id, h.entry_id, l.anilist_id, l.mal_id, l.title,
                    COALESCE(l.cover_url, '') AS cover_url, l.banner_url, l.source_id,
                    l.source_episode, h.episode, h.episode_title, h.position_ms,
                    h.duration_ms, h.completed, h.watched_at
             FROM watch_history h
             INNER JOIN library_entries l ON l.id = h.entry_id
             WHERE h.profile_id = ?
               AND (? = '' OR l.title LIKE ? ESCAPE '\\' COLLATE NOCASE)
               AND (h.watched_at < ? OR (h.watched_at = ? AND h.id < ?))
             ORDER BY h.watched_at DESC, h.id DESC LIMIT ?",
        )
        .bind(profile_id)
        .bind(search.trim())
        .bind(pattern)
        .bind(watched_at)
        .bind(watched_at)
        .bind(id)
        .bind(limit)
        .fetch_all(pool)
        .await
    } else {
        sqlx::query_as::<_, LibraryHistoryRow>(
            "SELECT h.id, h.entry_id, l.anilist_id, l.mal_id, l.title,
                    COALESCE(l.cover_url, '') AS cover_url, l.banner_url, l.source_id,
                    l.source_episode, h.episode, h.episode_title, h.position_ms,
                    h.duration_ms, h.completed, h.watched_at
             FROM watch_history h
             INNER JOIN library_entries l ON l.id = h.entry_id
             WHERE h.profile_id = ?
               AND (? = '' OR l.title LIKE ? ESCAPE '\\' COLLATE NOCASE)
             ORDER BY h.watched_at DESC, h.id DESC LIMIT ?",
        )
        .bind(profile_id)
        .bind(search.trim())
        .bind(pattern)
        .bind(limit)
        .fetch_all(pool)
        .await
    };
    record_query(started, false);
    Ok(rows?)
}

pub async fn get_all_history_for_profile(
    pool: &SqlitePool,
    profile_id: &str,
) -> Result<Vec<LibraryHistoryRow>> {
    let started = Instant::now();
    let rows = sqlx::query_as::<_, LibraryHistoryRow>(
        "SELECT h.id, h.entry_id, l.anilist_id, l.mal_id, l.title,
                COALESCE(l.cover_url, '') AS cover_url, l.banner_url, l.source_id,
                l.source_episode, h.episode, h.episode_title, h.position_ms,
                h.duration_ms, h.completed, h.watched_at
         FROM watch_history h
         INNER JOIN library_entries l ON l.id = h.entry_id
         WHERE h.profile_id = ?
         ORDER BY h.watched_at DESC, h.id DESC",
    )
    .bind(profile_id)
    .fetch_all(pool)
    .await;
    record_query(started, false);
    Ok(rows?)
}

pub async fn count_library_history(
    pool: &SqlitePool,
    profile_id: &str,
    search: &str,
) -> Result<i64> {
    let started = Instant::now();
    let pattern = escaped_like_pattern(search);
    let count = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*)
         FROM watch_history h
         INNER JOIN library_entries l ON l.id = h.entry_id
         WHERE h.profile_id = ?
           AND (? = '' OR l.title LIKE ? ESCAPE '\\' COLLATE NOCASE)",
    )
    .bind(profile_id)
    .bind(search.trim())
    .bind(pattern)
    .fetch_one(pool)
    .await;
    record_query(started, false);
    Ok(count?)
}

pub async fn delete_history_item(
    pool: &SqlitePool,
    profile_id: &str,
    history_id: i64,
) -> Result<bool> {
    let started = Instant::now();
    let result = sqlx::query("DELETE FROM watch_history WHERE profile_id = ? AND id = ?")
        .bind(profile_id)
        .bind(history_id)
        .execute(pool)
        .await;
    record_query(started, true);
    Ok(result?.rows_affected() > 0)
}

fn escaped_like_pattern(search: &str) -> String {
    let escaped = search
        .trim()
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped}%")
}

fn record_query(started: Instant, write: bool) {
    let duration_ms = started.elapsed().as_millis() as u64;
    crate::observability::manager().record_database(write, duration_ms, duration_ms >= 50);
}

#[cfg(test)]
mod tests {
    use sqlx::{sqlite::SqliteConnectOptions, sqlite::SqlitePoolOptions, Row};

    use super::*;

    #[tokio::test]
    async fn history_page_joins_and_uses_index() {
        let options = SqliteConnectOptions::new()
            .filename(":memory:")
            .foreign_keys(true);
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(options)
            .await
            .unwrap();
        sqlx::raw_sql(include_str!("../../../migrations/001_initial_schema.sql"))
            .execute(&pool)
            .await
            .unwrap();
        sqlx::raw_sql(include_str!("../../../migrations/006_library_v2.sql"))
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('profile', 'Test', 1, 1)",
        )
        .execute(&pool)
        .await
        .unwrap();

        for index in 1..=3_i64 {
            let entry_id: i64 = sqlx::query_scalar(
                "INSERT INTO library_entries
                 (profile_id, anilist_id, title, cover_url, status, added_at, updated_at)
                 VALUES ('profile', ?, ?, ?, 'WATCHING', ?, ?)
                 RETURNING id",
            )
            .bind(index)
            .bind(format!("Anime {index}"))
            .bind(format!("poster-{index}"))
            .bind(index * 100)
            .bind(index * 100)
            .fetch_one(&pool)
            .await
            .unwrap();

            sqlx::query(
                "INSERT INTO watch_history
                 (profile_id, entry_id, episode, position_ms, duration_ms, completed, watched_at)
                 VALUES ('profile', ?, 1, 10000, 100000, 1, ?)",
            )
            .bind(entry_id)
            .bind(index * 100)
            .execute(&pool)
            .await
            .unwrap();
        }

        assert_eq!(count_library_history(&pool, "profile", "Anime").await.unwrap(), 3);

        let watched = get_watched_episode_pairs(&pool, "profile", &[(1, 1.0), (2, 2.0), (3, 1.0)])
            .await
            .unwrap();
        assert_eq!(watched.len(), 3);

        let cursor_first = get_library_history_page_after(&pool, "profile", None, 2, "")
            .await
            .unwrap();
        let last = cursor_first.last().unwrap();
        let cursor_second = get_library_history_page_after(
            &pool,
            "profile",
            Some((last.watched_at, last.id)),
            2,
            "",
        )
        .await
        .unwrap();
        assert_eq!(cursor_first.len(), 2);
        assert_eq!(cursor_second.len(), 1);
        assert!(cursor_first
            .iter()
            .all(|a| cursor_second.iter().all(|b| a.id != b.id)));

        let plan = sqlx::query(
            "EXPLAIN QUERY PLAN
             SELECT id FROM watch_history
             WHERE profile_id = 'profile'
               AND (watched_at < 300 OR (watched_at = 300 AND id < 3))
             ORDER BY watched_at DESC, id DESC LIMIT 50",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        let details = plan
            .iter()
            .filter_map(|row| row.try_get::<String, _>("detail").ok())
            .collect::<Vec<_>>()
            .join(" ");
        assert!(details.contains("idx_watch_history_profile_watched"));
    }
}
