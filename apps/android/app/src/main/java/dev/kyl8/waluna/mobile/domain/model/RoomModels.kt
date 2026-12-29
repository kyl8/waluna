package dev.kyl8.waluna.mobile.domain.model

import androidx.annotation.DrawableRes
import dev.kyl8.waluna.mobile.R
import kotlinx.serialization.Serializable

@Serializable
data class RoomPeerDto(
    val peerId: String = "",
    val displayName: String = "",
    val avatarUrl: String? = null,
    val avatarDecorationUrl: String? = null,
    val avatarDecorationScale: Float? = null,
    val nameplateUrl: String? = null,
    val nameplatePaletteColor: String? = null,
    val accentColor: String = "#e4e4e7",
    val isHost: Boolean = false,
    val playerStatus: String = "ready",
    val positionSec: Double = 0.0,
    val isTyping: Boolean = false,
    val lastSeenMs: Long = 0L,
)

@Serializable
data class RoomMediaStateDto(
    val anilistId: Int = 0,
    val episodeNumber: Double = 1.0,
    val animeTitle: String = "",
    val animePoster: String? = null,
    val preferredSourceId: String? = null,
    val preferredSourceName: String? = null,
    val preferredSourceRequiresAuth: Boolean = false,
    val magnetHash: String? = null,
    val updatedByPeerId: String = "",
    val updatedAtMs: Long = 0L,
)

@Serializable
data class RoomPlaybackStateDto(
    val isPlaying: Boolean = false,
    val positionSec: Double = 0.0,
    val playbackRate: Double = 1.0,
    val sentAtMs: Long = 0L,
    val seq: Long = 0L,
    val senderPeerId: String = "",
)

@Serializable
data class RoomChatMessageDto(
    val id: String = "",
    val senderPeerId: String = "",
    val senderName: String = "",
    val senderAvatar: String? = null,
    val senderAccent: String = "#e4e4e7",
    val text: String = "",
    val emote: String? = null,
    val mediaUrl: String? = null,
    val mediaKind: String? = null,
    val inlineMediaId: String? = null,
    val replyToId: String? = null,
    val sentAtMs: Long = 0L,
    val system: Boolean = false,
    val reactions: Map<String, List<String>> = emptyMap(),
)

@Serializable
data class RoomGifItemDto(
    val id: String = "",
    val url: String = "",
    val previewUrl: String = "",
    val title: String = "",
    val provider: String = "",
)

@Serializable
data class RoomGifCategoryDto(
    val id: String = "",
    val label: String = "",
)

@Serializable
data class RoomGifSearchResponseDto(
    val ok: Boolean = false,
    val query: String = "",
    val category: String = "",
    val categories: List<RoomGifCategoryDto> = emptyList(),
    val items: List<RoomGifItemDto> = emptyList(),
)

@Serializable
data class RoomQueueItemDto(
    val id: String = "",
    val anilistId: Int = 0,
    val episodeNumber: Double = 1.0,
    val animeTitle: String = "",
    val animePoster: String? = null,
    val preferredSourceId: String? = null,
    val preferredSourceName: String? = null,
    val addedByPeerId: String = "",
)

@Serializable
data class RoomPollStateDto(
    val id: String = "",
    val question: String = "",
    val options: List<String> = emptyList(),
    val votes: Map<String, Int> = emptyMap(),
    val createdByPeerId: String = "",
    val createdByName: String = "",
    val createdAtMs: Long = 0L,
)

@Serializable
data class RoomSnapshotDto(
    val roomId: String = "",
    val ticket: String = "",
    val inviteUri: String = "",
    val localPeerId: String = "",
    val hostPeerId: String = "",
    val isHost: Boolean = false,
    val allowGuestControl: Boolean = false,
    val locked: Boolean = false,
    val peers: List<RoomPeerDto> = emptyList(),
    val media: RoomMediaStateDto? = null,
    val playback: RoomPlaybackStateDto? = null,
    val messages: List<RoomChatMessageDto> = emptyList(),
    val queue: List<RoomQueueItemDto> = emptyList(),
    val activePoll: RoomPollStateDto? = null,
)

@Serializable
data class RoomCurrentResponseDto(
    val ok: Boolean = false,
    val active: Boolean = false,
    val data: RoomSnapshotDto? = null,
    val error: String? = null,
)

@Serializable
data class RoomMutationResponseDto(
    val ok: Boolean = false,
    val roomId: String? = null,
    val ticket: String? = null,
    val inviteUri: String? = null,
    val isHost: Boolean? = null,
    val data: RoomSnapshotDto? = null,
    val error: String? = null,
)

@Serializable
data class JoinRoomRequestDto(
    val ticket: String,
)

@Serializable
data class RoomPlaybackRequestDto(
    val action: String,
    val positionSec: Double? = null,
    val playbackRate: Double? = null,
    val anilistId: Int? = null,
    val episodeNumber: Double? = null,
    val animeTitle: String? = null,
    val animePoster: String? = null,
    val preferredSourceId: String? = null,
    val preferredSourceName: String? = null,
    val preferredSourceRequiresAuth: Boolean? = null,
    val magnetHash: String? = null,
    val playerStatus: String? = null,
)

@Serializable
data class RoomChatRequestDto(
    val text: String? = null,
    val emote: String? = null,
    val mediaUrl: String? = null,
    val inlineMediaB64: String? = null,
    val replyToId: String? = null,
    val reactionMessageId: String? = null,
    val reactionEmoji: String? = null,
    val reactionAction: String? = null,
    val isTyping: Boolean? = null,
)

@Serializable
data class RoomModerationRequestDto(
    val action: String,
    val targetPeerId: String? = null,
    val allowGuestControl: Boolean? = null,
    val locked: Boolean? = null,
)

@Serializable
data class RoomQueueRequestDto(
    val action: String,
    val itemId: String? = null,
    val anilistId: Int? = null,
    val episodeNumber: Double? = null,
    val animeTitle: String? = null,
    val animePoster: String? = null,
    val preferredSourceId: String? = null,
    val preferredSourceName: String? = null,
)

@Serializable
data class RoomPollRequestDto(
    val action: String,
    val pollId: String? = null,
    val question: String? = null,
    val options: List<String>? = null,
    val optionIndex: Int? = null,
)

@Serializable
data class RoomFloatingReactionRequestDto(
    val kind: String,
    val value: String,
)

data class WalunaMascotEmote(
    val id: String,
    val label: String,
    @param:DrawableRes val drawableRes: Int,
)

object RoomProtocolSupport {
    val ALLOWED_REACTIONS: List<String> = listOf("👍", "❤️", "😂", "😮", "🔥", "😢", "👏", "✨")

    val ALLOWED_MASCOT_EMOTES: List<WalunaMascotEmote> = listOf(
        WalunaMascotEmote("confused", "Confusa", R.drawable.waluna_emote_confused),
        WalunaMascotEmote("sad", "Triste", R.drawable.waluna_emote_sad),
        WalunaMascotEmote("sleepy", "Com sono", R.drawable.waluna_mascot_sleepy),
        WalunaMascotEmote("uneasy", "Tensa", R.drawable.waluna_emote_uneasy),
        WalunaMascotEmote("distant", "Distante", R.drawable.waluna_mascot_distant),
        WalunaMascotEmote("closed-eyes", "Serena", R.drawable.waluna_emote_closed_eyes),
    )

    private val ROOM_URI_REGEX = Regex("^waluna://room/([A-Za-z0-9_-]{8,4096})$", RegexOption.IGNORE_CASE)
    private val RAW_TICKET_REGEX = Regex("^[A-Za-z0-9_-]{8,4096}$")
    private val SAFE_SOURCE_ID_REGEX = Regex("^[A-Za-z0-9._-]{1,64}$")

    private val ALLOWED_MEDIA_HOSTS: Set<String> = setOf(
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
    )

    private val ALLOWED_MEDIA_EXTS: List<String> = listOf(
        ".gif", ".webp", ".png", ".jpg", ".jpeg", ".avif",
    )

    /** Mirrors the Rust backend CDN allowlist + raster extension policy strictly. */
    fun validateSafeRoomMediaUrl(raw: String?): String? {
        val trimmed = raw?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > 512) return null
        if (trimmed.any { it.isWhitespace() || it.code < 0x20 || it in "<>\"'\\`" }) return null
        val rawLower = trimmed.lowercase()
        if (rawLower.contains("..") || rawLower.contains("%2e") || rawLower.contains("%2f") ||
            rawLower.contains("%5c") || rawLower.contains("%00")
        ) return null
        val uri = runCatching { java.net.URI(trimmed) }.getOrNull() ?: return null
        if (!uri.scheme.equals("https", ignoreCase = true)) return null
        if (!uri.userInfo.isNullOrEmpty()) return null
        if (uri.port != -1 && uri.port != 443) return null
        val host = uri.host?.lowercase().orEmpty()
        if (host !in ALLOWED_MEDIA_HOSTS) return null
        val lowerPath = (uri.rawPath ?: "").lowercase()
        if (lowerPath.contains("..") || lowerPath.contains("%2e") || lowerPath.contains("%2f") ||
            lowerPath.contains("%5c") || lowerPath.contains("%00")
        ) return null
        if (ALLOWED_MEDIA_EXTS.none { lowerPath.endsWith(it) }) return null
        return trimmed
    }

    /** Routes validated room media strictly through the hardened magic-byte Rust proxy. */
    fun proxyMediaPath(raw: String?): String? {
        val safe = validateSafeRoomMediaUrl(raw) ?: return null
        val encoded = java.net.URLEncoder.encode(safe, Charsets.UTF_8.name()).replace("+", "%20")
        return "/rooms/media/proxy?url=$encoded"
    }

    /** Routes ephemeral RAM-only inline P2P images through the hardened Rust endpoint. */
    fun inlineMediaPath(inlineMediaId: String?): String? {
        val safe = sanitizeSourceSlug(inlineMediaId) ?: return null
        return "/rooms/media/inline/$safe"
    }

    fun findMascotEmote(id: String?): WalunaMascotEmote? {
        if (id.isNullOrBlank()) return null
        return ALLOWED_MASCOT_EMOTES.firstOrNull { it.id == id }
    }

    /** Strictly validates `waluna://room/<ticket>` or raw base64url ticket. */
    fun extractValidRoomTicket(input: String): String? {
        val trimmed = input.trim()
        if (trimmed.isEmpty() || trimmed.length > 4120) return null
        ROOM_URI_REGEX.matchEntire(trimmed)?.groupValues?.getOrNull(1)?.let { return it }
        if (RAW_TICKET_REGEX.matches(trimmed)) return trimmed
        return null
    }

    fun sanitizeSourceSlug(raw: String?): String? {
        val trimmed = raw?.trim().orEmpty()
        return trimmed.takeIf { SAFE_SOURCE_ID_REGEX.matches(it) }
    }

    fun formatDurationSec(seconds: Double): String {
        if (!seconds.isFinite() || seconds < 0.0) return "0:00"
        val total = seconds.toLong()
        val hrs = total / 3600L
        val mins = (total % 3600L) / 60L
        val secs = total % 60L
        return if (hrs > 0L) {
            "%d:%02d:%02d".format(hrs, mins, secs)
        } else {
            "%d:%02d".format(mins, secs)
        }
    }
}

sealed interface RoomTextToken {
    data class Plain(val text: String) : RoomTextToken
    data class Spoiler(val text: String) : RoomTextToken
    data class Timestamp(val label: String, val seconds: Int) : RoomTextToken
    data class Mention(val label: String) : RoomTextToken
}

object RoomRichTextParser {
    private val TOKEN_REGEX = Regex(
        """\|\|([^|\n]{1,220})\|\||(?<![\w:/])(\d{1,2}:\d{2}(?::\d{2})?)(?!\d)|(?<!\w)(@[A-Za-z0-9_.-]{1,32})""",
    )

    fun parse(input: String): List<RoomTextToken> {
        if (input.isEmpty()) return emptyList()
        val out = mutableListOf<RoomTextToken>()
        var lastIndex = 0
        for (match in TOKEN_REGEX.findAll(input)) {
            if (match.range.first > lastIndex) {
                out.add(RoomTextToken.Plain(input.substring(lastIndex, match.range.first)))
            }
            val spoiler = match.groups[1]?.value
            val timestamp = match.groups[2]?.value
            val mention = match.groups[3]?.value
            when {
                spoiler != null -> out.add(RoomTextToken.Spoiler(spoiler))
                timestamp != null -> {
                    val secs = parseTimestampSeconds(timestamp)
                    if (secs != null) {
                        out.add(RoomTextToken.Timestamp(timestamp, secs))
                    } else {
                        out.add(RoomTextToken.Plain(timestamp))
                    }
                }
                mention != null -> out.add(RoomTextToken.Mention(mention))
                else -> out.add(RoomTextToken.Plain(match.value))
            }
            lastIndex = match.range.last + 1
        }
        if (lastIndex < input.length) {
            out.add(RoomTextToken.Plain(input.substring(lastIndex)))
        }
        return out
    }

    fun parseTimestampSeconds(raw: String): Int? {
        val parts = raw.trim().split(':').mapNotNull { it.toIntOrNull() }
        return when (parts.size) {
            2 -> if (parts[1] in 0..59 && parts[0] in 0..599) parts[0] * 60 + parts[1] else null
            3 -> if (parts[1] in 0..59 && parts[2] in 0..59 && parts[0] in 0..23) {
                parts[0] * 3600 + parts[1] * 60 + parts[2]
            } else null
            else -> null
        }
    }
}
