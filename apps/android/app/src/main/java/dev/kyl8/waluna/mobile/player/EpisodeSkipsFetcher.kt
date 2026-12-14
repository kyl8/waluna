package dev.kyl8.waluna.mobile.player

import io.ktor.client.HttpClient
import io.ktor.client.plugins.timeout
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.parameter
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.http.isSuccess
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.util.Locale
import kotlin.math.abs
import kotlin.math.min
import kotlin.math.roundToInt

class EpisodeSkipsFetcher(
    private val http: HttpClient,
    private val json: Json,
) {
    suspend fun fetchSkips(
        payload: NativePlayerOpenPayload,
        durationMs: Long,
    ): List<SkipSegment> {
        val durationSec = durationMs / 1_000.0
        if (!durationSec.isFinite() || durationSec <= 0.0) return emptyList()
        val episode = resolveEpisodeNumber(payload) ?: return emptyList()
        val isTmdb = payload.infoSource?.equals("tmdb", ignoreCase = true) == true
        var anilistId = if (!isTmdb) payload.anilistId.takeIf { it > 0 } else null
        var malId = payload.malId?.takeIf { it > 0 }
        if (anilistId != null && malId == null) {
            malId = resolveMalIdFromAniList(anilistId)
        }
        if (anilistId == null || malId == null) {
            val titles = listOfNotNull(payload.searchTitle, payload.title)
                .map { it.trim() }
                .filter { it.isNotEmpty() && !it.equals("Sem título", ignoreCase = true) }
                .distinct()
            for (searchTitle in titles) {
                val resolved = resolveIdsByTitleFromAniList(searchTitle)
                if (resolved != null) {
                    if (anilistId == null) anilistId = resolved.first
                    malId = malId ?: resolved.second
                    break
                }
            }
        }
        if (malId == null && anilistId == null) return emptyList()

        val found = linkedMapOf<String, SkipSegment>()
        if (malId != null) {
            for (length in listOf(durationSec, 0.0)) {
                val raw = fetchAniSkipRaw(malId, episode, length) ?: break
                if (raw.status == 404) continue
                if (raw.status !in 200..299) break
                val parsed = parseAniSkipResponse(
                    body = raw.body,
                    durationSec = durationSec,
                    requireNonZeroLength = length == 0.0,
                    json = json,
                )
                parsed.forEach { segment -> found.putIfAbsent(segment.kind, segment) }
                if (found.isNotEmpty()) break
            }
        }
        if (found.size < 2 && anilistId != null) {
            val raw = fetchAnimeSkipRaw(anilistId)
            if (raw != null) {
                parseAnimeSkipResponse(
                    body = raw,
                    episode = episode,
                    durationSec = durationSec,
                    json = json,
                ).forEach { segment -> found.putIfAbsent(segment.kind, segment) }
            }
        }
        return found.values.toList()
    }

    private suspend fun resolveMalIdFromAniList(anilistId: Int): Int? {
        return try {
            val response = http.post(ANILIST_GRAPHQL_URL) {
                timeout {
                    connectTimeoutMillis = REQUEST_TIMEOUT_MS
                    requestTimeoutMillis = REQUEST_TIMEOUT_MS
                    socketTimeoutMillis = REQUEST_TIMEOUT_MS
                }
                contentType(ContentType.Application.Json)
                setBody(
                    AniListGraphQlRequest(
                        query = ANILIST_MAL_ID_QUERY,
                        variables = mapOf("id" to anilistId),
                    ),
                )
            }
            if (!response.status.isSuccess()) {
                null
            } else {
                val decoded = json.decodeFromString<AniListMalResponse>(response.bodyAsText())
                decoded.data?.media?.idMal?.takeIf { it > 0 }
            }
        } catch (error: Throwable) {
            if (error is CancellationException) throw error
            null
        }
    }

    private suspend fun resolveIdsByTitleFromAniList(title: String): Pair<Int?, Int?>? {
        return try {
            val response = http.post(ANILIST_GRAPHQL_URL) {
                timeout {
                    connectTimeoutMillis = REQUEST_TIMEOUT_MS
                    requestTimeoutMillis = REQUEST_TIMEOUT_MS
                    socketTimeoutMillis = REQUEST_TIMEOUT_MS
                }
                contentType(ContentType.Application.Json)
                setBody(
                    GraphQlRequest(
                        query = ANILIST_SEARCH_IDS_QUERY,
                        variables = mapOf("search" to title),
                    ),
                )
            }
            if (!response.status.isSuccess()) {
                null
            } else {
                val decoded = json.decodeFromString<AniListMalResponse>(response.bodyAsText())
                val media = decoded.data?.media ?: return null
                val aid = media.id?.takeIf { it > 0 }
                val mid = media.idMal?.takeIf { it > 0 }
                if (aid == null && mid == null) null else (aid to mid)
            }
        } catch (error: Throwable) {
            if (error is CancellationException) throw error
            null
        }
    }

    private suspend fun fetchAniSkipRaw(malId: Int, episode: Int, episodeLengthSec: Double): RawHttpResponse? = try {
        val response = http.get("$ANISKIP_BASE_URL/$malId/$episode") {
            timeout {
                connectTimeoutMillis = REQUEST_TIMEOUT_MS
                requestTimeoutMillis = REQUEST_TIMEOUT_MS
                socketTimeoutMillis = REQUEST_TIMEOUT_MS
            }
            parameter("episodeLength", String.format(Locale.ROOT, "%.3f", episodeLengthSec))
            parameter("types", "op")
            parameter("types", "ed")
        }
        RawHttpResponse(response.status.value, response.bodyAsText())
    } catch (error: Throwable) {
        if (error is CancellationException) throw error
        null
    }

    private suspend fun fetchAnimeSkipRaw(anilistId: Int): String? = try {
        val response = http.post(ANIMESKIP_GRAPHQL_URL) {
            timeout {
                connectTimeoutMillis = REQUEST_TIMEOUT_MS
                requestTimeoutMillis = REQUEST_TIMEOUT_MS
                socketTimeoutMillis = REQUEST_TIMEOUT_MS
            }
            contentType(ContentType.Application.Json)
            header("X-Client-ID", ANIMESKIP_PUBLIC_CLIENT)
            setBody(
                GraphQlRequest(
                    query = ANIMESKIP_QUERY,
                    variables = mapOf("id" to anilistId.toString()),
                ),
            )
        }
        if (response.status.isSuccess()) response.bodyAsText() else null
    } catch (error: Throwable) {
        if (error is CancellationException) throw error
        null
    }

    private data class RawHttpResponse(val status: Int, val body: String)

    @Serializable
    private data class GraphQlRequest(
        val query: String,
        val variables: Map<String, String>,
    )

    @Serializable
    private data class AniListGraphQlRequest(
        val query: String,
        val variables: Map<String, Int>,
    )

    @Serializable
    private data class AniListMalResponse(
        val data: AniListMalData? = null,
    )

    @Serializable
    private data class AniListMalData(
        @kotlinx.serialization.SerialName("Media") val media: AniListMalMedia? = null,
    )

    @Serializable
    private data class AniListMalMedia(
        val id: Int? = null,
        val idMal: Int? = null,
    )

    companion object {
        private const val REQUEST_TIMEOUT_MS = 5_000L
        private const val ANISKIP_BASE_URL = "https://api.aniskip.com/v2/skip-times"
        private const val ANIMESKIP_GRAPHQL_URL = "https://api.anime-skip.com/graphql"
        private const val ANILIST_GRAPHQL_URL = "https://graphql.anilist.co"
        private const val ANIMESKIP_PUBLIC_CLIENT = "ZGfO0sMF3eCwLYf8yMSCJjlynwNGRXWE"
        private const val ANILIST_MAL_ID_QUERY = "query(\$id: Int) { Media(id: \$id, type: ANIME) { idMal } }"
        private const val ANILIST_SEARCH_IDS_QUERY = "query(\$search: String) { Media(search: \$search, type: ANIME) { id idMal } }"
        private const val ANIMESKIP_QUERY = """query WalunaSkipTimes(${'$'}id: String!) {
            findShowsByExternalId(service: ANILIST, serviceId: ${'$'}id) {
                episodes { number absoluteNumber baseDuration timestamps { at type { name } } }
            }
        }"""
        private val EPISODE_TITLE_REGEX = Regex("""(?i)(?:epis[oó]dio|episode|ep\.?|\bE)\s*0*(\d{1,4})\b""")
    }
}

@Serializable
private data class AniSkipEnvelope(
    val results: List<AniSkipItem> = emptyList(),
)

@Serializable
private data class AniSkipItem(
    val skipType: String? = null,
    val episodeLength: Double? = null,
    val interval: AniSkipInterval? = null,
)

@Serializable
private data class AniSkipInterval(
    val startTime: Double? = null,
    val endTime: Double? = null,
)

@Serializable
private data class AnimeSkipEnvelope(
    val data: AnimeSkipData? = null,
)

@Serializable
private data class AnimeSkipData(
    val findShowsByExternalId: List<AnimeSkipShow> = emptyList(),
)

@Serializable
private data class AnimeSkipShow(
    val episodes: List<AnimeSkipEpisode> = emptyList(),
)

@Serializable
private data class AnimeSkipEpisode(
    val number: String? = null,
    val absoluteNumber: String? = null,
    val baseDuration: Double? = null,
    val timestamps: List<AnimeSkipTimestamp> = emptyList(),
)

@Serializable
private data class AnimeSkipTimestamp(
    val at: Double = Double.NaN,
    val type: AnimeSkipTimestampType? = null,
)

@Serializable
private data class AnimeSkipTimestampType(
    val name: String? = null,
)

internal fun resolveEpisodeNumber(payload: NativePlayerOpenPayload): Int? {
    val listed = payload.episodes.getOrNull(payload.currentEpisodeIndex)?.number
    if (listed != null && listed.isFinite() && listed > 0.0) {
        val rounded = listed.roundToInt()
        if (abs(listed - rounded) < 0.01 && rounded > 0) return rounded
    }
    val match = Regex("""(?i)(?:epis[oó]dio|episode|ep\.?|\bE)\s*0*(\d{1,4})\b""")
        .find(payload.episodeTitle)
    return match?.groupValues?.getOrNull(1)?.toIntOrNull()?.takeIf { it > 0 }
}

internal fun parseAniSkipResponse(
    body: String,
    durationSec: Double,
    requireNonZeroLength: Boolean,
    json: Json = Json { ignoreUnknownKeys = true; isLenient = true },
): List<SkipSegment> {
    if (!durationSec.isFinite() || durationSec <= 0.0) return emptyList()
    val envelope = runCatching { json.decodeFromString<AniSkipEnvelope>(body) }.getOrNull() ?: return emptyList()
    val out = linkedMapOf<String, SkipSegment>()
    for (item in envelope.results) {
        val kind = item.skipType ?: continue
        if (kind != "op" && kind != "ed") continue
        val epLen = item.episodeLength
        if (requireNonZeroLength && (epLen == null || epLen <= 0.0)) continue
        if (!matchesDuration(epLen, durationSec)) continue
        val segment = buildSkipSegment(
            kind = kind,
            startSec = item.interval?.startTime,
            endSec = item.interval?.endTime,
            durationSec = durationSec,
        ) ?: continue
        out.putIfAbsent(kind, segment)
    }
    return out.values.toList()
}

internal fun parseAnimeSkipResponse(
    body: String,
    episode: Int,
    durationSec: Double,
    json: Json = Json { ignoreUnknownKeys = true; isLenient = true },
): List<SkipSegment> {
    if (episode <= 0 || !durationSec.isFinite() || durationSec <= 0.0) return emptyList()
    val envelope = runCatching { json.decodeFromString<AnimeSkipEnvelope>(body) }.getOrNull() ?: return emptyList()
    val episodes = envelope.data?.findShowsByExternalId.orEmpty().flatMap { it.episodes }
    val bestMatch = episodes
        .filter { entry ->
            val num = (entry.absoluteNumber?.takeIf(String::isNotBlank) ?: entry.number)?.toDoubleOrNull()
            num != null && abs(num - episode.toDouble()) < 0.01 && matchesDuration(entry.baseDuration, durationSec)
        }
        .minByOrNull { abs((it.baseDuration ?: durationSec) - durationSec) }
        ?: return emptyList()
    val points = bestMatch.timestamps
        .filter { it.at.isFinite() }
        .sortedBy { it.at }
    val out = linkedMapOf<String, SkipSegment>()
    points.forEachIndexed { index, point ->
        val label = point.type?.name?.trim()?.lowercase(Locale.ROOT) ?: return@forEachIndexed
        val nextAt = points.getOrNull(index + 1)?.at
        when (label) {
            "intro", "opening" -> {
                buildSkipSegment("op", point.at, nextAt, durationSec)?.let { out.putIfAbsent("op", it) }
            }
            "credits", "outro", "ending" -> {
                buildSkipSegment("ed", point.at, nextAt ?: durationSec, durationSec)?.let { out.putIfAbsent("ed", it) }
            }
        }
    }
    return out.values.toList()
}

/** Prefers remote catalog intervals per kind (`op` / `ed`) and fills gaps from embedded file chapters. */
internal fun mergeSkipSegments(
    remote: List<SkipSegment>,
    chapters: List<SkipSegment>,
): List<SkipSegment> {
    val merged = linkedMapOf<String, SkipSegment>()
    remote.forEach { merged.putIfAbsent(it.kind, it) }
    chapters.forEach { merged.putIfAbsent(it.kind, it) }
    return merged.values.toList()
}

private fun matchesDuration(value: Double?, durationSec: Double): Boolean =
    value == null || value <= 0.0 || abs(value - durationSec) <= 12.0

private fun buildSkipSegment(
    kind: String,
    startSec: Double?,
    endSec: Double?,
    durationSec: Double,
): SkipSegment? {
    if (startSec == null || endSec == null || !startSec.isFinite() || !endSec.isFinite()) return null
    if (startSec < 0.0 || startSec >= durationSec || endSec <= startSec || endSec > durationSec + 1.0) return null
    val clampedEnd = min(endSec, durationSec)
    val label = if (kind == "ed") "Pular encerramento" else "Pular abertura"
    return SkipSegment(
        kind = kind,
        label = label,
        startMs = (startSec * 1_000.0).toLong(),
        endMs = (clampedEnd * 1_000.0).toLong(),
    )
}
