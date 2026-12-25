package dev.kyl8.waluna.mobile.ui.downloads

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.domain.model.SeedTorrentDto
import dev.kyl8.waluna.mobile.domain.model.TorrentFileInfo
import dev.kyl8.waluna.mobile.domain.model.TorrentPeerDto
import dev.kyl8.waluna.mobile.player.NativePlayerOpenPayload
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

data class PeersSheetState(
    val torrentId: String,
    val torrentName: String,
    val loading: Boolean = true,
    val peers: List<TorrentPeerDto> = emptyList(),
    val countryByIp: Map<String, String?> = emptyMap(),
    val error: String? = null,
)

data class DownloadsState(
    val loading: Boolean = true,
    val items: List<SeedTorrentDto> = emptyList(),
    val error: String? = null,
    val busyDownloadId: String? = null,
    val addingMagnet: Boolean = false,
    val pendingDownload: SeedTorrentDto? = null,
    val files: List<TorrentFileInfo> = emptyList(),
    val peersSheet: PeersSheetState? = null,
    val playerRequest: NativePlayerOpenPayload? = null,
)

class DownloadsViewModel(private val api: WalunaApiClient) : ViewModel() {
    private val mutableState = MutableStateFlow(DownloadsState())
    val state: StateFlow<DownloadsState> = mutableState.asStateFlow()
    private val geoCache = mutableMapOf<String, String?>()

    init {
        viewModelScope.launch {
            while (isActive) {
                fetch(silent = mutableState.value.items.isNotEmpty())
                val hasActive = mutableState.value.items.any {
                    it.state.lowercase() in ACTIVE_STATUSES || it.isSeeding
                }
                delay(if (hasActive) 2_500 else 10_000)
            }
        }
    }

    fun refresh(silent: Boolean = false) {
        viewModelScope.launch { fetch(silent) }
    }

    fun addMagnet(magnet: String, selectFiles: Boolean, onDone: () -> Unit) {
        val clean = magnet.trim()
        if (clean.isBlank() || mutableState.value.addingMagnet) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(addingMagnet = true, error = null)
            runCatching { api.startTorrent(clean, selectFiles) }
                .onSuccess { res ->
                    mutableState.value = mutableState.value.copy(addingMagnet = false)
                    if (!res.ok) {
                        mutableState.value = mutableState.value.copy(error = res.error ?: "Falha ao iniciar torrent.")
                    } else {
                        fetch(silent = true)
                        onDone()
                    }
                }
                .onFailure {
                    mutableState.value = mutableState.value.copy(
                        addingMagnet = false,
                        error = it.message ?: "Não foi possível adicionar o magnet.",
                    )
                }
        }
    }

    fun openPeers(torrent: SeedTorrentDto) {
        val id = torrent.downloadId
        mutableState.value = mutableState.value.copy(
            peersSheet = PeersSheetState(torrentId = id, torrentName = torrent.name.ifBlank { id }, loading = true),
        )
        viewModelScope.launch {
            runCatching { api.torrentPeers(id).peers }
                .onSuccess { peers ->
                    val current = mutableState.value.peersSheet ?: return@onSuccess
                    if (current.torrentId != id) return@onSuccess
                    mutableState.value = mutableState.value.copy(
                        peersSheet = current.copy(loading = false, peers = peers, countryByIp = geoCache.toMap()),
                    )
                    // Resolve country flags lazily for unique IPs
                    val ips = peers.map { it.peerIp.ifBlank { it.ip.substringBefore(':') } }.distinct().take(24)
                    for (ip in ips) {
                        if (ip.isBlank() || ip in geoCache) continue
                        val code = api.resolvePeerCountry(ip)
                        geoCache[ip] = code
                        val latest = mutableState.value.peersSheet
                        if (latest != null && latest.torrentId == id) {
                            mutableState.value = mutableState.value.copy(
                                peersSheet = latest.copy(countryByIp = geoCache.toMap()),
                            )
                        }
                    }
                }
                .onFailure { err ->
                    val current = mutableState.value.peersSheet ?: return@onFailure
                    if (current.torrentId != id) return@onFailure
                    mutableState.value = mutableState.value.copy(
                        peersSheet = current.copy(loading = false, error = err.message ?: "Não foi possível carregar peers."),
                    )
                }
        }
    }

    fun dismissPeers() {
        mutableState.value = mutableState.value.copy(peersSheet = null)
    }

    fun pause(id: String) = mutateDownload(id) { api.pauseDownload(id) }
    fun resume(id: String) = mutateDownload(id) { api.resumeDownload(id) }
    fun stop(id: String, trash: Boolean) {
        if (mutableState.value.busyDownloadId != null) return
        val previous = mutableState.value.items
        mutableState.value = mutableState.value.copy(
            busyDownloadId = id,
            items = previous.filterNot { it.downloadId == id },
            error = null,
        )
        viewModelScope.launch {
            runCatching { api.stopDownload(id, trash) }
                .onSuccess {
                    fetch(silent = true)
                    mutableState.value = mutableState.value.copy(busyDownloadId = null)
                }
                .onFailure {
                    mutableState.value = mutableState.value.copy(
                        busyDownloadId = null,
                        items = previous,
                        error = it.message ?: "Não foi possível remover o torrent.",
                    )
                }
        }
    }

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
                        error = it.message ?: "Não foi possível atualizar o torrent.",
                    )
                }
        }
    }

    fun open(download: SeedTorrentDto) {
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
                    error = it.message ?: "Não foi possível abrir o torrent.",
                )
            }
        }
    }

    fun selectFile(download: SeedTorrentDto, file: TorrentFileInfo) {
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

    private suspend fun preparePlayerRequest(download: SeedTorrentDto, file: TorrentFileInfo): NativePlayerOpenPayload {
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
        runCatching {
            runCatching { api.seedTorrents().torrents }.getOrElse {
                api.activeDownloads().downloads.map { d ->
                    SeedTorrentDto(
                        downloadId = d.downloadId,
                        name = d.name,
                        state = d.status,
                        progress = d.progress,
                        progressBytes = d.downloaded,
                        totalBytes = d.total,
                        uploadedBytes = d.uploadedTotal,
                        downloadSpeedMbps = d.downloadSpeed / 1_048_576.0,
                        uploadSpeedMbps = d.uploadSpeed / 1_048_576.0,
                        peersConnected = d.peers,
                        peersSeen = d.peers,
                        finished = d.progress >= 100.0 || d.status.equals("seeding", true),
                        isSeeding = d.status.equals("seeding", true),
                    )
                }
            }
        }
            .onSuccess { items ->
                mutableState.value = mutableState.value.copy(
                    loading = false,
                    items = items,
                    error = if (silent) mutableState.value.error else null,
                )
            }
            .onFailure { mutableState.value = mutableState.value.copy(loading = false, error = it.message ?: "Falha ao carregar torrents.") }
    }

    private fun isVideoFile(name: String): Boolean =
        name.substringAfterLast('.', "").lowercase() in setOf("mkv", "mp4", "avi", "mov", "flv", "wmv", "webm", "m4v")

    private companion object {
        val ACTIVE_STATUSES = setOf("downloading", "initializing", "pending", "selecting_files", "live")
    }
}
