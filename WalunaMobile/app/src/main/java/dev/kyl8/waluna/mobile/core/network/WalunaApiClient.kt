package dev.kyl8.waluna.mobile.core.network

import android.os.Build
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
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.contentType
import io.ktor.http.isSuccess
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.first
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerialName
import kotlinx.serialization.json.JsonObject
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
private data class PairClaimRequest(
    val sessionId: String,
    val secret: String,
    val deviceName: String,
)

@Serializable
private data class PairClaimResponse(
    val ok: Boolean = false,
    val deviceId: String? = null,
    val error: String? = null,
)

@Serializable
private data class NativePlaybackCapabilities(
    @SerialName("native_player") val nativePlayer: Boolean = true,
    @SerialName("direct_stream") val directStream: Boolean = true,
    val hls: Boolean = false,
    val webview: Boolean = false,
)

@Serializable
private data class NativePlaybackTicketRequest(
    @SerialName("playback_id") val playbackId: String,
    @SerialName("preferred_mode") val preferredMode: String,
    @SerialName("stream_path") val streamPath: String,
    @SerialName("mode_hint") val modeHint: String,
    @SerialName("resume_ms") val resumeMs: Long,
    @SerialName("client_type") val clientType: String = "android",
    @SerialName("playback_engine") val playbackEngine: String,
    val capabilities: NativePlaybackCapabilities = NativePlaybackCapabilities(),
)

@Serializable
private data class NativePlaybackTicketResponse(
    val ok: Boolean = false,
    @SerialName("playback_id") val playbackId: String = "",
    val mode: String = "",
    @SerialName("stream_path") val streamPath: String = "",
    @SerialName("mime_type") val mimeType: String = "application/octet-stream",
    val headers: Map<String, String> = emptyMap(),
    @SerialName("expires_in") val expiresIn: Long = 0,
    @SerialName("resume_ms") val resumeMs: Long = 0,
    val message: String? = null,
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
) {
    suspend fun validate(target: ServerTarget) {
        val response = safely {
            client.get("${target.baseUrl}/api/health") {
                header(HttpHeaders.Accept, ContentType.Application.Json)
                header(CLIENT_HEADER, "android-native")
            }
        }
        ensureSuccess(response)
        var cookie: String? = null
        if (target.pairSession != null && target.pairSecret != null) {
            val claim = safely {
                client.post("${target.baseUrl}/api/pair/claim") {
                    contentType(ContentType.Application.Json)
                    header(CLIENT_HEADER, "android-native")
                    setBody(
                        PairClaimRequest(
                            sessionId = target.pairSession,
                            secret = target.pairSecret,
                            deviceName = "Waluna Mobile ${Build.MODEL}",
                        ),
                    )
                }
            }
            ensureSuccess(claim)
            val payload = decode<PairClaimResponse>(claim)
            if (!payload.ok) throw WalunaNetworkException.Http(claim.status.value, payload.error ?: "Pareamento recusado")
            cookie = claim.headers.getAll(HttpHeaders.SetCookie)
                ?.firstOrNull()
                ?.substringBefore(';')
        }
        preferences.setServer(target.baseUrl, cookie)
    }

    suspend fun trending(limit: Int = 30): AnimeListResponse = get("/anime/trending") { parameter("per_page", limit) }
    suspend fun currentSeason(limit: Int = 30): AnimeListResponse = get("/anime/season") { parameter("per_page", limit) }
    suspend fun upcoming(): AnimeListResponse = get("/anime/upcoming")
    suspend fun allTime(): AnimeListResponse = get("/anime/alltime")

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
        val prefs = preferences.state.first()
        val response = request {
            client.patch(absolute("/app/settings", prefs.serverUrl)) {
                addCommonHeaders(prefs.sessionCookie)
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

    suspend fun updateProfile(id: String, name: String, avatar: String? = null, accentColor: String? = null): UserProfile {
        val prefs = preferences.state.first()
        val response = request {
            client.patch(absolute("/profiles/${id.pathSegment()}", prefs.serverUrl)) {
                addCommonHeaders(prefs.sessionCookie)
                contentType(ContentType.Application.Json)
                setBody(ProfileMutationRequest(name.trim(), avatar?.takeIf(String::isNotBlank), accentColor?.takeIf(String::isNotBlank)))
            }
        }
        ensureSuccess(response)
        return decode<ApiEnvelope<UserProfile>>(response).data
    }

    suspend fun deleteProfile(id: String) {
        val prefs = preferences.state.first()
        val response = request {
            client.delete(absolute("/profiles/${id.pathSegment()}", prefs.serverUrl)) { addCommonHeaders(prefs.sessionCookie) }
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

    suspend fun patchLibraryAnime(id: Int, status: String? = null, favorite: Boolean? = null): LibraryAnime {
        val prefs = preferences.state.first()
        val response = request {
            client.patch(absolute("/library/anime/$id", prefs.serverUrl)) {
                addCommonHeaders(prefs.sessionCookie)
                contentType(ContentType.Application.Json)
                setBody(PatchLibraryAnimeRequest(status = status, favorite = favorite))
            }
        }
        ensureSuccess(response)
        return decode<ApiEnvelope<LibraryAnime>>(response).data
    }

    suspend fun deleteLibraryAnime(id: Int) {
        val prefs = preferences.state.first()
        val response = request {
            client.delete(absolute("/library/anime/$id", prefs.serverUrl)) {
                addCommonHeaders(prefs.sessionCookie)
            }
        }
        ensureSuccess(response)
    }

    suspend fun saveLibraryProgress(
        payload: NativePlayerOpenPayload,
        currentTimeMs: Long,
        durationMs: Long,
    ) {
        if (payload.anilistId <= 0 || durationMs <= 0) return
        val episode = payload.episodes.getOrNull(payload.currentEpisodeIndex)
        val currentTimeSeconds = currentTimeMs.coerceAtLeast(0) / 1_000.0
        val durationSeconds = durationMs.coerceAtLeast(0) / 1_000.0
        postBody<LibraryProgressRequest, JsonObject>(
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
                completed = durationSeconds > 0 && currentTimeSeconds / durationSeconds >= .92,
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
            directPlayback = true,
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

    suspend fun testSourceAuth(id: String): JsonObject =
        post("/sources/${id.pathSegment()}/auth/test", JsonObject(emptyMap()))
    suspend fun playbackTicket(
        payload: NativePlayerOpenPayload,
        preferredMode: String,
        engine: String,
    ): PlaybackTicket {
        val prefs = preferences.state.first()
        val response = request {
            client.post(absolute("/api/native/playback-ticket", prefs.serverUrl)) {
                addCommonHeaders(prefs.sessionCookie)
                header("X-Waluna-Playback-Engine", engine)
                contentType(ContentType.Application.Json)
                setBody(
                    NativePlaybackTicketRequest(
                        playbackId = NativePlayerOpenPayload.normalizePlaybackId(payload.playbackId),
                        preferredMode = preferredMode,
                        streamPath = payload.streamPath,
                        modeHint = payload.modeHint,
                        resumeMs = payload.startMs,
                        playbackEngine = engine,
                    ),
                )
            }
        }
        ensureSuccess(response)
        val ticket = decode<NativePlaybackTicketResponse>(response)
        if (!ticket.ok || ticket.streamPath.isBlank()) {
            throw WalunaNetworkException.InvalidResponse(
                IllegalStateException(ticket.message ?: "Ticket de reprodução recusado"),
            )
        }
        return PlaybackTicket(
            playbackId = ticket.playbackId,
            mode = ticket.mode,
            streamPath = ticket.streamPath,
            mimeType = ticket.mimeType,
            headers = ticket.headers,
            expiresIn = ticket.expiresIn,
            resumeMs = ticket.resumeMs,
        )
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
        val prefs = preferences.state.first()
        val response = request {
            client.get(absolute(path, prefs.serverUrl)) {
                addCommonHeaders(prefs.sessionCookie)
                block()
            }
        }
        ensureSuccess(response)
        return decode(response)
    }

    private suspend inline fun <reified T> post(path: String, body: JsonObject): T {
        val prefs = preferences.state.first()
        val response = request {
            client.post(absolute(path, prefs.serverUrl)) {
                addCommonHeaders(prefs.sessionCookie)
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
        val prefs = preferences.state.first()
        val response = request {
            client.post(absolute(path, prefs.serverUrl)) {
                addCommonHeaders(prefs.sessionCookie)
                contentType(ContentType.Application.Json)
                setBody(body)
            }
        }
        ensureSuccess(response)
        return decode(response)
    }

    private fun String.pathSegment(): String =
        java.net.URLEncoder.encode(this, Charsets.UTF_8.name()).replace("+", "%20")

    private fun String.queryValue(): String =
        java.net.URLEncoder.encode(this, Charsets.UTF_8.name()).replace("+", "%20")

    private fun absolute(path: String, base: String): String {
        return ApiRoute.resolve(base, path)
    }

    private fun io.ktor.client.request.HttpRequestBuilder.addCommonHeaders(sessionCookie: String?) {
        header(HttpHeaders.Accept, ContentType.Application.Json)
        header(CLIENT_HEADER, "android-native")
        sessionCookie?.let { header(HttpHeaders.Cookie, it) }
    }

    private suspend fun request(block: suspend () -> HttpResponse): HttpResponse {
        val started = SystemClock.elapsedRealtime()
        return safely(block).also { response ->
            WalunaPerf.event(
                "api_request",
                SystemClock.elapsedRealtime() - started,
                "method=${response.call.request.method.value} path=${response.call.request.url.encodedPath}",
            )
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
        val message = runCatching { response.bodyAsText() }.getOrDefault("HTTP ${response.status.value}")
        throw WalunaNetworkException.Http(response.status.value, message.take(240))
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
        private val LOOPBACK_HOSTS = setOf("127.0.0.1", "localhost", "0.0.0.0", "::1")
        private val ALLOWED_PATH_PREFIXES = listOf("/sources/", "/stream", "/torrents/")
    }
}
