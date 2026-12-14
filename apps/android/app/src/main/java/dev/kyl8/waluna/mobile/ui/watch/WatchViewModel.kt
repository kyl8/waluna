package dev.kyl8.waluna.mobile.ui.watch

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.ApplicationScope
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.data.settings.WalunaSettingsStore
import dev.kyl8.waluna.mobile.domain.model.AnimeDetailsBundle
import dev.kyl8.waluna.mobile.domain.model.EpisodeDto
import dev.kyl8.waluna.mobile.domain.model.SourceEpisode
import dev.kyl8.waluna.mobile.domain.model.SourceCandidate
import dev.kyl8.waluna.mobile.domain.model.StreamingSource
import dev.kyl8.waluna.mobile.domain.model.TorrentFileInfo
import dev.kyl8.waluna.mobile.domain.model.TorrentResult
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepository
import dev.kyl8.waluna.mobile.player.NativeAudioTrack
import dev.kyl8.waluna.mobile.player.NativeEpisode
import dev.kyl8.waluna.mobile.player.NativePlayerOpenPayload
import dev.kyl8.waluna.mobile.player.NativeSubtitle
import dev.kyl8.waluna.mobile.player.buildNativeQualityOptions
import dev.kyl8.waluna.mobile.player.extractSourceSkips
import dev.kyl8.waluna.mobile.player.resolveEpisodeTitle
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive

enum class WatchMode { STREAMING, TORRENT }

data class SourceDirectoryFrame(
    val label: String,
    val entries: List<SourceEpisode>,
)

data class WatchSourceState(
    val loading: Boolean = true,
    val resolving: Boolean = false,
    val bundle: AnimeDetailsBundle? = null,
    val sources: List<StreamingSource> = emptyList(),
    val selectedSourceId: String? = null,
    val sourceEpisodes: List<SourceEpisode> = emptyList(),
    val sourceCandidates: List<SourceCandidate> = emptyList(),
    val sourceDirectoryStack: List<SourceDirectoryFrame> = emptyList(),
    val targetEpisode: Double = 1.0,
    val message: String? = null,
    val playerRequest: NativePlayerOpenPayload? = null,
    val mode: WatchMode = WatchMode.STREAMING,
    val torrentResults: List<TorrentResult> = emptyList(),
    val torrentFiles: List<TorrentFileInfo> = emptyList(),
    val pendingTorrent: TorrentResult? = null,
    val pendingDownloadId: String? = null,
    val notice: String? = null,
    val torrentFallbackAvailable: Boolean = false,
)

interface WatchController {
    val state: StateFlow<WatchSourceState>
    fun load()
    fun selectSource(sourceId: String)
    fun play(episode: SourceEpisode? = null)
    fun selectCandidate(candidate: SourceCandidate) = Unit
    fun openDirectory(directory: SourceEpisode) = Unit
    fun closeDirectory() = Unit
    fun changeSourceMatch() = Unit
    fun useTorrentFallback() = Unit
    fun retryTorrents() = Unit
    fun playerOpened()
    fun playIndex(index: Int)
    fun playTorrent(result: TorrentResult) = Unit
    fun downloadTorrent(result: TorrentResult) = Unit
    fun selectTorrentFile(file: TorrentFileInfo) = Unit
    fun cancelTorrentFiles() = Unit
}

class WatchViewModel(
    private val animeId: Int,
    initialEpisode: Double,
    private val repository: WalunaRepository,
    private val api: WalunaApiClient,
    private val settingsStore: WalunaSettingsStore,
    private val applicationScope: ApplicationScope,
) : ViewModel(), WatchController {
    private val mutableState = MutableStateFlow(
        WatchSourceState(targetEpisode = initialEpisode, torrentFallbackAvailable = true),
    )
    override val state: StateFlow<WatchSourceState> = mutableState.asStateFlow()

    init { load() }

    override fun load() {
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(loading = true, message = null)
            runCatching {
                coroutineScope {
                    val bundle = async { repository.details(animeId) }
                    val settings = async { settingsStore.get() }
                    val sources = async {
                        api.enabledStreamingSources().data
                            .filter { it.enabled && it.sourceType.lowercase() in setOf("anime", "streaming") }
                            .sortedBy(StreamingSource::priority)
                    }
                    Triple(bundle.await(), sources.await(), settings.await())
                }
            }.onSuccess { (bundle, sources, settings) ->
                if (!settings.content.enableStreaming) {
                    mutableState.value = mutableState.value.copy(
                        loading = true,
                        bundle = bundle,
                        sources = emptyList(),
                        selectedSourceId = null,
                        mode = WatchMode.TORRENT,
                        message = null,
                    )
                    loadTorrents(bundle, mutableState.value.targetEpisode)
                    return@onSuccess
                }
                val selected = sources.firstOrNull { it.id == bundle.libraryItem?.sourceId }?.id
                    ?: sources.firstOrNull()?.id
                mutableState.value = mutableState.value.copy(
                    loading = false,
                    bundle = bundle,
                    sources = sources,
                    selectedSourceId = selected,
                    message = if (selected == null) "Nenhuma source de streaming está habilitada no servidor." else null,
                    mode = WatchMode.STREAMING,
                )
                if (selected != null) loadEpisodes(selected)
            }.onFailure { mutableState.value = mutableState.value.copy(loading = false, message = it.message ?: "Não foi possível preparar este episódio.") }
        }
    }

    override fun selectSource(sourceId: String) {
        mutableState.value = mutableState.value.copy(
            selectedSourceId = sourceId,
            sourceEpisodes = emptyList(),
            sourceCandidates = emptyList(),
            sourceDirectoryStack = emptyList(),
            message = null,
        )
        loadEpisodes(sourceId)
    }

    override fun selectCandidate(candidate: SourceCandidate) {
        val current = mutableState.value
        val sourceId = current.selectedSourceId ?: return
        val source = current.sources.firstOrNull { it.id == sourceId } ?: return
        val bundle = current.bundle ?: return
        val sourceAnimeId = sourceAnimeId(candidate, source)
        if (sourceAnimeId == null) {
            mutableState.value = current.copy(message = "Este resultado não possui um identificador compatível.")
            return
        }
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(loading = true, message = null)
            runCatching {
                api.saveSourceMatch(
                    source = sourceId,
                    animeTitle = bundle.anime.displayTitle,
                    candidate = candidate,
                    sourceAnimeId = sourceAnimeId,
                    sourcePayload = sourcePayload(candidate, sourceAnimeId),
                    anilistId = animeId,
                ).also { if (!it.ok) error(it.error ?: "Não foi possível salvar a correspondência.") }
            }.onSuccess {
                mutableState.value = mutableState.value.copy(sourceCandidates = emptyList())
                loadEpisodes(sourceId, matchChecked = true)
            }.onFailure {
                mutableState.value = mutableState.value.copy(
                    loading = false,
                    message = it.message ?: "Não foi possível salvar a correspondência.",
                )
            }
        }
    }

    override fun changeSourceMatch() {
        val current = mutableState.value
        val sourceId = current.selectedSourceId ?: return
        val bundle = current.bundle ?: return
        loadCandidates(sourceId, bundle)
    }

    override fun openDirectory(directory: SourceEpisode) {
        if (!directory.isDirectoryEntry) {
            play(directory)
            return
        }
        val current = mutableState.value
        val sourceId = current.selectedSourceId ?: return
        viewModelScope.launch {
            mutableState.value = current.copy(loading = true, message = null)
            runCatching {
                api.sourceDirectoryEpisodes(sourceId, directory, current.targetEpisode, animeId).also {
                    if (!it.ok) error(it.error ?: "Não foi possível abrir esta pasta.")
                }
            }.onSuccess { response ->
                val latest = mutableState.value
                if (latest.selectedSourceId != sourceId || latest.mode != WatchMode.STREAMING) return@onSuccess
                val entries = response.episodes.sortedWith(
                    compareByDescending<SourceEpisode>(SourceEpisode::isDirectoryEntry).thenBy(SourceEpisode::number),
                )
                mutableState.value = latest.copy(
                    loading = false,
                    sourceEpisodes = entries,
                    sourceDirectoryStack = latest.sourceDirectoryStack + SourceDirectoryFrame(directory.title, latest.sourceEpisodes),
                    message = if (entries.isEmpty()) "Esta pasta não contém episódios reproduzíveis." else null,
                )
            }.onFailure {
                val latest = mutableState.value
                if (latest.selectedSourceId != sourceId || latest.mode != WatchMode.STREAMING) return@onFailure
                mutableState.value = latest.copy(loading = false, message = friendlySourceError(it.message, sourceId))
            }
        }
    }

    override fun closeDirectory() {
        val current = mutableState.value
        val previous = current.sourceDirectoryStack.lastOrNull() ?: return
        mutableState.value = current.copy(
            sourceEpisodes = previous.entries,
            sourceDirectoryStack = current.sourceDirectoryStack.dropLast(1),
            message = null,
        )
    }

    override fun useTorrentFallback() {
        val current = mutableState.value
        val bundle = current.bundle ?: return
        mutableState.value = current.copy(
            mode = WatchMode.TORRENT,
            selectedSourceId = null,
            sourceCandidates = emptyList(),
            sourceEpisodes = emptyList(),
            sourceDirectoryStack = emptyList(),
            message = null,
        )
        loadTorrents(bundle, current.targetEpisode)
    }

    override fun retryTorrents() {
        val current = mutableState.value
        val bundle = current.bundle
        if (bundle == null) {
            load()
            return
        }
        loadTorrents(bundle, current.targetEpisode)
    }

    override fun play(episode: SourceEpisode?) {
        val current = mutableState.value
        if (current.resolving) return
        val bundle = current.bundle ?: return
        val sourceId = current.selectedSourceId ?: return
        val playable = current.sourceEpisodes.filterNot(SourceEpisode::isDirectoryEntry)
        val selected = episode ?: playable.minByOrNull { kotlin.math.abs(it.number - current.targetEpisode) }
            ?: directoryForEpisode(current, current.targetEpisode)
        if (selected == null) {
            mutableState.value = current.copy(message = "A source não retornou este episódio.")
            return
        }
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(resolving = true, message = null)
            runCatching {
                val aliases = aliases(bundle)
                val settings = settingsStore.get()
                val effectiveEpisode = if (selected.isDirectoryEntry) current.targetEpisode else selected.number
                val resolved = api.resolveSourceStream(
                    sourceId,
                    bundle.anime.displayTitle,
                    aliases,
                    animeId,
                    selected,
                    settings.content.preferredAudio,
                    targetEpisodeNumber = effectiveEpisode,
                )
                if (!resolved.ok || resolved.url.isNullOrBlank()) error(resolved.error ?: "A source não retornou um stream reproduzível.")
                val stream = resolved.streams.firstOrNull { it.url == resolved.url } ?: resolved.streams.firstOrNull()
                val (qualityOptions, selectedQualityId) = buildNativeQualityOptions(resolved) { url ->
                    api.relativeServerPath(url)
                }
                val sourceSkips = extractSourceSkips(resolved.streams)
                val path = api.relativeServerPath(resolved.url)
                val sourceFiles = current.sourceEpisodes.filterNot(SourceEpisode::isDirectoryEntry)
                val nativeEpisodes = if (selected.isDirectoryEntry && bundle.episodes.isNotEmpty()) {
                    bundle.episodes.map { metadata ->
                        NativeEpisode(
                            id = metadata.id ?: metadata.uid.ifBlank { "episode-${metadata.number}" },
                            number = metadata.number,
                            numberDisplay = formatEpisode(metadata.number),
                            title = episodeDisplayTitle(metadata, metadata.number, null),
                            image = metadata.imageUrl,
                            description = metadata.synopsis ?: metadata.overview,
                            duration = metadata.runtime.takeIf { it > 0 }?.let { "${it}m" },
                        )
                    }
                } else {
                    sourceFiles.map { sourceEpisode ->
                        val metadata = bundle.episodes.minByOrNull { kotlin.math.abs(it.number - sourceEpisode.number) }
                            ?.takeIf { kotlin.math.abs(it.number - sourceEpisode.number) < .25 }
                        NativeEpisode(
                            id = sourceEpisode.id,
                            number = sourceEpisode.number,
                            numberDisplay = formatEpisode(sourceEpisode.number),
                            title = episodeDisplayTitle(metadata, sourceEpisode.number, sourceEpisode.title),
                            image = sourceEpisode.poster?.takeIf(String::isNotBlank) ?: metadata?.imageUrl,
                            description = metadata?.synopsis ?: metadata?.overview,
                            duration = metadata?.runtime?.takeIf { it > 0 }?.let { "${it}m" },
                        )
                    }
                }
                val index = nativeEpisodes.indexOfFirst { kotlin.math.abs(it.number - effectiveEpisode) < EPISODE_MATCH_TOLERANCE }.coerceAtLeast(0)
                val savedProgress = bundle.libraryItem?.progress
                val resumeMs = savedProgress
                    ?.takeIf {
                        !it.completed &&
                            it.currentEpisode != null &&
                            kotlin.math.abs(it.currentEpisode - effectiveEpisode) < EPISODE_MATCH_TOLERANCE
                    }
                    ?.currentTime
                    ?.coerceAtLeast(0.0)
                    ?.times(1_000.0)
                    ?.toLong()
                    ?: 0L
                NativePlayerOpenPayload(
                    playbackId = NativePlayerOpenPayload.buildPlaybackId("source", sourceId, animeId, selected.id, System.currentTimeMillis()),
                    anilistId = bundle.anime.ids?.anilist?.takeIf { it > 0 } ?: animeId,
                    malId = bundle.anime.malId,
                    searchTitle = bundle.anime.titles?.romaji?.takeIf(String::isNotBlank) ?: bundle.anime.displayTitle,
                    infoSource = if ((bundle.anime.ids?.anilist ?: 0) <= 0) "tmdb" else null,
                    sourceId = sourceId,
                    poster = bundle.anime.posterUrl,
                    banner = bundle.anime.backdropUrl,
                    totalEpisodes = bundle.anime.episodes,
                    streamPath = path,
                    modeHint = if (stream?.streamType.equals("hls", ignoreCase = true) || path.contains(".m3u8")) "hls" else "auto",
                    title = bundle.anime.displayTitle,
                    episodeTitle = episodeDisplayTitle(
                        bundle.episodes.minByOrNull { kotlin.math.abs(it.number - effectiveEpisode) }
                            ?.takeIf { kotlin.math.abs(it.number - effectiveEpisode) < .25 },
                        effectiveEpisode,
                        selected.title,
                    ),
                    startMs = resumeMs,
                    autoplay = settings.playback.autoplay,
                    episodes = nativeEpisodes,
                    currentEpisodeIndex = index,
                    subtitles = stream?.subtitles.orEmpty().mapIndexedNotNull { subtitleIndex, subtitle ->
                        runCatching { api.relativeServerPath(subtitle.url) }.getOrNull()?.let { subtitlePath ->
                            NativeSubtitle(
                                id = "source-sub-$subtitleIndex",
                                label = subtitle.label ?: subtitle.lang ?: "Legenda ${subtitleIndex + 1}",
                                language = subtitle.lang,
                                src = subtitlePath,
                                kind = subtitle.format,
                            )
                        }
                    },
                    audioTracks = emptyList<NativeAudioTrack>(),
                    selectedQualityId = selectedQualityId,
                    qualities = qualityOptions,
                    sourceSkips = sourceSkips,
                )
            }.onSuccess { request -> mutableState.value = mutableState.value.copy(resolving = false, playerRequest = request) }
                .onFailure { mutableState.value = mutableState.value.copy(resolving = false, message = friendlySourceError(it.message, sourceId)) }
        }
    }

    override fun playerOpened() {
        mutableState.value = mutableState.value.copy(playerRequest = null)
    }

    override fun playIndex(index: Int) {
        val current = mutableState.value
        if (current.mode == WatchMode.TORRENT) {
            val episode = current.bundle?.episodes?.getOrNull(index)?.number ?: return
            val stalePendingId = current.pendingDownloadId
            mutableState.value = current.copy(targetEpisode = episode, torrentFiles = emptyList(), pendingTorrent = null, pendingDownloadId = null)
            if (!stalePendingId.isNullOrBlank()) {
                viewModelScope.launch { runCatching { api.stopDownload(stalePendingId, trash = false) } }
            }
            current.bundle?.let { loadTorrents(it, episode) }
        } else {
            val playable = current.sourceEpisodes.filterNot(SourceEpisode::isDirectoryEntry)
            val directories = current.sourceEpisodes.filter(SourceEpisode::isDirectoryEntry)
            if (playable.isNotEmpty()) {
                playable.getOrNull(index)?.let(::play)
            } else if (directories.isNotEmpty()) {
                val metadata = current.bundle?.episodes?.getOrNull(index) ?: return
                mutableState.value = current.copy(targetEpisode = metadata.number)
                play(directoryForEpisode(mutableState.value, metadata.number))
            }
        }
    }

    override fun downloadTorrent(result: TorrentResult) {
        if (mutableState.value.resolving) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(resolving = true, notice = null, message = null)
            runCatching {
                api.startTorrent(result.magnet, selectFiles = false).also { response ->
                    if (!response.ok) error(response.error ?: "Não foi possível iniciar o download.")
                }
            }.onSuccess {
                    mutableState.value = mutableState.value.copy(resolving = false, notice = "Download iniciado.")
            }.onFailure { mutableState.value = mutableState.value.copy(resolving = false, message = it.message ?: "Falha ao iniciar o download.") }
        }
    }

    override fun playTorrent(result: TorrentResult) {
        if (mutableState.value.resolving) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(resolving = true, notice = null, message = null)
            runCatching {
                val detailed = api.torrentDetails(result)
                val started = api.startTorrent(detailed.magnet, selectFiles = true)
                if (!started.ok) error(started.error ?: "Não foi possível iniciar o torrent.")
                val downloadId = started.downloadId ?: started.id ?: error("Torrent sem identificador de download.")
                val structured = detailed.files.orEmpty().map { file ->
                    TorrentFileInfo(file.name.ifBlank { file.path.substringAfterLast('/') }, file.path, file.length, file.index)
                }.filter { isVideoFile(it.name.ifBlank { it.path }) }
                val files = try {
                    if (structured.isNotEmpty()) structured else waitForVideoFiles(downloadId)
                } catch (error: Throwable) {
                    runCatching { withContext(NonCancellable) { api.stopDownload(downloadId, trash = false) } }
                    throw error
                }
                if (files.isEmpty()) {
                    runCatching { withContext(NonCancellable) { api.stopDownload(downloadId, trash = false) } }
                    error("A metadata do torrent não disponibilizou arquivos de vídeo.")
                }
                if (files.size == 1) {
                    try {
                        openTorrentPlayer(detailed, downloadId, files.first())
                    } catch (error: Throwable) {
                        runCatching { withContext(NonCancellable) { api.stopDownload(downloadId, trash = false) } }
                        throw error
                    }
                    null
                } else {
                    Triple(detailed, downloadId, files)
                }
            }.onSuccess { pending ->
                if (pending != null) {
                    val (detailed, downloadId, files) = pending
                    mutableState.value = mutableState.value.copy(
                        resolving = false,
                        pendingTorrent = detailed,
                        pendingDownloadId = downloadId,
                        torrentFiles = files,
                    )
                }
            }.onFailure { mutableState.value = mutableState.value.copy(resolving = false, message = it.message ?: "Falha ao preparar o torrent.") }
        }
    }

    override fun selectTorrentFile(file: TorrentFileInfo) {
        val current = mutableState.value
        val torrent = current.pendingTorrent ?: return
        val downloadId = current.pendingDownloadId ?: return
        if (current.resolving) return
        viewModelScope.launch {
            mutableState.value = current.copy(resolving = true, message = null)
            runCatching { openTorrentPlayer(torrent, downloadId, file) }
                .onFailure { mutableState.value = mutableState.value.copy(resolving = false, message = it.message ?: "Falha ao selecionar o arquivo.") }
        }
    }

    override fun cancelTorrentFiles() {
        val pendingId = mutableState.value.pendingDownloadId
        mutableState.value = mutableState.value.copy(torrentFiles = emptyList(), pendingTorrent = null, pendingDownloadId = null)
        if (!pendingId.isNullOrBlank()) {
            viewModelScope.launch { runCatching { api.stopDownload(pendingId, trash = false) } }
        }
    }

    private fun loadEpisodes(sourceId: String, matchChecked: Boolean = false) {
        val bundle = mutableState.value.bundle ?: return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(loading = true, message = null)
            val source = mutableState.value.sources.firstOrNull { it.id == sourceId }
            if (!matchChecked && source?.matching?.requiresManualSelection == true) {
                val match = runCatching { api.sourceMatch(sourceId, animeId) }
                    .onFailure {
                        mutableState.value = mutableState.value.copy(
                            loading = false,
                            message = it.message ?: "Não foi possível consultar a correspondência desta source.",
                        )
                    }.getOrNull() ?: return@launch
                if (match.data == null) {
                    loadCandidates(sourceId, bundle)
                    return@launch
                }
            }
            runCatching { api.sourceEpisodes(sourceId, bundle.anime.displayTitle, aliases(bundle), animeId) }
                .onSuccess { response ->
                    if (mutableState.value.selectedSourceId != sourceId) return@onSuccess
                    mutableState.value = mutableState.value.copy(
                        loading = false,
                        sourceCandidates = emptyList(),
                        sourceEpisodes = response.episodes.sortedBy(SourceEpisode::number),
                        sourceDirectoryStack = emptyList(),
                        message = if (response.ok) null else friendlySourceError(response.error, sourceId),
                    )
                }.onFailure {
                    if (mutableState.value.selectedSourceId != sourceId) return@onFailure
                    mutableState.value = mutableState.value.copy(loading = false, message = friendlySourceError(it.message, sourceId))
                }
        }
    }

    private fun loadCandidates(sourceId: String, bundle: AnimeDetailsBundle) {
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(
                loading = true,
                sourceEpisodes = emptyList(),
                sourceCandidates = emptyList(),
                sourceDirectoryStack = emptyList(),
                message = null,
            )
            runCatching {
                val source = mutableState.value.sources.first { it.id == sourceId }
                val response = api.sourceCandidates(sourceId, bundle.anime.displayTitle, aliases(bundle), animeId)
                if (!response.ok) error(response.error ?: "A source não retornou resultados.")
                response.data.filter { sourceAnimeId(it, source) != null }
            }.onSuccess { candidates ->
                if (mutableState.value.selectedSourceId != sourceId || mutableState.value.mode != WatchMode.STREAMING) return@onSuccess
                mutableState.value = mutableState.value.copy(
                    loading = false,
                    sourceCandidates = candidates,
                    message = if (candidates.isEmpty()) "Nenhum resultado compatível foi encontrado nesta source." else null,
                )
            }.onFailure {
                if (mutableState.value.selectedSourceId != sourceId || mutableState.value.mode != WatchMode.STREAMING) return@onFailure
                mutableState.value = mutableState.value.copy(
                    loading = false,
                    message = friendlySourceError(it.message, sourceId),
                )
            }
        }
    }

    private fun sourceAnimeId(candidate: SourceCandidate, source: StreamingSource): String? {
        val configured = source.matching.candidateIdFields.ifEmpty { listOf("url", "href", "id", "path") }
        val value = configured.firstNotNullOfOrNull { field ->
            when (field) {
                "id" -> candidate.id
                "anime_id", "animeId" -> candidate.animeId
                "url" -> candidate.url
                "href" -> candidate.href
                "path" -> candidate.path
                else -> null
            }?.takeIf(String::isNotBlank)
                ?: candidate.raw[field]?.runCatching { jsonPrimitive.contentOrNull }?.getOrNull()?.takeIf(String::isNotBlank)
        } ?: return null

        val requirements = source.matching.candidateRequirements
        if (requirements?.isDirectory == true && !isDirectory(candidate)) return null
        val pattern = requirements?.idPattern
        if (!pattern.isNullOrBlank() && !runCatching { Regex(pattern, RegexOption.IGNORE_CASE).containsMatchIn(value) }.getOrDefault(false)) return null
        return value
    }

    private fun sourcePayload(candidate: SourceCandidate, sourceAnimeId: String): JsonObject {
        val map = candidate.raw.toMutableMap()
        fun putIfMissing(key: String, value: String?) {
            if (map[key] == null && !value.isNullOrBlank()) map[key] = JsonPrimitive(value)
        }
        putIfMissing("id", candidate.id ?: sourceAnimeId)
        putIfMissing("path", candidate.path ?: sourceAnimeId)
        putIfMissing("url", candidate.url ?: candidate.href ?: sourceAnimeId)
        putIfMissing("title", candidate.displayTitle)
        if (map["isDirectory"] == null) map["isDirectory"] = JsonPrimitive(isDirectory(candidate))
        putIfMissing("matchType", candidate.matchType)
        return JsonObject(map)
    }

    private fun isDirectory(candidate: SourceCandidate): Boolean {
        if (candidate.isDirectory == true) return true
        if (candidate.raw["isDirectory"]?.runCatching { jsonPrimitive.booleanOrNull }?.getOrNull() == true) return true
        if (candidate.raw["is_directory"]?.runCatching { jsonPrimitive.booleanOrNull }?.getOrNull() == true) return true
        return candidate.raw["type"]?.runCatching { jsonPrimitive.contentOrNull?.lowercase() }?.getOrNull() in setOf("directory", "folder")
    }

    private fun friendlySourceError(message: String?, sourceId: String): String {
        val sourceName = mutableState.value.sources.firstOrNull { it.id == sourceId }?.name ?: sourceId
        return sourceFailureMessage(message, sourceName)
    }

    private fun directoryForEpisode(state: WatchSourceState, episodeNumber: Double): SourceEpisode? {
        val directories = state.sourceEpisodes.filter(SourceEpisode::isDirectoryEntry)
        if (directories.isEmpty()) return null
        val season = state.bundle?.episodes
            ?.minByOrNull { kotlin.math.abs(it.number - episodeNumber) }
            ?.let { it.seasonNumber ?: it.season }
        return season?.let { target -> directories.firstOrNull { it.number.toInt() == target } }
            ?: directories.first()
    }

    private fun loadTorrents(bundle: AnimeDetailsBundle, episode: Double) {
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(loading = true, message = null, torrentResults = emptyList())
            val preferredTitle = bundle.anime.titles?.romaji?.takeIf(String::isNotBlank) ?: bundle.anime.displayTitle
            val episodeNumber = episode.toInt().coerceAtLeast(1)
            val query = "$preferredTitle ${episodeNumber.toString().padStart(2, '0')}"
            runCatching { api.searchTorrents(query, preferredTitle, episodeNumber).data }
                .onSuccess { results -> mutableState.value = mutableState.value.copy(loading = false, torrentResults = results, message = if (results.isEmpty()) "Nenhum torrent encontrado para este episódio." else null) }
                .onFailure { mutableState.value = mutableState.value.copy(loading = false, message = it.message ?: "Não foi possível buscar torrents.") }
        }
    }

    private suspend fun waitForVideoFiles(downloadId: String): List<TorrentFileInfo> {
        repeat(TORRENT_METADATA_ATTEMPTS) { attempt ->
            val response = api.torrentFiles(downloadId)
            if (!response.ok && !response.pending) error(response.error ?: "Não foi possível inspecionar o torrent.")
            val files = response.files.filter { isVideoFile(it.name.ifBlank { it.path }) }
            if (files.isNotEmpty()) return files
            if (attempt < TORRENT_METADATA_ATTEMPTS - 1) delay(TORRENT_METADATA_INTERVAL_MS)
        }
        return emptyList()
    }

    private suspend fun openTorrentPlayer(torrent: TorrentResult, downloadId: String, file: TorrentFileInfo) {
        api.selectTorrentFile(downloadId, file.index)
        val current = mutableState.value
        val bundle = current.bundle ?: error("Anime indisponível")
        val episodes = bundle.episodes.map { episode ->
            NativeEpisode(
                id = episode.id ?: episode.uid.ifBlank { "episode-${episode.number}" },
                number = episode.number,
                numberDisplay = formatEpisode(episode.number),
                title = episodeDisplayTitle(episode, episode.number, null),
                image = episode.imageUrl,
                description = episode.synopsis ?: episode.overview,
                duration = episode.runtime.takeIf { it > 0 }?.let { "${it}m" },
            )
        }
        val episodeIndex = episodes.indexOfFirst { kotlin.math.abs(it.number - current.targetEpisode) < EPISODE_MATCH_TOLERANCE }.coerceAtLeast(0)
        val saved = bundle.libraryItem?.progress
        val resumeMs = saved?.takeIf { !it.completed && it.currentEpisode != null && kotlin.math.abs(it.currentEpisode - current.targetEpisode) < EPISODE_MATCH_TOLERANCE }
            ?.currentTime?.times(1_000.0)?.toLong()?.coerceAtLeast(0) ?: 0L
        val encodedId = java.net.URLEncoder.encode(downloadId, Charsets.UTF_8.name()).replace("+", "%20")
        mutableState.value = current.copy(
            resolving = false,
            torrentFiles = emptyList(),
            pendingTorrent = null,
            pendingDownloadId = null,
            playerRequest = NativePlayerOpenPayload(
                playbackId = NativePlayerOpenPayload.buildPlaybackId("torrent", downloadId, file.index, System.currentTimeMillis()),
                anilistId = animeId,
                malId = bundle.anime.malId,
                sourceId = "torrent:${torrent.provider}",
                poster = bundle.anime.posterUrl,
                banner = bundle.anime.backdropUrl,
                totalEpisodes = bundle.anime.episodes,
                streamPath = "/stream?id=$encodedId&file=${file.index}",
                modeHint = "direct",
                directStreamId = downloadId,
                directStreamFileIndex = file.index,
                title = bundle.anime.displayTitle,
                episodeTitle = episodes.getOrNull(episodeIndex)?.title ?: file.name,
                startMs = resumeMs,
                autoplay = false,
                episodes = episodes,
                currentEpisodeIndex = episodeIndex,
            ),
        )
    }

    private fun aliases(bundle: AnimeDetailsBundle): List<String> = listOfNotNull(
        bundle.anime.titles?.romaji,
        bundle.anime.titles?.english,
        bundle.anime.titles?.native,
        bundle.anime.titles?.portuguese,
    ).filter(String::isNotBlank).distinct()

    override fun onCleared() {
        val pendingId = mutableState.value.pendingDownloadId
        if (!pendingId.isNullOrBlank()) {
            applicationScope.io.launch {
                runCatching { api.stopDownload(pendingId, trash = false) }
            }
        }
        super.onCleared()
    }

    private fun isVideoFile(name: String): Boolean = name.substringAfterLast('.', "").lowercase() in VIDEO_EXTENSIONS
}

private fun formatEpisode(value: Double): String = if (value % 1.0 == 0.0) value.toInt().toString() else value.toString()

private fun episodeDisplayTitle(metadata: EpisodeDto?, episodeNumber: Double, fallback: String?): String {
    val number = formatEpisode(episodeNumber)
    return resolveEpisodeTitle(metadata, episodeNumber, fallback) ?: "Episódio $number"
}

private const val EPISODE_MATCH_TOLERANCE = 0.001
private const val TORRENT_METADATA_ATTEMPTS = 45
private const val TORRENT_METADATA_INTERVAL_MS = 1_000L
private val VIDEO_EXTENSIONS = setOf("mkv", "mp4", "avi", "mov", "flv", "wmv", "webm", "m4v")
