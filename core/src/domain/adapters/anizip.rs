use crate::domain::models::*;
use crate::infra::external::anizip::AnizipMetadata;

// ─── Artwork patch from AniZip images ───────────────────────────────────────────

/// Apply AniZip images and mappings to an AnimeDetail.
pub fn apply_anizip_to_detail(detail: &mut AnimeDetail, metadata: &AnizipMetadata) {
    apply_images_to_detail(detail, metadata);
    apply_mappings_to_detail(detail, metadata);
}

/// Infer the primary positive TVDB/TMDB season number from AniZip episode mappings.
pub fn infer_primary_season(metadata: &AnizipMetadata) -> Option<i32> {
    metadata.primary_season
}

/// Apply AniZip external ID mappings without touching artwork.
pub fn apply_mappings_to_detail(detail: &mut AnimeDetail, metadata: &AnizipMetadata) {
    apply_mappings(&mut detail.ids, &metadata.mappings);
    mark_anizip_enriched(detail);
}

/// Apply AniZip series-level images when the AniList entry matches the root series.
pub fn apply_images_to_detail(detail: &mut AnimeDetail, metadata: &AnizipMetadata) {
    apply_images(&mut detail.artwork, &metadata.images);
    mark_anizip_enriched(detail);
}

fn mark_anizip_enriched(detail: &mut AnimeDetail) {
    if !detail.meta.enriched_from.contains(&"anizip".to_string()) {
        detail.meta.enriched_from.push("anizip".to_string());
    }
}

/// Convert AniZip episodes into normalized Episode models.
pub fn to_episodes(
    anizip_episodes: Vec<crate::domain::episode::Episode>,
    anilist_id: i32,
    tvdb_id: Option<i32>,
) -> Vec<Episode> {
    anizip_episodes
        .into_iter()
        .map(|ep| {
            let number = ep.number as i32;
            let absolute = if ep.absolute_number > 0.0 {
                Some(ep.absolute_number as i32)
            } else {
                None
            };

            Episode {
                id: ep.uid,
                anime_id: EpisodeAnimeId {
                    anilist: anilist_id,
                    tvdb: tvdb_id,
                },
                number,
                absolute_number: absolute,
                season_number: if ep.season > 0 { Some(ep.season) } else { None },
                titles: EpisodeTitles {
                    display: ep.title.clone(),
                    english: Some(ep.title),
                    portuguese: None,
                    native: None,
                },
                synopsis: if ep.overview.is_empty() {
                    None
                } else {
                    Some(ep.overview)
                },
                air_date: if ep.air_date.is_empty() {
                    None
                } else {
                    Some(ep.air_date)
                },
                runtime: ep.runtime,
                aired: ep.is_aired,
                artwork: EpisodeArtwork {
                    thumbnail: if ep.image.is_empty() {
                        None
                    } else {
                        Some(ep.image)
                    },
                },
                source: EpisodeSource {
                    provider: "anizip".to_string(),
                    translated: false,
                },
            }
        })
        .collect()
}

// ─── Helpers ────────────────────────────────────────────────────────────────────

fn apply_images(artwork: &mut Artwork, images: &[crate::domain::anime::PosterImage]) {
    for img in images {
        let url = img.url.trim();
        if url.is_empty() {
            continue;
        }
        match img.cover_type.as_str() {
            "Poster" => {
                if artwork.poster.is_none() {
                    artwork.poster = Some(url.to_string());
                }
            }
            "Banner" => {
                if artwork.banner.is_none() {
                    artwork.banner = Some(url.to_string());
                }
            }
            "Fanart" => {
                if artwork.fanart.is_none() {
                    artwork.fanart = Some(url.to_string());
                }
            }
            "FanartLogoless" => {
                artwork.fanart_no_logo = Some(url.to_string());
            }
            "Clearlogo" if artwork.logo.is_none() && is_plausible_clear_logo_url(url) => {
                artwork.logo = Some(url.to_string());
            }
            _ => {}
        }
    }
}

fn is_plausible_clear_logo_url(value: &str) -> bool {
    let Ok(url) = url::Url::parse(value) else {
        return false;
    };

    if !matches!(url.scheme(), "http" | "https") {
        return false;
    }

    let path = url.path().to_ascii_lowercase();
    let is_non_logo_collection = [
        "/icon/",
        "/icons/",
        "/poster/",
        "/posters/",
        "/background/",
        "/backgrounds/",
    ]
    .iter()
    .any(|segment| path.contains(segment));

    if is_non_logo_collection {
        return false;
    }

    !matches!(
        path.rsplit('.').next(),
        Some("jpg" | "jpeg" | "bmp" | "jfif")
    )
}

fn apply_mappings(ids: &mut AnimeIds, mappings: &Option<crate::domain::anime::AnimeMappings>) {
    let Some(m) = mappings.as_ref() else {
        return;
    };

    if let Some(mal) = m.mal_id {
        ids.mal = Some(mal);
    }
    if let Some(anilist) = m.anilist_id {
        ids.anilist = anilist;
    }
    if let Some(tvdb) = m.thetvdb_id {
        ids.tvdb = Some(tvdb);
    }
    if let Some(ref tmdb) = m.themoviedb_id {
        ids.tmdb = Some(tmdb.clone());
    }
    if let Some(anidb) = m.anidb_id {
        ids.anidb = Some(anidb);
    }
    if let Some(kitsu) = m.kitsu_id {
        ids.kitsu = Some(kitsu);
    }
    if let Some(ref ap) = m.animeplanet_id {
        ids.anime_planet = Some(ap.clone());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::anime::PosterImage;

    #[test]
    fn rejects_tvdb_series_icon_as_clear_logo() {
        let mut artwork = Artwork::default();
        let images = vec![PosterImage {
            cover_type: "Clearlogo".to_string(),
            url: "https://artworks.thetvdb.com/banners/series/343913/icons/5ff9823eb7a4f.jpg"
                .to_string(),
        }];

        apply_images(&mut artwork, &images);

        assert_eq!(artwork.logo, None);
    }

    #[test]
    fn accepts_transparent_clear_logo_assets() {
        let mut artwork = Artwork::default();
        let logo = "https://assets.fanart.tv/fanart/tv/343913/clearlogo/grand-blue.png";
        let images = vec![PosterImage {
            cover_type: "Clearlogo".to_string(),
            url: logo.to_string(),
        }];

        apply_images(&mut artwork, &images);

        assert_eq!(artwork.logo.as_deref(), Some(logo));
    }

    #[test]
    fn infer_primary_season_picks_dominant_positive_season() {
        let meta = AnizipMetadata {
            images: vec![PosterImage {
                cover_type: "Clearlogo".to_string(),
                url: "https://artworks.thetvdb.com/banners/v4/series/79214/clearlogo/s1.png"
                    .to_string(),
            }],
            mappings: Some(crate::domain::anime::AnimeMappings {
                thetvdb_id: Some(79214),
                themoviedb_id: Some("26867".to_string()),
                ..Default::default()
            }),
            primary_season: Some(2),
        };

        assert_eq!(infer_primary_season(&meta), Some(2));

        let raw = serde_json::json!({
            "id": 20595,
            "title": { "romaji": "Mushishi Zoku Shou", "english": "MUSHI-SHI The Next Passage" },
            "seasonYear": 2014,
            "format": "TV"
        });
        let mut detail = crate::domain::adapters::anilist::to_anime_detail(&raw).unwrap();
        apply_mappings_to_detail(&mut detail, &meta);
        assert_eq!(detail.ids.tvdb, Some(79214));
        assert_eq!(detail.ids.tmdb.as_deref(), Some("26867"));
        assert_eq!(detail.artwork.logo, None);
    }
}
