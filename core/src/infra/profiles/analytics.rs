use std::collections::{BTreeMap, HashMap, HashSet};

use anyhow::{anyhow, Result};
use chrono::{DateTime, Duration, Local, NaiveDate, Timelike, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::SqlitePool;

use super::types::now_ms;

// ============================================================================
// Types: Collections
// ============================================================================

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileCollectionItem {
    pub anime_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover_url: Option<String>,
    pub position: i64,
    pub added_at: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileCollection {
    pub id: String,
    pub profile_id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub items: Vec<ProfileCollectionItem>,
    pub cover_mosaic: Vec<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCollectionRequest {
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCollectionRequest {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub description: Option<Option<String>>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddCollectionItemRequest {
    pub anime_id: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub cover_url: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReorderCollectionItemsRequest {
    pub anime_ids: Vec<String>,
}

// ============================================================================
// Types: Reviews & Timeline
// ============================================================================

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileReview {
    pub profile_id: String,
    pub anime_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover_url: Option<String>,
    pub score: i64,
    pub note: String,
    pub updated_at: i64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertReviewRequest {
    pub score: i64,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub cover_url: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimelineEvent {
    pub id: String,
    pub kind: String,
    pub anime_id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub episode: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub episode_title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub score: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    pub timestamp: i64,
    pub date: String,
}

// ============================================================================
// Types: Stats, Heatmap & Badges
// ============================================================================

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileAnimeHighlight {
    pub anime_id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover_url: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScoreBucket {
    pub score: i64,
    pub count: i64,
    #[serde(default)]
    pub highlights: Vec<ProfileAnimeHighlight>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GenreCount {
    pub genre: String,
    pub count: i64,
    #[serde(default)]
    pub highlights: Vec<ProfileAnimeHighlight>,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeOfDayHighlights {
    pub dawn: Vec<ProfileAnimeHighlight>,
    pub morning: Vec<ProfileAnimeHighlight>,
    pub afternoon: Vec<ProfileAnimeHighlight>,
    pub night: Vec<ProfileAnimeHighlight>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeOfDayDistribution {
    pub dawn: i64,
    pub morning: i64,
    pub afternoon: i64,
    pub night: i64,
    pub favorite_period: String,
    #[serde(default)]
    pub highlights: TimeOfDayHighlights,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HeatmapDay {
    pub date: String,
    pub count: i64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileBadge {
    pub id: String,
    pub name: String,
    pub description: String,
    pub rarity: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anime_ref: Option<String>,
    pub icon: String,
    pub unlocked: bool,
    pub progress: i64,
    pub target: i64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileLevelTitle {
    pub id: String,
    pub layer_code: String,
    pub name: String,
    pub required_level: i64,
    pub unlocked: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileLevelInfo {
    pub level: i64,
    pub xp: i64,
    pub current_level_xp: i64,
    pub next_level_xp: i64,
    pub progress_percent: i64,
    pub title_id: String,
    pub title: String,
    pub layer_code: String,
    pub titles: Vec<ProfileLevelTitle>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileStats {
    pub profile_id: String,
    pub total_watch_minutes: i64,
    pub episodes_watched: i64,
    pub completed_anime_count: i64,
    pub total_anime_count: i64,
    pub mean_score: f64,
    pub current_streak_days: i64,
    pub longest_streak_days: i64,
    pub score_distribution: Vec<ScoreBucket>,
    pub top_genres: Vec<GenreCount>,
    pub time_of_day_distribution: TimeOfDayDistribution,
    pub heatmap: Vec<HeatmapDay>,
    pub badges: Vec<ProfileBadge>,
    pub level: ProfileLevelInfo,
    #[serde(default)]
    pub watched_anime_ids: Vec<i64>,
}

// ============================================================================
// Types: Profile Comparison ("Pra assistir juntos")
// ============================================================================

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedAnimeSummary {
    pub anime_id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub score_a: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub score_b: Option<f64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileComparison {
    pub profile_a: String,
    pub profile_b: String,
    pub affinity_percent: i64,
    pub shared_completed: Vec<SharedAnimeSummary>,
    pub shared_planned: Vec<SharedAnimeSummary>,
    pub shared_genres: Vec<String>,
}

// ============================================================================
// Collections CRUD
// ============================================================================

#[derive(sqlx::FromRow)]
struct CollectionRow {
    id: String,
    profile_id: String,
    name: String,
    description: Option<String>,
    created_at: i64,
    updated_at: i64,
}

#[derive(sqlx::FromRow)]
struct CollectionItemRow {
    collection_id: String,
    anime_id: String,
    title: Option<String>,
    cover_url: Option<String>,
    position: i64,
    added_at: i64,
}

pub async fn list_collections(
    pool: &SqlitePool,
    profile_id: &str,
) -> Result<Vec<ProfileCollection>> {
    let rows = sqlx::query_as::<_, CollectionRow>(
        "SELECT id, profile_id, name, description, created_at, updated_at
         FROM profile_collections
         WHERE profile_id = ?
         ORDER BY updated_at DESC, created_at DESC",
    )
    .bind(profile_id)
    .fetch_all(pool)
    .await?;

    if rows.is_empty() {
        return Ok(Vec::new());
    }

    let item_rows = sqlx::query_as::<_, CollectionItemRow>(
        "SELECT ci.collection_id, ci.anime_id,
                COALESCE(ci.title, le.title) AS title,
                COALESCE(ci.cover_url, le.cover_url) AS cover_url,
                ci.position, ci.added_at
         FROM profile_collection_items ci
         INNER JOIN profile_collections c ON c.id = ci.collection_id
         LEFT JOIN library_entries le
           ON le.profile_id = c.profile_id AND CAST(le.anilist_id AS TEXT) = ci.anime_id
         WHERE c.profile_id = ?
         ORDER BY ci.position ASC, ci.added_at ASC",
    )
    .bind(profile_id)
    .fetch_all(pool)
    .await?;

    let mut items_by_collection: HashMap<String, Vec<ProfileCollectionItem>> = HashMap::new();
    for item in item_rows {
        items_by_collection
            .entry(item.collection_id)
            .or_default()
            .push(ProfileCollectionItem {
                anime_id: item.anime_id,
                title: item.title,
                cover_url: item.cover_url,
                position: item.position,
                added_at: item.added_at,
            });
    }

    Ok(rows
        .into_iter()
        .map(|row| {
            let items = items_by_collection.remove(&row.id).unwrap_or_default();
            let cover_mosaic = items
                .iter()
                .filter_map(|i| i.cover_url.clone())
                .filter(|u| !u.trim().is_empty())
                .take(4)
                .collect();
            ProfileCollection {
                id: row.id,
                profile_id: row.profile_id,
                name: row.name,
                description: row.description,
                created_at: row.created_at,
                updated_at: row.updated_at,
                items,
                cover_mosaic,
            }
        })
        .collect())
}

pub async fn create_collection(
    pool: &SqlitePool,
    profile_id: &str,
    req: CreateCollectionRequest,
) -> Result<ProfileCollection> {
    let name = clean_collection_name(&req.name)?;
    let description = req
        .description
        .map(|d| d.trim().chars().take(240).collect::<String>())
        .filter(|d| !d.is_empty());
    let now = now_ms();
    let id = format!(
        "col-{}-{:04x}",
        now,
        rand::random::<u16>()
    );

    sqlx::query(
        "INSERT INTO profile_collections (id, profile_id, name, description, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(profile_id)
    .bind(&name)
    .bind(&description)
    .bind(now)
    .bind(now)
    .execute(pool)
    .await?;

    Ok(ProfileCollection {
        id,
        profile_id: profile_id.to_string(),
        name,
        description,
        created_at: now,
        updated_at: now,
        items: Vec::new(),
        cover_mosaic: Vec::new(),
    })
}

pub async fn update_collection(
    pool: &SqlitePool,
    profile_id: &str,
    collection_id: &str,
    req: UpdateCollectionRequest,
) -> Result<ProfileCollection> {
    let existing = sqlx::query_as::<_, CollectionRow>(
        "SELECT id, profile_id, name, description, created_at, updated_at
         FROM profile_collections
         WHERE id = ? AND profile_id = ?",
    )
    .bind(collection_id)
    .bind(profile_id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| anyhow!("Coleção '{}' não encontrada", collection_id))?;

    let name = match req.name {
        Some(n) => clean_collection_name(&n)?,
        None => existing.name,
    };
    let description = match req.description {
        Some(opt) => opt
            .map(|d| d.trim().chars().take(240).collect::<String>())
            .filter(|d| !d.is_empty()),
        None => existing.description,
    };
    let now = now_ms();

    sqlx::query(
        "UPDATE profile_collections SET name = ?, description = ?, updated_at = ?
         WHERE id = ? AND profile_id = ?",
    )
    .bind(&name)
    .bind(&description)
    .bind(now)
    .bind(collection_id)
    .bind(profile_id)
    .execute(pool)
    .await?;

    let all = list_collections(pool, profile_id).await?;
    all.into_iter()
        .find(|c| c.id == collection_id)
        .ok_or_else(|| anyhow!("Coleção '{}' não encontrada", collection_id))
}

pub async fn delete_collection(
    pool: &SqlitePool,
    profile_id: &str,
    collection_id: &str,
) -> Result<bool> {
    let res =
        sqlx::query("DELETE FROM profile_collections WHERE id = ? AND profile_id = ?")
            .bind(collection_id)
            .bind(profile_id)
            .execute(pool)
            .await?;
    Ok(res.rows_affected() > 0)
}

pub async fn add_collection_item(
    pool: &SqlitePool,
    profile_id: &str,
    collection_id: &str,
    req: AddCollectionItemRequest,
) -> Result<ProfileCollection> {
    ensure_collection_owned(pool, profile_id, collection_id).await?;
    let anime_id = req.anime_id.trim().to_string();
    if anime_id.is_empty() {
        return Err(anyhow!("animeId obrigatório"));
    }

    let max_pos: i64 = sqlx::query_scalar(
        "SELECT COALESCE(MAX(position), -1) FROM profile_collection_items WHERE collection_id = ?",
    )
    .bind(collection_id)
    .fetch_one(pool)
    .await?;
    let now = now_ms();

    sqlx::query(
        "INSERT INTO profile_collection_items (collection_id, anime_id, title, cover_url, position, added_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(collection_id, anime_id) DO UPDATE SET
           title = COALESCE(excluded.title, profile_collection_items.title),
           cover_url = COALESCE(excluded.cover_url, profile_collection_items.cover_url)",
    )
    .bind(collection_id)
    .bind(&anime_id)
    .bind(req.title.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()))
    .bind(req.cover_url.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()))
    .bind(max_pos + 1)
    .bind(now)
    .execute(pool)
    .await?;

    sqlx::query("UPDATE profile_collections SET updated_at = ? WHERE id = ?")
        .bind(now)
        .bind(collection_id)
        .execute(pool)
        .await?;

    let all = list_collections(pool, profile_id).await?;
    all.into_iter()
        .find(|c| c.id == collection_id)
        .ok_or_else(|| anyhow!("Coleção '{}' não encontrada", collection_id))
}

pub async fn remove_collection_item(
    pool: &SqlitePool,
    profile_id: &str,
    collection_id: &str,
    anime_id: &str,
) -> Result<ProfileCollection> {
    ensure_collection_owned(pool, profile_id, collection_id).await?;
    let now = now_ms();
    sqlx::query(
        "DELETE FROM profile_collection_items WHERE collection_id = ? AND anime_id = ?",
    )
    .bind(collection_id)
    .bind(anime_id)
    .execute(pool)
    .await?;

    sqlx::query("UPDATE profile_collections SET updated_at = ? WHERE id = ?")
        .bind(now)
        .bind(collection_id)
        .execute(pool)
        .await?;

    let all = list_collections(pool, profile_id).await?;
    all.into_iter()
        .find(|c| c.id == collection_id)
        .ok_or_else(|| anyhow!("Coleção '{}' não encontrada", collection_id))
}

pub async fn reorder_collection_items(
    pool: &SqlitePool,
    profile_id: &str,
    collection_id: &str,
    req: ReorderCollectionItemsRequest,
) -> Result<ProfileCollection> {
    ensure_collection_owned(pool, profile_id, collection_id).await?;
    let mut tx = pool.begin().await?;
    for (idx, anime_id) in req.anime_ids.iter().enumerate() {
        sqlx::query(
            "UPDATE profile_collection_items SET position = ? WHERE collection_id = ? AND anime_id = ?",
        )
        .bind(idx as i64)
        .bind(collection_id)
        .bind(anime_id)
        .execute(&mut *tx)
        .await?;
    }
    sqlx::query("UPDATE profile_collections SET updated_at = ? WHERE id = ?")
        .bind(now_ms())
        .bind(collection_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    let all = list_collections(pool, profile_id).await?;
    all.into_iter()
        .find(|c| c.id == collection_id)
        .ok_or_else(|| anyhow!("Coleção '{}' não encontrada", collection_id))
}

async fn ensure_collection_owned(
    pool: &SqlitePool,
    profile_id: &str,
    collection_id: &str,
) -> Result<()> {
    let count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM profile_collections WHERE id = ? AND profile_id = ?",
    )
    .bind(collection_id)
    .bind(profile_id)
    .fetch_one(pool)
    .await?;
    if count == 0 {
        return Err(anyhow!("Coleção '{}' não encontrada", collection_id));
    }
    Ok(())
}

fn clean_collection_name(raw: &str) -> Result<String> {
    let name = raw.trim().to_string();
    if name.is_empty() || name.chars().count() > 48 {
        return Err(anyhow!("Nome da coleção deve ter entre 1 e 48 caracteres"));
    }
    Ok(name)
}

// ============================================================================
// Reviews & Diary Timeline
// ============================================================================

#[derive(sqlx::FromRow)]
struct ReviewRow {
    profile_id: String,
    anime_id: String,
    title: Option<String>,
    cover_url: Option<String>,
    score: i64,
    note: String,
    updated_at: i64,
}

pub async fn list_reviews(pool: &SqlitePool, profile_id: &str) -> Result<Vec<ProfileReview>> {
    let rows = sqlx::query_as::<_, ReviewRow>(
        "SELECT r.profile_id, r.anime_id,
                COALESCE(r.title, le.title) AS title,
                COALESCE(r.cover_url, le.cover_url) AS cover_url,
                r.score, r.note, r.updated_at
         FROM profile_reviews r
         LEFT JOIN library_entries le
           ON le.profile_id = r.profile_id AND CAST(le.anilist_id AS TEXT) = r.anime_id
         WHERE r.profile_id = ?
         ORDER BY r.updated_at DESC",
    )
    .bind(profile_id)
    .fetch_all(pool)
    .await?;

    Ok(rows
        .into_iter()
        .map(|r| ProfileReview {
            profile_id: r.profile_id,
            anime_id: r.anime_id,
            title: r.title,
            cover_url: r.cover_url,
            score: r.score,
            note: r.note,
            updated_at: r.updated_at,
        })
        .collect())
}

pub async fn upsert_review(
    pool: &SqlitePool,
    profile_id: &str,
    anime_id: &str,
    req: UpsertReviewRequest,
) -> Result<ProfileReview> {
    if !(1..=10).contains(&req.score) {
        return Err(anyhow!("A nota deve estar entre 1 e 10"));
    }
    let anime_id = anime_id.trim();
    if anime_id.is_empty() {
        return Err(anyhow!("animeId inválido"));
    }
    let note: String = req.note.trim().chars().take(1000).collect();
    let now = now_ms();

    sqlx::query(
        "INSERT INTO profile_reviews (profile_id, anime_id, title, cover_url, score, note, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(profile_id, anime_id) DO UPDATE SET
           title = COALESCE(excluded.title, profile_reviews.title),
           cover_url = COALESCE(excluded.cover_url, profile_reviews.cover_url),
           score = excluded.score,
           note = excluded.note,
           updated_at = excluded.updated_at",
    )
    .bind(profile_id)
    .bind(anime_id)
    .bind(req.title.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()))
    .bind(req.cover_url.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()))
    .bind(req.score)
    .bind(&note)
    .bind(now)
    .execute(pool)
    .await?;

    // Mirror score/note onto library_entries if present for this profile
    if let Ok(numeric_id) = anime_id.parse::<i64>() {
        let _ = sqlx::query(
            "UPDATE library_entries
             SET score = ?, notes = CASE WHEN ? != '' THEN ? ELSE notes END, updated_at = ?
             WHERE profile_id = ? AND anilist_id = ?",
        )
        .bind(req.score as f64)
        .bind(&note)
        .bind(&note)
        .bind(now)
        .bind(profile_id)
        .bind(numeric_id)
        .execute(pool)
        .await;
    }

    let reviews = list_reviews(pool, profile_id).await?;
    reviews
        .into_iter()
        .find(|r| r.anime_id == anime_id)
        .ok_or_else(|| anyhow!("Falha ao salvar avaliação"))
}

pub async fn delete_review(pool: &SqlitePool, profile_id: &str, anime_id: &str) -> Result<bool> {
    let res =
        sqlx::query("DELETE FROM profile_reviews WHERE profile_id = ? AND anime_id = ?")
            .bind(profile_id)
            .bind(anime_id)
            .execute(pool)
            .await?;
    Ok(res.rows_affected() > 0)
}

#[derive(sqlx::FromRow)]
struct TimelineHistoryRow {
    id: i64,
    anilist_id: Option<i64>,
    entry_id: i64,
    title: String,
    cover_url: Option<String>,
    episode: i64,
    episode_title: Option<String>,
    watched_at: i64,
}

#[derive(sqlx::FromRow)]
struct CompletedEntryRow {
    id: i64,
    anilist_id: Option<i64>,
    title: String,
    cover_url: Option<String>,
    score: f64,
    completed_at: i64,
}

pub async fn get_timeline(
    pool: &SqlitePool,
    profile_id: &str,
    date_filter: Option<&str>,
    limit: usize,
) -> Result<Vec<TimelineEvent>> {
    let mut events = Vec::new();

    let history_rows = sqlx::query_as::<_, TimelineHistoryRow>(
        "SELECT h.id, le.anilist_id, h.entry_id, le.title, le.cover_url,
                h.episode, h.episode_title, h.watched_at
         FROM watch_history h
         INNER JOIN library_entries le ON le.id = h.entry_id
         WHERE h.profile_id = ?
         ORDER BY h.watched_at DESC
         LIMIT 400",
    )
    .bind(profile_id)
    .fetch_all(pool)
    .await?;

    let mut seen_entry_dates: HashSet<(i64, String)> = HashSet::new();
    for row in history_rows {
        let date = ms_to_iso_date(row.watched_at);
        seen_entry_dates.insert((row.entry_id, date.clone()));
        if let Some(target) = date_filter {
            if date != target {
                continue;
            }
        }
        events.push(TimelineEvent {
            id: format!("ep-{}", row.id),
            kind: "episode".to_string(),
            anime_id: row
                .anilist_id
                .map(|v| v.to_string())
                .unwrap_or_else(|| row.entry_id.to_string()),
            title: row.title,
            cover_url: row.cover_url,
            episode: Some(row.episode),
            episode_title: row.episode_title,
            score: None,
            note: None,
            timestamp: row.watched_at,
            date,
        });
    }

    // Backfill active watching sessions recorded in `library_entries` before
    // partial-session watch_history tracking existed (last_position_ms >= 30s).
    #[derive(sqlx::FromRow)]
    struct ActiveWatchEntryRow {
        id: i64,
        anilist_id: Option<i64>,
        title: String,
        cover_url: Option<String>,
        current_episode: i64,
        episode_title: Option<String>,
        updated_at: i64,
    }
    let active_entries = sqlx::query_as::<_, ActiveWatchEntryRow>(
        "SELECT id, anilist_id, title, cover_url, current_episode, episode_title, updated_at
         FROM library_entries
         WHERE profile_id = ? AND last_position_ms >= 30000 AND updated_at > 0
         ORDER BY updated_at DESC
         LIMIT 100",
    )
    .bind(profile_id)
    .fetch_all(pool)
    .await
    .unwrap_or_default();

    for row in active_entries {
        let date = ms_to_iso_date(row.updated_at);
        if seen_entry_dates.contains(&(row.id, date.clone())) {
            continue;
        }
        if let Some(target) = date_filter {
            if date != target {
                continue;
            }
        }
        events.push(TimelineEvent {
            id: format!("watch-{}-{}", row.id, row.updated_at),
            kind: "episode".to_string(),
            anime_id: row
                .anilist_id
                .map(|v| v.to_string())
                .unwrap_or_else(|| row.id.to_string()),
            title: row.title,
            cover_url: row.cover_url,
            episode: Some(row.current_episode.max(1)),
            episode_title: row.episode_title,
            score: None,
            note: None,
            timestamp: row.updated_at,
            date,
        });
    }

    let reviews = list_reviews(pool, profile_id).await?;
    for review in reviews {
        let date = ms_to_iso_date(review.updated_at);
        if let Some(target) = date_filter {
            if date != target {
                continue;
            }
        }
        events.push(TimelineEvent {
            id: format!("rev-{}-{}", review.anime_id, review.updated_at),
            kind: "review".to_string(),
            anime_id: review.anime_id.clone(),
            title: review.title.unwrap_or_else(|| format!("Anime #{}", review.anime_id)),
            cover_url: review.cover_url,
            episode: None,
            episode_title: None,
            score: Some(review.score),
            note: (!review.note.is_empty()).then_some(review.note),
            timestamp: review.updated_at,
            date,
        });
    }

    let completed = sqlx::query_as::<_, CompletedEntryRow>(
        "SELECT id, anilist_id, title, cover_url, score, completed_at
         FROM library_entries
         WHERE profile_id = ? AND status = 'COMPLETED' AND completed_at IS NOT NULL
         ORDER BY completed_at DESC
         LIMIT 200",
    )
    .bind(profile_id)
    .fetch_all(pool)
    .await?;

    for row in completed {
        let date = ms_to_iso_date(row.completed_at);
        if let Some(target) = date_filter {
            if date != target {
                continue;
            }
        }
        events.push(TimelineEvent {
            id: format!("done-{}-{}", row.id, row.completed_at),
            kind: "completed".to_string(),
            anime_id: row
                .anilist_id
                .map(|v| v.to_string())
                .unwrap_or_else(|| row.id.to_string()),
            title: row.title,
            cover_url: row.cover_url,
            episode: None,
            episode_title: None,
            score: (row.score > 0.0).then_some(row.score.round() as i64),
            note: None,
            timestamp: row.completed_at,
            date,
        });
    }

    events.sort_by(|a, b| b.timestamp.cmp(&a.timestamp));
    events.truncate(limit.clamp(1, 500));
    Ok(events)
}

// ============================================================================
// Stats, Heatmap & Milestones
// ============================================================================

#[derive(sqlx::FromRow)]
struct StatsEntryRow {
    id: i64,
    anilist_id: Option<i64>,
    title: String,
    cover_url: Option<String>,
    status: String,
    progress: i64,
    score: f64,
    last_position_ms: i64,
    updated_at: i64,
}

#[derive(sqlx::FromRow)]
struct StatsHistoryRow {
    entry_id: i64,
    anilist_id: Option<i64>,
    title: Option<String>,
    cover_url: Option<String>,
    duration_ms: i64,
    watched_at: i64,
}

fn entry_key(entry: &StatsEntryRow) -> String {
    entry
        .anilist_id
        .map(|id| id.to_string())
        .unwrap_or_else(|| entry.title.trim().to_lowercase())
}

fn entry_highlight(entry: &StatsEntryRow) -> ProfileAnimeHighlight {
    ProfileAnimeHighlight {
        anime_id: entry_key(entry),
        title: entry.title.clone(),
        cover_url: entry.cover_url.clone(),
    }
}

fn sort_highlight_entries(entries: &mut Vec<&StatsEntryRow>) {
    entries.sort_by(|a, b| {
        b.score
            .total_cmp(&a.score)
            .then_with(|| a.title.cmp(&b.title))
    });
}

fn take_highlight_entries(entries: &mut Vec<&StatsEntryRow>) -> Vec<ProfileAnimeHighlight> {
    sort_highlight_entries(entries);
    let mut seen = HashSet::new();
    let mut highlights = Vec::new();
    for entry in entries.iter() {
        let highlight = entry_highlight(entry);
        if seen.insert(highlight.anime_id.clone()) {
            highlights.push(highlight);
            if highlights.len() >= 5 {
                break;
            }
        }
    }
    highlights
}

#[derive(Default)]
struct PeriodHighlightAccum {
    entries: HashMap<String, (ProfileAnimeHighlight, i64, i64)>,
}

impl PeriodHighlightAccum {
    fn add(&mut self, highlight: ProfileAnimeHighlight, watched_at: i64) {
        let slot = self
            .entries
            .entry(highlight.anime_id.clone())
            .or_insert_with(|| (highlight, 0, 0));
        slot.1 += 1;
        slot.2 = slot.2.max(watched_at);
    }

    fn top(self) -> Vec<ProfileAnimeHighlight> {
        let mut rows: Vec<_> = self.entries.into_values().collect();
        rows.sort_by(|a, b| {
            b.1.cmp(&a.1)
                .then_with(|| b.2.cmp(&a.2))
                .then_with(|| a.0.title.cmp(&b.0.title))
        });
        rows.into_iter()
            .take(5)
            .map(|(highlight, _, _)| highlight)
            .collect()
    }
}

pub async fn compute_profile_stats(pool: &SqlitePool, profile_id: &str) -> Result<ProfileStats> {
    let entries = sqlx::query_as::<_, StatsEntryRow>(
        "SELECT id, anilist_id, title, cover_url, status, progress, score, last_position_ms, updated_at
         FROM library_entries
         WHERE profile_id = ?",
    )
    .bind(profile_id)
    .fetch_all(pool)
    .await?;

    let history = sqlx::query_as::<_, StatsHistoryRow>(
        "SELECT h.entry_id, le.anilist_id, le.title, le.cover_url, h.duration_ms, h.watched_at
         FROM watch_history h
         LEFT JOIN library_entries le ON le.id = h.entry_id
         WHERE h.profile_id = ?
         ORDER BY h.watched_at ASC",
    )
    .bind(profile_id)
    .fetch_all(pool)
    .await?;

    let reviews = list_reviews(pool, profile_id).await?;

    let total_anime_count = entries.len() as i64;
    let completed_anime_count = entries.iter().filter(|e| e.status == "COMPLETED").count() as i64;
    let progress_episodes: i64 = entries.iter().map(|e| e.progress.max(0)).sum();
    let history_episodes = history.len() as i64;
    let episodes_watched = progress_episodes.max(history_episodes);

    let history_minutes: i64 = history
        .iter()
        .map(|h| {
            if h.duration_ms >= 60_000 {
                h.duration_ms / 60_000
            } else {
                24
            }
        })
        .sum();
    let total_watch_minutes = history_minutes.max(progress_episodes * 24);

    // Score distribution 1..=10 (reviews override library_entries for same anime)
    let mut score_by_key: HashMap<String, i64> = HashMap::new();
    let mut score_highlight_by_key: HashMap<String, ProfileAnimeHighlight> = HashMap::new();
    for entry in &entries {
        if entry.score > 0.0 {
            let bucket = (entry.score.round() as i64).clamp(1, 10);
            let key = entry_key(entry);
            score_by_key.insert(key.clone(), bucket);
            score_highlight_by_key.insert(key, entry_highlight(entry));
        }
    }
    for review in &reviews {
        let key = review.anime_id.clone();
        score_by_key.insert(key.clone(), review.score.clamp(1, 10));
        score_highlight_by_key.insert(
            key,
            ProfileAnimeHighlight {
                anime_id: review.anime_id.clone(),
                title: review
                    .title
                    .clone()
                    .unwrap_or_else(|| format!("Anime #{}", review.anime_id)),
                cover_url: review.cover_url.clone(),
            },
        );
    }

    let mut score_counts = [0_i64; 11];
    let mut score_highlights: Vec<Vec<ProfileAnimeHighlight>> = vec![Vec::new(); 11];
    let mut score_sum = 0_i64;
    let mut scored_total = 0_i64;
    for (key, &s) in &score_by_key {
        let idx = s.clamp(1, 10) as usize;
        score_counts[idx] += 1;
        score_sum += s;
        scored_total += 1;
        if let Some(highlight) = score_highlight_by_key.get(key) {
            score_highlights[idx].push(highlight.clone());
        }
    }
    let mean_score = if scored_total > 0 {
        ((score_sum as f64 / scored_total as f64) * 10.0).round() / 10.0
    } else {
        0.0
    };
    let score_distribution: Vec<ScoreBucket> = (1..=10)
        .map(|score| {
            let mut highlights = std::mem::take(&mut score_highlights[score as usize]);
            highlights.sort_by(|a, b| a.title.cmp(&b.title));
            highlights.truncate(5);
            ScoreBucket {
                score,
                count: score_counts[score as usize],
                highlights,
            }
        })
        .collect();

    // Daily counts & time-of-day distribution
    let mut daily_counts: BTreeMap<NaiveDate, i64> = BTreeMap::new();
    let mut dawn = 0_i64;
    let mut morning = 0_i64;
    let mut afternoon = 0_i64;
    let mut night = 0_i64;
    let mut dawn_highlights = PeriodHighlightAccum::default();
    let mut morning_highlights = PeriodHighlightAccum::default();
    let mut afternoon_highlights = PeriodHighlightAccum::default();
    let mut night_highlights = PeriodHighlightAccum::default();

    let mut seen_entry_day: HashSet<(i64, NaiveDate)> = HashSet::new();
    for row in &history {
        if let Some(dt) = local_datetime_from_ms(row.watched_at) {
            let day = dt.date_naive();
            seen_entry_day.insert((row.entry_id, day));
            *daily_counts.entry(day).or_insert(0) += 1;
            let key = row
                .anilist_id
                .map(|id| id.to_string())
                .unwrap_or_else(|| format!("entry:{}", row.entry_id));
            let highlight = ProfileAnimeHighlight {
                anime_id: key,
                title: row
                    .title
                    .clone()
                    .unwrap_or_else(|| format!("Anime #{}", row.entry_id)),
                cover_url: row.cover_url.clone(),
            };
            match dt.hour() {
                0..=5 => {
                    dawn += 1;
                    dawn_highlights.add(highlight, row.watched_at);
                }
                6..=11 => {
                    morning += 1;
                    morning_highlights.add(highlight, row.watched_at);
                }
                12..=17 => {
                    afternoon += 1;
                    afternoon_highlights.add(highlight, row.watched_at);
                }
                _ => {
                    night += 1;
                    night_highlights.add(highlight, row.watched_at);
                }
            }
        }
    }

    // Backfill real playback sessions stored in `library_entries` (`last_position_ms >= 30s`)
    // that have not yet produced a `watch_history` row for that entry on that day.
    for entry in &entries {
        if entry.last_position_ms < 30_000 || entry.updated_at <= 0 {
            continue;
        }
        if let Some(dt) = local_datetime_from_ms(entry.updated_at) {
            let day = dt.date_naive();
            if !seen_entry_day.insert((entry.id, day)) {
                continue;
            }
            *daily_counts.entry(day).or_insert(0) += 1;
            let highlight = entry_highlight(entry);
            match dt.hour() {
                0..=5 => {
                    dawn += 1;
                    dawn_highlights.add(highlight, entry.updated_at);
                }
                6..=11 => {
                    morning += 1;
                    morning_highlights.add(highlight, entry.updated_at);
                }
                12..=17 => {
                    afternoon += 1;
                    afternoon_highlights.add(highlight, entry.updated_at);
                }
                _ => {
                    night += 1;
                    night_highlights.add(highlight, entry.updated_at);
                }
            }
        }
    }

    let favorite_period = [
        ("night", night),
        ("afternoon", afternoon),
        ("morning", morning),
        ("dawn", dawn),
    ]
    .into_iter()
    .max_by_key(|(_, count)| *count)
    .filter(|(_, count)| *count > 0)
    .map(|(period, _)| period.to_string())
    .unwrap_or_else(|| "night".to_string());
    let time_of_day_highlights = TimeOfDayHighlights {
        dawn: dawn_highlights.top(),
        morning: morning_highlights.top(),
        afternoon: afternoon_highlights.top(),
        night: night_highlights.top(),
    };

    let today = Local::now().date_naive();

    // Streak counts daily Waluna check-ins (opening the app on a day) as well as
    // any historical watch activity days, while the Activity Heatmap stays purely
    // anime-watching activity.
    let mut streak_days = daily_counts.clone();
    let checkin_days: Vec<String> = sqlx::query_scalar(
        "SELECT day FROM profile_daily_checkins WHERE profile_id = ?",
    )
    .bind(profile_id)
    .fetch_all(pool)
    .await
    .unwrap_or_default();
    for day_str in checkin_days {
        if let Ok(day) = NaiveDate::parse_from_str(&day_str, "%Y-%m-%d") {
            streak_days.entry(day).or_insert(1);
        }
    }
    let (current_streak_days, longest_streak_days) = compute_streaks(&streak_days, today);

    let mut heatmap = Vec::with_capacity(365);
    for offset in (0..365).rev() {
        let day = today - Duration::days(offset);
        let count = daily_counts.get(&day).copied().unwrap_or(0);
        heatmap.push(HeatmapDay {
            date: day.format("%Y-%m-%d").to_string(),
            count,
        });
    }

    // Genres from cached metadata (`app_cache`)
    let anilist_ids: Vec<i64> = entries.iter().filter_map(|e| e.anilist_id).collect();
    let entry_by_anilist: HashMap<i64, &StatsEntryRow> = entries
        .iter()
        .filter_map(|entry| entry.anilist_id.map(|id| (id, entry)))
        .collect();
    let genre_map = load_cached_genres_for_ids(pool, &anilist_ids).await;
    let mut genre_counts: HashMap<String, i64> = HashMap::new();
    let mut genre_entries: HashMap<String, Vec<&StatsEntryRow>> = HashMap::new();
    for aid in &anilist_ids {
        if let Some(genres) = genre_map.get(aid) {
            let entry = entry_by_anilist.get(aid).copied();
            for genre in genres {
                *genre_counts.entry(genre.clone()).or_insert(0) += 1;
                if let Some(entry) = entry {
                    genre_entries
                        .entry(genre.clone())
                        .or_default()
                        .push(entry);
                }
            }
        }
    }
    let unique_genre_count = genre_counts.len() as i64;
    let mut top_genres: Vec<GenreCount> = genre_counts
        .into_iter()
        .map(|(genre, count)| {
            let mut entries = genre_entries.remove(&genre).unwrap_or_default();
            let highlights = take_highlight_entries(&mut entries);
            GenreCount {
                genre,
                count,
                highlights,
            }
        })
        .collect();
    top_genres.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.genre.cmp(&b.genre)));
    top_genres.truncate(10);

    let max_eps_same_day = daily_counts.values().copied().max().unwrap_or(0);
    let rated_count = scored_total.max(reviews.len() as i64);

    // Check if owner debug mode unlocked everything on this profile
    let unlocked_all: bool = sqlx::query_scalar::<_, String>(
        "SELECT cosmetics_json FROM profiles WHERE id = ?",
    )
    .bind(profile_id)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten()
    .and_then(|raw| serde_json::from_str::<super::types::ProfileCosmetics>(&raw).ok())
    .map(|c| c.unlocked_all)
    .unwrap_or(false);

    let mk_badge = |id: &str,
                    name: &str,
                    description: &str,
                    rarity: &str,
                    anime_ref: &str,
                    icon: &str,
                    progress: i64,
                    target: i64| ProfileBadge {
        id: id.to_string(),
        name: name.to_string(),
        description: description.to_string(),
        rarity: rarity.to_string(),
        anime_ref: Some(anime_ref.to_string()),
        icon: icon.to_string(),
        unlocked: unlocked_all || progress >= target,
        progress: if unlocked_all {
            target
        } else {
            progress.min(target)
        },
        target,
    };

    let badges = vec![
        mk_badge(
            "first_dive",
            "Apito Vermelho",
            "Assistiu 10 episódios e iniciou a descida ao Abismo",
            "common",
            "Made in Abyss",
            "compass",
            episodes_watched,
            10,
        ),
        mk_badge(
            "night_owl",
            "Hellsalem's Lot",
            "Assistiu episódios durante a madrugada (00h–06h)",
            "common",
            "Kekkai Sensen",
            "moon",
            dawn,
            1,
        ),
        mk_badge(
            "marathon",
            "Mach 20",
            "Maratonou 5 ou mais episódios no mesmo dia",
            "rare",
            "Assassination Classroom",
            "zap",
            max_eps_same_day,
            5,
        ),
        mk_badge(
            "genre_explorer",
            "Labirinto de Magi",
            "Explorou 6 ou mais gêneros diferentes",
            "rare",
            "Magi: The Labyrinth of Magic",
            "sparkles",
            unique_genre_count,
            6,
        ),
        mk_badge(
            "critic",
            "Caderno da Morte",
            "Avaliou 15 ou mais animes na biblioteca",
            "rare",
            "Death Note",
            "feather",
            rated_count,
            15,
        ),
        mk_badge(
            "completionist",
            "Troca Equivalente",
            "Concluiu 10 ou mais animes na biblioteca",
            "rare",
            "Fullmetal Alchemist: Brotherhood",
            "flame",
            completed_anime_count,
            10,
        ),
        mk_badge(
            "century",
            "Licença Hunter",
            "Alcançou 100 episódios assistidos",
            "epic",
            "Hunter × Hunter",
            "star",
            episodes_watched,
            100,
        ),
        mk_badge(
            "tempest",
            "Federação Tempest",
            "Reuniu 50 ou mais obras na biblioteca",
            "epic",
            "Tensei Shitara Slime",
            "crown",
            total_anime_count,
            50,
        ),
        mk_badge(
            "spiral_power",
            "Perfure os Céus",
            "Manteve uma sequência de 7 dias seguidos assistindo",
            "epic",
            "Tengen Toppa Gurren Lagann",
            "orbit",
            longest_streak_days,
            7,
        ),
        mk_badge(
            "ergastulum",
            "Tag de Ergastulum",
            "Concluiu 50 ou mais animes na biblioteca",
            "epic",
            "GANGSTA.",
            "shield",
            completed_anime_count,
            50,
        ),
        mk_badge(
            "quindecim",
            "Árbitro de Quindecim",
            "Atingiu 500 episódios assistidos",
            "mythic",
            "Death Parade",
            "gem",
            episodes_watched,
            500,
        ),
        mk_badge(
            "frieren_journey",
            "Além do Fim da Jornada",
            "Acumulou 500 horas assistidas",
            "mythic",
            "Sousou no Frieren",
            "infinity",
            total_watch_minutes / 60,
            500,
        ),
    ];

    let unlocked_badge_count = badges.iter().filter(|b| b.unlocked).count() as i64;
    let level = compute_level_info(
        episodes_watched,
        completed_anime_count,
        longest_streak_days,
        unlocked_badge_count,
        unlocked_all,
    );

    let mut watched_anime_ids: Vec<i64> = entries
        .iter()
        .filter(|e| e.progress > 0 || e.status == "COMPLETED")
        .filter_map(|e| e.anilist_id)
        .collect();
    watched_anime_ids.sort_unstable();
    watched_anime_ids.dedup();

    Ok(ProfileStats {
        profile_id: profile_id.to_string(),
        total_watch_minutes,
        episodes_watched,
        completed_anime_count,
        total_anime_count,
        mean_score,
        current_streak_days,
        longest_streak_days,
        score_distribution,
        top_genres,
        time_of_day_distribution: TimeOfDayDistribution {
            dawn,
            morning,
            afternoon,
            night,
            favorite_period,
            highlights: time_of_day_highlights,
        },
        heatmap,
        badges,
        level,
        watched_anime_ids,
    })
}

const LAIN_LEVEL_TITLES: &[(&str, &str, &str, i64)] = &[
    ("layer_00", "Layer 00", "Weird", 1),
    ("layer_01", "Layer 01", "Navi", 3),
    ("layer_02", "Layer 02", "Psyche", 6),
    ("layer_03", "Layer 03", "Accela", 10),
    ("layer_04", "Layer 04", "Protocol 7", 15),
    ("layer_05", "Layer 05", "Distortion", 22),
    ("layer_06", "Layer 06", "Knights", 30),
    ("layer_07", "Layer 07", "Cyberia", 40),
    ("layer_08", "Layer 08", "Wired", 52),
    ("layer_09", "Layer 09", "Present Day, Present Time", 65),
    ("layer_10", "Layer 10", "Close the World", 80),
    ("layer_11", "Layer 11", "God of the Wired", 100),
];

pub fn xp_needed_for_level(level: i64) -> i64 {
    let lvl = level.max(1);
    120 + (lvl - 1) * 55
}

pub fn compute_level_info(
    episodes_watched: i64,
    completed_anime_count: i64,
    longest_streak_days: i64,
    unlocked_badge_count: i64,
    unlocked_all: bool,
) -> ProfileLevelInfo {
    let xp = (episodes_watched.max(0) * 15)
        + (completed_anime_count.max(0) * 75)
        + (longest_streak_days.max(0) * 40)
        + (unlocked_badge_count.max(0) * 120);

    let mut level = 1_i64;
    let mut remaining = xp;
    while level < 999 {
        let needed = xp_needed_for_level(level);
        if remaining >= needed {
            remaining -= needed;
            level += 1;
        } else {
            break;
        }
    }

    let next_level_xp = xp_needed_for_level(level);
    let progress_percent = ((remaining * 100) / next_level_xp.max(1)).clamp(0, 100);

    let titles: Vec<ProfileLevelTitle> = LAIN_LEVEL_TITLES
        .iter()
        .map(|(id, layer_code, name, req)| ProfileLevelTitle {
            id: (*id).to_string(),
            layer_code: (*layer_code).to_string(),
            name: (*name).to_string(),
            required_level: *req,
            unlocked: unlocked_all || level >= *req,
        })
        .collect();

    let current_title = titles
        .iter()
        .rev()
        .find(|t| t.unlocked)
        .unwrap_or(&titles[0]);

    ProfileLevelInfo {
        level,
        xp,
        current_level_xp: remaining,
        next_level_xp,
        progress_percent,
        title_id: current_title.id.clone(),
        title: current_title.name.clone(),
        layer_code: current_title.layer_code.clone(),
        titles,
    }
}

/// Records a daily app check-in for `profile_id` on today's local date so the
/// user's streak increments simply by opening Waluna (no episode watch required).
pub async fn record_daily_checkin(pool: &SqlitePool, profile_id: &str) -> Result<()> {
    let trimmed = profile_id.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    let _ = sqlx::query(
        "CREATE TABLE IF NOT EXISTS profile_daily_checkins (
            profile_id TEXT NOT NULL,
            day TEXT NOT NULL,
            checked_in_at INTEGER NOT NULL,
            PRIMARY KEY (profile_id, day)
        )",
    )
    .execute(pool)
    .await;
    let today = Local::now().date_naive().format("%Y-%m-%d").to_string();
    sqlx::query(
        "INSERT OR IGNORE INTO profile_daily_checkins (profile_id, day, checked_in_at)
         VALUES (?, ?, ?)",
    )
    .bind(trimmed)
    .bind(today)
    .bind(now_ms())
    .execute(pool)
    .await?;
    Ok(())
}

pub fn compute_streaks(daily_counts: &BTreeMap<NaiveDate, i64>, today: NaiveDate) -> (i64, i64) {
    let active_days: Vec<NaiveDate> = daily_counts
        .iter()
        .filter(|(_, &count)| count > 0)
        .map(|(&date, _)| date)
        .collect();
    if active_days.is_empty() {
        return (0, 0);
    }

    let mut longest = 1_i64;
    let mut run = 1_i64;
    for pair in active_days.windows(2) {
        if pair[1] == pair[0] + Duration::days(1) {
            run += 1;
            if run > longest {
                longest = run;
            }
        } else {
            run = 1;
        }
    }

    let active_set: HashSet<NaiveDate> = active_days.into_iter().collect();
    let mut current = 0_i64;
    let mut cursor = if active_set.contains(&today) {
        today
    } else if active_set.contains(&(today - Duration::days(1))) {
        today - Duration::days(1)
    } else {
        return (0, longest);
    };

    while active_set.contains(&cursor) {
        current += 1;
        cursor -= Duration::days(1);
    }

    (current, longest)
}

// ============================================================================
// Profile Compatibility / "Pra assistir juntos"
// ============================================================================

#[derive(sqlx::FromRow)]
struct CompareEntryRow {
    anilist_id: Option<i64>,
    title: String,
    cover_url: Option<String>,
    status: String,
    score: f64,
}

pub async fn compare_profiles(
    pool: &SqlitePool,
    id_a: &str,
    id_b: &str,
) -> Result<ProfileComparison> {
    let list_a = sqlx::query_as::<_, CompareEntryRow>(
        "SELECT anilist_id, title, cover_url, status, score
         FROM library_entries WHERE profile_id = ?",
    )
    .bind(id_a)
    .fetch_all(pool)
    .await?;

    let list_b = sqlx::query_as::<_, CompareEntryRow>(
        "SELECT anilist_id, title, cover_url, status, score
         FROM library_entries WHERE profile_id = ?",
    )
    .bind(id_b)
    .fetch_all(pool)
    .await?;

    let key_of = |row: &CompareEntryRow| -> String {
        row.anilist_id
            .map(|id| id.to_string())
            .unwrap_or_else(|| row.title.trim().to_lowercase())
    };

    let map_a: HashMap<String, &CompareEntryRow> =
        list_a.iter().map(|r| (key_of(r), r)).collect();
    let map_b: HashMap<String, &CompareEntryRow> =
        list_b.iter().map(|r| (key_of(r), r)).collect();

    let mut shared_completed = Vec::new();
    let mut shared_planned = Vec::new();
    let mut shared_total = 0usize;
    let mut score_sim_sum = 0.0_f64;
    let mut score_sim_count = 0usize;

    for (key, row_a) in &map_a {
        let Some(row_b) = map_b.get(key) else {
            continue;
        };
        shared_total += 1;
        if row_a.score > 0.0 && row_b.score > 0.0 {
            let diff = (row_a.score - row_b.score).abs().min(10.0);
            score_sim_sum += 1.0 - (diff / 10.0);
            score_sim_count += 1;
        }
        let summary = SharedAnimeSummary {
            anime_id: key.clone(),
            title: row_a.title.clone(),
            cover_url: row_a.cover_url.clone().or_else(|| row_b.cover_url.clone()),
            score_a: (row_a.score > 0.0).then_some(row_a.score),
            score_b: (row_b.score > 0.0).then_some(row_b.score),
        };
        if row_a.status == "COMPLETED" && row_b.status == "COMPLETED" {
            shared_completed.push(summary);
        } else if row_a.status == "PLANNING" && row_b.status == "PLANNING" {
            shared_planned.push(summary);
        }
    }

    shared_completed.sort_by(|a, b| a.title.cmp(&b.title));
    shared_planned.sort_by(|a, b| a.title.cmp(&b.title));

    let ids_a: Vec<i64> = list_a.iter().filter_map(|r| r.anilist_id).collect();
    let ids_b: Vec<i64> = list_b.iter().filter_map(|r| r.anilist_id).collect();
    let mut all_ids = ids_a.clone();
    all_ids.extend_from_slice(&ids_b);
    let genre_map = load_cached_genres_for_ids(pool, &all_ids).await;

    let mut genres_a: HashMap<String, i64> = HashMap::new();
    for id in &ids_a {
        if let Some(gs) = genre_map.get(id) {
            for g in gs {
                *genres_a.entry(g.clone()).or_insert(0) += 1;
            }
        }
    }
    let mut genres_b: HashMap<String, i64> = HashMap::new();
    for id in &ids_b {
        if let Some(gs) = genre_map.get(id) {
            for g in gs {
                *genres_b.entry(g.clone()).or_insert(0) += 1;
            }
        }
    }

    let mut shared_genres_scored: Vec<(String, i64)> = genres_a
        .iter()
        .filter_map(|(g, &ca)| genres_b.get(g).map(|&cb| (g.clone(), ca.min(cb))))
        .collect();
    shared_genres_scored.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    let shared_genres: Vec<String> = shared_genres_scored
        .into_iter()
        .take(8)
        .map(|(g, _)| g)
        .collect();

    let union_size = (map_a.len() + map_b.len()).saturating_sub(shared_total);
    let overlap_ratio = if union_size > 0 {
        shared_total as f64 / union_size as f64
    } else {
        0.0
    };
    let genre_union = genres_a
        .keys()
        .chain(genres_b.keys())
        .collect::<HashSet<_>>()
        .len();
    let genre_ratio = if genre_union > 0 {
        shared_genres.len() as f64 / genre_union as f64
    } else {
        overlap_ratio
    };

    let affinity = if shared_total == 0 && shared_genres.is_empty() {
        0
    } else if score_sim_count > 0 {
        let score_sim = score_sim_sum / score_sim_count as f64;
        ((overlap_ratio * 0.45 + score_sim * 0.35 + genre_ratio * 0.20) * 100.0).round() as i64
    } else {
        ((overlap_ratio * 0.70 + genre_ratio * 0.30) * 100.0).round() as i64
    };

    Ok(ProfileComparison {
        profile_a: id_a.to_string(),
        profile_b: id_b.to_string(),
        affinity_percent: affinity.clamp(0, 100),
        shared_completed,
        shared_planned,
        shared_genres,
    })
}

// ============================================================================
// Internal Helpers
// ============================================================================

fn local_datetime_from_ms(ts_ms: i64) -> Option<DateTime<Local>> {
    DateTime::<Utc>::from_timestamp_millis(ts_ms).map(|dt| dt.with_timezone(&Local))
}

fn ms_to_iso_date(ts_ms: i64) -> String {
    local_datetime_from_ms(ts_ms)
        .unwrap_or_else(Local::now)
        .format("%Y-%m-%d")
        .to_string()
}

#[derive(sqlx::FromRow)]
struct CacheGenreRow {
    cache_key: String,
    value_json: String,
}

async fn load_cached_genres_for_ids(
    pool: &SqlitePool,
    anilist_ids: &[i64],
) -> HashMap<i64, Vec<String>> {
    let mut result = HashMap::new();
    if anilist_ids.is_empty() {
        return result;
    }
    let wanted: HashSet<i64> = anilist_ids.iter().copied().collect();
    let rows = sqlx::query_as::<_, CacheGenreRow>(
        "SELECT cache_key, value_json FROM app_cache WHERE value_json LIKE '%\"genres\"%' LIMIT 600",
    )
    .fetch_all(pool)
    .await
    .unwrap_or_default();

    for row in rows {
        let Ok(val) = serde_json::from_str::<Value>(&row.value_json) else {
            continue;
        };
        let id = val
            .get("id")
            .and_then(Value::as_i64)
            .or_else(|| val.pointer("/data/id").and_then(Value::as_i64))
            .or_else(|| {
                row.cache_key
                    .split(':')
                    .find_map(|part| part.parse::<i64>().ok())
            });
        let Some(aid) = id else {
            continue;
        };
        if !wanted.contains(&aid) || result.contains_key(&aid) {
            continue;
        }
        let genres = val
            .get("genres")
            .or_else(|| val.pointer("/data/genres"))
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(Value::as_str)
                    .map(str::trim)
                    .filter(|g| !g.is_empty() && !is_redundant_anime_genre(g))
                    .map(str::to_string)
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        if !genres.is_empty() {
            result.insert(aid, genres);
        }
    }

    result
}

fn is_redundant_anime_genre(genre: &str) -> bool {
    matches!(
        genre.trim().to_ascii_lowercase().as_str(),
        "animation" | "animação" | "animacao" | "anime"
    )
}

#[cfg(test)]
mod tests {
    use sqlx::sqlite::{SqliteConnectOptions, SqlitePoolOptions};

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
        sqlx::raw_sql(include_str!(
            "../../../migrations/008_profiles_v2_and_anilist_sync.sql"
        ))
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p1', 'Alice', 1, 1), ('p2', 'Bob', 1, 1)",
        )
        .execute(&pool)
        .await
        .unwrap();
        pool
    }

    #[tokio::test]
    async fn stats_streaks_heatmap_badges_and_compare_work_end_to_end() {
        use chrono::TimeZone;

        let pool = test_pool().await;
        let today = Local::now().date_naive();
        let local_ms = |date: NaiveDate, h: u32, m: u32| -> i64 {
            let naive = date.and_hms_opt(h, m, 0).unwrap();
            Local
                .from_local_datetime(&naive)
                .earliest()
                .unwrap()
                .timestamp_millis()
        };
        let today_noon_ms = local_ms(today, 14, 0);
        let today_dawn_ms = local_ms(today, 2, 30);
        let yesterday_night_ms = local_ms(today - Duration::days(1), 21, 0);

        // Insert library entries for p1 and p2
        sqlx::query(
            "INSERT INTO library_entries
             (id, profile_id, anilist_id, title, cover_url, status, progress, score, added_at, updated_at, completed_at)
             VALUES
             (1, 'p1', 154587, 'Frieren', 'https://img/frieren.jpg', 'COMPLETED', 28, 9.5, 1000, 2000, ?),
             (2, 'p1', 21, 'One Piece', 'https://img/op.jpg', 'PLANNING', 0, 0.0, 1000, 2000, NULL),
             (3, 'p2', 154587, 'Frieren', 'https://img/frieren.jpg', 'COMPLETED', 28, 9.0, 1000, 2000, ?),
             (4, 'p2', 21, 'One Piece', 'https://img/op.jpg', 'PLANNING', 0, 0.0, 1000, 2000, NULL)",
        )
        .bind(today_noon_ms)
        .bind(today_noon_ms)
        .execute(&pool)
        .await
        .unwrap();

        // 5 episodes today (1 at dawn + 4 at afternoon) + 1 yesterday night -> streak 2 + marathon + night_owl
        let ts_list = [
            today_dawn_ms,
            today_noon_ms,
            today_noon_ms + 1000,
            today_noon_ms + 2000,
            today_noon_ms + 3000,
            yesterday_night_ms,
        ];
        for (idx, ts) in ts_list.iter().enumerate() {
            sqlx::query(
                "INSERT INTO watch_history (profile_id, entry_id, episode, position_ms, duration_ms, completed, watched_at)
                 VALUES ('p1', 1, ?, 1440000, 1440000, 1, ?)",
            )
            .bind((idx + 1) as i64)
            .bind(*ts)
            .execute(&pool)
            .await
            .unwrap();
        }

        sqlx::query(
            "INSERT INTO app_cache (namespace, cache_key, value_json, updated_at, ttl_seconds)
             VALUES ('anime', 'anime:detail:154587', ?, 1, 3600)",
        )
        .bind(r#"{"id":154587,"genres":["Adventure","Drama"]}"#)
        .execute(&pool)
        .await
        .unwrap();

        let stats = compute_profile_stats(&pool, "p1").await.unwrap();
        assert_eq!(stats.completed_anime_count, 1);
        assert_eq!(stats.episodes_watched, 28);
        assert_eq!(stats.current_streak_days, 2);
        assert_eq!(stats.longest_streak_days, 2);
        assert_eq!(stats.heatmap.len(), 365);
        assert_eq!(stats.time_of_day_distribution.dawn, 1);
        assert_eq!(stats.time_of_day_distribution.afternoon, 4);
        assert_eq!(stats.time_of_day_distribution.night, 1);
        assert!(stats.badges.iter().any(|b| b.id == "marathon" && b.unlocked));
        assert!(stats.badges.iter().any(|b| b.id == "night_owl" && b.unlocked));

        let ten_bucket = stats
            .score_distribution
            .iter()
            .find(|bucket| bucket.score == 10)
            .unwrap();
        assert_eq!(ten_bucket.count, 1);
        assert_eq!(ten_bucket.highlights.len(), 1);
        assert_eq!(ten_bucket.highlights[0].title, "Frieren");

        let adventure = stats
            .top_genres
            .iter()
            .find(|genre| genre.genre == "Adventure")
            .unwrap();
        assert_eq!(adventure.count, 1);
        assert_eq!(adventure.highlights.len(), 1);
        assert_eq!(adventure.highlights[0].anime_id, "154587");

        assert_eq!(
            stats.time_of_day_distribution.highlights.dawn[0].anime_id,
            "154587"
        );
        assert_eq!(
            stats.time_of_day_distribution.highlights.afternoon[0].anime_id,
            "154587"
        );
        assert_eq!(
            stats.time_of_day_distribution.highlights.night[0].anime_id,
            "154587"
        );

        let cmp = compare_profiles(&pool, "p1", "p2").await.unwrap();
        assert!(cmp.affinity_percent >= 90);
        assert_eq!(cmp.shared_completed.len(), 1);
        assert_eq!(cmp.shared_planned.len(), 1);
        assert_eq!(cmp.shared_planned[0].anime_id, "21");
    }

    #[tokio::test]
    async fn collections_and_reviews_are_isolated_by_profile() {
        let pool = test_pool().await;

        let col = create_collection(
            &pool,
            "p1",
            CreateCollectionRequest {
                name: "Favoritos de Outono".to_string(),
                description: Some("Obras tranquilas".to_string()),
            },
        )
        .await
        .unwrap();

        let _ = add_collection_item(
            &pool,
            "p1",
            &col.id,
            AddCollectionItemRequest {
                anime_id: "100".to_string(),
                title: Some("Mushishi".to_string()),
                cover_url: Some("https://img/mushishi.jpg".to_string()),
            },
        )
        .await
        .unwrap();
        let col = add_collection_item(
            &pool,
            "p1",
            &col.id,
            AddCollectionItemRequest {
                anime_id: "200".to_string(),
                title: Some("Aria".to_string()),
                cover_url: Some("https://img/aria.jpg".to_string()),
            },
        )
        .await
        .unwrap();
        assert_eq!(col.items.len(), 2);
        assert_eq!(col.cover_mosaic.len(), 2);

        let reordered = reorder_collection_items(
            &pool,
            "p1",
            &col.id,
            ReorderCollectionItemsRequest {
                anime_ids: vec!["200".to_string(), "100".to_string()],
            },
        )
        .await
        .unwrap();
        assert_eq!(reordered.items[0].anime_id, "200");

        // p2 cannot see or modify p1's collection
        assert!(list_collections(&pool, "p2").await.unwrap().is_empty());
        assert!(delete_collection(&pool, "p2", &col.id).await.unwrap() == false);

        // Reviews isolated by profile
        let rev = upsert_review(
            &pool,
            "p1",
            "100",
            UpsertReviewRequest {
                score: 10,
                note: "Obra-prima".to_string(),
                title: Some("Mushishi".to_string()),
                cover_url: None,
            },
        )
        .await
        .unwrap();
        assert_eq!(rev.score, 10);
        assert!(list_reviews(&pool, "p2").await.unwrap().is_empty());

        let timeline = get_timeline(&pool, "p1", None, 20).await.unwrap();
        assert!(timeline.iter().any(|e| e.kind == "review" && e.anime_id == "100"));
    }

    #[test]
    fn level_system_uses_serial_experiments_lain_titles_and_unlock_all() {
        let starter = compute_level_info(0, 0, 0, 0, false);
        assert_eq!(starter.level, 1);
        assert_eq!(starter.title, "Weird");
        assert_eq!(starter.layer_code, "Layer 00");
        assert!(starter.titles.iter().any(|t| t.id == "layer_11" && !t.unlocked));

        let veteran = compute_level_info(1500, 80, 14, 10, false);
        assert!(veteran.level >= 25);
        assert!(veteran.titles.iter().any(|t| t.id == "layer_04" && t.unlocked));

        let owner_unlocked = compute_level_info(0, 0, 0, 0, true);
        assert!(owner_unlocked.titles.iter().all(|t| t.unlocked));
        assert_eq!(owner_unlocked.title, "God of the Wired");
    }

    #[tokio::test]
    async fn daily_checkin_updates_streak_without_watching_any_anime() {
        let pool = test_pool().await;
        sqlx::query(
            "INSERT INTO profiles (id, name, created_at, updated_at) VALUES ('p_open', 'Kyl', 1, 1)",
        )
            .execute(&pool)
            .await
            .unwrap();

        // Opening Waluna records today's check-in with zero watched episodes.
        record_daily_checkin(&pool, "p_open").await.unwrap();
        // Also seed yesterday and 2 days ago to verify multi-day streak.
        let today = Local::now().date_naive();
        for offset in [1_i64, 2_i64] {
            let day = (today - Duration::days(offset)).format("%Y-%m-%d").to_string();
            sqlx::query(
                "INSERT OR IGNORE INTO profile_daily_checkins (profile_id, day, checked_in_at)
                 VALUES ('p_open', ?, 1)",
            )
            .bind(day)
            .execute(&pool)
            .await
            .unwrap();
        }

        let stats = compute_profile_stats(&pool, "p_open").await.unwrap();
        assert_eq!(stats.current_streak_days, 3);
        assert_eq!(stats.longest_streak_days, 3);
        // Watching activity heatmap remains 0 when no anime was watched.
        assert_eq!(stats.heatmap.last().unwrap().count, 0);
    }
}
