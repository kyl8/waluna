use std::{
    collections::{HashMap, HashSet},
    time::Duration,
};

use axum::{
    extract::{Path, Query},
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};
use tracing::warn;

use crate::{
    db,
    domain::{adapters, enrichment::localization, models::*},
    error::{AppError, AppResult},
    infra::{external::provider_guard, SharedHttpClient},
};

const ANILIST_ENDPOINT: &str = "https://graphql.anilist.co";
const ANILIST_PROVIDER: &str = "anilist";
const RECOMMENDATION_CACHE_TTL: Duration = Duration::from_secs(6 * 60 * 60);
const ANILIST_RECOMMENDATION_MAX_CONCURRENT: usize = 2;
const MAX_HYBRID_PAGES: usize = 4;
const MAX_RECOMMENDATIONS_POOL: usize = 180;

#[derive(Debug, Deserialize)]
pub struct RecommendationQuery {
    pub limit: Option<usize>,
    pub offset: Option<usize>,
}

/// GET /anime/:id/recommendations
pub async fn get_recommendations(
    Path(id): Path<i32>,
    Query(query): Query<RecommendationQuery>,
) -> AppResult<impl IntoResponse> {
    let limit = query.limit.unwrap_or(18).clamp(1, 36);
    let offset = query.offset.unwrap_or(0).min(MAX_RECOMMENDATIONS_POOL);
    let cache_key = recommendation_cache_key(id);

    if let Some(pool) = db::cache_get_json(
        "recommendations",
        &cache_key,
        Some(RECOMMENDATION_CACHE_TTL),
    )
    .await
    {
        if !pool_needs_expansion(&pool, offset, limit) {
            let mut resp = slice_recommendations_response(&pool, true, offset, limit);
            hydrate_recommendations_pt_br(&mut resp).await;
            return Ok(Json(resp));
        }
    }

    let refresh_lock = provider_guard::request_lock(format!("recommendations:{}", cache_key)).await;
    let _refresh_guard = refresh_lock.lock().await;

    if let Some(mut pool) = db::cache_get_json(
        "recommendations",
        &cache_key,
        Some(RECOMMENDATION_CACHE_TTL),
    )
    .await
    {
        if !pool_needs_expansion(&pool, offset, limit) {
            let mut resp = slice_recommendations_response(&pool, true, offset, limit);
            hydrate_recommendations_pt_br(&mut resp).await;
            return Ok(Json(resp));
        }
        if expand_pool_next_page(id, &mut pool).await {
            let _ = db::cache_set_json(
                "recommendations",
                &cache_key,
                &pool,
                RECOMMENDATION_CACHE_TTL,
            )
            .await;
        }
        let mut resp = slice_recommendations_response(&pool, true, offset, limit);
        hydrate_recommendations_pt_br(&mut resp).await;
        return Ok(Json(resp));
    }

    let stale_cache = db::cache_get_json_stale_within(
        "recommendations",
        &cache_key,
        Some(crate::infra::external::metadata_cache::MetadataCacheTtls::load().stale),
    )
    .await;

    let source = match fetch_source_snapshot(id).await {
        Ok(source) => source,
        Err(err) => {
            if let Some(cached) = stale_cache {
                warn!(
                    id,
                    error = %err,
                    "Falha ao atualizar recomendações; usando cache SQLite/arquivo vencido"
                );
                let mut resp = slice_recommendations_response(&cached, true, offset, limit);
                hydrate_recommendations_pt_br(&mut resp).await;
                return Ok(Json(resp));
            }
            return Err(err);
        }
    };
    let media = source
        .pointer("/data/Media")
        .filter(|value| !value.is_null())
        .cloned()
        .ok_or_else(|| AppError::NotFound(format!("AniList media {} não encontrado", id)))?;

    let (candidates, hybrid_has_next_page) = fetch_hybrid_candidates(&media, 1)
        .await
        .unwrap_or_else(|err| {
            warn!(id, error = %err, "Falha ao buscar candidatos híbridos de recomendação");
            (Vec::new(), false)
        });

    let pool = build_recommendations_pool(&media, candidates, 1, hybrid_has_next_page);
    if let Err(err) = db::cache_set_json(
        "recommendations",
        &cache_key,
        &pool,
        RECOMMENDATION_CACHE_TTL,
    )
    .await
    {
        warn!(
            id,
            error = %err,
            "Não foi possível persistir recomendações no SQLite"
        );
    }
    let mut resp = slice_recommendations_response(&pool, false, offset, limit);
    hydrate_recommendations_pt_br(&mut resp).await;
    Ok(Json(resp))
}

async fn hydrate_recommendations_pt_br(response: &mut Value) {
    let Some(items) = response.get_mut("data").and_then(Value::as_array_mut) else {
        return;
    };
    let ttls = crate::infra::external::metadata_cache::MetadataCacheTtls::load();
    for item in items.iter_mut() {
        if let Some(genres) = item.get_mut("genres").and_then(Value::as_array_mut) {
            for g in genres.iter_mut() {
                if let Some(raw) = g.as_str() {
                    *g = json!(localization::localize_genre(raw));
                }
            }
        }
        let aid = item
            .pointer("/ids/anilist")
            .and_then(Value::as_i64)
            .or_else(|| {
                item.get("id")
                    .and_then(|v| v.as_i64().or_else(|| v.as_str()?.parse::<i64>().ok()))
            });
        let Some(aid) = aid.filter(|&id| id > 0) else {
            continue;
        };
        let key = crate::infra::external::metadata_cache::merged_anime_cache_key(aid as i32, "pt-BR");
        if let Some(cached) =
            crate::infra::external::metadata_cache::get::<AnimeDetailResponse>(&key, ttls.merged)
                .await
        {
            if let Some(pt_title) = cached
                .data
                .titles
                .portuguese
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                if let Some(titles) = item.get_mut("titles").and_then(Value::as_object_mut) {
                    titles.insert("portuguese".to_string(), json!(pt_title));
                    titles.insert("display".to_string(), json!(pt_title));
                }
            }
        }
    }
}

async fn fetch_source_snapshot(id: i32) -> AppResult<Value> {
    let gql = r#"
      fragment MediaCard on Media {
        id
        title { romaji english native }
        coverImage { extraLarge large medium color }
        bannerImage
        genres
        averageScore
        meanScore
        popularity
        favourites
        format
        status
        episodes
        season
        seasonYear
        siteUrl
        isAdult
        tags { name rank isMediaSpoiler }
        studios { edges { isMain node { id name } } }
      }

      query MoreLikeThisSource($id: Int!) {
        Media(id: $id, type: ANIME) {
          ...MediaCard
          recommendations(sort: RATING_DESC, perPage: 30) {
            nodes {
              rating
              mediaRecommendation { ...MediaCard }
            }
          }
          relations {
            edges {
              relationType
              node { ...MediaCard }
            }
          }
        }
      }
    "#;

    post_anilist(json!({
        "query": gql,
        "variables": { "id": id },
    }))
    .await
}

async fn fetch_hybrid_candidates(source: &Value, page: usize) -> AppResult<(Vec<Value>, bool)> {
    let genres = string_array(source.get("genres"))
        .into_iter()
        .take(4)
        .collect::<Vec<_>>();
    let tags = ranked_tags(source).into_iter().take(4).collect::<Vec<_>>();

    if genres.is_empty() && tags.is_empty() {
        return Ok((Vec::new(), false));
    }

    fetch_hybrid_candidates_by_filters(&genres, &tags, page).await
}

async fn fetch_hybrid_candidates_by_filters(
    genres: &[String],
    tags: &[String],
    page: usize,
) -> AppResult<(Vec<Value>, bool)> {
    if genres.is_empty() && tags.is_empty() {
        return Ok((Vec::new(), false));
    }

    let gql = r#"
      query MoreLikeThisHybrid($genres: [String], $tags: [String], $page: Int!) {
        Page(page: $page, perPage: 40) {
          pageInfo { hasNextPage }
          media(type: ANIME, genre_in: $genres, tag_in: $tags, sort: [SCORE_DESC, POPULARITY_DESC]) {
            id
            title { romaji english native }
            coverImage { extraLarge large medium color }
            bannerImage
            genres
            averageScore
            meanScore
            popularity
            favourites
            format
            status
            episodes
            season
            seasonYear
            siteUrl
            isAdult
            tags { name rank isMediaSpoiler }
            studios { edges { isMain node { id name } } }
          }
        }
      }
    "#;

    let body = post_anilist(json!({
        "query": gql,
        "variables": {
            "page": page.max(1) as i32,
            "genres": if genres.is_empty() { Value::Null } else { json!(genres) },
            "tags": if tags.is_empty() { Value::Null } else { json!(tags) },
        },
    }))
    .await?;

    let has_next_page = body
        .pointer("/data/Page/pageInfo/hasNextPage")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let media = body
        .pointer("/data/Page/media")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    Ok((media, has_next_page))
}

async fn post_anilist(body: Value) -> AppResult<Value> {
    if let Some(remaining) = provider_guard::backoff_remaining(ANILIST_PROVIDER).await {
        return Err(AppError::ExternalApi(format!(
            "AniList recommendations paused by backoff for {:?}",
            remaining
        )));
    }

    let Some(_permit) =
        provider_guard::acquire_permit(ANILIST_PROVIDER, ANILIST_RECOMMENDATION_MAX_CONCURRENT)
            .await
    else {
        return Err(AppError::ExternalApi("AniList limiter closed".into()));
    };

    let http = SharedHttpClient::global().await;
    let response = http.post(ANILIST_ENDPOINT).json(&body).send().await?;

    if !response.status().is_success() {
        let status = response.status();
        if status == reqwest::StatusCode::NOT_FOUND {
            return Err(AppError::NotFound("AniList media não encontrado".into()));
        }
        if status.as_u16() == 429 || status.is_server_error() {
            let delay = provider_guard::retry_after(response.headers())
                .unwrap_or_else(|| provider_guard::default_backoff_for_status(status));
            provider_guard::mark_backoff(ANILIST_PROVIDER, delay, "recommendations_http_error").await;
        }
        return Err(AppError::ExternalApi(format!(
            "AniList recommendations failed with HTTP {}",
            status
        )));
    }

    response.json::<Value>().await.map_err(AppError::from)
}

fn build_recommendations_pool(
    source: &Value,
    hybrid_candidates: Vec<Value>,
    hybrid_page: usize,
    hybrid_has_next_page: bool,
) -> Value {
    let source_id = source.get("id").and_then(Value::as_i64).unwrap_or_default();
    let source_profile = MediaProfile::from_media(source);
    let mut scored = HashMap::<i64, ScoredMedia>::new();

    if let Some(nodes) = source
        .pointer("/recommendations/nodes")
        .and_then(Value::as_array)
    {
        for node in nodes {
            let Some(media) = node.get("mediaRecommendation") else {
                continue;
            };
            let rating = node.get("rating").and_then(Value::as_f64).unwrap_or(0.0);
            insert_scored(
                &mut scored,
                source_id,
                media,
                &source_profile,
                32.0 + rating.min(100.0) * 0.18,
                "AniList recommendation",
            );
        }
    }

    if let Some(edges) = source.pointer("/relations/edges").and_then(Value::as_array) {
        for edge in edges {
            let Some(media) = edge.get("node") else {
                continue;
            };
            let relation = edge
                .get("relationType")
                .and_then(Value::as_str)
                .unwrap_or("Relation");
            let base = match relation {
                "PREQUEL" | "SEQUEL" | "PARENT" | "ADAPTATION" => 26.0,
                "SIDE_STORY" | "SPIN_OFF" => 10.0,
                _ => 14.0,
            };
            insert_scored(
                &mut scored,
                source_id,
                media,
                &source_profile,
                base,
                &format!("Related: {}", relation.replace('_', " ").to_lowercase()),
            );
        }
    }

    for media in hybrid_candidates {
        insert_scored(
            &mut scored,
            source_id,
            &media,
            &source_profile,
            14.0,
            "Genre and tag match",
        );
    }

    let mut items: Vec<_> = scored.into_values().collect();
    items.sort_by(|left, right| right.score.total_cmp(&left.score));
    items.truncate(MAX_RECOMMENDATIONS_POOL);

    let data: Vec<Value> = items.into_iter().map(scored_media_to_value).collect();
    let filter_genres: Vec<String> = string_array(source.get("genres"))
        .into_iter()
        .take(4)
        .collect();
    let filter_tags: Vec<String> = ranked_tags(source).into_iter().take(4).collect();

    json!({
        "ok": true,
        "cached": false,
        "source": {
            "primary": "anilist",
            "strategy": "recommendations"
        },
        "sourceId": source_id,
        "sourceSummary": {
            "genres": string_array(source.get("genres")),
            "tags": filter_tags,
            "filterGenres": filter_genres,
            "studios": studio_names(source),
            "format": source.get("format").cloned().unwrap_or(Value::Null),
            "averageScore": source.get("averageScore").cloned().unwrap_or(Value::Null),
            "popularity": source.get("popularity").cloned().unwrap_or(Value::Null),
        },
        "hybridPage": hybrid_page,
        "hybridHasNextPage": hybrid_has_next_page,
        "count": data.len(),
        "data": data
    })
}

fn scored_media_to_value(item: ScoredMedia) -> Value {
    let mut summary = adapters::anilist::json_to_anime_summary(&item.media).unwrap_or_else(|| AnimeSummary {
        id: "0".to_string(),
        kind: "anime".to_string(),
        ids: AnimeIds::default(),
        titles: Titles::default(),
        format: AnimeFormat::Unknown,
        format_label: String::new(),
        status: AnimeStatus::Unknown,
        status_label: String::new(),
        season: None,
        season_label: None,
        year: None,
        start_date: None,
        episodes: None,
        score: None,
        popularity: None,
        synopsis: None,
        genres: Vec::new(),
        artwork: Artwork::default(),
        trailer: None,
        meta: AnimeMeta::default(),
    });

    summary.format_label = localization::localize_format(summary.format);
    summary.status_label = localization::localize_status(summary.status);
    summary.season_label = summary.season.map(localization::localize_season);
    summary.genres = summary
        .genres
        .iter()
        .map(|genre| localization::localize_genre(genre))
        .collect();

    let mut val = serde_json::to_value(&summary).unwrap_or(json!({}));
    if let Some(obj) = val.as_object_mut() {
        obj.insert("matchScore".to_string(), json!(item.score.round() as i64));
        obj.insert("matchReasons".to_string(), json!(item.reasons));
    }
    val
}

fn insert_scored(
    scored: &mut HashMap<i64, ScoredMedia>,
    source_id: i64,
    media: &Value,
    source: &MediaProfile,
    base_score: f64,
    initial_reason: &str,
) {
    let candidate_id = media.get("id").and_then(Value::as_i64).unwrap_or_default();
    if candidate_id == 0 || candidate_id == source_id {
        return;
    }
    if media
        .get("isAdult")
        .and_then(Value::as_bool)
        .unwrap_or(false)
    {
        return;
    }

    let candidate = MediaProfile::from_media(media);
    if candidate.format.as_deref() == Some("MUSIC") {
        return;
    }

    let mut score = base_score;
    let mut reasons = vec![initial_reason.to_string()];

    let genre_overlap = overlap_count(&source.genres, &candidate.genres);
    if genre_overlap > 0 {
        score += (genre_overlap as f64 * 9.0).min(27.0);
        reasons.push(format!("{} shared genres", genre_overlap));
    }

    let tag_overlap = overlap_count(&source.tags, &candidate.tags);
    if tag_overlap > 0 {
        score += (tag_overlap as f64 * 5.0).min(25.0);
        reasons.push(format!("{} shared tags", tag_overlap));
    }

    if overlap_count(&source.studios, &candidate.studios) > 0 {
        score += 12.0;
        reasons.push("same studio".to_string());
    }

    if source.format.is_some() && source.format == candidate.format {
        score += 10.0;
        reasons.push("same format".to_string());
    } else if source.format.as_deref() == Some("TV")
        && matches!(
            candidate.format.as_deref(),
            Some("MOVIE" | "OVA" | "SPECIAL" | "ONA")
        )
    {
        score -= 12.0;
    }

    if let (Some(left), Some(right)) = (source.average_score, candidate.average_score) {
        let distance = (left - right).abs();
        if distance <= 8.0 {
            score += 5.0 - distance.min(5.0);
        }
    }

    if let (Some(left), Some(right)) = (source.popularity, candidate.popularity) {
        let max = left.max(right).max(1.0);
        let similarity = 1.0 - ((left - right).abs() / max).min(1.0);
        score += similarity * 3.0;
    }

    let score = score.clamp(0.0, 100.0);
    let entry = scored.entry(candidate_id).or_insert_with(|| ScoredMedia {
        media: media.clone(),
        score: 0.0,
        reasons: Vec::new(),
    });

    if score > entry.score {
        entry.score = score;
        entry.media = media.clone();
    }

    for reason in reasons {
        if !entry.reasons.iter().any(|existing| existing == &reason) {
            entry.reasons.push(reason);
        }
    }
}

#[derive(Debug)]
struct ScoredMedia {
    media: Value,
    score: f64,
    reasons: Vec<String>,
}

#[derive(Debug)]
struct MediaProfile {
    genres: HashSet<String>,
    tags: HashSet<String>,
    studios: HashSet<String>,
    format: Option<String>,
    average_score: Option<f64>,
    popularity: Option<f64>,
}

impl MediaProfile {
    fn from_media(media: &Value) -> Self {
        Self {
            genres: string_array(media.get("genres"))
                .into_iter()
                .map(normalize_key)
                .collect(),
            tags: ranked_tags(media).into_iter().map(normalize_key).collect(),
            studios: studio_names(media).into_iter().map(normalize_key).collect(),
            format: media
                .get("format")
                .and_then(Value::as_str)
                .map(ToString::to_string),
            average_score: media
                .get("averageScore")
                .or_else(|| media.get("meanScore"))
                .and_then(Value::as_f64),
            popularity: media.get("popularity").and_then(Value::as_f64),
        }
    }
}

fn string_array(value: Option<&Value>) -> Vec<String> {
    value
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(ToString::to_string)
                .collect()
        })
        .unwrap_or_default()
}

fn ranked_tags(media: &Value) -> Vec<String> {
    let mut tags = media
        .get("tags")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter(|tag| {
                    !tag.get("isMediaSpoiler")
                        .and_then(Value::as_bool)
                        .unwrap_or(false)
                })
                .filter_map(|tag| {
                    let name = tag.get("name").and_then(Value::as_str)?;
                    let rank = tag.get("rank").and_then(Value::as_i64).unwrap_or(0);
                    Some((rank, name.to_string()))
                })
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    tags.sort_by_key(|tag| std::cmp::Reverse(tag.0));
    tags.into_iter().map(|(_, name)| name).collect()
}

fn studio_names(media: &Value) -> Vec<String> {
    media
        .pointer("/studios/edges")
        .and_then(Value::as_array)
        .map(|edges| {
            edges
                .iter()
                .filter(|edge| edge.get("isMain").and_then(Value::as_bool).unwrap_or(true))
                .filter_map(|edge| edge.pointer("/node/name").and_then(Value::as_str))
                .map(ToString::to_string)
                .collect()
        })
        .unwrap_or_default()
}

fn overlap_count(left: &HashSet<String>, right: &HashSet<String>) -> usize {
    left.intersection(right).count()
}

fn normalize_key(value: String) -> String {
    value.trim().to_ascii_lowercase()
}

fn recommendation_cache_key(id: i32) -> String {
    format!("more_like_this_pool_v2_{}", id)
}

fn pool_needs_expansion(pool: &Value, offset: usize, limit: usize) -> bool {
    let current_len = pool
        .get("data")
        .and_then(Value::as_array)
        .map(Vec::len)
        .unwrap_or(0);
    if current_len >= MAX_RECOMMENDATIONS_POOL || offset + limit <= current_len {
        return false;
    }
    let hybrid_page = pool
        .get("hybridPage")
        .and_then(Value::as_u64)
        .unwrap_or(1) as usize;
    let hybrid_has_next_page = pool
        .get("hybridHasNextPage")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    hybrid_has_next_page && hybrid_page < MAX_HYBRID_PAGES
}

async fn expand_pool_next_page(id: i32, pool: &mut Value) -> bool {
    let next_page = pool
        .get("hybridPage")
        .and_then(Value::as_u64)
        .unwrap_or(1) as usize
        + 1;
    if next_page > MAX_HYBRID_PAGES {
        return false;
    }

    let genres = pool
        .pointer("/sourceSummary/filterGenres")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(ToString::to_string)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let tags = pool
        .pointer("/sourceSummary/tags")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(ToString::to_string)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    let Ok((candidates, has_next_page)) =
        fetch_hybrid_candidates_by_filters(&genres, &tags, next_page).await
    else {
        warn!(id, next_page, "Falha ao paginar recomendações híbridas");
        return false;
    };

    append_hybrid_candidates_to_pool(pool, candidates, next_page, has_next_page);
    true
}

fn append_hybrid_candidates_to_pool(
    pool: &mut Value,
    candidates: Vec<Value>,
    hybrid_page: usize,
    hybrid_has_next_page: bool,
) {
    let source_id = pool
        .get("sourceId")
        .and_then(Value::as_i64)
        .unwrap_or_default();
    let source_summary = pool.get("sourceSummary").cloned().unwrap_or(Value::Null);
    let source_profile = MediaProfile {
        genres: string_array(source_summary.get("genres"))
            .into_iter()
            .map(normalize_key)
            .collect(),
        tags: string_array(source_summary.get("tags"))
            .into_iter()
            .map(normalize_key)
            .collect(),
        studios: string_array(source_summary.get("studios"))
            .into_iter()
            .map(normalize_key)
            .collect(),
        format: source_summary
            .get("format")
            .and_then(Value::as_str)
            .map(str::to_string),
        average_score: source_summary.get("averageScore").and_then(Value::as_f64),
        popularity: source_summary.get("popularity").and_then(Value::as_f64),
    };

    let mut seen_ids = HashSet::<i64>::new();
    if let Some(existing) = pool.get("data").and_then(Value::as_array) {
        for item in existing {
            if let Some(item_id) = item
                .get("id")
                .and_then(|v| v.as_i64().or_else(|| v.as_str()?.parse::<i64>().ok()))
            {
                seen_ids.insert(item_id);
            }
        }
    }

    let mut scored = HashMap::<i64, ScoredMedia>::new();
    for media in candidates {
        let candidate_id = media.get("id").and_then(Value::as_i64).unwrap_or_default();
        if candidate_id == 0 || seen_ids.contains(&candidate_id) {
            continue;
        }
        insert_scored(
            &mut scored,
            source_id,
            &media,
            &source_profile,
            14.0,
            "Genre and tag match",
        );
    }

    let mut new_items: Vec<_> = scored.into_values().collect();
    new_items.sort_by(|left, right| right.score.total_cmp(&left.score));

    if let Some(obj) = pool.as_object_mut() {
        obj.insert("hybridPage".to_string(), json!(hybrid_page));
        obj.insert("hybridHasNextPage".to_string(), json!(hybrid_has_next_page));
        let data = obj
            .entry("data")
            .or_insert_with(|| Value::Array(Vec::new()))
            .as_array_mut();
        if let Some(data) = data {
            for item in new_items {
                if data.len() >= MAX_RECOMMENDATIONS_POOL {
                    break;
                }
                data.push(scored_media_to_value(item));
            }
            let total = data.len();
            obj.insert("count".to_string(), json!(total));
        }
    }
}

fn slice_recommendations_response(
    pool: &Value,
    cached: bool,
    offset: usize,
    limit: usize,
) -> Value {
    let all_items = pool
        .get("data")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    let total = all_items.len();
    let start = offset.min(total);
    let end = start.saturating_add(limit).min(total);
    let page_items = all_items[start..end].to_vec();

    let hybrid_page = pool
        .get("hybridPage")
        .and_then(Value::as_u64)
        .unwrap_or(1) as usize;
    let hybrid_has_next_page = pool
        .get("hybridHasNextPage")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let can_expand = total < MAX_RECOMMENDATIONS_POOL
        && hybrid_has_next_page
        && hybrid_page < MAX_HYBRID_PAGES;
    let has_more = end < total || can_expand;
    let next_offset = if has_more { Some(end) } else { None };

    json!({
        "ok": true,
        "cached": cached,
        "source": pool
            .get("source")
            .cloned()
            .unwrap_or_else(|| json!({ "primary": "anilist", "strategy": "recommendations" })),
        "offset": start,
        "limit": limit,
        "count": page_items.len(),
        "total": total,
        "hasMore": has_more,
        "nextOffset": next_offset,
        "data": page_items
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slices_recommendations_and_reports_pagination_cursors() {
        let pool = json!({
            "ok": true,
            "hybridPage": 1,
            "hybridHasNextPage": true,
            "data": (1..=30).map(|id| json!({ "id": id.to_string() })).collect::<Vec<_>>()
        });

        let first = slice_recommendations_response(&pool, false, 0, 18);
        assert_eq!(first["count"], 18);
        assert_eq!(first["offset"], 0);
        assert_eq!(first["total"], 30);
        assert_eq!(first["hasMore"], true);
        assert_eq!(first["nextOffset"], 18);

        let second = slice_recommendations_response(&pool, true, 18, 18);
        assert_eq!(second["cached"], true);
        assert_eq!(second["count"], 12);
        assert_eq!(second["offset"], 18);
        assert_eq!(second["hasMore"], true);
        assert_eq!(second["nextOffset"], 30);

        let exhausted = json!({
            "ok": true,
            "hybridPage": MAX_HYBRID_PAGES,
            "hybridHasNextPage": false,
            "data": (1..=20).map(|id| json!({ "id": id.to_string() })).collect::<Vec<_>>()
        });
        let last = slice_recommendations_response(&exhausted, true, 18, 18);
        assert_eq!(last["count"], 2);
        assert_eq!(last["hasMore"], false);
        assert!(last["nextOffset"].is_null());
    }

    #[test]
    fn appends_new_hybrid_page_without_duplicating_or_reordering_prefix() {
        let mut pool = json!({
            "sourceId": 100,
            "sourceSummary": {
                "genres": ["Action"],
                "tags": ["Swordplay"],
                "studios": ["ufotable"],
                "format": "TV",
                "averageScore": 85,
                "popularity": 100000
            },
            "hybridPage": 1,
            "hybridHasNextPage": true,
            "data": [
                { "id": "1", "titles": { "romaji": "Existing" } }
            ]
        });

        append_hybrid_candidates_to_pool(
            &mut pool,
            vec![
                json!({ "id": 1, "genres": ["Action"], "format": "TV" }),
                json!({ "id": 2, "genres": ["Action"], "format": "TV", "title": { "romaji": "New A" } }),
            ],
            2,
            false,
        );

        let data = pool["data"].as_array().unwrap();
        assert_eq!(data.len(), 2);
        assert_eq!(data[0]["id"], "1");
        assert_eq!(data[1]["id"], "2");
        assert_eq!(pool["hybridPage"], 2);
        assert_eq!(pool["hybridHasNextPage"], false);
    }
}
