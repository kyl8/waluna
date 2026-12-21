//! Isolated per-plugin SQLite databases (`<plugin_dir>/plugin.db`).
//! Never exposes the main Waluna database and rejects ATTACH/DETACH statements.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, RwLock};
use std::time::Duration;

use base64::Engine;
use serde_json::{json, Value};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions, SqliteRow};
use sqlx::{Column, Row, SqlitePool, TypeInfo};

#[derive(Clone, Default)]
pub struct PluginDbManager {
    pools: Arc<RwLock<HashMap<String, SqlitePool>>>,
}

impl PluginDbManager {
    pub fn new() -> Self {
        Self::default()
    }

    async fn get_or_open(&self, plugin_id: &str, plugin_dir: &Path) -> Result<SqlitePool, String> {
        if let Ok(guard) = self.pools.read() {
            if let Some(pool) = guard.get(plugin_id) {
                return Ok(pool.clone());
            }
        }
        std::fs::create_dir_all(plugin_dir)
            .map_err(|e| format!("failed to create plugin directory: {e}"))?;
        let db_path = plugin_dir.join("plugin.db");
        let options = SqliteConnectOptions::new()
            .filename(&db_path)
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal)
            .busy_timeout(Duration::from_secs(5));
        let pool = SqlitePoolOptions::new()
            .max_connections(2)
            .connect_with(options)
            .await
            .map_err(|e| format!("failed to open isolated plugin.db: {e}"))?;

        if let Ok(mut guard) = self.pools.write() {
            guard.insert(plugin_id.to_string(), pool.clone());
        }
        Ok(pool)
    }

    pub async fn query(
        &self,
        plugin_id: &str,
        plugin_dir: &Path,
        sql: &str,
        params: Vec<Value>,
    ) -> Result<Vec<Value>, String> {
        validate_plugin_sql(sql)?;
        let pool = self.get_or_open(plugin_id, plugin_dir).await?;
        let mut q = sqlx::query(sql);
        for param in params {
            q = bind_json_param(q, param);
        }
        let rows = q
            .fetch_all(&pool)
            .await
            .map_err(|e| format!("plugin db query failed: {e}"))?;
        Ok(rows.iter().map(row_to_json).collect())
    }

    pub async fn exec(
        &self,
        plugin_id: &str,
        plugin_dir: &Path,
        sql: &str,
        params: Vec<Value>,
    ) -> Result<Value, String> {
        validate_plugin_sql(sql)?;
        let pool = self.get_or_open(plugin_id, plugin_dir).await?;
        let mut q = sqlx::query(sql);
        for param in params {
            q = bind_json_param(q, param);
        }
        let done = q
            .execute(&pool)
            .await
            .map_err(|e| format!("plugin db exec failed: {e}"))?;
        Ok(json!({
            "rowsAffected": done.rows_affected(),
            "lastInsertRowid": done.last_insert_rowid(),
        }))
    }

    pub async fn close_plugin(&self, plugin_id: &str) {
        let removed = self
            .pools
            .write()
            .ok()
            .and_then(|mut guard| guard.remove(plugin_id));
        if let Some(pool) = removed {
            pool.close().await;
        }
    }
}

pub fn validate_plugin_sql(sql: &str) -> Result<(), String> {
    if sql.trim().is_empty() {
        return Err("sql statement cannot be empty".to_string());
    }
    let cleaned = strip_sql_comments(sql);
    let upper = cleaned.to_ascii_uppercase();
    for forbidden in ["ATTACH", "DETACH", "PRAGMA DATABASE_LIST", "VACUUM INTO"] {
        if contains_keyword(&upper, forbidden) {
            return Err(format!(
                "waluna.db blocked forbidden statement keyword '{forbidden}'"
            ));
        }
    }
    Ok(())
}

fn strip_sql_comments(sql: &str) -> String {
    let mut out = String::with_capacity(sql.len());
    let bytes = sql.as_bytes();
    let mut i = 0;
    let mut in_single = false;
    while i < bytes.len() {
        if !in_single && i + 1 < bytes.len() && bytes[i] == b'-' && bytes[i + 1] == b'-' {
            while i < bytes.len() && bytes[i] != b'\n' {
                i += 1;
            }
            out.push(' ');
            continue;
        }
        if !in_single && i + 1 < bytes.len() && bytes[i] == b'/' && bytes[i + 1] == b'*' {
            i += 2;
            while i + 1 < bytes.len() && !(bytes[i] == b'*' && bytes[i + 1] == b'/') {
                i += 1;
            }
            i = (i + 2).min(bytes.len());
            out.push(' ');
            continue;
        }
        if bytes[i] == b'\'' {
            in_single = !in_single;
            out.push('\'');
            i += 1;
            continue;
        }
        if in_single {
            out.push(' ');
        } else {
            out.push(bytes[i] as char);
        }
        i += 1;
    }
    out
}

fn contains_keyword(haystack: &str, keyword: &str) -> bool {
    let mut start = 0;
    while let Some(pos) = haystack[start..].find(keyword) {
        let abs = start + pos;
        let end = abs + keyword.len();
        let before_ok = abs == 0
            || !haystack.as_bytes()[abs - 1].is_ascii_alphanumeric()
                && haystack.as_bytes()[abs - 1] != b'_';
        let after_ok = end == haystack.len()
            || !haystack.as_bytes()[end].is_ascii_alphanumeric()
                && haystack.as_bytes()[end] != b'_';
        if before_ok && after_ok {
            return true;
        }
        start = abs + 1;
    }
    false
}

fn bind_json_param<'q>(
    q: sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments<'q>>,
    value: Value,
) -> sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments<'q>> {
    match value {
        Value::Null => q.bind(Option::<String>::None),
        Value::Bool(b) => q.bind(if b { 1_i64 } else { 0_i64 }),
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                q.bind(i)
            } else if let Some(f) = n.as_f64() {
                q.bind(f)
            } else {
                q.bind(n.to_string())
            }
        }
        Value::String(s) => q.bind(s),
        other => q.bind(other.to_string()),
    }
}

fn row_to_json(row: &SqliteRow) -> Value {
    let mut obj = serde_json::Map::new();
    for col in row.columns() {
        let name = col.name().to_string();
        let type_name = col.type_info().name().to_ascii_uppercase();
        let val = if let Ok(v) = row.try_get::<Option<i64>, _>(col.ordinal()) {
            match v {
                Some(i) => json!(i),
                None => Value::Null,
            }
        } else if type_name.contains("REAL") || type_name.contains("FLOAT") || type_name.contains("DOUBLE") {
            match row.try_get::<Option<f64>, _>(col.ordinal()) {
                Ok(Some(f)) => json!(f),
                _ => Value::Null,
            }
        } else if type_name.contains("BLOB") {
            match row.try_get::<Option<Vec<u8>>, _>(col.ordinal()) {
                Ok(Some(b)) => json!(base64::engine::general_purpose::STANDARD.encode(b)),
                _ => Value::Null,
            }
        } else {
            match row.try_get::<Option<String>, _>(col.ordinal()) {
                Ok(Some(s)) => json!(s),
                _ => row
                    .try_get::<Option<f64>, _>(col.ordinal())
                    .ok()
                    .flatten()
                    .map(|f| json!(f))
                    .unwrap_or(Value::Null),
            }
        };
        obj.insert(name, val);
    }
    Value::Object(obj)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_attach_even_with_comments_and_mixed_case() {
        assert!(validate_plugin_sql("ATTACH DATABASE 'x.db' AS other").is_err());
        assert!(validate_plugin_sql("/* hi */ aTtAcH 'x.db' as other").is_err());
        assert!(validate_plugin_sql("-- note\nDETACH other").is_err());
        assert!(validate_plugin_sql("CREATE TABLE items (id INTEGER PRIMARY KEY, note TEXT)").is_ok());
        assert!(validate_plugin_sql("INSERT INTO items (note) VALUES ('ATTACH inside string')").is_ok());
    }
}
