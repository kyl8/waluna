package dev.kyl8.waluna.mobile.ui.downloads

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.domain.model.TorrentDownload
import dev.kyl8.waluna.mobile.domain.model.TorrentFileInfo
import dev.kyl8.waluna.mobile.player.NativePlayerOpenPayload
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

data class DownloadsState(
    val loading: Boolean = true,
    val items: List<TorrentDownload> = emptyList(),
    val error: String? = null,
    val busyDownloadId: String? = null,
    val pendingDownload: TorrentDownload? = null,
    val files: List<TorrentFileInfo> = emptyList(),
    val playerRequest: NativePlayerOpenPayload? = null,
)

class DownloadsViewModel(private val api: WalunaApiClient) : ViewModel() {
    private val mutableState = MutableStateFlow(DownloadsState())
    val state: StateFlow<DownloadsState> = mutableState.asStateFlow()

    init {
        viewModelScope.launch {
            while (isActive) {
                fetch(silent = mutableState.value.items.isNotEmpty())
                val active = mutableState.value.items.any {
                    it.status.lowercase() in ACTIVE_STATUSES
                }
                delay(if (active) 2_000 else 10_000)
            }
        }
    }

    fun refresh(silent: Boolean = false) {
        viewModelScope.launch { fetch(silent) }
    }

    fun pause(id: String) = mutateDownload(id) { api.pauseDownload(id) }

    fun resume(id: String) = mutateDownload(id) { api.resumeDownload(id) }

    fun stop(id: String, trash: Boolean) = mutateDownload(id) { api.stopDownload(id, trash) }

    private fun mutateDownload(id: String, action: suspend () -> Unit) {
        if (mutableState.value.busyDownloadId != null) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(busyDownloadId = id, error = null)
            runCatching { action() }
                .onSuccess {
                    fetch(silent = true)
                    mutableState.value = mutableState.value.copy(busyDownloadId = null)
                }
                .onFailure {
                    mutableState.value = mutableState.value.copy(
                        busyDownloadId = null,
                        error = it.message ?: "Não foi possível atualizar o download.",
                    )
                }
        }
    }

    fun open(download: TorrentDownload) {
        if (mutableState.value.busyDownloadId != null) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(busyDownloadId = download.downloadId, error = null)
            runCatching {
                var files = emptyList<TorrentFileInfo>()
                for (attempt in 0 until 45) {
                    val response = api.torrentFiles(download.downloadId)
                    if (!response.ok && !response.pending) error(response.error ?: "Não foi possível inspecionar o torrent.")
                    files = response.files.filter { isVideoFile(it.name.ifBlank { it.path }) }
                    if (files.isNotEmpty()) break
                    if (attempt < 44) delay(1_000)
                }
                if (files.isEmpty()) error("Nenhum arquivo de vídeo disponível neste torrent.")
                if (files.size == 1) {
                    Pair<NativePlayerOpenPayload?, List<TorrentFileInfo>>(preparePlayerRequest(download, files.first()), emptyList())
                } else {
                    Pair<NativePlayerOpenPayload?, List<TorrentFileInfo>>(null, files)
                }
            }.onSuccess { (request, files) ->
                if (request != null) {
                    mutableState.value = mutableState.value.copy(
                        busyDownloadId = null,
                        files = emptyList(),
                        pendingDownload = null,
                        playerRequest = request,
                    )
                } else {
                    mutableState.value = mutableState.value.copy(
                        busyDownloadId = null,
                        pendingDownload = download,
                        files = files,
                    )
                }
            }.onFailure {
                mutableState.value = mutableState.value.copy(
                    busyDownloadId = null,
                    error = it.message ?: "Não foi possível abrir o download.",
                )
            }
        }
    }

    fun selectFile(download: TorrentDownload, file: TorrentFileInfo) {
        if (mutableState.value.busyDownloadId != null) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(busyDownloadId = download.downloadId, error = null)
            runCatching { preparePlayerRequest(download, file) }
                .onSuccess { request ->
                    mutableState.value = mutableState.value.copy(
                        busyDownloadId = null,
                        files = emptyList(),
                        pendingDownload = null,
                        playerRequest = request,
                    )
                }.onFailure {
                    mutableState.value = mutableState.value.copy(
                        busyDownloadId = null,
                        error = it.message ?: "Não foi possível abrir o arquivo.",
                    )
                }
        }
    }

    private suspend fun preparePlayerRequest(download: TorrentDownload, file: TorrentFileInfo): NativePlayerOpenPayload {
        api.selectTorrentFile(download.downloadId, file.index)
        val encodedId = java.net.URLEncoder.encode(download.downloadId, Charsets.UTF_8.name()).replace("+", "%20")
        return NativePlayerOpenPayload(
            playbackId = NativePlayerOpenPayload.buildPlaybackId("download", download.downloadId, file.index, System.currentTimeMillis()),
            streamPath = "/stream?id=$encodedId&file=${file.index}",
            modeHint = "direct",
            directStreamId = download.downloadId,
            directStreamFileIndex = file.index,
            title = download.name.ifBlank { file.name },
            episodeTitle = file.name,
            autoplay = false,
        )
    }

    fun dismissFiles() {
        mutableState.value = mutableState.value.copy(files = emptyList(), pendingDownload = null)
    }

    fun playerOpened() {
        mutableState.value = mutableState.value.copy(playerRequest = null)
    }

    fun dismissError() {
        mutableState.value = mutableState.value.copy(error = null)
    }

    private suspend fun fetch(silent: Boolean) {
        if (!silent) mutableState.value = mutableState.value.copy(loading = true, error = null)
        runCatching { api.activeDownloads().downloads }
            .onSuccess { items ->
                mutableState.value = mutableState.value.copy(
                    loading = false,
                    items = items,
                    error = if (silent) mutableState.value.error else null,
                )
            }
            .onFailure { mutableState.value = mutableState.value.copy(loading = false, error = it.message ?: "Falha ao carregar downloads.") }
    }

    private fun isVideoFile(name: String): Boolean =
        name.substringAfterLast('.', "").lowercase() in setOf("mkv", "mp4", "avi", "mov", "flv", "wmv", "webm", "m4v")

    private companion object {
        val ACTIVE_STATUSES = setOf("downloading", "initializing", "pending", "selecting_files")
    }
}
