pub mod cache;
pub mod client;

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, RwLock};

use chrono::Utc;
use futures::StreamExt;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use tokio::io::AsyncWriteExt;
use tracing::{debug, warn};

use crate::api::handlers::settings::load_ost_settings;

pub use cache::{
    clear_ost_cache, enforce_ost_lru_limit, get_cached_media, get_ost_cache_stats, is_valid_kid,
    ost_cache_dir, parse_byte_range, touch_media_last_played, OstCacheStats,
};
pub use client::{
    file_extension_or_default, guess_ost_content_type, upstream_hardsub_url, upstream_media_url,
    AnimeTitleHints, MediaHint, OstLyricLine, OstLyricSyllable, OstTrack, OstTrackGroups,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OstAnimePayload {
    pub anime_id: i64,
    pub source: &'static str,
    pub enabled: bool,
    pub stale: bool,
    pub openings: Vec<OstTrack>,
    pub endings: Vec<OstTrack>,
    pub inserts: Vec<OstTrack>,
    pub total_tracks: usize,
}

#[derive(Clone)]
pub struct OstManager {
    db_pool: SqlitePool,
    cache_dir: PathBuf,
    api_http: reqwest::Client,
    stream_http: reqwest::Client,
    in_flight_downloads: Arc<Mutex<HashSet<String>>>,
    media_hints: Arc<RwLock<HashMap<String, MediaHint>>>,
    lyrics_cache: Arc<RwLock<HashMap<String, Vec<OstLyricLine>>>>,
}

impl OstManager {
    pub fn new(db_pool: SqlitePool, cache_dir: PathBuf) -> Self {
        Self {
            db_pool,
            cache_dir,
            api_http: client::build_kara_http_client(),
            stream_http: client::build_kara_stream_client(),
            in_flight_downloads: Arc::new(Mutex::new(HashSet::new())),
            media_hints: Arc::new(RwLock::new(HashMap::new())),
            lyrics_cache: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    pub fn db_pool(&self) -> &SqlitePool {
        &self.db_pool
    }

    pub fn cache_dir(&self) -> &PathBuf {
        &self.cache_dir
    }

    pub fn stream_client(&self) -> &reqwest::Client {
        &self.stream_http
    }

    pub async fn settings(&self) -> crate::api::handlers::settings::OstSettings {
        load_ost_settings(&self.db_pool).await
    }

    /// Returns grouped soundtrack metadata for `anime_id` using 7-day SQLite cache
    /// (`stale-while-revalidate` / `stale-if-error`). Never downloads media files.
    pub async fn get_anime_soundtracks(
        &self,
        anime_id: i64,
        titles: AnimeTitleHints,
    ) -> OstAnimePayload {
        let settings = self.settings().await;
        if !settings.enable_ost_player {
            return OstAnimePayload {
                anime_id,
                source: "kara.moe",
                enabled: false,
                stale: false,
                openings: Vec::new(),
                endings: Vec::new(),
                inserts: Vec::new(),
                total_tracks: 0,
            };
        }

        let now = Utc::now().timestamp();
        let cached_entry = cache::get_cached_anime_tracks(&self.db_pool, anime_id).await;

        let (mut groups, stale) = match cached_entry {
            Some(entry) if entry.is_fresh(now) => (entry.groups, false),
            Some(stale_entry) => {
                // Expired cache: try revalidating from kara.moe, serve stale cleanly on any error
                match client::fetch_anime_tracks_from_kara_moe(&self.api_http, anime_id, &titles)
                    .await
                {
                    Ok(fresh) => {
                        let _ = cache::put_cached_anime_tracks(&self.db_pool, anime_id, &fresh)
                            .await;
                        (fresh, false)
                    }
                    Err(err) => {
                        debug!(%err, anime_id, "kara.moe revalidation failed; serving stale cache");
                        (stale_entry.groups, true)
                    }
                }
            }
            None => {
                match client::fetch_anime_tracks_from_kara_moe(&self.api_http, anime_id, &titles)
                    .await
                {
                    Ok(fresh) => {
                        let _ = cache::put_cached_anime_tracks(&self.db_pool, anime_id, &fresh)
                            .await;
                        (fresh, false)
                    }
                    Err(err) => {
                        debug!(%err, anime_id, "kara.moe lookup failed with no cached entry");
                        (OstTrackGroups::default(), false)
                    }
                }
            }
        };

        // Populate media hints map, backfill preview_url for legacy cached rows & annotate `cached` flag
        let cached_kids = cache::get_completed_media_kids(&self.db_pool).await;
        if let Ok(mut hints) = self.media_hints.write() {
            for track in groups.all_tracks_mut() {
                track.cached = cached_kids.contains(&track.kid)
                    || cached_kids.contains(&format!("{}_hardsub", track.kid));
                if track.preview_url.is_none() && track.media_is_video {
                    track.preview_url = client::derive_preview_url(
                        &track.kid,
                        track.media_is_video,
                        None,
                        track.hardsub_file.as_deref(),
                    );
                }
                hints.insert(
                    track.kid.clone(),
                    MediaHint {
                        mediafile: track.mediafile.clone(),
                        hardsub_file: track.hardsub_file.clone(),
                    },
                );
            }
        } else {
            for track in groups.all_tracks_mut() {
                track.cached = cached_kids.contains(&track.kid)
                    || cached_kids.contains(&format!("{}_hardsub", track.kid));
                if track.preview_url.is_none() && track.media_is_video {
                    track.preview_url = client::derive_preview_url(
                        &track.kid,
                        track.media_is_video,
                        None,
                        track.hardsub_file.as_deref(),
                    );
                }
            }
        }

        let total_tracks = groups.total_count();
        OstAnimePayload {
            anime_id,
            source: "kara.moe",
            enabled: true,
            stale,
            openings: groups.openings,
            endings: groups.endings,
            inserts: groups.inserts,
            total_tracks,
        }
    }

    pub async fn resolve_media_hint(&self, kid: &str) -> Result<MediaHint, String> {
        if let Ok(guard) = self.media_hints.read() {
            if let Some(hint) = guard.get(kid) {
                return Ok(hint.clone());
            }
        }
        if let Some(hint) = cache::find_media_hint_in_db(&self.db_pool, kid).await {
            if let Ok(mut guard) = self.media_hints.write() {
                guard.insert(kid.to_string(), hint.clone());
            }
            return Ok(hint);
        }
        let hint = client::fetch_kara_media_hint(&self.api_http, kid).await?;
        if let Ok(mut guard) = self.media_hints.write() {
            guard.insert(kid.to_string(), hint.clone());
        }
        Ok(hint)
    }

    /// Spawns a deduplicated background download that writes the full upstream file into
    /// `<cache_dir>/ost/<cache_key>.part`, atomically renames to `<cache_key>.<ext>`,
    /// marks `completed = 1` in SQLite, and runs LRU eviction.
    pub fn spawn_background_cache_download(
        &self,
        cache_key: String,
        upstream_url: String,
        ext: String,
        fallback_content_type: String,
        max_mb: u64,
    ) {
        if max_mb == 0 {
            return;
        }
        {
            let mut guard = self
                .in_flight_downloads
                .lock()
                .unwrap_or_else(|p| p.into_inner());
            if !guard.insert(cache_key.clone()) {
                return;
            }
        }

        let pool = self.db_pool.clone();
        let cache_dir = self.cache_dir.clone();
        let http = self.stream_http.clone();
        let in_flight = Arc::clone(&self.in_flight_downloads);

        tokio::spawn(async move {
            let result = download_and_commit_ost(
                &pool,
                &cache_dir,
                &http,
                &cache_key,
                &upstream_url,
                &ext,
                &fallback_content_type,
                max_mb,
            )
            .await;

            if let Err(err) = result {
                debug!(%err, key = %cache_key, "Background OST cache download skipped/failed");
            }

            let mut guard = in_flight.lock().unwrap_or_else(|p| p.into_inner());
            guard.remove(&cache_key);
        });
    }

    pub async fn get_lyrics(&self, kid: &str) -> Result<Vec<OstLyricLine>, String> {
        if let Ok(guard) = self.lyrics_cache.read() {
            if let Some(lines) = guard.get(kid) {
                return Ok(lines.clone());
            }
        }
        let settings = self.settings().await;
        if !settings.enable_ost_player {
            return Ok(Vec::new());
        }
        let lines = client::fetch_kara_lyrics(&self.api_http, kid).await?;
        if let Ok(mut guard) = self.lyrics_cache.write() {
            if guard.len() > 128 {
                guard.clear();
            }
            guard.insert(kid.to_string(), lines.clone());
        }
        Ok(lines)
    }

    pub async fn cache_stats(&self) -> OstCacheStats {
        let settings = self.settings().await;
        cache::get_ost_cache_stats(&self.db_pool, settings.ost_cache_max_mb).await
    }

    pub async fn clear_cache(&self) -> Result<(u64, u64), sqlx::Error> {
        cache::clear_ost_cache(&self.db_pool, &self.cache_dir).await
    }
}

async fn download_and_commit_ost(
    pool: &SqlitePool,
    cache_dir: &PathBuf,
    http: &reqwest::Client,
    cache_key: &str,
    upstream_url: &str,
    ext: &str,
    fallback_content_type: &str,
    max_mb: u64,
) -> Result<(), String> {
    // Double-check if completed meanwhile
    if let Some(existing) = cache::get_cached_media(pool, cache_key).await {
        if tokio::fs::try_exists(&existing.file_path).await.unwrap_or(false) {
            return Ok(());
        }
    }

    let ost_dir = cache::ost_cache_dir(cache_dir);
    tokio::fs::create_dir_all(&ost_dir)
        .await
        .map_err(|e| format!("create ost cache dir: {e}"))?;

    let response = http
        .get(upstream_url)
        .send()
        .await
        .map_err(|e| format!("upstream fetch: {e}"))?;

    if !response.status().is_success() {
        return Err(format!("upstream HTTP {}", response.status().as_u16()));
    }

    if let Some(len) = response.content_length() {
        if len > cache::MAX_SINGLE_OST_CACHE_BYTES {
            return Err("OST file exceeds safety size cap".to_string());
        }
    }

    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.split(';').next().unwrap_or(s).trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| fallback_content_type.to_string());

    let part_path = cache::unique_part_path(&ost_dir, cache_key);
    let final_path = ost_dir.join(format!("{cache_key}.{ext}"));

    let mut file = tokio::fs::File::create(&part_path)
        .await
        .map_err(|e| format!("create part file: {e}"))?;

    let mut written: u64 = 0;
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = match chunk {
            Ok(c) => c,
            Err(e) => {
                let _ = tokio::fs::remove_file(&part_path).await;
                return Err(format!("stream read error: {e}"));
            }
        };
        written = written.saturating_add(chunk.len() as u64);
        if written > cache::MAX_SINGLE_OST_CACHE_BYTES {
            let _ = tokio::fs::remove_file(&part_path).await;
            return Err("OST stream exceeded safety cap".to_string());
        }
        if let Err(e) = file.write_all(&chunk).await {
            let _ = tokio::fs::remove_file(&part_path).await;
            return Err(format!("part write error: {e}"));
        }
    }

    if written == 0 {
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err("empty OST stream".to_string());
    }

    if let Err(e) = file.flush().await {
        let _ = tokio::fs::remove_file(&part_path).await;
        return Err(format!("flush error: {e}"));
    }
    drop(file);

    if let Err(e) = cache::commit_cached_media(
        pool,
        cache_key,
        &part_path,
        &final_path,
        &content_type,
        written,
        max_mb,
    )
    .await
    {
        let _ = tokio::fs::remove_file(&part_path).await;
        warn!(%e, key = %cache_key, "Failed committing cached OST");
        return Err(format!("commit error: {e}"));
    }

    debug!(key = %cache_key, bytes = written, "Cached OST media to disk");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::handlers::settings::set_ost_settings_for_test;
    use client::{KaraExternalDbIds, KaraItem, KaraNamedTag, KaraSeriesRef, KaraTag};
    use sqlx::sqlite::SqlitePoolOptions;

    async fn test_pool() -> SqlitePool {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        crate::db::run_migrations(&pool).await.unwrap();
        pool
    }

    #[test]
    fn series_tag_matching_prefers_anilist_id_and_rejects_wrong_season() {
        let tags = vec![
            KaraTag {
                tid: "s1-tid".into(),
                name: "Sôsô no Frieren".into(),
                short: None,
                aliases: vec!["Sousou".into()],
                i18n: [
                    ("eng".into(), "Frieren: Beyond Journey's End".into()),
                    ("jpn".into(), "葬送のフリーレン".into()),
                ]
                .into_iter()
                .collect(),
                external_database_ids: Some(KaraExternalDbIds {
                    anilist: Some(154587),
                    myanimelist: Some(52991),
                }),
            },
            KaraTag {
                tid: "s2-tid".into(),
                name: "Sôsô no Frieren 2nd Season".into(),
                short: None,
                aliases: vec!["S2".into()],
                i18n: [("eng".into(), "Frieren: Beyond Journey's End Season 2".into())]
                    .into_iter()
                    .collect(),
                external_database_ids: Some(KaraExternalDbIds {
                    anilist: Some(182255),
                    myanimelist: Some(59978),
                }),
            },
        ];

        let hints = AnimeTitleHints {
            romaji: Some("Sousou no Frieren".into()),
            english: Some("Frieren: Beyond Journey's End".into()),
            native: Some("葬送のフリーレン".into()),
        };

        // Exact AniList ID match picks S1
        let m1 = client::select_best_series_tag(&tags, 154587, &hints).unwrap();
        assert_eq!(m1.tid, "s1-tid");

        // Asking for an unrelated anime_id must NOT false-match tags bound to different AniList IDs
        let m_other = client::select_best_series_tag(&tags, 999999, &hints);
        assert!(m_other.is_none());

        // Without external AniList ID on tag, diacritic-normalized Romaji matches cleanly
        let mut untagged = tags[0].clone();
        untagged.external_database_ids = None;
        let untagged_list = [untagged];
        let m_norm = client::select_best_series_tag(&untagged_list, 999999, &hints).unwrap();
        assert_eq!(m_norm.tid, "s1-tid");
    }

    #[test]
    fn groups_openings_endings_inserts_and_filters_instrumental_duplicates() {
        let make_item = |kid: &str, title: &str, st: &str, order: Option<i64>, ver: Option<&str>| {
            KaraItem {
                kid: kid.into(),
                titles: [("eng".into(), title.into())].into_iter().collect(),
                titles_default_language: Some("eng".into()),
                songorder: order,
                duration: Some(90.4),
                mediafile: format!("{kid}.mp4"),
                mediasize: Some(1234567),
                hardsubbed_mediafile: Some(format!("{kid}.1234567.abcdef.mp4")),
                songtypes: vec![KaraNamedTag {
                    name: st.into(),
                    short: Some(st.into()),
                }],
                singers: vec![KaraNamedTag {
                    name: "YOASOBI".into(),
                    short: None,
                }],
                singergroups: vec![],
                series: vec![KaraSeriesRef {
                    tid: "s1".into(),
                    name: "Sôsô no Frieren".into(),
                    i18n: HashMap::new(),
                    aliases: vec![],
                    external_database_ids: None,
                }],
                versions: ver
                    .map(|v| {
                        vec![KaraNamedTag {
                            name: v.into(),
                            short: None,
                        }]
                    })
                    .unwrap_or_default(),
            }
        };

        let grouped = client::group_and_normalize_tracks(vec![
            make_item("k2", "Haru", "OP", Some(2), None),
            make_item("k1", "Yuusha", "OP", Some(1), None),
            make_item("k1-inst", "Yuusha", "OP", Some(1), Some("Off Vocal")),
            make_item("k3", "Anytime Anywhere", "ED", Some(1), None),
            make_item("k4", "bliss", "AUDIO", None, Some("Full")),
        ]);

        assert_eq!(grouped.openings.len(), 2);
        assert_eq!(grouped.openings[0].badge, "OP 1");
        assert_eq!(grouped.openings[0].title, "Yuusha");
        assert_eq!(grouped.openings[1].badge, "OP 2");
        assert_eq!(grouped.endings.len(), 1);
        assert_eq!(grouped.endings[0].badge, "ED 1");
        assert_eq!(grouped.inserts.len(), 1);
        assert_eq!(grouped.inserts[0].title, "bliss");
    }

    #[tokio::test]
    async fn lru_eviction_removes_least_recently_played_tracks() {
        let pool = test_pool().await;
        let n: u64 = rand::random();
        let temp_dir = std::env::temp_dir().join(format!("waluna_ost_lru_{n:016x}"));
        let ost_dir = ost_cache_dir(&temp_dir);
        tokio::fs::create_dir_all(&ost_dir).await.unwrap();

        for (kid, size, ts) in [
            ("track-old", 600_000_u64, 100_i64),
            ("track-mid", 600_000_u64, 200_i64),
            ("track-new", 600_000_u64, 300_i64),
        ] {
            let part = ost_dir.join(format!("{kid}.part"));
            let final_p = ost_dir.join(format!("{kid}.mp4"));
            tokio::fs::write(&part, vec![0xAB; 64]).await.unwrap();
            cache::commit_cached_media(&pool, kid, &part, &final_p, "video/mp4", size, 0)
                .await
                .unwrap();
            sqlx::query("UPDATE ost_media_cache SET last_played_at = ? WHERE kid = ?")
                .bind(ts)
                .bind(kid)
                .execute(&pool)
                .await
                .unwrap();
        }

        // Cap at 1_000_000 bytes -> must evict track-old and track-mid, leaving track-new (600_000 B)
        let evicted = enforce_ost_lru_limit(&pool, 1_000_000).await.unwrap();
        assert_eq!(evicted, 2);
        assert!(get_cached_media(&pool, "track-old").await.is_none());
        assert!(get_cached_media(&pool, "track-mid").await.is_none());
        assert!(get_cached_media(&pool, "track-new").await.is_some());

        let stats = get_ost_cache_stats(&pool, 500).await;
        assert_eq!(stats.track_count, 1);
        assert_eq!(stats.total_bytes, 600_000);

        let _ = tokio::fs::remove_dir_all(&temp_dir).await;
    }

    #[tokio::test]
    async fn disabled_setting_returns_empty_without_remote_requests() {
        let pool = test_pool().await;
        set_ost_settings_for_test(&pool, false, 500).await;
        let temp_dir = std::env::temp_dir().join("waluna_ost_disabled_test");
        let mgr = OstManager::new(pool, temp_dir);

        let payload = mgr
            .get_anime_soundtracks(
                154587,
                AnimeTitleHints {
                    romaji: Some("Sousou no Frieren".into()),
                    english: None,
                    native: None,
                },
            )
            .await;

        assert!(!payload.enabled);
        assert_eq!(payload.total_tracks, 0);
    }

    #[test]
    fn byte_range_parser_handles_standard_and_suffix_ranges() {
        assert_eq!(parse_byte_range("bytes=0-99", 1000), Some((0, 99)));
        assert_eq!(parse_byte_range("bytes=500-", 1000), Some((500, 999)));
        assert_eq!(parse_byte_range("bytes=-200", 1000), Some((800, 999)));
        assert_eq!(parse_byte_range("bytes=1000-", 1000), None);
        assert_eq!(parse_byte_range("bytes=200-100", 1000), None);
    }
}
