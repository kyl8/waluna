use anyhow::Result;
use sqlx::{QueryBuilder, Sqlite, SqlitePool};
use std::time::Instant;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct WatchProgressRow {
    pub id: String,
    pub profile_id: String,
    pub anilist_id: i64,
    pub episode_number: f64,
    pub episode_title: Option<String>,
    pub source_episode: Option<String>,
    pub current_time: f64,
    pub duration: Option<f64>,
    pub progress_percent: Option<f64>,
    pub completed: i64,
    pub source_id: Option<String>,
    pub watched_at: i64,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct LibraryHistoryRow {
    pub id: String,
    pub anilist_id: i64,
    pub title: String,
    pub poster: String,
    pub banner: Option<String>,
    pub episode_number: f64,
    pub episode_title: Option<String>,
    pub source_episode: Option<String>,
    pub current_time: f64,
    pub duration: Option<f64>,
    pub progress_percent: Option<f64>,
    pub source_id: Option<String>,
    pub watched_at: i64,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct WatchedEpisodeRow {
    pub anilist_id: i64,
    pub episode_number: f64,
}

pub async fn get_watched_episode_pairs(
    pool: &SqlitePool,
    profile_id: &str,
    pairs: &[(i64, f64)],
) -> Result<Vec<WatchedEpisodeRow>> {
    if pairs.is_empty() {
        return Ok(Vec::new());
    }
    let mut query = QueryBuilder::<Sqlite>::new(
        "SELECT DISTINCT anilist_id, episode_number FROM watch_progress WHERE profile_id = ",
    );
    query.push_bind(profile_id).push(" AND (");
    for (index, (anilist_id, episode_number)) in pairs.iter().enumerate() {
        if index > 0 {
            query.push(" OR ");
        }
        query
            .push("(anilist_id = ")
            .push_bind(anilist_id)
            .push(" AND episode_number = ")
            .push_bind(episode_number)
            .push(")");
    }
    query.push(")");
    Ok(query
        .build_query_as::<WatchedEpisodeRow>()
        .fetch_all(pool)
        .await?)
}

pub async fn upsert_progress(pool: &SqlitePool, p: &WatchProgressRow) -> Result<()> {
    let started = Instant::now();
    let result = sqlx::query(
        "INSERT INTO watch_progress (id, profile_id, anilist_id, episode_number, episode_title, source_episode, current_time, duration, progress_percent, completed, source_id, watched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile_id, anilist_id, episode_number) DO UPDATE SET
           episode_title = excluded.episode_title,
           source_episode = excluded.source_episode,
           current_time = excluded.current_time,
           duration = excluded.duration,
           progress_percent = excluded.progress_percent,
           completed = excluded.completed,
           source_id = excluded.source_id,
           watched_at = excluded.watched_at"
    )
    .bind(&p.id)
    .bind(&p.profile_id)
    .bind(p.anilist_id)
    .bind(p.episode_number)
    .bind(&p.episode_title)
    .bind(&p.source_episode)
    .bind(p.current_time)
    .bind(p.duration)
    .bind(p.progress_percent)
    .bind(p.completed)
    .bind(&p.source_id)
    .bind(p.watched_at)
    .execute(pool)
    .await;
    record_query(started, true);
    result?;
    Ok(())
}

pub async fn get_history(
    pool: &SqlitePool,
    profile_id: &str,
    limit: i64,
) -> Result<Vec<WatchProgressRow>> {
    let rows = sqlx::query_as::<_, WatchProgressRow>(
        "SELECT * FROM watch_progress WHERE profile_id = ? ORDER BY watched_at DESC LIMIT ?",
    )
    .bind(profile_id)
    .bind(limit)
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

pub async fn get_library_history_page(
    pool: &SqlitePool,
    profile_id: &str,
    offset: i64,
    limit: i64,
    search: &str,
) -> Result<Vec<LibraryHistoryRow>> {
    let pattern = escaped_like_pattern(search);
    let rows = sqlx::query_as::<_, LibraryHistoryRow>(
        "SELECT p.id, p.anilist_id, l.title, COALESCE(l.poster, '') AS poster,
                l.banner, p.episode_number, p.episode_title, p.source_episode,
                p.current_time, p.duration, p.progress_percent, p.source_id,
                p.watched_at
         FROM watch_progress p
         INNER JOIN library_items l
           ON l.profile_id = p.profile_id AND l.anilist_id = p.anilist_id
         WHERE p.profile_id = ?
           AND (? = '' OR l.title LIKE ? ESCAPE '\\' COLLATE NOCASE)
         ORDER BY p.watched_at DESC, p.id DESC LIMIT ? OFFSET ?",
    )
    .bind(profile_id)
    .bind(search.trim())
    .bind(pattern)
    .bind(limit)
    .bind(offset)
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

pub async fn get_library_history_page_after(
    pool: &SqlitePool,
    profile_id: &str,
    cursor: Option<(i64, &str)>,
    limit: i64,
    search: &str,
) -> Result<Vec<LibraryHistoryRow>> {
    let started = Instant::now();
    let pattern = escaped_like_pattern(search);
    let rows = if let Some((watched_at, id)) = cursor {
        sqlx::query_as::<_, LibraryHistoryRow>(
            "SELECT p.id, p.anilist_id, l.title, COALESCE(l.poster, '') AS poster,
                    l.banner, p.episode_number, p.episode_title, p.source_episode,
                    p.current_time, p.duration, p.progress_percent, p.source_id,
                    p.watched_at
             FROM watch_progress p
             INNER JOIN library_items l
               ON l.profile_id = p.profile_id AND l.anilist_id = p.anilist_id
             WHERE p.profile_id = ?
               AND (? = '' OR l.title LIKE ? ESCAPE '\\' COLLATE NOCASE)
               AND (p.watched_at < ? OR (p.watched_at = ? AND p.id < ?))
             ORDER BY p.watched_at DESC, p.id DESC LIMIT ?",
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
            "SELECT p.id, p.anilist_id, l.title, COALESCE(l.poster, '') AS poster,
                    l.banner, p.episode_number, p.episode_title, p.source_episode,
                    p.current_time, p.duration, p.progress_percent, p.source_id,
                    p.watched_at
             FROM watch_progress p
             INNER JOIN library_items l
               ON l.profile_id = p.profile_id AND l.anilist_id = p.anilist_id
             WHERE p.profile_id = ?
               AND (? = '' OR l.title LIKE ? ESCAPE '\\' COLLATE NOCASE)
             ORDER BY p.watched_at DESC, p.id DESC LIMIT ?",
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

pub async fn count_library_history(
    pool: &SqlitePool,
    profile_id: &str,
    search: &str,
) -> Result<i64> {
    let started = Instant::now();
    let pattern = escaped_like_pattern(search);
    let count = sqlx::query_scalar::<_, i64>(
        "SELECT COUNT(*)
         FROM watch_progress p
         INNER JOIN library_items l
           ON l.profile_id = p.profile_id AND l.anilist_id = p.anilist_id
         WHERE p.profile_id = ?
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

fn escaped_like_pattern(search: &str) -> String {
    let escaped = search
        .trim()
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped}%")
}

pub async fn get_for_anime(
    pool: &SqlitePool,
    profile_id: &str,
    anilist_id: i64,
) -> Result<Vec<WatchProgressRow>> {
    let rows = sqlx::query_as::<_, WatchProgressRow>(
        "SELECT * FROM watch_progress WHERE profile_id = ? AND anilist_id = ? ORDER BY episode_number ASC",
    )
    .bind(profile_id)
    .bind(anilist_id)
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

pub async fn get_latest_for_anime(
    pool: &SqlitePool,
    profile_id: &str,
    anilist_id: i64,
) -> Result<Option<WatchProgressRow>> {
    let row = sqlx::query_as::<_, WatchProgressRow>(
        "SELECT * FROM watch_progress WHERE profile_id = ? AND anilist_id = ? ORDER BY watched_at DESC LIMIT 1",
    )
    .bind(profile_id)
    .bind(anilist_id)
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

pub async fn delete_for_anime(pool: &SqlitePool, profile_id: &str, anilist_id: i64) -> Result<u64> {
    let started = Instant::now();
    let result = sqlx::query("DELETE FROM watch_progress WHERE profile_id = ? AND anilist_id = ?")
        .bind(profile_id)
        .bind(anilist_id)
        .execute(pool)
        .await;
    record_query(started, true);
    let result = result?;
    Ok(result.rows_affected())
}

fn record_query(started: Instant, write: bool) {
    let duration_ms = started.elapsed().as_millis() as u64;
    crate::observability::manager().record_database(write, duration_ms, duration_ms >= 50);
}

#[cfg(test)]
mod tests {
    use sqlx::{sqlite::SqlitePoolOptions, Row};

    use super::*;

    #[tokio::test]
    async fn history_page_joins_only_render_ready_rows() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::query(
            "CREATE TABLE library_items (
                id TEXT PRIMARY KEY, profile_id TEXT NOT NULL, anilist_id INTEGER NOT NULL,
                title TEXT NOT NULL, poster TEXT, banner TEXT
            )",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "CREATE TABLE watch_progress (
                id TEXT PRIMARY KEY, profile_id TEXT NOT NULL, anilist_id INTEGER NOT NULL,
                episode_number REAL NOT NULL, episode_title TEXT, source_episode TEXT,
                current_time REAL NOT NULL, duration REAL, progress_percent REAL,
                completed INTEGER NOT NULL, source_id TEXT, watched_at INTEGER NOT NULL
            )",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "CREATE INDEX idx_progress_profile_watched_cursor
             ON watch_progress(profile_id, watched_at DESC, id DESC)",
        )
        .execute(&pool)
        .await
        .unwrap();

        for index in 1..=3_i64 {
            sqlx::query("INSERT INTO library_items VALUES (?, 'profile', ?, ?, ?, NULL)")
                .bind(format!("library-{index}"))
                .bind(index)
                .bind(format!("Anime {index}"))
                .bind(format!("poster-{index}"))
                .execute(&pool)
                .await
                .unwrap();
            sqlx::query(
                "INSERT INTO watch_progress VALUES (?, 'profile', ?, 1, NULL, NULL, 10, 100, 10, 0, NULL, ?)",
            )
            .bind(format!("history-{index}"))
            .bind(index)
            .bind(index * 100)
            .execute(&pool)
            .await
            .unwrap();
        }

        let page = get_library_history_page(&pool, "profile", 1, 1, "Anime")
            .await
            .unwrap();
        assert_eq!(
            count_library_history(&pool, "profile", "Anime")
                .await
                .unwrap(),
            3
        );
        assert_eq!(page.len(), 1);
        assert_eq!(page[0].anilist_id, 2);
        assert_eq!(page[0].title, "Anime 2");
        assert_eq!(page[0].poster, "poster-2");

        let watched = get_watched_episode_pairs(&pool, "profile", &[(1, 1.0), (2, 2.0), (3, 1.0)])
            .await
            .unwrap();
        assert_eq!(watched.len(), 2);
        assert!(watched
            .iter()
            .all(|row| row.episode_number == 1.0 && [1, 3].contains(&row.anilist_id)));

        let cursor_first = get_library_history_page_after(&pool, "profile", None, 2, "")
            .await
            .unwrap();
        let last = cursor_first.last().unwrap();
        let cursor_second = get_library_history_page_after(
            &pool,
            "profile",
            Some((last.watched_at, last.id.as_str())),
            2,
            "",
        )
        .await
        .unwrap();
        assert_eq!(cursor_first.len(), 2);
        assert_eq!(cursor_second.len(), 1);
        assert!(cursor_first
            .iter()
            .all(|first| cursor_second.iter().all(|second| first.id != second.id)));

        let plan = sqlx::query(
            "EXPLAIN QUERY PLAN
             SELECT id FROM watch_progress
             WHERE profile_id = 'profile'
               AND (watched_at < 300 OR (watched_at = 300 AND id < 'history-3'))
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
        assert!(details.contains("idx_progress_profile_watched_cursor"));
    }
}
