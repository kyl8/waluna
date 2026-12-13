use crate::domain::models::*;
#[cfg(test)]
use crate::infra::external::tmdb::TmdbStudioMetadata;
use crate::infra::external::tmdb::{TmdbEpisodeMetadata, TmdbLocalizedMetadata};

/// Use TMDB artwork only when another provider hasn't already supplied it.
pub fn fill_artwork(
    artwork: &mut Artwork,
    poster: Option<String>,
    textless_poster: Option<String>,
    backdrops: Vec<String>,
) {
    let mut backdrops = backdrops.into_iter();
    for (slot, candidate) in [
        (&mut artwork.poster, poster),
        (&mut artwork.poster_no_logo, textless_poster),
        (&mut artwork.fanart_no_logo, backdrops.next()),
        (&mut artwork.fanart_no_logo_2, backdrops.next()),
    ] {
        if slot.is_none() {
            *slot = candidate.map(|url| url.trim().to_owned()).filter(|url| !url.is_empty());
        }
    }
}

pub fn apply_localized_text_to_detail(
    detail: &mut AnimeDetail,
    localized: Option<&TmdbLocalizedMetadata>,
    locale: &str,
) -> bool {
    let allow_title = localized
        .and_then(|meta| meta.title.as_deref())
        .is_some_and(|tmdb_title| {
            is_series_root_title_match(
                &detail.titles,
                detail.year,
                tmdb_title,
                localized.and_then(|meta| meta.year),
            )
        });
    let text_changed = apply_localized_text(
        &mut detail.titles,
        &mut detail.synopsis,
        Some(&mut detail.description),
        localized,
        locale,
        allow_title,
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

/// Apply localized TMDB genres and studio identities without replacing a sequel's title or synopsis.
pub fn apply_localized_genres_and_studios_to_detail(
    detail: &mut AnimeDetail,
    localized: Option<&TmdbLocalizedMetadata>,
    locale: &str,
) -> bool {
    let genres_changed = apply_localized_genres(&mut detail.genres, localized);
    let studios_changed = apply_studio_metadata(&mut detail.studios, localized);
    let changed = genres_changed || studios_changed;
    if changed {
        detail.meta.language = locale.to_string();
        detail.meta.translation_validated = true;
        if genres_changed && !detail.meta.localized_fields.iter().any(|f| f == "genres") {
            detail.meta.localized_fields.push("genres".to_string());
        }
    }
    changed
}

pub fn is_series_root_title_match(
    titles: &Titles,
    anilist_year: Option<i32>,
    tmdb_title: &str,
    tmdb_year: Option<i32>,
) -> bool {
    let tmdb_trimmed = tmdb_title.trim();
    if tmdb_trimmed.is_empty() {
        return false;
    }
    if let (Some(al_y), Some(tm_y)) = (anilist_year, tmdb_year) {
        if (al_y - tm_y).abs() > 1 {
            return false;
        }
    }
    let norm_tmdb = normalize_title_tokens(tmdb_trimmed);
    if norm_tmdb.is_empty() {
        return false;
    }
    for candidate in [
        Some(titles.display.as_str()),
        titles.romaji.as_deref(),
        titles.english.as_deref(),
    ]
    .into_iter()
    .flatten()
    {
        let norm_existing = normalize_title_tokens(candidate);
        if norm_existing.starts_with(&norm_tmdb) && norm_existing.len() > norm_tmdb.len() + 1 {
            return false;
        }
    }
    true
}

fn normalize_title_tokens(value: &str) -> String {
    value
        .to_ascii_lowercase()
        .chars()
        .filter(|ch| ch.is_ascii_alphanumeric())
        .collect()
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
    allow_title: bool,
) -> bool {
    let mut changed = false;
    if allow_title {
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
            true,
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
            apply_localized_text(&mut titles, &mut synopsis, None, Some(&localized), "pt-BR", true);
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

        fill_artwork(
            &mut detail.artwork,
            Some("https://image.tmdb.org/t/p/original/tmdb-poster.jpg".into()),
            None,
            vec![
                "https://image.tmdb.org/t/p/original/tmdb-bg.jpg".into(),
                "https://image.tmdb.org/t/p/original/tmdb-bg-2.jpg".into(),
            ],
        );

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

    #[test]
    fn sequel_title_is_not_overwritten_by_parent_tmdb_series_title() {
        let raw = serde_json::json!({
            "id": 20652,
            "title": { "romaji": "Durarara!!x2 Shou", "english": "Durarara!! x2" },
            "seasonYear": 2015,
            "format": "TV"
        });
        let mut detail = crate::domain::adapters::anilist::to_anime_detail(&raw).unwrap();
        let localized = TmdbLocalizedMetadata {
            title: Some("Durarara!!".to_string()),
            overview: Some("Sinopse em português".to_string()),
            year: Some(2010),
            ..Default::default()
        };

        assert!(apply_localized_text_to_detail(
            &mut detail,
            Some(&localized),
            "pt-BR"
        ));
        assert_eq!(detail.titles.display, "Durarara!! x2");
        assert_eq!(detail.titles.portuguese, None);
        assert_eq!(detail.synopsis.as_deref(), Some("Sinopse em português"));
    }
}
