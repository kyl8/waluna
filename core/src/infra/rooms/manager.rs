use std::sync::Arc;
use std::time::{Duration, Instant};

use bytes::Bytes;
use chrono::Utc;
use futures::StreamExt;
use iroh::{
    address_lookup::memory::MemoryLookup, endpoint::presets, protocol::Router as IrohRouter,
    Endpoint, RelayMode, SecretKey,
};
use iroh_gossip::{Event as GossipEvent, Gossip, GossipReceiver, GossipSender, TopicId, ALPN};
use serde_json::json;
use tokio::sync::Mutex;
use tokio::task::JoinHandle;
use tracing::{debug, info, warn};

use crate::api::handlers::ws::socket_hub;
use crate::infra::cosmetics::CosmeticsManager;
use crate::infra::profiles::ProfileManager;

use super::protocol::{
    decode_and_verify_inline_media, sanitize_accent_color, sanitize_avatar_url,
    sanitize_decoration_scale, sanitize_decoration_url, sanitize_floating_reaction,
    sanitize_identifier, sanitize_magnet_hash, sanitize_mascot_emote, sanitize_plain_text,
    sanitize_playback_rate, sanitize_position_sec, sanitize_queue_item, sanitize_reaction_emoji,
    sanitize_room_media_url, ChatReactionAction, FloatingReactionKind, ModerationAction,
    PlayerSyncStatus, RoomEvent, RoomQueueItem, RoomTicket, SignedWirePacket,
    MAX_ANIME_TITLE_CHARS, MAX_CHAT_CHARS, MAX_DISPLAY_NAME_CHARS, MAX_ID_CHARS, MAX_POLL_OPTIONS,
    MAX_POLL_OPTION_CHARS, MAX_POLL_QUESTION_CHARS, MAX_QUEUE_ITEMS, MAX_SOURCE_NAME_CHARS,
    MAX_WIRE_PACKET_BYTES,
};
use super::state::{AppliedEffect, RoomPeer, RoomSnapshot, RoomStateMachine};

const HEARTBEAT_INTERVAL: Duration = Duration::from_secs(5);
const ONLINE_WAIT_TIMEOUT: Duration = Duration::from_secs(5);

struct ActiveRoomRuntime {
    secret_key: SecretKey,
    router: IrohRouter,
    sender: GossipSender,
    state: Arc<Mutex<RoomStateMachine>>,
    recv_task: JoinHandle<()>,
    heartbeat_task: JoinHandle<()>,
}

/// Manages the lifecycle of at most one active WatchTogether P2P room.
/// Lazy-initialized: `iroh::Endpoint` is ONLY created on `create_room` or `join_room`
/// and cleanly shut down on `leave_room` (zero idle memory/network footprint).
#[derive(Clone)]
pub struct RoomManager {
    profiles: Option<ProfileManager>,
    cosmetics: Option<CosmeticsManager>,
    #[cfg(test)]
    test_profile: Option<(String, String)>,
    active: Arc<Mutex<Option<ActiveRoomRuntime>>>,
}

impl RoomManager {
    pub fn new(profiles: ProfileManager) -> Self {
        Self {
            profiles: Some(profiles),
            cosmetics: None,
            #[cfg(test)]
            test_profile: None,
            active: Arc::new(Mutex::new(None)),
        }
    }

    pub fn new_with_cosmetics(profiles: ProfileManager, cosmetics: CosmeticsManager) -> Self {
        Self {
            profiles: Some(profiles),
            cosmetics: Some(cosmetics),
            #[cfg(test)]
            test_profile: None,
            active: Arc::new(Mutex::new(None)),
        }
    }

    #[cfg(test)]
    pub(crate) fn new_for_test(display_name: &str, accent_color: &str) -> Self {
        Self {
            profiles: None,
            cosmetics: None,
            test_profile: Some((display_name.to_string(), accent_color.to_string())),
            active: Arc::new(Mutex::new(None)),
        }
    }

    async fn build_local_peer(&self, peer_id: String, is_host: bool) -> RoomPeer {
        #[cfg(test)]
        if let Some((ref name, ref accent)) = self.test_profile {
            return RoomPeer {
                peer_id,
                display_name: sanitize_plain_text(name, MAX_DISPLAY_NAME_CHARS),
                avatar_url: None,
                avatar_decoration_url: None,
                avatar_decoration_scale: None,
                nameplate_url: None,
                nameplate_palette_color: None,
                profile_theme: None,
                name_style: None,
                accent_color: sanitize_accent_color(accent),
                is_host,
                player_status: PlayerSyncStatus::Ready,
                position_sec: 0.0,
                is_typing: false,
                last_seen_ms: Utc::now().timestamp_millis(),
            };
        }

        let profile = match self.profiles.as_ref() {
            Some(pm) => pm.active_profile().await,
            None => None,
        };
        let display_name = profile
            .as_ref()
            .map(|p| sanitize_plain_text(&p.name, MAX_DISPLAY_NAME_CHARS))
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| "Waluna".to_string());
        let avatar_url = profile
            .as_ref()
            .and_then(|p| p.avatar.as_deref())
            .and_then(|raw| sanitize_avatar_url(Some(raw)));
        let accent_color = profile
            .as_ref()
            .and_then(|p| p.accent_color.as_deref())
            .map(sanitize_accent_color)
            .unwrap_or_else(|| "#e4e4e7".to_string());
        let cosmetic_state = match (self.cosmetics.as_ref(), profile.as_ref()) {
            (Some(cm), Some(p)) => cm.get_profile_cosmetics_state(&p.id).await.unwrap_or_default(),
            _ => Default::default(),
        };
        let avatar_decoration_url = cosmetic_state.avatar_decoration.as_ref().and_then(|d| {
            sanitize_decoration_url(d.remote_url.as_deref().or(Some(d.url.as_str())))
        });
        let avatar_decoration_scale = cosmetic_state
            .avatar_decoration
            .as_ref()
            .and_then(|d| sanitize_decoration_scale(Some(d.scale)));
        let nameplate_url = cosmetic_state.nameplate.as_ref().and_then(|n| {
            sanitize_decoration_url(n.remote_url.as_deref().or(Some(n.url.as_str())))
        });
        let nameplate_palette_color = cosmetic_state
            .nameplate
            .as_ref()
            .and_then(|n| n.palette_color.clone());
        let profile_theme = cosmetic_state
            .profile_theme
            .filter(|theme| theme.enabled);
        let name_style = cosmetic_state.name_style;

        RoomPeer {
            peer_id,
            display_name,
            avatar_url,
            avatar_decoration_url,
            avatar_decoration_scale,
            nameplate_url,
            nameplate_palette_color,
            profile_theme,
            name_style,
            accent_color,
            is_host,
            player_status: PlayerSyncStatus::Ready,
            position_sec: 0.0,
            is_typing: false,
            last_seen_ms: Utc::now().timestamp_millis(),
        }
    }

    pub async fn create_room(&self) -> Result<RoomSnapshot, String> {
        // Leave any existing room cleanly before starting a new one
        self.leave_room().await;

        let secret_key = SecretKey::generate();
        let memory_lookup = MemoryLookup::new();
        let endpoint = Endpoint::builder(presets::N0)
            .secret_key(secret_key.clone())
            .address_lookup(memory_lookup)
            .relay_mode(RelayMode::Default)
            .bind()
            .await
            .map_err(|e| format!("Falha ao iniciar endpoint P2P iroh: {e}"))?;

        // Give relay discovery a brief bounded window so the invite ticket includes relay + direct addrs
        let _ = tokio::time::timeout(ONLINE_WAIT_TIMEOUT, endpoint.online()).await;

        let gossip = Gossip::builder()
            .max_message_size(MAX_WIRE_PACKET_BYTES)
            .spawn(endpoint.clone());
        let router = IrohRouter::builder(endpoint.clone())
            .accept(ALPN, gossip.clone())
            .spawn();

        let topic_bytes: [u8; 32] = rand::random();
        let topic = TopicId::from_bytes(topic_bytes);
        let room_id = format!("room_{}", hex::encode(&topic_bytes[..8]));
        let local_peer_id = endpoint.id().to_string();
        let local_addr = endpoint.addr();

        let ticket_obj = RoomTicket::new(
            room_id.clone(),
            topic,
            local_peer_id.clone(),
            vec![local_addr],
        );
        let ticket = ticket_obj.encode()?;
        let invite_uri = ticket_obj.encode_invite_uri()?;

        let topic_handle = gossip
            .subscribe(topic, vec![])
            .await
            .map_err(|e| format!("Falha ao abrir tópico gossip P2P: {e}"))?;
        let (sender, receiver) = topic_handle.split();

        let local_peer = self.build_local_peer(local_peer_id.clone(), true).await;
        let sm = RoomStateMachine::new(
            room_id.clone(),
            ticket,
            invite_uri,
            local_peer.clone(),
            local_peer_id,
        );
        let snapshot = sm.snapshot();
        let state = Arc::new(Mutex::new(sm));

        let (recv_task, heartbeat_task) = spawn_room_tasks(
            room_id.clone(),
            secret_key.clone(),
            sender.clone(),
            receiver,
            Arc::clone(&state),
            Arc::clone(&self.active),
        );

        {
            let mut guard = self.active.lock().await;
            *guard = Some(ActiveRoomRuntime {
                secret_key,
                router,
                sender,
                state,
                recv_task,
                heartbeat_task,
            });
        }

        info!(room_id = %room_id, "WatchTogether P2P room created");
        emit_room_updated(&snapshot).await;
        Ok(snapshot)
    }

    pub async fn join_room(&self, raw_ticket: &str) -> Result<RoomSnapshot, String> {
        let parsed = RoomTicket::parse(raw_ticket)?;
        let topic = parsed.topic_id()?;

        // Cleanly leave any prior room
        self.leave_room().await;

        let secret_key = SecretKey::generate();
        let memory_lookup = MemoryLookup::new();
        for addr in &parsed.peers {
            memory_lookup.add_endpoint_info(addr.clone());
        }

        let endpoint = Endpoint::builder(presets::N0)
            .secret_key(secret_key.clone())
            .address_lookup(memory_lookup)
            .relay_mode(RelayMode::Default)
            .bind()
            .await
            .map_err(|e| format!("Falha ao iniciar endpoint P2P iroh: {e}"))?;

        let _ = tokio::time::timeout(ONLINE_WAIT_TIMEOUT, endpoint.online()).await;

        let gossip = Gossip::builder()
            .max_message_size(MAX_WIRE_PACKET_BYTES)
            .spawn(endpoint.clone());
        let router = IrohRouter::builder(endpoint.clone())
            .accept(ALPN, gossip.clone())
            .spawn();

        let bootstrap_ids: Vec<_> = parsed.peers.iter().map(|p| p.id).collect();
        let topic_handle = gossip
            .subscribe(topic, bootstrap_ids)
            .await
            .map_err(|e| format!("Falha ao conectar no tópico P2P: {e}"))?;
        let (sender, receiver) = topic_handle.split();

        let local_peer_id = endpoint.id().to_string();
        let is_host = local_peer_id == parsed.host_peer_id;
        let local_peer = self.build_local_peer(local_peer_id, is_host).await;

        let encoded_ticket = parsed.encode()?;
        let invite_uri = parsed.encode_invite_uri()?;
        let sm = RoomStateMachine::new(
            parsed.room_id.clone(),
            encoded_ticket,
            invite_uri,
            local_peer.clone(),
            parsed.host_peer_id.clone(),
        );
        let snapshot = sm.snapshot();
        let state = Arc::new(Mutex::new(sm));

        // Broadcast our initial Presence immediately so peers see us join
        let presence_event = RoomEvent::Presence {
            display_name: local_peer.display_name.clone(),
            avatar_url: local_peer.avatar_url.clone(),
            avatar_decoration_url: local_peer.avatar_decoration_url.clone(),
            avatar_decoration_scale: local_peer.avatar_decoration_scale,
            nameplate_url: local_peer.nameplate_url.clone(),
            nameplate_palette_color: local_peer.nameplate_palette_color.clone(),
            profile_theme: local_peer.profile_theme.clone(),
            name_style: local_peer.name_style.clone(),
            accent_color: local_peer.accent_color.clone(),
            is_host,
            player_status: local_peer.player_status,
            position_sec: 0.0,
        };
        if let Ok(bytes) = SignedWirePacket::sign_and_encode(&secret_key, &parsed.room_id, &presence_event) {
            let _ = sender.broadcast(Bytes::from(bytes)).await;
        }

        let (recv_task, heartbeat_task) = spawn_room_tasks(
            parsed.room_id.clone(),
            secret_key.clone(),
            sender.clone(),
            receiver,
            Arc::clone(&state),
            Arc::clone(&self.active),
        );

        {
            let mut guard = self.active.lock().await;
            *guard = Some(ActiveRoomRuntime {
                secret_key,
                router,
                sender,
                state,
                recv_task,
                heartbeat_task,
            });
        }

        info!(room_id = %parsed.room_id, "Joined WatchTogether P2P room");
        emit_room_updated(&snapshot).await;
        Ok(snapshot)
    }

    pub async fn leave_room(&self) {
        let runtime = {
            let mut guard = self.active.lock().await;
            guard.take()
        };
        let Some(rt) = runtime else {
            return;
        };
        rt.recv_task.abort();
        rt.heartbeat_task.abort();
        if let Err(err) = rt.router.shutdown().await {
            debug!(%err, "iroh router shutdown returned warning");
        }
        // RAM state drops completely here — zero chat history persisted!
        socket_hub().emit("room_updated", None, json!({ "active": false, "room": null }));
        info!("Left WatchTogether P2P room and released iroh endpoint");
    }

    pub async fn current_snapshot(&self) -> Option<RoomSnapshot> {
        let state_arc = {
            let guard = self.active.lock().await;
            guard.as_ref().map(|rt| Arc::clone(&rt.state))
        }?;
        let sm = state_arc.lock().await;
        Some(sm.snapshot())
    }

    pub async fn get_inline_media(&self, id: &str) -> Option<(Vec<u8>, &'static str)> {
        let state_arc = {
            let guard = self.active.lock().await;
            guard.as_ref().map(|rt| Arc::clone(&rt.state))
        }?;
        let sm = state_arc.lock().await;
        sm.get_inline_media(id)
    }

    pub async fn send_playback_action(
        &self,
        action: &str,
        position_sec: Option<f64>,
        playback_rate: Option<f64>,
        anilist_id: Option<i32>,
        episode_number: Option<f64>,
        anime_title: Option<String>,
        anime_poster: Option<String>,
        preferred_source_id: Option<String>,
        preferred_source_name: Option<String>,
        preferred_source_requires_auth: Option<bool>,
        magnet_hash: Option<String>,
        player_status: Option<PlayerSyncStatus>,
    ) -> Result<RoomSnapshot, String> {
        let (secret_key, sender, state_arc) = self.require_active_handles().await?;

        let (room_id, event, effect, snapshot) = {
            let mut sm = state_arc.lock().await;
            let room_id = sm.room_id.clone();
            let local_id = sm.local_peer_id.clone();
            let now_ms = Utc::now().timestamp_millis();

            let event = match action {
                "play" | "pause" | "seek" => {
                    if !sm.can_peer_control_playback(&local_id) {
                        return Err("Somente o Host pode controlar a reprodução nesta sala".into());
                    }
                    let is_playing = match action {
                        "play" => true,
                        "pause" => false,
                        _ => sm.playback.as_ref().map(|p| p.is_playing).unwrap_or(false),
                    };
                    let pos = sanitize_position_sec(
                        position_sec
                            .or_else(|| sm.playback.as_ref().map(|p| p.position_sec))
                            .unwrap_or(0.0),
                    );
                    let rate = sanitize_playback_rate(
                        playback_rate
                            .or_else(|| sm.playback.as_ref().map(|p| p.playback_rate))
                            .unwrap_or(1.0),
                    );
                    let seq = sm.next_seq();
                    RoomEvent::PlaybackSync {
                        is_playing,
                        position_sec: pos,
                        playback_rate: rate,
                        sent_at_ms: now_ms,
                        seq,
                    }
                }
                "change_episode" => {
                    if !sm.can_peer_control_playback(&local_id) {
                        return Err("Somente o Host pode trocar o episódio nesta sala".into());
                    }
                    let aid = anilist_id.ok_or("anilistId obrigatório")?;
                    let ep = episode_number.ok_or("episodeNumber obrigatório")?;
                    let title = sanitize_plain_text(
                        anime_title.as_deref().unwrap_or(""),
                        MAX_ANIME_TITLE_CHARS,
                    );
                    RoomEvent::MediaChanged {
                        anilist_id: aid,
                        episode_number: ep,
                        anime_title: title,
                        anime_poster: sanitize_avatar_url(anime_poster.as_deref()),
                        preferred_source_id: preferred_source_id
                            .as_deref()
                            .and_then(|s| sanitize_identifier(s, MAX_ID_CHARS)),
                        preferred_source_name: preferred_source_name
                            .as_deref()
                            .map(|s| sanitize_plain_text(s, MAX_SOURCE_NAME_CHARS))
                            .filter(|s| !s.is_empty()),
                        preferred_source_requires_auth: preferred_source_requires_auth
                            .unwrap_or(false),
                        magnet_hash: magnet_hash.as_deref().and_then(sanitize_magnet_hash),
                    }
                }
                "player_status" => {
                    let me = sm
                        .peers
                        .get(&local_id)
                        .cloned()
                        .ok_or("local peer missing")?;
                    let next_status = player_status.unwrap_or(me.player_status);
                    let next_pos = sanitize_position_sec(position_sec.unwrap_or(me.position_sec));
                    // Keep Host's authoritative playback clock initialized & calibrated to real
                    // player position without emitting false seek notices.
                    if sm.is_local_host()
                        && matches!(
                            next_status,
                            PlayerSyncStatus::Playing | PlayerSyncStatus::Paused
                        )
                    {
                        let is_playing = next_status == PlayerSyncStatus::Playing;
                        match sm.playback.as_mut() {
                            Some(pb) if pb.sender_peer_id == local_id => {
                                pb.is_playing = is_playing;
                                pb.position_sec = next_pos;
                                pb.sent_at_ms = now_ms;
                            }
                            None => {
                                let seq = sm.next_seq();
                                sm.playback = Some(super::state::RoomPlaybackState {
                                    is_playing,
                                    position_sec: next_pos,
                                    playback_rate: sanitize_playback_rate(
                                        playback_rate.unwrap_or(1.0),
                                    ),
                                    sent_at_ms: now_ms,
                                    seq,
                                    sender_peer_id: local_id.clone(),
                                });
                            }
                            _ => {}
                        }
                    }
                    RoomEvent::Presence {
                        display_name: me.display_name,
                        avatar_url: me.avatar_url,
                        avatar_decoration_url: me.avatar_decoration_url,
                        avatar_decoration_scale: me.avatar_decoration_scale,
                        nameplate_url: me.nameplate_url,
                        nameplate_palette_color: me.nameplate_palette_color,
                        profile_theme: me.profile_theme,
                        name_style: me.name_style,
                        accent_color: me.accent_color,
                        is_host: sm.is_local_host(),
                        player_status: next_status,
                        position_sec: next_pos,
                    }
                }
                _ => return Err("Ação de playback inválida".into()),
            };

            let effect = sm
                .apply_event(&local_id, event.clone(), Instant::now())
                .map_err(|e| e.to_string())?;
            (room_id, event, effect, sm.snapshot())
        };

        let wire = SignedWirePacket::sign_and_encode(&secret_key, &room_id, &event)?;
        sender
            .broadcast(Bytes::from(wire))
            .await
            .map_err(|e| format!("Falha ao enviar evento P2P: {e}"))?;

        dispatch_effect_to_ws_and_plugins(&effect, &snapshot, true).await;
        Ok(snapshot)
    }

    pub async fn send_chat_action(
        &self,
        text: Option<String>,
        emote: Option<String>,
        media_url: Option<String>,
        inline_media_b64: Option<String>,
        reply_to_id: Option<String>,
        reaction_message_id: Option<String>,
        reaction_emoji: Option<String>,
        reaction_action: Option<ChatReactionAction>,
        is_typing: Option<bool>,
    ) -> Result<RoomSnapshot, String> {
        let (secret_key, sender, state_arc) = self.require_active_handles().await?;

        let (room_id, event, effect, snapshot) = {
            let mut sm = state_arc.lock().await;
            let room_id = sm.room_id.clone();
            let local_id = sm.local_peer_id.clone();

            let event = if text.is_some()
                || emote.is_some()
                || media_url.is_some()
                || inline_media_b64.is_some()
            {
                let clean = text
                    .as_deref()
                    .map(|t| sanitize_plain_text(t, MAX_CHAT_CHARS))
                    .unwrap_or_default();
                let clean_emote = emote
                    .as_deref()
                    .and_then(sanitize_mascot_emote)
                    .map(str::to_string);
                let clean_media = if let Some(raw_media) = media_url.as_deref() {
                    let trimmed = raw_media.trim();
                    if trimmed.is_empty() {
                        None
                    } else {
                        Some(sanitize_room_media_url(trimmed).ok_or(
                            "Link de GIF/imagem bloqueado: use HTTPS de uma CDN confiável (.gif, .webp, .png, .jpg)",
                        )?)
                    }
                } else {
                    None
                };
                let clean_inline = if let Some(raw_b64) = inline_media_b64.as_deref() {
                    let trimmed = raw_b64.trim();
                    if trimmed.is_empty() {
                        None
                    } else {
                        let (_, _, kind) = decode_and_verify_inline_media(trimmed)
                            .map_err(|e| format!("Imagem bloqueada: {e}"))?;
                        Some((trimmed.to_string(), kind))
                    }
                } else {
                    None
                };
                if clean.is_empty()
                    && clean_emote.is_none()
                    && clean_media.is_none()
                    && clean_inline.is_none()
                {
                    return Err("Mensagem vazia".into());
                }
                let (safe_media_url, safe_media_kind) = match (clean_media, &clean_inline) {
                    (Some((u, k)), _) => (Some(u), Some(k)),
                    (None, Some((_, k))) => (None, Some(*k)),
                    (None, None) => (None, None),
                };
                let safe_inline_b64 = clean_inline.map(|(b64, _)| b64);
                let now_ms = Utc::now().timestamp_millis();
                let rand_id: u64 = rand::random();
                RoomEvent::ChatMessage {
                    id: format!("msg_{now_ms}_{rand_id:016x}"),
                    text: clean,
                    emote: clean_emote,
                    media_url: safe_media_url,
                    media_kind: safe_media_kind,
                    inline_media_b64: safe_inline_b64,
                    reply_to_id: reply_to_id
                        .as_deref()
                        .and_then(|s| sanitize_identifier(s, MAX_ID_CHARS)),
                    sent_at_ms: now_ms,
                }
            } else if let (Some(mid), Some(emoji)) = (reaction_message_id, reaction_emoji) {
                let safe_mid =
                    sanitize_identifier(&mid, MAX_ID_CHARS).ok_or("messageId inválido")?;
                let safe_emoji =
                    sanitize_reaction_emoji(&emoji).ok_or("Emoji de reação não permitido")?;
                RoomEvent::ChatReaction {
                    message_id: safe_mid,
                    emoji: safe_emoji.to_string(),
                    action: reaction_action.unwrap_or(ChatReactionAction::Add),
                }
            } else if let Some(typing) = is_typing {
                RoomEvent::Typing { is_typing: typing }
            } else {
                return Err("Ação de chat inválida".into());
            };

            let effect = sm
                .apply_event(&local_id, event.clone(), Instant::now())
                .map_err(|e| e.to_string())?;
            (room_id, event, effect, sm.snapshot())
        };

        let wire = SignedWirePacket::sign_and_encode(&secret_key, &room_id, &event)?;
        sender
            .broadcast(Bytes::from(wire))
            .await
            .map_err(|e| format!("Falha ao enviar chat P2P: {e}"))?;

        dispatch_effect_to_ws_and_plugins(&effect, &snapshot, true).await;
        Ok(snapshot)
    }

    pub async fn send_moderation(
        &self,
        action: ModerationAction,
        target_peer_id: Option<String>,
        allow_guest_control: Option<bool>,
        locked: Option<bool>,
    ) -> Result<RoomSnapshot, String> {
        let (secret_key, sender, state_arc) = self.require_active_handles().await?;

        let (room_id, event, effect, snapshot) = {
            let mut sm = state_arc.lock().await;
            let room_id = sm.room_id.clone();
            let local_id = sm.local_peer_id.clone();
            if !sm.is_local_host() {
                return Err("Somente o Host pode executar ações de moderação".into());
            }
            let event = RoomEvent::Moderation {
                action,
                target_peer_id,
                allow_guest_control,
                locked,
            };
            let effect = sm
                .apply_event(&local_id, event.clone(), Instant::now())
                .map_err(|e| e.to_string())?;
            (room_id, event, effect, sm.snapshot())
        };

        let wire = SignedWirePacket::sign_and_encode(&secret_key, &room_id, &event)?;
        sender
            .broadcast(Bytes::from(wire))
            .await
            .map_err(|e| format!("Falha ao enviar moderação P2P: {e}"))?;

        dispatch_effect_to_ws_and_plugins(&effect, &snapshot, true).await;
        Ok(snapshot)
    }

    pub async fn send_queue_action(
        &self,
        action: &str,
        item_id: Option<String>,
        anilist_id: Option<i32>,
        episode_number: Option<f64>,
        anime_title: Option<String>,
        anime_poster: Option<String>,
        preferred_source_id: Option<String>,
        preferred_source_name: Option<String>,
    ) -> Result<RoomSnapshot, String> {
        let (secret_key, sender, state_arc) = self.require_active_handles().await?;

        let (room_id, events, effects, snapshot) = {
            let mut sm = state_arc.lock().await;
            let room_id = sm.room_id.clone();
            let local_id = sm.local_peer_id.clone();
            if !sm.can_peer_control_playback(&local_id) {
                return Err("Somente o Host pode editar a fila nesta sala".into());
            }

            let mut next_queue = sm.queue.clone();
            let mut play_media_evt: Option<RoomEvent> = None;

            match action {
                "add" => {
                    if next_queue.len() >= MAX_QUEUE_ITEMS {
                        return Err("A fila atingiu o limite máximo de 25 itens".into());
                    }
                    let aid = anilist_id.ok_or("anilistId obrigatório")?;
                    let ep = episode_number.ok_or("episodeNumber obrigatório")?;
                    let rand_id: u64 = rand::random();
                    let raw_item = RoomQueueItem {
                        id: format!("q_{}_{rand_id:08x}", Utc::now().timestamp_millis()),
                        anilist_id: aid,
                        episode_number: ep,
                        anime_title: anime_title.unwrap_or_default(),
                        anime_poster,
                        preferred_source_id,
                        preferred_source_name,
                        added_by_peer_id: local_id.clone(),
                    };
                    let clean = sanitize_queue_item(&raw_item, &local_id)
                        .ok_or("Item de fila inválido")?;
                    next_queue.push(clean);
                }
                "remove" => {
                    let target = item_id
                        .as_deref()
                        .and_then(|id| sanitize_identifier(id, MAX_ID_CHARS))
                        .ok_or("itemId obrigatório")?;
                    next_queue.retain(|it| it.id != target);
                }
                "clear" => {
                    next_queue.clear();
                }
                "play_next" => {
                    if next_queue.is_empty() {
                        return Err("A fila está vazia".into());
                    }
                    let next = next_queue.remove(0);
                    let prev_source = sm.media.as_ref().and_then(|m| m.preferred_source_id.clone());
                    let prev_source_name =
                        sm.media.as_ref().and_then(|m| m.preferred_source_name.clone());
                    let prev_auth = sm
                        .media
                        .as_ref()
                        .map(|m| m.preferred_source_requires_auth)
                        .unwrap_or(false);
                    let chosen_source = next.preferred_source_id.or(prev_source);
                    let chosen_source_name = next.preferred_source_name.or(prev_source_name);
                    play_media_evt = Some(RoomEvent::MediaChanged {
                        anilist_id: next.anilist_id,
                        episode_number: next.episode_number,
                        anime_title: next.anime_title,
                        anime_poster: next.anime_poster,
                        preferred_source_id: chosen_source,
                        preferred_source_name: chosen_source_name,
                        preferred_source_requires_auth: prev_auth,
                        magnet_hash: None,
                    });
                }
                _ => return Err("Ação de fila inválida".into()),
            }

            let queue_evt = RoomEvent::QueueUpdate { items: next_queue };
            let mut events = vec![queue_evt.clone()];
            let mut effects = vec![sm
                .apply_event(&local_id, queue_evt, Instant::now())
                .map_err(|e| e.to_string())?];

            if let Some(m_evt) = play_media_evt {
                effects.push(
                    sm.apply_event(&local_id, m_evt.clone(), Instant::now())
                        .map_err(|e| e.to_string())?,
                );
                events.push(m_evt);
            }
            (room_id, events, effects, sm.snapshot())
        };

        for evt in &events {
            let wire = SignedWirePacket::sign_and_encode(&secret_key, &room_id, evt)?;
            sender
                .broadcast(Bytes::from(wire))
                .await
                .map_err(|e| format!("Falha ao sincronizar fila P2P: {e}"))?;
        }
        for eff in &effects {
            dispatch_effect_to_ws_and_plugins(eff, &snapshot, true).await;
        }
        Ok(snapshot)
    }

    pub async fn send_poll_action(
        &self,
        action: &str,
        poll_id: Option<String>,
        question: Option<String>,
        options: Option<Vec<String>>,
        option_index: Option<u8>,
    ) -> Result<RoomSnapshot, String> {
        let (secret_key, sender, state_arc) = self.require_active_handles().await?;

        let (room_id, event, effect, snapshot) = {
            let mut sm = state_arc.lock().await;
            let room_id = sm.room_id.clone();
            let local_id = sm.local_peer_id.clone();
            let now_ms = Utc::now().timestamp_millis();

            let event = match action {
                "create" => {
                    let clean_q = sanitize_plain_text(
                        question.as_deref().unwrap_or(""),
                        MAX_POLL_QUESTION_CHARS,
                    );
                    if clean_q.is_empty() {
                        return Err("Informe a pergunta da enquete".into());
                    }
                    let clean_opts: Vec<String> = options
                        .unwrap_or_default()
                        .into_iter()
                        .take(MAX_POLL_OPTIONS)
                        .map(|o| sanitize_plain_text(&o, MAX_POLL_OPTION_CHARS))
                        .filter(|o| !o.is_empty())
                        .collect();
                    if clean_opts.len() < 2 {
                        return Err("Informe pelo menos 2 opções para a enquete".into());
                    }
                    let rand_id: u64 = rand::random();
                    RoomEvent::PollCreate {
                        id: format!("poll_{now_ms}_{rand_id:08x}"),
                        question: clean_q,
                        options: clean_opts,
                        sent_at_ms: now_ms,
                    }
                }
                "vote" => {
                    let pid = poll_id
                        .or_else(|| sm.active_poll.as_ref().map(|p| p.id.clone()))
                        .ok_or("Nenhuma enquete ativa")?;
                    let idx = option_index.ok_or("optionIndex obrigatório")?;
                    RoomEvent::PollVote {
                        poll_id: pid,
                        option_index: idx,
                    }
                }
                "close" => {
                    let pid = poll_id
                        .or_else(|| sm.active_poll.as_ref().map(|p| p.id.clone()))
                        .ok_or("Nenhuma enquete ativa")?;
                    RoomEvent::PollClose { poll_id: pid }
                }
                _ => return Err("Ação de enquete inválida".into()),
            };

            let effect = sm
                .apply_event(&local_id, event.clone(), Instant::now())
                .map_err(|e| e.to_string())?;
            (room_id, event, effect, sm.snapshot())
        };

        let wire = SignedWirePacket::sign_and_encode(&secret_key, &room_id, &event)?;
        sender
            .broadcast(Bytes::from(wire))
            .await
            .map_err(|e| format!("Falha ao enviar enquete P2P: {e}"))?;

        dispatch_effect_to_ws_and_plugins(&effect, &snapshot, true).await;
        Ok(snapshot)
    }

    pub async fn send_floating_reaction(
        &self,
        kind: FloatingReactionKind,
        value: String,
    ) -> Result<RoomSnapshot, String> {
        let (secret_key, sender, state_arc) = self.require_active_handles().await?;
        let safe_val = sanitize_floating_reaction(kind, &value)
            .ok_or("Reação não permitida")?
            .to_string();

        let (room_id, event, effect, snapshot) = {
            let mut sm = state_arc.lock().await;
            let room_id = sm.room_id.clone();
            let local_id = sm.local_peer_id.clone();
            let event = RoomEvent::FloatingReaction {
                kind,
                value: safe_val,
            };
            let effect = sm
                .apply_event(&local_id, event.clone(), Instant::now())
                .map_err(|e| e.to_string())?;
            (room_id, event, effect, sm.snapshot())
        };

        let wire = SignedWirePacket::sign_and_encode(&secret_key, &room_id, &event)?;
        sender
            .broadcast(Bytes::from(wire))
            .await
            .map_err(|e| format!("Falha ao enviar reação P2P: {e}"))?;

        dispatch_effect_to_ws_and_plugins(&effect, &snapshot, true).await;
        Ok(snapshot)
    }

    async fn require_active_handles(
        &self,
    ) -> Result<(SecretKey, GossipSender, Arc<Mutex<RoomStateMachine>>), String> {
        let guard = self.active.lock().await;
        let rt = guard
            .as_ref()
            .ok_or_else(|| "Nenhuma sala WatchTogether ativa".to_string())?;
        Ok((
            rt.secret_key.clone(),
            rt.sender.clone(),
            Arc::clone(&rt.state),
        ))
    }
}

fn spawn_room_tasks(
    room_id: String,
    secret_key: SecretKey,
    sender: GossipSender,
    mut receiver: GossipReceiver,
    state: Arc<Mutex<RoomStateMachine>>,
    active_slot: Arc<Mutex<Option<ActiveRoomRuntime>>>,
) -> (JoinHandle<()>, JoinHandle<()>) {
    // 1. Incoming gossip receiver loop
    let recv_room_id = room_id.clone();
    let recv_secret = secret_key.clone();
    let recv_sender = sender.clone();
    let recv_state = Arc::clone(&state);
    let recv_task = tokio::spawn(async move {
        while let Some(item) = receiver.next().await {
            match item {
                Ok(GossipEvent::Received(msg)) => {
                    let (from_peer_id, event) =
                        match SignedWirePacket::verify_and_decode(&recv_room_id, &msg.content) {
                            Ok(verified) => verified,
                            Err(reason) => {
                                warn!(reason, "Dropped untrusted/invalid WatchTogether P2P packet");
                                continue;
                            }
                        };

                    let (applied, snapshot, reply_presence, reply_media_sync) = {
                        let mut sm = recv_state.lock().await;
                        match sm.apply_event(&from_peer_id, event, Instant::now()) {
                            Ok(effect) => {
                                let is_new_join =
                                    matches!(effect, AppliedEffect::PeerUpdated(_, true));
                                let local_presence = if is_new_join {
                                    sm.peers.get(&sm.local_peer_id).map(|me| RoomEvent::Presence {
                                        display_name: me.display_name.clone(),
                                        avatar_url: me.avatar_url.clone(),
                                        avatar_decoration_url: me.avatar_decoration_url.clone(),
                                        avatar_decoration_scale: me.avatar_decoration_scale,
                                        nameplate_url: me.nameplate_url.clone(),
                                        nameplate_palette_color: me.nameplate_palette_color.clone(),
                                        profile_theme: me.profile_theme.clone(),
                                        name_style: me.name_style.clone(),
                                        accent_color: me.accent_color.clone(),
                                        is_host: sm.is_local_host(),
                                        player_status: me.player_status,
                                        position_sec: me.position_sec,
                                    })
                                } else {
                                    None
                                };
                                let host_sync_bundle = if is_new_join && sm.is_local_host() {
                                    let media_evt = sm.media.as_ref().map(|m| RoomEvent::MediaChanged {
                                        anilist_id: m.anilist_id,
                                        episode_number: m.episode_number,
                                        anime_title: m.anime_title.clone(),
                                        anime_poster: m.anime_poster.clone(),
                                        preferred_source_id: m.preferred_source_id.clone(),
                                        preferred_source_name: m.preferred_source_name.clone(),
                                        preferred_source_requires_auth: m
                                            .preferred_source_requires_auth,
                                        magnet_hash: m.magnet_hash.clone(),
                                    });
                                    let pb_evt = sm.playback.clone().map(|p| {
                                        let now_ms = Utc::now().timestamp_millis();
                                        let elapsed_sec = if p.is_playing {
                                            ((now_ms - p.sent_at_ms).max(0) as f64 / 1000.0)
                                                * p.playback_rate
                                        } else {
                                            0.0
                                        };
                                        let projected =
                                            sanitize_position_sec(p.position_sec + elapsed_sec);
                                        let seq = sm.next_seq();
                                        RoomEvent::PlaybackSync {
                                            is_playing: p.is_playing,
                                            position_sec: projected,
                                            playback_rate: p.playback_rate,
                                            sent_at_ms: now_ms,
                                            seq,
                                        }
                                    });
                                    let queue_evt = if !sm.queue.is_empty() {
                                        Some(RoomEvent::QueueUpdate {
                                            items: sm.queue.clone(),
                                        })
                                    } else {
                                        None
                                    };
                                    let poll_evt = sm.active_poll.as_ref().map(|p| {
                                        RoomEvent::PollCreate {
                                            id: p.id.clone(),
                                            question: p.question.clone(),
                                            options: p.options.clone(),
                                            sent_at_ms: p.created_at_ms,
                                        }
                                    });
                                    Some((media_evt, pb_evt, queue_evt, poll_evt))
                                } else {
                                    None
                                };
                                (Some(effect), sm.snapshot(), local_presence, host_sync_bundle)
                            }
                            Err(reason) => {
                                debug!(peer = %from_peer_id, reason, "Ignored WatchTogether P2P event");
                                (None, sm.snapshot(), None, None)
                            }
                        }
                    };

                    if let Some(presence) = reply_presence {
                        if let Ok(bytes) =
                            SignedWirePacket::sign_and_encode(&recv_secret, &recv_room_id, &presence)
                        {
                            let _ = recv_sender.broadcast(Bytes::from(bytes)).await;
                        }
                    }
                    if let Some((media_evt, pb_evt, queue_evt, poll_evt)) = reply_media_sync {
                        for evt in [media_evt, pb_evt, queue_evt, poll_evt].into_iter().flatten() {
                            if let Ok(bytes) = SignedWirePacket::sign_and_encode(
                                &recv_secret,
                                &recv_room_id,
                                &evt,
                            ) {
                                let _ = recv_sender.broadcast(Bytes::from(bytes)).await;
                            }
                        }
                    }

                    if let Some(effect) = applied {
                        let kicked_self = matches!(
                            effect,
                            AppliedEffect::PeerKicked {
                                local_was_kicked: true,
                                ..
                            }
                        );
                        dispatch_effect_to_ws_and_plugins(&effect, &snapshot, false).await;
                        if kicked_self {
                            let rt = active_slot.lock().await.take();
                            if let Some(rt) = rt {
                                rt.heartbeat_task.abort();
                                let _ = rt.router.shutdown().await;
                            }
                            socket_hub().emit(
                                "room_updated",
                                None,
                                json!({ "active": false, "kicked": true, "room": null }),
                            );
                            break;
                        }
                    }
                }
                Ok(GossipEvent::NeighborUp(peer_id)) => {
                    debug!(%peer_id, "WatchTogether P2P neighbor connected");
                    // Re-broadcast our presence so the freshly connected peer discovers us
                    let presence = {
                        let sm = recv_state.lock().await;
                        sm.peers.get(&sm.local_peer_id).map(|me| RoomEvent::Presence {
                            display_name: me.display_name.clone(),
                            avatar_url: me.avatar_url.clone(),
                            avatar_decoration_url: me.avatar_decoration_url.clone(),
                            avatar_decoration_scale: me.avatar_decoration_scale,
                            nameplate_url: me.nameplate_url.clone(),
                            nameplate_palette_color: me.nameplate_palette_color.clone(),
                            profile_theme: me.profile_theme.clone(),
                            name_style: me.name_style.clone(),
                            accent_color: me.accent_color.clone(),
                            is_host: sm.is_local_host(),
                            player_status: me.player_status,
                            position_sec: me.position_sec,
                        })
                    };
                    if let Some(evt) = presence {
                        if let Ok(bytes) =
                            SignedWirePacket::sign_and_encode(&recv_secret, &recv_room_id, &evt)
                        {
                            let _ = recv_sender.broadcast(Bytes::from(bytes)).await;
                        }
                    }
                }
                Ok(GossipEvent::NeighborDown(peer_id)) => {
                    let peer_str = peer_id.to_string();
                    let (msg_opt, snapshot) = {
                        let mut sm = recv_state.lock().await;
                        let msg = sm.mark_peer_left(&peer_str);
                        (msg, sm.snapshot())
                    };
                    if let Some(sys) = msg_opt {
                        socket_hub().emit(
                            "room_peer_event",
                            None,
                            json!({ "kind": "left", "peerId": peer_str, "message": sys }),
                        );
                        emit_room_updated(&snapshot).await;
                    }
                }
                Ok(GossipEvent::Lagged) => {
                    warn!("WatchTogether gossip receiver lagged");
                }
                Ok(_) => {}
                Err(err) => {
                    warn!(%err, "WatchTogether gossip receiver stream ended");
                    break;
                }
            }
        }
    });

    // 2. Periodic 5s heartbeat for presence & host playback sync
    let hb_task = tokio::spawn(async move {
        let mut ticker = tokio::time::interval(HEARTBEAT_INTERVAL);
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        ticker.tick().await;
        loop {
            ticker.tick().await;
            let (presence_evt, playback_evt) = {
                let mut sm = state.lock().await;
                let now_ms = Utc::now().timestamp_millis();
                let current_rate = sm
                    .playback
                    .as_ref()
                    .map(|p| p.playback_rate)
                    .unwrap_or(1.0);
                let local_id = sm.local_peer_id.clone();
                let is_local_host = sm.is_local_host();
                let presence = sm.peers.get_mut(&local_id).map(|me| {
                    if me.player_status == PlayerSyncStatus::Playing {
                        let elapsed_sec =
                            ((now_ms - me.last_seen_ms).max(0) as f64 / 1000.0) * current_rate;
                        me.position_sec = sanitize_position_sec(me.position_sec + elapsed_sec);
                        me.last_seen_ms = now_ms;
                    }
                    RoomEvent::Presence {
                        display_name: me.display_name.clone(),
                        avatar_url: me.avatar_url.clone(),
                        avatar_decoration_url: me.avatar_decoration_url.clone(),
                        avatar_decoration_scale: me.avatar_decoration_scale,
                        nameplate_url: me.nameplate_url.clone(),
                        nameplate_palette_color: me.nameplate_palette_color.clone(),
                        profile_theme: me.profile_theme.clone(),
                        name_style: me.name_style.clone(),
                        accent_color: me.accent_color.clone(),
                        is_host: is_local_host,
                        player_status: me.player_status,
                        position_sec: me.position_sec,
                    }
                });
                let pb = if is_local_host {
                    if let Some(last_pb) = sm.playback.clone() {
                        let elapsed_sec = if last_pb.is_playing {
                            ((now_ms - last_pb.sent_at_ms).max(0) as f64 / 1000.0)
                                * last_pb.playback_rate
                        } else {
                            0.0
                        };
                        let projected = sanitize_position_sec(last_pb.position_sec + elapsed_sec);
                        let seq = sm.next_seq();
                        // Keep local snapshot in lockstep with what is broadcast to peers
                        sm.playback = Some(super::state::RoomPlaybackState {
                            is_playing: last_pb.is_playing,
                            position_sec: projected,
                            playback_rate: last_pb.playback_rate,
                            sent_at_ms: now_ms,
                            seq,
                            sender_peer_id: local_id.clone(),
                        });
                        Some(RoomEvent::PlaybackSync {
                            is_playing: last_pb.is_playing,
                            position_sec: projected,
                            playback_rate: last_pb.playback_rate,
                            sent_at_ms: now_ms,
                            seq,
                        })
                    } else {
                        None
                    }
                } else {
                    None
                };
                (presence, pb)
            };

            if let Some(evt) = presence_evt {
                if let Ok(bytes) = SignedWirePacket::sign_and_encode(&secret_key, &room_id, &evt) {
                    let _ = sender.broadcast(Bytes::from(bytes)).await;
                }
            }
            if let Some(evt) = playback_evt {
                if let Ok(bytes) = SignedWirePacket::sign_and_encode(&secret_key, &room_id, &evt) {
                    let _ = sender.broadcast(Bytes::from(bytes)).await;
                }
            }
        }
    });

    (recv_task, hb_task)
}

async fn emit_room_updated(snapshot: &RoomSnapshot) {
    socket_hub().emit(
        "room_updated",
        None,
        json!({ "active": true, "room": snapshot }),
    );
}

async fn dispatch_effect_to_ws_and_plugins(
    effect: &AppliedEffect,
    snapshot: &RoomSnapshot,
    is_local: bool,
) {
    match effect {
        AppliedEffect::PeerUpdated(peer, is_new) => {
            socket_hub().emit(
                "room_peer_event",
                None,
                json!({
                    "kind": if *is_new { "joined" } else { "updated" },
                    "peer": peer,
                }),
            );
            emit_room_updated(snapshot).await;
        }
        AppliedEffect::MediaChanged(media, sys) => {
            socket_hub().emit(
                "room_playback_sync",
                None,
                json!({
                    "kind": "media_changed",
                    "isLocal": is_local,
                    "media": media,
                }),
            );
            socket_hub().emit("room_chat_message", None, json!({ "message": sys }));
            emit_room_updated(snapshot).await;
            emit_plugin_room_hook("media_changed", json!({ "media": media })).await;
        }
        AppliedEffect::PlaybackSync(pb, sys_opt) => {
            socket_hub().emit(
                "room_playback_sync",
                None,
                json!({
                    "kind": "playback_sync",
                    "isLocal": is_local,
                    "playback": pb,
                }),
            );
            if let Some(sys) = sys_opt {
                socket_hub().emit("room_chat_message", None, json!({ "message": sys }));
            }
            emit_room_updated(snapshot).await;
            emit_plugin_room_hook("playback_sync", json!({ "playback": pb })).await;
        }
        AppliedEffect::ChatMessage(msg) => {
            socket_hub().emit(
                "room_chat_message",
                None,
                json!({ "isLocal": is_local, "message": msg }),
            );
        }
        AppliedEffect::ChatReaction {
            message_id,
            emoji,
            peer_id,
            action,
            reactions,
        } => {
            socket_hub().emit(
                "room_chat_reaction",
                None,
                json!({
                    "messageId": message_id,
                    "emoji": emoji,
                    "peerId": peer_id,
                    "action": action,
                    "reactions": reactions,
                }),
            );
        }
        AppliedEffect::Typing {
            peer_id,
            display_name,
            is_typing,
        } => {
            socket_hub().emit(
                "room_typing",
                None,
                json!({
                    "peerId": peer_id,
                    "displayName": display_name,
                    "isTyping": is_typing,
                }),
            );
        }
        AppliedEffect::PeerKicked {
            target_peer_id,
            local_was_kicked,
            system_msg,
        } => {
            socket_hub().emit(
                "room_peer_event",
                None,
                json!({
                    "kind": "kicked",
                    "targetPeerId": target_peer_id,
                    "localWasKicked": local_was_kicked,
                    "message": system_msg,
                }),
            );
            emit_room_updated(snapshot).await;
        }
        AppliedEffect::HostTransferred {
            new_host_peer_id,
            system_msg,
        } => {
            socket_hub().emit(
                "room_peer_event",
                None,
                json!({
                    "kind": "host_transferred",
                    "newHostPeerId": new_host_peer_id,
                    "message": system_msg,
                }),
            );
            emit_room_updated(snapshot).await;
        }
        AppliedEffect::GuestControlChanged {
            allow_guest_control,
            system_msg,
        } => {
            socket_hub().emit(
                "room_peer_event",
                None,
                json!({
                    "kind": "guest_control_changed",
                    "allowGuestControl": allow_guest_control,
                    "message": system_msg,
                }),
            );
            emit_room_updated(snapshot).await;
        }
        AppliedEffect::RoomLockedChanged { locked, system_msg } => {
            socket_hub().emit(
                "room_peer_event",
                None,
                json!({
                    "kind": "room_locked_changed",
                    "locked": locked,
                    "message": system_msg,
                }),
            );
            emit_room_updated(snapshot).await;
        }
        AppliedEffect::QueueUpdated { items } => {
            socket_hub().emit(
                "room_queue_updated",
                None,
                json!({ "items": items }),
            );
            emit_room_updated(snapshot).await;
        }
        AppliedEffect::PollUpdated { poll, system_msg } => {
            socket_hub().emit("room_poll_updated", None, json!({ "poll": poll }));
            if let Some(sys) = system_msg {
                socket_hub().emit("room_chat_message", None, json!({ "message": sys }));
            }
            emit_room_updated(snapshot).await;
        }
        AppliedEffect::FloatingReaction {
            peer_id,
            display_name,
            accent_color,
            kind,
            value,
        } => {
            socket_hub().emit(
                "room_floating_reaction",
                None,
                json!({
                    "peerId": peer_id,
                    "displayName": display_name,
                    "accentColor": accent_color,
                    "kind": kind,
                    "value": value,
                    "isLocal": is_local,
                }),
            );
        }
    }
}

async fn emit_plugin_room_hook(event_name: &str, payload: serde_json::Value) {
    let Some(bus) = crate::plugins::global_hook_bus() else {
        return;
    };
    if !bus.has_interceptors("rooms:sync") {
        return;
    }
    let ctx = crate::plugins::PluginContext::default_for_test();
    let _ = bus
        .intercept(
            "rooms:sync",
            ctx,
            json!({ "event": event_name, "data": payload }),
            crate::plugins::hook_bus::DEFAULT_INTERCEPT_TIMEOUT_MS,
        )
        .await;
}

#[cfg(test)]
mod p2p_integration_tests {
    use super::*;
    use base64::{engine::general_purpose::STANDARD, Engine};
    use iroh::{EndpointAddr, TransportAddr};

    /// Minimal valid 1x1 PNG (67 bytes) for testing inline P2P image upload & magic-byte verification.
    const TINY_PNG: &[u8] = &[
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44,
        0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1F,
        0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x00,
        0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00, 0x00, 0x00, 0x00, 0x49,
        0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
    ];

    async fn wait_until<F, Fut>(timeout: Duration, mut pred: F) -> bool
    where
        F: FnMut() -> Fut,
        Fut: std::future::Future<Output = bool>,
    {
        let start = Instant::now();
        while start.elapsed() < timeout {
            if pred().await {
                return true;
            }
            tokio::time::sleep(Duration::from_millis(120)).await;
        }
        false
    }

    /// Real end-to-end P2P test with 2 independent `iroh` nodes simulating two users
    /// on DIFFERENT networks (stripping direct LAN IPs when a relay URL is available so QUIC
    /// traverses the external n0 relay server just like two separate CGNAT ISPs).
    #[tokio::test]
    async fn two_peers_cross_network_relay_end_to_end() {
        let host = RoomManager::new_for_test("KylHost", "#38bdf8");
        let guest = RoomManager::new_for_test("AnaGuest", "#f472b6");
        let intruder = RoomManager::new_for_test("Intruso", "#ef4444");

        // 1. Host creates room
        let host_snap = host.create_room().await.expect("host create_room");
        assert!(host_snap.is_host);

        // Simulate different networks: strip direct LAN IP addresses if relay URL is present
        let mut parsed_ticket = RoomTicket::parse(&host_snap.invite_uri).expect("parse ticket");
        let relay_only_peers: Vec<EndpointAddr> = parsed_ticket
            .peers
            .iter()
            .map(|addr| {
                let relays: Vec<TransportAddr> = addr
                    .addrs
                    .iter()
                    .filter(|a| matches!(a, TransportAddr::Relay(_)))
                    .cloned()
                    .collect();
                if relays.is_empty() {
                    addr.clone()
                } else {
                    EndpointAddr::from_parts(addr.id, relays)
                }
            })
            .collect();
        parsed_ticket.peers = relay_only_peers;
        let cross_network_uri = parsed_ticket.encode_invite_uri().expect("re-encode ticket");

        // 2. Guest joins via cross-network relay ticket
        let guest_snap = guest
            .join_room(&cross_network_uri)
            .await
            .expect("guest join_room");
        assert!(!guest_snap.is_host);

        // Wait until both peers see each other over real iroh-gossip
        let both_connected = wait_until(Duration::from_secs(12), || async {
            let h = host.current_snapshot().await;
            let g = guest.current_snapshot().await;
            matches!((h, g), (Some(hs), Some(gs)) if hs.peers.len() == 2 && gs.peers.len() == 2)
        })
        .await;
        assert!(both_connected, "Host and Guest must see each other over P2P");

        // 3. Host switches to Anime A (Frieren Ep 1 via Anitsu) + starts playback
        host.send_playback_action(
            "change_episode",
            Some(0.0),
            Some(1.0),
            Some(154587),
            Some(1.0),
            Some("Sousou no Frieren".into()),
            None,
            Some("anitsu".into()),
            Some("Twicestans".into()),
            Some(true),
            None,
            None,
        )
        .await
        .expect("host change_episode");
        host.send_playback_action(
            "play",
            Some(125.5),
            Some(1.0),
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
        )
        .await
        .expect("host play");

        let synced_media_and_pb = wait_until(Duration::from_secs(8), || async {
            let Some(gs) = guest.current_snapshot().await else {
                return false;
            };
            gs.media.as_ref().is_some_and(|m| {
                m.anilist_id == 154587
                    && m.preferred_source_id.as_deref() == Some("anitsu")
                    && m.preferred_source_requires_auth
            }) && gs
                .playback
                .as_ref()
                .is_some_and(|p| p.is_playing && (p.position_sec - 125.5).abs() < 0.1)
        })
        .await;
        assert!(
            synced_media_and_pb,
            "Guest must receive MediaChanged (source=anitsu) and PlaybackSync"
        );

        // 4. Guest sends chat + verified Tenor GIF + inline PNG upload from PC
        let png_b64 = STANDARD.encode(TINY_PNG);
        guest
            .send_chat_action(
                Some("Olha esse print!".into()),
                None,
                None,
                Some(png_b64),
                None,
                None,
                None,
                None,
                None,
            )
            .await
            .expect("guest inline PNG upload");

        // Malicious SVG inline upload MUST be rejected
        let evil_svg_b64 = STANDARD.encode(b"<svg onload=alert(1)></svg>");
        assert!(guest
            .send_chat_action(
                None,
                None,
                None,
                Some(evil_svg_b64),
                None,
                None,
                None,
                None,
                None,
            )
            .await
            .is_err());

        // Untrusted IP-grabber GIF URL MUST be rejected
        assert!(guest
            .send_chat_action(
                None,
                None,
                Some("https://evil-ip-logger.example/grab.gif".into()),
                None,
                None,
                None,
                None,
                None,
                None,
            )
            .await
            .is_err());

        // Host must receive the inline PNG and serve verified bytes from RAM
        let received_inline_png = wait_until(Duration::from_secs(8), || async {
            let Some(hs) = host.current_snapshot().await else {
                return false;
            };
            let Some(msg) = hs
                .messages
                .iter()
                .find(|m| m.text == "Olha esse print!" && m.inline_media_id.is_some())
            else {
                return false;
            };
            let media_id = msg.inline_media_id.as_deref().unwrap();
            matches!(host.get_inline_media(media_id).await, Some((bytes, "image/png")) if bytes == TINY_PNG)
        })
        .await;
        assert!(
            received_inline_png,
            "Host must receive inline PNG from Guest and serve verified image/png bytes from RAM"
        );

        // 5. Host queues a DIFFERENT anime (Apothecary Diaries Ep 5) with explicit source `animesonline`, then plays next
        host.send_queue_action(
            "add",
            None,
            Some(161645),
            Some(5.0),
            Some("Diários de uma Apotecária".into()),
            None,
            Some("animesonline".into()),
            Some("AnimesOnline".into()),
        )
        .await
        .expect("host add queue item with source");

        let guest_sees_queue = wait_until(Duration::from_secs(8), || async {
            guest.current_snapshot().await.is_some_and(|gs| {
                gs.queue.len() == 1
                    && gs.queue[0].anilist_id == 161645
                    && gs.queue[0].preferred_source_id.as_deref() == Some("animesonline")
            })
        })
        .await;
        assert!(guest_sees_queue, "Guest must see queued anime & chosen source");

        host.send_queue_action("play_next", None, None, None, None, None, None, None)
            .await
            .expect("host play_next");

        let switched_to_anime_b = wait_until(Duration::from_secs(8), || async {
            guest.current_snapshot().await.is_some_and(|gs| {
                gs.media.as_ref().is_some_and(|m| {
                    m.anilist_id == 161645
                        && (m.episode_number - 5.0).abs() < 0.01
                        && m.preferred_source_id.as_deref() == Some("animesonline")
                }) && gs.queue.is_empty()
            })
        })
        .await;
        assert!(
            switched_to_anime_b,
            "play_next must switch Guest to Anime B Ep 5 with source animesonline"
        );

        // 6. Poll + Vote across P2P
        host.send_poll_action(
            "create",
            None,
            Some("Próximo anime?".into()),
            Some(vec!["Frieren".into(), "Dandadan".into()]),
            None,
        )
        .await
        .expect("create poll");

        let guest_poll_id = wait_until(Duration::from_secs(8), || async {
            guest
                .current_snapshot()
                .await
                .and_then(|gs| gs.active_poll)
                .is_some()
        })
        .await;
        assert!(guest_poll_id, "Guest must receive active poll");
        let poll_id = guest
            .current_snapshot()
            .await
            .unwrap()
            .active_poll
            .unwrap()
            .id;
        guest
            .send_poll_action("vote", Some(poll_id), None, None, Some(1))
            .await
            .expect("guest vote");

        let host_sees_vote = wait_until(Duration::from_secs(8), || async {
            host.current_snapshot()
                .await
                .and_then(|hs| hs.active_poll)
                .is_some_and(|p| p.votes.values().any(|&v| v == 1))
        })
        .await;
        assert!(host_sees_vote, "Host must see Guest's poll vote");

        // 7. Cryptographic Host authority: Guest cannot kick Host
        assert!(guest
            .send_moderation(
                ModerationAction::Kick,
                Some(host_snap.local_peer_id.clone()),
                None,
                None,
            )
            .await
            .is_err());

        // 8. Room Lock: Host locks room -> 3rd peer ("Intruder") is NOT admitted to Host's peer list
        host.send_moderation(ModerationAction::SetLocked, None, None, Some(true))
            .await
            .expect("host lock room");
        let _ = intruder.join_room(&cross_network_uri).await;
        tokio::time::sleep(Duration::from_millis(1200)).await;
        let final_host = host.current_snapshot().await.unwrap();
        assert_eq!(
            final_host.peers.len(),
            2,
            "Locked room must reject unknown 3rd peer"
        );

        intruder.leave_room().await;
        guest.leave_room().await;
        host.leave_room().await;
    }
}
