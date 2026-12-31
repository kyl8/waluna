use std::str::FromStr;

use base64::{engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD}, Engine};
use iroh::{EndpointAddr, PublicKey, SecretKey, Signature};
use iroh_gossip::TopicId;
use serde::{Deserialize, Serialize};
use url::Url;

use crate::infra::cosmetics::{NameStyleConfig, ProfileThemeConfig};
use crate::infra::image_cache::is_forbidden_image_ip;
use super::media::sniff_strict_raster_image;

pub const ROOM_URI_PREFIX: &str = "waluna://room/";
pub const MAX_WIRE_PACKET_BYTES: usize = 512 * 1024;
pub const MAX_INLINE_MEDIA_BYTES: usize = 320 * 1024;
pub const MAX_INLINE_MEDIA_B64_CHARS: usize = 440_000;
pub const MAX_TICKET_CHARS: usize = 4096;
pub const MAX_TICKET_PEERS: usize = 8;
pub const MAX_CHAT_CHARS: usize = 400;
pub const MAX_DISPLAY_NAME_CHARS: usize = 48;
pub const MAX_ANIME_TITLE_CHARS: usize = 160;
pub const MAX_SOURCE_NAME_CHARS: usize = 48;
pub const MAX_ID_CHARS: usize = 64;
pub const MAX_AVATAR_URL_CHARS: usize = 512;
pub const MAX_MEDIA_URL_CHARS: usize = 512;
pub const MAX_PEERS_PER_ROOM: usize = 32;
pub const MAX_CHAT_HISTORY: usize = 200;
pub const MAX_QUEUE_ITEMS: usize = 25;
pub const MAX_POLL_OPTIONS: usize = 4;
pub const MAX_POLL_QUESTION_CHARS: usize = 140;
pub const MAX_POLL_OPTION_CHARS: usize = 60;

pub const ALLOWED_REACTION_EMOJIS: &[&str] = &["👍", "❤️", "😂", "😮", "🔥", "😢", "👏", "✨"];
pub const ALLOWED_MASCOT_EMOTES: &[&str] = &[
    "sad",
    "confused",
    "sleepy",
    "uneasy",
    "distant",
    "closed-eyes",
];

/// Strict CDN host allowlist for P2P chat GIFs & images.
/// Prevents IP-grabbers, SSRF against LAN/localhost/metadata, and arbitrary untrusted origins.
pub const ALLOWED_ROOM_MEDIA_HOSTS: &[&str] = &[
    "cdn.otakugifs.xyz",
    "nekos.best",
    "media.tenor.com",
    "c.tenor.com",
    "media1.tenor.com",
    "media.giphy.com",
    "media0.giphy.com",
    "media1.giphy.com",
    "media2.giphy.com",
    "media3.giphy.com",
    "media4.giphy.com",
    "i.giphy.com",
    "static.klipy.com",
    "media.klipy.com",
    "i.imgur.com",
    "cdn.discordapp.com",
    "media.discordapp.net",
    "s4.anilist.co",
    "image.tmdb.org",
    "files.catbox.moe",
    "i.waifu.pics",
];

const ALLOWED_MEDIA_EXTENSIONS: &[&str] = &[".gif", ".webp", ".png", ".jpg", ".jpeg", ".avif"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RoomMediaKind {
    Gif,
    Image,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PlayerSyncStatus {
    Loading,
    Ready,
    Playing,
    Paused,
}

impl Default for PlayerSyncStatus {
    fn default() -> Self {
        Self::Ready
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChatReactionAction {
    Add,
    Remove,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ModerationAction {
    Kick,
    TransferHost,
    SetGuestControl,
    SetLocked,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FloatingReactionKind {
    Emoji,
    Emote,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomQueueItem {
    pub id: String,
    pub anilist_id: i32,
    pub episode_number: f64,
    pub anime_title: String,
    #[serde(default)]
    pub anime_poster: Option<String>,
    #[serde(default)]
    pub preferred_source_id: Option<String>,
    #[serde(default)]
    pub preferred_source_name: Option<String>,
    #[serde(default)]
    pub added_by_peer_id: String,
}

/// All WatchTogether room events exchanged over the `iroh-gossip` topic.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum RoomEvent {
    Presence {
        #[serde(rename = "displayName")]
        display_name: String,
        #[serde(rename = "avatarUrl")]
        avatar_url: Option<String>,
        #[serde(rename = "avatarDecorationUrl", default)]
        avatar_decoration_url: Option<String>,
        #[serde(rename = "avatarDecorationScale", default)]
        avatar_decoration_scale: Option<f32>,
        #[serde(rename = "nameplateUrl", default)]
        nameplate_url: Option<String>,
        #[serde(rename = "nameplatePaletteColor", default)]
        nameplate_palette_color: Option<String>,
        #[serde(rename = "profileTheme", default)]
        profile_theme: Option<ProfileThemeConfig>,
        #[serde(rename = "nameStyle", default)]
        name_style: Option<NameStyleConfig>,
        #[serde(rename = "accentColor")]
        accent_color: String,
        #[serde(rename = "isHost")]
        is_host: bool,
        #[serde(rename = "playerStatus")]
        player_status: PlayerSyncStatus,
        #[serde(rename = "positionSec")]
        position_sec: f64,
    },
    MediaChanged {
        #[serde(rename = "anilistId")]
        anilist_id: i32,
        #[serde(rename = "episodeNumber")]
        episode_number: f64,
        #[serde(rename = "animeTitle")]
        anime_title: String,
        #[serde(rename = "animePoster", default)]
        anime_poster: Option<String>,
        #[serde(rename = "preferredSourceId", default)]
        preferred_source_id: Option<String>,
        #[serde(rename = "preferredSourceName", default)]
        preferred_source_name: Option<String>,
        #[serde(rename = "preferredSourceRequiresAuth", default)]
        preferred_source_requires_auth: bool,
        #[serde(rename = "magnetHash", default)]
        magnet_hash: Option<String>,
    },
    PlaybackSync {
        #[serde(rename = "isPlaying")]
        is_playing: bool,
        #[serde(rename = "positionSec")]
        position_sec: f64,
        #[serde(rename = "playbackRate")]
        playback_rate: f64,
        #[serde(rename = "sentAtMs")]
        sent_at_ms: i64,
        seq: u64,
    },
    ChatMessage {
        id: String,
        text: String,
        #[serde(default)]
        emote: Option<String>,
        #[serde(rename = "mediaUrl", default)]
        media_url: Option<String>,
        #[serde(rename = "mediaKind", default)]
        media_kind: Option<RoomMediaKind>,
        #[serde(rename = "inlineMediaB64", default)]
        inline_media_b64: Option<String>,
        #[serde(rename = "replyToId", default)]
        reply_to_id: Option<String>,
        #[serde(rename = "sentAtMs")]
        sent_at_ms: i64,
    },
    ChatReaction {
        #[serde(rename = "messageId")]
        message_id: String,
        emoji: String,
        action: ChatReactionAction,
    },
    Typing {
        #[serde(rename = "isTyping")]
        is_typing: bool,
    },
    Moderation {
        action: ModerationAction,
        #[serde(rename = "targetPeerId", default)]
        target_peer_id: Option<String>,
        #[serde(rename = "allowGuestControl", default)]
        allow_guest_control: Option<bool>,
        #[serde(default)]
        locked: Option<bool>,
    },
    QueueUpdate {
        items: Vec<RoomQueueItem>,
    },
    PollCreate {
        id: String,
        question: String,
        options: Vec<String>,
        #[serde(rename = "sentAtMs")]
        sent_at_ms: i64,
    },
    PollVote {
        #[serde(rename = "pollId")]
        poll_id: String,
        #[serde(rename = "optionIndex")]
        option_index: u8,
    },
    PollClose {
        #[serde(rename = "pollId")]
        poll_id: String,
    },
    FloatingReaction {
        kind: FloatingReactionKind,
        value: String,
    },
}

/// Cryptographically signed wire envelope transported over `iroh-gossip`.
/// Signature binds `(room_id, nonce, payload_json)` to `from_peer_id`'s Ed25519 `PublicKey`,
/// preventing any peer from spoofing the Host or another participant even through gossip relays.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SignedWirePacket {
    pub v: u8,
    pub room_id: String,
    pub from: String,
    pub nonce: [u8; 16],
    pub payload: String,
    pub sig: String,
}

impl SignedWirePacket {
    fn signing_bytes(room_id: &str, nonce: &[u8; 16], payload: &str) -> Vec<u8> {
        let mut buf = Vec::with_capacity(room_id.len() + 16 + payload.len() + 16);
        buf.extend_from_slice(b"waluna-room-v1:");
        buf.extend_from_slice(room_id.as_bytes());
        buf.push(0);
        buf.extend_from_slice(nonce);
        buf.push(0);
        buf.extend_from_slice(payload.as_bytes());
        buf
    }

    pub fn sign_and_encode(
        secret_key: &SecretKey,
        room_id: &str,
        event: &RoomEvent,
    ) -> Result<Vec<u8>, String> {
        let payload = serde_json::to_string(event)
            .map_err(|e| format!("failed to serialize room event: {e}"))?;
        let nonce: [u8; 16] = rand::random();
        let to_sign = Self::signing_bytes(room_id, &nonce, &payload);
        let signature = secret_key.sign(&to_sign);
        let packet = Self {
            v: 1,
            room_id: room_id.to_string(),
            from: secret_key.public().to_string(),
            nonce,
            payload,
            sig: hex::encode(signature.to_bytes()),
        };
        let bytes = serde_json::to_vec(&packet)
            .map_err(|e| format!("failed to serialize wire packet: {e}"))?;
        if bytes.len() > MAX_WIRE_PACKET_BYTES {
            return Err("room packet exceeds safety size limit".into());
        }
        Ok(bytes)
    }

    pub fn verify_and_decode(
        expected_room_id: &str,
        raw_bytes: &[u8],
    ) -> Result<(String, RoomEvent), String> {
        if raw_bytes.is_empty() || raw_bytes.len() > MAX_WIRE_PACKET_BYTES {
            return Err("wire packet outside allowed size bounds".into());
        }
        let packet: Self =
            serde_json::from_slice(raw_bytes).map_err(|_| "malformed room wire packet")?;
        if packet.v != 1 || packet.room_id != expected_room_id {
            return Err("room packet version or room_id mismatch".into());
        }
        let public_key = PublicKey::from_str(packet.from.trim())
            .map_err(|_| "invalid sender iroh public key")?;
        let sig_vec = hex::decode(packet.sig.trim()).map_err(|_| "invalid signature hex")?;
        let sig_arr: [u8; Signature::LENGTH] = sig_vec
            .try_into()
            .map_err(|_| "invalid signature length")?;
        let signature = Signature::from_bytes(&sig_arr);
        let to_verify = Self::signing_bytes(&packet.room_id, &packet.nonce, &packet.payload);
        public_key
            .verify(&to_verify, &signature)
            .map_err(|_| "cryptographic signature verification failed")?;

        let event: RoomEvent =
            serde_json::from_str(&packet.payload).map_err(|_| "malformed room event JSON")?;
        Ok((public_key.to_string(), event))
    }
}

/// Serializable room invite ticket embedded in `waluna://room/<ticket>`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomTicket {
    pub v: u8,
    pub room_id: String,
    pub topic_hex: String,
    pub host_peer_id: String,
    pub peers: Vec<EndpointAddr>,
}

impl RoomTicket {
    pub fn new(
        room_id: String,
        topic: TopicId,
        host_peer_id: String,
        peers: Vec<EndpointAddr>,
    ) -> Self {
        Self {
            v: 1,
            room_id,
            topic_hex: hex::encode(topic.as_bytes()),
            host_peer_id,
            peers: peers.into_iter().take(MAX_TICKET_PEERS).collect(),
        }
    }

    pub fn topic_id(&self) -> Result<TopicId, String> {
        let bytes = hex::decode(&self.topic_hex).map_err(|_| "invalid topic hex")?;
        let arr: [u8; 32] = bytes.try_into().map_err(|_| "invalid topic length")?;
        Ok(TopicId::from_bytes(arr))
    }

    pub fn encode(&self) -> Result<String, String> {
        let json = serde_json::to_vec(self).map_err(|e| format!("ticket encode failed: {e}"))?;
        let encoded = URL_SAFE_NO_PAD.encode(json);
        if encoded.len() > MAX_TICKET_CHARS {
            return Err("encoded ticket exceeds maximum allowed length".into());
        }
        Ok(encoded)
    }

    pub fn encode_invite_uri(&self) -> Result<String, String> {
        Ok(format!("{ROOM_URI_PREFIX}{}", self.encode()?))
    }

    pub fn parse(input: &str) -> Result<Self, String> {
        let trimmed = input.trim();
        let raw_b64 = trimmed
            .strip_prefix(ROOM_URI_PREFIX)
            .or_else(|| trimmed.strip_prefix("WALUNA://room/"))
            .unwrap_or(trimmed)
            .trim();

        if raw_b64.is_empty() || raw_b64.len() > MAX_TICKET_CHARS {
            return Err("invalid room ticket length".into());
        }
        if !raw_b64
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        {
            return Err("invalid characters in room ticket".into());
        }

        let bytes = URL_SAFE_NO_PAD
            .decode(raw_b64)
            .map_err(|_| "invalid base64url room ticket")?;
        let ticket: Self =
            serde_json::from_slice(&bytes).map_err(|_| "malformed room ticket JSON")?;

        if ticket.v != 1 {
            return Err("unsupported room ticket version".into());
        }
        sanitize_identifier(&ticket.room_id, 64).ok_or("invalid room_id in ticket")?;
        ticket.topic_id()?;
        PublicKey::from_str(&ticket.host_peer_id).map_err(|_| "invalid host_peer_id in ticket")?;
        if ticket.peers.is_empty() || ticket.peers.len() > MAX_TICKET_PEERS {
            return Err("room ticket must contain 1..=8 bootstrap peers".into());
        }
        Ok(ticket)
    }
}

/// Strictly sanitizes untrusted plain text coming from P2P peers or HTTP clients:
/// - strips control chars, zero-width/bidi override spoofing chars, and HTML angle brackets (`<`, `>`)
/// - collapses newlines/tabs into single spaces
/// - truncates cleanly to `max_chars` Unicode scalar values.
pub fn sanitize_plain_text(raw: &str, max_chars: usize) -> String {
    let mut out = String::with_capacity(raw.len().min(max_chars * 2));
    let mut count = 0usize;
    let mut last_was_space = false;

    for ch in raw.chars() {
        if is_forbidden_text_char(ch) {
            continue;
        }
        if ch == '<' || ch == '>' {
            continue;
        }
        let normalized = if ch.is_whitespace() { ' ' } else { ch };
        if normalized == ' ' {
            if out.is_empty() || last_was_space {
                continue;
            }
            last_was_space = true;
        } else {
            last_was_space = false;
        }
        if count >= max_chars {
            break;
        }
        out.push(normalized);
        count += 1;
    }

    while out.ends_with(' ') {
        out.pop();
    }
    out
}

fn is_forbidden_text_char(ch: char) -> bool {
    let code = ch as u32;
    // C0 & C1 control characters (except whitespace normalized above)
    if (code <= 0x1F && !matches!(ch, '\n' | '\r' | '\t'))
        || (0x7F..=0x9F).contains(&code)
        // Bidi override & isolate spoofing characters + BOM
        || (0x202A..=0x202E).contains(&code)
        || (0x2066..=0x2069).contains(&code)
        || matches!(code, 0x200E | 0x200F | 0xFEFF)
    {
        return true;
    }
    false
}

/// Validates a strict ASCII identifier (`[a-zA-Z0-9._-]`) up to `max_len`.
pub fn sanitize_identifier(raw: &str, max_len: usize) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > max_len {
        return None;
    }
    if trimmed
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
    {
        Some(trimmed.to_string())
    } else {
        None
    }
}

/// Validates strict 40-char hex (SHA-1) or 32-char base32 torrent infohash ONLY.
/// Never allows arbitrary magnet URIs, tracker URLs, or shell arguments.
pub fn sanitize_magnet_hash(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.len() == 40 && trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Some(trimmed.to_ascii_lowercase());
    }
    if trimmed.len() == 32
        && trimmed
            .bytes()
            .all(|b| matches!(b, b'A'..=b'Z' | b'a'..=b'z' | b'2'..=b'7'))
    {
        return Some(trimmed.to_ascii_uppercase());
    }
    None
}

/// Validates `#RRGGBB` hex accent color strictly; falls back to monochrome zinc `#e4e4e7`.
pub fn sanitize_accent_color(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.len() == 7
        && trimmed.starts_with('#')
        && trimmed.as_bytes()[1..].iter().all(|b| b.is_ascii_hexdigit())
    {
        trimmed.to_string()
    } else {
        "#e4e4e7".to_string()
    }
}

/// Strictly validates avatar URLs from P2P peers:
/// - Allows `waluna://avatar/<safe-path>` (no `..`, no control chars)
/// - Allows public `https://...` URLs (blocks `http:`, `javascript:`, `data:`, `file:`, credentials, localhost, private/link-local IPs).
pub fn sanitize_avatar_url(raw: Option<&str>) -> Option<String> {
    let value = raw?.trim();
    if value.is_empty() || value.len() > MAX_AVATAR_URL_CHARS {
        return None;
    }
    if value.chars().any(is_forbidden_text_char) {
        return None;
    }

    if let Some(rest) = value.strip_prefix("waluna://avatar/") {
        if rest.is_empty()
            || rest.len() > 160
            || rest.contains("..")
            || rest.contains("//")
            || rest.starts_with('/')
            || !rest
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'/'))
        {
            return None;
        }
        return Some(format!("waluna://avatar/{rest}"));
    }

    let url = Url::parse(value).ok()?;
    if url.scheme() != "https" {
        return None;
    }
    if !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    let host = url.host_str()?;
    let lower = host
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_ascii_lowercase();
    if lower == "localhost" || lower.ends_with(".localhost") || lower.ends_with(".local") {
        return None;
    }
    if let Ok(ip) = lower.parse::<std::net::IpAddr>() {
        if is_forbidden_image_ip(ip) {
            return None;
        }
    }
    Some(url.to_string())
}

/// Validates an avatar decoration URL shared in WatchTogether presence.
/// Allows either a local `/api/v1/cosmetics/...` path or a public HTTPS URL (no private IPs/credentials/XSS chars).
pub fn sanitize_decoration_url(raw: Option<&str>) -> Option<String> {
    let value = raw?.trim();
    if value.is_empty() || value.len() > MAX_AVATAR_URL_CHARS {
        return None;
    }
    if value.chars().any(|ch| {
        is_forbidden_text_char(ch)
            || ch.is_whitespace()
            || matches!(ch, '<' | '>' | '"' | '\'' | '\\' | '`')
    }) {
        return None;
    }
    if value.starts_with("/api/v1/cosmetics/assets/") || value.starts_with("/api/v1/cosmetics/custom/") {
        if value.contains("..") {
            return None;
        }
        return Some(value.to_string());
    }
    sanitize_avatar_url(Some(value))
}

pub fn sanitize_decoration_scale(raw: Option<f32>) -> Option<f32> {
    let v = raw?;
    if v.is_finite() && v > 0.0 {
        Some(v.clamp(1.0, 1.5))
    } else {
        None
    }
}

pub fn sanitize_optional_hex_color(raw: Option<&str>) -> Option<String> {
    let value = raw?.trim();
    if value.len() == 7
        && value.starts_with('#')
        && value[1..].bytes().all(|b| b.is_ascii_hexdigit())
    {
        Some(value.to_ascii_lowercase())
    } else {
        None
    }
}

/// Strictly validates chat GIF/Image URLs received from P2P peers or HTTP clients:
/// - `https://` ONLY (blocks `http:`, `javascript:`, `data:`, `blob:`, `file:`, `tauri:`, SMB/UNC)
/// - No credentials (`user:pass@`), no non-443 ports, no control/bidi/HTML/backslash/whitespace chars
/// - Strict host allowlist (`ALLOWED_ROOM_MEDIA_HOSTS`) — blocks IP grabbers, localhost & LAN SSRF
/// - Strict raster extension allowlist (`.gif`, `.webp`, `.png`, `.jpg`, `.jpeg`, `.avif`) — blocks `.svg`, `.html`, `.js`, `.exe`, etc.
/// - Rejects path traversal (`..`, `%2e`, `%2f`, `%5c`, `%00`)
pub fn sanitize_room_media_url(raw: &str) -> Option<(String, RoomMediaKind)> {
    let value = raw.trim();
    if value.is_empty() || value.len() > MAX_MEDIA_URL_CHARS {
        return None;
    }
    if value.chars().any(|ch| {
        is_forbidden_text_char(ch)
            || ch.is_whitespace()
            || matches!(ch, '<' | '>' | '"' | '\'' | '\\' | '`')
    }) {
        return None;
    }
    let raw_lower = value.to_ascii_lowercase();
    if raw_lower.contains("..")
        || raw_lower.contains("%2e")
        || raw_lower.contains("%2f")
        || raw_lower.contains("%5c")
        || raw_lower.contains("%00")
    {
        return None;
    }

    let url = Url::parse(value).ok()?;
    if url.scheme() != "https" {
        return None;
    }
    if !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    if let Some(port) = url.port() {
        if port != 443 {
            return None;
        }
    }
    let host = url.host_str()?.to_ascii_lowercase();
    if !ALLOWED_ROOM_MEDIA_HOSTS.contains(&host.as_str()) {
        return None;
    }

    let path = url.path();
    let lower_path = path.to_ascii_lowercase();
    if lower_path.contains("..")
        || lower_path.contains("%2e")
        || lower_path.contains("%2f")
        || lower_path.contains("%5c")
        || lower_path.contains("%00")
    {
        return None;
    }
    let ext = ALLOWED_MEDIA_EXTENSIONS
        .iter()
        .copied()
        .find(|e| lower_path.ends_with(e))?;

    let is_gif_host = matches!(
        host.as_str(),
        "cdn.otakugifs.xyz"
            | "nekos.best"
            | "media.tenor.com"
            | "c.tenor.com"
            | "media1.tenor.com"
            | "media.giphy.com"
            | "media0.giphy.com"
            | "media1.giphy.com"
            | "media2.giphy.com"
            | "media3.giphy.com"
            | "media4.giphy.com"
            | "i.giphy.com"
            | "static.klipy.com"
            | "media.klipy.com"
    );
    let kind = if ext == ".gif" || (ext == ".webp" && is_gif_host) {
        RoomMediaKind::Gif
    } else {
        RoomMediaKind::Image
    };
    Some((url.to_string(), kind))
}

/// Strictly validates base64-encoded inline image/GIF bytes from local upload or P2P peer:
/// - Rejects oversized payloads (> 320 KiB decoded)
/// - Decodes strict standard base64 (never accepts `data:` URI prefixes or HTML)
/// - Verifies real raster image magic bytes (GIF, PNG, JPEG, WebP, AVIF) — blocks SVG, HTML, JS, EXE, ELF!
pub fn decode_and_verify_inline_media(
    raw_b64: &str,
) -> Result<(Vec<u8>, &'static str, RoomMediaKind), &'static str> {
    let trimmed = raw_b64.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_INLINE_MEDIA_B64_CHARS {
        return Err("imagem excede o limite de tamanho permitido (320 KB)");
    }
    if trimmed.contains(':') || trimmed.contains('<') || trimmed.contains('>') {
        return Err("formato base64 inválido");
    }
    let bytes = STANDARD
        .decode(trimmed)
        .map_err(|_| "base64 de imagem malformado")?;
    if bytes.is_empty() || bytes.len() > MAX_INLINE_MEDIA_BYTES {
        return Err("imagem excede 320 KB");
    }
    let mime = sniff_strict_raster_image(&bytes)
        .ok_or("assinatura de arquivo inválida (apenas PNG, JPEG, WebP, GIF ou AVIF)")?;
    let kind = if mime == "image/gif" {
        RoomMediaKind::Gif
    } else {
        RoomMediaKind::Image
    };
    Ok((bytes, mime, kind))
}

pub fn sanitize_reaction_emoji(raw: &str) -> Option<&'static str> {
    let trimmed = raw.trim();
    ALLOWED_REACTION_EMOJIS
        .iter()
        .copied()
        .find(|&allowed| allowed == trimmed)
}

/// Validates mascot sticker/emote IDs against a strict static allowlist (zero path traversal).
pub fn sanitize_mascot_emote(raw: &str) -> Option<&'static str> {
    let trimmed = raw.trim().to_ascii_lowercase();
    ALLOWED_MASCOT_EMOTES
        .iter()
        .copied()
        .find(|&allowed| allowed == trimmed)
}

pub fn sanitize_floating_reaction(
    kind: FloatingReactionKind,
    value: &str,
) -> Option<&'static str> {
    match kind {
        FloatingReactionKind::Emoji => sanitize_reaction_emoji(value),
        FloatingReactionKind::Emote => sanitize_mascot_emote(value),
    }
}

pub fn sanitize_queue_item(item: &RoomQueueItem, fallback_peer_id: &str) -> Option<RoomQueueItem> {
    if item.anilist_id <= 0 || item.anilist_id > 10_000_000 {
        return None;
    }
    if !item.episode_number.is_finite()
        || item.episode_number < 0.0
        || item.episode_number > 10_000.0
    {
        return None;
    }
    let id = sanitize_identifier(&item.id, MAX_ID_CHARS)?;
    let title = sanitize_plain_text(&item.anime_title, MAX_ANIME_TITLE_CHARS);
    let final_title = if title.is_empty() {
        format!("Anime #{}", item.anilist_id)
    } else {
        title
    };
    let poster = sanitize_avatar_url(item.anime_poster.as_deref());
    let preferred_source_id = item
        .preferred_source_id
        .as_deref()
        .and_then(|s| sanitize_identifier(s, MAX_ID_CHARS));
    let preferred_source_name = item
        .preferred_source_name
        .as_deref()
        .map(|s| sanitize_plain_text(s, MAX_SOURCE_NAME_CHARS))
        .filter(|s| !s.is_empty());
    let added_by = sanitize_identifier(&item.added_by_peer_id, 128)
        .unwrap_or_else(|| fallback_peer_id.to_string());
    Some(RoomQueueItem {
        id,
        anilist_id: item.anilist_id,
        episode_number: item.episode_number,
        anime_title: final_title,
        anime_poster: poster,
        preferred_source_id,
        preferred_source_name,
        added_by_peer_id: added_by,
    })
}

pub fn sanitize_position_sec(pos: f64) -> f64 {
    if pos.is_finite() {
        pos.clamp(0.0, 86_400.0)
    } else {
        0.0
    }
}

pub fn sanitize_playback_rate(rate: f64) -> f64 {
    if rate.is_finite() {
        rate.clamp(0.25, 4.0)
    } else {
        1.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_chat_text_and_enforces_400_char_limit() {
        let dirty = "<script>alert('xss')</script> Olá\u{202E} mundo\x00\x07!";
        let clean = sanitize_plain_text(dirty, MAX_CHAT_CHARS);
        assert!(!clean.contains('<'));
        assert!(!clean.contains('>'));
        assert!(!clean.contains('\0'));
        assert!(!clean.contains('\u{202E}'));
        assert!(clean.contains("Olá mundo!"));

        let long = "a".repeat(550);
        let truncated = sanitize_plain_text(&long, MAX_CHAT_CHARS);
        assert_eq!(truncated.chars().count(), MAX_CHAT_CHARS);
    }

    #[test]
    fn avatar_url_blocks_unsafe_schemes_and_private_hosts() {
        assert!(sanitize_avatar_url(Some("javascript:alert(1)")).is_none());
        assert!(sanitize_avatar_url(Some("data:text/html,<script>1</script>")).is_none());
        assert!(sanitize_avatar_url(Some("file:///C:/Windows/System32/cmd.exe")).is_none());
        assert!(sanitize_avatar_url(Some("http://cdn.example.com/a.png")).is_none());
        assert!(sanitize_avatar_url(Some("https://127.0.0.1/a.png")).is_none());
        assert!(sanitize_avatar_url(Some("https://localhost/a.png")).is_none());
        assert!(sanitize_avatar_url(Some("waluna://avatar/../../etc/passwd")).is_none());

        assert_eq!(
            sanitize_avatar_url(Some("waluna://avatar/cr/gojo.webp")),
            Some("waluna://avatar/cr/gojo.webp".to_string())
        );
        assert_eq!(
            sanitize_avatar_url(Some("https://cdn.example.com/avatar.webp")),
            Some("https://cdn.example.com/avatar.webp".to_string())
        );
    }

    #[test]
    fn magnet_hash_rejects_arbitrary_uris_and_shell_injection() {
        assert!(sanitize_magnet_hash("magnet:?xt=urn:btih:abc&tr=http://evil;rm -rf /").is_none());
        assert!(sanitize_magnet_hash("not-a-hash").is_none());
        assert_eq!(
            sanitize_magnet_hash("0123456789abcdef0123456789ABCDEF01234567"),
            Some("0123456789abcdef0123456789abcdef01234567".to_string())
        );
    }

    #[test]
    fn ticket_roundtrip_and_uri_parsing() {
        let secret = SecretKey::generate();
        let peer_id = secret.public();
        let addr = EndpointAddr::new(peer_id);
        let topic = TopicId::from_bytes([7u8; 32]);
        let ticket = RoomTicket::new(
            "room_abc123".to_string(),
            topic,
            peer_id.to_string(),
            vec![addr],
        );

        let uri = ticket.encode_invite_uri().unwrap();
        assert!(uri.starts_with(ROOM_URI_PREFIX));

        let parsed = RoomTicket::parse(&uri).unwrap();
        assert_eq!(parsed.room_id, "room_abc123");
        assert_eq!(parsed.host_peer_id, peer_id.to_string());
        assert_eq!(parsed.topic_id().unwrap(), topic);

        // Raw ticket without scheme also parses cleanly
        let raw = uri.strip_prefix(ROOM_URI_PREFIX).unwrap();
        assert_eq!(RoomTicket::parse(raw).unwrap().room_id, "room_abc123");

        // Malicious inputs rejected
        assert!(RoomTicket::parse("waluna://room/../../../etc/passwd").is_err());
        assert!(RoomTicket::parse("waluna://room/<script>alert(1)</script>").is_err());
    }

    #[test]
    fn signed_wire_packet_rejects_tampering() {
        let host = SecretKey::generate();
        let event = RoomEvent::ChatMessage {
            id: "msg1".into(),
            text: "hello".into(),
            emote: None,
            media_url: None,
            media_kind: None,
            inline_media_b64: None,
            reply_to_id: None,
            sent_at_ms: 123456,
        };
        let bytes = SignedWirePacket::sign_and_encode(&host, "room_1", &event).unwrap();
        let (from, decoded) = SignedWirePacket::verify_and_decode("room_1", &bytes).unwrap();
        assert_eq!(from, host.public().to_string());
        assert!(matches!(decoded, RoomEvent::ChatMessage { .. }));

        // Tampering with room_id or bytes fails verification
        assert!(SignedWirePacket::verify_and_decode("room_other", &bytes).is_err());
        let mut tampered = bytes.clone();
        if let Some(pos) = tampered.windows(5).position(|w| w == b"hello") {
            tampered[pos] = b'X';
        }
        assert!(SignedWirePacket::verify_and_decode("room_1", &tampered).is_err());
    }

    #[test]
    fn mascot_emote_sanitizer_rejects_traversal_and_unknown_values() {
        assert_eq!(sanitize_mascot_emote("confused"), Some("confused"));
        assert_eq!(sanitize_mascot_emote("CLOSED-EYES"), Some("closed-eyes"));
        assert!(sanitize_mascot_emote("../../etc/passwd").is_none());
        assert!(sanitize_mascot_emote("https://evil.com/x.png").is_none());
        assert!(sanitize_mascot_emote("unknown").is_none());
    }

    #[test]
    fn room_media_url_sanitizer_blocks_rce_ssrf_svg_and_ip_grabbers() {
        // Must block dangerous schemes, SVG, HTML, executables, private hosts, and untrusted domains
        assert!(sanitize_room_media_url("javascript:alert(1)").is_none());
        assert!(sanitize_room_media_url("file:///C:/Windows/calc.exe").is_none());
        assert!(sanitize_room_media_url("data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7").is_none());
        assert!(sanitize_room_media_url("http://media.tenor.com/abc/x.gif").is_none());
        assert!(sanitize_room_media_url("https://127.0.0.1/evil.gif").is_none());
        assert!(sanitize_room_media_url("https://192.168.1.1/router.png").is_none());
        assert!(sanitize_room_media_url("https://evil-ip-grabber.com/pixel.gif").is_none());
        assert!(sanitize_room_media_url("https://i.imgur.com/xss.svg").is_none());
        assert!(sanitize_room_media_url("https://i.imgur.com/page.html").is_none());
        assert!(sanitize_room_media_url("https://i.imgur.com/payload.exe").is_none());
        assert!(sanitize_room_media_url("https://i.imgur.com/../../etc/passwd.png").is_none());
        assert!(sanitize_room_media_url("https://user:pass@i.imgur.com/a.png").is_none());
        assert!(sanitize_room_media_url("https://i.imgur.com:8443/a.png").is_none());

        // Must accept verified CDN raster/GIF URLs
        assert_eq!(
            sanitize_room_media_url("https://cdn.otakugifs.xyz/gifs/hug/d7e51440.gif"),
            Some((
                "https://cdn.otakugifs.xyz/gifs/hug/d7e51440.gif".to_string(),
                RoomMediaKind::Gif
            ))
        );
        assert_eq!(
            sanitize_room_media_url("https://media.tenor.com/xyz/happy.gif"),
            Some((
                "https://media.tenor.com/xyz/happy.gif".to_string(),
                RoomMediaKind::Gif
            ))
        );
        assert_eq!(
            sanitize_room_media_url("https://i.imgur.com/sample123.png"),
            Some((
                "https://i.imgur.com/sample123.png".to_string(),
                RoomMediaKind::Image
            ))
        );
        assert_eq!(
            sanitize_room_media_url("https://cdn.discordapp.com/attachments/1/2/frame.webp?ex=1"),
            Some((
                "https://cdn.discordapp.com/attachments/1/2/frame.webp?ex=1".to_string(),
                RoomMediaKind::Image
            ))
        );
    }
}
