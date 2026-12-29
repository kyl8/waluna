use std::collections::HashSet;
use std::sync::OnceLock;
use std::time::Duration;

use futures::StreamExt;
use moka::future::Cache;
use serde::{Deserialize, Serialize};
use url::Url;

use crate::infra::image_cache::is_forbidden_image_ip;

use super::protocol::{sanitize_plain_text, sanitize_room_media_url, RoomMediaKind};

pub const MAX_ROOM_MEDIA_BYTES: usize = 8 * 1024 * 1024; // 8 MiB hard cap
const MEDIA_CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const MEDIA_TOTAL_TIMEOUT: Duration = Duration::from_secs(12);
const GIF_SEARCH_TIMEOUT: Duration = Duration::from_secs(6);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomGifItem {
    pub id: String,
    pub url: String,
    pub preview_url: String,
    pub title: String,
    pub provider: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomGifCategory {
    pub id: &'static str,
    pub label: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomGifSearchResponse {
    pub ok: bool,
    pub query: String,
    pub category: String,
    pub categories: &'static [RoomGifCategory],
    pub items: Vec<RoomGifItem>,
}

pub const ROOM_GIF_CATEGORIES: &[RoomGifCategory] = &[
    RoomGifCategory { id: "happy", label: "Feliz" },
    RoomGifCategory { id: "laugh", label: "Rindo" },
    RoomGifCategory { id: "surprised", label: "Surpreso" },
    RoomGifCategory { id: "cry", label: "Choro" },
    RoomGifCategory { id: "angry", label: "Raiva" },
    RoomGifCategory { id: "clap", label: "Palmas" },
    RoomGifCategory { id: "blush", label: "Vergonha" },
    RoomGifCategory { id: "dance", label: "Dança" },
    RoomGifCategory { id: "sleep", label: "Sono" },
    RoomGifCategory { id: "hug", label: "Abraço" },
    RoomGifCategory { id: "pat", label: "Cafuné" },
    RoomGifCategory { id: "thumbsup", label: "Joinha" },
    RoomGifCategory { id: "facepalm", label: "Facepalm" },
    RoomGifCategory { id: "smug", label: "Convencido" },
    RoomGifCategory { id: "wave", label: "Oi/Tchau" },
    RoomGifCategory { id: "shrug", label: "Tanto faz" },
];

struct ReactionMapping {
    keywords: &'static [&'static str],
    nekos: Option<&'static str>,
    otaku: &'static str,
    label: &'static str,
}

const REACTION_MAPPINGS: &[ReactionMapping] = &[
    ReactionMapping { keywords: &["feliz", "alegre", "happy", "yay", "festa", "comemorar", "celebrate", "oba"], nekos: Some("happy"), otaku: "happy", label: "Feliz" },
    ReactionMapping { keywords: &["rindo", "risada", "rir", "haha", "kkk", "lmao", "lol", "laugh", "engraçado"], nekos: Some("laugh"), otaku: "laugh", label: "Rindo" },
    ReactionMapping { keywords: &["choro", "chorar", "triste", "cry", "sad", "depress", "lagrima"], nekos: Some("cry"), otaku: "cry", label: "Choro" },
    ReactionMapping { keywords: &["surpreso", "chocado", "chocada", "shock", "shocked", "surprised", "woah", "uau", "omg", "eita"], nekos: Some("stare"), otaku: "surprised", label: "Surpreso" },
    ReactionMapping { keywords: &["raiva", "bravo", "brava", "puto", "mad", "angry", "odio", "furia"], nekos: Some("angry"), otaku: "mad", label: "Raiva" },
    ReactionMapping { keywords: &["palmas", "aplauso", "aplausos", "clap", "bravo", "parabens", "cinema", "absolute"], nekos: Some("thumbsup"), otaku: "clap", label: "Palmas" },
    ReactionMapping { keywords: &["vergonha", "corado", "timido", "blush", "shy", "fofo", "cute"], nekos: Some("blush"), otaku: "blush", label: "Vergonha" },
    ReactionMapping { keywords: &["danca", "dança", "dancar", "dançar", "dance", "vibe", "musica"], nekos: Some("dance"), otaku: "dance", label: "Dança" },
    ReactionMapping { keywords: &["sono", "dormir", "cansado", "sleep", "tired", "yawn", "bocejo", "zzz"], nekos: Some("sleep"), otaku: "sleep", label: "Sono" },
    ReactionMapping { keywords: &["abraco", "abraço", "abracar", "hug", "cuddle", "carinho"], nekos: Some("hug"), otaku: "hug", label: "Abraço" },
    ReactionMapping { keywords: &["cafune", "cafuné", "pat", "headpat", "carinho"], nekos: Some("pat"), otaku: "pat", label: "Cafuné" },
    ReactionMapping { keywords: &["joinha", "ok", "beleza", "show", "thumbsup", "nice", "top", "good"], nekos: Some("thumbsup"), otaku: "thumbsup", label: "Joinha" },
    ReactionMapping { keywords: &["facepalm", "aff", "mds", "bruh", "vergonha alheia"], nekos: Some("facepalm"), otaku: "facepalm", label: "Facepalm" },
    ReactionMapping { keywords: &["smug", "convencido", "esperto", "heh", "anya"], nekos: Some("smug"), otaku: "smug", label: "Convencido" },
    ReactionMapping { keywords: &["tchau", "oi", "ola", "olá", "wave", "bye", "hi", "hello"], nekos: Some("wave"), otaku: "wave", label: "Oi / Tchau" },
    ReactionMapping { keywords: &["shrug", "tanto faz", "sei la", "sei lá", "idk", "confuso", "confused", "huh"], nekos: Some("shrug"), otaku: "shrug", label: "Tanto faz" },
    ReactionMapping { keywords: &["beijo", "beijar", "kiss", "love", "amor"], nekos: Some("kiss"), otaku: "kiss", label: "Beijo" },
    ReactionMapping { keywords: &["piscar", "piscada", "wink"], nekos: Some("wink"), otaku: "wink", label: "Piscar" },
    ReactionMapping { keywords: &["tapa", "bonk", "slap", "baka", "idiota"], nekos: Some("slap"), otaku: "slap", label: "Tapa" },
    ReactionMapping { keywords: &["soco", "bater", "punch", "luta", "fight"], nekos: Some("punch"), otaku: "punch", label: "Soco" },
    ReactionMapping { keywords: &["biquinho", "embirrado", "pout"], nekos: Some("pout"), otaku: "pout", label: "Biquinho" },
    ReactionMapping { keywords: &["sorriso", "sorrir", "smile"], nekos: Some("smile"), otaku: "smile", label: "Sorriso" },
    ReactionMapping { keywords: &["medo", "assustado", "scared", "nervous", "nervoso"], nekos: Some("yeet"), otaku: "scared", label: "Medo" },
    ReactionMapping { keywords: &["nao", "não", "no", "nope", "nunca", "stop"], nekos: Some("nope"), otaku: "no", label: "Não" },
    ReactionMapping { keywords: &["sim", "yes", "nod", "concordo", "com certeza"], nekos: Some("nod"), otaku: "yes", label: "Sim" },
    ReactionMapping { keywords: &["comer", "comida", "fome", "nom", "eat"], nekos: Some("feed"), otaku: "nom", label: "Comendo" },
    ReactionMapping { keywords: &["beber", "cha", "chá", "cafe", "café", "sip", "cheers", "brinde"], nekos: Some("wink"), otaku: "sip", label: "Bebendo" },
    ReactionMapping { keywords: &["olhar", "encarar", "stare", "sus", "hmm"], nekos: Some("stare"), otaku: "stare", label: "Encarando" },
    ReactionMapping { keywords: &["correr", "fuga", "run", "fugir"], nekos: Some("run"), otaku: "run", label: "Correndo" },
    ReactionMapping { keywords: &["pensar", "pensando", "think", "hmm"], nekos: Some("think"), otaku: "confused", label: "Pensando" },
    ReactionMapping { keywords: &["toca aqui", "highfive", "brofist"], nekos: Some("highfive"), otaku: "brofist", label: "Toca aqui" },
];

fn room_http_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(MEDIA_CONNECT_TIMEOUT)
            .timeout(MEDIA_TOTAL_TIMEOUT)
            .user_agent(concat!("Waluna/", env!("CARGO_PKG_VERSION")))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new())
    })
}

fn gif_search_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::limited(2))
            .connect_timeout(Duration::from_secs(4))
            .timeout(GIF_SEARCH_TIMEOUT)
            .user_agent(concat!("Waluna/", env!("CARGO_PKG_VERSION")))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new())
    })
}

/// Strictly RAM-only cache for proxied WatchTogether media (zero disk writes for untrusted peer files).
fn media_ram_cache() -> &'static Cache<String, (Vec<u8>, &'static str)> {
    static CACHE: OnceLock<Cache<String, (Vec<u8>, &'static str)>> = OnceLock::new();
    CACHE.get_or_init(|| {
        Cache::builder()
            .max_capacity(48)
            .time_to_live(Duration::from_secs(30 * 60))
            .build()
    })
}

fn gif_search_cache() -> &'static Cache<String, Vec<RoomGifItem>> {
    static CACHE: OnceLock<Cache<String, Vec<RoomGifItem>>> = OnceLock::new();
    CACHE.get_or_init(|| {
        Cache::builder()
            .max_capacity(64)
            .time_to_live(Duration::from_secs(5 * 60))
            .build()
    })
}

/// Strictly validates downloaded bytes against raster-only magic headers.
/// Explicitly REJECTS SVG, HTML, JS, XML, PE/ELF executables, archives, and polyglots.
pub fn sniff_strict_raster_image(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() < 12 {
        return None;
    }
    if bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        return Some("image/jpeg");
    }
    if &bytes[..8] == b"\x89PNG\r\n\x1a\n" {
        return Some("image/png");
    }
    if &bytes[..6] == b"GIF87a" || &bytes[..6] == b"GIF89a" {
        return Some("image/gif");
    }
    if &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    if &bytes[4..8] == b"ftyp" {
        let brand = &bytes[8..12];
        if matches!(brand, b"avif" | b"avis" | b"mif1" | b"msf1") {
            return Some("image/avif");
        }
    }
    None
}

/// Fails CLOSED on DNS resolution errors and rejects any private/loopback/link-local/CGNAT IP.
async fn verify_public_dns_fail_closed(url: &Url) -> Result<(), String> {
    let host = url.host_str().ok_or("URL de mídia sem host")?;
    let lower = host
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_ascii_lowercase();
    if let Ok(ip) = lower.parse::<std::net::IpAddr>() {
        if is_forbidden_image_ip(ip) {
            return Err("Endereço IP privado bloqueado".into());
        }
        return Ok(());
    }
    let port = url.port_or_known_default().unwrap_or(443);
    let addrs = tokio::time::timeout(
        Duration::from_secs(4),
        tokio::net::lookup_host((lower.as_str(), port)),
    )
    .await
    .map_err(|_| "Timeout ao resolver DNS da mídia")?
    .map_err(|_| "Falha ao resolver DNS da mídia")?;

    let mut count = 0usize;
    for addr in addrs {
        count += 1;
        if is_forbidden_image_ip(addr.ip()) {
            return Err("Host resolveu para endereço de rede privado".into());
        }
    }
    if count == 0 {
        return Err("Host de mídia sem registros DNS válidos".into());
    }
    Ok(())
}

/// Fetches a WatchTogether chat GIF/Image safely with:
/// - Strict CDN allowlist validation (anti-SSRF & anti-IP-grabber)
/// - Fail-closed public DNS verification on every hop (max 2 redirects, all allowlisted)
/// - Hard 8 MiB streaming size limit (anti-OOM/DoS)
/// - Strict raster-only magic-byte sniffing (zero SVG/HTML/script/EXE)
/// - RAM-only cache (zero untrusted files written to disk).
pub async fn fetch_verified_room_media(raw_url: &str) -> Result<(Vec<u8>, &'static str), String> {
    let (clean_url, _kind) =
        sanitize_room_media_url(raw_url).ok_or("URL de mídia não permitida pela política de segurança")?;

    if let Some(cached) = media_ram_cache().get(&clean_url).await {
        return Ok(cached);
    }

    let client = room_http_client();
    let mut current = Url::parse(&clean_url).map_err(|_| "URL inválida")?;
    let mut final_response = None;

    for _hop in 0..=2 {
        verify_public_dns_fail_closed(&current).await?;
        let resp = client
            .get(current.clone())
            .header("Accept", "image/gif,image/webp,image/png,image/jpeg,image/avif")
            .send()
            .await
            .map_err(|_| "Falha ao baixar imagem da CDN")?;

        if resp.status().is_redirection() {
            let location = resp
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok())
                .ok_or("Redirecionamento inválido")?;
            let joined = current
                .join(location.trim())
                .map_err(|_| "URL de redirecionamento inválida")?;
            let (hop_clean, _) = sanitize_room_media_url(joined.as_str())
                .ok_or("Redirecionamento para host não confiável bloqueado")?;
            current = Url::parse(&hop_clean).map_err(|_| "URL inválida")?;
            continue;
        }
        final_response = Some(resp);
        break;
    }

    let response = final_response.ok_or("Excesso de redirecionamentos")?;
    if !response.status().is_success() {
        return Err(format!("CDN retornou HTTP {}", response.status().as_u16()));
    }

    // Reject oversized declared Content-Length up-front
    if let Some(len) = response.content_length() {
        if len as usize > MAX_ROOM_MEDIA_BYTES {
            return Err("Mídia excede o limite máximo de 8 MB".into());
        }
    }

    // Reject declared SVG or non-image content types up-front (still verify magic bytes below!)
    if let Some(ct) = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
    {
        let lower = ct.to_ascii_lowercase();
        if lower.contains("svg") || (!lower.starts_with("image/") && !lower.starts_with("application/octet-stream")) {
            return Err("Tipo de conteúdo não permitido".into());
        }
    }

    let mut bytes = Vec::with_capacity(64 * 1024);
    let mut stream = response.bytes_stream();
    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|_| "Erro de leitura da imagem")?;
        if bytes.len().saturating_add(chunk.len()) > MAX_ROOM_MEDIA_BYTES {
            return Err("Mídia excede o limite máximo de 8 MB".into());
        }
        bytes.extend_from_slice(&chunk);
    }

    let verified_mime = sniff_strict_raster_image(&bytes)
        .ok_or("Arquivo não possui assinatura válida de imagem/GIF")?;

    media_ram_cache()
        .insert(clean_url, (bytes.clone(), verified_mime))
        .await;
    Ok((bytes, verified_mime))
}

fn resolve_reaction_mapping(raw_query: &str) -> &'static ReactionMapping {
    let normalized = raw_query.trim().to_ascii_lowercase();
    if normalized.is_empty() {
        return &REACTION_MAPPINGS[0];
    }
    // Exact or prefix match on keywords first
    for mapping in REACTION_MAPPINGS {
        if mapping.otaku == normalized || mapping.nekos == Some(normalized.as_str()) {
            return mapping;
        }
        if mapping
            .keywords
            .iter()
            .any(|k| *k == normalized || normalized.contains(k) || k.contains(normalized.as_str()))
        {
            return mapping;
        }
    }
    // Default fallback to happy/laugh anime reactions
    &REACTION_MAPPINGS[0]
}

#[derive(Deserialize)]
struct NekosBestResp {
    results: Vec<NekosBestItem>,
}

#[derive(Deserialize)]
struct NekosBestItem {
    url: String,
    #[serde(default)]
    anime_name: Option<String>,
}

#[derive(Deserialize)]
struct OtakuGifResp {
    url: String,
}

#[derive(Deserialize)]
struct TenorV2Resp {
    results: Vec<TenorV2Result>,
}

#[derive(Deserialize)]
struct TenorV2Result {
    id: String,
    #[serde(default)]
    content_description: Option<String>,
    media_formats: std::collections::HashMap<String, TenorV2Format>,
}

#[derive(Deserialize)]
struct TenorV2Format {
    url: String,
}

async fn search_tenor_if_configured(query: &str, limit: usize) -> Vec<RoomGifItem> {
    let Ok(api_key) = std::env::var("WALUNA_TENOR_API_KEY") else {
        return Vec::new();
    };
    let api_key = api_key.trim();
    if api_key.is_empty() {
        return Vec::new();
    }
    let endpoint = if query.trim().is_empty() {
        "https://tenor.googleapis.com/v2/featured"
    } else {
        "https://tenor.googleapis.com/v2/search"
    };
    let mut req = gif_search_client()
        .get(endpoint)
        .query(&[
            ("key", api_key),
            ("client_key", "waluna"),
            ("contentfilter", "medium"),
            ("media_filter", "gif,tinygif"),
            ("limit", &limit.min(16).to_string()),
        ]);
    if !query.trim().is_empty() {
        req = req.query(&[("q", query.trim())]);
    }
    let Ok(resp) = req.send().await else {
        return Vec::new();
    };
    let Ok(parsed) = resp.json::<TenorV2Resp>().await else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for item in parsed.results {
        let full = item
            .media_formats
            .get("gif")
            .or_else(|| item.media_formats.get("tinygif"))
            .and_then(|f| sanitize_room_media_url(&f.url));
        let preview = item
            .media_formats
            .get("tinygif")
            .or_else(|| item.media_formats.get("gif"))
            .and_then(|f| sanitize_room_media_url(&f.url));
        if let (Some((url, _)), Some((preview_url, _))) = (full, preview) {
            out.push(RoomGifItem {
                id: format!("tenor_{}", item.id),
                url,
                preview_url,
                title: sanitize_plain_text(
                    item.content_description.as_deref().unwrap_or("GIF"),
                    80,
                ),
                provider: "tenor".into(),
            });
        }
    }
    out
}

async fn fetch_nekos_best(category: &str, amount: usize, fallback_label: &str) -> Vec<RoomGifItem> {
    let url = format!(
        "https://nekos.best/api/v2/{category}?amount={}",
        amount.clamp(1, 10)
    );
    let Ok(resp) = gif_search_client().get(&url).send().await else {
        return Vec::new();
    };
    let Ok(parsed) = resp.json::<NekosBestResp>().await else {
        return Vec::new();
    };
    parsed
        .results
        .into_iter()
        .enumerate()
        .filter_map(|(i, entry)| {
            let (safe_url, kind) = sanitize_room_media_url(&entry.url)?;
            if kind != RoomMediaKind::Gif {
                return None;
            }
            let title = entry
                .anime_name
                .as_deref()
                .map(|s| sanitize_plain_text(s, 80))
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| fallback_label.to_string());
            Some(RoomGifItem {
                id: format!("nb_{category}_{i}"),
                preview_url: safe_url.clone(),
                url: safe_url,
                title,
                provider: "nekos.best".into(),
            })
        })
        .collect()
}

async fn fetch_otakugifs_batch(reaction: &str, count: usize, label: &str) -> Vec<RoomGifItem> {
    let mut handles = Vec::new();
    for i in 0..count.min(6) {
        let r = reaction.to_string();
        let lbl = label.to_string();
        handles.push(async move {
            let url = format!("https://api.otakugifs.xyz/gif?reaction={r}&format=gif");
            let resp = gif_search_client().get(&url).send().await.ok()?;
            let parsed = resp.json::<OtakuGifResp>().await.ok()?;
            let (safe_url, kind) = sanitize_room_media_url(&parsed.url)?;
            if kind != RoomMediaKind::Gif {
                return None;
            }
            Some(RoomGifItem {
                id: format!("og_{r}_{i}"),
                preview_url: safe_url.clone(),
                url: safe_url,
                title: lbl,
                provider: "otakugifs".into(),
            })
        });
    }
    futures::future::join_all(handles)
        .await
        .into_iter()
        .flatten()
        .collect()
}

fn slugify_tenor_query(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut prev_dash = false;
    for ch in raw.trim().chars() {
        let mapped = match ch.to_ascii_lowercase() {
            'á' | 'à' | 'â' | 'ã' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            'ñ' => 'n',
            c if c.is_ascii_alphanumeric() => c,
            _ => '-',
        };
        if mapped == '-' {
            if !out.is_empty() && !prev_dash {
                out.push('-');
                prev_dash = true;
            }
        } else {
            out.push(mapped);
            prev_dash = false;
        }
        if out.len() >= 48 {
            break;
        }
    }
    while out.ends_with('-') {
        out.pop();
    }
    out
}

fn title_from_tenor_url(url: &str, fallback: &str) -> String {
    let tail = url.rsplit('/').next().unwrap_or("");
    let stem = tail.strip_suffix(".gif").unwrap_or(tail);
    let clean = stem.replace(['-', '_'], " ");
    let trimmed = sanitize_plain_text(&clean, 64);
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed
    }
}

/// Real free-text GIF search via Tenor public search pages (zero API key required).
/// Reads at most 512 KiB and extracts ONLY verified `https://media.tenor.com/.../*.gif` URLs.
async fn search_tenor_web_gifs(query: &str, limit: usize) -> Vec<RoomGifItem> {
    let slug = slugify_tenor_query(query);
    let effective_slug = if slug.is_empty() {
        "anime-reaction".to_string()
    } else {
        slug
    };
    let page_url = format!("https://tenor.com/search/{effective_slug}-gifs");
    let Ok(resp) = gif_search_client()
        .get(&page_url)
        .header(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        )
        .header("Accept", "text/html,application/xhtml+xml")
        .send()
        .await
    else {
        return Vec::new();
    };
    if !resp.status().is_success() {
        return Vec::new();
    }

    // Stream at most 512 KiB of HTML so we never buffer huge pages
    let mut buf = Vec::with_capacity(64 * 1024);
    let mut stream = resp.bytes_stream();
    while let Some(Ok(chunk)) = stream.next().await {
        let remain = (512 * 1024usize).saturating_sub(buf.len());
        if remain == 0 {
            break;
        }
        buf.extend_from_slice(&chunk[..chunk.len().min(remain)]);
    }
    let html = String::from_utf8_lossy(&buf);

    // Extract verified `https://media.tenor.com/<id>/<name>.gif` URLs
    let prefix = "https://media.tenor.com/";
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let mut cursor = html.as_ref();
    while let Some(pos) = cursor.find(prefix) {
        let rest = &cursor[pos..];
        let end = rest
            .find(|c: char| matches!(c, '"' | '\'' | '<' | '>' | ' ' | '\\' | ')' | ','))
            .unwrap_or(rest.len().min(200));
        let candidate = &rest[..end.min(200)];
        if candidate.ends_with(".gif") {
            if let Some((safe_url, kind)) = sanitize_room_media_url(candidate) {
                if kind == RoomMediaKind::Gif && seen.insert(safe_url.clone()) {
                    let idx = out.len();
                    let title = title_from_tenor_url(&safe_url, query);
                    out.push(RoomGifItem {
                        id: format!("tn_{idx}_{}", safe_url.len()),
                        preview_url: safe_url.clone(),
                        url: safe_url,
                        title,
                        provider: "tenor".into(),
                    });
                    if out.len() >= limit {
                        break;
                    }
                }
            }
        }
        cursor = &rest[prefix.len()..];
    }
    out
}

pub async fn search_room_gifs(raw_query: &str, limit: usize) -> RoomGifSearchResponse {
    let clean_query = sanitize_plain_text(raw_query, 64);
    let capped_limit = limit.clamp(4, 16);
    let mapping = resolve_reaction_mapping(&clean_query);
    let cache_key = format!(
        "v2:{}:{}:{}",
        clean_query.to_ascii_lowercase(),
        mapping.otaku,
        capped_limit
    );

    if let Some(cached) = gif_search_cache().get(&cache_key).await {
        return RoomGifSearchResponse {
            ok: true,
            query: clean_query,
            category: mapping.otaku.to_string(),
            categories: ROOM_GIF_CATEGORIES,
            items: cached,
        };
    }

    // 1. Try Tenor API v2 if user configured WALUNA_TENOR_API_KEY
    let mut items = search_tenor_if_configured(&clean_query, capped_limit).await;

    // 2. Real free-text search on Tenor public search (works for "frieren", "gojo", "cat", etc. with ZERO API key!)
    if items.len() < capped_limit {
        let tenor_web = search_tenor_web_gifs(&clean_query, capped_limit).await;
        let mut seen: HashSet<String> = items.iter().map(|i| i.url.clone()).collect();
        for entry in tenor_web {
            if seen.insert(entry.url.clone()) {
                items.push(entry);
                if items.len() >= capped_limit {
                    break;
                }
            }
        }
    }

    // 3. Fallback / supplement with zero-key anime reaction GIFs (nekos.best + otakugifs)
    if items.len() < capped_limit {
        let (nb_items, og_items) = if clean_query.is_empty() {
            let (a, b, c) = tokio::join!(
                fetch_nekos_best("happy", 4, "Feliz"),
                fetch_nekos_best("laugh", 4, "Rindo"),
                fetch_otakugifs_batch("surprised", 4, "Surpreso"),
            );
            let mut mixed = a;
            mixed.extend(b);
            (mixed, c)
        } else {
            let nekos_fut = async {
                if let Some(cat) = mapping.nekos {
                    fetch_nekos_best(cat, 6, mapping.label).await
                } else {
                    Vec::new()
                }
            };
            let otaku_fut = fetch_otakugifs_batch(mapping.otaku, 4, mapping.label);
            tokio::join!(nekos_fut, otaku_fut)
        };

        let mut seen: HashSet<String> = items.iter().map(|i| i.url.clone()).collect();
        for entry in nb_items.into_iter().chain(og_items.into_iter()) {
            if seen.insert(entry.url.clone()) {
                items.push(entry);
                if items.len() >= capped_limit {
                    break;
                }
            }
        }
    }

    if !items.is_empty() {
        gif_search_cache().insert(cache_key, items.clone()).await;
    }

    RoomGifSearchResponse {
        ok: true,
        query: clean_query,
        category: mapping.otaku.to_string(),
        categories: ROOM_GIF_CATEGORIES,
        items,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strict_raster_sniffer_blocks_svg_html_and_executables() {
        assert_eq!(
            sniff_strict_raster_image(b"GIF89a\x01\x00\x01\x00\x80\x00\x00"),
            Some("image/gif")
        );
        assert_eq!(
            sniff_strict_raster_image(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"),
            Some("image/png")
        );
        assert_eq!(
            sniff_strict_raster_image(b"\xFF\xD8\xFF\xE0\x00\x10JFIF\x00\x01"),
            Some("image/jpeg")
        );
        assert_eq!(
            sniff_strict_raster_image(b"RIFF\x24\x00\x00\x00WEBPVP8 "),
            Some("image/webp")
        );

        // Must STRICTLY reject SVG, HTML, JS, PE exe, ELF binary, PowerShell
        assert!(sniff_strict_raster_image(b"<svg onload=alert(1)></svg>").is_none());
        assert!(sniff_strict_raster_image(b"<!DOCTYPE html><script>alert(1)</script>").is_none());
        assert!(sniff_strict_raster_image(b"MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00").is_none());
        assert!(sniff_strict_raster_image(b"\x7fELF\x02\x01\x01\x00\x00\x00\x00\x00").is_none());
        assert!(sniff_strict_raster_image(b"#!/bin/sh\nrm -rf /").is_none());
    }

    #[test]
    fn bilingual_gif_mapper_resolves_portuguese_and_english_terms() {
        assert_eq!(resolve_reaction_mapping("choro").otaku, "cry");
        assert_eq!(resolve_reaction_mapping("kkk").otaku, "laugh");
        assert_eq!(resolve_reaction_mapping("palmas").otaku, "clap");
        assert_eq!(resolve_reaction_mapping("surpreso").otaku, "surprised");
        assert_eq!(resolve_reaction_mapping("cafuné").otaku, "pat");
    }
}
