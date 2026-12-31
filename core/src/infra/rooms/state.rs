use std::collections::{HashMap, HashSet, VecDeque};
use std::time::{Duration, Instant};

use chrono::Utc;
use serde::{Deserialize, Serialize};

use crate::infra::cosmetics::{
    sanitize_name_style, sanitize_profile_theme, NameStyleConfig, ProfileThemeConfig,
};

use super::protocol::{
    decode_and_verify_inline_media, sanitize_accent_color, sanitize_avatar_url,
    sanitize_decoration_scale, sanitize_decoration_url, sanitize_floating_reaction,
    sanitize_identifier, sanitize_magnet_hash, sanitize_mascot_emote, sanitize_optional_hex_color,
    sanitize_plain_text, sanitize_playback_rate, sanitize_position_sec, sanitize_queue_item,
    sanitize_reaction_emoji, sanitize_room_media_url, ChatReactionAction, FloatingReactionKind,
    ModerationAction, PlayerSyncStatus, RoomEvent, RoomMediaKind, RoomQueueItem,
    MAX_ANIME_TITLE_CHARS, MAX_CHAT_CHARS, MAX_CHAT_HISTORY, MAX_DISPLAY_NAME_CHARS, MAX_ID_CHARS,
    MAX_PEERS_PER_ROOM, MAX_POLL_OPTIONS, MAX_POLL_OPTION_CHARS, MAX_POLL_QUESTION_CHARS,
    MAX_QUEUE_ITEMS, MAX_SOURCE_NAME_CHARS,
};

const MAX_CHAT_MSGS_PER_SEC: usize = 2;
const MAX_EVENTS_PER_SEC: usize = 12;
const MAX_INLINE_MEDIA_ITEMS_IN_RAM: usize = 32;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomPeer {
    pub peer_id: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar_decoration_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub avatar_decoration_scale: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nameplate_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nameplate_palette_color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile_theme: Option<ProfileThemeConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name_style: Option<NameStyleConfig>,
    pub accent_color: String,
    pub is_host: bool,
    pub player_status: PlayerSyncStatus,
    pub position_sec: f64,
    pub is_typing: bool,
    pub last_seen_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomMediaState {
    pub anilist_id: i32,
    pub episode_number: f64,
    pub anime_title: String,
    pub anime_poster: Option<String>,
    pub preferred_source_id: Option<String>,
    pub preferred_source_name: Option<String>,
    pub preferred_source_requires_auth: bool,
    pub magnet_hash: Option<String>,
    pub updated_by_peer_id: String,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomPlaybackState {
    pub is_playing: bool,
    pub position_sec: f64,
    pub playback_rate: f64,
    pub sent_at_ms: i64,
    pub seq: u64,
    pub sender_peer_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredChatMessage {
    pub id: String,
    pub sender_peer_id: String,
    pub sender_name: String,
    pub sender_avatar: Option<String>,
    pub sender_accent: String,
    pub text: String,
    #[serde(default)]
    pub emote: Option<String>,
    #[serde(default)]
    pub media_url: Option<String>,
    #[serde(default)]
    pub media_kind: Option<RoomMediaKind>,
    #[serde(default)]
    pub inline_media_id: Option<String>,
    pub reply_to_id: Option<String>,
    pub sent_at_ms: i64,
    pub system: bool,
    pub reactions: HashMap<String, Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomPollState {
    pub id: String,
    pub question: String,
    pub options: Vec<String>,
    /// Map of `peer_id -> option_index` (1 vote per peer, toggleable/changeable).
    pub votes: HashMap<String, usize>,
    pub created_by_peer_id: String,
    pub created_by_name: String,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomSnapshot {
    pub room_id: String,
    pub ticket: String,
    pub invite_uri: String,
    pub local_peer_id: String,
    pub host_peer_id: String,
    pub is_host: bool,
    pub allow_guest_control: bool,
    pub locked: bool,
    pub peers: Vec<RoomPeer>,
    pub media: Option<RoomMediaState>,
    pub playback: Option<RoomPlaybackState>,
    pub messages: Vec<StoredChatMessage>,
    pub queue: Vec<RoomQueueItem>,
    pub active_poll: Option<RoomPollState>,
}

#[derive(Debug, Default)]
struct PeerRateBucket {
    event_times: VecDeque<Instant>,
    chat_times: VecDeque<Instant>,
}

impl PeerRateBucket {
    fn check_and_record(&mut self, now: Instant, is_chat: bool) -> bool {
        let window = Duration::from_secs(1);
        while self
            .event_times
            .front()
            .is_some_and(|t| now.saturating_duration_since(*t) >= window)
        {
            self.event_times.pop_front();
        }
        if self.event_times.len() >= MAX_EVENTS_PER_SEC {
            return false;
        }
        if is_chat {
            while self
                .chat_times
                .front()
                .is_some_and(|t| now.saturating_duration_since(*t) >= window)
            {
                self.chat_times.pop_front();
            }
            if self.chat_times.len() >= MAX_CHAT_MSGS_PER_SEC {
                return false;
            }
            self.chat_times.push_back(now);
        }
        self.event_times.push_back(now);
        true
    }
}

#[derive(Debug, Clone)]
pub enum AppliedEffect {
    PeerUpdated(RoomPeer, bool /* is_new_join */),
    MediaChanged(RoomMediaState, StoredChatMessage),
    PlaybackSync(RoomPlaybackState, Option<StoredChatMessage>),
    ChatMessage(StoredChatMessage),
    ChatReaction {
        message_id: String,
        emoji: String,
        peer_id: String,
        action: ChatReactionAction,
        reactions: HashMap<String, Vec<String>>,
    },
    Typing {
        peer_id: String,
        display_name: String,
        is_typing: bool,
    },
    PeerKicked {
        target_peer_id: String,
        local_was_kicked: bool,
        system_msg: StoredChatMessage,
    },
    HostTransferred {
        new_host_peer_id: String,
        system_msg: StoredChatMessage,
    },
    GuestControlChanged {
        allow_guest_control: bool,
        system_msg: StoredChatMessage,
    },
    RoomLockedChanged {
        locked: bool,
        system_msg: StoredChatMessage,
    },
    QueueUpdated {
        items: Vec<RoomQueueItem>,
    },
    PollUpdated {
        poll: Option<RoomPollState>,
        system_msg: Option<StoredChatMessage>,
    },
    FloatingReaction {
        peer_id: String,
        display_name: String,
        accent_color: String,
        kind: FloatingReactionKind,
        value: String,
    },
}

/// 100% in-memory WatchTogether room state machine (zero SQLite persistence).
/// Strictly enforces cryptographic Host authority, per-peer rate limits, kicked-peer drops,
/// and complete input sanitization.
pub struct RoomStateMachine {
    pub room_id: String,
    pub ticket: String,
    pub invite_uri: String,
    pub local_peer_id: String,
    pub host_peer_id: String,
    pub allow_guest_control: bool,
    pub locked: bool,
    pub peers: HashMap<String, RoomPeer>,
    pub kicked_peers: HashSet<String>,
    pub messages: VecDeque<StoredChatMessage>,
    pub media: Option<RoomMediaState>,
    pub playback: Option<RoomPlaybackState>,
    pub queue: Vec<RoomQueueItem>,
    pub active_poll: Option<RoomPollState>,
    /// Ephemeral RAM-only store for P2P inline uploaded images (never written to disk).
    inline_media_store: HashMap<String, (Vec<u8>, &'static str)>,
    inline_media_order: VecDeque<String>,
    rate_limits: HashMap<String, PeerRateBucket>,
    last_seq: HashMap<String, u64>,
    local_seq: u64,
}

impl RoomStateMachine {
    pub fn new(
        room_id: String,
        ticket: String,
        invite_uri: String,
        local_peer: RoomPeer,
        host_peer_id: String,
    ) -> Self {
        let local_peer_id = local_peer.peer_id.clone();
        let mut peers = HashMap::new();
        peers.insert(local_peer_id.clone(), local_peer);
        Self {
            room_id,
            ticket,
            invite_uri,
            local_peer_id,
            host_peer_id,
            allow_guest_control: false,
            locked: false,
            peers,
            kicked_peers: HashSet::new(),
            messages: VecDeque::with_capacity(MAX_CHAT_HISTORY),
            media: None,
            playback: None,
            queue: Vec::new(),
            active_poll: None,
            inline_media_store: HashMap::new(),
            inline_media_order: VecDeque::with_capacity(MAX_INLINE_MEDIA_ITEMS_IN_RAM),
            rate_limits: HashMap::new(),
            last_seq: HashMap::new(),
            local_seq: 0,
        }
    }

    pub fn next_seq(&mut self) -> u64 {
        self.local_seq = self.local_seq.saturating_add(1);
        self.local_seq
    }

    pub fn is_local_host(&self) -> bool {
        self.local_peer_id == self.host_peer_id
    }

    pub fn can_peer_control_playback(&self, peer_id: &str) -> bool {
        peer_id == self.host_peer_id || self.allow_guest_control
    }

    pub fn snapshot(&self) -> RoomSnapshot {
        let mut peers: Vec<RoomPeer> = self.peers.values().cloned().collect();
        peers.sort_by(|a, b| {
            b.is_host
                .cmp(&a.is_host)
                .then_with(|| a.display_name.cmp(&b.display_name))
        });
        RoomSnapshot {
            room_id: self.room_id.clone(),
            ticket: self.ticket.clone(),
            invite_uri: self.invite_uri.clone(),
            local_peer_id: self.local_peer_id.clone(),
            host_peer_id: self.host_peer_id.clone(),
            is_host: self.is_local_host(),
            allow_guest_control: self.allow_guest_control,
            locked: self.locked,
            peers,
            media: self.media.clone(),
            playback: self.playback.clone(),
            messages: self.messages.iter().cloned().collect(),
            queue: self.queue.clone(),
            active_poll: self.active_poll.clone(),
        }
    }

    pub fn get_inline_media(&self, id: &str) -> Option<(Vec<u8>, &'static str)> {
        let safe_id = sanitize_identifier(id, MAX_ID_CHARS)?;
        self.inline_media_store.get(&safe_id).cloned()
    }

    fn store_inline_media(&mut self, id: String, bytes: Vec<u8>, mime: &'static str) {
        if !self.inline_media_store.contains_key(&id) {
            while self.inline_media_order.len() >= MAX_INLINE_MEDIA_ITEMS_IN_RAM {
                if let Some(evicted) = self.inline_media_order.pop_front() {
                    self.inline_media_store.remove(&evicted);
                }
            }
            self.inline_media_order.push_back(id.clone());
        }
        self.inline_media_store.insert(id, (bytes, mime));
    }

    fn push_message(&mut self, msg: StoredChatMessage) {
        if self.messages.len() >= MAX_CHAT_HISTORY {
            self.messages.pop_front();
        }
        self.messages.push_back(msg);
    }

    fn make_system_message(&self, text: String) -> StoredChatMessage {
        let now = Utc::now().timestamp_millis();
        let nonce: u32 = rand::random();
        StoredChatMessage {
            id: format!("sys_{now}_{nonce:08x}"),
            sender_peer_id: "system".to_string(),
            sender_name: "Sistema".to_string(),
            sender_avatar: None,
            sender_accent: "#a1a1aa".to_string(),
            text,
            emote: None,
            media_url: None,
            media_kind: None,
            inline_media_id: None,
            reply_to_id: None,
            sent_at_ms: now,
            system: true,
            reactions: HashMap::new(),
        }
    }

    pub fn mark_peer_left(&mut self, peer_id: &str) -> Option<StoredChatMessage> {
        let removed = self.peers.remove(peer_id)?;
        let msg = self.make_system_message(format!("{} saiu da sala", removed.display_name));
        self.push_message(msg.clone());
        Some(msg)
    }

    /// Validates, sanitizes, rate-limits, and applies an incoming (or local) `RoomEvent`.
    /// `sender_peer_id` MUST come from the cryptographically verified `PublicKey` of the wire packet
    /// (or `self.local_peer_id` for local actions).
    pub fn apply_event(
        &mut self,
        sender_peer_id: &str,
        event: RoomEvent,
        now: Instant,
    ) -> Result<AppliedEffect, &'static str> {
        if self.kicked_peers.contains(sender_peer_id) {
            return Err("sender was kicked from room");
        }
        if self.locked
            && sender_peer_id != self.local_peer_id
            && sender_peer_id != self.host_peer_id
            && !self.peers.contains_key(sender_peer_id)
        {
            return Err("room is locked for new participants");
        }

        // Enforce per-peer rate limit for remote peers
        if sender_peer_id != self.local_peer_id {
            let is_chat = matches!(event, RoomEvent::ChatMessage { .. });
            let allowed = self
                .rate_limits
                .entry(sender_peer_id.to_string())
                .or_default()
                .check_and_record(now, is_chat);
            if !allowed {
                return Err("rate limit exceeded for peer");
            }
        }

        let now_ms = Utc::now().timestamp_millis();

        match event {
            RoomEvent::Presence {
                display_name,
                avatar_url,
                avatar_decoration_url,
                avatar_decoration_scale,
                nameplate_url,
                nameplate_palette_color,
                profile_theme,
                name_style,
                accent_color,
                is_host: _,
                player_status,
                position_sec,
            } => {
                let is_new = !self.peers.contains_key(sender_peer_id);
                if is_new && self.peers.len() >= MAX_PEERS_PER_ROOM {
                    return Err("room peer capacity reached");
                }
                let clean_name = sanitize_plain_text(&display_name, MAX_DISPLAY_NAME_CHARS);
                let final_name = if clean_name.is_empty() {
                    format!("Peer {}", &sender_peer_id[..sender_peer_id.len().min(6)])
                } else {
                    clean_name
                };
                let peer = RoomPeer {
                    peer_id: sender_peer_id.to_string(),
                    display_name: final_name.clone(),
                    avatar_url: sanitize_avatar_url(avatar_url.as_deref()),
                    avatar_decoration_url: sanitize_decoration_url(
                        avatar_decoration_url.as_deref(),
                    ),
                    avatar_decoration_scale: sanitize_decoration_scale(avatar_decoration_scale),
                    nameplate_url: sanitize_decoration_url(nameplate_url.as_deref()),
                    nameplate_palette_color: sanitize_optional_hex_color(
                        nameplate_palette_color.as_deref(),
                    ),
                    profile_theme: profile_theme
                        .and_then(|t| sanitize_profile_theme(t).ok())
                        .filter(|t| t.enabled),
                    name_style: name_style.and_then(sanitize_name_style).map(|mut st| {
                        // Remote peers cannot load another user's local uploaded custom font file;
                        // fall back cleanly to built-in default font while preserving colors/effects.
                        if sender_peer_id != self.local_peer_id && st.font.starts_with("custom:") {
                            st.font = "default".to_string();
                        }
                        st
                    }),
                    accent_color: sanitize_accent_color(&accent_color),
                    // Authoritative host check: never trust remote peer's `is_host` claim!
                    is_host: sender_peer_id == self.host_peer_id,
                    player_status,
                    position_sec: sanitize_position_sec(position_sec),
                    is_typing: self
                        .peers
                        .get(sender_peer_id)
                        .map(|p| p.is_typing)
                        .unwrap_or(false),
                    last_seen_ms: now_ms,
                };
                self.peers.insert(sender_peer_id.to_string(), peer.clone());
                if is_new && sender_peer_id != self.local_peer_id {
                    let sys = self.make_system_message(format!("{final_name} entrou na sala"));
                    self.push_message(sys);
                }
                Ok(AppliedEffect::PeerUpdated(peer, is_new))
            }

            RoomEvent::MediaChanged {
                anilist_id,
                episode_number,
                anime_title,
                anime_poster,
                preferred_source_id,
                preferred_source_name,
                preferred_source_requires_auth,
                magnet_hash,
            } => {
                if !self.can_peer_control_playback(sender_peer_id) {
                    return Err("only host can change media when guest control is disabled");
                }
                if anilist_id <= 0 || anilist_id > 10_000_000 {
                    return Err("invalid anilistId");
                }
                if !episode_number.is_finite() || episode_number < 0.0 || episode_number > 10_000.0
                {
                    return Err("invalid episodeNumber");
                }
                let clean_title = sanitize_plain_text(&anime_title, MAX_ANIME_TITLE_CHARS);
                let title = if clean_title.is_empty() {
                    format!("Anime #{anilist_id}")
                } else {
                    clean_title
                };
                let clean_poster = sanitize_avatar_url(anime_poster.as_deref());
                let clean_source = preferred_source_id
                    .as_deref()
                    .and_then(|s| sanitize_identifier(s, MAX_ID_CHARS));
                let clean_source_name = preferred_source_name
                    .as_deref()
                    .map(|s| sanitize_plain_text(s, MAX_SOURCE_NAME_CHARS))
                    .filter(|s| !s.is_empty());
                let clean_magnet = magnet_hash.as_deref().and_then(sanitize_magnet_hash);

                let state = RoomMediaState {
                    anilist_id,
                    episode_number,
                    anime_title: title.clone(),
                    anime_poster: clean_poster,
                    preferred_source_id: clean_source,
                    preferred_source_name: clean_source_name,
                    preferred_source_requires_auth,
                    magnet_hash: clean_magnet,
                    updated_by_peer_id: sender_peer_id.to_string(),
                    updated_at_ms: now_ms,
                };
                self.media = Some(state.clone());
                // Reset playback baseline so the next episode's timestamp isn't compared
                // against the previous episode's ending position (avoiding false seek notices).
                self.playback = None;

                let actor = self.peer_display_label(sender_peer_id);
                let ep_label = if (episode_number - episode_number.round()).abs() < 0.001 {
                    format!("{}", episode_number.round() as i64)
                } else {
                    format!("{episode_number:.1}")
                };
                let sys = self.make_system_message(format!(
                    "{actor} trocou para {title} · Episódio {ep_label}"
                ));
                self.push_message(sys.clone());
                Ok(AppliedEffect::MediaChanged(state, sys))
            }

            RoomEvent::PlaybackSync {
                is_playing,
                position_sec,
                playback_rate,
                sent_at_ms,
                seq,
            } => {
                if !self.can_peer_control_playback(sender_peer_id) {
                    return Err("only host can control playback when guest control is disabled");
                }
                if let Some(&prev_seq) = self.last_seq.get(sender_peer_id) {
                    if seq <= prev_seq {
                        return Err("stale playback sync sequence");
                    }
                }
                self.last_seq.insert(sender_peer_id.to_string(), seq);

                let clean_pos = sanitize_position_sec(position_sec);
                let clean_rate = sanitize_playback_rate(playback_rate);
                // Clamp clock skew to +/- 60s around local clock
                let clean_sent = sent_at_ms.clamp(now_ms - 60_000, now_ms + 60_000);

                // Project where normal playback would be right now before comparing for seeks,
                // so pausing/resuming after watching normally NEVER emits a false "pulou para".
                let expected_prev_pos = self.playback.as_ref().map(|prev| {
                    if prev.is_playing {
                        let elapsed = ((clean_sent - prev.sent_at_ms).max(0) as f64 / 1000.0)
                            * prev.playback_rate;
                        sanitize_position_sec(prev.position_sec + elapsed)
                    } else {
                        prev.position_sec
                    }
                });
                let state = RoomPlaybackState {
                    is_playing,
                    position_sec: clean_pos,
                    playback_rate: clean_rate,
                    sent_at_ms: clean_sent,
                    seq,
                    sender_peer_id: sender_peer_id.to_string(),
                };
                self.playback = Some(state.clone());

                // Keep sender peer's live position & status synced with every playback event
                if let Some(peer) = self.peers.get_mut(sender_peer_id) {
                    peer.position_sec = clean_pos;
                    peer.player_status = if is_playing {
                        PlayerSyncStatus::Playing
                    } else {
                        PlayerSyncStatus::Paused
                    };
                    peer.last_seen_ms = now_ms;
                }

                // Emit discrete system event only on large intentional seeks (>= 8s off expected)
                let sys = expected_prev_pos.and_then(|expected| {
                    if (clean_pos - expected).abs() >= 8.0 {
                        let actor = self.peer_display_label(sender_peer_id);
                        let mins = (clean_pos as u64) / 60;
                        let secs = (clean_pos as u64) % 60;
                        let msg = self.make_system_message(format!(
                            "{actor} pulou para {mins:02}:{secs:02}"
                        ));
                        self.push_message(msg.clone());
                        Some(msg)
                    } else {
                        None
                    }
                });

                Ok(AppliedEffect::PlaybackSync(state, sys))
            }

            RoomEvent::ChatMessage {
                id,
                text,
                emote,
                media_url,
                media_kind: _,
                inline_media_b64,
                reply_to_id,
                sent_at_ms,
            } => {
                let clean_id =
                    sanitize_identifier(&id, MAX_ID_CHARS).ok_or("invalid message id")?;
                let clean_text = sanitize_plain_text(&text, MAX_CHAT_CHARS);
                let clean_emote = emote
                    .as_deref()
                    .and_then(sanitize_mascot_emote)
                    .map(str::to_string);
                // Re-validate incoming P2P mediaUrl strictly against CDN allowlist & raster extension!
                let (clean_media_url, mut clean_media_kind) = match media_url
                    .as_deref()
                    .and_then(sanitize_room_media_url)
                {
                    Some((u, k)) => (Some(u), Some(k)),
                    None => (None, None),
                };
                // Re-validate incoming P2P inline image bytes strictly by magic bytes (zero SVG/EXE)!
                let mut stored_inline_id: Option<String> = None;
                if let Some(raw_b64) = inline_media_b64.as_deref().filter(|s| !s.trim().is_empty())
                {
                    if let Ok((bytes, mime, kind)) = decode_and_verify_inline_media(raw_b64) {
                        let media_id = format!("img_{clean_id}");
                        let safe_media_id = sanitize_identifier(&media_id, MAX_ID_CHARS)
                            .unwrap_or_else(|| format!("img_{}", rand::random::<u64>()));
                        self.store_inline_media(safe_media_id.clone(), bytes, mime);
                        stored_inline_id = Some(safe_media_id);
                        if clean_media_kind.is_none() {
                            clean_media_kind = Some(kind);
                        }
                    }
                }
                if clean_text.is_empty()
                    && clean_emote.is_none()
                    && clean_media_url.is_none()
                    && stored_inline_id.is_none()
                {
                    return Err("chat message is empty after sanitization");
                }
                if self.messages.iter().any(|m| m.id == clean_id) {
                    return Err("duplicate chat message id");
                }
                let clean_reply = reply_to_id
                    .as_deref()
                    .and_then(|r| sanitize_identifier(r, MAX_ID_CHARS))
                    .filter(|rid| self.messages.iter().any(|m| m.id == *rid));

                let peer = self.peers.get(sender_peer_id);
                let sender_name = peer
                    .map(|p| p.display_name.clone())
                    .unwrap_or_else(|| self.peer_display_label(sender_peer_id));
                let sender_avatar = peer.and_then(|p| p.avatar_url.clone());
                let sender_accent = peer
                    .map(|p| p.accent_color.clone())
                    .unwrap_or_else(|| "#e4e4e7".to_string());

                let stored = StoredChatMessage {
                    id: clean_id,
                    sender_peer_id: sender_peer_id.to_string(),
                    sender_name,
                    sender_avatar,
                    sender_accent,
                    text: clean_text,
                    emote: clean_emote,
                    media_url: clean_media_url,
                    media_kind: clean_media_kind,
                    inline_media_id: stored_inline_id,
                    reply_to_id: clean_reply,
                    sent_at_ms: sent_at_ms.clamp(now_ms - 60_000, now_ms + 60_000),
                    system: false,
                    reactions: HashMap::new(),
                };
                self.push_message(stored.clone());
                if let Some(peer_mut) = self.peers.get_mut(sender_peer_id) {
                    peer_mut.is_typing = false;
                }
                Ok(AppliedEffect::ChatMessage(stored))
            }

            RoomEvent::ChatReaction {
                message_id,
                emoji,
                action,
            } => {
                let clean_mid =
                    sanitize_identifier(&message_id, MAX_ID_CHARS).ok_or("invalid messageId")?;
                let clean_emoji =
                    sanitize_reaction_emoji(&emoji).ok_or("reaction emoji not allowed")?;
                let msg = self
                    .messages
                    .iter_mut()
                    .find(|m| m.id == clean_mid)
                    .ok_or("target message not found")?;

                let entry = msg.reactions.entry(clean_emoji.to_string()).or_default();
                match action {
                    ChatReactionAction::Add => {
                        if !entry.iter().any(|p| p == sender_peer_id) {
                            entry.push(sender_peer_id.to_string());
                        }
                    }
                    ChatReactionAction::Remove => {
                        entry.retain(|p| p != sender_peer_id);
                        if entry.is_empty() {
                            msg.reactions.remove(clean_emoji);
                        }
                    }
                }
                Ok(AppliedEffect::ChatReaction {
                    message_id: clean_mid,
                    emoji: clean_emoji.to_string(),
                    peer_id: sender_peer_id.to_string(),
                    action,
                    reactions: msg.reactions.clone(),
                })
            }

            RoomEvent::Typing { is_typing } => {
                let display_name = if let Some(peer) = self.peers.get_mut(sender_peer_id) {
                    peer.is_typing = is_typing;
                    peer.last_seen_ms = now_ms;
                    peer.display_name.clone()
                } else {
                    self.peer_display_label(sender_peer_id)
                };
                Ok(AppliedEffect::Typing {
                    peer_id: sender_peer_id.to_string(),
                    display_name,
                    is_typing,
                })
            }

            RoomEvent::Moderation {
                action,
                target_peer_id,
                allow_guest_control,
                locked,
            } => {
                // STRICT cryptographic Host-only enforcement!
                if sender_peer_id != self.host_peer_id {
                    return Err("moderation action rejected: sender is not host");
                }
                match action {
                    ModerationAction::Kick => {
                        let target = target_peer_id
                            .as_deref()
                            .map(str::trim)
                            .filter(|s| !s.is_empty() && *s != self.host_peer_id)
                            .ok_or("invalid kick target")?
                            .to_string();
                        self.kicked_peers.insert(target.clone());
                        let label = self
                            .peers
                            .remove(&target)
                            .map(|p| p.display_name)
                            .unwrap_or_else(|| target[..target.len().min(8)].to_string());
                        let local_was_kicked = target == self.local_peer_id;
                        let sys =
                            self.make_system_message(format!("{label} foi removido pelo Host"));
                        self.push_message(sys.clone());
                        Ok(AppliedEffect::PeerKicked {
                            target_peer_id: target,
                            local_was_kicked,
                            system_msg: sys,
                        })
                    }
                    ModerationAction::TransferHost => {
                        let target = target_peer_id
                            .as_deref()
                            .map(str::trim)
                            .filter(|s| !s.is_empty() && self.peers.contains_key(*s))
                            .ok_or("invalid transfer_host target")?
                            .to_string();
                        self.host_peer_id = target.clone();
                        for peer in self.peers.values_mut() {
                            peer.is_host = peer.peer_id == self.host_peer_id;
                        }
                        let label = self.peer_display_label(&target);
                        let sys =
                            self.make_system_message(format!("{label} agora é o Host da sala"));
                        self.push_message(sys.clone());
                        Ok(AppliedEffect::HostTransferred {
                            new_host_peer_id: target,
                            system_msg: sys,
                        })
                    }
                    ModerationAction::SetGuestControl => {
                        let enabled = allow_guest_control.ok_or("missing allowGuestControl")?;
                        self.allow_guest_control = enabled;
                        let sys = self.make_system_message(if enabled {
                            "Host liberou o controle do player para todos".to_string()
                        } else {
                            "Somente o Host pode controlar o player".to_string()
                        });
                        self.push_message(sys.clone());
                        Ok(AppliedEffect::GuestControlChanged {
                            allow_guest_control: enabled,
                            system_msg: sys,
                        })
                    }
                    ModerationAction::SetLocked => {
                        let next_locked = locked.ok_or("missing locked flag")?;
                        self.locked = next_locked;
                        let sys = self.make_system_message(if next_locked {
                            "Host trancou a sala para novos participantes".to_string()
                        } else {
                            "Host destrancou a sala".to_string()
                        });
                        self.push_message(sys.clone());
                        Ok(AppliedEffect::RoomLockedChanged {
                            locked: next_locked,
                            system_msg: sys,
                        })
                    }
                }
            }

            RoomEvent::QueueUpdate { items } => {
                if !self.can_peer_control_playback(sender_peer_id) {
                    return Err("only host can modify queue when guest control is disabled");
                }
                let clean_items: Vec<RoomQueueItem> = items
                    .iter()
                    .take(MAX_QUEUE_ITEMS)
                    .filter_map(|it| sanitize_queue_item(it, sender_peer_id))
                    .collect();
                self.queue = clean_items.clone();
                Ok(AppliedEffect::QueueUpdated { items: clean_items })
            }

            RoomEvent::PollCreate {
                id,
                question,
                options,
                sent_at_ms,
            } => {
                let clean_id = sanitize_identifier(&id, MAX_ID_CHARS).ok_or("invalid poll id")?;
                let clean_q = sanitize_plain_text(&question, MAX_POLL_QUESTION_CHARS);
                if clean_q.is_empty() {
                    return Err("poll question is empty");
                }
                let clean_opts: Vec<String> = options
                    .iter()
                    .take(MAX_POLL_OPTIONS)
                    .map(|o| sanitize_plain_text(o, MAX_POLL_OPTION_CHARS))
                    .filter(|o| !o.is_empty())
                    .collect();
                if clean_opts.len() < 2 {
                    return Err("poll requires at least 2 valid options");
                }
                let creator_name = self.peer_display_label(sender_peer_id);
                let poll = RoomPollState {
                    id: clean_id,
                    question: clean_q.clone(),
                    options: clean_opts,
                    votes: HashMap::new(),
                    created_by_peer_id: sender_peer_id.to_string(),
                    created_by_name: creator_name.clone(),
                    created_at_ms: sent_at_ms.clamp(now_ms - 60_000, now_ms + 60_000),
                };
                self.active_poll = Some(poll.clone());
                let sys =
                    self.make_system_message(format!("{creator_name} criou uma enquete: {clean_q}"));
                self.push_message(sys.clone());
                Ok(AppliedEffect::PollUpdated {
                    poll: Some(poll),
                    system_msg: Some(sys),
                })
            }

            RoomEvent::PollVote {
                poll_id,
                option_index,
            } => {
                let Some(poll) = self.active_poll.as_mut() else {
                    return Err("no active poll");
                };
                if poll.id != poll_id.trim() {
                    return Err("poll id mismatch");
                }
                let idx = option_index as usize;
                if idx >= poll.options.len() {
                    return Err("poll option index out of range");
                }
                if poll.votes.get(sender_peer_id).copied() == Some(idx) {
                    poll.votes.remove(sender_peer_id);
                } else {
                    poll.votes.insert(sender_peer_id.to_string(), idx);
                }
                Ok(AppliedEffect::PollUpdated {
                    poll: Some(poll.clone()),
                    system_msg: None,
                })
            }

            RoomEvent::PollClose { poll_id } => {
                let Some(poll) = self.active_poll.as_ref() else {
                    return Err("no active poll");
                };
                if poll.id != poll_id.trim() {
                    return Err("poll id mismatch");
                }
                if sender_peer_id != self.host_peer_id && sender_peer_id != poll.created_by_peer_id
                {
                    return Err("only host or poll creator can close poll");
                }
                self.active_poll = None;
                let actor = self.peer_display_label(sender_peer_id);
                let sys = self.make_system_message(format!("{actor} encerrou a enquete"));
                self.push_message(sys.clone());
                Ok(AppliedEffect::PollUpdated {
                    poll: None,
                    system_msg: Some(sys),
                })
            }

            RoomEvent::FloatingReaction { kind, value } => {
                let safe_val = sanitize_floating_reaction(kind, &value)
                    .ok_or("floating reaction not allowed")?;
                let peer = self.peers.get(sender_peer_id);
                let display_name = peer
                    .map(|p| p.display_name.clone())
                    .unwrap_or_else(|| self.peer_display_label(sender_peer_id));
                let accent_color = peer
                    .map(|p| p.accent_color.clone())
                    .unwrap_or_else(|| "#e4e4e7".to_string());
                Ok(AppliedEffect::FloatingReaction {
                    peer_id: sender_peer_id.to_string(),
                    display_name,
                    accent_color,
                    kind,
                    value: safe_val.to_string(),
                })
            }
        }
    }

    fn peer_display_label(&self, peer_id: &str) -> String {
        if peer_id == self.host_peer_id {
            self.peers
                .get(peer_id)
                .map(|p| p.display_name.clone())
                .unwrap_or_else(|| "Host".to_string())
        } else {
            self.peers
                .get(peer_id)
                .map(|p| p.display_name.clone())
                .unwrap_or_else(|| format!("Peer {}", &peer_id[..peer_id.len().min(6)]))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_peer(id: &str, name: &str, is_host: bool) -> RoomPeer {
        RoomPeer {
            peer_id: id.to_string(),
            display_name: name.to_string(),
            avatar_url: None,
            avatar_decoration_url: None,
            avatar_decoration_scale: None,
            nameplate_url: None,
            nameplate_palette_color: None,
            profile_theme: None,
            name_style: None,
            accent_color: "#f4f4f5".to_string(),
            is_host,
            player_status: PlayerSyncStatus::Ready,
            position_sec: 0.0,
            is_typing: false,
            last_seen_ms: 0,
        }
    }

    #[test]
    fn enforces_host_authority_for_kick_and_playback_sync() {
        let host_id = "peer_host_1";
        let guest_id = "peer_guest_2";
        let mut sm = RoomStateMachine::new(
            "room_1".into(),
            "ticket".into(),
            "waluna://room/ticket".into(),
            mk_peer(host_id, "Kyl", true),
            host_id.into(),
        );
        let now = Instant::now();
        sm.apply_event(
            guest_id,
            RoomEvent::Presence {
                display_name: "Guest".into(),
                avatar_url: None,
                avatar_decoration_url: None,
                avatar_decoration_scale: None,
                nameplate_url: None,
                nameplate_palette_color: None,
                profile_theme: None,
                name_style: None,
                accent_color: "#112233".into(),
                is_host: true, // Spoofing attempt must be ignored!
                player_status: PlayerSyncStatus::Ready,
                position_sec: 0.0,
            },
            now,
        )
        .unwrap();
        assert!(!sm.peers.get(guest_id).unwrap().is_host);

        // Non-host cannot kick
        assert!(sm
            .apply_event(
                guest_id,
                RoomEvent::Moderation {
                    action: ModerationAction::Kick,
                    target_peer_id: Some(host_id.into()),
                    allow_guest_control: None,
                    locked: None,
                },
                now,
            )
            .is_err());

        // Non-host cannot sync playback when allow_guest_control = false
        assert!(sm
            .apply_event(
                guest_id,
                RoomEvent::PlaybackSync {
                    is_playing: true,
                    position_sec: 42.0,
                    playback_rate: 1.0,
                    sent_at_ms: Utc::now().timestamp_millis(),
                    seq: 1,
                },
                now,
            )
            .is_err());

        // Host enables guest control -> now guest playback sync is accepted
        sm.apply_event(
            host_id,
            RoomEvent::Moderation {
                action: ModerationAction::SetGuestControl,
                target_peer_id: None,
                allow_guest_control: Some(true),
                locked: None,
            },
            now,
        )
        .unwrap();
        assert!(sm
            .apply_event(
                guest_id,
                RoomEvent::PlaybackSync {
                    is_playing: true,
                    position_sec: 42.0,
                    playback_rate: 1.0,
                    sent_at_ms: Utc::now().timestamp_millis(),
                    seq: 1,
                },
                now,
            )
            .is_ok());

        // Host kicks guest -> subsequent packets from guest are dropped
        sm.apply_event(
            host_id,
            RoomEvent::Moderation {
                action: ModerationAction::Kick,
                target_peer_id: Some(guest_id.into()),
                allow_guest_control: None,
                locked: None,
            },
            now,
        )
        .unwrap();
        assert!(sm
            .apply_event(
                guest_id,
                RoomEvent::ChatMessage {
                    id: "m_after_kick".into(),
                    text: "let me back".into(),
                    emote: None,
                    media_url: None,
                    media_kind: None,
                    inline_media_b64: None,
                    reply_to_id: None,
                    sent_at_ms: Utc::now().timestamp_millis(),
                },
                now + Duration::from_secs(2),
            )
            .is_err());
    }

    #[test]
    fn enforces_room_lock_polls_and_queue_sanitization() {
        let host_id = "peer_host_1";
        let guest_id = "peer_guest_2";
        let intruder_id = "peer_intruder_3";
        let mut sm = RoomStateMachine::new(
            "room_1".into(),
            "ticket".into(),
            "waluna://room/ticket".into(),
            mk_peer(host_id, "Kyl", true),
            host_id.into(),
        );
        let now = Instant::now();
        sm.apply_event(
            guest_id,
            RoomEvent::Presence {
                display_name: "Ana".into(),
                avatar_url: None,
                avatar_decoration_url: None,
                avatar_decoration_scale: None,
                nameplate_url: None,
                nameplate_palette_color: None,
                profile_theme: None,
                name_style: None,
                accent_color: "#38bdf8".into(),
                is_host: false,
                player_status: PlayerSyncStatus::Ready,
                position_sec: 0.0,
            },
            now,
        )
        .unwrap();

        // Host locks room -> new intruder rejected, existing guest still allowed
        sm.apply_event(
            host_id,
            RoomEvent::Moderation {
                action: ModerationAction::SetLocked,
                target_peer_id: None,
                allow_guest_control: None,
                locked: Some(true),
            },
            now,
        )
        .unwrap();
        assert!(sm
            .apply_event(
                intruder_id,
                RoomEvent::Presence {
                    display_name: "Intruder".into(),
                    avatar_url: None,
                    avatar_decoration_url: None,
                    avatar_decoration_scale: None,
                    nameplate_url: None,
                    nameplate_palette_color: None,
                    profile_theme: None,
                    name_style: None,
                    accent_color: "#ffffff".into(),
                    is_host: false,
                    player_status: PlayerSyncStatus::Ready,
                    position_sec: 0.0,
                },
                now,
            )
            .is_err());

        // Poll create & vote
        sm.apply_event(
            guest_id,
            RoomEvent::PollCreate {
                id: "poll_1".into(),
                question: "Pular abertura?".into(),
                options: vec!["Sim".into(), "Não".into()],
                sent_at_ms: Utc::now().timestamp_millis(),
            },
            now,
        )
        .unwrap();
        sm.apply_event(
            host_id,
            RoomEvent::PollVote {
                poll_id: "poll_1".into(),
                option_index: 0,
            },
            now,
        )
        .unwrap();
        assert_eq!(sm.active_poll.as_ref().unwrap().votes.get(host_id), Some(&0));

        // Queue update drops invalid/unsafe items
        sm.apply_event(
            host_id,
            RoomEvent::QueueUpdate {
                items: vec![
                    RoomQueueItem {
                        id: "q1".into(),
                        anilist_id: 154587,
                        episode_number: 2.0,
                        anime_title: "<b>Frieren</b>".into(),
                        anime_poster: Some("javascript:alert(1)".into()),
                        preferred_source_id: Some("anitsu".into()),
                        preferred_source_name: Some("Twicestans".into()),
                        added_by_peer_id: host_id.into(),
                    },
                    RoomQueueItem {
                        id: "../evil".into(),
                        anilist_id: -5,
                        episode_number: 1.0,
                        anime_title: "Bad".into(),
                        anime_poster: None,
                        preferred_source_id: None,
                        preferred_source_name: None,
                        added_by_peer_id: host_id.into(),
                    },
                ],
            },
            now,
        )
        .unwrap();
        assert_eq!(sm.queue.len(), 1);
        assert_eq!(sm.queue[0].anime_poster, None);
        assert!(!sm.queue[0].anime_title.contains('<'));
    }

    #[test]
    fn enforces_chat_sanitization_and_per_peer_rate_limit() {
        let host_id = "peer_host_1";
        let guest_id = "peer_guest_2";
        let mut sm = RoomStateMachine::new(
            "room_1".into(),
            "ticket".into(),
            "waluna://room/ticket".into(),
            mk_peer(host_id, "Kyl", true),
            host_id.into(),
        );
        let t0 = Instant::now();

        // 1st message OK (sanitizes HTML)
        let eff1 = sm
            .apply_event(
                guest_id,
                RoomEvent::ChatMessage {
                    id: "m1".into(),
                    text: "<img src=x onerror=alert(1)> oi!".into(),
                    emote: None,
                    media_url: Some("https://evil-ip-logger.com/x.gif".into()),
                    media_kind: Some(RoomMediaKind::Gif),
                    inline_media_b64: None,
                    reply_to_id: None,
                    sent_at_ms: Utc::now().timestamp_millis(),
                },
                t0,
            )
            .unwrap();
        match eff1 {
            AppliedEffect::ChatMessage(m) => {
                assert!(!m.text.contains('<'));
                assert!(m.text.contains("oi!"));
                // Untrusted P2P media URL MUST be stripped silently while keeping safe text
                assert_eq!(m.media_url, None);
            }
            _ => panic!("expected ChatMessage"),
        }

        // 2nd message within 1s OK (trusted CDN GIF preserved)
        let eff2 = sm
            .apply_event(
                guest_id,
                RoomEvent::ChatMessage {
                    id: "m2".into(),
                    text: "".into(),
                    emote: None,
                    media_url: Some("https://cdn.otakugifs.xyz/gifs/hug/abc123.gif".into()),
                    media_kind: Some(RoomMediaKind::Gif),
                    inline_media_b64: None,
                    reply_to_id: Some("m1".into()),
                    sent_at_ms: Utc::now().timestamp_millis(),
                },
                t0 + Duration::from_millis(100),
            )
            .unwrap();
        match eff2 {
            AppliedEffect::ChatMessage(m) => {
                assert_eq!(
                    m.media_url.as_deref(),
                    Some("https://cdn.otakugifs.xyz/gifs/hug/abc123.gif")
                );
                assert_eq!(m.media_kind, Some(RoomMediaKind::Gif));
            }
            _ => panic!("expected ChatMessage"),
        }

        // 3rd chat message within same second MUST be rate-limited!
        assert!(sm
            .apply_event(
                guest_id,
                RoomEvent::ChatMessage {
                    id: "m3".into(),
                    text: "spam!".into(),
                    emote: None,
                    media_url: None,
                    media_kind: None,
                    inline_media_b64: None,
                    reply_to_id: None,
                    sent_at_ms: Utc::now().timestamp_millis(),
                },
                t0 + Duration::from_millis(200),
            )
            .is_err());

        // After 1 second passes, guest can chat again
        assert!(sm
            .apply_event(
                guest_id,
                RoomEvent::ChatMessage {
                    id: "m4".into(),
                    text: "depois de 1s".into(),
                    emote: None,
                    media_url: None,
                    media_kind: None,
                    inline_media_b64: None,
                    reply_to_id: None,
                    sent_at_ms: Utc::now().timestamp_millis(),
                },
                t0 + Duration::from_millis(1100),
            )
            .is_ok());
    }

    #[test]
    fn playback_sync_projects_elapsed_time_and_updates_peer_position() {
        let host_id = "peer_host_1";
        let mut sm = RoomStateMachine::new(
            "room_1".into(),
            "ticket".into(),
            "waluna://room/ticket".into(),
            mk_peer(host_id, "Kyl", true),
            host_id.into(),
        );
        let now = Instant::now();
        let now_ms = Utc::now().timestamp_millis();

        // 1. Start playing at 100s (20 seconds ago)
        let eff1 = sm
            .apply_event(
                host_id,
                RoomEvent::PlaybackSync {
                    is_playing: true,
                    position_sec: 100.0,
                    playback_rate: 1.0,
                    sent_at_ms: now_ms - 20_000,
                    seq: 1,
                },
                now,
            )
            .unwrap();
        match eff1 {
            AppliedEffect::PlaybackSync(_, sys) => assert!(sys.is_none()),
            _ => panic!("expected PlaybackSync"),
        }
        assert_eq!(sm.peers.get(host_id).unwrap().position_sec, 100.0);
        assert_eq!(
            sm.peers.get(host_id).unwrap().player_status,
            PlayerSyncStatus::Playing
        );

        // 2. Normal playback for 20s -> user pauses at 120s: MUST NOT emit false "pulou para"
        let eff2 = sm
            .apply_event(
                host_id,
                RoomEvent::PlaybackSync {
                    is_playing: false,
                    position_sec: 120.0,
                    playback_rate: 1.0,
                    sent_at_ms: now_ms,
                    seq: 2,
                },
                now,
            )
            .unwrap();
        match eff2 {
            AppliedEffect::PlaybackSync(_, sys) => {
                assert!(
                    sys.is_none(),
                    "normal playback pause must not trigger false seek message: {sys:?}"
                );
            }
            _ => panic!("expected PlaybackSync"),
        }
        assert_eq!(sm.peers.get(host_id).unwrap().position_sec, 120.0);
        assert_eq!(
            sm.peers.get(host_id).unwrap().player_status,
            PlayerSyncStatus::Paused
        );

        // 3. Intentional +30s jump to 150s -> MUST emit "pulou para 02:30"
        let eff3 = sm
            .apply_event(
                host_id,
                RoomEvent::PlaybackSync {
                    is_playing: true,
                    position_sec: 150.0,
                    playback_rate: 1.0,
                    sent_at_ms: now_ms,
                    seq: 3,
                },
                now,
            )
            .unwrap();
        match eff3 {
            AppliedEffect::PlaybackSync(_, sys) => {
                let msg = sys.expect("intentional jump >= 8s must emit seek notice");
                assert!(msg.text.contains("pulou para 02:30"), "got: {}", msg.text);
            }
            _ => panic!("expected PlaybackSync"),
        }

        // 4. Switching episode resets playback baseline so starting at 0s does not emit "pulou para 00:00"
        sm.apply_event(
            host_id,
            RoomEvent::MediaChanged {
                anilist_id: 154587,
                episode_number: 2.0,
                anime_title: "Frieren".into(),
                anime_poster: None,
                preferred_source_id: None,
                preferred_source_name: None,
                preferred_source_requires_auth: false,
                magnet_hash: None,
            },
            now,
        )
        .unwrap();
        let eff4 = sm
            .apply_event(
                host_id,
                RoomEvent::PlaybackSync {
                    is_playing: true,
                    position_sec: 0.0,
                    playback_rate: 1.0,
                    sent_at_ms: now_ms,
                    seq: 4,
                },
                now,
            )
            .unwrap();
        match eff4 {
            AppliedEffect::PlaybackSync(_, sys) => {
                assert!(sys.is_none(), "new episode start must not emit false seek");
            }
            _ => panic!("expected PlaybackSync"),
        }
    }
}
