use anyhow::Result;
use sqlx::{QueryBuilder, Sqlite, SqlitePool};
use std::time::Instant;

const LIBRARY_ITEM_COLUMNS: &str = "id, profile_id, anilist_id, title, poster, banner, total_episodes, source_id, status, is_favorite, progress_json, added_at, updated_at";

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct LibraryItemRow {
    pub id: String,
    pub profile_id: String,
    pub anilist_id: i64,
    pub title: String,
    pub poster: Option<String>,
    pub banner: Option<String>,
    pub total_episodes: Option<i64>,
    pub source_id: Option<String>,
    pub status: String,
    pub is_favorite: i64,
    pub progress_json: String,
    pub added_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Copy)]
pub enum LibraryPageKind {
    Favorites,
    Planned,
}

impl LibraryPageKind {
    fn predicate(self) -> &'static str {
        match self {
            Self::Favorites => "(is_favorite = 1 OR status = 'favorite')",
            Self::Planned => "status = 'planned'",
        }
    }
}

pub async fn upsert_item(pool: &SqlitePool, item: &LibraryItemRow) -> Result<()> {
    let started = Instant::now();
    let result = sqlx::query(
        "INSERT INTO library_items (id, profile_id, anilist_id, title, poster, banner, total_episodes, source_id, status, is_favorite, progress_json, added_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile_id, anilist_id) DO UPDATE SET
           title = excluded.title,
           poster = excluded.poster,
           banner = excluded.banner,
           total_episodes = excluded.total_episodes,
           source_id = excluded.source_id,
           status = excluded.status,
           is_favorite = excluded.is_favorite,
           progress_json = excluded.progress_json,
           updated_at = excluded.updated_at"
    )
    .bind(&item.id)
    .bind(&item.profile_id)
    .bind(item.anilist_id)
    .bind(&item.title)
    .bind(&item.poster)
    .bind(&item.banner)
    .bind(item.total_episodes)
    .bind(&item.source_id)
    .bind(&item.status)
    .bind(item.is_favorite)
    .bind(&item.progress_json)
    .bind(item.added_at)
    .bind(item.updated_at)
    .execute(pool)
    .await;
    record_query(started, true);
    result?;
    Ok(())
}

pub async fn get_by_profile(pool: &SqlitePool, profile_id: &str) -> Result<Vec<LibraryItemRow>> {
    let rows = sqlx::query_as::<_, LibraryItemRow>(
        "SELECT * FROM library_items WHERE profile_id = ? ORDER BY updated_at DESC",
    )
    .bind(profile_id)
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

pub async fn get_by_anilist_ids(
    pool: &SqlitePool,
    profile_id: &str,
    anilist_ids: &[i64],
) -> Result<Vec<LibraryItemRow>> {
    if anilist_ids.is_empty() {
        return Ok(Vec::new());
    }
    let mut query = QueryBuilder::<Sqlite>::new("SELECT * FROM library_items WHERE profile_id = ");
    query.push_bind(profile_id).push(" AND anilist_id IN (");
    let mut separated = query.separated(", ");
    for id in anilist_ids {
        separated.push_bind(id);
    }
    separated.push_unseparated(") ORDER BY updated_at DESC");
    Ok(query
        .build_query_as::<LibraryItemRow>()
        .fetch_all(pool)
        .await?)
}

pub async fn get_by_status(
    pool: &SqlitePool,
    profile_id: &str,
    status: &str,
) -> Result<Vec<LibraryItemRow>> {
    let rows = sqlx::query_as::<_, LibraryItemRow>(
        "SELECT * FROM library_items WHERE profile_id = ? AND status = ? ORDER BY updated_at DESC",
    )
    .bind(profile_id)
    .bind(status)
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

pub async fn get_favorites(pool: &SqlitePool, profile_id: &str) -> Result<Vec<LibraryItemRow>> {
    let rows = sqlx::query_as::<_, LibraryItemRow>(
        "SELECT * FROM library_items WHERE profile_id = ? AND (is_favorite = 1 OR status = 'favorite') ORDER BY updated_at DESC",
    )
    .bind(profile_id)
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

pub async fn get_page(
    pool: &SqlitePool,
    profile_id: &str,
    kind: LibraryPageKind,
    offset: i64,
    limit: i64,
    search: &str,
) -> Result<Vec<LibraryItemRow>> {
    let pattern = escaped_like_pattern(search);
    let sql = format!(
        "SELECT {LIBRARY_ITEM_COLUMNS} FROM library_items
         WHERE profile_id = ? AND {} AND (? = '' OR title LIKE ? ESCAPE '\\' COLLATE NOCASE)
         ORDER BY updated_at DESC, anilist_id DESC LIMIT ? OFFSET ?",
        kind.predicate()
    );
    let rows = sqlx::query_as::<_, LibraryItemRow>(&sql)
        .bind(profile_id)
        .bind(search.trim())
        .bind(pattern)
        .bind(limit)
        .bind(offset)
        .fetch_all(pool)
        .await?;
    Ok(rows)
}

pub async fn get_page_after(
    pool: &SqlitePool,
    profile_id: &str,
    kind: LibraryPageKind,
    cursor: Option<(i64, i64)>,
    limit: i64,
    search: &str,
) -> Result<Vec<LibraryItemRow>> {
    let started = Instant::now();
    let pattern = escaped_like_pattern(search);
    let rows = if let Some((updated_at, anilist_id)) = cursor {
        let sql = format!(
            "SELECT {LIBRARY_ITEM_COLUMNS} FROM library_items
             WHERE profile_id = ? AND {}
               AND (? = '' OR title LIKE ? ESCAPE '\\' COLLATE NOCASE)
               AND (updated_at < ? OR (updated_at = ? AND anilist_id < ?))
             ORDER BY updated_at DESC, anilist_id DESC LIMIT ?",
            kind.predicate()
        );
        sqlx::query_as::<_, LibraryItemRow>(&sql)
            .bind(profile_id)
            .bind(search.trim())
            .bind(pattern)
            .bind(updated_at)
            .bind(updated_at)
            .bind(anilist_id)
            .bind(limit)
            .fetch_all(pool)
            .await
    } else {
        let sql = format!(
            "SELECT {LIBRARY_ITEM_COLUMNS} FROM library_items
             WHERE profile_id = ? AND {}
               AND (? = '' OR title LIKE ? ESCAPE '\\' COLLATE NOCASE)
             ORDER BY updated_at DESC, anilist_id DESC LIMIT ?",
            kind.predicate()
        );
        sqlx::query_as::<_, LibraryItemRow>(&sql)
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

pub async fn count_page(
    pool: &SqlitePool,
    profile_id: &str,
    kind: LibraryPageKind,
    search: &str,
) -> Result<i64> {
    let started = Instant::now();
    let pattern = escaped_like_pattern(search);
    let sql = format!(
        "SELECT COUNT(*) FROM library_items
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

fn escaped_like_pattern(search: &str) -> String {
    let escaped = search
        .trim()
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped}%")
}

pub async fn get_continue_watching(
    pool: &SqlitePool,
    profile_id: &str,
) -> Result<Vec<LibraryItemRow>> {
    let rows = sqlx::query_as::<_, LibraryItemRow>(
        "SELECT * FROM library_items WHERE profile_id = ? AND status = 'watching' AND json_extract(progress_json, '$.started') = 1 AND json_extract(progress_json, '$.completed') != 1 ORDER BY updated_at DESC",
    )
    .bind(profile_id)
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

pub async fn get_item(
    pool: &SqlitePool,
    profile_id: &str,
    anilist_id: i64,
) -> Result<Option<LibraryItemRow>> {
    let row = sqlx::query_as::<_, LibraryItemRow>(
        "SELECT * FROM library_items WHERE profile_id = ? AND anilist_id = ?",
    )
    .bind(profile_id)
    .bind(anilist_id)
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

pub async fn delete_item(pool: &SqlitePool, profile_id: &str, anilist_id: i64) -> Result<bool> {
    let started = Instant::now();
    let result = sqlx::query("DELETE FROM library_items WHERE profile_id = ? AND anilist_id = ?")
        .bind(profile_id)
        .bind(anilist_id)
        .execute(pool)
        .await;
    record_query(started, true);
    let result = result?;
    Ok(result.rows_affected() > 0)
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
    async fn pages_and_counts_large_library_in_sqlite() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::query(
            "CREATE TABLE library_items (
                id TEXT PRIMARY KEY, profile_id TEXT NOT NULL, anilist_id INTEGER NOT NULL,
                title TEXT NOT NULL, poster TEXT, banner TEXT, total_episodes INTEGER,
                source_id TEXT, status TEXT NOT NULL, is_favorite INTEGER NOT NULL,
                progress_json TEXT NOT NULL, added_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
            )",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "CREATE INDEX idx_library_profile_status_cursor
             ON library_items(profile_id, status, updated_at DESC, anilist_id DESC)",
        )
        .execute(&pool)
        .await
        .unwrap();

        for index in 0..125_i64 {
            sqlx::query(
                "INSERT INTO library_items VALUES (?, 'profile', ?, ?, NULL, NULL, NULL, NULL, 'watching', 1, '{}', ?, ?)",
            )
            .bind(format!("item-{index}"))
            .bind(index)
            .bind(if index == 124 { "Score 100%".to_string() } else { format!("Anime {index}") })
            .bind(index)
            .bind(index)
            .execute(&pool)
            .await
            .unwrap();
        }

        let first = get_page(&pool, "profile", LibraryPageKind::Favorites, 0, 80, "")
            .await
            .unwrap();
        let second = get_page(&pool, "profile", LibraryPageKind::Favorites, 80, 80, "")
            .await
            .unwrap();
        let percent = get_page(&pool, "profile", LibraryPageKind::Favorites, 0, 80, "%")
            .await
            .unwrap();
        let selected = get_by_anilist_ids(&pool, "profile", &[1, 124, 999])
            .await
            .unwrap();

        assert_eq!(
            count_page(&pool, "profile", LibraryPageKind::Favorites, "")
                .await
                .unwrap(),
            125
        );
        assert_eq!(first.len(), 80);
        assert_eq!(second.len(), 45);
        assert_eq!(first[0].anilist_id, 124);
        assert_eq!(percent.len(), 1);
        assert_eq!(percent[0].title, "Score 100%");
        assert_eq!(selected.len(), 2);
        assert!(selected
            .iter()
            .all(|row| [1, 124].contains(&row.anilist_id)));

        let cursor_first =
            get_page_after(&pool, "profile", LibraryPageKind::Favorites, None, 50, "")
                .await
                .unwrap();
        let last = cursor_first.last().unwrap();
        let cursor_second = get_page_after(
            &pool,
            "profile",
            LibraryPageKind::Favorites,
            Some((last.updated_at, last.anilist_id)),
            50,
            "",
        )
        .await
        .unwrap();
        assert_eq!(cursor_first.len(), 50);
        assert_eq!(cursor_second.len(), 50);
        assert!(cursor_first
            .iter()
            .all(|first| cursor_second.iter().all(|second| first.id != second.id)));

        let plan = sqlx::query(
            "EXPLAIN QUERY PLAN
             SELECT id FROM library_items
             WHERE profile_id = 'profile' AND status = 'planned'
               AND (updated_at < 100 OR (updated_at = 100 AND anilist_id < 100))
             ORDER BY updated_at DESC, anilist_id DESC LIMIT 50",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        let details = plan
            .iter()
            .filter_map(|row| row.try_get::<String, _>("detail").ok())
            .collect::<Vec<_>>()
            .join(" ");
        assert!(details.contains("idx_library_profile_status_cursor"));
    }
}
