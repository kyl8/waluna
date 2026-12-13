package dev.kyl8.waluna.mobile.player

import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.json.JSONObject
import java.security.MessageDigest
import java.util.Locale

@Serializable
data class NativeEpisode(
    val id: String,
    val number: Double,
    val numberDisplay: String? = null,
    val title: String,
    val image: String? = null,
    val description: String? = null,
    val duration: String? = null,
)

@Serializable
data class NativeSubtitle(
    val id: String,
    val label: String,
    val language: String? = null,
    val src: String,
    val kind: String? = null,
    val codecName: String? = null,
)

@Serializable
data class NativeAudioTrack(
    val id: String,
    val label: String,
    val language: String? = null,
)

@Serializable
data class NativePlayerOpenPayload(
    val playbackId: String,
    val anilistId: Int = 0,
    val malId: Int? = null,
    val sourceId: String? = null,
    val poster: String? = null,
    val banner: String? = null,
    val totalEpisodes: Int? = null,
    val streamPath: String,
    val modeHint: String = "auto",
    val durationMs: Long = 0,
    val directStreamId: String? = null,
    val directStreamFileIndex: Int? = null,
    val title: String,
    val episodeTitle: String = "",
    val startMs: Long = 0,
    val autoplay: Boolean = true,
    val episodes: List<NativeEpisode> = emptyList(),
    val currentEpisodeIndex: Int = 0,
    val subtitles: List<NativeSubtitle> = emptyList(),
    val audioTracks: List<NativeAudioTrack> = emptyList(),
) {
    init {
        require(allowedStreamPath(streamPath)) { "streamPath inválido" }
        require(modeHint in setOf("auto", "direct", "hls")) { "modeHint inválido" }
    }

    fun toJsonString(): String = codec.encodeToString(this)

    companion object {
        private val codec = Json { ignoreUnknownKeys = true; explicitNulls = false }

        private const val MAX_PLAYBACK_ID = 160

        /** Compact, deterministic id (<= 65 chars) — raw episode ids/paths can be huge (e.g. Anitsu file paths). */
        fun buildPlaybackId(prefix: String, vararg parts: Any?): String {
            val raw = parts.joinToString("|") { it?.toString().orEmpty() }
            val digest = MessageDigest.getInstance("SHA-256").digest(raw.toByteArray())
                .joinToString("") { "%02x".format(Locale.ROOT, it) }.take(32)
            val safePrefix = prefix.filter { it.isLetterOrDigit() || it == '-' || it == '_' }.take(32).ifEmpty { "play" }
            return "$safePrefix-$digest"
        }

        fun normalizePlaybackId(value: String): String {
            val id = value.trim()
            return if (id.isNotEmpty() && id.length <= MAX_PLAYBACK_ID && id.none(Char::isISOControl)) id
            else buildPlaybackId("player", id)
        }

        fun fromJsonString(raw: String): NativePlayerOpenPayload {
            val element = codec.parseToJsonElement(raw).jsonObject
            val rawId = element["playbackId"]?.runCatching { jsonPrimitive.contentOrNull }?.getOrNull().orEmpty()
            val normalizedElement = JsonObject(
                element.toMutableMap().apply {
                    put("playbackId", JsonPrimitive(normalizePlaybackId(rawId)))
                },
            )
            return codec.decodeFromJsonElement(serializer(), normalizedElement).let { request ->
                request.copy(
                    currentEpisodeIndex = request.currentEpisodeIndex.coerceIn(0, (request.episodes.size - 1).coerceAtLeast(0)),
                    startMs = request.startMs.coerceAtLeast(0),
                    durationMs = request.durationMs.coerceAtLeast(0),
                )
            }
        }

        fun fromJson(payload: JSONObject): NativePlayerOpenPayload =
            fromJsonString(payload.toString())

        private fun allowedStreamPath(value: String): Boolean {
            if (value.isBlank() || !value.startsWith('/') || value.startsWith("//") || value.contains("://") || value.contains('\\')) return false
            val route = value.removePrefix("/api").substringBefore('?')
            return route == "/stream" || route.startsWith("/stream/") ||
                route.startsWith("/sources/") || route.startsWith("/torrents/")
        }
    }
}
