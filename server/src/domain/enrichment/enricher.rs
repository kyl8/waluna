use tracing::{info, warn};

use crate::domain::adapters;
use crate::domain::enrichment::localization;
use crate::domain::enrichment::validator;
use crate::domain::models::*;
use crate::infra::external::anizip::{AnizipClient, EpisodeQuery};
use crate::infra::external::fanarttv::FanartTvClient;
use crate::infra::external::metadata_cache::CachePolicy;
use crate::infra::external::tmdb::{TmdbClient, TmdbMediaType};

/// Shapes catalog results for cards without starting an AniZip/TMDB/Fanart
/// request tree for every item. Full cross-provider enrichment belongs to the
/// details route, where those fields are consumed.
pub fn prepare_catalog_summaries(mut animes: Vec<AnimeSummary>) -> Vec<AnimeSummary> {
    for anime in &mut animes {
        localize_summary(anime);
    }
    animes
}

/// Enrich a single AnimeDetail with AniZip and TMDB metadata.
pub async fn enrich_detail(detail: AnimeDetail) -> AnimeDetail {
    enrich_detail_locale(detail, "pt-BR", CachePolicy::UseCache).await
}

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

    let mapping_type = match anizip.fetch_metadata(query).await {
        Ok(Some(meta)) => {
            let mapping_type = meta
                .mappings
                .as_ref()
                .and_then(|mapping| mapping.anime_type.clone());
            adapters::anizip::apply_anizip_to_detail(&mut detail, &meta);
            mapping_type
        }
        Ok(None) => None,
        Err(e) => {
            warn!(
                "AniZip enrichment failed for detail id {}: {}",
                anilist_id, e
            );
            None
        }
    };

    let tmdb_id = detail.ids.tmdb.clone();
    let format_hint = match detail.format {
        AnimeFormat::Movie => "MOVIE",
        _ => "TV",
    };
    let title_candidates = title_candidates_for(&detail.titles);
    let media_type = tmdb_media_type(mapping_type.as_deref(), detail.format);

    // These resources are independent once Ani.zip has supplied the exact IDs.
    // Loading them together keeps hover previews responsive even during AniList outages.
    let (
        fanart_artwork,
        localized_metadata,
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
        tmdb.fetch_best_poster(tmdb_id.as_deref(), media_type.as_str()),
        tmdb.fetch_best_textless_poster(tmdb_id.as_deref(), media_type.as_str()),
        tmdb.fetch_best_fanarts(tmdb_id.as_deref(), media_type.as_str()),
        tmdb.fetch_best_logo(tmdb_id.as_deref(), media_type.as_str()),
        tmdb.fetch_best_trailer(tmdb_id.as_deref(), media_type.as_str()),
    );

    if adapters::fanarttv::apply_to_detail(&mut detail, &fanart_artwork) {
        push_enriched_from(&mut detail.meta, "fanarttv");
    }

    let patch = adapters::tmdb::to_enrichment_patch(None, poster, poster_no_logo, fanart_urls);
    let validation_titles = [
        detail.titles.display.as_str(),
        detail.titles.romaji.as_deref().unwrap_or(""),
        detail.titles.english.as_deref().unwrap_or(""),
        detail.titles.native.as_deref().unwrap_or(""),
        detail.titles.portuguese.as_deref().unwrap_or(""),
        detail.synonyms.first().map(String::as_str).unwrap_or(""),
    ];
    let validation = validator::validate_tmdb_enrichment(
        &validation_titles,
        detail.year,
        format_hint,
        localized_metadata
            .as_ref()
            .and_then(|metadata| metadata.validation_title.as_deref())
            .or_else(|| localized_metadata.as_ref()?.title.as_deref()),
        localized_metadata
            .as_ref()
            .and_then(|metadata| metadata.year),
        media_type == TmdbMediaType::Movie,
    );
    if validation.safe_to_apply {
        adapters::tmdb::apply_image_patch_to_detail(&mut detail, &patch);

        if detail.artwork.logo.is_none() {
            if let Some(logo) = tmdb_logo {
                detail.artwork.logo = Some(logo);
                push_enriched_from(&mut detail.meta, "tmdb");
            }
        }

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
    }

    localize_detail(&mut detail);

    detail
}

/// Enrich normalized episodes with TMDB PT-BR translations.
pub async fn enrich_episodes(
    episodes: &mut [Episode],
    anilist_id: i32,
    tmdb_id: Option<&str>,
    anime_type_hint: &str,
) {
    let tmdb = TmdbClient::new().await;

    let season_numbers: Vec<i32> = episodes
        .iter()
        .map(|ep| ep.season_number.unwrap_or(1))
        .collect();

    let localized_episodes = tmdb
        .fetch_localized_episodes(tmdb_id, anime_type_hint, &season_numbers)
        .await;

    if !localized_episodes.is_empty() {
        adapters::tmdb::apply_episode_translations(episodes, &localized_episodes);
        info!(
            "Applied {} TMDB episode translations for anime {}",
            localized_episodes.len(),
            anilist_id
        );
    }
}

// ─── Localization helpers ───────────────────────────────────────────────────────

fn localize_summary(summary: &mut AnimeSummary) {
    summary.format_label = localization::localize_format(summary.format);
    summary.status_label = localization::localize_status(summary.status);
    summary.season_label = summary.season.map(localization::localize_season);
}

fn localize_detail(detail: &mut AnimeDetail) {
    detail.format_label = localization::localize_format(detail.format);
    detail.status_label = localization::localize_status(detail.status);
    detail.season_label = detail.season.map(localization::localize_season);
}

async fn fetch_fanart_artwork(
    fanarttv: &FanartTvClient,
    tmdb: &TmdbClient,
    tvdb_id: Option<i32>,
    tmdb_id: Option<&str>,
    format_hint: &str,
    title_candidates: &[String],
    year: Option<i32>,
) -> crate::infra::external::fanarttv::FanartTvArtwork {
    let direct = fanarttv
        .fetch_best_artwork(tvdb_id, tmdb_id, format_hint)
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
        .fetch_best_artwork(
            tvdb_id.or(resolved.tvdb_id),
            tmdb_id.or(resolved.tmdb_id.as_deref()),
            format_hint,
        )
        .await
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
}
