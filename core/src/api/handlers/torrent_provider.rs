use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use futures::{stream, StreamExt};
use serde::Deserialize;
use serde_json::json;
use std::{collections::HashSet, str::FromStr, sync::Arc, time::Duration};
use tracing::warn;

use crate::{
    api::handlers::settings,
    core::CoreState,
    db,
    infra::external::{
        anilist::AnilistClient, fanarttv::FanartTvClient, tmdb::TmdbClient, AnimeProvider,
        Pagination,
    },
    infra::torrent::providers::{
        nekobt_video_codec, nekobt_video_type, secrets, NekoBtConnectionStatus, NekoBtMedia,
        NekoBtProvider, NyaaProvider, TorrentProvider, TorrentProviderCapabilities,
        TorrentProviderError, TorrentProviderId, TorrentProviderService, TorrentSearchOptions,
        TorrentSort,
    },
};

const RELEASE_ARTWORK_CACHE_TTL: Duration = Duration::from_secs(6 * 60 * 60);

#[derive(Debug, Default, Deserialize)]
pub struct TorrentSearchQuery {
    #[serde(default)]
    pub q: String,
    pub limit: Option<u8>,
    pub offset: Option<u32>,
    #[serde(alias = "sortBy")]
    pub sort_by: Option<String>,
    pub category: Option<u8>,
    #[serde(alias = "mediaId")]
    pub media_id: Option<String>,
    pub tvdbid: Option<String>,
    pub tmdbid: Option<String>,
    #[serde(alias = "episodeIds")]
    pub episode_ids: Option<String>,
    #[serde(alias = "episodeMatchAny")]
    pub episode_match_any: Option<bool>,
    pub levels: Option<String>,
    #[serde(alias = "videoCodec")]
    pub video_codec: Option<String>,
    #[serde(alias = "videoType")]
    pub video_type: Option<String>,
    #[serde(alias = "audioLang")]
    pub audio_lang: Option<String>,
    #[serde(alias = "fansubLang")]
    pub fansub_lang: Option<String>,
    #[serde(alias = "subLang")]
    pub sub_lang: Option<String>,
    pub hardsub: Option<bool>,
    pub batch: Option<bool>,
    pub otl: Option<bool>,
    pub mtl: Option<bool>,
    pub upgraded: Option<bool>,
    #[serde(alias = "groupId")]
    pub group_id: Option<String>,
    #[serde(alias = "uploaderId")]
    pub uploader_id: Option<String>,
    pub before: Option<String>,
    pub after: Option<String>,
    #[serde(alias = "titleHint")]
    pub title_hint: Option<String>,
    pub episode: Option<u32>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TorrentProviderConfigPatch {
    pub provider: Option<String>,
    pub fallback_enabled: Option<bool>,
    pub api_key: Option<String>,
    #[serde(default)]
    pub clear_api_key: bool,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TorrentProviderTestRequest {
    pub api_key: Option<String>,
}

pub async fn search(
    State(state): State<CoreState>,
    Query(query): Query<TorrentSearchQuery>,
) -> Response {
    search_with_runtime_config(&state, query, None).await
}

pub async fn search_nyaa_compat(
    State(state): State<CoreState>,
    Query(query): Query<TorrentSearchQuery>,
) -> Response {
    search_with_runtime_config(&state, query, Some(TorrentProviderId::Nyaa)).await
}

pub async fn releases(
    State(state): State<CoreState>,
    Query(query): Query<TorrentSearchQuery>,
) -> Response {
    let config = load_runtime_config(&state).await;
    if config.provider != TorrentProviderId::NekoBt {
        return error_response(
            StatusCode::CONFLICT,
            "nekobt_not_selected",
            "O calendário de releases requer o nekoBT como fonte selecionada.",
            None,
        );
    }
    let Some(api_key) = config.api_key else {
        return error_response(
            StatusCode::UNAUTHORIZED,
            "missing_api_key",
            "API key do nekoBT não configurada.",
            None,
        );
    };
    let options = match release_search_options(&query) {
        Ok(options) => options,
        Err(message) => {
            return error_response(StatusCode::BAD_REQUEST, "invalid_request", &message, None)
        }
    };
    let provider = NekoBtProvider::new(Some(api_key));
    let page = match provider.search(query.q.trim(), &options).await {
        Ok(page) => page,
        Err(error) => return provider_error_response(error),
    };

    let media_ids = page
        .results
        .iter()
        .filter_map(|torrent| torrent.media_id.clone())
        .collect::<HashSet<_>>();
    let tmdb = TmdbClient::new().await;
    let anilist = AnilistClient::new().await;
    let fanarttv = FanartTvClient::new().await;
    let media = stream::iter(media_ids)
        .map(|id| {
            let provider = &provider;
            let tmdb = &tmdb;
            let anilist = &anilist;
            let fanarttv = &fanarttv;
            async move {
                match provider.get_media_details(&id).await {
                    Ok(mut media) => {
                        enrich_release_artwork(&mut media, tmdb, anilist, fanarttv).await;
                        Some((id, media))
                    }
                    Err(error) => {
                        warn!(
                            "[torrent:nekobt] media {} failed: {}",
                            id,
                            error.kind.code()
                        );
                        None
                    }
                }
            }
        })
        .buffer_unordered(3)
        .filter_map(|entry| async move { entry })
        .collect::<std::collections::HashMap<_, _>>()
        .await;

    Json(json!({
        "ok": true,
        "provider": TorrentProviderId::NekoBt,
        "count": page.results.len(),
        "data": page.results,
        "media": media,
        "more": page.more,
        "offset": options.offset.unwrap_or(0),
    }))
    .into_response()
}

async fn enrich_release_artwork(
    media: &mut NekoBtMedia,
    tmdb: &TmdbClient,
    anilist: &AnilistClient,
    fanarttv: &FanartTvClient,
) {
    if media
        .banner_url
        .as_deref()
        .is_some_and(|url| !url.trim().is_empty())
    {
        return;
    }

    let cache_key = format!("{}:poster:v1", media.id);
    if let Some(cached) = db::cache_get_json(
        "nekobt-release-artwork",
        &cache_key,
        Some(RELEASE_ARTWORK_CACHE_TTL),
    )
    .await
    {
        media.banner_url = cached.as_str().map(ToString::to_string);
        return;
    }

    let tmdb_id = media.tmdb_id.map(|id| id.to_string());
    let mut image = tmdb.fetch_best_poster(tmdb_id.as_deref(), "tv").await;

    if image.is_none() {
        image = match anilist
            .search(&media.title, Pagination::new(Some(1), Some(3)))
            .await
        {
            Ok(candidates) => candidates
                .into_iter()
                .find(|candidate| anilist_artwork_matches(media, candidate))
                .and_then(|candidate| {
                    candidate
                        .artwork
                        .cover_large
                        .or(candidate.artwork.cover)
                        .or(candidate.artwork.poster)
                        .or(candidate.artwork.banner)
                }),
            Err(error) => {
                warn!(
                    "[torrent:artwork] AniList fallback failed for media {}: {}",
                    media.id, error
                );
                None
            }
        };
    }

    if image.is_none() {
        let artwork = fanarttv
            .fetch_best_artwork(
                media.tvdb_id.and_then(|id| i32::try_from(id).ok()),
                tmdb_id.as_deref(),
                "tv",
            )
            .await;
        image = artwork
            .poster
            .or_else(|| artwork.backgrounds.into_iter().next());
    }

    let cached = image
        .as_ref()
        .map_or(serde_json::Value::Null, |url| json!(url));
    let _ = db::cache_set_json(
        "nekobt-release-artwork",
        &cache_key,
        &cached,
        RELEASE_ARTWORK_CACHE_TTL,
    )
    .await;
    media.banner_url = image;
}

fn anilist_artwork_matches(
    media: &NekoBtMedia,
    candidate: &crate::domain::models::AnimeSummary,
) -> bool {
    if let (Some(expected), Some(actual)) = (media.year, candidate.year) {
        if (expected - i64::from(actual)).unsigned_abs() > 1 {
            return false;
        }
    }

    let expected_titles = std::iter::once(media.title.as_str())
        .chain(media.alternate_titles.iter().map(String::as_str));
    let candidate_titles = [
        Some(candidate.titles.display.as_str()),
        candidate.titles.romaji.as_deref(),
        candidate.titles.english.as_deref(),
        candidate.titles.native.as_deref(),
    ];

    expected_titles.into_iter().any(|expected| {
        let expected = normalize_artwork_title(expected);
        candidate_titles.iter().flatten().any(|candidate| {
            let candidate = normalize_artwork_title(candidate);
            expected == candidate
                || (expected.len() >= 6
                    && candidate.len() >= 6
                    && (expected.contains(&candidate) || candidate.contains(&expected)))
        })
    })
}

fn normalize_artwork_title(value: &str) -> String {
    value
        .chars()
        .flat_map(char::to_lowercase)
        .filter(|character| character.is_alphanumeric())
        .collect()
}

async fn search_with_runtime_config(
    state: &CoreState,
    query: TorrentSearchQuery,
    provider_override: Option<TorrentProviderId>,
) -> Response {
    if query.q.trim().is_empty() {
        return error_response(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "Parâmetro 'q' obrigatório.",
            None,
        );
    }
    let options = match query.options() {
        Ok(options) => options,
        Err(message) => {
            return error_response(StatusCode::BAD_REQUEST, "invalid_request", &message, None)
        }
    };
    let config = load_runtime_config(state).await;
    let provider = provider_override.unwrap_or(config.provider);
    let service = provider_service(provider, config.fallback_enabled, config.api_key);

    match service.search(query.q.trim(), &options).await {
        Ok(outcome) => Json(json!({
            "ok": true,
            "query": query.q.trim(),
            "requestedProvider": outcome.requested_provider,
            "provider": outcome.page.provider,
            "count": outcome.page.results.len(),
            "data": outcome.page.results,
            "more": outcome.page.more,
            "fallback": outcome.fallback,
        }))
        .into_response(),
        Err(error) => provider_error_response(error),
    }
}

pub async fn details(
    State(state): State<CoreState>,
    Path((provider, id)): Path<(String, String)>,
) -> Response {
    let Ok(provider) = TorrentProviderId::from_str(&provider) else {
        return error_response(
            StatusCode::BAD_REQUEST,
            "invalid_provider",
            "Provider de torrent inválido.",
            None,
        );
    };
    let config = load_runtime_config(&state).await;
    let service = provider_service(provider, false, config.api_key);
    match service.get_torrent_details(&id).await {
        Ok(torrent) => Json(json!({ "ok": true, "data": torrent })).into_response(),
        Err(error) => provider_error_response(error),
    }
}

pub async fn get_provider_config(State(state): State<CoreState>) -> Response {
    let config = load_runtime_config(&state).await;
    Json(json!({
        "ok": true,
        "data": {
            "provider": config.provider,
            "fallback": {
                "provider": TorrentProviderId::Nyaa,
                "enabled": config.fallback_enabled,
            },
            "nekobt": {
                "apiKeyConfigured": config.api_key.is_some(),
            },
            "capabilities": {
                "nekobt": TorrentProviderCapabilities::nekobt(),
                "nyaa": TorrentProviderCapabilities::nyaa(),
            }
        }
    }))
    .into_response()
}

pub async fn update_provider_config(
    State(state): State<CoreState>,
    Json(payload): Json<TorrentProviderConfigPatch>,
) -> Response {
    if payload.clear_api_key && payload.api_key.is_some() {
        return error_response(
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "Informe apiKey ou clearApiKey, não ambos.",
            None,
        );
    }
    let mut current = settings::load_settings_value(&state).await;
    let current_provider = current
        .pointer("/torrent/provider")
        .and_then(|value| value.as_str())
        .and_then(|value| TorrentProviderId::from_str(value).ok())
        .unwrap_or(TorrentProviderId::NekoBt);
    let provider = match payload.provider.as_deref() {
        Some(value) => match TorrentProviderId::from_str(value) {
            Ok(provider) => provider,
            Err(_) => {
                return error_response(
                    StatusCode::BAD_REQUEST,
                    "invalid_provider",
                    "Provider de torrent inválido.",
                    None,
                )
            }
        },
        None => current_provider,
    };
    let fallback_enabled = payload.fallback_enabled.unwrap_or_else(|| {
        current
            .pointer("/torrent/fallback/enabled")
            .and_then(|value| value.as_bool())
            .unwrap_or(true)
    });

    if let Some(api_key) = payload.api_key.as_deref() {
        if api_key.trim().is_empty() {
            return error_response(
                StatusCode::BAD_REQUEST,
                "invalid_request",
                "API key vazia.",
                None,
            );
        }
        if let Err(error) = secrets::write_nekobt_api_key(None, Some(api_key)) {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "secret_store_failed",
                "Falha ao armazenar API key.",
                Some(error.to_string()),
            );
        }
    } else if payload.clear_api_key {
        if let Err(error) = secrets::write_nekobt_api_key(None, None) {
            return error_response(
                StatusCode::INTERNAL_SERVER_ERROR,
                "secret_store_failed",
                "Falha ao remover API key.",
                Some(error.to_string()),
            );
        }
    }

    if !current.is_object() {
        current = settings::default_settings();
    }
    current["torrent"] = json!({
        "provider": provider,
        "fallback": {
            "provider": TorrentProviderId::Nyaa,
            "enabled": fallback_enabled,
        }
    });
    if let Err(error) = settings::persist_settings_value(&state, &current).await {
        return error_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            "settings_store_failed",
            "Falha ao armazenar configuração.",
            Some(error.to_string()),
        );
    }

    let api_key_configured = secrets::read_nekobt_api_key().is_some();
    Json(json!({
        "ok": true,
        "data": {
            "provider": provider,
            "fallback": {
                "provider": TorrentProviderId::Nyaa,
                "enabled": fallback_enabled,
            },
            "nekobt": { "apiKeyConfigured": api_key_configured },
            "capabilities": {
                "nekobt": TorrentProviderCapabilities::nekobt(),
                "nyaa": TorrentProviderCapabilities::nyaa(),
            }
        }
    }))
    .into_response()
}

pub async fn test_nekobt_connection(Json(payload): Json<TorrentProviderTestRequest>) -> Response {
    let api_key = payload
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
        .or_else(secrets::read_nekobt_api_key);
    let Some(api_key) = api_key else {
        return error_response(
            StatusCode::UNAUTHORIZED,
            "missing_api_key",
            "API key do nekoBT não configurada.",
            None,
        );
    };

    match NekoBtProvider::test_api_key(&api_key).await {
        NekoBtConnectionStatus::Connected => Json(json!({
            "ok": true,
            "code": "connected",
            "message": "Conexão realizada com sucesso."
        }))
        .into_response(),
        NekoBtConnectionStatus::InvalidApiKey => error_response(
            StatusCode::UNAUTHORIZED,
            "invalid_api_key",
            "API key inválida.",
            None,
        ),
        NekoBtConnectionStatus::RateLimited => error_response(
            StatusCode::TOO_MANY_REQUESTS,
            "rate_limited",
            "nekoBT temporariamente indisponível.",
            None,
        ),
        NekoBtConnectionStatus::Unavailable => error_response(
            StatusCode::SERVICE_UNAVAILABLE,
            "temporary",
            "nekoBT temporariamente indisponível.",
            None,
        ),
    }
}

struct RuntimeTorrentConfig {
    provider: TorrentProviderId,
    fallback_enabled: bool,
    api_key: Option<String>,
}

async fn load_runtime_config(state: &CoreState) -> RuntimeTorrentConfig {
    let settings = settings::load_settings_value(state).await;
    let provider = settings
        .pointer("/torrent/provider")
        .and_then(|value| value.as_str())
        .and_then(|value| TorrentProviderId::from_str(value).ok())
        .unwrap_or(TorrentProviderId::NekoBt);
    let fallback_enabled = settings
        .pointer("/torrent/fallback/enabled")
        .and_then(|value| value.as_bool())
        .unwrap_or(true);
    RuntimeTorrentConfig {
        provider,
        fallback_enabled,
        api_key: secrets::read_nekobt_api_key(),
    }
}

fn provider_service(
    provider: TorrentProviderId,
    fallback_enabled: bool,
    api_key: Option<String>,
) -> TorrentProviderService {
    let primary: Arc<dyn TorrentProvider> = match provider {
        TorrentProviderId::NekoBt => Arc::new(NekoBtProvider::new(api_key)),
        TorrentProviderId::Nyaa => Arc::new(NyaaProvider::new()),
    };
    let fallback = (provider == TorrentProviderId::NekoBt && fallback_enabled)
        .then(|| Arc::new(NyaaProvider::new()) as Arc<dyn TorrentProvider>);
    TorrentProviderService::new(primary, fallback)
}

impl TorrentSearchQuery {
    fn options(&self) -> Result<TorrentSearchOptions, String> {
        if self.limit.is_some_and(|value| value == 0 || value > 100) {
            return Err("limit deve estar entre 1 e 100.".to_string());
        }
        if self.category.is_some_and(|value| value != 0) {
            return Err("category deve ser 0 conforme API do nekoBT.".to_string());
        }
        let sort = self
            .sort_by
            .as_deref()
            .map(TorrentSort::from_str)
            .transpose()
            .map_err(|_| "sortBy inválido.".to_string())?;
        let levels = csv_numbers::<i8>(self.levels.as_deref(), "levels")?;
        if levels.iter().any(|level| !(-1..=3).contains(level)) {
            return Err("levels aceita somente -1, 0, 1, 2 ou 3.".to_string());
        }
        let video_codecs = csv_numbers::<u8>(self.video_codec.as_deref(), "videoCodec")?;
        if video_codecs
            .iter()
            .any(|id| nekobt_video_codec(*id).is_none())
        {
            return Err("videoCodec contém ID não documentado.".to_string());
        }
        let video_types = csv_numbers::<u8>(self.video_type.as_deref(), "videoType")?;
        if video_types
            .iter()
            .any(|id| nekobt_video_type(*id).is_none())
        {
            return Err("videoType contém ID não documentado.".to_string());
        }
        Ok(TorrentSearchOptions {
            limit: self.limit,
            offset: self.offset,
            sort,
            category: self.category,
            media_ids: csv_strings(self.media_id.as_deref()),
            tvdb_ids: csv_strings(self.tvdbid.as_deref()),
            tmdb_ids: csv_strings(self.tmdbid.as_deref()),
            episode_ids: csv_strings(self.episode_ids.as_deref()),
            episode_match_any: self.episode_match_any,
            levels,
            video_codecs,
            video_types,
            audio_languages: csv_strings(self.audio_lang.as_deref()),
            fansub_languages: csv_strings(self.fansub_lang.as_deref()),
            subtitle_languages: csv_strings(self.sub_lang.as_deref()),
            hardsub: self.hardsub,
            batch: self.batch,
            original_translation: self.otl,
            machine_translation: self.mtl,
            upgraded: self.upgraded,
            group_ids: csv_strings(self.group_id.as_deref()),
            uploader_ids: csv_strings(self.uploader_id.as_deref()),
            before: self.before.clone(),
            after: self.after.clone(),
            title_hint: self.title_hint.clone(),
            episode_hint: self.episode,
        })
    }
}

fn release_search_options(query: &TorrentSearchQuery) -> Result<TorrentSearchOptions, String> {
    let mut options = query.options()?;
    options.sort = Some(TorrentSort::Latest);
    options.limit = Some(query.limit.unwrap_or(24).min(50));
    Ok(options)
}

fn csv_strings(value: Option<&str>) -> Vec<String> {
    value
        .unwrap_or_default()
        .split(',')
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string)
        .collect()
}

fn csv_numbers<T>(value: Option<&str>, field: &str) -> Result<Vec<T>, String>
where
    T: FromStr,
{
    csv_strings(value)
        .into_iter()
        .map(|value| {
            value
                .parse::<T>()
                .map_err(|_| format!("{field} contém valor inválido."))
        })
        .collect()
}

fn provider_error_response(error: TorrentProviderError) -> Response {
    error_response(
        StatusCode::from_u16(error.kind.status_code()).unwrap_or(StatusCode::BAD_GATEWAY),
        error.kind.code(),
        error.safe_message(),
        error.retry_after_seconds.map(|value| value.to_string()),
    )
}

fn error_response(
    status: StatusCode,
    code: &str,
    message: &str,
    detail: Option<String>,
) -> Response {
    let mut body = json!({ "ok": false, "code": code, "error": message });
    if cfg!(debug_assertions) {
        if let Some(detail) = detail {
            body["detail"] = json!(detail);
        }
    }
    (status, Json(body)).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn translates_structured_filters_without_title_parsing() {
        let options = TorrentSearchQuery {
            q: "Aria".to_string(),
            video_codec: Some("2".to_string()),
            video_type: Some("9,13".to_string()),
            audio_lang: Some("ja,en".to_string()),
            sub_lang: Some("pt-br".to_string()),
            fansub_lang: Some("en".to_string()),
            hardsub: Some(false),
            batch: Some(false),
            ..TorrentSearchQuery::default()
        }
        .options()
        .unwrap();
        assert_eq!(options.video_codecs, vec![2]);
        assert_eq!(options.video_types, vec![9, 13]);
        assert_eq!(options.audio_languages, vec!["ja", "en"]);
        assert_eq!(options.subtitle_languages, vec!["pt-br"]);
        assert_eq!(options.fansub_languages, vec!["en"]);
    }

    #[test]
    fn rejects_undocumented_codec_and_type_ids() {
        let codec = TorrentSearchQuery {
            q: "Aria".to_string(),
            video_codec: Some("99".to_string()),
            ..TorrentSearchQuery::default()
        };
        assert!(codec.options().is_err());
        let video_type = TorrentSearchQuery {
            q: "Aria".to_string(),
            video_type: Some("10".to_string()),
            ..TorrentSearchQuery::default()
        };
        assert!(video_type.options().is_err());
    }

    #[test]
    fn releases_force_latest_sort_and_bounded_page_size() {
        let query = TorrentSearchQuery {
            q: String::new(),
            limit: Some(100),
            sort_by: Some("seeders".to_string()),
            video_codec: Some("2".to_string()),
            ..TorrentSearchQuery::default()
        };
        let options = release_search_options(&query).unwrap();
        assert_eq!(options.sort, Some(TorrentSort::Latest));
        assert_eq!(options.limit, Some(50));
        assert_eq!(options.video_codecs, vec![2]);
    }
}
