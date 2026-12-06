use crate::domain::models::*;
#[cfg(test)]
use crate::infra::external::tmdb::TmdbStudioMetadata;
use crate::infra::external::tmdb::{TmdbEpisodeMetadata, TmdbLocalizedMetadata};

// ─── Enrichment Patches ─────────────────────────────────────────────────────────

/// Patch produced by TMDB adapter — applied to AnimeSummary/AnimeDetail after validation.
#[derive(Debug, Clone, Default)]
pub struct TmdbEnrichmentPatch {
    pub title_portuguese: Option<String>,
    pub synopsis_portuguese: Option<String>,
    pub genres_portuguese: Vec<String>,
    pub poster: Option<String>,
    pub poster_no_logo: Option<String>,
    pub fanart_no_logo: Option<String>,
    pub fanart_no_logo_2: Option<String>,
}

// ─── Adapter ────────────────────────────────────────────────────────────────────

/// Convert TMDB localized metadata into an enrichment patch.
pub fn to_enrichment_patch(
    localized: Option<&TmdbLocalizedMetadata>,
    poster_url: Option<String>,
    poster_no_logo_url: Option<String>,
    fanart_urls: Vec<String>,
) -> TmdbEnrichmentPatch {
    let mut patch = TmdbEnrichmentPatch::default();

    if let Some(meta) = localized {
        patch.title_portuguese = meta.title.clone();
        patch.synopsis_portuguese = meta.overview.clone();
        if !meta.genres.is_empty() {
            patch.genres_portuguese = meta.genres.clone();
        }
    }

    patch.poster = poster_url
        .map(|u| u.trim().to_string())
        .filter(|u| !u.is_empty());

    patch.poster_no_logo = poster_no_logo_url
        .map(|u| u.trim().to_string())
        .filter(|u| !u.is_empty());

    patch.fanart_no_logo = fanart_urls
        .first()
        .map(|u| u.trim().to_string())
        .filter(|u| !u.is_empty());

    patch.fanart_no_logo_2 = fanart_urls
        .get(1)
        .map(|u| u.trim().to_string())
        .filter(|u| !u.is_empty());

    patch
}

/// Apply a validated TMDB enrichment patch to an AnimeSummary.
pub fn apply_patch_to_summary(summary: &mut AnimeSummary, patch: &TmdbEnrichmentPatch) {
    if let Some(pt_title) = patch.title_portuguese.as_ref() {
        summary.titles.portuguese = Some(pt_title.clone());
        summary.titles.display = pt_title.clone();
    }

    if let Some(pt_synopsis) = patch.synopsis_portuguese.as_ref() {
        summary.synopsis = Some(pt_synopsis.clone());
    }

    if !patch.genres_portuguese.is_empty() {
        summary.genres = patch.genres_portuguese.clone();
    }

    apply_artwork_patch(&mut summary.artwork, patch);

    summary.meta.language = "pt-BR".to_string();
}

/// Apply a validated TMDB enrichment patch to an AnimeDetail.
pub fn apply_patch_to_detail(detail: &mut AnimeDetail, patch: &TmdbEnrichmentPatch) {
    if let Some(pt_title) = patch.title_portuguese.as_ref() {
        detail.titles.portuguese = Some(pt_title.clone());
        detail.titles.display = pt_title.clone();
    }

    if let Some(pt_synopsis) = patch.synopsis_portuguese.as_ref() {
        detail.synopsis = Some(pt_synopsis.clone());
        detail.description = Some(pt_synopsis.clone());
    }

    if !patch.genres_portuguese.is_empty() {
        detail.genres = patch.genres_portuguese.clone();
    }

    apply_artwork_patch(&mut detail.artwork, patch);

    detail.meta.language = "pt-BR".to_string();
}

/// Applies only artwork fields. Kept separate so canonical ID-based text
/// enrichment cannot accidentally change the existing image selection flow.
pub fn apply_image_patch_to_summary(summary: &mut AnimeSummary, patch: &TmdbEnrichmentPatch) {
    apply_artwork_patch(&mut summary.artwork, patch);
}

pub fn apply_image_patch_to_detail(detail: &mut AnimeDetail, patch: &TmdbEnrichmentPatch) {
    apply_artwork_patch(&mut detail.artwork, patch);
}

fn apply_artwork_patch(artwork: &mut Artwork, patch: &TmdbEnrichmentPatch) {
    // Preserve Fanart.tv clean logoless backgrounds and HD posters when already present.
    if artwork.fanart_no_logo.is_none() {
        if let Some(fanart) = patch.fanart_no_logo.as_ref() {
            artwork.fanart_no_logo = Some(fanart.clone());
        }
    }
    if artwork.fanart_no_logo_2.is_none() {
        if let Some(fanart) = patch.fanart_no_logo_2.as_ref() {
            artwork.fanart_no_logo_2 = Some(fanart.clone());
        }
    }
    if artwork.poster.is_none() {
        if let Some(poster) = patch.poster.as_ref() {
            artwork.poster = Some(poster.clone());
        }
    }
    if artwork.poster_no_logo.is_none() {
        if let Some(poster) = patch.poster_no_logo.as_ref() {
            artwork.poster_no_logo = Some(poster.clone());
        }
    }
}

/// Applies TMDB localized metadata resolved by an exact Ani.zip mapping.
pub fn apply_localized_text_to_summary(
    summary: &mut AnimeSummary,
    localized: Option<&TmdbLocalizedMetadata>,
    locale: &str,
) -> bool {
    let text_changed = apply_localized_text(
        &mut summary.titles,
        &mut summary.synopsis,
        None,
        localized,
        locale,
    );
    let genres_changed = apply_localized_genres(&mut summary.genres, localized);
    let changed = text_changed || genres_changed;
    if changed {
        summary.meta.language = locale.to_string();
        summary.meta.translation_validated = true;
        summary.meta.localized_fields = localized_field_names(localized);
    }
    changed
}

pub fn apply_localized_text_to_detail(
    detail: &mut AnimeDetail,
    localized: Option<&TmdbLocalizedMetadata>,
    locale: &str,
) -> bool {
    let text_changed = apply_localized_text(
        &mut detail.titles,
        &mut detail.synopsis,
        Some(&mut detail.description),
        localized,
        locale,
    );
    let genres_changed = apply_localized_genres(&mut detail.genres, localized);
    let studios_changed = apply_studio_metadata(&mut detail.studios, localized);
    let changed = text_changed || genres_changed || studios_changed;
    if changed {
        detail.meta.language = locale.to_string();
        detail.meta.translation_validated = true;
        detail.meta.localized_fields = localized_field_names(localized);
    }
    changed
}

fn apply_studio_metadata(
    studios: &mut Vec<Studio>,
    localized: Option<&TmdbLocalizedMetadata>,
) -> bool {
    let Some(metadata) = localized else {
        return false;
    };
    if metadata.studios.is_empty() {
        return false;
    }

    if studios.is_empty() {
        studios.extend(
            metadata
                .studios
                .iter()
                .enumerate()
                .map(|(index, studio)| Studio {
                    id: 0,
                    name: studio.name.clone(),
                    is_main: index == 0,
                    logo: studio.logo.clone(),
                    country_code: studio.country_code.clone(),
                }),
        );
        return true;
    }

    let mut changed = false;
    for studio in studios {
        let key = normalized_studio_name(&studio.name);
        let Some(enriched) = metadata
            .studios
            .iter()
            .find(|candidate| normalized_studio_name(&candidate.name) == key)
        else {
            continue;
        };

        if studio.logo.is_none() && enriched.logo.is_some() {
            studio.logo.clone_from(&enriched.logo);
            changed = true;
        }
        if studio.country_code.is_none() && enriched.country_code.is_some() {
            studio.country_code.clone_from(&enriched.country_code);
            changed = true;
        }
    }
    changed
}

fn normalized_studio_name(value: &str) -> String {
    value
        .to_ascii_lowercase()
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() {
                character
            } else {
                ' '
            }
        })
        .collect::<String>()
        .split_whitespace()
        .filter(|token| {
            !matches!(
                *token,
                "animation"
                    | "animations"
                    | "studio"
                    | "studios"
                    | "company"
                    | "corporation"
                    | "inc"
                    | "ltd"
                    | "co"
            )
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn apply_localized_text(
    titles: &mut Titles,
    synopsis: &mut Option<String>,
    mut description: Option<&mut Option<String>>,
    localized: Option<&TmdbLocalizedMetadata>,
    locale: &str,
) -> bool {
    let mut changed = false;
    if let Some(title) = localized
        .and_then(|metadata| metadata.title.as_deref())
        .map(str::trim)
        .filter(|title| !title.is_empty())
    {
        if locale.eq_ignore_ascii_case("pt-BR") || locale.eq_ignore_ascii_case("pt") {
            titles.portuguese = Some(title.to_string());
        }
        titles.display = title.to_string();
        changed = true;
    } else if let Some(fallback) = [
        titles.english.as_deref(),
        titles.romaji.as_deref(),
        titles.native.as_deref(),
    ]
    .into_iter()
    .flatten()
    .map(str::trim)
    .find(|title| !title.is_empty())
    {
        titles.display = fallback.to_string();
    }

    if let Some(overview) = localized
        .and_then(|metadata| metadata.overview.as_deref())
        .map(str::trim)
        .filter(|overview| !overview.is_empty())
    {
        *synopsis = Some(overview.to_string());
        if let Some(description) = description.as_mut() {
            **description = Some(overview.to_string());
        }
        changed = true;
    }
    changed
}

fn apply_localized_genres(
    genres: &mut Vec<String>,
    localized: Option<&TmdbLocalizedMetadata>,
) -> bool {
    let Some(localized_genres) = localized.map(|metadata| {
        metadata
            .genres
            .iter()
            .map(|genre| genre.trim())
            .filter(|genre| !genre.is_empty())
            .map(ToString::to_string)
            .collect::<Vec<_>>()
    }) else {
        return false;
    };

    if localized_genres.is_empty() || *genres == localized_genres {
        return false;
    }

    *genres = localized_genres;
    true
}

fn localized_field_names(localized: Option<&TmdbLocalizedMetadata>) -> Vec<String> {
    let Some(localized) = localized else {
        return Vec::new();
    };
    let mut fields = Vec::with_capacity(3);
    if localized
        .title
        .as_deref()
        .is_some_and(|value| !value.trim().is_empty())
    {
        fields.push("title".to_string());
    }
    if localized
        .overview
        .as_deref()
        .is_some_and(|value| !value.trim().is_empty())
    {
        fields.push("synopsis".to_string());
    }
    if localized
        .genres
        .iter()
        .any(|value| !value.trim().is_empty())
    {
        fields.push("genres".to_string());
    }
    fields
}

/// Apply TMDB localized episode metadata to a list of normalized Episodes.
pub fn apply_episode_translations(
    episodes: &mut [super::super::models::Episode],
    metadata: &std::collections::HashMap<(i32, i32), TmdbEpisodeMetadata>,
) {
    for episode in episodes.iter_mut() {
        let season = episode.season_number.unwrap_or(1).max(1);
        let ep_num = episode.number;

        let localized = metadata
            .get(&(season, ep_num))
            .or_else(|| {
                episode
                    .absolute_number
                    .and_then(|abs| metadata.get(&(season, abs)))
            })
            .or_else(|| {
                if season == 1 {
                    None
                } else {
                    episode
                        .absolute_number
                        .and_then(|abs| metadata.get(&(1, abs)))
                }
            });

        if let Some(localized) = localized {
            if let Some(title) = localized.title.as_ref() {
                if !crate::infra::external::tmdb::is_generic_episode_title(title, ep_num) {
                    episode.titles.portuguese = Some(title.clone());
                    episode.titles.display = title.clone();
                }
            }

            if let Some(overview) = localized.overview.as_ref() {
                episode.synopsis = Some(overview.clone());
            }

            episode.source.translated = true;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn titles() -> Titles {
        Titles {
            display: "Romaji".to_string(),
            romaji: Some("Romaji".to_string()),
            english: Some("English".to_string()),
            native: Some("Native".to_string()),
            portuguese: None,
        }
    }

    #[test]
    fn merge_prefers_tmdb_pt_br_text() {
        let mut titles = titles();
        let mut synopsis = Some("AniList synopsis".to_string());
        let mut description = Some("AniList description".to_string());
        let localized = TmdbLocalizedMetadata {
            title: Some("Título brasileiro".to_string()),
            overview: Some("Sinopse brasileira".to_string()),
            ..Default::default()
        };

        let changed = apply_localized_text(
            &mut titles,
            &mut synopsis,
            Some(&mut description),
            Some(&localized),
            "pt-BR",
        );
        assert!(changed);
        assert_eq!(titles.display, "Título brasileiro");
        assert_eq!(synopsis.as_deref(), Some("Sinopse brasileira"));
        assert_eq!(description.as_deref(), Some("Sinopse brasileira"));
    }

    #[test]
    fn empty_tmdb_translation_falls_back_to_anilist_without_overwriting_synopsis() {
        let mut titles = titles();
        let mut synopsis = Some("AniList synopsis".to_string());
        let localized = TmdbLocalizedMetadata {
            title: Some("  ".to_string()),
            overview: Some(String::new()),
            ..Default::default()
        };

        let changed =
            apply_localized_text(&mut titles, &mut synopsis, None, Some(&localized), "pt-BR");
        assert!(!changed);
        assert_eq!(titles.display, "English");
        assert_eq!(synopsis.as_deref(), Some("AniList synopsis"));
    }

    #[test]
    fn text_merge_does_not_modify_artwork() {
        let raw = serde_json::json!({
            "id": 21,
            "title": { "romaji": "One Piece", "english": "One Piece", "native": "ワンピース" },
            "format": "TV"
        });
        let mut detail = crate::domain::adapters::anilist::to_anime_detail(&raw).unwrap();
        detail.artwork.poster = Some("poster-before".to_string());
        detail.artwork.banner = Some("banner-before".to_string());
        let artwork_before = serde_json::to_value(&detail.artwork).unwrap();
        let localized = TmdbLocalizedMetadata {
            title: Some("One Piece: A Série".to_string()),
            overview: Some("Sinopse localizada".to_string()),
            genres: vec!["Ação e Aventura".to_string(), "Animação".to_string()],
            ..Default::default()
        };

        assert!(apply_localized_text_to_detail(
            &mut detail,
            Some(&localized),
            "pt-BR"
        ));
        assert_eq!(
            serde_json::to_value(&detail.artwork).unwrap(),
            artwork_before
        );
        assert_eq!(detail.synopsis.as_deref(), Some("Sinopse localizada"));
        assert_eq!(
            detail.genres,
            vec!["Ação e Aventura".to_string(), "Animação".to_string()]
        );
        assert_eq!(detail.meta.language, "pt-BR");
        assert!(detail.meta.translation_validated);
        assert_eq!(
            detail.meta.localized_fields,
            vec!["title", "synopsis", "genres"]
        );
    }

    #[test]
    fn studio_enrichment_matches_names_and_adds_real_tmdb_identity() {
        let raw = serde_json::json!({
            "id": 21,
            "title": { "romaji": "One Piece" },
            "format": "TV"
        });
        let mut detail = crate::domain::adapters::anilist::to_anime_detail(&raw).unwrap();
        detail.studios = vec![Studio {
            id: 18,
            name: "Toei Animation".to_string(),
            is_main: true,
            logo: None,
            country_code: None,
        }];
        let localized = TmdbLocalizedMetadata {
            studios: vec![TmdbStudioMetadata {
                name: "Toei Animation Co., Ltd.".to_string(),
                logo: Some("https://image.tmdb.org/t/p/w185/toei.png".to_string()),
                country_code: Some("JP".to_string()),
            }],
            ..Default::default()
        };

        assert!(apply_localized_text_to_detail(
            &mut detail,
            Some(&localized),
            "pt-BR"
        ));
        assert_eq!(
            detail.studios[0].logo.as_deref(),
            Some("https://image.tmdb.org/t/p/w185/toei.png")
        );
        assert_eq!(detail.studios[0].country_code.as_deref(), Some("JP"));
    }

    #[test]
    fn tmdb_image_patch_preserves_existing_fanarttv_artwork() {
        let raw = serde_json::json!({
            "id": 21,
            "title": { "romaji": "One Piece" },
            "format": "TV"
        });
        let mut detail = crate::domain::adapters::anilist::to_anime_detail(&raw).unwrap();
        detail.artwork.fanart_no_logo = Some("https://assets.fanart.tv/clean-bg.jpg".into());
        detail.artwork.poster = Some("https://assets.fanart.tv/hd-poster.jpg".into());

        let patch = TmdbEnrichmentPatch {
            fanart_no_logo: Some("https://image.tmdb.org/t/p/original/tmdb-bg-1.jpg".into()),
            fanart_no_logo_2: Some("https://image.tmdb.org/t/p/original/tmdb-bg-2.jpg".into()),
            poster: Some("https://image.tmdb.org/t/p/original/tmdb-poster.jpg".into()),
            ..Default::default()
        };

        apply_image_patch_to_detail(&mut detail, &patch);

        assert_eq!(
            detail.artwork.fanart_no_logo.as_deref(),
            Some("https://assets.fanart.tv/clean-bg.jpg")
        );
        assert_eq!(
            detail.artwork.fanart_no_logo_2.as_deref(),
            Some("https://image.tmdb.org/t/p/original/tmdb-bg-2.jpg")
        );
        assert_eq!(
            detail.artwork.poster.as_deref(),
            Some("https://assets.fanart.tv/hd-poster.jpg")
        );
    }
}
