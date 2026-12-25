use serde::Deserialize;
use serde_json::Value;

use crate::domain::models::*;

// ─── AniList API response structs (internal) ────────────────────────────────────

#[derive(Debug, Deserialize)]
pub struct AnilistMediaRaw {
    pub id: i32,
    pub title: AnilistTitleRaw,
    #[serde(rename = "coverImage")]
    pub cover_image: Option<AnilistImageRaw>,
    #[serde(rename = "bannerImage")]
    pub banner_image: Option<String>,
    pub trailer: Option<AnilistTrailerRaw>,
    pub description: Option<String>,
    pub episodes: Option<i32>,
    pub genres: Option<Vec<String>>,
    #[serde(rename = "averageScore")]
    pub average_score: Option<i32>,
    #[serde(rename = "meanScore")]
    pub mean_score: Option<i32>,
    pub popularity: Option<i32>,
    pub favourites: Option<i32>,
    pub status: Option<String>,
    pub format: Option<String>,
    pub season: Option<String>,
    #[serde(rename = "seasonYear")]
    pub season_year: Option<i32>,
    #[serde(rename = "startDate")]
    pub start_date: Option<AnilistDateRaw>,
    #[serde(rename = "endDate")]
    pub end_date: Option<AnilistDateRaw>,
    pub duration: Option<i32>,
    pub source: Option<String>,
    #[serde(rename = "countryOfOrigin")]
    pub country_of_origin: Option<String>,
    pub synonyms: Option<Vec<String>>,
    pub trending: Option<i32>,
    #[serde(rename = "isAdult")]
    pub is_adult: Option<bool>,
    #[serde(rename = "siteUrl")]
    pub site_url: Option<String>,
    pub characters: Option<AnilistConnectionRaw>,
    pub staff: Option<AnilistStaffConnectionRaw>,
    pub studios: Option<AnilistStudioConnectionRaw>,
    #[serde(rename = "nextAiringEpisode")]
    pub next_airing_episode: Option<AnilistNextAiringRaw>,
    pub tags: Option<Vec<AnilistTagRaw>>,
}

#[derive(Debug, Deserialize)]
pub struct AnilistTitleRaw {
    pub romaji: Option<String>,
    pub english: Option<String>,
    pub native: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct AnilistImageRaw {
    #[serde(rename = "extraLarge")]
    pub extra_large: Option<String>,
    pub large: Option<String>,
    pub medium: Option<String>,
    pub color: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct AnilistTrailerRaw {
    pub site: Option<String>,
    pub id: Option<String>,
    pub thumbnail: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct AnilistDateRaw {
    pub year: Option<i32>,
    pub month: Option<i32>,
    pub day: Option<i32>,
}

#[derive(Debug, Deserialize)]
pub struct AnilistConnectionRaw {
    pub edges: Option<Vec<AnilistCharEdgeRaw>>,
}

#[derive(Debug, Deserialize)]
pub struct AnilistCharEdgeRaw {
    pub role: Option<String>,
    pub node: Option<AnilistCharNodeRaw>,
}

#[derive(Debug, Deserialize)]
pub struct AnilistCharNodeRaw {
    pub id: Option<i64>,
    pub name: Option<AnilistNameRaw>,
    pub image: Option<AnilistSingleImageRaw>,
}

#[derive(Debug, Deserialize)]
pub struct AnilistNameRaw {
    pub full: Option<String>,
    pub native: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct AnilistSingleImageRaw {
    pub large: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct AnilistStaffConnectionRaw {
    pub edges: Option<Vec<AnilistStaffEdgeRaw>>,
}

#[derive(Debug, Deserialize)]
pub struct AnilistStaffEdgeRaw {
    pub role: Option<String>,
    pub node: Option<AnilistCharNodeRaw>,
}

#[derive(Debug, Deserialize)]
pub struct AnilistStudioConnectionRaw {
    pub edges: Option<Vec<AnilistStudioEdgeRaw>>,
}

#[derive(Debug, Deserialize)]
pub struct AnilistStudioEdgeRaw {
    #[serde(rename = "isMain")]
    pub is_main: Option<bool>,
    pub node: Option<AnilistStudioNodeRaw>,
}

#[derive(Debug, Deserialize)]
pub struct AnilistStudioNodeRaw {
    pub id: Option<i64>,
    pub name: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct AnilistNextAiringRaw {
    pub episode: Option<i32>,
    #[serde(rename = "timeUntilAiring")]
    pub time_until_airing: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct AnilistTagRaw {
    pub name: Option<String>,
    pub rank: Option<i32>,
    #[serde(rename = "isMediaSpoiler")]
    pub is_media_spoiler: Option<bool>,
}

// ─── Adapter ────────────────────────────────────────────────────────────────────

fn strip_html(input: &str) -> String {
    regex::Regex::new(r"<[^>]*>")
        .unwrap()
        .replace_all(input, "")
        .to_string()
}

fn compute_display_title(title: &AnilistTitleRaw) -> String {
    title
        .english
        .as_deref()
        .or(title.romaji.as_deref())
        .or(title.native.as_deref())
        .unwrap_or("Unknown Title")
        .to_string()
}

/// Convert an AniList media object into an AnimeSummary.
pub fn to_anime_summary(m: AnilistMediaRaw) -> AnimeSummary {
    let format = AnimeFormat::from_str_loose(m.format.as_deref().unwrap_or("TV"));
    let status = AnimeStatus::from_str_loose(m.status.as_deref().unwrap_or("UNKNOWN"));
    let season = m.season.as_deref().and_then(AnimeSeason::from_str_loose);
    let start_date = m.start_date.as_ref().map(|d| DateParts {
        year: d.year,
        month: d.month,
        day: d.day,
    });

    let score = m.average_score.or(m.mean_score).map(|s| (s as f64) / 10.0);

    let synopsis = m.description.as_deref().map(strip_html);

    let artwork = build_artwork_from_anilist(&m.cover_image, &m.banner_image);

    let trailer = m.trailer.and_then(|t| {
        let site = t.site.filter(|s| s == "youtube")?;
        let id = t.id?;
        Some(Trailer {
            site,
            id,
            thumbnail: t.thumbnail,
        })
    });

    AnimeSummary {
        id: m.id.to_string(),
        kind: "anime".to_string(),
        ids: AnimeIds {
            anilist: m.id,
            ..Default::default()
        },
        titles: Titles {
            display: compute_display_title(&m.title),
            romaji: m.title.romaji,
            english: m.title.english,
            native: m.title.native,
            portuguese: None,
        },
        format,
        format_label: String::new(), // filled by localization
        status,
        status_label: String::new(), // filled by localization
        season,
        season_label: None, // filled by localization
        year: m
            .season_year
            .or_else(|| start_date.as_ref().and_then(|d| d.year)),
        start_date,
        episodes: m.episodes,
        score,
        popularity: m.popularity,
        synopsis,
        genres: m.genres.unwrap_or_default(),
        artwork,
        trailer,
        meta: AnimeMeta::default(),
    }
}

/// Convert raw AniList full-media JSON (from fetch_full_media) into AnimeDetail.
pub fn to_anime_detail(raw: &Value) -> Option<AnimeDetail> {
    let id = raw.get("id")?.as_i64()? as i32;

    let title_obj = raw.get("title")?;
    let romaji = title_obj
        .get("romaji")
        .and_then(Value::as_str)
        .map(String::from);
    let english = title_obj
        .get("english")
        .and_then(Value::as_str)
        .map(String::from);
    let native = title_obj
        .get("native")
        .and_then(Value::as_str)
        .map(String::from);
    let display = english
        .clone()
        .or_else(|| romaji.clone())
        .or_else(|| native.clone())
        .unwrap_or_else(|| "Unknown Title".to_string());

    let format_str = raw.get("format").and_then(Value::as_str).unwrap_or("TV");
    let format = AnimeFormat::from_str_loose(format_str);
    let status_str = raw
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or("UNKNOWN");
    let status = AnimeStatus::from_str_loose(status_str);
    let season = raw
        .get("season")
        .and_then(Value::as_str)
        .and_then(AnimeSeason::from_str_loose);

    let score = raw
        .get("averageScore")
        .or_else(|| raw.get("meanScore"))
        .and_then(Value::as_i64)
        .map(|s| s as f64 / 10.0);

    let description = raw
        .get("description")
        .and_then(Value::as_str)
        .map(strip_html);

    let cover_extra = raw
        .pointer("/coverImage/extraLarge")
        .and_then(Value::as_str)
        .map(String::from);
    let cover_large = raw
        .pointer("/coverImage/large")
        .and_then(Value::as_str)
        .map(String::from);
    let cover_medium = raw
        .pointer("/coverImage/medium")
        .and_then(Value::as_str)
        .map(String::from);
    let cover_color = raw
        .pointer("/coverImage/color")
        .and_then(Value::as_str)
        .map(String::from);
    let banner = raw
        .get("bannerImage")
        .and_then(Value::as_str)
        .map(String::from);

    let artwork = Artwork {
        cover: cover_extra.clone().or_else(|| cover_large.clone()),
        cover_small: cover_medium.clone(),
        cover_medium: cover_large.clone(),
        cover_large: cover_extra,
        banner,
        poster: None,
        poster_no_logo: None,
        fanart: None,
        fanart_no_logo: None,
        fanart_no_logo_2: None,
        logo: None,
        color: cover_color,
    };

    let genres: Vec<String> = raw
        .get("genres")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(String::from)
                .collect()
        })
        .unwrap_or_default();

    let synonyms: Vec<String> = raw
        .get("synonyms")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(String::from)
                .collect()
        })
        .unwrap_or_default();

    let trailer = raw.get("trailer").and_then(|t| {
        let site = t
            .get("site")?
            .as_str()
            .filter(|s| *s == "youtube")?
            .to_string();
        let id = t.get("id")?.as_str()?.to_string();
        let thumbnail = t.get("thumbnail").and_then(Value::as_str).map(String::from);
        Some(Trailer {
            site,
            id,
            thumbnail,
        })
    });

    let characters = extract_characters(raw);
    let staff = extract_staff(raw);
    let studios = extract_studios(raw);

    let start_date = raw.get("startDate").and_then(extract_date_parts);
    let end_date = raw.get("endDate").and_then(extract_date_parts);

    let next_airing = raw.get("nextAiringEpisode").and_then(|nae| {
        let episode = nae.get("episode")?.as_i64()? as i32;
        let time = nae.get("timeUntilAiring")?.as_i64()?;
        Some(NextAiringEpisode {
            episode,
            time_until_airing: time,
        })
    });

    Some(AnimeDetail {
        id: id.to_string(),
        kind: "anime".to_string(),
        ids: AnimeIds {
            anilist: id,
            ..Default::default()
        },
        titles: Titles {
            display,
            romaji,
            english,
            native,
            portuguese: None,
        },
        format,
        format_label: String::new(),
        status,
        status_label: String::new(),
        season,
        season_label: None,
        year: raw
            .get("seasonYear")
            .and_then(Value::as_i64)
            .map(|y| y as i32)
            .or_else(|| {
                raw.pointer("/startDate/year")
                    .and_then(Value::as_i64)
                    .map(|y| y as i32)
            }),
        episodes: raw
            .get("episodes")
            .and_then(Value::as_i64)
            .map(|e| e as i32),
        score,
        popularity: raw
            .get("popularity")
            .and_then(Value::as_i64)
            .map(|p| p as i32),
        synopsis: description.clone(),
        genres,
        artwork,
        trailer,
        meta: AnimeMeta::default(),
        description,
        duration: raw
            .get("duration")
            .and_then(Value::as_i64)
            .map(|d| d as i32),
        source_material: raw.get("source").and_then(Value::as_str).map(String::from),
        source_url: extract_source_media(raw).0,
        source_title: extract_source_media(raw).1,
        country_of_origin: raw
            .get("countryOfOrigin")
            .and_then(Value::as_str)
            .map(String::from),
        start_date,
        end_date,
        next_airing_episode: next_airing,
        synonyms,
        characters,
        staff,
        studios,
        relations: extract_anime_relations(raw),
        favourites: raw
            .get("favourites")
            .and_then(Value::as_i64)
            .map(|f| f as i32),
        site_url: raw.get("siteUrl").and_then(Value::as_str).map(String::from),
    })
}

/// Extract the AniList URL and title of the original source work (e.g. Manga / Light Novel)
/// from `relations.edges` so the info screen can link directly to it under "Origem".
fn extract_source_media(raw: &Value) -> (Option<String>, Option<String>) {
    let Some(edges) = raw.pointer("/relations/edges").and_then(Value::as_array) else {
        return (None, None);
    };
    let mut best: Option<(u8, String, Option<String>)> = None;
    for edge in edges {
        let relation_type = edge
            .get("relationType")
            .and_then(Value::as_str)
            .unwrap_or("");
        let priority = match relation_type {
            "SOURCE" => 0,
            "ADAPTATION" => 1,
            _ => continue,
        };
        let Some(node) = edge.get("node") else {
            continue;
        };
        let media_type = node.get("type").and_then(Value::as_str).unwrap_or("");
        if !media_type.eq_ignore_ascii_case("MANGA") {
            continue;
        }
        let id = node.get("id").and_then(Value::as_i64).unwrap_or(0);
        let url = node
            .get("siteUrl")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
            .map(String::from)
            .or_else(|| (id > 0).then(|| format!("https://anilist.co/manga/{id}")));
        let Some(url) = url else {
            continue;
        };
        let title = node
            .pointer("/title/english")
            .and_then(Value::as_str)
            .or_else(|| node.pointer("/title/romaji").and_then(Value::as_str))
            .or_else(|| node.pointer("/title/native").and_then(Value::as_str))
            .map(String::from);
        if best.as_ref().is_none_or(|(p, _, _)| priority < *p) {
            best = Some((priority, url, title));
        }
    }
    match best {
        Some((_, url, title)) => (Some(url), title),
        None => (None, None),
    }
}

/// Parse anime relation edges from AniList `relations.edges`, keeping only ANIME nodes
/// so every card navigates cleanly inside Waluna, deduped by ID and ordered by relevance.
fn extract_anime_relations(raw: &Value) -> Vec<RelationEdge> {
    let Some(edges) = raw.pointer("/relations/edges").and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut seen = std::collections::HashSet::new();
    let mut out: Vec<RelationEdge> = Vec::new();
    for edge in edges {
        let relation_type = edge
            .get("relationType")
            .and_then(Value::as_str)
            .unwrap_or("OTHER")
            .to_string();
        let Some(node) = edge.get("node") else {
            continue;
        };
        let media_type = node
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or("ANIME");
        if !media_type.eq_ignore_ascii_case("ANIME") {
            continue;
        }
        let media_format = node.get("format").and_then(Value::as_str).unwrap_or("");
        if media_format.eq_ignore_ascii_case("MUSIC") {
            continue;
        }
        let Some(summary) = json_to_anime_summary(node) else {
            continue;
        };
        if !seen.insert(summary.ids.anilist) {
            continue;
        }
        out.push(RelationEdge {
            relation_type,
            node: summary,
        });
    }
    out.sort_by_key(|edge| match edge.relation_type.as_str() {
        "PREQUEL" => 0,
        "SEQUEL" => 1,
        "PARENT" => 2,
        "SIDE_STORY" => 3,
        "SPIN_OFF" => 4,
        "ALTERNATIVE" => 5,
        "SUMMARY" => 6,
        "COMPILATION" => 7,
        "CONTAINS" => 8,
        "CHARACTER" => 9,
        _ => 10,
    });
    out
}

/// Convert raw AniList JSON media (from recommendations) into AnimeSummary.
/// Used by the recommendations handler which gets raw JSON.
pub fn json_to_anime_summary(raw: &Value) -> Option<AnimeSummary> {
    let id = raw.get("id")?.as_i64()? as i32;

    let title_obj = raw.get("title")?;
    let romaji = title_obj
        .get("romaji")
        .and_then(Value::as_str)
        .map(String::from);
    let english = title_obj
        .get("english")
        .and_then(Value::as_str)
        .map(String::from);
    let native = title_obj
        .get("native")
        .and_then(Value::as_str)
        .map(String::from);
    let display = english
        .clone()
        .or_else(|| romaji.clone())
        .or_else(|| native.clone())
        .unwrap_or_else(|| "Unknown Title".to_string());

    let format =
        AnimeFormat::from_str_loose(raw.get("format").and_then(Value::as_str).unwrap_or("TV"));
    let status = AnimeStatus::from_str_loose(
        raw.get("status")
            .and_then(Value::as_str)
            .unwrap_or("UNKNOWN"),
    );
    let season = raw
        .get("season")
        .and_then(Value::as_str)
        .and_then(AnimeSeason::from_str_loose);

    let score = raw
        .get("averageScore")
        .or_else(|| raw.get("meanScore"))
        .and_then(Value::as_i64)
        .map(|s| s as f64 / 10.0);

    let cover_extra = raw
        .pointer("/coverImage/extraLarge")
        .and_then(Value::as_str)
        .map(String::from);
    let cover_large = raw
        .pointer("/coverImage/large")
        .and_then(Value::as_str)
        .map(String::from);
    let cover_medium = raw
        .pointer("/coverImage/medium")
        .and_then(Value::as_str)
        .map(String::from);
    let cover_color = raw
        .pointer("/coverImage/color")
        .and_then(Value::as_str)
        .map(String::from);
    let banner = raw
        .get("bannerImage")
        .and_then(Value::as_str)
        .map(String::from);

    let genres: Vec<String> = raw
        .get("genres")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(Value::as_str)
                .map(String::from)
                .collect()
        })
        .unwrap_or_default();

    let start_date = raw.get("startDate").and_then(extract_date_parts);

    Some(AnimeSummary {
        id: id.to_string(),
        kind: "anime".to_string(),
        ids: AnimeIds {
            anilist: id,
            ..Default::default()
        },
        titles: Titles {
            display,
            romaji,
            english,
            native,
            portuguese: None,
        },
        format,
        format_label: String::new(),
        status,
        status_label: String::new(),
        season,
        season_label: None,
        year: raw
            .get("seasonYear")
            .and_then(Value::as_i64)
            .map(|y| y as i32)
            .or_else(|| start_date.as_ref().and_then(|d| d.year)),
        start_date,
        episodes: raw
            .get("episodes")
            .and_then(Value::as_i64)
            .map(|e| e as i32),
        score,
        popularity: raw
            .get("popularity")
            .and_then(Value::as_i64)
            .map(|p| p as i32),
        synopsis: None,
        genres,
        artwork: Artwork {
            cover: cover_extra.clone().or_else(|| cover_large.clone()),
            cover_small: cover_medium,
            cover_medium: cover_large,
            cover_large: cover_extra,
            banner,
            poster: None,
            poster_no_logo: None,
            fanart: None,
            fanart_no_logo: None,
            fanart_no_logo_2: None,
            logo: None,
            color: cover_color,
        },
        trailer: None,
        meta: AnimeMeta::default(),
    })
}

// ─── Helpers ────────────────────────────────────────────────────────────────────

fn build_artwork_from_anilist(cover: &Option<AnilistImageRaw>, banner: &Option<String>) -> Artwork {
    let cover_extra = cover.as_ref().and_then(|i| i.extra_large.clone());
    let cover_large = cover.as_ref().and_then(|i| i.large.clone());
    let cover_medium = cover.as_ref().and_then(|i| i.medium.clone());
    let color = cover.as_ref().and_then(|i| i.color.clone());

    Artwork {
        cover: cover_extra.clone().or_else(|| cover_large.clone()),
        cover_small: cover_medium.clone(),
        cover_medium: cover_large.clone(),
        cover_large: cover_extra,
        banner: banner.clone(),
        poster: None,
        poster_no_logo: None,
        fanart: None,
        fanart_no_logo: None,
        fanart_no_logo_2: None,
        logo: None,
        color,
    }
}

fn extract_characters(raw: &Value) -> Vec<CharacterEdge> {
    raw.pointer("/characters/edges")
        .and_then(Value::as_array)
        .map(|edges| {
            edges
                .iter()
                .filter_map(|edge| {
                    let node = edge.get("node")?;
                    Some(CharacterEdge {
                        role: edge
                            .get("role")
                            .and_then(Value::as_str)
                            .unwrap_or("BACKGROUND")
                            .to_string(),
                        node: CharacterNode {
                            id: node.get("id").and_then(Value::as_i64).unwrap_or(0),
                            name: PersonName {
                                full: node
                                    .pointer("/name/full")
                                    .and_then(Value::as_str)
                                    .unwrap_or("Unknown")
                                    .to_string(),
                                native: node
                                    .pointer("/name/native")
                                    .and_then(Value::as_str)
                                    .map(String::from),
                            },
                            image: node
                                .pointer("/image/large")
                                .and_then(Value::as_str)
                                .map(String::from),
                        },
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn extract_staff(raw: &Value) -> Vec<StaffEdge> {
    raw.pointer("/staff/edges")
        .and_then(Value::as_array)
        .map(|edges| {
            edges
                .iter()
                .filter_map(|edge| {
                    let node = edge.get("node")?;
                    Some(StaffEdge {
                        role: edge
                            .get("role")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .to_string(),
                        node: StaffNode {
                            id: node.get("id").and_then(Value::as_i64).unwrap_or(0),
                            name: PersonName {
                                full: node
                                    .pointer("/name/full")
                                    .and_then(Value::as_str)
                                    .unwrap_or("Unknown")
                                    .to_string(),
                                native: node
                                    .pointer("/name/native")
                                    .and_then(Value::as_str)
                                    .map(String::from),
                            },
                            image: node
                                .pointer("/image/large")
                                .and_then(Value::as_str)
                                .map(String::from),
                        },
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn extract_studios(raw: &Value) -> Vec<Studio> {
    raw.pointer("/studios/edges")
        .and_then(Value::as_array)
        .map(|edges| {
            edges
                .iter()
                .filter_map(|edge| {
                    let node = edge.get("node")?;
                    Some(Studio {
                        id: node.get("id").and_then(Value::as_i64).unwrap_or(0),
                        name: node
                            .get("name")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .to_string(),
                        is_main: edge.get("isMain").and_then(Value::as_bool).unwrap_or(true),
                        logo: None,
                        country_code: None,
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn extract_date_parts(val: &Value) -> Option<DateParts> {
    let year = val.get("year").and_then(Value::as_i64).map(|y| y as i32);
    let month = val.get("month").and_then(Value::as_i64).map(|m| m as i32);
    let day = val.get("day").and_then(Value::as_i64).map(|d| d as i32);
    if year.is_none() && month.is_none() && day.is_none() {
        return None;
    }
    Some(DateParts { year, month, day })
}
