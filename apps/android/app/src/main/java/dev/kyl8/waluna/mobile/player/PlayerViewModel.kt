package dev.kyl8.waluna.mobile.player

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.ApplicationScope
import dev.kyl8.waluna.mobile.core.cache.SessionRequestCache
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.data.local.WalunaPreferences
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

sealed interface PlayerLoadState {
    data object Idle : PlayerLoadState
    data class AwaitingResume(
        val resumeMs: Long,
        val title: String,
        val subtitle: String,
    ) : PlayerLoadState
    data object Loading : PlayerLoadState
    data class Ready(
        val engine: PlaybackEngine,
        val media: PlaybackMediaSource,
        val mode: String,
    ) : PlayerLoadState
    data class Error(val message: String) : PlayerLoadState
}

class PlayerViewModel(
    private val api: WalunaApiClient,
    private val playerManager: PlayerManager,
    private val preferences: WalunaPreferences,
    private val applicationScope: ApplicationScope,
    private val sessionCache: SessionRequestCache,
    private val episodeSkipsFetcher: EpisodeSkipsFetcher,
) : ViewModel() {
    private val mutableLoadState = MutableStateFlow<PlayerLoadState>(PlayerLoadState.Idle)
    val loadState: StateFlow<PlayerLoadState> = mutableLoadState.asStateFlow()
    private val mutableRemoteSkipSegments = MutableStateFlow<List<SkipSegment>>(emptyList())
    val remoteSkipSegments: StateFlow<List<SkipSegment>> = mutableRemoteSkipSegments.asStateFlow()
    private val mutableActivePayload = MutableStateFlow<NativePlayerOpenPayload?>(null)
    val activePayload: StateFlow<NativePlayerOpenPayload?> = mutableActivePayload.asStateFlow()

    private var payload: NativePlayerOpenPayload? = null
    private var ticketJob: Job? = null
    private var prepareJob: Job? = null
    private var stateObserver: Job? = null
    private var progressSaver: Job? = null
    private var skipLookupJob: Job? = null
    private var skipLookupKey: String? = null
    private var preparedUri: String? = null
    private var allowServerResume = true
    @Volatile private var hasObservedPlayback = false
    @Volatile private var lastKnownPositionMs = 0L
    @Volatile private var lastSavedPositionMs = -1L

    fun initialize(request: NativePlayerOpenPayload) {
        if (payload?.playbackId == request.playbackId) return
        payload = request
        mutableActivePayload.value = request
        preparedUri = null
        skipLookupJob?.cancel()
        skipLookupJob = null
        skipLookupKey = null
        mutableRemoteSkipSegments.value = emptyList()
        allowServerResume = true
        hasObservedPlayback = false
        lastKnownPositionMs = request.startMs.coerceAtLeast(0L)
        lastSavedPositionMs = -1L
        if (request.startMs >= RESUME_PROMPT_MIN_MS) {
            val episode = request.episodes.getOrNull(request.currentEpisodeIndex)
            mutableLoadState.value = PlayerLoadState.AwaitingResume(
                resumeMs = request.startMs,
                title = request.title,
                subtitle = formatPlayerEpisodeSubtitle(episode, request.currentEpisodeIndex, request.episodeTitle),
            )
        } else {
            requestTicket()
        }
    }

    fun chooseResume() {
        val request = payload ?: return
        allowServerResume = true
        lastKnownPositionMs = request.startMs.coerceAtLeast(0L)
        requestTicket()
    }

    fun chooseStartOver() {
        val request = payload ?: return
        payload = request.copy(startMs = 0L)
        mutableActivePayload.value = payload
        allowServerResume = false
        lastKnownPositionMs = 0L
        requestTicket()
    }

    fun selectQuality(option: NativeQualityOption) {
        val current = payload ?: return
        if (current.streamPath == option.streamPath && current.selectedQualityId == option.id) return
        val currentPositionMs = (mutableLoadState.value as? PlayerLoadState.Ready)
            ?.engine?.state?.value?.positionMs?.coerceAtLeast(0L)
            ?: lastKnownPositionMs.coerceAtLeast(0L)
        val updated = current.copy(
            streamPath = option.streamPath,
            modeHint = option.modeHint,
            selectedQualityId = option.id,
            startMs = currentPositionMs,
        )
        payload = updated
        mutableActivePayload.value = updated
        lastKnownPositionMs = currentPositionMs
        allowServerResume = false
        preparedUri = null
        requestTicket()
    }

    fun retry() {
        preparedUri = null
        requestTicket()
    }

    fun prepare(engine: PlaybackEngine, media: PlaybackMediaSource) {
        val currentState = engine.state.value
        // Avoid restarting playback at 00:00 if Compose recomposes or returns from PiP
        // while this ViewModel's engine already owns the active media session.
        if (preparedUri == media.uri && (currentState.prepared || currentState.isBuffering) && currentState.error == null) {
            return
        }
        preparedUri = media.uri
        val effectiveStartMs = if (hasObservedPlayback) lastKnownPositionMs else maxOf(media.startPositionMs, lastKnownPositionMs)
        val resumeMedia = if (effectiveStartMs != media.startPositionMs) {
            media.copy(startPositionMs = effectiveStartMs)
        } else {
            media
        }

        prepareJob?.cancel()
        prepareJob = viewModelScope.launch {
            runCatching { engine.prepare(resumeMedia) }
                .onFailure {
                    if (it is CancellationException) throw it
                    preparedUri = null
                    Log.e(TAG, "Falha ao inicializar ${engine.javaClass.simpleName}", it)
                    mutableLoadState.value = PlayerLoadState.Error(playerFailureMessage(it, engine))
                }
        }
        stateObserver?.cancel()
        stateObserver = viewModelScope.launch {
            engine.state.collectLatest { state ->
                if (state.prepared && state.positionMs > 0) {
                    hasObservedPlayback = true
                    lastKnownPositionMs = state.positionMs
                }
                if (state.prepared && state.durationMs > 0) {
                    maybeFetchRemoteSkips(state.durationMs)
                }
            }
        }
        progressSaver?.cancel()
        progressSaver = viewModelScope.launch {
            delay(PROGRESS_INITIAL_DELAY_MS)
            while (true) {
                persistProgress(engine, force = false)
                delay(PROGRESS_INTERVAL_MS)
            }
        }
    }

    fun togglePlayPause() {
        val ready = mutableLoadState.value as? PlayerLoadState.Ready ?: return
        if (ready.engine.state.value.isPlaying) ready.engine.pause() else ready.engine.play()
    }

    fun isPlaying(): Boolean =
        (mutableLoadState.value as? PlayerLoadState.Ready)?.engine?.state?.value?.isPlaying == true

    fun persistProgress(force: Boolean = true) {
        val ready = mutableLoadState.value as? PlayerLoadState.Ready ?: return
        // Snapshot now: on dispose/stop the engine may reset before the coroutine runs.
        val snapshot = ready.engine.state.value
        val scope = if (force) applicationScope.io else viewModelScope
        scope.launch { persistProgress(snapshot, force) }
    }

    private suspend fun persistProgress(engine: PlaybackEngine, force: Boolean) = persistProgress(engine.state.value, force)

    private suspend fun persistProgress(state: PlaybackState, force: Boolean) {
        val request = payload ?: return
        if (!state.prepared || state.durationMs <= 0 || state.positionMs <= 0) return
        if (!force && lastSavedPositionMs >= 0 && kotlin.math.abs(state.positionMs - lastSavedPositionMs) < MIN_PROGRESS_DELTA_MS) return
        runCatching { api.saveLibraryProgress(request, state.positionMs, state.durationMs) }
            .onSuccess {
                lastSavedPositionMs = state.positionMs
                runCatching {
                    val prefix = "${api.cacheNamespace()}::"
                    sessionCache.invalidatePrefix("${prefix}home")
                    if (request.anilistId > 0) {
                        sessionCache.invalidatePrefix("${prefix}details:${request.anilistId}")
                    }
                }
            }
    }

    private fun requestTicket() {
        val request = payload ?: return
        ticketJob?.cancel()
        prepareJob?.cancel()
        ticketJob = viewModelScope.launch {
            mutableLoadState.value = PlayerLoadState.Loading
            runCatching {
                val prefs = preferences.state.first()
                val engine = playerManager.engine(prefs.playerEngine)
                val resumeMs = when {
                    hasObservedPlayback -> lastKnownPositionMs
                    allowServerResume -> maxOf(request.startMs, lastKnownPositionMs)
                    else -> lastKnownPositionMs
                }
                val ticket = api.playbackTicket(
                    payload = request.copy(startMs = resumeMs),
                )
                val subtitles = request.subtitles.map { subtitle ->
                    ExternalSubtitle(
                        id = subtitle.id,
                        label = subtitle.label,
                        language = subtitle.language,
                        uri = if (subtitle.src.startsWith('/')) api.absoluteUrl(subtitle.src) else subtitle.src,
                    )
                }
                val effectiveStartMs = if (allowServerResume && !hasObservedPlayback) maxOf(ticket.resumeMs, resumeMs) else resumeMs
                PlayerLoadState.Ready(
                    engine = engine,
                    media = PlaybackMediaSource(
                        uri = api.absoluteUrl(ticket.streamPath),
                        title = request.title,
                        subtitle = request.episodeTitle,
                        headers = ticket.headers,
                        externalSubtitles = subtitles,
                        startPositionMs = effectiveStartMs,
                    ),
                    mode = ticket.mode,
                )
            }.onSuccess { mutableLoadState.value = it }
                .onFailure {
                    if (it is CancellationException) throw it
                    Log.e(TAG, "Falha ao preparar ticket de reprodução", it)
                    mutableLoadState.value = PlayerLoadState.Error(playerFailureMessage(it, null))
                }
        }
    }

    private fun playerFailureMessage(error: Throwable, engine: PlaybackEngine?): String {
        val causes = generateSequence(error) { it.cause }.take(8).toList()
        val mpvInitializationFailure = engine is MpvPlaybackEngine && causes.any { cause ->
            cause is UnsatisfiedLinkError ||
                cause is ExceptionInInitializerError ||
                cause is NoClassDefFoundError ||
                cause.javaClass.name.contains("MPVLib", ignoreCase = true) ||
                cause.message?.contains("MPVLib", ignoreCase = true) == true
        }
        if (mpvInitializationFailure) {
            return "A libmpv não conseguiu carregar os componentes nativos neste aparelho. Tente novamente ou selecione libVLC nas Configurações."
        }
        return causes.firstNotNullOfOrNull { it.message?.takeIf(String::isNotBlank) }
            ?: "Não foi possível preparar a reprodução."
    }

    private fun maybeFetchRemoteSkips(durationMs: Long) {
        val request = payload ?: return
        val durationSec = (durationMs / 1_000L).coerceAtLeast(0L)
        if (durationSec <= 0L) return
        val key = "${request.playbackId}:$durationSec"
        if (skipLookupKey == key) return
        skipLookupKey = key
        skipLookupJob?.cancel()
        skipLookupJob = viewModelScope.launch {
            val segments = withContext(Dispatchers.IO) {
                runCatching { episodeSkipsFetcher.fetchSkips(request, durationMs) }
                    .getOrDefault(emptyList())
            }
            if (payload?.playbackId == request.playbackId) {
                mutableRemoteSkipSegments.value = segments
            }
        }
    }

    override fun onCleared() {
        ticketJob?.cancel()
        prepareJob?.cancel()
        stateObserver?.cancel()
        progressSaver?.cancel()
        skipLookupJob?.cancel()
        playerManager.releaseAll()
        super.onCleared()
    }

    companion object {
        private const val TAG = "WalunaPlayer"
        private const val RESUME_PROMPT_MIN_MS = 5_000L
        private const val PROGRESS_INITIAL_DELAY_MS = 5_000L
        private const val PROGRESS_INTERVAL_MS = 15_000L
        private const val MIN_PROGRESS_DELTA_MS = 5_000L
    }
}
