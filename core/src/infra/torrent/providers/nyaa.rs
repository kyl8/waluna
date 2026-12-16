use super::{
    Torrent, TorrentFallbackMetadata, TorrentOrigin, TorrentProvider, TorrentProviderCapabilities,
    TorrentProviderError, TorrentProviderErrorKind, TorrentProviderId, TorrentQuality,
    TorrentRelease, TorrentSearchOptions, TorrentSearchPage, TorrentSort,
};
use crate::infra::http_client::SharedHttpClient;
use async_trait::async_trait;
use regex::Regex;
use std::sync::OnceLock;

const NYAA_BASE_URL: &str = "https://nyaa.si";
const USER_AGENT: &str = concat!("Waluna/", env!("CARGO_PKG_VERSION"));

pub struct NyaaProvider;

impl NyaaProvider {
    pub fn new() -> Self {
        Self
    }
}

impl Default for NyaaProvider {
    fn default() -> Self {
        Self::new()
    }
}

#[async_trait]
impl TorrentProvider for NyaaProvider {
    fn id(&self) -> TorrentProviderId {
        TorrentProviderId::Nyaa
    }

    fn capabilities(&self) -> TorrentProviderCapabilities {
        TorrentProviderCapabilities::nyaa()
    }

    async fn search(
        &self,
        query: &str,
        options: &TorrentSearchOptions,
    ) -> Result<TorrentSearchPage, TorrentProviderError> {
        let (sort_field, sort_order) = nyaa_sort_params(options.sort);
        let url = format!(
            "{NYAA_BASE_URL}/?q={}&p=1&s={sort_field}&o={sort_order}&f=2&c=1_0",
            urlencoding::encode(query.trim())
        );

        let html = SharedHttpClient::global()
            .await
            .get(url)
            .header(reqwest::header::USER_AGENT, USER_AGENT)
            .send()
            .await
            .map_err(|error| {
                TorrentProviderError::new(TorrentProviderErrorKind::Network, error.to_string())
            })?
            .error_for_status()
            .map_err(|error| {
                TorrentProviderError::new(TorrentProviderErrorKind::Network, error.to_string())
            })?
            .text()
            .await
            .map_err(|error| {
                TorrentProviderError::new(TorrentProviderErrorKind::Network, error.to_string())
            })?;

        let parsed = parse_nyaa_html(&html, usize::MAX)
            .into_iter()
            .map(nyaa_torrent)
            .collect::<Vec<_>>();
        let results = apply_search_options(parsed, options);

        Ok(TorrentSearchPage {
            provider: TorrentProviderId::Nyaa,
            results,
            more: false,
        })
    }

    async fn get_torrent_details(&self, _id: &str) -> Result<Torrent, TorrentProviderError> {
        Err(TorrentProviderError::new(
            TorrentProviderErrorKind::Unsupported,
            "Nyaa does not expose a structured torrent details endpoint",
        ))
    }
}

fn parse_nyaa_html(html: &str, limit: usize) -> Vec<NyaaTorrentInput> {
    static TBODY_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static ROW_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static CELL_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static ANCHOR_TEXT_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static ANCHOR_HREF_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static TIMESTAMP_RE: OnceLock<Option<Regex>> = OnceLock::new();
    static TAG_RE: OnceLock<Option<Regex>> = OnceLock::new();

    let Some(tbody_re) = regex(&TBODY_RE, r"(?is)<tbody\b[^>]*>(.*?)</tbody>") else {
        return Vec::new();
    };
    let Some(row_re) = regex(&ROW_RE, r"(?is)<tr\b[^>]*>(.*?)</tr>") else {
        return Vec::new();
    };
    let Some(cell_re) = regex(&CELL_RE, r"(?is)<td\b([^>]*)>(.*?)</td>") else {
        return Vec::new();
    };
    let Some(anchor_text_re) = regex(&ANCHOR_TEXT_RE, r"(?is)<a\b[^>]*>(.*?)</a>") else {
        return Vec::new();
    };
    let Some(anchor_href_re) =
        regex(&ANCHOR_HREF_RE, r#"(?is)<a\b[^>]*href=["']([^"']+)["'][^>]*>"#)
    else {
        return Vec::new();
    };
    let Some(timestamp_re) = regex(&TIMESTAMP_RE, r#"data-timestamp=["'](-?\d+)["']"#) else {
        return Vec::new();
    };
    let Some(tag_re) = regex(&TAG_RE, r"<[^>]+>") else {
        return Vec::new();
    };

    let table_body = tbody_re
        .captures(html)
        .and_then(|caps| caps.get(1))
        .map(|m| m.as_str())
        .unwrap_or(html);

    let mut out = Vec::new();
    for row_cap in row_re.captures_iter(table_body) {
        if out.len() >= limit {
            break;
        }
        let Some(row_html) = row_cap.get(1).map(|m| m.as_str()) else {
            continue;
        };
        let cells = cell_re
            .captures_iter(row_html)
            .filter_map(|c| Some((c.get(1)?.as_str(), c.get(2)?.as_str())))
            .collect::<Vec<_>>();
        if cells.len() < 8 {
            continue;
        }

        let Some(title) = anchor_text_re
            .captures_iter(cells[1].1)
            .last()
            .and_then(|c| c.get(1))
            .map(|m| decode_html_entities(tag_re.replace_all(m.as_str(), "").trim()))
            .filter(|title| !title.is_empty())
        else {
            continue;
        };

        let hrefs = anchor_href_re
            .captures_iter(cells[2].1)
            .filter_map(|c| c.get(1).map(|m| decode_html_entities(m.as_str().trim())))
            .collect::<Vec<_>>();
        let Some(first_href) = hrefs.first() else {
            continue;
        };
        let link = if first_href.starts_with('/') {
            format!("{NYAA_BASE_URL}{first_href}")
        } else {
            first_href.clone()
        };
        let Some(magnet) = hrefs
            .iter()
            .rfind(|href| href.starts_with("magnet:"))
            .or_else(|| hrefs.last())
            .filter(|href| !href.is_empty())
            .cloned()
        else {
            continue;
        };

        let size_label = decode_html_entities(tag_re.replace_all(cells[3].1, "").trim());
        let uploaded_at = timestamp_re
            .captures(cells[4].0)
            .and_then(|c| c.get(1))
            .and_then(|m| m.as_str().parse::<i64>().ok())
            .unwrap_or(0)
            .saturating_mul(1000);
        let seeders = parse_u64_cell(cells[5].1, tag_re);
        let leechers = parse_u64_cell(cells[6].1, tag_re);
        let completed = parse_u64_cell(cells[7].1, tag_re);

        out.push(NyaaTorrentInput {
            title,
            link,
            magnet,
            size_label,
            seeders,
            leechers,
            completed,
            uploaded_at,
        });
    }

    out
}

fn parse_u64_cell(cell_html: &str, tag_re: &Regex) -> u64 {
    tag_re
        .replace_all(cell_html, "")
        .trim()
        .replace(',', "")
        .parse::<u64>()
        .unwrap_or(0)
}

fn decode_html_entities(input: &str) -> String {
    if !input.contains('&') {
        return input.to_string();
    }
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        rest = &rest[amp..];
        let Some(semi) = rest.find(';') else {
            out.push_str(rest);
            return out;
        };
        let entity = &rest[1..semi];
        let decoded = match entity {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" | "#39" | "#039" => Some('\''),
            "nbsp" => Some(' '),
            _ if entity.starts_with("#x") || entity.starts_with("#X") => {
                u32::from_str_radix(&entity[2..], 16)
                    .ok()
                    .and_then(char::from_u32)
            }
            _ if entity.starts_with('#') => entity[1..].parse::<u32>().ok().and_then(char::from_u32),
            _ => None,
        };
        if let Some(ch) = decoded {
            out.push(ch);
            rest = &rest[semi + 1..];
        } else {
            out.push('&');
            rest = &rest[1..];
        }
    }
    out.push_str(rest);
    out
}

struct NyaaTorrentInput {
    title: String,
    link: String,
    magnet: String,
    size_label: String,
    seeders: u64,
    leechers: u64,
    completed: u64,
    uploaded_at: i64,
}

fn nyaa_torrent(input: NyaaTorrentInput) -> Torrent {
    let NyaaTorrentInput {
        title,
        link,
        magnet,
        size_label,
        seeders,
        leechers,
        completed,
        uploaded_at,
    } = input;
    let infohash = magnet_infohash(&magnet);
    let size_bytes = parse_size_bytes(&size_label);
    let fallback_metadata = parse_nyaa_title(&title);
    Torrent {
        provider: TorrentProviderId::Nyaa,
        id: None,
        title,
        auto_title: fallback_metadata.name.clone(),
        magnet,
        infohash,
        link: nonempty(Some(link)),
        size_bytes,
        size_label: nonempty(Some(size_label)),
        uploaded_at: Some(uploaded_at),
        seeders,
        leechers,
        completed,
        category: None,
        media_id: None,
        media_episode_ids: Vec::new(),
        quality: TorrentQuality::default(),
        release: TorrentRelease::default(),
        health: None,
        activity: None,
        description: None,
        files: None,
        mediainfo: None,
        has_mediainfo: None,
        screenshots: Vec::new(),
        animetosho: None,
        upgraded_to: None,
        origin: TorrentOrigin::default(),
        fallback_metadata: Some(fallback_metadata),
        capabilities: TorrentProviderCapabilities::nyaa(),
    }
}

fn parse_nyaa_title(title: &str) -> TorrentFallbackMetadata {
    static GROUP: OnceLock<Option<Regex>> = OnceLock::new();
    static SEASON_EPISODE: OnceLock<Option<Regex>> = OnceLock::new();
    static DASH_EPISODE: OnceLock<Option<Regex>> = OnceLock::new();
    static QUALITY: OnceLock<Option<Regex>> = OnceLock::new();
    static SOURCE: OnceLock<Option<Regex>> = OnceLock::new();
    static NAME_EPISODE: OnceLock<Option<Regex>> = OnceLock::new();
    static BATCH: OnceLock<Option<Regex>> = OnceLock::new();
    static DUAL_AUDIO: OnceLock<Option<Regex>> = OnceLock::new();
    static H265: OnceLock<Option<Regex>> = OnceLock::new();
    static H264: OnceLock<Option<Regex>> = OnceLock::new();
    static AV1: OnceLock<Option<Regex>> = OnceLock::new();
    static VP9: OnceLock<Option<Regex>> = OnceLock::new();

    let group = regex(&GROUP, r"(?i)^\[([^\]]+)\]");
    let season_episode = regex(&SEASON_EPISODE, r"(?i)\bS(\d{1,2})E(\d{1,4})\b");
    let dash_episode = regex(
        &DASH_EPISODE,
        r"(?i)(?:^|\s-\s)(\d{1,4})(?:v\d+)?(?:\s|\[|\(|$)",
    );
    let quality = regex(&QUALITY, r"(?i)\b(2160p|1080p|720p|480p|360p|4K|UHD)\b");
    let source = regex(
        &SOURCE,
        r"(?i)\b(WEB[- .]?DL|WEBRip|WEB|Blu-?Ray|BDRip|BDREMUX|BDMV|BDISO|BD|HDTV|TVRip|DVDRip|DVD)\b",
    );
    let name_episode = regex(&NAME_EPISODE, r"(?i)\s+-\s+\d");
    let batch = regex(&BATCH, r"(?i)\b(batch|complete|season|s0?\d)\b");

    let uploader = group
        .and_then(|re| re.captures(title))
        .and_then(|captures| captures.get(1))
        .map(|value| value.as_str().to_string())
        .or_else(|| title.split_whitespace().next().map(ToString::to_string))
        .unwrap_or_else(|| title.to_string());
    let season_episode_captures = season_episode.and_then(|re| re.captures(title));
    let episode = season_episode_captures
        .as_ref()
        .and_then(|captures| captures.get(2))
        .or_else(|| {
            dash_episode
                .and_then(|re| re.captures(title))
                .and_then(|captures| captures.get(1))
        })
        .and_then(|value| value.as_str().parse().ok());
    let season = season_episode_captures
        .as_ref()
        .and_then(|captures| captures.get(1))
        .and_then(|value| value.as_str().parse().ok());
    let without_group = group
        .map(|re| re.replace(title, ""))
        .unwrap_or_else(|| std::borrow::Cow::Borrowed(title));
    let name = name_episode
        .and_then(|re| re.split(&without_group).next())
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(ToString::to_string);
    let codecs = [
        (regex(&H265, r"(?i)\b(?:H\.?265|x265|HEVC)\b"), "H265"),
        (regex(&H264, r"(?i)\b(?:H\.?264|x264|AVC)\b"), "H264"),
        (regex(&AV1, r"(?i)\bAV1\b"), "AV1"),
        (regex(&VP9, r"(?i)\bVP9\b"), "VP9"),
    ]
    .into_iter()
    .filter(|(pattern, _)| pattern.is_some_and(|re| re.is_match(title)))
    .map(|(_, label)| label.into())
    .collect();

    let audio = if regex(&DUAL_AUDIO, r"(?i)\bdual[ ._-]?audio\b")
        .is_some_and(|re| re.is_match(title))
    {
        vec!["dual".to_string()]
    } else {
        Vec::new()
    };

    TorrentFallbackMetadata {
        name,
        quality: quality
            .and_then(|re| re.captures(title))
            .and_then(|captures| captures.get(1))
            .map(|value| value.as_str().to_string()),
        source: source
            .and_then(|re| re.captures(title))
            .and_then(|captures| captures.get(1))
            .map(|value| value.as_str().to_string()),
        codecs,
        audio,
        episode,
        season,
        uploader,
        batch: batch.is_some_and(|re| re.is_match(title)),
    }
}

fn nyaa_sort_params(sort: Option<TorrentSort>) -> (&'static str, &'static str) {
    match sort {
        Some(TorrentSort::Latest | TorrentSort::Rss) => ("id", "desc"),
        Some(TorrentSort::Oldest) => ("id", "asc"),
        Some(TorrentSort::SeedersAsc) => ("seeders", "asc"),
        Some(TorrentSort::Leechers) => ("leechers", "desc"),
        Some(TorrentSort::LeechersAsc) => ("leechers", "asc"),
        Some(TorrentSort::Downloads) => ("downloads", "desc"),
        Some(TorrentSort::DownloadsAsc) => ("downloads", "asc"),
        Some(TorrentSort::Comments) => ("comments", "desc"),
        Some(TorrentSort::CommentsAsc) => ("comments", "asc"),
        Some(TorrentSort::Filesize) => ("size", "desc"),
        Some(TorrentSort::FilesizeAsc) => ("size", "asc"),
        None | Some(TorrentSort::Best | TorrentSort::Seeders) => ("seeders", "desc"),
    }
}

fn parse_size_bytes(label: &str) -> Option<u64> {
    let mut parts = label.split_whitespace();
    let number = parts.next()?.replace(',', "").parse::<f64>().ok()?;
    if !number.is_finite() || number < 0.0 {
        return None;
    }
    let unit = parts.next().unwrap_or("B").to_ascii_lowercase();
    let multiplier = match unit.as_str() {
        "b" | "bytes" => 1.0,
        "kib" => 1024.0,
        "kb" => 1000.0,
        "mib" => 1024.0 * 1024.0,
        "mb" => 1_000_000.0,
        "gib" => 1024.0 * 1024.0 * 1024.0,
        "gb" => 1_000_000_000.0,
        "tib" => 1024.0 * 1024.0 * 1024.0 * 1024.0,
        "tb" => 1_000_000_000_000.0,
        _ => return None,
    };
    Some((number * multiplier).round() as u64)
}

fn apply_search_options(results: Vec<Torrent>, options: &TorrentSearchOptions) -> Vec<Torrent> {
    let mut filtered =
        filter_episode_results(results, options.title_hint.as_deref(), options.episode_hint);

    filtered.retain(|torrent| {
        if let Some(want_batch) = options.batch {
            let is_batch = torrent
                .fallback_metadata
                .as_ref()
                .is_some_and(|meta| meta.batch);
            if is_batch != want_batch {
                return false;
            }
        }

        if !options.video_codecs.is_empty()
            && !options
                .video_codecs
                .iter()
                .any(|&codec_id| matches_video_codec(torrent, codec_id))
        {
            return false;
        }

        if !options.video_types.is_empty()
            && !options
                .video_types
                .iter()
                .any(|&type_id| matches_video_type(torrent, type_id))
        {
            return false;
        }

        true
    });

    sort_nyaa_results(&mut filtered, options.sort);

    if let Some(limit) = options.limit {
        filtered.truncate(usize::from(limit));
    }

    filtered
}

fn sort_nyaa_results(results: &mut [Torrent], sort: Option<TorrentSort>) {
    match sort {
        Some(TorrentSort::Latest | TorrentSort::Rss) => {
            results.sort_by(|a, b| {
                b.uploaded_at
                    .unwrap_or(0)
                    .cmp(&a.uploaded_at.unwrap_or(0))
                    .then_with(|| b.seeders.cmp(&a.seeders))
            });
        }
        Some(TorrentSort::Oldest) => {
            results.sort_by(|a, b| {
                a.uploaded_at
                    .unwrap_or(0)
                    .cmp(&b.uploaded_at.unwrap_or(0))
                    .then_with(|| b.seeders.cmp(&a.seeders))
            });
        }
        Some(TorrentSort::Filesize) => {
            results.sort_by(|a, b| {
                b.size_bytes
                    .unwrap_or(0)
                    .cmp(&a.size_bytes.unwrap_or(0))
                    .then_with(|| b.seeders.cmp(&a.seeders))
            });
        }
        Some(TorrentSort::FilesizeAsc) => {
            results.sort_by(|a, b| {
                a.size_bytes
                    .unwrap_or(0)
                    .cmp(&b.size_bytes.unwrap_or(0))
                    .then_with(|| b.seeders.cmp(&a.seeders))
            });
        }
        Some(TorrentSort::SeedersAsc) => {
            results.sort_by(|a, b| a.seeders.cmp(&b.seeders));
        }
        Some(TorrentSort::Leechers) => {
            results.sort_by(|a, b| b.leechers.cmp(&a.leechers));
        }
        Some(TorrentSort::LeechersAsc) => {
            results.sort_by(|a, b| a.leechers.cmp(&b.leechers));
        }
        Some(TorrentSort::Downloads) => {
            results.sort_by(|a, b| b.completed.cmp(&a.completed));
        }
        Some(TorrentSort::DownloadsAsc) => {
            results.sort_by(|a, b| a.completed.cmp(&b.completed));
        }
        Some(TorrentSort::Comments | TorrentSort::CommentsAsc) => {}
        None | Some(TorrentSort::Best | TorrentSort::Seeders) => {
            results.sort_by(|a, b| {
                b.seeders
                    .cmp(&a.seeders)
                    .then_with(|| b.uploaded_at.unwrap_or(0).cmp(&a.uploaded_at.unwrap_or(0)))
            });
        }
    }
}

fn matches_video_codec(torrent: &Torrent, codec_id: u8) -> bool {
    static MPEG2: OnceLock<Option<Regex>> = OnceLock::new();
    static MPEG4: OnceLock<Option<Regex>> = OnceLock::new();
    static WMV: OnceLock<Option<Regex>> = OnceLock::new();
    static VC1: OnceLock<Option<Regex>> = OnceLock::new();

    let codecs = torrent
        .fallback_metadata
        .as_ref()
        .map(|meta| meta.codecs.as_slice())
        .unwrap_or(&[]);
    let title = &torrent.title;
    let has = |label: &str| codecs.iter().any(|c| c.eq_ignore_ascii_case(label));

    match codec_id {
        1 => has("H264"),
        2 => has("H265"),
        3 => has("AV1"),
        4 => has("VP9"),
        5 => regex(&MPEG2, r"(?i)\bMPEG-?2\b").is_some_and(|re| re.is_match(title)),
        6 => regex(&MPEG4, r"(?i)\b(?:MPEG-?4|XviD|DivX)\b").is_some_and(|re| re.is_match(title)),
        7 => regex(&WMV, r"(?i)\bWMV\b").is_some_and(|re| re.is_match(title)),
        8 => regex(&VC1, r"(?i)\bVC-?1\b").is_some_and(|re| re.is_match(title)),
        0 => {
            codecs.is_empty()
                && !matches_video_codec(torrent, 5)
                && !matches_video_codec(torrent, 6)
                && !matches_video_codec(torrent, 7)
                && !matches_video_codec(torrent, 8)
        }
        _ => false,
    }
}

fn matches_video_type(torrent: &Torrent, video_type_id: u8) -> bool {
    static VHS: OnceLock<Option<Regex>> = OnceLock::new();
    static LASERDISC: OnceLock<Option<Regex>> = OnceLock::new();
    static TV: OnceLock<Option<Regex>> = OnceLock::new();
    static RAW: OnceLock<Option<Regex>> = OnceLock::new();
    static DVD: OnceLock<Option<Regex>> = OnceLock::new();
    static DVD_DISC: OnceLock<Option<Regex>> = OnceLock::new();
    static WEB_DL: OnceLock<Option<Regex>> = OnceLock::new();
    static WEB_RIP: OnceLock<Option<Regex>> = OnceLock::new();
    static WEB_BARE: OnceLock<Option<Regex>> = OnceLock::new();
    static BD: OnceLock<Option<Regex>> = OnceLock::new();
    static BD_DISC: OnceLock<Option<Regex>> = OnceLock::new();
    static BD_REMUX: OnceLock<Option<Regex>> = OnceLock::new();
    static REMUX: OnceLock<Option<Regex>> = OnceLock::new();
    static MINI: OnceLock<Option<Regex>> = OnceLock::new();
    static HYBRID: OnceLock<Option<Regex>> = OnceLock::new();

    let title = &torrent.title;
    let is = |cell: &'static OnceLock<Option<Regex>>, pat: &str| {
        regex(cell, pat).is_some_and(|re| re.is_match(title))
    };

    let has_remux = is(&REMUX, r"(?i)\bREMUX\b");
    let has_mini = is(&MINI, r"(?i)\bmini\b");
    let has_raw = is(&RAW, r"(?i)\bRAW\b");
    let has_web_dl = is(&WEB_DL, r"(?i)\bWEB[- .]?DL\b");
    let has_web_rip = is(&WEB_RIP, r"(?i)\bWEB[- .]?Rip\b");
    let has_web_bare = !has_web_dl && !has_web_rip && is(&WEB_BARE, r"(?i)\bWEB\b");
    let has_bd_disc = is(&BD_DISC, r"(?i)\b(?:BDMV|BDISO|BD-?ISO|Blu-?Ray\s+Disc)\b");
    let has_bd_remux = is(&BD_REMUX, r"(?i)\bBD[- .]?REMUX\b")
        || (has_remux && is(&BD, r"(?i)\b(?:BDRip|Blu-?Ray|BD)\b"));
    let has_bd = is(&BD, r"(?i)\b(?:BDRip|Blu-?Ray|BD)\b");
    let has_dvd_disc = is(&DVD_DISC, r"(?i)\b(?:DVDISO|DVD-?ISO|DVD\s*Disc|VIDEO_TS)\b");
    let has_dvd = is(&DVD, r"(?i)\b(?:DVDRip|DVD)\b");
    let has_tv = is(&TV, r"(?i)\b(?:HDTV|TVRip|TV)\b");

    match video_type_id {
        1 => is(&VHS, r"(?i)\bVHS\b"),
        2 => is(&LASERDISC, r"(?i)\b(?:LD|LaserDisc)\b"),
        3 => has_tv && !has_raw,
        4 => has_tv && has_raw,
        5 => has_dvd && has_remux,
        6 => has_dvd && !has_remux && !has_dvd_disc,
        7 => (has_web_dl || has_web_rip || has_web_bare) && has_mini,
        8 => has_web_rip && !has_mini,
        9 => (has_web_dl || has_web_bare) && !has_mini,
        11 => has_bd_disc,
        12 => has_bd && has_mini && !has_bd_remux && !has_bd_disc,
        13 => has_bd && !has_bd_remux && !has_bd_disc && !has_mini,
        14 => has_bd_remux,
        15 => is(&HYBRID, r"(?i)\bHybrid\b"),
        16 => has_dvd_disc,
        0 => {
            torrent
                .fallback_metadata
                .as_ref()
                .and_then(|meta| meta.source.as_ref())
                .is_none()
        }
        _ => false,
    }
}

fn filter_episode_results(
    results: Vec<Torrent>,
    title_hint: Option<&str>,
    episode_hint: Option<u32>,
) -> Vec<Torrent> {
    let (Some(title_hint), Some(episode_hint)) = (title_hint, episode_hint) else {
        return results;
    };
    let clean_name = sanitize(title_hint);
    let words = clean_name
        .split_whitespace()
        .filter(|word| word.chars().count() > 2)
        .collect::<Vec<_>>();
    let matching = results
        .iter()
        .filter(|torrent| {
            let Some(metadata) = torrent.fallback_metadata.as_ref() else {
                return false;
            };
            let title = sanitize(&format!(
                "{} {}",
                torrent.title,
                metadata.name.as_deref().unwrap_or_default()
            ));
            let word_matches = words.iter().filter(|word| title.contains(**word)).count();
            let name_matches = title.contains(&clean_name)
                || word_matches >= std::cmp::max(1, words.len().saturating_mul(20) / 100);
            name_matches && metadata.episode == Some(episode_hint)
        })
        .cloned()
        .collect::<Vec<_>>();
    if matching.is_empty() {
        results.into_iter().take(40).collect()
    } else {
        matching
    }
}

fn sanitize(value: &str) -> String {
    value
        .chars()
        .flat_map(char::to_lowercase)
        .map(|character| {
            if character.is_alphanumeric() || character.is_whitespace() {
                character
            } else {
                ' '
            }
        })
        .collect::<String>()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn regex(cell: &'static OnceLock<Option<Regex>>, pattern: &str) -> Option<&'static Regex> {
    cell.get_or_init(|| Regex::new(pattern).ok()).as_ref()
}

fn magnet_infohash(magnet: &str) -> Option<String> {
    let parsed = url::Url::parse(magnet).ok()?;
    parsed
        .query_pairs()
        .find(|(key, _)| key == "xt")
        .and_then(|(_, value)| value.strip_prefix("urn:btih:").map(ToString::to_string))
}

fn nonempty(value: Option<String>) -> Option<String> {
    value.filter(|value| !value.trim().is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nyaa_result_keeps_only_basic_capabilities() {
        let torrent = nyaa_torrent(NyaaTorrentInput {
            title: "[Group] Aria - 01 [1080p HEVC]".to_string(),
            link: "https://nyaa.si/view/1".to_string(),
            magnet: "magnet:?xt=urn:btih:abcdef1234567890".to_string(),
            size_label: "1.2 GiB".to_string(),
            seeders: 10,
            leechers: 2,
            completed: 30,
            uploaded_at: 1,
        });
        assert_eq!(torrent.provider, TorrentProviderId::Nyaa);
        assert!(torrent.quality.video_codec.is_none());
        assert!(!torrent.capabilities.structured_quality);
        assert!(torrent.files.is_none());
        assert_eq!(torrent.infohash.as_deref(), Some("abcdef1234567890"));
        let metadata = torrent.fallback_metadata.expect("fallback metadata");
        assert_eq!(metadata.uploader, "Group");
        assert_eq!(metadata.episode, Some(1));
        assert_eq!(metadata.quality.as_deref(), Some("1080p"));
        assert_eq!(metadata.codecs, vec!["H265"]);
    }

    #[test]
    fn filters_episode_results_inside_the_nyaa_provider() {
        let aria = test_torrent("[Group] Aria - 03 [1080p]", "aria");
        let other = test_torrent("[Group] Other - 03 [1080p]", "other");

        let filtered = filter_episode_results(vec![aria, other], Some("Aria"), Some(3));
        assert_eq!(filtered.len(), 1);
        assert!(filtered[0].title.contains("Aria"));
    }

    #[test]
    fn parses_nyaa_search_table_rows() {
        let html = r#"
        <html><body><table><tbody>
            <tr class="success">
                <td><a href="/?c=1_2" title="Anime"></a></td>
                <td colspan="2">
                    <a href="/view/123456#comments" class="comments" title="2 comments"><i class="fa fa-comments-o"></i>2</a>
                    <a href="/view/123456" title="[Group] Show &amp; Friends - 01">[Group] Show &amp; Friends &#039;24 - 01 [1080p]</a>
                </td>
                <td class="text-center">
                    <a href="/download/123456.torrent"><i class="fa fa-fw fa-download"></i></a>
                    <a href="magnet:?xt=urn:btih:0123456789abcdef&amp;dn=Show"><i class="fa fa-fw fa-magnet"></i></a>
                </td>
                <td class="text-center">1.4 GiB</td>
                <td class="text-center" data-timestamp="1700000000">2023-11-14 22:13</td>
                <td class="text-center">42</td>
                <td class="text-center">5</td>
                <td class="text-center">1,234</td>
            </tr>
        </tbody></table></body></html>
        "#;

        let parsed = parse_nyaa_html(html, 50);
        assert_eq!(parsed.len(), 1);
        let row = &parsed[0];
        assert_eq!(row.title, "[Group] Show & Friends '24 - 01 [1080p]");
        assert_eq!(row.link, "https://nyaa.si/download/123456.torrent");
        assert_eq!(row.magnet, "magnet:?xt=urn:btih:0123456789abcdef&dn=Show");
        assert_eq!(row.size_label, "1.4 GiB");
        assert_eq!(row.uploaded_at, 1_700_000_000_000);
        assert_eq!(row.seeders, 42);
        assert_eq!(row.leechers, 5);
        assert_eq!(row.completed, 1234);
    }

    fn test_torrent(title: &str, infohash: &str) -> Torrent {
        nyaa_torrent(NyaaTorrentInput {
            title: title.to_string(),
            link: String::new(),
            magnet: format!("magnet:?xt=urn:btih:{infohash}"),
            size_label: "1 GiB".to_string(),
            seeders: 2,
            leechers: 0,
            completed: 3,
            uploaded_at: 1,
        })
    }

    #[test]
    fn parses_size_labels_into_bytes() {
        assert_eq!(parse_size_bytes("1.5 GiB"), Some(1_610_612_736));
        assert_eq!(parse_size_bytes("700 MiB"), Some(734_003_200));
        assert_eq!(parse_size_bytes("512 KiB"), Some(524_288));
        assert_eq!(parse_size_bytes("invalid"), None);
    }

    #[test]
    fn applies_batch_codec_and_video_type_filters() {
        let web_h264 = test_torrent("[Sub] Aria - 01 [1080p WEB-DL x264]", "h1");
        let bd_h265 = test_torrent("[Sub] Aria - 01 [1080p Blu-Ray HEVC]", "h2");
        let bd_remux_batch = test_torrent("[Sub] Aria S01 Complete Batch [BD Remux AV1]", "h3");
        let webrip_vp9 = test_torrent("[Sub] Aria - 01 [720p WEBRip VP9]", "h4");

        let all = vec![web_h264, bd_h265, bd_remux_batch, webrip_vp9];

        let only_batch = apply_search_options(
            all.clone(),
            &TorrentSearchOptions {
                batch: Some(true),
                ..Default::default()
            },
        );
        assert_eq!(only_batch.len(), 1);
        assert_eq!(only_batch[0].infohash.as_deref(), Some("h3"));

        let no_batch = apply_search_options(
            all.clone(),
            &TorrentSearchOptions {
                batch: Some(false),
                ..Default::default()
            },
        );
        assert_eq!(no_batch.len(), 3);

        let only_hevc = apply_search_options(
            all.clone(),
            &TorrentSearchOptions {
                video_codecs: vec![2],
                ..Default::default()
            },
        );
        assert_eq!(only_hevc.len(), 1);
        assert_eq!(only_hevc[0].infohash.as_deref(), Some("h2"));

        let only_web_dl = apply_search_options(
            all.clone(),
            &TorrentSearchOptions {
                video_types: vec![9],
                ..Default::default()
            },
        );
        assert_eq!(only_web_dl.len(), 1);
        assert_eq!(only_web_dl[0].infohash.as_deref(), Some("h1"));

        let only_bd_encode = apply_search_options(
            all.clone(),
            &TorrentSearchOptions {
                video_types: vec![13],
                ..Default::default()
            },
        );
        assert_eq!(only_bd_encode.len(), 1);
        assert_eq!(only_bd_encode[0].infohash.as_deref(), Some("h2"));

        let only_bd_remux = apply_search_options(
            all.clone(),
            &TorrentSearchOptions {
                video_types: vec![14],
                ..Default::default()
            },
        );
        assert_eq!(only_bd_remux.len(), 1);
        assert_eq!(only_bd_remux[0].infohash.as_deref(), Some("h3"));

        let only_web_encode = apply_search_options(
            all,
            &TorrentSearchOptions {
                video_types: vec![8],
                video_codecs: vec![4],
                ..Default::default()
            },
        );
        assert_eq!(only_web_encode.len(), 1);
        assert_eq!(only_web_encode[0].infohash.as_deref(), Some("h4"));
    }

    #[test]
    fn sorts_nyaa_results_by_seeders_latest_and_filesize() {
        let small_old_seeded = nyaa_torrent(NyaaTorrentInput {
            title: "[G] Show - 01".into(),
            link: String::new(),
            magnet: "magnet:?xt=urn:btih:a".into(),
            size_label: "400 MiB".into(),
            seeders: 100,
            leechers: 1,
            completed: 50,
            uploaded_at: 1_000,
        });
        let big_mid = nyaa_torrent(NyaaTorrentInput {
            title: "[G] Show - 01".into(),
            link: String::new(),
            magnet: "magnet:?xt=urn:btih:b".into(),
            size_label: "4.5 GiB".into(),
            seeders: 20,
            leechers: 2,
            completed: 10,
            uploaded_at: 2_000,
        });
        let med_newest = nyaa_torrent(NyaaTorrentInput {
            title: "[G] Show - 01".into(),
            link: String::new(),
            magnet: "magnet:?xt=urn:btih:c".into(),
            size_label: "1.4 GiB".into(),
            seeders: 5,
            leechers: 0,
            completed: 2,
            uploaded_at: 3_000,
        });

        let base = vec![med_newest, small_old_seeded, big_mid];

        let by_seeders = apply_search_options(
            base.clone(),
            &TorrentSearchOptions {
                sort: Some(TorrentSort::Seeders),
                ..Default::default()
            },
        );
        assert_eq!(
            by_seeders
                .iter()
                .filter_map(|t| t.infohash.as_deref())
                .collect::<Vec<_>>(),
            vec!["a", "b", "c"]
        );

        let by_latest = apply_search_options(
            base.clone(),
            &TorrentSearchOptions {
                sort: Some(TorrentSort::Latest),
                ..Default::default()
            },
        );
        assert_eq!(
            by_latest
                .iter()
                .filter_map(|t| t.infohash.as_deref())
                .collect::<Vec<_>>(),
            vec!["c", "b", "a"]
        );

        let by_size = apply_search_options(
            base,
            &TorrentSearchOptions {
                sort: Some(TorrentSort::Filesize),
                ..Default::default()
            },
        );
        assert_eq!(
            by_size
                .iter()
                .filter_map(|t| t.infohash.as_deref())
                .collect::<Vec<_>>(),
            vec!["b", "c", "a"]
        );
    }
}
