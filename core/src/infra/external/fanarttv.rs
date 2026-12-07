use std::time::Duration;

use serde_json::Value;
use tracing::debug;

use crate::{
    db,
    infra::{external::metadata_cache::MetadataCacheTtls, SharedHttpClient},
};

use super::user_keys::read_user_keys;

const FANARTTV_API_BASE: &str = "https://webservice.fanart.tv/v3";
const FANARTTV_CACHE_TTL_SECS: u64 = 30 * 24 * 60 * 60;

#[derive(Debug, Clone, Default)]
pub struct FanartTvArtwork {
    pub logo: Option<String>,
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
                .fetch_cached_artwork(kind, &id)
                .await
                .unwrap_or_default();
        }

        let Some(payload) = self.fetch_payload(kind, &id).await else {
            return FanartTvArtwork::default();
        };

        artwork_from_payload(kind, &payload)
    }

    async fn fetch_cached_artwork(&self, kind: FanartTvKind, id: &str) -> Option<FanartTvArtwork> {
        let cache_key = format!("{}_{}", kind.cache_label(), id);
        let payload = stale_payload(&cache_key).await?;
        Some(artwork_from_payload(kind, &payload))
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
        let endpoint = format!("{}/{}/{}", FANARTTV_API_BASE, kind.path(), id);
        let mut request = self.http.get(endpoint).query(&[("api_key", api_key)]);
        if let Some(client_key) = self.client_key.as_deref() {
            request = request.query(&[("client_key", client_key)]);
        }

        let response = match request.send().await {
            Ok(response) => response,
            Err(err) => {
                debug!(
                    "fanart.tv request failed for {} {}: {}",
                    kind.cache_label(),
                    id,
                    err
                );
                return stale_payload(&cache_key).await;
            }
        };

        if !response.status().is_success() {
            debug!(
                "fanart.tv returned {} for {} {}",
                response.status(),
                kind.cache_label(),
                id
            );
            return stale_payload(&cache_key).await;
        }

        let payload = match response.json::<Value>().await {
            Ok(payload) => payload,
            Err(err) => {
                debug!(
                    "fanart.tv decode failed for {} {}: {}",
                    kind.cache_label(),
                    id,
                    err
                );
                return stale_payload(&cache_key).await;
            }
        };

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

fn artwork_from_payload(kind: FanartTvKind, payload: &Value) -> FanartTvArtwork {
    match kind {
        FanartTvKind::Tv => FanartTvArtwork {
            logo: best_url(payload, &["clearlogo", "hdtvlogo"], false),
            backgrounds: best_textless_urls(payload, &["showbackground"], 2),
            poster: best_url(payload, &["tvposter"], false),
            poster_no_logo: best_textless_urls(payload, &["tvposter"], 1).into_iter().next(),
        },
        FanartTvKind::Movie => FanartTvArtwork {
            logo: best_url(payload, &["hdmovielogo", "movielogo"], false),
            backgrounds: best_textless_urls(payload, &["moviebackground"], 2),
            poster: best_url(payload, &["movieposter"], false),
            poster_no_logo: best_textless_urls(payload, &["movieposter"], 1).into_iter().next(),
        },
    }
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

fn best_url(payload: &Value, fields: &[&str], prefer_textless: bool) -> Option<String> {
    best_urls(payload, fields, 1, prefer_textless)
        .into_iter()
        .next()
}

fn best_urls(
    payload: &Value,
    fields: &[&str],
    count: usize,
    prefer_textless: bool,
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
                score_image(item)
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

fn score_image(item: &Value) -> f64 {
    let likes = item
        .get("likes")
        .and_then(|value| value.as_f64().or_else(|| value.as_str()?.parse().ok()))
        .unwrap_or(0.0);

    let lang_score = match item.get("lang").and_then(Value::as_str) {
        Some("pt") => 55.0,
        Some("en") => 50.0,
        None | Some("") => 35.0,
        Some("ja") => 18.0,
        Some(_) => 5.0,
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
}
