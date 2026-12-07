use super::{
    Torrent, TorrentFallbackMetadata, TorrentOrigin, TorrentProvider, TorrentProviderCapabilities,
    TorrentProviderError, TorrentProviderErrorKind, TorrentProviderId, TorrentQuality,
    TorrentRelease, TorrentSearchOptions, TorrentSearchPage,
};
use crate::infra::http_client::SharedHttpClient;
use async_trait::async_trait;
use regex::Regex;
use std::sync::OnceLock;

const NYAA_BASE_URL: &str = "https://nyaa.si";
const USER_AGENT: &str = "waluna/2.0";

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
        let url = format!(
            "{NYAA_BASE_URL}/?q={}&p=1&s=seeders&o=desc&f=2&c=1_0",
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

        let limit = usize::from(options.limit.unwrap_or(50));
        let results = parse_nyaa_html(&html, limit)
            .into_iter()
            .map(nyaa_torrent)
            .collect::<Vec<_>>();
        let results =
            filter_episode_results(results, options.title_hint.as_deref(), options.episode_hint);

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
    static TBODY_RE: OnceLock<Regex> = OnceLock::new();
    static ROW_RE: OnceLock<Regex> = OnceLock::new();
    static CELL_RE: OnceLock<Regex> = OnceLock::new();
    static ANCHOR_TEXT_RE: OnceLock<Regex> = OnceLock::new();
    static ANCHOR_HREF_RE: OnceLock<Regex> = OnceLock::new();
    static TIMESTAMP_RE: OnceLock<Regex> = OnceLock::new();
    static TAG_RE: OnceLock<Regex> = OnceLock::new();

    let tbody_re = regex(&TBODY_RE, r"(?is)<tbody\b[^>]*>(.*?)</tbody>");
    let row_re = regex(&ROW_RE, r"(?is)<tr\b[^>]*>(.*?)</tr>");
    let cell_re = regex(&CELL_RE, r"(?is)<td\b([^>]*)>(.*?)</td>");
    let anchor_text_re = regex(&ANCHOR_TEXT_RE, r"(?is)<a\b[^>]*>(.*?)</a>");
    let anchor_href_re = regex(&ANCHOR_HREF_RE, r#"(?is)<a\b[^>]*href=["']([^"']+)["'][^>]*>"#);
    let timestamp_re = regex(&TIMESTAMP_RE, r#"data-timestamp=["'](-?\d+)["']"#);
    let tag_re = regex(&TAG_RE, r"<[^>]+>");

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
    let fallback_metadata = parse_nyaa_title(&title);
    Torrent {
        provider: TorrentProviderId::Nyaa,
        id: None,
        title,
        auto_title: fallback_metadata.name.clone(),
        magnet,
        infohash,
        link: nonempty(Some(link)),
        size_bytes: None,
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
    static GROUP: OnceLock<Regex> = OnceLock::new();
    static SEASON_EPISODE: OnceLock<Regex> = OnceLock::new();
    static DASH_EPISODE: OnceLock<Regex> = OnceLock::new();
    static QUALITY: OnceLock<Regex> = OnceLock::new();
    static SOURCE: OnceLock<Regex> = OnceLock::new();
    static NAME_EPISODE: OnceLock<Regex> = OnceLock::new();
    static BATCH: OnceLock<Regex> = OnceLock::new();
    static DUAL_AUDIO: OnceLock<Regex> = OnceLock::new();
    static H265: OnceLock<Regex> = OnceLock::new();
    static H264: OnceLock<Regex> = OnceLock::new();
    static AV1: OnceLock<Regex> = OnceLock::new();
    static VP9: OnceLock<Regex> = OnceLock::new();

    let group = regex(&GROUP, r"(?i)^\[([^\]]+)\]");
    let season_episode = regex(&SEASON_EPISODE, r"(?i)\bS(\d{1,2})E(\d{1,4})\b");
    let dash_episode = regex(
        &DASH_EPISODE,
        r"(?i)(?:^|\s-\s)(\d{1,4})(?:v\d+)?(?:\s|\[|\(|$)",
    );
    let quality = regex(&QUALITY, r"(?i)\b(2160p|1080p|720p|480p|360p|4K|UHD)\b");
    let source = regex(
        &SOURCE,
        r"(?i)\b(WEB[- .]?DL|WEBRip|WEB|Blu-?Ray|BD|HDTV|DVD)\b",
    );
    let name_episode = regex(&NAME_EPISODE, r"(?i)\s+-\s+\d");
    let batch = regex(&BATCH, r"(?i)\b(batch|complete|season|s0?\d)\b");

    let uploader = group
        .captures(title)
        .and_then(|captures| captures.get(1))
        .map(|value| value.as_str().to_string())
        .or_else(|| title.split_whitespace().next().map(ToString::to_string))
        .unwrap_or_else(|| title.to_string());
    let season_episode_captures = season_episode.captures(title);
    let episode = season_episode_captures
        .as_ref()
        .and_then(|captures| captures.get(2))
        .or_else(|| {
            dash_episode
                .captures(title)
                .and_then(|captures| captures.get(1))
        })
        .and_then(|value| value.as_str().parse().ok());
    let season = season_episode_captures
        .as_ref()
        .and_then(|captures| captures.get(1))
        .and_then(|value| value.as_str().parse().ok());
    let without_group = group.replace(title, "");
    let name = name_episode
        .split(&without_group)
        .next()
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
    .filter(|(pattern, _)| pattern.is_match(title))
    .map(|(_, label)| label.into())
    .collect();

    let audio = if regex(&DUAL_AUDIO, r"(?i)\bdual[ ._-]?audio\b").is_match(title) {
        vec!["dual".to_string()]
    } else {
        Vec::new()
    };

    TorrentFallbackMetadata {
        name,
        quality: quality
            .captures(title)
            .and_then(|captures| captures.get(1))
            .map(|value| value.as_str().to_string()),
        source: source
            .captures(title)
            .and_then(|captures| captures.get(1))
            .map(|value| value.as_str().to_string()),
        codecs,
        audio,
        episode,
        season,
        uploader,
        batch: batch.is_match(title),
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

fn regex(cell: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pattern).expect("valid Nyaa title regex"))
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
}
