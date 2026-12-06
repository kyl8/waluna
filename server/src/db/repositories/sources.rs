use anyhow::Result;
use sqlx::SqlitePool;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct SourceMatchRow {
    pub id: String,
    pub source_id: String,
    pub anilist_id: i64,
    pub source_anime_id: String,
    pub source_title: Option<String>,
    pub matched_title: Option<String>,
    pub confidence: Option<f64>,
    pub verified: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct SourceAuthRow {
    pub source_id: String,
    pub profile_id: String,
    pub has_auth: i64,
    pub auth_type: Option<String>,
    pub payload_json: Option<String>,
    pub expires_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
}

// --- Source Matches ---

pub async fn upsert_match(pool: &SqlitePool, m: &SourceMatchRow) -> Result<()> {
    sqlx::query(
        "INSERT INTO source_matches (id, source_id, anilist_id, source_anime_id, source_title, matched_title, confidence, verified, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(source_id, anilist_id) DO UPDATE SET
           source_anime_id = excluded.source_anime_id,
           source_title = excluded.source_title,
           matched_title = excluded.matched_title,
           confidence = excluded.confidence,
           verified = excluded.verified,
           updated_at = excluded.updated_at"
    )
    .bind(&m.id)
    .bind(&m.source_id)
    .bind(m.anilist_id)
    .bind(&m.source_anime_id)
    .bind(&m.source_title)
    .bind(&m.matched_title)
    .bind(m.confidence)
    .bind(m.verified)
    .bind(m.created_at)
    .bind(m.updated_at)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn get_match(
    pool: &SqlitePool,
    source_id: &str,
    anilist_id: i64,
) -> Result<Option<SourceMatchRow>> {
    let row = sqlx::query_as::<_, SourceMatchRow>(
        "SELECT * FROM source_matches WHERE source_id = ? AND anilist_id = ?",
    )
    .bind(source_id)
    .bind(anilist_id)
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

pub async fn get_verified_match(
    pool: &SqlitePool,
    source_id: &str,
    anilist_id: i64,
) -> Result<Option<SourceMatchRow>> {
    let row = sqlx::query_as::<_, SourceMatchRow>(
        "SELECT * FROM source_matches WHERE source_id = ? AND anilist_id = ? AND verified = 1",
    )
    .bind(source_id)
    .bind(anilist_id)
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

// --- Source Auth ---

pub async fn upsert_auth(pool: &SqlitePool, a: &SourceAuthRow) -> Result<()> {
    sqlx::query(
        "INSERT INTO source_auth (source_id, profile_id, has_auth, auth_type, payload_json, expires_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(source_id, profile_id) DO UPDATE SET
           has_auth = excluded.has_auth,
           auth_type = excluded.auth_type,
           payload_json = excluded.payload_json,
           expires_at = excluded.expires_at,
           updated_at = excluded.updated_at"
    )
    .bind(&a.source_id)
    .bind(&a.profile_id)
    .bind(a.has_auth)
    .bind(&a.auth_type)
    .bind(&a.payload_json)
    .bind(a.expires_at)
    .bind(a.created_at)
    .bind(a.updated_at)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn get_auth(
    pool: &SqlitePool,
    source_id: &str,
    profile_id: &str,
) -> Result<Option<SourceAuthRow>> {
    let row = sqlx::query_as::<_, SourceAuthRow>(
        "SELECT * FROM source_auth WHERE source_id = ? AND profile_id = ?",
    )
    .bind(source_id)
    .bind(profile_id)
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

pub async fn delete_auth(pool: &SqlitePool, source_id: &str, profile_id: &str) -> Result<bool> {
    let result = sqlx::query("DELETE FROM source_auth WHERE source_id = ? AND profile_id = ?")
        .bind(source_id)
        .bind(profile_id)
        .execute(pool)
        .await?;
    Ok(result.rows_affected() > 0)
}
