package dev.kyl8.waluna.mobile.domain.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

@Serializable
data class SourceCandidateRequirements(
    val isDirectory: Boolean? = null,
    val idPattern: String? = null,
)

@Serializable
data class SourceMatching(
    val requiresManualSelection: Boolean = false,
    val candidateIdFields: List<String> = emptyList(),
    val candidateRequirements: SourceCandidateRequirements? = null,
)

@Serializable
data class SourceSupabasePkceConfig(
    val authorizationUrl: String,
    val tokenUrl: String,
    val redirectUrl: String,
)

@Serializable
data class SourceDesktopAuthConfig(
    val accountUrl: String? = null,
    val supabasePkce: SourceSupabasePkceConfig? = null,
)

@Serializable
data class SourceAuthConfig(
    val type: String = "none",
    val loginUrl: String? = null,
    val renewHeaders: Map<String, String> = emptyMap(),
    val mobile: SourceMobileAuthConfig? = null,
    val desktop: SourceDesktopAuthConfig? = null,
)

@Serializable
data class SourceMobileAuthConfig(
    val startUrl: String,
    val mode: String = "external_callback",
    val captureHosts: List<String> = emptyList(),
    val cookieNamePrefixes: List<String> = emptyList(),
    val accessTokenParam: String = "access_token",
    val refreshTokenParam: String = "refresh_token",
)

@Serializable
data class StreamingSource(
    val id: String,
    val name: String,
    val description: String = "",
    @SerialName("source_type") val sourceType: String = "streaming",
    val status: String = "active",
    val enabled: Boolean = true,
    val priority: Int = 50,
    @SerialName("has_images") val hasImages: Boolean = true,
    @SerialName("has_auth") val hasAuth: Boolean = false,
    @SerialName("auth_session_source") val authSessionSource: String? = null,
    val auth: SourceAuthConfig? = null,
    val matching: SourceMatching = SourceMatching(),
    @SerialName("icon_url") val iconUrl: String? = null,
    val language: List<String> = emptyList(),
)

@Serializable
data class SourceAuthSessionRequest(
    val profileId: String = "",
    val sourceId: String = "",
    val rawCookie: String? = null,
    val accessToken: String? = null,
    val refreshToken: String? = null,
    val expiresAt: Long? = null,
)

@Serializable
data class StreamingSourcesResponse(
    val ok: Boolean = false,
    val count: Int = 0,
    val data: List<StreamingSource> = emptyList(),
)

@Serializable
data class SourceContextDto(
    val sourceId: String? = null,
    val titles: List<String> = emptyList(),
    val aliases: List<String> = emptyList(),
    val episode: Double? = null,
    val audioPreference: String = "auto",
    val anilistId: Int? = null,
    val year: Int? = null,
    val extra: JsonObject = JsonObject(emptyMap()),
)

@Serializable
data class SourceEpisodesRequest(
    val animeTitle: String,
    val aliases: List<String>,
    val context: SourceContextDto,
)

@Serializable
data class SourceEpisode(
    val id: String,
    val number: Double,
    val title: String,
    val url: String? = null,
    val path: String? = null,
    val isDirectory: Boolean? = null,
    val season: Int? = null,
    val poster: String? = null,
    val airDate: String? = null,
    val raw: JsonObject = JsonObject(emptyMap()),
) {
    val isDirectoryEntry: Boolean
        get() = isDirectory == true ||
            raw["isDirectory"]?.runCatching { jsonPrimitive.booleanOrNull }?.getOrNull() == true ||
            raw["is_directory"]?.runCatching { jsonPrimitive.booleanOrNull }?.getOrNull() == true ||
            raw["type"]?.runCatching { jsonPrimitive.contentOrNull?.lowercase() }?.getOrNull() in setOf("directory", "folder")
}

fun SourceEpisode.toSourcePayload(): JsonObject = buildJsonObject {
    put("id", id)
    put("number", number)
    put("title", title)
    url?.let { put("url", it) }
    path?.let { put("path", it) }
    season?.let { put("season", it) }
    poster?.let { put("poster", it) }
    airDate?.let { put("airDate", it) }
    put("isDirectory", isDirectoryEntry)
    put("raw", raw)
}

@Serializable
data class SourceEpisodesResponse(
    val ok: Boolean = false,
    val source: String = "",
    val animeTitle: String = "",
    val count: Int = 0,
    val episodes: List<SourceEpisode> = emptyList(),
    val error: String? = null,
)

@Serializable
data class SourceCandidatesRequest(
    val query: String,
    val limit: Int = 30,
    val context: SourceContextDto,
)

@Serializable
data class SourceCandidate(
    val id: String? = null,
    val title: String = "",
    @SerialName("anime_title") val animeTitle: String? = null,
    @SerialName("anime_id") val animeId: String? = null,
    val url: String? = null,
    val href: String? = null,
    val path: String? = null,
    val isDirectory: Boolean? = null,
    val poster: String? = null,
    @SerialName("img_src") val imageSource: String? = null,
    val matchType: String? = null,
    val raw: JsonObject = JsonObject(emptyMap()),
) {
    val displayTitle: String get() = title.ifBlank { animeTitle ?: "Resultado da source" }
    val imageUrl: String? get() = poster ?: imageSource
    val isDirectoryEntry: Boolean
        get() = isDirectory == true ||
            raw["isDirectory"]?.runCatching { jsonPrimitive.booleanOrNull }?.getOrNull() == true ||
            raw["is_directory"]?.runCatching { jsonPrimitive.booleanOrNull }?.getOrNull() == true ||
            raw["type"]?.runCatching { jsonPrimitive.contentOrNull?.lowercase() }?.getOrNull() in setOf("directory", "folder")
}

@Serializable
data class SourceCandidatesResponse(
    val ok: Boolean = false,
    val source: String = "",
    val query: String = "",
    val count: Int = 0,
    val data: List<SourceCandidate> = emptyList(),
    val error: String? = null,
)

@Serializable
data class SourceMatch(
    val sourceId: String,
    val anilistId: Int,
    val sourceAnimeId: String,
    val sourceTitle: String? = null,
    val matchedTitle: String? = null,
    val sourcePayload: JsonElement? = null,
)

@Serializable
data class SourceMatchResponse(
    val ok: Boolean = false,
    val source: String = "",
    val data: SourceMatch? = null,
    val error: String? = null,
)

@Serializable
data class SaveSourceMatchRequest(
    val anilistId: Int,
    val sourceAnimeId: String,
    val sourceTitle: String? = null,
    val matchedTitle: String? = null,
    val sourcePayload: JsonObject? = null,
)

@Serializable
data class SourceStreamsRequest(
    val animeTitle: String,
    val episodeNumber: Double,
    val episode: SourceEpisode? = null,
    val aliases: List<String>,
    val audioPreference: String = "auto",
    val correlationId: String,
    val context: SourceContextDto,
)

@Serializable
data class SourceSubtitle(
    val url: String,
    val lang: String? = null,
    val label: String? = null,
    val format: String? = null,
)

@Serializable
data class SourceStream(
    val id: String? = null,
    val url: String,
    val streamType: String? = null,
    val quality: String? = null,
    val resolution: String? = null,
    val title: String? = null,
    val headers: Map<String, String> = emptyMap(),
    val subtitles: List<SourceSubtitle> = emptyList(),
    val raw: kotlinx.serialization.json.JsonObject? = null,
)

@Serializable
data class SourceStreamsResponse(
    val ok: Boolean = false,
    val source: String = "",
    val animeTitle: String = "",
    val url: String? = null,
    val streamType: String? = null,
    val qualities: Map<String, String> = emptyMap(),
    val streams: List<SourceStream> = emptyList(),
    val error: String? = null,
)

@Serializable
data class ExternalSearchResult(
    val id: String? = null,
    val title: String,
    val url: String? = null,
    val poster: String? = null,
    val year: Int? = null,
    val aliases: List<String> = emptyList(),
    val sourceId: String? = null,
    val raw: JsonElement = JsonNull,
)

@Serializable
data class ExternalSearchBucket(
    val status: String = "error",
    val count: Int = 0,
    val data: List<ExternalSearchResult> = emptyList(),
)

@Serializable
data class UnifiedExternalSearchResponse(
    val ok: Boolean = false,
    val query: String = "",
    val results: Map<String, ExternalSearchBucket> = emptyMap(),
)

data class ExternalSearchItem(
    val sourceId: String,
    val sourceName: String,
    val result: ExternalSearchResult,
)

@Serializable
data class ExternalInfoRequest(
    val result: ExternalSearchResult,
    val context: SourceContextDto = SourceContextDto(),
)

@Serializable
data class ExternalInfoResponse(
    val ok: Boolean = false,
    val source: String = "",
    val data: JsonObject = JsonObject(emptyMap()),
    val error: String? = null,
)

@Serializable
data class ExternalEpisodesRequest(
    val anime: JsonObject,
    val context: SourceContextDto = SourceContextDto(),
)
