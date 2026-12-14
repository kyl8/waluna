package dev.kyl8.waluna.mobile.player

import dev.kyl8.waluna.mobile.domain.model.SourceStream
import dev.kyl8.waluna.mobile.domain.model.SourceStreamsResponse
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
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
data class NativeQualityOption(
    val id: String,
    val label: String,
    val streamPath: String,
    val height: Int = 0,
    val modeHint: String = "auto",
)

@Serializable
data class NativeSkipSegment(
    val kind: String,
    val label: String,
    val startMs: Long,
    val endMs: Long,
) {
    fun toSkipSegment(): SkipSegment = SkipSegment(
        kind = kind,
        label = label,
        startMs = startMs,
        endMs = endMs,
    )
}

@Serializable
data class NativePlayerOpenPayload(
    val playbackId: String,
    val anilistId: Int = 0,
    val malId: Int? = null,
    val searchTitle: String? = null,
    val infoSource: String? = null,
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
    val selectedQualityId: String? = null,
    val qualities: List<NativeQualityOption> = emptyList(),
    val sourceSkips: List<NativeSkipSegment> = emptyList(),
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

        internal fun allowedStreamPath(value: String): Boolean {
            if (value.isBlank() || !value.startsWith('/') || value.startsWith("//") || value.contains("://") || value.contains('\\')) return false
            val route = value.removePrefix("/api").substringBefore('?')
            return route == "/stream" || route.startsWith("/stream/") ||
                route.startsWith("/sources/") || route.startsWith("/torrents/")
        }
    }
}

private fun parseQualityHeight(label: String): Int {
    val normalized = label.uppercase(Locale.ROOT).trim()
    val numeric = Regex("""(\d{3,4})""").find(normalized)?.groupValues?.getOrNull(1)?.toIntOrNull()
    if (numeric != null && numeric > 0) return numeric
    return when (normalized) {
        "F-HD", "FHD", "FULLHD" -> 1080
        "HD" -> 720
        "SD" -> 480
        else -> 360
    }
}

suspend fun buildNativeQualityOptions(
    resolved: SourceStreamsResponse,
    toRelativePath: suspend (String) -> String,
): Pair<List<NativeQualityOption>, String?> {
    val byPath = linkedMapOf<String, NativeQualityOption>()
    val seenLabels = hashSetOf<String>()
    suspend fun pushOption(rawLabel: String?, rawUrl: String, streamType: String?) {
        val relativePath = runCatching { toRelativePath(rawUrl) }.getOrNull()?.trim().orEmpty()
        if (!NativePlayerOpenPayload.allowedStreamPath(relativePath) || byPath.containsKey(relativePath)) return
        val baseLabel = rawLabel?.trim()?.takeIf(String::isNotEmpty) ?: "Auto"
        var label = baseLabel
        var suffix = 2
        while (!seenLabels.add(label)) {
            label = "$baseLabel ($suffix)"
            suffix++
        }
        val modeHint = if (streamType.equals("hls", ignoreCase = true) || relativePath.contains(".m3u8")) "hls" else "auto"
        byPath[relativePath] = NativeQualityOption(
            id = label,
            label = label,
            streamPath = relativePath,
            height = parseQualityHeight(baseLabel),
            modeHint = modeHint,
        )
    }

    for (stream in resolved.streams) {
        val label = stream.quality?.takeIf(String::isNotBlank)
            ?: stream.resolution?.takeIf(String::isNotBlank)
            ?: stream.title?.takeIf(String::isNotBlank)
        pushOption(label, stream.url, stream.streamType)
    }
    for ((label, url) in resolved.qualities) {
        pushOption(label, url, null)
    }

    val sorted = byPath.values.sortedByDescending { it.height }
    val activePath = resolved.url?.let { runCatching { toRelativePath(it) }.getOrNull() }
    val selectedId = sorted.firstOrNull { it.streamPath == activePath }?.id ?: sorted.firstOrNull()?.id
    return sorted to selectedId
}

private val OPENING_CHAPTER_RE = Regex("""^(?:op|opening|intro|abertura)(?:\s*\d+)?$""", RegexOption.IGNORE_CASE)

fun extractSourceSkips(streams: List<SourceStream>): List<NativeSkipSegment> {
    for (stream in streams) {
        val raw = stream.raw ?: continue
        val chapters = raw["chapters"]?.runCatching { jsonArray }?.getOrNull()
        if (chapters != null) {
            for (entry in chapters) {
                val obj = entry.runCatching { jsonObject }.getOrNull() ?: continue
                val label = (obj["title"] ?: obj["type"] ?: obj["name"])
                    ?.runCatching { jsonPrimitive.contentOrNull }
                    ?.getOrNull()
                    ?.trim()
                    .orEmpty()
                if (!OPENING_CHAPTER_RE.matches(label)) continue
                val startSec = (obj["start"] ?: obj["startTime"] ?: obj["begin"] ?: obj["time"])
                    ?.runCatching { jsonPrimitive.doubleOrNull }
                    ?.getOrNull()
                val endSec = (obj["end"] ?: obj["endTime"] ?: obj["stop"])
                    ?.runCatching { jsonPrimitive.doubleOrNull }
                    ?.getOrNull()
                if (startSec != null && endSec != null && startSec >= 0.0 && (endSec - startSec) in 10.0..180.0) {
                    return listOf(
                        NativeSkipSegment(
                            kind = "op",
                            label = "Pular abertura",
                            startMs = (startSec * 1_000.0).toLong(),
                            endMs = (endSec * 1_000.0).toLong(),
                        ),
                    )
                }
            }
        }
        for (key in listOf("opening", "intro", "op")) {
            val obj = raw[key]?.runCatching { jsonObject }?.getOrNull() ?: continue
            val startSec = (obj["start"] ?: obj["startTime"])
                ?.runCatching { jsonPrimitive.doubleOrNull }
                ?.getOrNull()
            val endSec = (obj["end"] ?: obj["endTime"])
                ?.runCatching { jsonPrimitive.doubleOrNull }
                ?.getOrNull()
            if (startSec != null && endSec != null && startSec >= 0.0 && (endSec - startSec) in 10.0..180.0) {
                return listOf(
                    NativeSkipSegment(
                        kind = "op",
                        label = "Pular abertura",
                        startMs = (startSec * 1_000.0).toLong(),
                        endMs = (endSec * 1_000.0).toLong(),
                    ),
                )
            }
        }
    }
    return emptyList()
}
