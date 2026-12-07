package dev.kyl8.waluna.mobile.ui.calendar

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.ApplicationScope
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.core.prefetch.ImagePrefetchManager
import dev.kyl8.waluna.mobile.core.prefetch.PrefetchPriority
import dev.kyl8.waluna.mobile.domain.model.NekoBtMedia
import dev.kyl8.waluna.mobile.domain.model.ReleaseCalendarFilter
import dev.kyl8.waluna.mobile.domain.model.TorrentFileInfo
import dev.kyl8.waluna.mobile.domain.model.TorrentResult
import dev.kyl8.waluna.mobile.player.NativePlayerOpenPayload
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.net.URLEncoder

data class ReleaseCalendarState(
    val checkingConfig: Boolean = true,
    val configured: Boolean = false,
    val loading: Boolean = false,
    val loadingMore: Boolean = false,
    val query: String = "",
    val filter: ReleaseCalendarFilter = ReleaseCalendarFilter(),
    val releases: List<TorrentResult> = emptyList(),
    val media: Map<String, NekoBtMedia> = emptyMap(),
    val more: Boolean = false,
    val offset: Int = 0,
    val error: String? = null,
    val notice: String? = null,
    val busyId: String? = null,
    val pendingTorrent: TorrentResult? = null,
    val pendingDownloadId: String? = null,
    val pendingFiles: List<TorrentFileInfo> = emptyList(),
    val playerRequest: NativePlayerOpenPayload? = null,
)

class ReleaseCalendarViewModel(
    private val api: WalunaApiClient,
    private val images: ImagePrefetchManager,
    private val applicationScope: ApplicationScope,
) : ViewModel() {
    private val mutableState = MutableStateFlow(ReleaseCalendarState())
    val state: StateFlow<ReleaseCalendarState> = mutableState.asStateFlow()
    private var searchJob: Job? = null
    private var loadMoreJob: Job? = null

    init { refresh() }

    fun refresh() {
        searchJob?.cancel()
        loadMoreJob?.cancel()
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(checkingConfig = true, error = null)
            runCatching { api.torrentProviderConfig() }
                .onSuccess { config ->
                    val enabled = config.provider == "nekobt" && config.nekobt.apiKeyConfigured
                    mutableState.value = mutableState.value.copy(checkingConfig = false, configured = enabled)
                    if (enabled) load(reset = true)
                }
                .onFailure {
                    mutableState.value = mutableState.value.copy(
                        checkingConfig = false,
                        configured = false,
                        error = it.message ?: "Não foi possível verificar o nekoBT.",
                    )
                }
        }
    }

    fun search(value: String) {
        mutableState.value = mutableState.value.copy(query = value)
        searchJob?.cancel()
        loadMoreJob?.cancel()
        searchJob = viewModelScope.launch {
            delay(350)
            load(reset = true)
        }
    }

    fun applyFilter(filter: ReleaseCalendarFilter) {
        mutableState.value = mutableState.value.copy(filter = filter)
        searchJob?.cancel()
        loadMoreJob?.cancel()
        searchJob = viewModelScope.launch { load(reset = true) }
    }

    fun loadMore() {
        val current = mutableState.value
        if (!current.more || current.loading || current.loadingMore) return
        loadMoreJob?.cancel()
        loadMoreJob = viewModelScope.launch { load(reset = false) }
    }

    fun download(result: TorrentResult) {
        if (mutableState.value.busyId != null) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(busyId = result.key(), notice = null, error = null)
            runCatching { api.startTorrent(result.magnet, selectFiles = false) }
                .onSuccess { response ->
                    mutableState.value = if (response.ok) {
                        mutableState.value.copy(busyId = null, notice = "Download iniciado.")
                    } else {
                        mutableState.value.copy(busyId = null, error = response.error ?: "Não foi possível iniciar o download.")
                    }
                }
                .onFailure { mutableState.value = mutableState.value.copy(busyId = null, error = it.message ?: "Falha ao iniciar download.") }
        }
    }

    fun watch(result: TorrentResult) {
        if (mutableState.value.busyId != null) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(busyId = result.key(), notice = null, error = null)
            runCatching {
                val detailed = if (result.capabilities.torrentDetails && result.id != null) api.torrentDetails(result) else result
                val started = api.startTorrent(detailed.magnet, selectFiles = true)
                if (!started.ok) error(started.error ?: "Não foi possível iniciar o torrent.")
                val downloadId = started.downloadId ?: started.id ?: error("Torrent sem identificador de download.")
                val structured = detailed.files.orEmpty().map { file ->
                    TorrentFileInfo(file.name.ifBlank { file.path.substringAfterLast('/') }, file.path, file.length, file.index)
                }.filter { isVideoFile(it.name.ifBlank { it.path }) }
                val files = try {
                    val resolved = if (structured.isNotEmpty()) structured else waitForVideoFiles(downloadId)
                    if (resolved.isEmpty()) error("Nenhum arquivo de vídeo foi encontrado.")
                    resolved
                } catch (error: Throwable) {
                    runCatching { withContext(NonCancellable) { api.stopDownload(downloadId, trash = false) } }
                    throw error
                }
                if (files.size == 1) {
                    try {
                        openPlayer(detailed, downloadId, files.first())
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
                        busyId = null,
                        pendingTorrent = detailed,
                        pendingDownloadId = downloadId,
                        pendingFiles = files,
                    )
                }
            }.onFailure { mutableState.value = mutableState.value.copy(busyId = null, error = it.message ?: "Falha ao preparar o torrent.") }
        }
    }

    fun selectFile(file: TorrentFileInfo) {
        val current = mutableState.value
        if (current.busyId != null) return
        val torrent = current.pendingTorrent ?: return
        val downloadId = current.pendingDownloadId ?: return
        viewModelScope.launch {
            mutableState.value = current.copy(busyId = torrent.key(), error = null)
            runCatching { openPlayer(torrent, downloadId, file) }
                .onFailure { mutableState.value = mutableState.value.copy(busyId = null, error = it.message ?: "Falha ao abrir o arquivo.") }
        }
    }

    fun dismissFiles() {
        val pendingId = mutableState.value.pendingDownloadId
        mutableState.value = mutableState.value.copy(pendingTorrent = null, pendingDownloadId = null, pendingFiles = emptyList())
        if (!pendingId.isNullOrBlank()) {
            viewModelScope.launch { runCatching { api.stopDownload(pendingId, trash = false) } }
        }
    }

    fun playerOpened() {
        mutableState.value = mutableState.value.copy(playerRequest = null)
    }

    fun clearMessage() {
        mutableState.value = mutableState.value.copy(error = null, notice = null)
    }

    private suspend fun load(reset: Boolean) {
        val current = mutableState.value
        if (!current.configured) return
        mutableState.value = current.copy(
            loading = reset,
            loadingMore = !reset,
            error = null,
        )
        // O backend devolve o offset efetivamente utilizado; para a próxima página usamos a quantidade já carregada.
        val requestOffset = if (reset) 0 else current.releases.size
        runCatching { api.torrentReleases(current.query, PAGE_SIZE, requestOffset, current.filter) }
            .onSuccess { response ->
                images.preloadUrls(response.media.values.mapNotNull(NekoBtMedia::bannerUrl), PrefetchPriority.HIGH)
                val releases = if (reset) response.data else (current.releases + response.data).distinctBy { it.key() }
                mutableState.value = mutableState.value.copy(
                    loading = false,
                    loadingMore = false,
                    releases = releases,
                    media = if (reset) response.media else current.media + response.media,
                    more = response.more,
                    offset = response.offset,
                    error = null,
                )
            }
            .onFailure {
                if (it is CancellationException) throw it
                mutableState.value = mutableState.value.copy(
                    loading = false,
                    loadingMore = false,
                    error = it.message ?: "Não foi possível carregar releases.",
                )
            }
    }

    private suspend fun waitForVideoFiles(downloadId: String): List<TorrentFileInfo> {
        repeat(METADATA_ATTEMPTS) { attempt ->
            val response = api.torrentFiles(downloadId)
            if (!response.ok && !response.pending) error(response.error ?: "Não foi possível inspecionar o torrent.")
            val files = response.files.filter { isVideoFile(it.name.ifBlank { it.path }) }
            if (files.isNotEmpty()) return files
            if (attempt < METADATA_ATTEMPTS - 1) delay(METADATA_INTERVAL_MS)
        }
        return emptyList()
    }

    private suspend fun openPlayer(torrent: TorrentResult, downloadId: String, file: TorrentFileInfo) {
        api.selectTorrentFile(downloadId, file.index)
        val media = torrent.mediaId?.let { mutableState.value.media[it] }
        val encodedId = URLEncoder.encode(downloadId, Charsets.UTF_8.name()).replace("+", "%20")
        mutableState.value = mutableState.value.copy(
            busyId = null,
            pendingTorrent = null,
            pendingDownloadId = null,
            pendingFiles = emptyList(),
            playerRequest = NativePlayerOpenPayload(
                playbackId = NativePlayerOpenPayload.buildPlaybackId("release", downloadId, file.index, System.currentTimeMillis()),
                sourceId = "torrent:${torrent.provider}",
                poster = media?.bannerUrl,
                banner = media?.bannerUrl,
                streamPath = "/stream?id=$encodedId&file=${file.index}",
                modeHint = "direct",
                directStreamId = downloadId,
                directStreamFileIndex = file.index,
                title = media?.title?.takeIf(String::isNotBlank) ?: torrent.title,
                episodeTitle = file.name,
                autoplay = false,
            ),
        )
    }

    override fun onCleared() {
        val pendingId = mutableState.value.pendingDownloadId
        if (!pendingId.isNullOrBlank()) {
            applicationScope.io.launch {
                runCatching { api.stopDownload(pendingId, trash = false) }
            }
        }
        super.onCleared()
    }

    private fun TorrentResult.key(): String = id ?: magnet

    private fun isVideoFile(name: String): Boolean = name.substringAfterLast('.', "").lowercase() in VIDEO_EXTENSIONS

    private companion object {
        const val PAGE_SIZE = 24
        const val METADATA_ATTEMPTS = 45
        const val METADATA_INTERVAL_MS = 1_000L
        val VIDEO_EXTENSIONS = setOf("mkv", "mp4", "avi", "mov", "webm", "m4v")
    }
}
