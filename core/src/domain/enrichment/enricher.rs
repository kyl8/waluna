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
        if let Some(cached) =
            crate::infra::external::metadata_cache::get::<AnimeDetail>(&key, ttls.merged).await
        {
            if let Some(pt_title) = cached
                .titles
                .portuguese
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                summary.titles.portuguese = Some(pt_title.to_string());
                summary.titles.display = pt_title.to_string();
                summary.meta.language = normalized_locale.clone();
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
    let media_type = tmdb_media_type(mapping_type.as_deref(), detail.format);
    if detail.ids.tmdb.is_none() && media_type == TmdbMediaType::Tv {
        if let Some(tvdb_id) = detail.ids.tvdb {
            if let Some(found_tmdb) = tmdb.find_tv_id_by_tvdb(tvdb_id).await {
                detail.ids.tmdb = Some(found_tmdb);
            }
        }
    }
    let tmdb_id = detail.ids.tmdb.clone();
    let is_subsequent_season_hint = primary_season.is_some_and(|season| season > 1);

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
            primary_season,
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
            match primary_season.filter(|&season| season > 1) {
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
        tmdb.fetch_best_fanarts_for_season(tmdb_id.as_deref(), media_type.as_str(), primary_season),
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

    let matches_root_series = should_use_series_root_assets(
        primary_season,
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

fn localize_summary(summary: &mut AnimeSummary, locale: &str) {
    summary.format_label = localization::localize_format(summary.format);
    summary.status_label = localization::localize_status(summary.status);
    summary.season_label = summary.season.map(localization::localize_season);
    if localization::is_portuguese_locale(locale) {
        summary.genres = summary
            .genres
            .iter()
            .map(|genre| localization::localize_genre(genre))
            .collect();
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

fn localize_detail(detail: &mut AnimeDetail) {
    detail.format_label = localization::localize_format(detail.format);
    detail.status_label = localization::localize_status(detail.status);
    detail.season_label = detail.season.map(localization::localize_season);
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
    if let Some(candidate) = tmdb_candidate.filter(|c| c.matches_preferred_language) {
        return Some((candidate.url.clone(), "tmdb"));
    }
    if fanart.logo_matches_locale {
        if let Some(url) = fanart_logo {
            return Some((url, "fanarttv"));
        }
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
    if let Some(native) = summary.titles.native.as_deref() {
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
        Some(summary.titles.display.as_str()),
        summary.titles.english.as_deref(),
        summary.titles.romaji.as_deref(),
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
}
