use tracing::{info, warn};

use crate::domain::adapters;
use crate::domain::enrichment::localization;
use crate::domain::enrichment::validator;
use crate::domain::models::*;
use crate::infra::external::anizip::{AnizipClient, EpisodeQuery};
use crate::infra::external::fanarttv::FanartTvClient;
use crate::infra::external::metadata_cache::CachePolicy;
use crate::infra::external::tmdb::{TmdbClient, TmdbMediaType};
use crate::infra::external::translator;

/// Shapes catalog results for cards without starting an AniZip/TMDB/Fanart
/// request tree for every item. Full cross-provider enrichment belongs to the
/// details route, where those fields are consumed.
pub fn prepare_catalog_summaries(animes: Vec<AnimeSummary>) -> Vec<AnimeSummary> {
    prepare_catalog_summaries_locale(animes, "pt-BR")
}

pub fn prepare_catalog_summaries_locale(
    mut animes: Vec<AnimeSummary>,
    locale: &str,
) -> Vec<AnimeSummary> {
    for anime in &mut animes {
        localize_summary(anime, locale);
    }
    animes
}

/// Hydrate cached PT-BR titles, synopses, and genres from `metadata_cache` onto a list
/// of AniList/offline summaries (handles both `AnimeDetailResponse` and legacy `AnimeDetail` entries).
pub async fn hydrate_cached_pt_br_summaries(results: &mut [AnimeSummary], locale: &str) {
    if results.is_empty() || !localization::is_portuguese_locale(locale) {
        return;
    }

    let normalized_locale = crate::infra::external::metadata_cache::normalize_locale(Some(locale));
    let ttls = crate::infra::external::metadata_cache::MetadataCacheTtls::load();

    for summary in results.iter_mut() {
        let key = crate::infra::external::metadata_cache::merged_anime_cache_key(
            summary.ids.anilist,
            &normalized_locale,
        );
        let cached_detail = load_cached_merged_detail(&key, ttls.merged).await;
        if let Some(cached) = cached_detail {
            apply_cached_localization_to_summary(summary, &cached, &normalized_locale);
        }
    }
}

pub async fn localize_search_summaries(
    results: &mut [AnimeSummary],
    tmdb_hits: &[crate::infra::external::tmdb::TmdbLocalizedSearchHit],
    locale: &str,
) {
    if results.is_empty() || !localization::is_portuguese_locale(locale) {
        return;
    }

    let normalized_locale = crate::infra::external::metadata_cache::normalize_locale(Some(locale));
    let ttls = crate::infra::external::metadata_cache::MetadataCacheTtls::load();

    for summary in results.iter_mut() {
        let key = crate::infra::external::metadata_cache::merged_anime_cache_key(
            summary.ids.anilist,
            &normalized_locale,
        );
        if let Some(cached) = load_cached_merged_detail(&key, ttls.merged).await {
            if apply_cached_localization_to_summary(summary, &cached, &normalized_locale) {
                continue;
            }
        }

        if let Some(localized_title) = match_tmdb_localized_title(summary, tmdb_hits) {
            summary.titles.portuguese = Some(localized_title.clone());
            summary.titles.display = localized_title;
            summary.meta.language = normalized_locale.clone();
        }
    }
}

async fn load_cached_merged_detail(key: &str, ttl: std::time::Duration) -> Option<AnimeDetail> {
    if let Some(resp) =
        crate::infra::external::metadata_cache::get::<AnimeDetailResponse>(key, ttl).await
    {
        return Some(resp.data);
    }
    crate::infra::external::metadata_cache::get::<AnimeDetail>(key, ttl).await
}

fn apply_cached_localization_to_summary(
    summary: &mut AnimeSummary,
    cached: &AnimeDetail,
    normalized_locale: &str,
) -> bool {
    let mut title_updated = false;
    if let Some(pt_title) = cached
        .titles
        .portuguese
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        summary.titles.portuguese = Some(pt_title.to_string());
        summary.titles.display = pt_title.to_string();
        summary.meta.language = normalized_locale.to_string();
        title_updated = true;
    }
    if cached
        .meta
        .localized_fields
        .iter()
        .any(|f| f == "synopsis")
    {
        if let Some(pt_synopsis) = cached
            .synopsis
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            summary.synopsis = Some(pt_synopsis.to_string());
        }
    }
    if !cached.genres.is_empty() && localization::is_portuguese_locale(normalized_locale) {
        summary.genres = cached
            .genres
            .iter()
            .map(|g| localization::localize_genre(g))
            .collect();
    }
    title_updated
}

/// Enrich a single AnimeDetail with AniZip and TMDB metadata.
pub async fn enrich_detail_locale(
    mut detail: AnimeDetail,
    locale: &str,
    policy: CachePolicy,
) -> AnimeDetail {
    let anizip = AnizipClient::new().await;
    let fanarttv = FanartTvClient::new().await;
    let tmdb = TmdbClient::new().await;
    let anilist_id = detail.ids.anilist;

    let query = EpisodeQuery {
        anilist_id: Some(anilist_id),
        mal_id: None,
    };

    let anizip_meta = match anizip.fetch_metadata(query).await {
        Ok(meta) => meta,
        Err(e) => {
            warn!(
                "AniZip enrichment failed for detail id {}: {}",
                anilist_id, e
            );
            None
        }
    };
    let mapping_type = anizip_meta
        .as_ref()
        .and_then(|meta| meta.mappings.as_ref())
        .and_then(|mapping| mapping.anime_type.clone());
    let primary_season = anizip_meta
        .as_ref()
        .and_then(adapters::anizip::infer_primary_season);
    if let Some(meta) = anizip_meta.as_ref() {
        adapters::anizip::apply_mappings_to_detail(&mut detail, meta);
    }

    let format_hint = match detail.format {
        AnimeFormat::Movie => "MOVIE",
        _ => "TV",
    };
    let title_candidates = title_candidates_for(&detail.titles);
    let mut media_type = tmdb_media_type(mapping_type.as_deref(), detail.format);
    if detail.ids.tmdb.is_none() && media_type == TmdbMediaType::Tv {
        if let Some(tvdb_id) = detail.ids.tvdb {
            if let Some(found_tmdb) = tmdb.find_tv_id_by_tvdb(tvdb_id).await {
                detail.ids.tmdb = Some(found_tmdb);
            }
        }
    }
    // Fallback: when Ani.zip lacks a TMDB mapping (common on recent anime, movies, and ONAs),
    // resolve TMDB ID by title so PT-BR metadata, synopsis, genres, and logos still apply.
    if detail.ids.tmdb.is_none() {
        if let Some(resolved) = tmdb
            .resolve_ids_by_title(&title_candidates, detail.year, format_hint)
            .await
        {
            if let Some(ref resolved_tmdb) = resolved.tmdb_id {
                if resolved_tmdb.starts_with("movie/") {
                    media_type = TmdbMediaType::Movie;
                } else if resolved_tmdb.starts_with("tv/") {
                    media_type = TmdbMediaType::Tv;
                }
                detail.ids.tmdb = Some(resolved_tmdb.clone());
            }
            if detail.ids.tvdb.is_none() {
                detail.ids.tvdb = resolved.tvdb_id;
            }
        }
    }
    let tmdb_id = detail.ids.tmdb.clone();
    let effective_season = primary_season
        .or_else(|| extract_sequel_season_number_from_titles(&detail.titles));
    let is_subsequent_season_hint = effective_season.is_some_and(|season| season > 1);

    // These resources are independent once Ani.zip / TVDB->TMDB has supplied the IDs.
    // Subsequent seasons keep their own title, trailer, and season overview/poster while
    // still pulling crisp 4K/1080p backdrops and season-aware clearlogos (never tiny 400px strips).
    let (
        fanart_artwork,
        localized_metadata,
        season_metadata,
        poster,
        poster_no_logo,
        fanart_urls,
        tmdb_logo,
        tmdb_trailer,
    ) = tokio::join!(
        fetch_fanart_artwork(
            &fanarttv,
            &tmdb,
            detail.ids.tvdb,
            tmdb_id.as_deref(),
            format_hint,
            &title_candidates,
            detail.year,
            effective_season,
            locale,
        ),
        async {
            match tmdb_id.as_deref() {
                Some(tmdb_id) => {
                    tmdb.fetch_localized_metadata_exact(tmdb_id, media_type, locale, policy)
                        .await
                }
                None => None,
            }
        },
        async {
            match effective_season.filter(|&season| season > 1) {
                Some(season) => {
                    tmdb.fetch_localized_season_metadata(
                        tmdb_id.as_deref(),
                        media_type.as_str(),
                        season,
                        locale,
                    )
                    .await
                }
                None => None,
            }
        },
        async {
            if is_subsequent_season_hint {
                None
            } else {
                tmdb.fetch_best_poster(tmdb_id.as_deref(), media_type.as_str())
                    .await
            }
        },
        async {
            if is_subsequent_season_hint {
                None
            } else {
                tmdb.fetch_best_textless_poster(tmdb_id.as_deref(), media_type.as_str())
                    .await
            }
        },
        tmdb.fetch_best_fanarts_for_season(tmdb_id.as_deref(), media_type.as_str(), effective_season),
        tmdb.fetch_best_logo_for_locale(tmdb_id.as_deref(), media_type.as_str(), locale),
        async {
            if is_subsequent_season_hint {
                None
            } else {
                tmdb.fetch_best_trailer(tmdb_id.as_deref(), media_type.as_str())
                    .await
            }
        },
    );

    let validation_titles = [
        detail.titles.display.as_str(),
        detail.titles.romaji.as_deref().unwrap_or(""),
        detail.titles.english.as_deref().unwrap_or(""),
        detail.titles.native.as_deref().unwrap_or(""),
        detail.titles.portuguese.as_deref().unwrap_or(""),
        detail.synonyms.first().map(String::as_str).unwrap_or(""),
    ];
    let tmdb_validation_candidates: Vec<&str> = localized_metadata
        .as_ref()
        .map(|metadata| {
            let mut list: Vec<&str> = metadata
                .validation_titles
                .iter()
                .map(String::as_str)
                .collect();
            if list.is_empty() {
                if let Some(vt) = metadata.validation_title.as_deref() {
                    list.push(vt);
                }
                if let Some(t) = metadata.title.as_deref() {
                    list.push(t);
                }
            }
            list
        })
        .unwrap_or_default();
    let validation = validator::validate_tmdb_enrichment_with_candidates(
        &validation_titles,
        detail.year,
        format_hint,
        &tmdb_validation_candidates,
        localized_metadata
            .as_ref()
            .and_then(|metadata| metadata.year),
        media_type == TmdbMediaType::Movie,
        is_subsequent_season_hint,
    );

    let matches_root_series = should_use_series_root_assets(
        effective_season,
        &detail.titles,
        detail.year,
        localized_metadata.as_ref(),
    );

    if matches_root_series {
        if let Some(meta) = anizip_meta.as_ref() {
            adapters::anizip::apply_images_to_detail(&mut detail, meta);
        }
    }
    let anizip_logo = detail.artwork.logo.take();
    if adapters::fanarttv::apply_to_detail(&mut detail, &fanart_artwork) {
        push_enriched_from(&mut detail.meta, "fanarttv");
    }
    // Re-evaluate logo across Fanart.tv, TMDB, and AniZip so preferred-language (pt-BR)
    // and season-specific logos beat untagged/English fallback clearlogos.
    detail.artwork.logo = None;
    if let Some((logo, logo_source)) = pick_preferred_logo(
        &fanart_artwork,
        tmdb_logo.as_ref(),
        validation.safe_to_apply,
        anizip_logo,
    ) {
        detail.artwork.logo = Some(logo);
        push_enriched_from(&mut detail.meta, logo_source);
    }

    if validation.safe_to_apply && matches_root_series {
        adapters::tmdb::fill_artwork(&mut detail.artwork, poster, poster_no_logo, fanart_urls);

        if detail.trailer.is_none() {
            if let Some(trailer) = tmdb_trailer {
                detail.trailer = Some(trailer);
                push_enriched_from(&mut detail.meta, "tmdb");
            }
        }

        if adapters::tmdb::apply_localized_text_to_detail(
            &mut detail,
            localized_metadata.as_ref(),
            locale,
        ) {
            push_enriched_from(&mut detail.meta, "tmdb");
        }
    } else if !matches_root_series {
        if validation.safe_to_apply {
            // Fill HD 1080p/4K backdrops without letting Season 1 posters overwrite Season 2+.
            adapters::tmdb::fill_artwork(&mut detail.artwork, None, None, fanart_urls);

            // Localize Season 2+ title to PT-BR (e.g. "Frieren e a Jornada para o Além - 2ª Temporada")
            if localization::is_portuguese_locale(locale) && detail.format != AnimeFormat::Movie {
                if let (Some(season_num), Some(root_title)) = (
                    effective_season.filter(|&s| s >= 2),
                    localized_metadata
                        .as_ref()
                        .and_then(|m| m.title.as_deref())
                        .map(str::trim)
                        .filter(|t| !t.is_empty()),
                ) {
                    let season_title = build_localized_season_title(
                        root_title,
                        season_num,
                        season_metadata.as_ref().and_then(|m| m.name.as_deref()),
                    );
                    detail.titles.portuguese = Some(season_title.clone());
                    detail.titles.display = season_title;
                    detail.meta.language = locale.to_string();
                    detail.meta.translation_validated = true;
                    if !detail.meta.localized_fields.iter().any(|f| f == "title") {
                        detail.meta.localized_fields.push("title".to_string());
                    }
                    push_enriched_from(&mut detail.meta, "tmdb");
                }
            }
        }
        if let Some(season_meta) = season_metadata {
            if let Some(overview) = season_meta.overview {
                detail.synopsis = Some(overview.clone());
                detail.description = Some(overview);
                detail.meta.language = locale.to_string();
                detail.meta.translation_validated = true;
                if !detail
                    .meta
                    .localized_fields
                    .iter()
                    .any(|field| field == "synopsis")
                {
                    detail.meta.localized_fields.push("synopsis".to_string());
                }
                push_enriched_from(&mut detail.meta, "tmdb");
            }
            if let Some(season_poster) = season_meta.poster {
                detail.artwork.poster = Some(season_poster);
                push_enriched_from(&mut detail.meta, "tmdb");
            }
        }
        if validation.safe_to_apply
            && adapters::tmdb::apply_localized_genres_and_studios_to_detail(
                &mut detail,
                localized_metadata.as_ref(),
                locale,
            )
        {
            push_enriched_from(&mut detail.meta, "tmdb");
        }
    }

    // Fallback EN -> PT-BR synopsis translation when TMDB lacked a Portuguese overview
    // (cached 30d in SQLite, 2.5s timeout, strictly fail-open).
    if localization::is_portuguese_locale(locale)
        && !detail
            .meta
            .localized_fields
            .iter()
            .any(|field| field == "synopsis")
    {
        if let Some(raw_synopsis) = detail
            .synopsis
            .as_deref()
            .or(detail.description.as_deref())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
        {
            if let Some(translated) = translator::translate_to_pt_br(&raw_synopsis).await {
                detail.synopsis = Some(translated.clone());
                detail.description = Some(translated);
                detail.meta.language = locale.to_string();
                detail.meta.translation_validated = true;
                detail.meta.localized_fields.push("synopsis".to_string());
                push_enriched_from(&mut detail.meta, "translator");
            }
        }
    }

    localize_detail(&mut detail, locale);
    localize_detail_relations(&mut detail, locale).await;

    detail
}

/// Enrich normalized episodes with TMDB PT-BR translations (plus fail-open PT-BR fallback).
pub async fn enrich_episodes(
    episodes: &mut [Episode],
    anilist_id: i32,
    tmdb_id: Option<&str>,
    anime_type_hint: &str,
) {
    enrich_episodes_with_tvdb(episodes, anilist_id, tmdb_id, None, anime_type_hint).await;
}

/// Enrich normalized episodes resolving missing TMDB IDs via TVDB or cached detail metadata,
/// applying TMDB PT-BR/PT-PT + air_date matching, and translating remaining English episodes.
pub async fn enrich_episodes_with_tvdb(
    episodes: &mut [Episode],
    anilist_id: i32,
    tmdb_id: Option<&str>,
    tvdb_id: Option<i32>,
    anime_type_hint: &str,
) {
    let tmdb = TmdbClient::new().await;

    let mut resolved_tmdb = tmdb_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    if resolved_tmdb.is_none() {
        if let Some(tvdb) = tvdb_id.filter(|&id| id > 0) {
            resolved_tmdb = tmdb.find_tv_id_by_tvdb(tvdb).await;
        }
    }
    if resolved_tmdb.is_none() {
        let key = crate::infra::external::metadata_cache::merged_anime_cache_key(
            anilist_id, "pt-BR",
        );
        let ttls = crate::infra::external::metadata_cache::MetadataCacheTtls::load();
        if let Some(cached) = load_cached_merged_detail(&key, ttls.merged).await {
            resolved_tmdb = cached.ids.tmdb;
        }
    }

    let mut season_numbers: Vec<i32> = episodes
        .iter()
        .map(|ep| ep.season_number.unwrap_or(1))
        .collect();
    // If AniZip mapped continuous episodes (> 24) under a single season, also probe Season 2
    // so TMDB split-season anime still translate later cours accurately.
    if episodes.len() > 24 && !season_numbers.contains(&2) {
        season_numbers.push(2);
    }

    let localized_episodes = tmdb
        .fetch_localized_episodes(resolved_tmdb.as_deref(), anime_type_hint, &season_numbers)
        .await;

    if !localized_episodes.is_empty() {
        adapters::tmdb::apply_episode_translations(episodes, &localized_episodes);
        info!(
            "Applied {} TMDB episode translations for anime {}",
            localized_episodes.len(),
            anilist_id
        );
    }

    // Batch-translate remaining untranslated episode titles & synopses to PT-BR
    // (capped to first 48 missing items per call; cached 30d in SQLite; fail-open).
    translate_remaining_episodes_to_pt_br(episodes).await;
}

async fn translate_remaining_episodes_to_pt_br(episodes: &mut [Episode]) {
    let mut title_targets: Vec<(usize, String)> = Vec::new();
    let mut synopsis_targets: Vec<(usize, String)> = Vec::new();

    for (idx, ep) in episodes.iter_mut().enumerate() {
        if crate::infra::external::tmdb::is_generic_episode_title(&ep.titles.display, ep.number)
            && ep.number > 0
        {
            ep.titles.display = format!("Episódio {}", ep.number);
        }

        if ep.titles.portuguese.is_none()
            && !crate::infra::external::tmdb::is_generic_episode_title(&ep.titles.display, ep.number)
            && !translator::looks_already_portuguese(&ep.titles.display)
            && title_targets.len() < 48
        {
            title_targets.push((idx, ep.titles.display.clone()));
        }

        if !ep.source.translated && synopsis_targets.len() < 24 {
            if let Some(syn) = ep
                .synopsis
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty() && !translator::looks_already_portuguese(s))
            {
                synopsis_targets.push((idx, syn.to_string()));
            }
        }
    }

    let title_inputs: Vec<String> = title_targets.iter().map(|(_, t)| t.clone()).collect();
    let synopsis_inputs: Vec<String> = synopsis_targets.iter().map(|(_, s)| s.clone()).collect();

    let (translated_titles, translated_synopses) = tokio::join!(
        translator::translate_batch_to_pt_br(&title_inputs),
        translator::translate_batch_to_pt_br(&synopsis_inputs),
    );

    for ((idx, _), maybe_pt) in title_targets.into_iter().zip(translated_titles.into_iter()) {
        if let Some(pt) = maybe_pt {
            episodes[idx].titles.portuguese = Some(pt.clone());
            episodes[idx].titles.display = pt;
            episodes[idx].source.translated = true;
        }
    }

    for ((idx, _), maybe_pt) in synopsis_targets
        .into_iter()
        .zip(translated_synopses.into_iter())
    {
        if let Some(pt) = maybe_pt {
            episodes[idx].synopsis = Some(pt);
            episodes[idx].source.translated = true;
        }
    }
}

fn build_localized_season_title(
    root_title: &str,
    season_num: i32,
    tmdb_season_name: Option<&str>,
) -> String {
    if let Some(raw_name) = tmdb_season_name.map(str::trim).filter(|s| !s.is_empty()) {
        let lower = raw_name.to_ascii_lowercase();
        let is_generic = lower == format!("temporada {season_num}")
            || lower == format!("season {season_num}")
            || lower == format!("{season_num}ª temporada")
            || lower == format!("series {season_num}")
            || lower == format!("série {season_num}");
        if !is_generic {
            let norm_root = normalize_unicode_title_tokens(root_title);
            let norm_name = normalize_unicode_title_tokens(raw_name);
            if !norm_root.is_empty() && norm_name.starts_with(&norm_root) {
                return raw_name.to_string();
            }
            if !translator::looks_already_portuguese(raw_name) && lower.starts_with("season ") {
                return format!("{root_title} - {season_num}ª Temporada");
            }
            return format!("{root_title}: {raw_name}");
        }
    }
    format!("{root_title} - {season_num}ª Temporada")
}

// ─── Localization helpers ───────────────────────────────────────────────────────

fn localize_summary(summary: &mut AnimeSummary, locale: &str) {
    summary.format_label = localization::localize_format_for_locale(summary.format, locale);
    summary.status_label = localization::localize_status_for_locale(summary.status, locale);
    summary.season_label = summary
        .season
        .map(|s| localization::localize_season_for_locale(s, locale));
    if localization::is_portuguese_locale(locale) {
        summary.genres = localize_genres_dedup(&summary.genres);
        if let Some(pt) = summary
            .titles
            .portuguese
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            summary.titles.display = pt.to_string();
        }
    }
}

fn localize_detail(detail: &mut AnimeDetail, locale: &str) {
    detail.format_label = localization::localize_format_for_locale(detail.format, locale);
    detail.status_label = localization::localize_status_for_locale(detail.status, locale);
    detail.season_label = detail
        .season
        .map(|s| localization::localize_season_for_locale(s, locale));
    if localization::is_portuguese_locale(locale) {
        let localized = localize_genres_dedup(&detail.genres);
        if !localized.is_empty() {
            detail.genres = localized;
        }
    }
}

async fn localize_detail_relations(detail: &mut AnimeDetail, locale: &str) {
    if detail.relations.is_empty() {
        return;
    }
    let normalized_locale = crate::infra::external::metadata_cache::normalize_locale(Some(locale));
    let ttls = crate::infra::external::metadata_cache::MetadataCacheTtls::load();
    let is_pt = localization::is_portuguese_locale(&normalized_locale);

    for edge in &mut detail.relations {
        localize_summary(&mut edge.node, &normalized_locale);
        if is_pt {
            let key = crate::infra::external::metadata_cache::merged_anime_cache_key(
                edge.node.ids.anilist,
                &normalized_locale,
            );
            if let Some(cached) = load_cached_merged_detail(&key, ttls.merged).await {
                apply_cached_localization_to_summary(&mut edge.node, &cached, &normalized_locale);
            }
        }
    }
}

fn localize_genres_dedup(genres: &[String]) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::with_capacity(genres.len());
    for genre in genres {
        let localized = localization::localize_genre(genre);
        let key = localized.to_lowercase();
        if !key.is_empty() && seen.insert(key) {
            out.push(localized);
        }
    }
    out
}

#[allow(clippy::too_many_arguments)]
async fn fetch_fanart_artwork(
    fanarttv: &FanartTvClient,
    tmdb: &TmdbClient,
    tvdb_id: Option<i32>,
    tmdb_id: Option<&str>,
    format_hint: &str,
    title_candidates: &[String],
    year: Option<i32>,
    season: Option<i32>,
    locale: &str,
) -> crate::infra::external::fanarttv::FanartTvArtwork {
    let direct = fanarttv
        .fetch_best_artwork_for_season_locale(tvdb_id, tmdb_id, format_hint, season, locale)
        .await;
    if direct.logo.is_some() || !direct.backgrounds.is_empty() || direct.poster.is_some() {
        return direct;
    }

    let Some(resolved) = tmdb
        .resolve_ids_by_title(title_candidates, year, format_hint)
        .await
    else {
        return direct;
    };

    fanarttv
        .fetch_best_artwork_for_season_locale(
            tvdb_id.or(resolved.tvdb_id),
            tmdb_id.or(resolved.tmdb_id.as_deref()),
            format_hint,
            season,
            locale,
        )
        .await
}

fn pick_preferred_logo(
    fanart: &crate::infra::external::fanarttv::FanartTvArtwork,
    tmdb_logo: Option<&crate::infra::external::tmdb::TmdbLogoCandidate>,
    tmdb_safe: bool,
    anizip_logo: Option<String>,
) -> Option<(String, &'static str)> {
    let fanart_logo = fanart
        .logo
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string);
    let tmdb_candidate = tmdb_safe
        .then_some(tmdb_logo)
        .flatten()
        .filter(|candidate| !candidate.url.trim().is_empty());

    if fanart.logo_matches_locale && fanart.logo_is_season_specific {
        if let Some(url) = fanart_logo {
            return Some((url, "fanarttv"));
        }
    }
    if fanart.logo_matches_locale {
        if let Some(url) = fanart_logo {
            return Some((url, "fanarttv"));
        }
    }
    if let Some(candidate) = tmdb_candidate.filter(|c| c.matches_preferred_language) {
        return Some((candidate.url.clone(), "tmdb"));
    }
    if fanart.logo_is_season_specific {
        if let Some(url) = fanart_logo {
            return Some((url, "fanarttv"));
        }
    }
    if let Some(url) = fanart_logo {
        return Some((url, "fanarttv"));
    }
    if let Some(candidate) = tmdb_candidate {
        return Some((candidate.url.clone(), "tmdb"));
    }
    anizip_logo
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .map(|url| (url, "anizip"))
}

fn normalize_unicode_title_tokens(value: &str) -> String {
    value
        .trim()
        .to_lowercase()
        .chars()
        .filter(|ch| ch.is_alphanumeric())
        .collect()
}

fn extract_sequel_season_number(summary: &AnimeSummary) -> Option<i32> {
    extract_sequel_season_number_from_titles(&summary.titles)
}

fn extract_sequel_season_number_from_titles(titles: &Titles) -> Option<i32> {
    if let Some(native) = titles.native.as_deref() {
        for raw in native.split_whitespace() {
            if let Some(rest) = raw.strip_prefix('第').and_then(|s| s.strip_suffix('期')) {
                if let Ok(num) = rest.parse::<i32>() {
                    if (2..=20).contains(&num) {
                        return Some(num);
                    }
                }
            }
        }
    }

    for candidate in [
        Some(titles.display.as_str()),
        titles.english.as_deref(),
        titles.romaji.as_deref(),
    ]
    .into_iter()
    .flatten()
    {
        let tokens: Vec<String> = candidate
            .to_ascii_lowercase()
            .split(|ch: char| !ch.is_ascii_alphanumeric())
            .filter(|token| !token.is_empty())
            .map(ToString::to_string)
            .collect();

        for window in tokens.windows(2) {
            if matches!(window[0].as_str(), "season" | "s") {
                if let Ok(num) = window[1].parse::<i32>() {
                    if (2..=20).contains(&num) {
                        return Some(num);
                    }
                }
            }
            if matches!(window[1].as_str(), "season") {
                let parsed = match window[0].as_str() {
                    "2nd" | "second" | "2" => Some(2),
                    "3rd" | "third" | "3" => Some(3),
                    "4th" | "fourth" | "4" => Some(4),
                    "5th" | "fifth" | "5" => Some(5),
                    other => other
                        .trim_end_matches(|c: char| matches!(c, 't' | 'h' | 's' | 'n' | 'd' | 'r'))
                        .parse::<i32>()
                        .ok()
                        .filter(|&n| (2..=20).contains(&n)),
                };
                if parsed.is_some() {
                    return parsed;
                }
            }
        }
    }

    None
}

fn match_tmdb_localized_title(
    summary: &AnimeSummary,
    hits: &[crate::infra::external::tmdb::TmdbLocalizedSearchHit],
) -> Option<String> {
    if hits.is_empty() {
        return None;
    }

    let season_num = extract_sequel_season_number(summary);
    let summary_native = summary
        .titles
        .native
        .as_deref()
        .map(normalize_unicode_title_tokens)
        .filter(|s| !s.is_empty());
    let summary_latin: Vec<String> = [
        Some(summary.titles.display.as_str()),
        summary.titles.romaji.as_deref(),
        summary.titles.english.as_deref(),
    ]
    .into_iter()
    .flatten()
    .map(normalize_unicode_title_tokens)
    .filter(|s| !s.is_empty())
    .collect();

    for hit in hits {
        let hit_title = hit.title.trim();
        if hit_title.is_empty() {
            continue;
        }
        let hit_orig_norm = hit
            .original_title
            .as_deref()
            .map(normalize_unicode_title_tokens)
            .filter(|s| !s.is_empty());
        let hit_title_norm = normalize_unicode_title_tokens(hit_title);

        let exact_match = summary_native
            .as_deref()
            .zip(hit_orig_norm.as_deref())
            .is_some_and(|(a, b)| a == b)
            || summary_latin
                .iter()
                .any(|cand| !hit_title_norm.is_empty() && cand == &hit_title_norm);

        if exact_match {
            return match season_num {
                Some(n) if summary.format != AnimeFormat::Movie => {
                    Some(format!("{hit_title} - {n}ª Temporada"))
                }
                _ => Some(hit_title.to_string()),
            };
        }

        if let (Some(n), Some(native), Some(orig_norm)) =
            (season_num, summary_native.as_deref(), hit_orig_norm.as_deref())
        {
            if native.starts_with(orig_norm) && summary.format != AnimeFormat::Movie {
                return Some(format!("{hit_title} - {n}ª Temporada"));
            }
        }

        if let (Some(n), Some(orig_norm)) = (season_num, hit_orig_norm.as_deref()) {
            if summary_latin.iter().any(|cand| cand.starts_with(orig_norm))
                && summary.format != AnimeFormat::Movie
            {
                return Some(format!("{hit_title} - {n}ª Temporada"));
            }
        }
    }

    None
}

fn title_candidates_for(titles: &Titles) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    [
        Some(titles.display.as_str()),
        titles.english.as_deref(),
        titles.romaji.as_deref(),
        titles.native.as_deref(),
        titles.portuguese.as_deref(),
    ]
    .into_iter()
    .flatten()
    .map(str::trim)
    .filter(|title| !title.is_empty())
    .filter(|title| seen.insert(title.to_ascii_lowercase()))
    .map(ToString::to_string)
    .collect()
}

fn should_use_series_root_assets(
    primary_season: Option<i32>,
    titles: &Titles,
    anilist_year: Option<i32>,
    localized_metadata: Option<&crate::infra::external::tmdb::TmdbLocalizedMetadata>,
) -> bool {
    if primary_season.is_some_and(|season| season > 1) {
        return false;
    }

    localized_metadata.is_none_or(|meta| {
        let year_matches = match (anilist_year, meta.year) {
            (Some(al_year), Some(tm_year)) => (al_year - tm_year).abs() <= 1,
            _ => true,
        };
        let title_matches = meta.title.as_deref().is_none_or(|tmdb_title| {
            adapters::tmdb::is_series_root_title_match(titles, anilist_year, tmdb_title, meta.year)
        });
        year_matches && title_matches
    })
}

fn push_enriched_from(meta: &mut AnimeMeta, source: &str) {
    if !meta.enriched_from.iter().any(|item| item == source) {
        meta.enriched_from.push(source.to_string());
    }
}

fn tmdb_media_type(mapping_type: Option<&str>, format: AnimeFormat) -> TmdbMediaType {
    if mapping_type.is_some_and(|kind| kind.eq_ignore_ascii_case("movie"))
        || mapping_type.is_none() && format == AnimeFormat::Movie
    {
        TmdbMediaType::Movie
    } else {
        TmdbMediaType::Tv
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn anizip_type_takes_precedence_over_anilist_format() {
        assert_eq!(
            tmdb_media_type(Some("MOVIE"), AnimeFormat::Tv),
            TmdbMediaType::Movie
        );
        assert_eq!(
            tmdb_media_type(Some("TV"), AnimeFormat::Movie),
            TmdbMediaType::Tv
        );
    }

    #[test]
    fn anilist_format_is_used_when_mapping_has_no_type() {
        assert_eq!(
            tmdb_media_type(None, AnimeFormat::Movie),
            TmdbMediaType::Movie
        );
        assert_eq!(tmdb_media_type(None, AnimeFormat::Ona), TmdbMediaType::Tv);
    }

    #[test]
    fn subsequent_seasons_reject_parent_series_root_assets() {
        let sequel_titles = Titles {
            display: "MUSHI-SHI The Next Passage".to_string(),
            romaji: Some("Mushishi Zoku Shou".to_string()),
            english: Some("MUSHI-SHI The Next Passage".to_string()),
            native: Some("蟲師 続章".to_string()),
            portuguese: None,
        };
        let parent_meta = crate::infra::external::tmdb::TmdbLocalizedMetadata {
            title: Some("Mushi-Shi".to_string()),
            year: Some(2005),
            ..Default::default()
        };

        assert!(!should_use_series_root_assets(
            Some(2),
            &sequel_titles,
            Some(2014),
            Some(&parent_meta),
        ));
        assert!(!should_use_series_root_assets(
            Some(1),
            &sequel_titles,
            Some(2014),
            Some(&parent_meta),
        ));

        let s1_titles = Titles {
            display: "Mushishi".to_string(),
            romaji: Some("Mushishi".to_string()),
            english: Some("MUSHI-SHI".to_string()),
            native: Some("蟲師".to_string()),
            portuguese: None,
        };
        assert!(should_use_series_root_assets(
            Some(1),
            &s1_titles,
            Some(2005),
            Some(&parent_meta),
        ));
    }

    #[test]
    fn preferred_logo_prioritizes_tmdb_pt_br_over_english_fanart_and_anizip() {
        let english_fanart = crate::infra::external::fanarttv::FanartTvArtwork {
            logo: Some("https://assets.fanart.tv/en-logo.png".into()),
            logo_matches_locale: false,
            logo_is_season_specific: false,
            ..Default::default()
        };
        let tmdb_pt = crate::infra::external::tmdb::TmdbLogoCandidate {
            url: "https://image.tmdb.org/t/p/original/pt-br-logo.png".into(),
            matches_preferred_language: true,
        };

        let picked = pick_preferred_logo(
            &english_fanart,
            Some(&tmdb_pt),
            true,
            Some("https://artworks.thetvdb.com/anizip-en.png".into()),
        );
        assert_eq!(
            picked,
            Some((
                "https://image.tmdb.org/t/p/original/pt-br-logo.png".to_string(),
                "tmdb"
            ))
        );

        let pt_s2_fanart = crate::infra::external::fanarttv::FanartTvArtwork {
            logo: Some("https://assets.fanart.tv/pt-s2-logo.png".into()),
            logo_matches_locale: true,
            logo_is_season_specific: true,
            ..Default::default()
        };
        let picked_s2 = pick_preferred_logo(&pt_s2_fanart, Some(&tmdb_pt), true, None);
        assert_eq!(
            picked_s2,
            Some(("https://assets.fanart.tv/pt-s2-logo.png".to_string(), "fanarttv"))
        );

        let en_s2_fanart = crate::infra::external::fanarttv::FanartTvArtwork {
            logo: Some("https://assets.fanart.tv/en-s2-logo.png".into()),
            logo_matches_locale: false,
            logo_is_season_specific: true,
            ..Default::default()
        };
        let tmdb_en = crate::infra::external::tmdb::TmdbLogoCandidate {
            url: "https://image.tmdb.org/t/p/original/en-logo.png".into(),
            matches_preferred_language: false,
        };
        let picked_fallback_s2 = pick_preferred_logo(&en_s2_fanart, Some(&tmdb_en), true, None);
        assert_eq!(
            picked_fallback_s2,
            Some(("https://assets.fanart.tv/en-s2-logo.png".to_string(), "fanarttv"))
        );

        let en_fanart_matched = crate::infra::external::fanarttv::FanartTvArtwork {
            logo: Some("https://assets.fanart.tv/en-curated-logo.png".into()),
            logo_matches_locale: true,
            logo_is_season_specific: false,
            ..Default::default()
        };
        let tmdb_en_matched = crate::infra::external::tmdb::TmdbLogoCandidate {
            url: "https://image.tmdb.org/t/p/original/en-white-logo.png".into(),
            matches_preferred_language: true,
        };
        let picked_en = pick_preferred_logo(&en_fanart_matched, Some(&tmdb_en_matched), true, None);
        assert_eq!(
            picked_en,
            Some(("https://assets.fanart.tv/en-curated-logo.png".to_string(), "fanarttv"))
        );
    }

    #[test]
    fn localized_search_helper_translates_main_seasons_and_genres_to_pt_br() {
        let hits = vec![crate::infra::external::tmdb::TmdbLocalizedSearchHit {
            id: 209867,
            media_type: TmdbMediaType::Tv,
            title: "Frieren e a Jornada para o Além".into(),
            original_title: Some("葬送のフリーレン".into()),
            year: Some(2023),
        }];

        let mk_summary = |id: &str, display: &str, native: &str, format: AnimeFormat| AnimeSummary {
            id: id.into(),
            kind: "ANIME".into(),
            ids: AnimeIds {
                anilist: id.parse().unwrap_or(1),
                ..Default::default()
            },
            titles: Titles {
                display: display.into(),
                romaji: Some(display.into()),
                english: Some(display.into()),
                native: Some(native.into()),
                portuguese: None,
            },
            format,
            format_label: "".into(),
            status: AnimeStatus::Finished,
            status_label: "".into(),
            season: Some(AnimeSeason::Fall),
            season_label: None,
            year: Some(2023),
            start_date: None,
            episodes: Some(28),
            score: None,
            popularity: None,
            synopsis: None,
            genres: vec!["Adventure".into(), "Drama".into()],
            artwork: Artwork::default(),
            trailer: None,
            meta: AnimeMeta::default(),
        };

        let mut s1 = mk_summary("154587", "Frieren: Beyond Journey's End", "葬送のフリーレン", AnimeFormat::Tv);
        let mut s2 = mk_summary("182255", "Frieren: Beyond Journey's End Season 2", "葬送のフリーレン 第2期", AnimeFormat::Tv);
        let mut ona = mk_summary("170000", "Sousou no Frieren: ●● no Mahou", "葬送のフリーレン ～●●の魔法～", AnimeFormat::Ona);

        for item in [&mut s1, &mut s2, &mut ona] {
            if let Some(title) = match_tmdb_localized_title(item, &hits) {
                item.titles.portuguese = Some(title);
            }
        }
        let localized = prepare_catalog_summaries_locale(vec![s1, s2, ona], "pt-BR");

        assert_eq!(localized[0].titles.display, "Frieren e a Jornada para o Além");
        assert_eq!(localized[1].titles.display, "Frieren e a Jornada para o Além - 2ª Temporada");
        assert_eq!(localized[2].titles.display, "Sousou no Frieren: ●● no Mahou");
        assert_eq!(localized[0].genres, vec!["Aventura".to_string(), "Drama".to_string()]);
    }

    #[test]
    fn localize_detail_translates_genres_even_without_tmdb() {
        let raw = serde_json::json!({
            "id": 154587,
            "title": { "romaji": "Sousou no Frieren" },
            "format": "TV",
            "status": "FINISHED",
            "season": "FALL",
            "genres": ["Action", "Adventure", "Fantasy", "Slice of Life", "Sci-Fi"]
        });
        let mut detail = crate::domain::adapters::anilist::to_anime_detail(&raw).unwrap();
        localize_detail(&mut detail, "pt-BR");

        assert_eq!(detail.format_label, "Série");
        assert_eq!(detail.status_label, "Completo");
        assert_eq!(detail.season_label.as_deref(), Some("Outono"));
        assert_eq!(
            detail.genres,
            vec![
                "Ação".to_string(),
                "Aventura".to_string(),
                "Fantasia".to_string(),
                "Cotidiano".to_string(),
                "Ficção Científica".to_string(),
            ]
        );
    }

    #[test]
    fn season_two_pt_br_title_builder_formats_generic_and_arc_names() {
        assert_eq!(
            build_localized_season_title("Diários de uma Apotecária", 2, Some("Temporada 2")),
            "Diários de uma Apotecária - 2ª Temporada"
        );
        assert_eq!(
            build_localized_season_title("Jujutsu Kaisen", 2, Some("Incidente de Shibuya")),
            "Jujutsu Kaisen: Incidente de Shibuya"
        );
        assert_eq!(
            build_localized_season_title("Frieren e a Jornada para o Além", 2, None),
            "Frieren e a Jornada para o Além - 2ª Temporada"
        );
    }
}
