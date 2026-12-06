use anyhow::Result;
use sqlx::SqlitePool;

#[derive(Debug, Clone, sqlx::FromRow)]
pub struct ProfileRow {
    pub id: String,
    pub name: String,
    pub avatar: Option<String>,
    pub accent_color: Option<String>,
    pub preferences_json: String,
    pub playback_json: String,
    pub created_at: i64,
    pub updated_at: i64,
}

pub async fn list_profiles(pool: &SqlitePool) -> Result<Vec<ProfileRow>> {
    let rows = sqlx::query_as::<_, ProfileRow>("SELECT * FROM profiles ORDER BY created_at ASC")
        .fetch_all(pool)
        .await?;
    Ok(rows)
}

pub async fn get_profile(pool: &SqlitePool, id: &str) -> Result<Option<ProfileRow>> {
    let row = sqlx::query_as::<_, ProfileRow>("SELECT * FROM profiles WHERE id = ?")
        .bind(id)
        .fetch_optional(pool)
        .await?;
    Ok(row)
}

pub async fn upsert_profile(pool: &SqlitePool, p: &ProfileRow) -> Result<()> {
    sqlx::query(
        "INSERT INTO profiles (id, name, avatar, accent_color, preferences_json, playback_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           avatar = excluded.avatar,
           accent_color = excluded.accent_color,
           preferences_json = excluded.preferences_json,
           playback_json = excluded.playback_json,
           updated_at = excluded.updated_at"
    )
    .bind(&p.id)
    .bind(&p.name)
    .bind(&p.avatar)
    .bind(&p.accent_color)
    .bind(&p.preferences_json)
    .bind(&p.playback_json)
    .bind(p.created_at)
    .bind(p.updated_at)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn delete_profile(pool: &SqlitePool, id: &str) -> Result<bool> {
    let result = sqlx::query("DELETE FROM profiles WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?;
    Ok(result.rows_affected() > 0)
}
