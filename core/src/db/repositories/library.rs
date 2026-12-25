use anyhow::Result;
use sqlx::{QueryBuilder, Sqlite, SqlitePool, Transaction};
use std::time::Instant;

pub const LIBRARY_ENTRY_COLUMNS: &str = "id, profile_id, anilist_id, mal_id, title, cover_url, banner_url, source_id, status, progress, total_episodes, score, is_favorite, rewatch_count, notes, current_episode, episode_title, source_episode, last_position_ms, duration_ms, started_at, completed_at, added_at, updated_at";

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct LibraryEntryRow {
    pub id: i64,
    pub profile_id: String,
    pub anilist_id: Option<i64>,
    pub mal_id: Option<i64>,
    pub title: String,
    pub cover_url: Option<String>,
    pub banner_url: Option<String>,
    pub source_id: Option<String>,
    pub status: String,
    pub progress: i64,
    pub total_episodes: Option<i64>,
    pub score: f64,
    pub is_favorite: i64,
    pub rewatch_count: i64,
    pub notes: Option<String>,
    pub current_episode: i64,
    pub episode_title: Option<String>,
    pub source_episode: Option<String>,
    pub last_position_ms: i64,
    pub duration_ms: i64,
    pub started_at: Option<i64>,
    pub completed_at: Option<i64>,
    pub added_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LibraryPageKind {
    Continue,
    Watching,
    Planned,
    Completed,
    Paused,
    Dropped,
    Favorites,
    All,
}

impl LibraryPageKind {
    pub fn predicate(self) -> &'static str {
        match self {
            Self::Continue => "(continue_dismissed = 0 AND (status = 'WATCHING' OR last_position_ms > 0))",
            Self::Watching => "status = 'WATCHING'",
            Self::Planned => "status = 'PLANNING'",
            Self::Completed => "status = 'COMPLETED'",
            Self::Paused => "status = 'PAUSED'",
            Self::Dropped => "status = 'DROPPED'",
            Self::Favorites => "is_favorite = 1",
            Self::All => "1 = 1",
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum LibrarySort {
    #[default]
    Recent,
    Score,
    Title,
    Progress,
}

impl LibrarySort {
    pub fn parse(raw: Option<&str>) -> Self {
        match raw.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
            Some("score") | Some("nota") => Self::Score,
            Some("title") | Some("az") => Self::Title,
            Some("progress") | Some("progresso") => Self::Progress,
            _ => Self::Recent,
        }
    }

    fn order_by(self) -> &'static str {
        match self {
            Self::Recent => "updated_at DESC, id DESC",
            Self::Score => "score DESC, updated_at DESC, id DESC",
            Self::Title => "title COLLATE NOCASE ASC, id ASC",
            Self::Progress => "progress DESC, updated_at DESC, id DESC",
        }
    }
}

#[derive(Debug, Clone, Default, sqlx::FromRow)]
pub struct LibraryAggregateRow {
    pub total_anime: i64,
    pub total_episodes: i64,
    pub score_sum: f64,
    pub scored_count: i64,
    pub continue_watching: i64,
    pub watching: i64,
    pub planned: i64,
    pub completed: i64,
    pub paused: i64,
    pub dropped: i64,
    pub favorites: i64,
}

pub async fn get_by_profile(pool: &SqlitePool, profile_id: &str) -> Result<Vec<LibraryEntryRow>> {
    let started = Instant::now();
    let sql = format!(
        "SELECT {LIBRARY_ENTRY_COLUMNS} FROM library_entries
         WHERE profile_id = ? ORDER BY updated_at DESC, id DESC"
    );
    let rows = sqlx::query_as::<_, LibraryEntryRow>(&sql)
        .bind(profile_id)
        .fetch_all(pool)
        .await;
    record_query(started, false);
    Ok(rows?)
}

pub async fn get_by_anilist_ids(
    pool: &SqlitePool,
    profile_id: &str,
    anilist_ids: &[i64],
) -> Result<Vec<LibraryEntryRow>> {
    if anilist_ids.is_empty() {
        return Ok(Vec::new());
    }
    let started = Instant::now();
    let mut query = QueryBuilder::<Sqlite>::new(format!(
        "SELECT {LIBRARY_ENTRY_COLUMNS} FROM library_entries WHERE profile_id = "
    ));
    query.push_bind(profile_id).push(" AND anilist_id IN (");
    let mut separated = query.separated(", ");
    for id in anilist_ids {
        separated.push_bind(id);
    }
    separated.push_unseparated(") ORDER BY updated_at DESC, id DESC");
    let rows = query
        .build_query_as::<LibraryEntryRow>()
        .fetch_all(pool)
        .await;
    record_query(started, false);
    Ok(rows?)
}

pub async fn get_by_status(
    pool: &SqlitePool,
    profile_id: &str,
    status: &str,
) -> Result<Vec<LibraryEntryRow>> {
    let started = Instant::now();
    let sql = format!(
        "SELECT {LIBRARY_ENTRY_COLUMNS} FROM library_entries
         WHERE profile_id = ? AND status = ? ORDER BY updated_at DESC, id DESC"
    );
    let rows = sqlx::query_as::<_, LibraryEntryRow>(&sql)
        .bind(profile_id)
        .bind(status)
        .fetch_all(pool)
        .await;
    record_query(started, false);
    Ok(rows?)
}

pub async fn get_favorites(pool: &SqlitePool, profile_id: &str) -> Result<Vec<LibraryEntryRow>> {
    let started = Instant::now();
    let sql = format!(
        "SELECT {LIBRARY_ENTRY_COLUMNS} FROM library_entries
         WHERE profile_id = ? AND is_favorite = 1 ORDER BY updated_at DESC, id DESC"
    );
    let rows = sqlx::query_as::<_, LibraryEntryRow>(&sql)
        .bind(profile_id)
        .fetch_all(pool)
        .await;
    record_query(started, false);
    Ok(rows?)
}

pub async fn get_continue_watching(
    pool: &SqlitePool,
    profile_id: &str,
) -> Result<Vec<LibraryEntryRow>> {
    let started = Instant::now();
    let sql = format!(
        "SELECT {LIBRARY_ENTRY_COLUMNS} FROM library_entries
         WHERE profile_id = ?
           AND continue_dismissed = 0
           AND (status = 'WATCHING' OR last_position_ms > 0)
         ORDER BY updated_at DESC, id DESC"
    );
    let rows = sqlx::query_as::<_, LibraryEntryRow>(&sql)
        .bind(profile_id)
        .fetch_all(pool)
        .await;
    record_query(started, false);
    Ok(rows?)
}

pub async fn get_item(
    pool: &SqlitePool,
    profile_id: &str,
    anilist_id: i64,
) -> Result<Option<LibraryEntryRow>> {
    let started = Instant::now();
    let sql = format!(
        "SELECT {LIBRARY_ENTRY_COLUMNS} FROM library_entries
         WHERE profile_id = ? AND anilist_id = ?"
    );
    let row = sqlx::query_as::<_, LibraryEntryRow>(&sql)
        .bind(profile_id)
        .bind(anilist_id)
        .fetch_optional(pool)
        .await;
    record_query(started, false);
    Ok(row?)
}

pub async fn get_item_by_anilist_or_id(
    pool: &SqlitePool,
    profile_id: &str,
    id: i64,
) -> Result<Option<LibraryEntryRow>> {
    let started = Instant::now();
    let sql = format!(
        "SELECT {LIBRARY_ENTRY_COLUMNS} FROM library_entries
         WHERE profile_id = ? AND (anilist_id = ? OR id = ?)
         ORDER BY CASE WHEN anilist_id = ? THEN 0 ELSE 1 END
         LIMIT 1"
    );
    let row = sqlx::query_as::<_, LibraryEntryRow>(&sql)
        .bind(profile_id)
        .bind(id)
        .bind(id)
        .bind(id)
        .fetch_optional(pool)
        .await;
    record_query(started, false);
    Ok(row?)
}

pub async fn find_existing_tx(
    tx: &mut Transaction<'_, Sqlite>,
    profile_id: &str,
    anilist_id: Option<i64>,
    mal_id: Option<i64>,
) -> Result<Option<LibraryEntryRow>> {
    if let Some(aid) = anilist_id.filter(|&v| v > 0) {
        let sql = format!(
            "SELECT {LIBRARY_ENTRY_COLUMNS} FROM library_entries
             WHERE profile_id = ? AND anilist_id = ?"
        );
        if let Some(row) = sqlx::query_as::<_, LibraryEntryRow>(&sql)
            .bind(profile_id)
            .bind(aid)
            .fetch_optional(&mut **tx)
            .await?
        {
            return Ok(Some(row));
        }
    }
    if let Some(mid) = mal_id.filter(|&v| v > 0) {
        let sql = format!(
            "SELECT {LIBRARY_ENTRY_COLUMNS} FROM library_entries
             WHERE profile_id = ? AND mal_id = ?"
        );
        if let Some(row) = sqlx::query_as::<_, LibraryEntryRow>(&sql)
            .bind(profile_id)
            .bind(mid)
            .fetch_optional(&mut **tx)
            .await?
        {
            return Ok(Some(row));
        }
    }
    Ok(None)
}

pub async fn save_entry_tx(
    tx: &mut Transaction<'_, Sqlite>,
    entry: &LibraryEntryRow,
) -> Result<LibraryEntryRow> {
    if entry.id > 0 {
        let sql = format!(
            "UPDATE library_entries SET
               anilist_id = ?, mal_id = ?, title = ?, cover_url = ?, banner_url = ?, source_id = ?,
               status = ?, progress = ?, total_episodes = ?, score = ?, is_favorite = ?,
               rewatch_count = ?, notes = ?, current_episode = ?, episode_title = ?,
               source_episode = ?, last_position_ms = ?, duration_ms = ?, started_at = ?,
               completed_at = ?, updated_at = ?
             WHERE id = ? AND profile_id = ?
             RETURNING {LIBRARY_ENTRY_COLUMNS}"
        );
        let updated = sqlx::query_as::<_, LibraryEntryRow>(&sql)
            .bind(entry.anilist_id)
            .bind(entry.mal_id)
            .bind(&entry.title)
            .bind(&entry.cover_url)
            .bind(&entry.banner_url)
            .bind(&entry.source_id)
            .bind(&entry.status)
            .bind(entry.progress)
            .bind(entry.total_episodes)
            .bind(entry.score)
            .bind(entry.is_favorite)
            .bind(entry.rewatch_count)
            .bind(&entry.notes)
            .bind(entry.current_episode)
            .bind(&entry.episode_title)
            .bind(&entry.source_episode)
            .bind(entry.last_position_ms)
            .bind(entry.duration_ms)
            .bind(entry.started_at)
            .bind(entry.completed_at)
            .bind(entry.updated_at)
            .bind(entry.id)
            .bind(&entry.profile_id)
            .fetch_one(&mut **tx)
            .await?;
        return Ok(updated);
    }

    let sql = format!(
        "INSERT INTO library_entries
         (profile_id, anilist_id, mal_id, title, cover_url, banner_url, source_id,
          status, progress, total_episodes, score, is_favorite, rewatch_count, notes,
          current_episode, episode_title, source_episode, last_position_ms, duration_ms,
          started_at, completed_at, added_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         RETURNING {LIBRARY_ENTRY_COLUMNS}"
    );
    let inserted = sqlx::query_as::<_, LibraryEntryRow>(&sql)
        .bind(&entry.profile_id)
        .bind(entry.anilist_id)
        .bind(entry.mal_id)
        .bind(&entry.title)
        .bind(&entry.cover_url)
        .bind(&entry.banner_url)
        .bind(&entry.source_id)
        .bind(&entry.status)
        .bind(entry.progress)
        .bind(entry.total_episodes)
        .bind(entry.score)
        .bind(entry.is_favorite)
        .bind(entry.rewatch_count)
        .bind(&entry.notes)
        .bind(entry.current_episode)
        .bind(&entry.episode_title)
        .bind(&entry.source_episode)
        .bind(entry.last_position_ms)
        .bind(entry.duration_ms)
        .bind(entry.started_at)
        .bind(entry.completed_at)
        .bind(entry.added_at)
        .bind(entry.updated_at)
        .fetch_one(&mut **tx)
        .await?;
    Ok(inserted)
}

pub async fn get_page_after(
    pool: &SqlitePool,
    profile_id: &str,
    kind: LibraryPageKind,
    sort: LibrarySort,
    cursor: Option<(i64, i64)>,
    limit: i64,
    search: &str,
) -> Result<Vec<LibraryEntryRow>> {
    let started = Instant::now();
    let pattern = escaped_like_pattern(search);
    let rows = match (sort, cursor) {
        (LibrarySort::Recent, Some((updated_at, entry_id))) => {
            let sql = format!(
                "SELECT {LIBRARY_ENTRY_COLUMNS} FROM library_entries
                 WHERE profile_id = ? AND {}
                   AND (? = '' OR title LIKE ? ESCAPE '\\' COLLATE NOCASE)
                   AND (updated_at < ? OR (updated_at = ? AND id < ?))
                 ORDER BY updated_at DESC, id DESC LIMIT ?",
                kind.predicate()
            );
            sqlx::query_as::<_, LibraryEntryRow>(&sql)
                .bind(profile_id)
                .bind(search.trim())
                .bind(pattern)
                .bind(updated_at)
                .bind(updated_at)
                .bind(entry_id)
                .bind(limit)
                .fetch_all(pool)
                .await
        }
        (LibrarySort::Recent, None) => {
            let sql = format!(
                "SELECT {LIBRARY_ENTRY_COLUMNS} FROM library_entries
                 WHERE profile_id = ? AND {}
                   AND (? = '' OR title LIKE ? ESCAPE '\\' COLLATE NOCASE)
                 ORDER BY updated_at DESC, id DESC LIMIT ?",
                kind.predicate()
            );
            sqlx::query_as::<_, LibraryEntryRow>(&sql)
                .bind(profile_id)
                .bind(search.trim())
                .bind(pattern)
                .bind(limit)
                .fetch_all(pool)
                .await
        }
        (other_sort, maybe_cursor) => {
            let offset = maybe_cursor.map(|(off, _)| off.max(0)).unwrap_or(0);
            let sql = format!(
                "SELECT {LIBRARY_ENTRY_COLUMNS} FROM library_entries
                 WHERE profile_id = ? AND {}
                   AND (? = '' OR title LIKE ? ESCAPE '\\' COLLATE NOCASE)
                 ORDER BY {} LIMIT ? OFFSET ?",
                kind.predicate(),
                other_sort.order_by()
            );
            sqlx::query_as::<_, LibraryEntryRow>(&sql)
                .bind(profile_id)
                .bind(search.trim())
                .bind(pattern)
                .bind(limit)
                .bind(offset)
                .fetch_all(pool)
                .await
        }
    };
    record_query(started, false);
    Ok(rows?)
}

pub async fn count_page(
    pool: &SqlitePool,
    profile_id: &str,
    kind: LibraryPageKind,
    search: &str,
) -> Result<i64> {
    let started = Instant::now();
    let pattern = escaped_like_pattern(search);
    let sql = format!(
        "SELECT COUNT(*) FROM library_entries
         WHERE profile_id = ? AND {} AND (? = '' OR title LIKE ? ESCAPE '\\' COLLATE NOCASE)",
        kind.predicate()
    );
    let count = sqlx::query_scalar::<_, i64>(&sql)
        .bind(profile_id)
        .bind(search.trim())
        .bind(pattern)
        .fetch_one(pool)
        .await;
    record_query(started, false);
    Ok(count?)
}

pub async fn get_aggregates(pool: &SqlitePool, profile_id: &str) -> Result<LibraryAggregateRow> {
    let started = Instant::now();
    let row = sqlx::query_as::<_, LibraryAggregateRow>(
        "SELECT
           COUNT(*) AS total_anime,
           COALESCE(SUM(progress), 0) AS total_episodes,
           COALESCE(SUM(CASE WHEN score > 0.0 THEN score ELSE 0.0 END), 0.0) AS score_sum,
           COALESCE(SUM(CASE WHEN score > 0.0 THEN 1 ELSE 0 END), 0) AS scored_count,
           COALESCE(SUM(CASE WHEN continue_dismissed = 0 AND (status = 'WATCHING' OR last_position_ms > 0) THEN 1 ELSE 0 END), 0) AS continue_watching,
           COALESCE(SUM(CASE WHEN status = 'WATCHING' THEN 1 ELSE 0 END), 0) AS watching,
           COALESCE(SUM(CASE WHEN status = 'PLANNING' THEN 1 ELSE 0 END), 0) AS planned,
           COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END), 0) AS completed,
           COALESCE(SUM(CASE WHEN status = 'PAUSED' THEN 1 ELSE 0 END), 0) AS paused,
           COALESCE(SUM(CASE WHEN status = 'DROPPED' THEN 1 ELSE 0 END), 0) AS dropped,
           COALESCE(SUM(CASE WHEN is_favorite = 1 THEN 1 ELSE 0 END), 0) AS favorites
         FROM library_entries
         WHERE profile_id = ?",
    )
    .bind(profile_id)
    .fetch_one(pool)
    .await;
    record_query(started, false);
    Ok(row?)
}

pub async fn max_updated_at(pool: &SqlitePool, profile_id: &str) -> Result<i64> {
    let max_ts: i64 = sqlx::query_scalar(
        "SELECT COALESCE(MAX(updated_at), 0) FROM library_entries WHERE profile_id = ?",
    )
    .bind(profile_id)
    .fetch_one(pool)
    .await?;
    Ok(max_ts)
}

pub async fn delete_item(pool: &SqlitePool, profile_id: &str, id: i64) -> Result<bool> {
    let started = Instant::now();
    let result = sqlx::query(
        "DELETE FROM library_entries WHERE profile_id = ? AND (anilist_id = ? OR id = ?)",
    )
    .bind(profile_id)
    .bind(id)
    .bind(id)
    .execute(pool)
    .await;
    record_query(started, true);
    let result = result?;
    Ok(result.rows_affected() > 0)
}

pub async fn dismiss_continue_watching(
    pool: &SqlitePool,
    profile_id: &str,
    id: i64,
) -> Result<bool> {
    let started = Instant::now();
    let result = sqlx::query(
        "UPDATE library_entries
         SET last_position_ms = 0, duration_ms = 0, continue_dismissed = 1
         WHERE profile_id = ? AND (anilist_id = ? OR id = ?)",
    )
    .bind(profile_id)
    .bind(id)
    .bind(id)
    .execute(pool)
    .await;
    record_query(started, true);
    let result = result?;
    Ok(result.rows_affected() > 0)
}

pub async fn set_continue_dismissed_tx(
    tx: &mut Transaction<'_, Sqlite>,
    profile_id: &str,
    entry_id: i64,
    dismissed: bool,
) -> Result<()> {
    sqlx::query(
        "UPDATE library_entries SET continue_dismissed = ? WHERE id = ? AND profile_id = ?",
    )
    .bind(if dismissed { 1 } else { 0 })
    .bind(entry_id)
    .bind(profile_id)
    .execute(&mut **tx)
    .await?;
    Ok(())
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

    async fn test_pool() -> SqlitePool {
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
        pool
    }

    #[tokio::test]
    async fn pages_counts_and_aggregates_library_entries_in_sqlite() {
        let pool = test_pool().await;

        for index in 1..=125_i64 {
            sqlx::query(
                "INSERT INTO library_entries
                 (profile_id, anilist_id, mal_id, title, status, progress, score, is_favorite,
                  current_episode, last_position_ms, duration_ms, added_at, updated_at)
                 VALUES ('profile', ?, ?, ?, 'WATCHING', ?, ?, 1, ?, 0, 0, ?, ?)",
            )
            .bind(index)
            .bind(index + 1000)
            .bind(if index == 125 {
                "Score 100%".to_string()
            } else {
                format!("Anime {index}")
            })
            .bind(index % 12)
            .bind((index % 10) as f64)
            .bind(index % 12)
            .bind(index)
            .bind(index)
            .execute(&pool)
            .await
            .unwrap();
        }

        let agg = get_aggregates(&pool, "profile").await.unwrap();
        assert_eq!(agg.total_anime, 125);
        assert_eq!(agg.watching, 125);
        assert_eq!(agg.favorites, 125);

        let percent = get_page_after(
            &pool,
            "profile",
            LibraryPageKind::Favorites,
            LibrarySort::Recent,
            None,
            80,
            "%",
        )
        .await
        .unwrap();
        assert_eq!(percent.len(), 1);
        assert_eq!(percent[0].title, "Score 100%");

        let cursor_first = get_page_after(
            &pool,
            "profile",
            LibraryPageKind::Favorites,
            LibrarySort::Recent,
            None,
            50,
            "",
        )
        .await
        .unwrap();
        let last = cursor_first.last().unwrap();
        let cursor_second = get_page_after(
            &pool,
            "profile",
            LibraryPageKind::Favorites,
            LibrarySort::Recent,
            Some((last.updated_at, last.id)),
            50,
            "",
        )
        .await
        .unwrap();
        assert_eq!(cursor_first.len(), 50);
        assert_eq!(cursor_second.len(), 50);
        assert!(cursor_first
            .iter()
            .all(|a| cursor_second.iter().all(|b| a.id != b.id)));

        let plan = sqlx::query(
            "EXPLAIN QUERY PLAN
             SELECT id FROM library_entries
             WHERE profile_id = 'profile' AND status = 'PLANNING'
               AND (updated_at < 100 OR (updated_at = 100 AND id < 100))
             ORDER BY updated_at DESC, id DESC LIMIT 50",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        let details = plan
            .iter()
            .filter_map(|row| row.try_get::<String, _>("detail").ok())
            .collect::<Vec<_>>()
            .join(" ");
        assert!(details.contains("idx_library_entries_profile_status_updated"));
    }
}
