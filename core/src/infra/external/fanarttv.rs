use std::time::Duration;

use serde_json::Value;
use tracing::debug;

use crate::{
    db,
    infra::{external::metadata_cache::MetadataCacheTtls, SharedHttpClient},
};

use super::circuit_breaker::{circuit_breakers, PROVIDER_REQUEST_TIMEOUT};
use super::user_keys::read_user_keys;

const FANARTTV_API_BASE: &str = "https://webservice.fanart.tv/v3";
const FANARTTV_CACHE_TTL_SECS: u64 = 30 * 24 * 60 * 60;

#[derive(Debug, Clone, Default)]
pub struct FanartTvArtwork {
    pub logo: Option<String>,
    pub logo_matches_locale: bool,
    pub logo_is_season_specific: bool,
    pub backgrounds: Vec<String>,
    pub poster: Option<String>,
    pub poster_no_logo: Option<String>,
}

#[derive(Clone, Copy)]
enum FanartTvKind {
    Tv,
    Movie,
}

impl FanartTvKind {
    fn path(self) -> &'static str {
        match self {
            FanartTvKind::Tv => "tv",
            FanartTvKind::Movie => "movies",
        }
    }

    fn cache_label(self) -> &'static str {
        match self {
            FanartTvKind::Tv => "tv",
            FanartTvKind::Movie => "movie",
        }
    }
}

pub struct FanartTvClient {
    http: SharedHttpClient,
    api_key: Option<String>,
    client_key: Option<String>,
}

impl FanartTvClient {
    pub async fn new() -> Self {
        let user_keys = read_user_keys();
        Self {
            http: SharedHttpClient::global().await,
            api_key: read_user_key(&user_keys, &["apiKey", "api_key", "apikey"])
                .or_else(|| read_env(["FANART_TV_API_KEY", "FANARTTV_API_KEY"])),
            client_key: read_user_key(&user_keys, &["clientKey", "client_key", "clientkey"])
                .or_else(|| read_env(["FANART_TV_CLIENT_KEY", "FANARTTV_CLIENT_KEY"])),
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.api_key
            .as_ref()
            .is_some_and(|key| !key.trim().is_empty())
    }

    pub async fn fetch_best_artwork(
        &self,
        tvdb_id: Option<i32>,
        tmdb_id: Option<&str>,
        anime_type_hint: &str,
    ) -> FanartTvArtwork {
        self.fetch_best_artwork_for_season(tvdb_id, tmdb_id, anime_type_hint, None)
            .await
    }

    pub async fn fetch_best_artwork_for_season(
        &self,
        tvdb_id: Option<i32>,
        tmdb_id: Option<&str>,
        anime_type_hint: &str,
        season: Option<i32>,
    ) -> FanartTvArtwork {
        self.fetch_best_artwork_for_season_locale(tvdb_id, tmdb_id, anime_type_hint, season, "pt-BR")
            .await
    }

    pub async fn fetch_best_artwork_for_season_locale(
        &self,
        tvdb_id: Option<i32>,
        tmdb_id: Option<&str>,
        anime_type_hint: &str,
        season: Option<i32>,
        locale: &str,
    ) -> FanartTvArtwork {
        let preferred = if anime_type_hint.eq_ignore_ascii_case("movie") {
            tmdb_id
                .and_then(parse_numeric_id)
                .map(|id| (FanartTvKind::Movie, id))
                .or_else(|| tvdb_id.map(|id| (FanartTvKind::Tv, id.to_string())))
        } else {
            tvdb_id
                .map(|id| (FanartTvKind::Tv, id.to_string()))
                .or_else(|| {
                    tmdb_id
                        .and_then(parse_numeric_id)
                        .map(|id| (FanartTvKind::Movie, id))
                })
        };

        let Some((kind, id)) = preferred else {
            return FanartTvArtwork::default();
        };

        if !self.is_enabled() {
            return self
                .fetch_cached_artwork(kind, &id, season, locale)
                .await
                .unwrap_or_default();
        }

        let Some(payload) = self.fetch_payload(kind, &id).await else {
            return FanartTvArtwork::default();
        };

        artwork_from_payload_for_season_locale(kind, &payload, season, locale)
    }

    pub async fn fetch_clean_backgrounds(
        &self,
        tvdb_id: Option<i32>,
        tmdb_id: Option<&str>,
        anime_type_hint: &str,
        count: usize,
    ) -> Vec<String> {
        let mut attempts = Vec::new();
        if anime_type_hint.eq_ignore_ascii_case("movie") {
            if let Some(id) = tmdb_id.and_then(parse_numeric_id) {
                attempts.push((FanartTvKind::Movie, id));
            }
            if let Some(id) = tvdb_id {
                attempts.push((FanartTvKind::Tv, id.to_string()));
            }
        } else {
            if let Some(id) = tvdb_id {
                attempts.push((FanartTvKind::Tv, id.to_string()));
            }
            if let Some(id) = tmdb_id.and_then(parse_numeric_id) {
                attempts.push((FanartTvKind::Movie, id));
            }
        }

        let mut urls = Vec::new();
        for (kind, id) in attempts {
            let payload = if self.is_enabled() {
                self.fetch_payload(kind, &id).await
            } else {
                stale_payload(&format!("{}_{}", kind.cache_label(), id)).await
            };
            let Some(payload) = payload else {
                continue;
            };
            let fields: &[&str] = match kind {
                FanartTvKind::Tv => &["show4kbackground", "showbackground"],
                FanartTvKind::Movie => &["movie4kbackground", "moviebackground"],
            };
            for url in best_textless_urls(&payload, fields, count) {
                if !urls.contains(&url) {
                    urls.push(url);
                }
            }
            if urls.len() >= count {
                urls.truncate(count);
                break;
            }
        }
        urls
    }

    async fn fetch_cached_artwork(
        &self,
        kind: FanartTvKind,
        id: &str,
        season: Option<i32>,
        locale: &str,
    ) -> Option<FanartTvArtwork> {
        let cache_key = format!("{}_{}", kind.cache_label(), id);
        let payload = stale_payload(&cache_key).await?;
        Some(artwork_from_payload_for_season_locale(kind, &payload, season, locale))
    }

    async fn fetch_payload(&self, kind: FanartTvKind, id: &str) -> Option<Value> {
        let cache_key = format!("{}_{}", kind.cache_label(), id);
        if let Some(cached) = db::cache_get_json(
            "fanarttv",
            &cache_key,
            Some(Duration::from_secs(FANARTTV_CACHE_TTL_SECS)),
        )
        .await
        {
            return Some(cached);
        }

        let api_key = self.api_key.as_deref()?;
        let Ok(cb_permit) = circuit_breakers().fanart.try_acquire() else {
            debug!(
                "fanart.tv circuit breaker open for {} {}; returning stale or instant fallback",
                kind.cache_label(),
                id
            );
            return stale_payload(&cache_key).await;
        };

        let endpoint = format!("{}/{}/{}", FANARTTV_API_BASE, kind.path(), id);
        let mut request = self
            .http
            .get(endpoint)
            .timeout(PROVIDER_REQUEST_TIMEOUT)
            .query(&[("api_key", api_key)]);
        if let Some(client_key) = self.client_key.as_deref() {
            request = request.query(&[("client_key", client_key)]);
        }

        let response = match request.send().await {
            Ok(response) => response,
            Err(err) => {
                cb_permit.record_failure(err.to_string(), None);
                debug!(
                    "fanart.tv request failed for {} {}: {}",
                    kind.cache_label(),
                    id,
                    err
                );
                return stale_payload(&cache_key).await;
            }
        };

        let status = response.status();
        if !status.is_success() {
            cb_permit.record_status(status, response.headers());
            debug!(
                "fanart.tv returned {} for {} {}",
                status,
                kind.cache_label(),
                id
            );
            return stale_payload(&cache_key).await;
        }

        let payload = match response.json::<Value>().await {
            Ok(payload) => payload,
            Err(err) => {
                cb_permit.record_failure(err.to_string(), None);
                debug!(
                    "fanart.tv decode failed for {} {}: {}",
                    kind.cache_label(),
                    id,
                    err
                );
                return stale_payload(&cache_key).await;
            }
        };
        cb_permit.record_success();

        let _ = db::cache_set_json(
            "fanarttv",
            &cache_key,
            &payload,
            Duration::from_secs(FANARTTV_CACHE_TTL_SECS),
        )
        .await;

        Some(payload)
    }
}

async fn stale_payload(cache_key: &str) -> Option<Value> {
    db::cache_get_json_stale_within("fanarttv", cache_key, Some(MetadataCacheTtls::load().stale))
        .await
}

#[cfg(test)]
fn artwork_from_payload(kind: FanartTvKind, payload: &Value) -> FanartTvArtwork {
    artwork_from_payload_for_season(kind, payload, None)
}

#[cfg(test)]
fn artwork_from_payload_for_season(
    kind: FanartTvKind,
    payload: &Value,
    season: Option<i32>,
) -> FanartTvArtwork {
    artwork_from_payload_for_season_locale(kind, payload, season, "pt-BR")
}

fn artwork_from_payload_for_season_locale(
    kind: FanartTvKind,
    payload: &Value,
    season: Option<i32>,
    locale: &str,
) -> FanartTvArtwork {
    let preferred_lang = locale_primary_subtag(locale);
    match kind {
        FanartTvKind::Tv => {
            let season_poster = season
                .filter(|&s| s > 0)
                .and_then(|s| best_url_for_season(payload, &["seasonposter"], s, false, &preferred_lang))
                .or_else(|| best_url(payload, &["tvposter"], false, &preferred_lang));
            let season_poster_textless = season
                .filter(|&s| s > 0)
                .and_then(|s| best_textless_urls_for_season(payload, &["seasonposter"], s, 1).into_iter().next())
                .or_else(|| best_textless_urls(payload, &["tvposter"], 1).into_iter().next());
            let (logo, logo_matches_locale, logo_is_season_specific) =
                best_logo_for_season(payload, &["hdtvlogo", "clearlogo"], season, &preferred_lang);

            FanartTvArtwork {
                logo,
                logo_matches_locale,
                logo_is_season_specific,
                backgrounds: best_backgrounds_for_season(
                    payload,
                    &["show4kbackground", "showbackground"],
                    season,
                    2,
                ),
                poster: season_poster,
                poster_no_logo: season_poster_textless,
            }
        }
        FanartTvKind::Movie => {
            let (logo, logo_matches_locale) =
                best_logo_overall(payload, &["hdmovielogo", "movielogo"], &preferred_lang);
            FanartTvArtwork {
                logo,
                logo_matches_locale,
                logo_is_season_specific: false,
                backgrounds: best_textless_urls(payload, &["movie4kbackground", "moviebackground"], 2),
                poster: best_url(payload, &["movieposter"], false, &preferred_lang),
                poster_no_logo: best_textless_urls(payload, &["movieposter"], 1).into_iter().next(),
            }
        }
    }
}

fn locale_primary_subtag(locale: &str) -> String {
    locale
        .trim()
        .split(['-', '_'])
        .next()
        .unwrap_or("pt")
        .trim()
        .to_ascii_lowercase()
}

fn item_matches_preferred_lang(item: &Value, preferred_lang: &str) -> bool {
    let Some(lang) = item.get("lang").and_then(Value::as_str).map(str::trim) else {
        return false;
    };
    let lower = lang.to_ascii_lowercase();
    lower == preferred_lang || lower.starts_with(&format!("{preferred_lang}-")) || lower.starts_with(&format!("{preferred_lang}_"))
}

fn item_matches_season(item: &Value, target: i32) -> bool {
    let target_str = target.to_string();
    match item.get("season") {
        Some(Value::String(raw)) => raw.trim() == target_str,
        Some(Value::Number(num)) => num.as_i64() == Some(target as i64),
        _ => false,
    }
}

fn best_url_for_season(
    payload: &Value,
    fields: &[&str],
    season: i32,
    prefer_textless: bool,
    preferred_lang: &str,
) -> Option<String> {
    let mut scored = Vec::new();
    for field in fields {
        let Some(items) = payload.get(*field).and_then(Value::as_array) else {
            continue;
        };
        for item in items {
            if !item_matches_season(item, season) {
                continue;
            }
            let Some(url) = item.get("url").and_then(Value::as_str).map(str::trim) else {
                continue;
            };
            if url.is_empty() {
                continue;
            }
            let score = if prefer_textless {
                score_background(item)
            } else {
                score_image(item, preferred_lang)
            };
            scored.push((score, normalize_url(url)));
        }
    }
    scored.sort_by(|a, b| b.0.total_cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    scored.into_iter().next().map(|(_, url)| url)
}

fn best_textless_urls_for_season(
    payload: &Value,
    fields: &[&str],
    season: i32,
    count: usize,
) -> Vec<String> {
    let mut scored = Vec::new();
    for field in fields {
        let Some(items) = payload.get(*field).and_then(Value::as_array) else {
            continue;
        };
        for item in items {
            if !item_matches_season(item, season) || !is_textless_fanart_lang(item) {
                continue;
            }
            let Some(url) = item.get("url").and_then(Value::as_str).map(str::trim) else {
                continue;
            };
            if url.is_empty() {
                continue;
            }
            let likes = item
                .get("likes")
                .and_then(|value| value.as_f64().or_else(|| value.as_str()?.parse().ok()))
                .unwrap_or(0.0);
            scored.push((likes, normalize_url(url)));
        }
    }
    scored.sort_by(|a, b| b.0.total_cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    scored.dedup_by(|a, b| a.1 == b.1);
    scored.into_iter().take(count).map(|(_, url)| url).collect()
}

fn best_logo_overall(payload: &Value, fields: &[&str], preferred_lang: &str) -> (Option<String>, bool) {
    let mut scored = Vec::new();
    for field in fields {
        let Some(items) = payload.get(*field).and_then(Value::as_array) else {
            continue;
        };
        for item in items {
            let Some(url) = item.get("url").and_then(Value::as_str).map(str::trim) else {
                continue;
            };
            if url.is_empty() {
                continue;
            }
            let matches_locale = item_matches_preferred_lang(item, preferred_lang);
            let score = score_image(item, preferred_lang);
            scored.push((score, matches_locale, normalize_url(url)));
        }
    }
    scored.sort_by(|a, b| b.0.total_cmp(&a.0).then_with(|| a.2.cmp(&b.2)));
    match scored.into_iter().next() {
        Some((_, matches_locale, url)) => (Some(url), matches_locale),
        None => (None, false),
    }
}

fn best_logo_for_season(
    payload: &Value,
    fields: &[&str],
    season: Option<i32>,
    preferred_lang: &str,
) -> (Option<String>, bool, bool) {
    if let Some(target) = season.filter(|&s| s > 0) {
        let mut season_items = Vec::new();
        for field in fields {
            let Some(items) = payload.get(*field).and_then(Value::as_array) else {
                continue;
            };
            for item in items {
                if !item_matches_season(item, target) {
                    continue;
                }
                let Some(url) = item.get("url").and_then(Value::as_str).map(str::trim) else {
                    continue;
                };
                if url.is_empty() {
                    continue;
                }
                season_items.push((
                    score_image(item, preferred_lang),
                    item_matches_preferred_lang(item, preferred_lang),
                    normalize_url(url),
                ));
            }
        }
        season_items.sort_by(|a, b| b.0.total_cmp(&a.0).then_with(|| a.2.cmp(&b.2)));
        if let Some((_, true, url)) = season_items.iter().find(|(_, matches, _)| *matches).cloned() {
            return (Some(url), true, true);
        }
        let (overall_url, overall_matches_locale) = best_logo_overall(payload, fields, preferred_lang);
        if overall_matches_locale && overall_url.is_some() {
            return (overall_url, true, false);
        }
        if let Some((_, _, url)) = season_items.into_iter().next() {
            return (Some(url), false, true);
        }
        return (overall_url, false, false);
    }

    let (url, matches_locale) = best_logo_overall(payload, fields, preferred_lang);
    (url, matches_locale, false)
}

fn best_backgrounds_for_season(
    payload: &Value,
    fields: &[&str],
    season: Option<i32>,
    count: usize,
) -> Vec<String> {
    if let Some(target) = season.filter(|&s| s > 0) {
        let exact = best_textless_urls_for_season(payload, fields, target, count);
        if !exact.is_empty() {
            return exact;
        }
    }
    let all = best_textless_urls(payload, fields, 12);
    if all.is_empty() {
        return all;
    }
    if let Some(target) = season.filter(|&s| s > 1) {
        let offset = ((target - 1) as usize) % all.len();
        return all
            .iter()
            .cycle()
            .skip(offset)
            .take(count.min(all.len()))
            .cloned()
            .collect();
    }
    all.into_iter().take(count).collect()
}

fn read_env<const N: usize>(keys: [&str; N]) -> Option<String> {
    keys.into_iter()
        .find_map(|key| std::env::var(key).ok())
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

fn read_user_key(config: &Option<Value>, field_names: &[&str]) -> Option<String> {
    let root = config.as_ref()?;
    let fanart = root
        .get("fanarttv")
        .or_else(|| root.get("fanartTv"))
        .or_else(|| root.get("fanart_tv"))
        .unwrap_or(root);

    for field in field_names {
        if let Some(value) = fanart.get(*field).and_then(Value::as_str) {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }

    None
}

fn parse_numeric_id(value: &str) -> Option<String> {
    let digits: String = value.chars().filter(|ch| ch.is_ascii_digit()).collect();
    (!digits.is_empty()).then_some(digits)
}

fn is_textless_fanart_lang(item: &Value) -> bool {
    matches!(
        item.get("lang").and_then(Value::as_str).map(str::trim),
        None | Some("") | Some("00")
    )
}

fn best_textless_urls(payload: &Value, fields: &[&str], count: usize) -> Vec<String> {
    let mut scored = Vec::new();

    for field in fields {
        let Some(items) = payload.get(*field).and_then(Value::as_array) else {
            continue;
        };

        for item in items {
            if !is_textless_fanart_lang(item) {
                continue;
            }
            let Some(url) = item.get("url").and_then(Value::as_str) else {
                continue;
            };
            let url = url.trim();
            if url.is_empty() {
                continue;
            }
            let likes = item
                .get("likes")
                .and_then(|value| value.as_f64().or_else(|| value.as_str()?.parse().ok()))
                .unwrap_or(0.0);
            scored.push((likes, normalize_url(url)));
        }
    }

    scored.sort_by(|a, b| b.0.total_cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    scored.dedup_by(|a, b| a.1 == b.1);
    scored.into_iter().take(count).map(|(_, url)| url).collect()
}

fn best_url(payload: &Value, fields: &[&str], prefer_textless: bool, preferred_lang: &str) -> Option<String> {
    best_urls(payload, fields, 1, prefer_textless, preferred_lang)
        .into_iter()
        .next()
}

fn best_urls(
    payload: &Value,
    fields: &[&str],
    count: usize,
    prefer_textless: bool,
    preferred_lang: &str,
) -> Vec<String> {
    let mut scored = Vec::new();

    for field in fields {
        let Some(items) = payload.get(*field).and_then(Value::as_array) else {
            continue;
        };

        for item in items {
            let Some(url) = item.get("url").and_then(Value::as_str) else {
                continue;
            };
            let url = url.trim();
            if url.is_empty() {
                continue;
            }
            let score = if prefer_textless {
                score_background(item)
            } else {
                score_image(item, preferred_lang)
            };
            scored.push((score, normalize_url(url)));
        }
    }

    scored.sort_by(|a, b| b.0.total_cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    scored.dedup_by(|a, b| a.1 == b.1);
    scored.into_iter().take(count).map(|(_, url)| url).collect()
}

fn score_background(item: &Value) -> f64 {
    let likes = item
        .get("likes")
        .and_then(|value| value.as_f64().or_else(|| value.as_str()?.parse().ok()))
        .unwrap_or(0.0);

    let lang_score = match item.get("lang").and_then(Value::as_str).map(str::trim) {
        None | Some("") | Some("00") => 100.0,
        Some(_) => 10.0,
    };

    lang_score + likes
}

fn score_image(item: &Value, preferred_lang: &str) -> f64 {
    let likes = item
        .get("likes")
        .and_then(|value| value.as_f64().or_else(|| value.as_str()?.parse().ok()))
        .unwrap_or(0.0);

    let lang_score = if item_matches_preferred_lang(item, preferred_lang) {
        10_000.0
    } else {
        match item.get("lang").and_then(Value::as_str).map(str::trim) {
            Some("en") => 5_000.0,
            None | Some("") | Some("00") => 3_000.0,
            Some("ja") => 1_500.0,
            Some(_) => 100.0,
        }
    };

    lang_score + likes
}

fn normalize_url(url: &str) -> String {
    if let Some(rest) = url.strip_prefix("http://") {
        format!("https://{}", rest)
    } else {
        url.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn backgrounds_prefer_textless_fanart_over_language_tagged_ones() {
        let payload = json!({
            "showbackground": [
                { "url": "http://assets.fanart.tv/en-bg.jpg", "lang": "en", "likes": "25" },
                { "url": "http://assets.fanart.tv/clean-bg.jpg", "lang": "00", "likes": "2" }
            ]
        });

        let artwork = artwork_from_payload(FanartTvKind::Tv, &payload);
        assert_eq!(
            artwork.backgrounds,
            vec!["https://assets.fanart.tv/clean-bg.jpg".to_string()]
        );
    }

    #[test]
    fn season_aware_fanart_picks_season_logo_poster_and_distinct_background() {
        let payload = json!({
            "hdtvlogo": [
                { "url": "http://assets.fanart.tv/s1-logo.png", "lang": "en", "likes": "9" },
                { "url": "http://assets.fanart.tv/s2-logo.png", "lang": "en", "likes": "1", "season": "2" }
            ],
            "show4kbackground": [
                { "url": "http://assets.fanart.tv/bg1.jpg", "lang": "00", "likes": "10" },
                { "url": "http://assets.fanart.tv/bg2.jpg", "lang": "00", "likes": "5" }
            ],
            "seasonposter": [
                { "url": "http://assets.fanart.tv/s2-poster.jpg", "lang": "en", "season": "2" }
            ]
        });

        let s2 = artwork_from_payload_for_season(FanartTvKind::Tv, &payload, Some(2));
        assert_eq!(s2.logo.as_deref(), Some("https://assets.fanart.tv/s2-logo.png"));
        assert!(s2.logo_is_season_specific);
        assert_eq!(s2.poster.as_deref(), Some("https://assets.fanart.tv/s2-poster.jpg"));
        assert_eq!(s2.backgrounds.first().map(String::as_str), Some("https://assets.fanart.tv/bg2.jpg"));
    }

    #[test]
    fn preferred_language_logo_beats_popular_english_logos() {
        let payload = json!({
            "hdtvlogo": [
                { "url": "http://assets.fanart.tv/en-popular.png", "lang": "en", "likes": "25", "season": "2" },
                { "url": "http://assets.fanart.tv/pt-root.png", "lang": "pt", "likes": "0" }
            ]
        });

        let s2 = artwork_from_payload_for_season_locale(FanartTvKind::Tv, &payload, Some(2), "pt-BR");
        assert_eq!(s2.logo.as_deref(), Some("https://assets.fanart.tv/pt-root.png"));
        assert!(s2.logo_matches_locale);
        assert!(!s2.logo_is_season_specific);

        let with_pt_season = json!({
            "hdtvlogo": [
                { "url": "http://assets.fanart.tv/pt-root.png", "lang": "pt", "likes": "5" },
                { "url": "http://assets.fanart.tv/pt-s2.png", "lang": "pt", "likes": "0", "season": "2" }
            ]
        });
        let s2_pt = artwork_from_payload_for_season_locale(
            FanartTvKind::Tv,
            &with_pt_season,
            Some(2),
            "pt-BR",
        );
        assert_eq!(s2_pt.logo.as_deref(), Some("https://assets.fanart.tv/pt-s2.png"));
        assert!(s2_pt.logo_matches_locale);
        assert!(s2_pt.logo_is_season_specific);
    }
}
