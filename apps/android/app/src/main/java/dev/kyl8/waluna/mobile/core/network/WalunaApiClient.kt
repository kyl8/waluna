package dev.kyl8.waluna.mobile.core.network

import android.util.Log
import android.os.SystemClock
import dev.kyl8.waluna.mobile.data.local.WalunaPreferences
import dev.kyl8.waluna.mobile.domain.model.AiringCalendarResponse
import dev.kyl8.waluna.mobile.domain.model.AnimeDetailsResponse
import dev.kyl8.waluna.mobile.domain.model.AnimeListResponse
import dev.kyl8.waluna.mobile.domain.model.ApiEnvelope
import dev.kyl8.waluna.mobile.domain.model.EpisodesResponse
import dev.kyl8.waluna.mobile.domain.model.LibraryAnime
import dev.kyl8.waluna.mobile.domain.model.LibraryState
import dev.kyl8.waluna.mobile.domain.model.ProfilesResponse
import dev.kyl8.waluna.mobile.domain.model.ProfileAvatarGroupsResponse
import dev.kyl8.waluna.mobile.domain.model.PluginsResponse
import dev.kyl8.waluna.mobile.domain.model.ProfileMutationRequest
import dev.kyl8.waluna.mobile.domain.model.UserProfile
import dev.kyl8.waluna.mobile.domain.model.SourceContextDto
import dev.kyl8.waluna.mobile.domain.model.SourceEpisode
import dev.kyl8.waluna.mobile.domain.model.SourceEpisodesRequest
import dev.kyl8.waluna.mobile.domain.model.SourceEpisodesResponse
import dev.kyl8.waluna.mobile.domain.model.toSourcePayload
import dev.kyl8.waluna.mobile.domain.model.SourceStreamsRequest
import dev.kyl8.waluna.mobile.domain.model.SourceStreamsResponse
import dev.kyl8.waluna.mobile.domain.model.SourceCandidate
import dev.kyl8.waluna.mobile.domain.model.SourceCandidatesRequest
import dev.kyl8.waluna.mobile.domain.model.SourceCandidatesResponse
import dev.kyl8.waluna.mobile.domain.model.SourceMatchResponse
import dev.kyl8.waluna.mobile.domain.model.SaveSourceMatchRequest
import dev.kyl8.waluna.mobile.domain.model.StreamingSourcesResponse
import dev.kyl8.waluna.mobile.domain.model.SourceAuthSessionRequest
import dev.kyl8.waluna.mobile.domain.model.StopTorrentRequest
import dev.kyl8.waluna.mobile.domain.model.TorrentDownloadsResponse
import dev.kyl8.waluna.mobile.player.NativePlayerOpenPayload
import dev.kyl8.waluna.mobile.domain.model.SettingsPatch
import dev.kyl8.waluna.mobile.domain.model.SettingsPatchRequest
import dev.kyl8.waluna.mobile.domain.model.WalunaSettings
import dev.kyl8.waluna.mobile.domain.model.ExternalEpisodesRequest
import dev.kyl8.waluna.mobile.domain.model.ExternalInfoRequest
import dev.kyl8.waluna.mobile.domain.model.ExternalInfoResponse
import dev.kyl8.waluna.mobile.domain.model.ExternalSearchItem
import dev.kyl8.waluna.mobile.domain.model.UnifiedExternalSearchResponse
import dev.kyl8.waluna.mobile.domain.model.SelectTorrentFilesRequest
import dev.kyl8.waluna.mobile.domain.model.StartTorrentRequest
import dev.kyl8.waluna.mobile.domain.model.StartTorrentResponse
import dev.kyl8.waluna.mobile.domain.model.TorrentDetailsResponse
import dev.kyl8.waluna.mobile.domain.model.TorrentFilesResponse
import dev.kyl8.waluna.mobile.domain.model.TorrentResult
import dev.kyl8.waluna.mobile.domain.model.TorrentSearchResponse
import dev.kyl8.waluna.mobile.domain.model.TorrentProviderConfig
import dev.kyl8.waluna.mobile.domain.model.NekoBtReleasesResponse
import dev.kyl8.waluna.mobile.domain.model.ReleaseCalendarFilter
import dev.kyl8.waluna.mobile.domain.model.JoinRoomRequestDto
import dev.kyl8.waluna.mobile.domain.model.RoomChatRequestDto
import dev.kyl8.waluna.mobile.domain.model.RoomCurrentResponseDto
import dev.kyl8.waluna.mobile.domain.model.RoomFloatingReactionRequestDto
import dev.kyl8.waluna.mobile.domain.model.RoomGifSearchResponseDto
import dev.kyl8.waluna.mobile.domain.model.RoomModerationRequestDto
import dev.kyl8.waluna.mobile.domain.model.RoomMutationResponseDto
import dev.kyl8.waluna.mobile.domain.model.RoomPlaybackRequestDto
import dev.kyl8.waluna.mobile.domain.model.RoomPollRequestDto
import dev.kyl8.waluna.mobile.domain.model.RoomQueueRequestDto
import dev.kyl8.waluna.mobile.domain.model.RoomSnapshotDto
import dev.kyl8.waluna.mobile.player.PlaybackTicket
import dev.kyl8.waluna.mobile.core.performance.WalunaPerf
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.plugins.HttpRequestTimeoutException
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.patch
import io.ktor.client.request.header
import io.ktor.client.request.parameter
import io.ktor.client.request.post
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.contentType
import io.ktor.http.isSuccess
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerialName
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.IOException
import java.net.URI

sealed class WalunaNetworkException(message: String, cause: Throwable? = null) : Exception(message, cause) {
    class Offline(cause: Throwable) : WalunaNetworkException("Servidor Waluna indisponível", cause)
    class Timeout(cause: Throwable) : WalunaNetworkException("A conexão com o servidor expirou", cause)
    class Http(val status: Int, message: String) : WalunaNetworkException(message)
    class InvalidResponse(cause: Throwable) : WalunaNetworkException("Resposta inválida do servidor", cause)
    class NotConfigured : WalunaNetworkException("Configure o endereço do servidor")
}

@Serializable
private data class NativePlaybackTicketRequest(
    @SerialName("playback_id") val playbackId: String,
    @SerialName("stream_path") val streamPath: String,
    @SerialName("mode_hint") val modeHint: String,
    @SerialName("resume_ms") val resumeMs: Long,
)

@Serializable
private data class LibraryProgressRequest(
    val anilistId: Int,
    val title: String,
    val poster: String,
    val banner: String? = null,
    val totalEpisodes: Int? = null,
    val sourceId: String? = null,
    val sourceEpisode: String? = null,
    val episodeNumber: Double,
    val episodeTitle: String? = null,
    val currentTime: Double,
    val duration: Double,
    val completed: Boolean,
)

@Serializable
private data class UpsertLibraryAnimeRequest(
    val anilistId: Int,
    val title: String,
    val poster: String,
    val banner: String? = null,
    val totalEpisodes: Int? = null,
    val sourceId: String? = null,
    val status: String? = null,
    val favorite: Boolean? = null,
)

@Serializable
private data class PatchLibraryAnimeRequest(
    val status: String? = null,
    val favorite: Boolean? = null,
)

class WalunaApiClient(
    private val client: HttpClient,
    private val preferences: WalunaPreferences,
    private val discovery: WalunaServerDiscovery? = null,
) {
    private val rediscoverMutex = Mutex()
    @Volatile
    private var lastRediscoverAtMs = 0L
    suspend fun validate(baseUrl: String) {
        val response = safely {
            client.get("$baseUrl/api/health") {
                header(HttpHeaders.Accept, ContentType.Application.Json)
                header(CLIENT_HEADER, "android-native")
            }
        }
        ensureSuccess(response)

    }

    suspend fun trending(limit: Int = 30): AnimeListResponse = get("/anime/trending") { parameter("per_page", limit) }
    suspend fun currentSeason(limit: Int = 30): AnimeListResponse = get("/anime/season") { parameter("per_page", limit) }
    suspend fun upcoming(): AnimeListResponse = get("/anime/upcoming")

    suspend fun searchAnime(
        query: String? = null,
        genre: String? = null,
        page: Int = 1,
        perPage: Int = 30,
        status: String? = null,
        format: String? = null,
        sort: String? = null,
        year: Int? = null,
        season: String? = null,
        country: String? = null,
        sourceMaterial: String? = null,
        episodesMin: Int? = null,
        episodesMax: Int? = null,
        durationMin: Int? = null,
        durationMax: Int? = null,
    ): AnimeListResponse = get("/anime/search") {
        query?.takeIf(String::isNotBlank)?.let { parameter("name", it) }
        genre?.takeIf(String::isNotBlank)?.let { parameter("genre", it) }
        parameter("page", page)
        parameter("per_page", perPage)
        status?.let { parameter("status", it) }
        format?.let { parameter("format", it) }
        sort?.let { parameter("sort", it) }
        year?.let { parameter("year", it) }
        season?.let { parameter("season", it) }
        country?.let { parameter("country", it) }
        sourceMaterial?.let { parameter("source_material", it) }
        episodesMin?.let { parameter("episodes_min", it) }
        episodesMax?.let { parameter("episodes_max", it) }
        durationMin?.let { parameter("duration_min", it) }
        durationMax?.let { parameter("duration_max", it) }
    }

    suspend fun animeDetails(id: Int): AnimeDetailsResponse = get("/anime/$id") { parameter("locale", "pt-BR") }
    suspend fun animeEpisodes(id: Int): EpisodesResponse = get("/anime/$id/episodes")
    suspend fun recommendations(id: Int, limit: Int = 18): AnimeListResponse =
        get("/anime/$id/recommendations") { parameter("limit", limit) }

    suspend fun characterDetails(id: Int, mediaId: Int? = null): dev.kyl8.waluna.mobile.domain.model.CharacterDetailDto =
        get<ApiEnvelope<dev.kyl8.waluna.mobile.domain.model.CharacterDetailDto>>("/anime/character/$id") {
            mediaId?.takeIf { it > 0 }?.let { parameter("mediaId", it) }
        }.data

    suspend fun staffDetails(id: Int): dev.kyl8.waluna.mobile.domain.model.StaffDetailDto =
        get<ApiEnvelope<dev.kyl8.waluna.mobile.domain.model.StaffDetailDto>>("/anime/staff/$id").data

    suspend fun studioDetails(id: Int): dev.kyl8.waluna.mobile.domain.model.StudioDetailDto =
        get<ApiEnvelope<dev.kyl8.waluna.mobile.domain.model.StudioDetailDto>>("/anime/studio/$id").data

    suspend fun animePreview(id: Int): dev.kyl8.waluna.mobile.domain.model.AnimePreviewRefDto =
        get<ApiEnvelope<dev.kyl8.waluna.mobile.domain.model.AnimePreviewRefDto>>("/anime/media-preview/$id").data

    suspend fun cacheNamespace(): String = preferences.state.first().serverUrl.trimEnd('/')

    suspend fun calendar(season: String, year: Int, page: Int = 1): AiringCalendarResponse =
        get("/anime/calendar") {
            parameter("season", season)
            parameter("year", year)
            parameter("page", page)
            parameter("per_page", 50)
        }

    suspend fun profiles(): ProfilesResponse = get("/profiles")
    suspend fun profileAvatars(): ProfileAvatarGroupsResponse = get("/profiles/avatars")
    suspend fun appSettings(): WalunaSettings = get<ApiEnvelope<WalunaSettings>>("/app/settings").data

    suspend fun patchAppSettings(patch: SettingsPatch): WalunaSettings {
        val response = request { baseUrl ->
            client.patch(absolute("/app/settings", baseUrl)) {
                addCommonHeaders()
                contentType(ContentType.Application.Json)
                setBody(SettingsPatchRequest(patch))
            }
        }
        ensureSuccess(response)
        return decode<ApiEnvelope<WalunaSettings>>(response).data
    }
    suspend fun activeProfile(): UserProfile = get<ApiEnvelope<UserProfile>>("/profiles/active").data

    suspend fun activateProfile(id: String): UserProfile =
        post<ApiEnvelope<UserProfile>>("/profiles/$id/activate", JsonObject(emptyMap())).data

    suspend fun createProfile(name: String, avatar: String? = null, accentColor: String? = null): UserProfile =
        postBody<ProfileMutationRequest, ApiEnvelope<UserProfile>>(
            "/profiles",
            ProfileMutationRequest(name.trim(), avatar?.takeIf(String::isNotBlank), accentColor?.takeIf(String::isNotBlank)),
        ).data

    suspend fun updateProfile(id: String, name: String, avatar: String? = null, accentColor: String? = null): UserProfile =
        updateProfileFull(
            id,
            ProfileMutationRequest(
                name = name.trim(),
                avatar = avatar?.takeIf(String::isNotBlank),
                accentColor = accentColor?.takeIf(String::isNotBlank),
            ),
        )

    suspend fun updateProfileFull(id: String, patch: ProfileMutationRequest): UserProfile {
        val response = request { baseUrl ->
            client.patch(absolute("/profiles/${id.pathSegment()}", baseUrl)) {
                addCommonHeaders()
                contentType(ContentType.Application.Json)
                setBody(patch)
            }
        }
        ensureSuccess(response)
        return decode<ApiEnvelope<UserProfile>>(response).data
    }

    suspend fun uploadProfileMedia(
        profileId: String,
        kind: String,
        bytes: ByteArray,
        mimeType: String,
    ): UserProfile {
        val parsedType = runCatching { ContentType.parse(mimeType) }
            .getOrDefault(ContentType.Application.OctetStream)
        val endpoint = if (kind == "banner") "banner" else "avatar"
        val response = request { baseUrl ->
            client.post(absolute("/profiles/${profileId.pathSegment()}/$endpoint", baseUrl)) {
                addCommonHeaders()
                contentType(parsedType)
                setBody(bytes)
            }
        }
        ensureSuccess(response)
        return decode<ApiEnvelope<UserProfile>>(response).data
    }

    suspend fun profileStats(id: String): dev.kyl8.waluna.mobile.domain.model.ProfileStatsDto =
        get<ApiEnvelope<dev.kyl8.waluna.mobile.domain.model.ProfileStatsDto>>("/profiles/${id.pathSegment()}/stats").data

    suspend fun profileBanners(): dev.kyl8.waluna.mobile.domain.model.ProfileBannersResponse =
        get("/profiles/banners")

    suspend fun searchProfileBanners(query: String): dev.kyl8.waluna.mobile.domain.model.ProfileBannerSearchResponseDto =
        get("/profiles/banners/search") { parameter("q", query.trim()) }

    suspend fun profilePacksStatus(): dev.kyl8.waluna.mobile.domain.model.ProfilePacksStatusResponseDto =
        get("/profiles/packs/status")

    suspend fun triggerProfilePacksSync(
        pluginId: String? = null,
        retryFailed: Boolean = false,
    ): dev.kyl8.waluna.mobile.domain.model.ProfilePacksStatusResponseDto =
        postBody(
            "/profiles/packs/sync",
            dev.kyl8.waluna.mobile.domain.model.TriggerProfilePackSyncRequestDto(
                pluginId = pluginId,
                retryFailed = retryFailed,
            ),
        )

    suspend fun apiKeysStatus(): dev.kyl8.waluna.mobile.domain.model.ApiKeyStatusDto =
        get<dev.kyl8.waluna.mobile.domain.model.ApiKeyStatusResponseDto>("/config/api-keys/status").data

    suspend fun updateApiKeys(
        tmdb: String? = null,
        includeTmdb: Boolean = false,
        fanartTv: String? = null,
        includeFanartTv: Boolean = false,
    ): dev.kyl8.waluna.mobile.domain.model.ApiKeyStatusDto {
        val body = buildJsonObject {
            if (includeTmdb) {
                val cleaned = tmdb?.trim().orEmpty()
                if (cleaned.isBlank()) put("tmdb", JsonNull) else put("tmdb", cleaned)
            }
            if (includeFanartTv) {
                val cleaned = fanartTv?.trim().orEmpty()
                if (cleaned.isBlank()) put("fanartTv", JsonNull) else put("fanartTv", cleaned)
            }
        }
        val response = putBody<JsonObject, dev.kyl8.waluna.mobile.domain.model.ApiKeyStatusResponseDto>(
            "/config/api-keys",
            body,
        )
        if (!response.ok) {
            error(response.error ?: "Não foi possível salvar as chaves de API.")
        }
        return response.data
    }

    suspend fun testApiKey(
        provider: String,
        key: String,
    ): dev.kyl8.waluna.mobile.domain.model.TestApiKeyResponseDto =
        postBody(
            "/config/test_api_key",
            dev.kyl8.waluna.mobile.domain.model.TestApiKeyRequestDto(provider, key.trim()),
        )

    suspend fun anilistSyncStatus(profileId: String): dev.kyl8.waluna.mobile.domain.model.AnilistSyncStatusDto =
        get<ApiEnvelope<dev.kyl8.waluna.mobile.domain.model.AnilistSyncStatusDto>>(
            "/profiles/${profileId.pathSegment()}/anilist-sync",
        ).data

    suspend fun upsertAnilistSync(
        profileId: String,
        body: dev.kyl8.waluna.mobile.domain.model.UpsertAnilistSyncRequest,
    ): dev.kyl8.waluna.mobile.domain.model.AnilistSyncStatusDto =
        putBody<dev.kyl8.waluna.mobile.domain.model.UpsertAnilistSyncRequest, ApiEnvelope<dev.kyl8.waluna.mobile.domain.model.AnilistSyncStatusDto>>(
            "/profiles/${profileId.pathSegment()}/anilist-sync",
            body,
        ).data

    suspend fun runAnilistSync(profileId: String): dev.kyl8.waluna.mobile.domain.model.RunAnilistSyncResponseDto =
        post<ApiEnvelope<dev.kyl8.waluna.mobile.domain.model.RunAnilistSyncResponseDto>>(
            "/profiles/${profileId.pathSegment()}/anilist-sync/run",
            JsonObject(emptyMap()),
        ).data

    suspend fun deleteAnilistSync(profileId: String) {
        val response = request { baseUrl ->
            client.delete(absolute("/profiles/${profileId.pathSegment()}/anilist-sync", baseUrl)) { addCommonHeaders() }
        }
        ensureSuccess(response)
    }

    suspend fun connectAnilistAuth(
        profileId: String,
        body: dev.kyl8.waluna.mobile.domain.model.ConnectAnilistAuthRequest,
    ): dev.kyl8.waluna.mobile.domain.model.AnilistSyncStatusDto =
        postBody<dev.kyl8.waluna.mobile.domain.model.ConnectAnilistAuthRequest, ApiEnvelope<dev.kyl8.waluna.mobile.domain.model.AnilistSyncStatusDto>>(
            "/profiles/${profileId.pathSegment()}/anilist-sync/auth",
            body,
        ).data

    suspend fun disconnectAnilistAuth(profileId: String): dev.kyl8.waluna.mobile.domain.model.AnilistSyncStatusDto {
        val response = request { baseUrl ->
            client.delete(absolute("/profiles/${profileId.pathSegment()}/anilist-sync/auth", baseUrl)) { addCommonHeaders() }
        }
        ensureSuccess(response)
        return decode<ApiEnvelope<dev.kyl8.waluna.mobile.domain.model.AnilistSyncStatusDto>>(response).data
    }

    suspend fun anilistConflicts(profileId: String): List<dev.kyl8.waluna.mobile.domain.model.AnilistConflictItemDto> =
        get<ApiEnvelope<List<dev.kyl8.waluna.mobile.domain.model.AnilistConflictItemDto>>>(
            "/profiles/${profileId.pathSegment()}/anilist-sync/conflicts",
        ).data

    suspend fun resolveAnilistConflicts(
        profileId: String,
        body: dev.kyl8.waluna.mobile.domain.model.ResolveConflictsRequest,
    ): dev.kyl8.waluna.mobile.domain.model.ResolveConflictsResponseDto =
        postBody<dev.kyl8.waluna.mobile.domain.model.ResolveConflictsRequest, ApiEnvelope<dev.kyl8.waluna.mobile.domain.model.ResolveConflictsResponseDto>>(
            "/profiles/${profileId.pathSegment()}/anilist-sync/conflicts/resolve",
            body,
        ).data

    suspend fun deleteProfile(id: String) {
        val response = request { baseUrl ->
            client.delete(absolute("/profiles/${id.pathSegment()}", baseUrl)) { addCommonHeaders() }
        }
        ensureSuccess(response)
    }

    suspend fun library(): LibraryState = get<ApiEnvelope<LibraryState>>("/library").data
    suspend fun continueWatching(): List<LibraryAnime> =
        get<ApiEnvelope<List<LibraryAnime>>>("/library/continue-watching").data

    suspend fun favorites(): List<LibraryAnime> =
        get<ApiEnvelope<List<LibraryAnime>>>("/library/favorites").data

    suspend fun planned(): List<LibraryAnime> =
        get<ApiEnvelope<List<LibraryAnime>>>("/library/planned").data

    suspend fun libraryAnime(id: Int): LibraryAnime? = try {
        get<ApiEnvelope<LibraryAnime>>("/library/anime/$id").data
    } catch (error: WalunaNetworkException.Http) {
        if (error.status == 404) null else throw error
    }

    suspend fun addLibraryAnime(
        anime: dev.kyl8.waluna.mobile.domain.model.AnimeDto,
        status: String,
        favorite: Boolean = false,
    ): LibraryAnime = postBody<UpsertLibraryAnimeRequest, ApiEnvelope<LibraryAnime>>(
        "/library/anime",
        UpsertLibraryAnimeRequest(
            anilistId = anime.anilistId,
            title = anime.displayTitle,
            poster = anime.posterUrl.orEmpty(),
            banner = anime.backdropUrl,
            totalEpisodes = anime.episodes,
            status = status,
            favorite = favorite,
        ),
    ).data

    suspend fun patchLibraryAnime(id: Int, status: String? = null, favorite: Boolean? = null): LibraryAnime =
        patchLibraryAnimeFull(
            id,
            dev.kyl8.waluna.mobile.domain.model.FullLibraryPatchRequest(status = status, favorite = favorite),
        )

    suspend fun patchLibraryAnimeFull(
        id: Int,
        patch: dev.kyl8.waluna.mobile.domain.model.FullLibraryPatchRequest,
    ): LibraryAnime {
        val response = request { baseUrl ->
            client.patch(absolute("/library/anime/$id", baseUrl)) {
                addCommonHeaders()
                contentType(ContentType.Application.Json)
                setBody(patch)
            }
        }
        ensureSuccess(response)
        return decode<ApiEnvelope<LibraryAnime>>(response).data
    }

    suspend fun dismissContinueWatching(id: Int) {
        val response = request { baseUrl ->
            client.delete(absolute("/library/continue-watching/$id", baseUrl)) {
                addCommonHeaders()
            }
        }
        ensureSuccess(response)
    }

    suspend fun deleteLibraryAnime(id: Int) {
        val response = request { baseUrl ->
            client.delete(absolute("/library/anime/$id", baseUrl)) {
                addCommonHeaders()
            }
        }
        ensureSuccess(response)
    }

    suspend fun saveLibraryProgress(
        payload: NativePlayerOpenPayload,
        currentTimeMs: Long,
        durationMs: Long,
        explicitCompleted: Boolean? = null,
    ): dev.kyl8.waluna.mobile.domain.model.ScrobbleProgressResponseDto? {
        if (payload.anilistId <= 0 || durationMs <= 0) return null
        val episode = payload.episodes.getOrNull(payload.currentEpisodeIndex)
        val currentTimeSeconds = currentTimeMs.coerceAtLeast(0) / 1_000.0
        val durationSeconds = durationMs.coerceAtLeast(0) / 1_000.0
        val reachedThreshold = explicitCompleted == true ||
            (durationSeconds > 0 && currentTimeSeconds / durationSeconds >= 0.85) ||
            (durationSeconds > 180.0 && (durationSeconds - currentTimeSeconds) <= 120.0)
        return postBody<LibraryProgressRequest, dev.kyl8.waluna.mobile.domain.model.ScrobbleProgressResponseDto>(
            "/library/progress",
            LibraryProgressRequest(
                anilistId = payload.anilistId,
                title = payload.title,
                poster = payload.poster.orEmpty(),
                banner = payload.banner,
                totalEpisodes = payload.totalEpisodes,
                sourceId = payload.sourceId,
                sourceEpisode = episode?.id,
                episodeNumber = episode?.number ?: (payload.currentEpisodeIndex + 1).toDouble(),
                episodeTitle = episode?.title ?: payload.episodeTitle.takeIf(String::isNotBlank),
                currentTime = currentTimeSeconds,
                duration = durationSeconds,
                completed = reachedThreshold,
            ),
        )
    }

    suspend fun sources(): JsonObject = get("/sources")
    suspend fun allSources(): StreamingSourcesResponse = get("/sources")
    suspend fun enabledStreamingSources(): StreamingSourcesResponse = get("/sources/enabled")

    suspend fun searchExternalSources(query: String, limit: Int = 10): List<ExternalSearchItem> {
        val response = get<UnifiedExternalSearchResponse>(
            "/sources/search?q=${query.queryValue()}&limit=${limit.coerceIn(1, 30)}",
        )
        if (!response.ok) return emptyList()
        return response.results.flatMap { (sourceId, bucket) ->
            if (bucket.status != "success") emptyList()
            else bucket.data.map { result ->
                ExternalSearchItem(
                    sourceId = result.sourceId?.takeIf(String::isNotBlank) ?: sourceId,
                    sourceName = sourceId,
                    result = result.copy(sourceId = result.sourceId?.takeIf(String::isNotBlank) ?: sourceId),
                )
            }
        }.distinctBy { "${it.sourceId}:${it.result.id ?: it.result.url ?: it.result.title}" }
    }

    suspend fun externalInfo(item: ExternalSearchItem): ExternalInfoResponse = postBody(
        "/sources/${item.sourceId.pathSegment()}/info",
        ExternalInfoRequest(
            result = item.result,
            context = SourceContextDto(
                sourceId = item.sourceId,
                titles = listOf(item.result.title),
                aliases = item.result.aliases,
                year = item.result.year,
            ),
        ),
    )

    suspend fun externalEpisodes(sourceId: String, info: JsonObject): SourceEpisodesResponse = postBody(
        "/sources/${sourceId.pathSegment()}/episodes",
        ExternalEpisodesRequest(
            anime = info,
            context = SourceContextDto(sourceId = sourceId),
        ),
    )

    suspend fun sourceDirectoryEpisodes(
        sourceId: String,
        directory: SourceEpisode,
        targetEpisode: Double? = null,
        anilistId: Int? = null,
    ): SourceEpisodesResponse = postBody(
        "/sources/${sourceId.pathSegment()}/episodes",
        ExternalEpisodesRequest(
            anime = directory.toSourcePayload(),
            context = SourceContextDto(
                sourceId = sourceId,
                episode = targetEpisode,
                anilistId = anilistId,
                extra = JsonObject(mapOf("browseMode" to kotlinx.serialization.json.JsonPrimitive(true))),
            ),
        ),
    )

    suspend fun searchTorrents(query: String, titleHint: String, episode: Int, limit: Int = 50): TorrentSearchResponse = get(
        "/torrent/search?q=${query.queryValue()}&limit=${limit.coerceIn(1, 50)}&titleHint=${titleHint.queryValue()}&episode=${episode.coerceAtLeast(1)}",
    )

    suspend fun torrentDetails(result: TorrentResult): TorrentResult {
        val id = result.id ?: return result
        if (!result.capabilities.torrentDetails) return result
        return get<TorrentDetailsResponse>(
            "/torrent/details/${result.provider.pathSegment()}/${id.pathSegment()}",
        ).data
    }

    suspend fun torrentProviderConfig(): TorrentProviderConfig =
        get<ApiEnvelope<TorrentProviderConfig>>("/torrent/provider/config").data

    suspend fun updateTorrentProviderConfig(
        provider: String? = null,
        fallbackEnabled: Boolean? = null,
        apiKey: String? = null,
        clearApiKey: Boolean = false,
    ): TorrentProviderConfig {
        val body = buildJsonObject {
            provider?.let { put("provider", it) }
            fallbackEnabled?.let { put("fallbackEnabled", it) }
            apiKey?.trim()?.takeIf(String::isNotBlank)?.let { put("apiKey", it) }
            if (clearApiKey) put("clearApiKey", true)
        }
        val response = request { baseUrl ->
            client.patch(absolute("/torrent/provider/config", baseUrl)) {
                addCommonHeaders()
                contentType(ContentType.Application.Json)
                setBody(body)
            }
        }
        ensureSuccess(response)
        return decode<ApiEnvelope<TorrentProviderConfig>>(response).data
    }

    suspend fun testNekoBtApiKey(apiKey: String?): Pair<Boolean, String> {
        val body = buildJsonObject {
            apiKey?.trim()?.takeIf(String::isNotBlank)?.let { put("apiKey", it) }
        }
        val response = request { baseUrl ->
            client.post(absolute("/torrent/provider/test", baseUrl)) {
                addCommonHeaders()
                contentType(ContentType.Application.Json)
                setBody(body)
            }
        }
        val raw = runCatching { response.bodyAsText() }.getOrDefault("")
        val parsed = runCatching { kotlinx.serialization.json.Json.parseToJsonElement(raw) as? JsonObject }.getOrNull()
        val ok = (parsed?.get("ok") as? kotlinx.serialization.json.JsonPrimitive)?.content?.equals("true", true) == true
        val msg = (parsed?.get("message") as? kotlinx.serialization.json.JsonPrimitive)?.content
            ?: (parsed?.get("error") as? kotlinx.serialization.json.JsonPrimitive)?.content
            ?: if (ok) "Conexão nekoBT OK!" else "API key do nekoBT inválida."
        return ok to msg
    }

    suspend fun torrentReleases(
        query: String = "",
        limit: Int = 24,
        offset: Int = 0,
        filter: ReleaseCalendarFilter = ReleaseCalendarFilter(),
    ): NekoBtReleasesResponse = get("/torrent/releases") {
        query.trim().takeIf(String::isNotBlank)?.let { parameter("q", it) }
        parameter("limit", limit)
        parameter("offset", offset)
        filter.videoType?.let { parameter("videoType", it) }
        filter.videoCodec?.let { parameter("videoCodec", it) }
        filter.audioLanguage?.let { parameter("audioLang", it) }
        filter.subtitleLanguage?.let { parameter("subLang", it) }
        filter.groupId?.let { parameter("groupId", it) }
        filter.batch?.let { parameter("batch", it) }
        filter.hardsub?.let { parameter("hardsub", it) }
    }

    suspend fun startTorrent(magnet: String, selectFiles: Boolean): StartTorrentResponse = postBody(
        "/torrent/start",
        StartTorrentRequest(magnet, selectFiles),
    )

    suspend fun torrentFiles(downloadId: String): TorrentFilesResponse = get(
        "/torrent/files/${downloadId.pathSegment()}",
    )

    suspend fun selectTorrentFile(downloadId: String, fileIndex: Int) {
        postBody<SelectTorrentFilesRequest, JsonObject>(
            "/torrents/${downloadId.pathSegment()}/update_only_files",
            SelectTorrentFilesRequest(listOf(fileIndex)),
        )
    }

    suspend fun sourceEpisodes(
        source: String,
        animeTitle: String,
        aliases: List<String>,
        anilistId: Int,
    ): SourceEpisodesResponse = postBody(
        "/sources/${source.pathSegment()}/episodes",
        SourceEpisodesRequest(
            animeTitle = animeTitle,
            aliases = aliases,
            context = SourceContextDto(
                titles = listOf(animeTitle) + aliases,
                aliases = aliases,
                anilistId = anilistId,
                extra = JsonObject(mapOf("browseMode" to kotlinx.serialization.json.JsonPrimitive(true))),
            ),
        ),
    )

    suspend fun sourceMatch(source: String, anilistId: Int): SourceMatchResponse =
        get("/sources/${source.pathSegment()}/matches/$anilistId")

    suspend fun sourceCandidates(
        source: String,
        animeTitle: String,
        aliases: List<String>,
        anilistId: Int,
    ): SourceCandidatesResponse = postBody(
        "/sources/${source.pathSegment()}/candidates",
        SourceCandidatesRequest(
            query = animeTitle,
            context = SourceContextDto(
                sourceId = source,
                titles = (listOf(animeTitle) + aliases).distinct(),
                aliases = aliases,
                anilistId = anilistId,
            ),
        ),
    )

    suspend fun saveSourceMatch(
        source: String,
        animeTitle: String,
        candidate: SourceCandidate,
        sourceAnimeId: String,
        sourcePayload: JsonObject,
        anilistId: Int,
    ): SourceMatchResponse = postBody(
        "/sources/${source.pathSegment()}/matches",
        SaveSourceMatchRequest(
            anilistId = anilistId,
            sourceAnimeId = sourceAnimeId,
            sourceTitle = candidate.displayTitle,
            matchedTitle = animeTitle,
            sourcePayload = sourcePayload,
        ),
    )

    suspend fun resolveSourceStream(
        source: String,
        animeTitle: String,
        aliases: List<String>,
        anilistId: Int,
        episode: SourceEpisode,
        audioPreference: String = "auto",
        targetEpisodeNumber: Double = episode.number,
    ): SourceStreamsResponse = postBody(
        "/sources/${source.pathSegment()}/streams",
        SourceStreamsRequest(
            animeTitle = animeTitle,
            episodeNumber = targetEpisodeNumber,
            episode = episode,
            aliases = aliases,
            audioPreference = audioPreference,
            correlationId = "android-$anilistId-${episode.id}-${System.currentTimeMillis()}",
            context = SourceContextDto(
                titles = listOf(animeTitle) + aliases,
                aliases = aliases,
                episode = targetEpisodeNumber,
                audioPreference = audioPreference,
                anilistId = anilistId,
            ),
        ),
    )
    suspend fun plugins(): PluginsResponse = get("/plugins")
    suspend fun setPluginEnabled(id: String, enabled: Boolean) {
        post<JsonObject>("/plugins/${id.pathSegment()}/${if (enabled) "enable" else "disable"}", JsonObject(emptyMap()))
    }
    suspend fun reloadPlugins() { post<JsonObject>("/plugins/reload", JsonObject(emptyMap())) }
    suspend fun activeDownloads(): TorrentDownloadsResponse = get("/torrent/list")
    suspend fun seedTorrents(): dev.kyl8.waluna.mobile.domain.model.SeedListResponse = get("/torrent/seed")
    suspend fun torrentPeers(downloadId: String): dev.kyl8.waluna.mobile.domain.model.TorrentPeersResponse =
        get("/torrent/peers/${downloadId.pathSegment()}")

    suspend fun resolvePeerCountry(ip: String): String? {
        val trimmed = ip.trim()
        if (trimmed.isBlank() || trimmed.startsWith("127.") || trimmed.startsWith("10.") || trimmed.startsWith("192.168.") || trimmed == "::1") {
            return "LAN"
        }
        return runCatching {
            val response = client.get("https://api.country.is/${trimmed.pathSegment()}") {
                header(HttpHeaders.Accept, ContentType.Application.Json)
            }
            if (!response.status.isSuccess()) return@runCatching null
            val body = response.body<JsonObject>()
            val code = (body["country"] as? kotlinx.serialization.json.JsonPrimitive)?.content?.trim()?.uppercase()
            code?.takeIf { it.length == 2 && it.all(Char::isLetter) }
        }.getOrNull()
    }

    // --- Marketplace ---
    suspend fun marketplaceCatalog(nsfw: Boolean = false, kind: String? = null): dev.kyl8.waluna.mobile.domain.model.MarketplaceCatalogResponse =
        get("/marketplace/catalog") {
            if (nsfw) parameter("nsfw", "true")
            kind?.takeIf { it.isNotBlank() && it != "all" }?.let { parameter("kind", it) }
        }

    suspend fun marketplaceRepos(): dev.kyl8.waluna.mobile.domain.model.MarketplaceReposResponse = get("/marketplace/repos")

    // --- Profile Cosmetics & Avatar Decorations ---

    suspend fun cosmeticPacks(includeDisabled: Boolean = false): dev.kyl8.waluna.mobile.domain.model.CosmeticsPacksResponseDto =
        get("/api/v1/cosmetics/packs") {
            if (includeDisabled) parameter("include_disabled", "true")
        }

    suspend fun addCosmeticPack(url: String): dev.kyl8.waluna.mobile.domain.model.CosmeticPackSummaryDto =
        post<ApiEnvelope<dev.kyl8.waluna.mobile.domain.model.CosmeticPackSummaryDto>>(
            "/api/v1/cosmetics/packs",
            buildJsonObject { put("url", url.trim()) },
        ).data

    suspend fun refreshCosmeticPack(packId: String): dev.kyl8.waluna.mobile.domain.model.CosmeticPackRefreshResponseDto =
        post(
            "/api/v1/cosmetics/packs/${packId.pathSegment()}/refresh",
            JsonObject(emptyMap()),
        )

    suspend fun setCosmeticPackEnabled(packId: String, enabled: Boolean) {
        val response = request { baseUrl ->
            client.patch(absolute("/api/v1/cosmetics/packs/${packId.pathSegment()}", baseUrl)) {
                addCommonHeaders()
                contentType(ContentType.Application.Json)
                setBody(buildJsonObject { put("enabled", enabled) })
            }
        }
        ensureSuccess(response)
    }

    suspend fun deleteCosmeticPack(packId: String): dev.kyl8.waluna.mobile.domain.model.CosmeticPackDeleteResponseDto {
        val response = request { baseUrl ->
            client.delete(absolute("/api/v1/cosmetics/packs/${packId.pathSegment()}", baseUrl)) {
                addCommonHeaders()
            }
        }
        ensureSuccess(response)
        return decode(response)
    }

    suspend fun equipPackDecoration(
        profileId: String,
        packId: String,
        itemId: String,
    ): dev.kyl8.waluna.mobile.domain.model.AvatarDecorationDto? =
        post<dev.kyl8.waluna.mobile.domain.model.DecorationMutationResponseDto>(
            "/api/v1/cosmetics/profiles/${profileId.pathSegment()}/decoration",
            buildJsonObject {
                put("packId", packId)
                put("itemId", itemId)
            },
        ).data

    suspend fun uploadCustomDecoration(
        profileId: String,
        bytes: ByteArray,
        mimeType: String,
    ): dev.kyl8.waluna.mobile.domain.model.AvatarDecorationDto? {
        val resolvedMime = when {
            mimeType.contains("webp", ignoreCase = true) -> ContentType("image", "webp")
            mimeType.contains("gif", ignoreCase = true) -> ContentType("image", "gif")
            else -> ContentType("image", "png")
        }
        val response = request { baseUrl ->
            client.post(absolute("/api/v1/cosmetics/profiles/${profileId.pathSegment()}/decoration", baseUrl)) {
                addCommonHeaders()
                contentType(resolvedMime)
                setBody(bytes)
            }
        }
        ensureSuccess(response)
        return decode<dev.kyl8.waluna.mobile.domain.model.DecorationMutationResponseDto>(response).data
    }

    suspend fun unequipDecoration(profileId: String) {
        post<dev.kyl8.waluna.mobile.domain.model.DecorationMutationResponseDto>(
            "/api/v1/cosmetics/profiles/${profileId.pathSegment()}/decoration",
            buildJsonObject { put("clear", true) },
        )
    }

    suspend fun equipPackNameplate(
        profileId: String,
        packId: String,
        itemId: String,
    ): dev.kyl8.waluna.mobile.domain.model.NameplateDto? =
        post<dev.kyl8.waluna.mobile.domain.model.NameplateMutationResponseDto>(
            "/api/v1/cosmetics/profiles/${profileId.pathSegment()}/nameplate",
            buildJsonObject {
                put("packId", packId)
                put("itemId", itemId)
            },
        ).data

    suspend fun uploadCustomNameplate(
        profileId: String,
        bytes: ByteArray,
        mimeType: String,
    ): dev.kyl8.waluna.mobile.domain.model.NameplateDto? {
        val resolvedMime = when {
            mimeType.contains("webm", ignoreCase = true) -> ContentType("video", "webm")
            mimeType.contains("webp", ignoreCase = true) -> ContentType("image", "webp")
            mimeType.contains("gif", ignoreCase = true) -> ContentType("image", "gif")
            else -> ContentType("image", "png")
        }
        val response = request { baseUrl ->
            client.post(absolute("/api/v1/cosmetics/profiles/${profileId.pathSegment()}/nameplate", baseUrl)) {
                addCommonHeaders()
                contentType(resolvedMime)
                setBody(bytes)
            }
        }
        ensureSuccess(response)
        return decode<dev.kyl8.waluna.mobile.domain.model.NameplateMutationResponseDto>(response).data
    }

    suspend fun unequipNameplate(profileId: String) {
        post<dev.kyl8.waluna.mobile.domain.model.NameplateMutationResponseDto>(
            "/api/v1/cosmetics/profiles/${profileId.pathSegment()}/nameplate",
            buildJsonObject { put("clear", true) },
        )
    }

    suspend fun equipPackProfileEffect(
        profileId: String,
        packId: String,
        itemId: String,
    ): dev.kyl8.waluna.mobile.domain.model.ProfileEffectDto? =
        post<dev.kyl8.waluna.mobile.domain.model.ProfileEffectMutationResponseDto>(
            "/api/v1/cosmetics/profiles/${profileId.pathSegment()}/profile-effect",
            buildJsonObject {
                put("packId", packId)
                put("itemId", itemId)
            },
        ).data

    suspend fun uploadCustomProfileEffect(
        profileId: String,
        bytes: ByteArray,
        mimeType: String,
    ): dev.kyl8.waluna.mobile.domain.model.ProfileEffectDto? {
        val resolvedMime = when {
            mimeType.contains("webp", ignoreCase = true) -> ContentType("image", "webp")
            mimeType.contains("gif", ignoreCase = true) -> ContentType("image", "gif")
            else -> ContentType("image", "png")
        }
        val response = request { baseUrl ->
            client.post(absolute("/api/v1/cosmetics/profiles/${profileId.pathSegment()}/profile-effect", baseUrl)) {
                addCommonHeaders()
                contentType(resolvedMime)
                setBody(bytes)
            }
        }
        ensureSuccess(response)
        return decode<dev.kyl8.waluna.mobile.domain.model.ProfileEffectMutationResponseDto>(response).data
    }

    suspend fun unequipProfileEffect(profileId: String) {
        post<dev.kyl8.waluna.mobile.domain.model.ProfileEffectMutationResponseDto>(
            "/api/v1/cosmetics/profiles/${profileId.pathSegment()}/profile-effect",
            buildJsonObject { put("clear", true) },
        )
    }

    suspend fun addMarketplaceRepo(url: String, name: String? = null): JsonObject {
        val res = postBody<dev.kyl8.waluna.mobile.domain.model.AddMarketplaceRepoRequest, JsonObject>(
            "/marketplace/repos",
            dev.kyl8.waluna.mobile.domain.model.AddMarketplaceRepoRequest(url.trim(), name?.trim()?.ifBlank { null }),
        )
        ensureJsonOk(res, "Não foi possível adicionar o repositório.")
        return res
    }

    suspend fun removeMarketplaceRepo(id: String) {
        val response = request { baseUrl ->
            client.delete(absolute("/marketplace/repos/${id.pathSegment()}", baseUrl)) { addCommonHeaders() }
        }
        ensureSuccess(response)
    }

    suspend fun installMarketplaceItem(req: dev.kyl8.waluna.mobile.domain.model.InstallMarketplaceItemRequest): JsonObject {
        val res = postBody<dev.kyl8.waluna.mobile.domain.model.InstallMarketplaceItemRequest, JsonObject>("/marketplace/install", req)
        ensureJsonOk(res, "Não foi possível instalar a extensão.")
        return res
    }

    suspend fun uninstallMarketplaceItem(kind: String, id: String) {
        val response = request { baseUrl ->
            client.delete(absolute("/marketplace/installed/${kind.pathSegment()}/${id.pathSegment()}", baseUrl)) { addCommonHeaders() }
        }
        ensureSuccess(response)
    }

    suspend fun marketplaceUpdates(): dev.kyl8.waluna.mobile.domain.model.PendingUpdatesResponse = get("/marketplace/updates")

    suspend fun checkMarketplaceUpdates(): JsonObject =
        post("/marketplace/check-updates", JsonObject(emptyMap()))

    suspend fun applyMarketplaceUpdate(kind: String, id: String): JsonObject {
        val res = postBody<dev.kyl8.waluna.mobile.domain.model.ApplyMarketplaceUpdateRequest, JsonObject>(
            "/marketplace/update",
            dev.kyl8.waluna.mobile.domain.model.ApplyMarketplaceUpdateRequest(kind, id, true),
        )
        ensureJsonOk(res, "Não foi possível atualizar a extensão.")
        return res
    }
    suspend fun stopDownload(id: String, trash: Boolean = false) {
        val response = postBody<StopTorrentRequest, JsonObject>("/torrent/stop", StopTorrentRequest(id, trash))
        ensureJsonOk(response, "Não foi possível remover o download.")
    }
    suspend fun pauseDownload(id: String) {
        val response = post<JsonObject>("/torrents/${id.pathSegment()}/pause", JsonObject(emptyMap()))
        ensureJsonOk(response, "Não foi possível pausar o download.")
    }
    suspend fun resumeDownload(id: String) {
        val response = post<JsonObject>("/torrents/${id.pathSegment()}/start", JsonObject(emptyMap()))
        ensureJsonOk(response, "Não foi possível retomar o download.")
    }
    suspend fun setSourceEnabled(id: String, enabled: Boolean) {
        post<JsonObject>("/sources/${id.pathSegment()}/${if (enabled) "enable" else "disable"}", JsonObject(emptyMap()))
    }

    suspend fun startSourceDesktopAuth(id: String): JsonObject =
        post("/sources/${id.pathSegment()}/auth/browser/start", JsonObject(emptyMap()))

    suspend fun captureSourceDesktopAuth(id: String): JsonObject =
        post("/sources/${id.pathSegment()}/auth/browser/capture", JsonObject(emptyMap()))

    suspend fun saveSourceMobileAuth(id: String, session: SourceAuthSessionRequest): JsonObject =
        postBody("/sources/${id.pathSegment()}/auth/session", session)

    suspend fun sourceAuthStatuses(): JsonObject = get("/sources/auth")

    suspend fun removeSourceAuth(id: String): JsonObject {
        val response = request { baseUrl ->
            client.delete(absolute("/sources/${id.pathSegment()}/auth/session", baseUrl)) { addCommonHeaders() }
        }
        ensureSuccess(response)
        return decode(response)
    }

    suspend fun testSourceAuth(id: String): JsonObject =
        post("/sources/${id.pathSegment()}/auth/test", JsonObject(emptyMap()))

    // --- WatchTogether P2P Rooms ---
    suspend fun currentRoom(): RoomSnapshotDto? {
        val response = get<RoomCurrentResponseDto>("/rooms/current")
        return if (response.ok && response.active) response.data else null
    }

    suspend fun createRoom(): RoomMutationResponseDto =
        post("/rooms/create", JsonObject(emptyMap()))

    suspend fun joinRoom(ticket: String): RoomMutationResponseDto =
        postBody("/rooms/join", JoinRoomRequestDto(ticket = ticket))

    suspend fun leaveRoom(): RoomMutationResponseDto =
        post("/rooms/leave", JsonObject(emptyMap()))

    suspend fun sendRoomPlayback(req: RoomPlaybackRequestDto): RoomMutationResponseDto =
        postBody("/rooms/playback", req)

    suspend fun sendRoomChat(req: RoomChatRequestDto): RoomMutationResponseDto =
        postBody("/rooms/chat", req)

    suspend fun sendRoomModeration(req: RoomModerationRequestDto): RoomMutationResponseDto =
        postBody("/rooms/moderation", req)

    suspend fun sendRoomQueue(req: RoomQueueRequestDto): RoomMutationResponseDto =
        postBody("/rooms/queue", req)

    suspend fun sendRoomPoll(req: RoomPollRequestDto): RoomMutationResponseDto =
        postBody("/rooms/poll", req)

    suspend fun sendRoomFloatingReaction(req: RoomFloatingReactionRequestDto): RoomMutationResponseDto =
        postBody("/rooms/reaction", req)

    suspend fun searchRoomGifs(query: String, limit: Int = 12): RoomGifSearchResponseDto =
        get("/rooms/gifs/search") {
            query.trim().takeIf(String::isNotBlank)?.let { parameter("q", it.take(64)) }
            parameter("limit", limit.coerceIn(4, 16))
        }

    suspend fun playbackTicket(
        payload: NativePlayerOpenPayload,
    ): PlaybackTicket {
        val response = request { baseUrl ->
            client.post(absolute("/api/native/playback-ticket", baseUrl)) {
                addCommonHeaders()
                contentType(ContentType.Application.Json)
                setBody(
                    NativePlaybackTicketRequest(
                        playbackId = NativePlayerOpenPayload.normalizePlaybackId(payload.playbackId),
                        streamPath = payload.streamPath,
                        modeHint = payload.modeHint,
                        resumeMs = payload.startMs,
                    ),
                )
            }
        }
        ensureSuccess(response)
        val ticket = decode<PlaybackTicket>(response)
        if (!ticket.ok || ticket.streamPath.isBlank()) {
            throw WalunaNetworkException.InvalidResponse(
                IllegalStateException(ticket.message ?: "Ticket de reprodução recusado"),
            )
        }
        return ticket
    }

    suspend fun absoluteUrl(path: String): String {
        val base = preferences.state.first().serverUrl
        return absolute(path, base)
    }

    suspend fun relativeServerPath(url: String): String {
        if (url.startsWith('/')) return url
        val base = preferences.state.first().serverUrl.trimEnd('/')
        if (base.isNotBlank() && (url == base || url.startsWith("$base/"))) {
            return url.removePrefix(base).ifEmpty { "/" }
        }

        val parsed = runCatching { URI(url) }.getOrNull()
        val rawPath = parsed?.rawPath.orEmpty()
        if (parsed != null && ALLOWED_PATH_PREFIXES.any { rawPath.removePrefix("/api").startsWith(it) }) {
            return rawPath + parsed.rawQuery?.let { "?$it" }.orEmpty()
        }
        if (parsed?.host?.lowercase() in LOOPBACK_HOSTS) {
            val path = parsed?.rawPath.orEmpty().ifBlank { "/" }
            return path + parsed?.rawQuery?.let { "?$it" }.orEmpty()
        }
        throw IllegalArgumentException("A source retornou uma URL fora do proxy do Waluna")
    }

    private suspend inline fun <reified T> get(
        path: String,
        crossinline block: io.ktor.client.request.HttpRequestBuilder.() -> Unit = {},
    ): T {
        val response = request { baseUrl ->
            client.get(absolute(path, baseUrl)) {
                addCommonHeaders()
                block()
            }
        }
        ensureSuccess(response)
        return decode(response)
    }

    private suspend inline fun <reified T> post(path: String, body: JsonObject): T {
        val response = request { baseUrl ->
            client.post(absolute(path, baseUrl)) {
                addCommonHeaders()
                contentType(ContentType.Application.Json)
                setBody(body)
            }
        }
        ensureSuccess(response)
        return decode(response)
    }

    private suspend inline fun <reified Request : Any, reified Response> postBody(
        path: String,
        body: Request,
    ): Response {
        val response = request { baseUrl ->
            client.post(absolute(path, baseUrl)) {
                addCommonHeaders()
                contentType(ContentType.Application.Json)
                setBody(body)
            }
        }
        ensureSuccess(response)
        return decode(response)
    }

    private suspend inline fun <reified Request : Any, reified Response> putBody(
        path: String,
        body: Request,
    ): Response {
        val response = request { baseUrl ->
            client.put(absolute(path, baseUrl)) {
                addCommonHeaders()
                contentType(ContentType.Application.Json)
                setBody(body)
            }
        }
        ensureSuccess(response)
        return decode(response)
    }

    suspend fun updateProfileTheme(
        profileId: String,
        theme: dev.kyl8.waluna.mobile.domain.model.ProfileThemeDto?,
    ): dev.kyl8.waluna.mobile.domain.model.ProfileThemeDto? {
        val response = request { baseUrl ->
            client.patch(absolute("/api/v1/profiles/$profileId/theme", baseUrl)) {
                addCommonHeaders()
                contentType(ContentType.Application.Json)
                if (theme != null) {
                    setBody(theme)
                } else {
                    setBody(kotlinx.serialization.json.JsonNull)
                }
            }
        }
        ensureSuccess(response)
        val parsed = decode<dev.kyl8.waluna.mobile.domain.model.ProfileThemeMutationResponseDto>(response)
        if (!parsed.ok) {
            throw IllegalStateException(parsed.error ?: "Não foi possível salvar tema do perfil")
        }
        return parsed.profileTheme
    }

    suspend fun updateProfileNameStyle(
        profileId: String,
        nameStyle: dev.kyl8.waluna.mobile.domain.model.NameStyleDto?,
    ): dev.kyl8.waluna.mobile.domain.model.NameStyleDto? {
        val response = request { baseUrl ->
            client.patch(absolute("/api/v1/profiles/$profileId/name-style", baseUrl)) {
                addCommonHeaders()
                contentType(ContentType.Application.Json)
                if (nameStyle != null) {
                    setBody(nameStyle)
                } else {
                    setBody(kotlinx.serialization.json.JsonNull)
                }
            }
        }
        ensureSuccess(response)
        val parsed = decode<dev.kyl8.waluna.mobile.domain.model.NameStyleMutationResponseDto>(response)
        return parsed.nameStyle
    }

    suspend fun animeSoundtracks(
        animeId: Int,
        romaji: String? = null,
        english: String? = null,
        nativeTitle: String? = null,
    ): dev.kyl8.waluna.mobile.domain.model.OstAnimeDataDto {
        val params = buildList {
            romaji?.trim()?.takeIf(String::isNotBlank)?.let { add("romaji=${it.queryValue()}") }
            english?.trim()?.takeIf(String::isNotBlank)?.let { add("english=${it.queryValue()}") }
            nativeTitle?.trim()?.takeIf(String::isNotBlank)?.let { add("native=${it.queryValue()}") }
        }
        val query = if (params.isEmpty()) "" else "?${params.joinToString("&")}"
        return get<ApiEnvelope<dev.kyl8.waluna.mobile.domain.model.OstAnimeDataDto>>(
            "/api/v1/ost/anime/$animeId$query",
        ).data
    }

    suspend fun ostCacheStats(): dev.kyl8.waluna.mobile.domain.model.OstCacheStatsDto =
        get<ApiEnvelope<dev.kyl8.waluna.mobile.domain.model.OstCacheStatsDto>>(
            "/api/v1/ost/cache/stats",
        ).data

    suspend fun clearOstCache(): dev.kyl8.waluna.mobile.domain.model.OstClearCacheDto {
        val response = request { baseUrl ->
            client.delete(absolute("/api/v1/ost/cache", baseUrl)) { addCommonHeaders() }
        }
        ensureSuccess(response)
        return decode<ApiEnvelope<dev.kyl8.waluna.mobile.domain.model.OstClearCacheDto>>(response).data
    }

    suspend fun resolveOstStreamUrl(kid: String, hardsub: Boolean = false): String {
        val base = preferences.state.first().serverUrl.trim().trimEnd('/')
        val suffix = if (hardsub) "?hardsub=1" else ""
        return "$base/api/v1/ost/stream/${kid.pathSegment()}$suffix"
    }

    private fun String.pathSegment(): String =
        java.net.URLEncoder.encode(this, Charsets.UTF_8.name()).replace("+", "%20")

    private fun String.queryValue(): String =
        java.net.URLEncoder.encode(this, Charsets.UTF_8.name()).replace("+", "%20")

    private fun absolute(path: String, base: String): String {
        return ApiRoute.resolve(base, path)
    }

    private fun io.ktor.client.request.HttpRequestBuilder.addCommonHeaders() {
        header(HttpHeaders.Accept, ContentType.Application.Json)
        header(CLIENT_HEADER, "android-native")
    }

    private suspend fun request(block: suspend (baseUrl: String) -> HttpResponse): HttpResponse {
        val started = SystemClock.elapsedRealtime()
        val initialBase = preferences.state.first().serverUrl
        val response = try {
            safely { block(initialBase) }
        } catch (error: WalunaNetworkException) {
            if (error !is WalunaNetworkException.Offline && error !is WalunaNetworkException.Timeout) {
                throw error
            }
            val recoveredBase = tryRediscover(initialBase) ?: throw error
            safely { block(recoveredBase) }
        }
        return response.also { res ->
            WalunaPerf.event(
                "api_request",
                SystemClock.elapsedRealtime() - started,
                "method=${res.call.request.method.value} path=${res.call.request.url.encodedPath}",
            )
        }
    }

    private suspend fun tryRediscover(failedBase: String): String? {
        val discoverer = discovery ?: return null
        return rediscoverMutex.withLock {
            val currentBase = preferences.state.first().serverUrl.trim().trimEnd('/')
            val normalizedFailed = failedBase.trim().trimEnd('/')
            if (currentBase.isNotBlank() && currentBase != normalizedFailed) {
                return@withLock currentBase
            }
            val now = SystemClock.elapsedRealtime()
            if (now - lastRediscoverAtMs < REDISCOVER_COOLDOWN_MS) {
                return@withLock null
            }
            lastRediscoverAtMs = now
            val discovered = discoverer.discover(savedUrl = null) ?: return@withLock null
            preferences.setServer(discovered)
            discovered
        }
    }

    private suspend fun safely(block: suspend () -> HttpResponse): HttpResponse = try {
        block()
    } catch (error: HttpRequestTimeoutException) {
        throw WalunaNetworkException.Timeout(error)
    } catch (error: IOException) {
        throw WalunaNetworkException.Offline(error)
    }

    private suspend fun ensureSuccess(response: HttpResponse) {
        if (response.status.isSuccess()) return
        val raw = runCatching { response.bodyAsText() }.getOrDefault("HTTP ${response.status.value}")
        val cleanMessage = runCatching {
            val parsed = kotlinx.serialization.json.Json.parseToJsonElement(raw) as? JsonObject
            (parsed?.get("error") as? kotlinx.serialization.json.JsonPrimitive)?.content
                ?: (parsed?.get("message") as? kotlinx.serialization.json.JsonPrimitive)?.content
        }.getOrNull()?.takeIf(String::isNotBlank) ?: raw
        throw WalunaNetworkException.Http(response.status.value, cleanMessage.take(240))
    }

    private fun ensureJsonOk(body: JsonObject, fallbackMessage: String) {
        val ok = (body["ok"] as? kotlinx.serialization.json.JsonPrimitive)?.let {
            it.content.equals("true", ignoreCase = true)
        }
        if (ok == false) {
            val detail = (body["error"] as? kotlinx.serialization.json.JsonPrimitive)?.content
                ?: (body["message"] as? kotlinx.serialization.json.JsonPrimitive)?.content
                ?: fallbackMessage
            throw IllegalStateException(detail)
        }
    }

    private suspend inline fun <reified T> decode(response: HttpResponse): T = try {
        response.body()
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (error: Throwable) {
        Log.e(
            "WalunaApi",
            "Falha ao decodificar ${response.call.request.method.value} ${response.call.request.url.encodedPath} como ${T::class.simpleName}",
            error,
        )
        throw WalunaNetworkException.InvalidResponse(error)
    }

    companion object {
        private const val CLIENT_HEADER = "X-Waluna-Client"
        private const val REDISCOVER_COOLDOWN_MS = 8_000L
        private val LOOPBACK_HOSTS = setOf("127.0.0.1", "localhost", "0.0.0.0", "::1")
        private val ALLOWED_PATH_PREFIXES = listOf("/sources/", "/stream", "/torrents/")
    }
}
