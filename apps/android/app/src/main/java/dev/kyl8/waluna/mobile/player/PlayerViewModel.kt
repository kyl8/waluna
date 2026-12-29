package dev.kyl8.waluna.mobile.player

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.ApplicationScope
import dev.kyl8.waluna.mobile.core.cache.SessionRequestCache
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.data.local.NativePreferences
import dev.kyl8.waluna.mobile.data.local.WalunaPreferences
import dev.kyl8.waluna.mobile.domain.model.RoomPlaybackRequestDto
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.roundToInt

enum class ScrobbleState {
    MONITORING,
    SAVING,
    SCROBBLED,
    ERROR,
    UNAVAILABLE,
}

data class PlayerScrobbleTelemetry(
    val state: ScrobbleState = ScrobbleState.MONITORING,
    val episodeNumber: Int = 1,
    val totalEpisodes: Int? = null,
    val thresholdPercent: Int = 85,
    val thresholdRemainingSeconds: Int = 120,
    val minDurationForRemaining: Int = 180,
    val lastSavedPositionMs: Long? = null,
    val lastSavedAtMs: Long? = null,
    val scrobbledAtMs: Long? = null,
    val scrobbledPositionMs: Long? = null,
    val scrobbledPercent: Int? = null,
    val libraryStatus: String? = null,
    val libraryProgress: Int? = null,
    val lastError: String? = null,
    val reason: String? = null,
)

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
    private val mutableScrobbleTelemetry = MutableStateFlow(PlayerScrobbleTelemetry())
    val scrobbleTelemetry: StateFlow<PlayerScrobbleTelemetry> = mutableScrobbleTelemetry.asStateFlow()
    private val mutableScrobbleNotice = MutableStateFlow<String?>(null)
    val scrobbleNotice: StateFlow<String?> = mutableScrobbleNotice.asStateFlow()

    val nativePrefs: StateFlow<NativePreferences> = preferences.state.stateIn(
        scope = viewModelScope,
        started = SharingStarted.Eagerly,
        initialValue = NativePreferences(),
    )

    private var payload: NativePlayerOpenPayload? = null
    private var ticketJob: Job? = null
    private var prepareJob: Job? = null
    private var stateObserver: Job? = null
    private var progressSaver: Job? = null
    private var skipLookupJob: Job? = null
    private var noticeDismissJob: Job? = null
    private var roomSyncJob: Job? = null
    private var skipLookupKey: String? = null
    private var preparedUri: String? = null
    private var allowServerResume = true
    @Volatile private var hasObservedPlayback = false
    @Volatile private var lastKnownPositionMs = 0L
    @Volatile private var lastSavedPositionMs = -1L
    @Volatile private var hasScrobbledThisEpisode = false
    @Volatile private var thresholdTriggerFired = false
    @Volatile private var lastAppliedRoomSeq = -1L
    @Volatile private var suppressRoomOutboundUntilMs = 0L
    @Volatile private var lastSyncedRoomMediaKey: String? = null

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
        hasScrobbledThisEpisode = false
        thresholdTriggerFired = false
        mutableScrobbleNotice.value = null

        val epNum = resolveEpisodeNumber(request)
        mutableScrobbleTelemetry.value = if (request.anilistId <= 0) {
            PlayerScrobbleTelemetry(
                state = ScrobbleState.UNAVAILABLE,
                episodeNumber = epNum,
                totalEpisodes = request.totalEpisodes,
                reason = "Fonte externa sem vínculo AniList",
            )
        } else {
            PlayerScrobbleTelemetry(
                state = ScrobbleState.MONITORING,
                episodeNumber = epNum,
                totalEpisodes = request.totalEpisodes,
            )
        }

        if (request.anilistId > 0) {
            viewModelScope.launch {
                val entry = runCatching { api.libraryAnime(request.anilistId) }.getOrNull()
                if (entry != null && payload?.playbackId == request.playbackId) {
                    val watched = entry.episodesWatched ?: entry.progress.watchedEpisodes.size
                    mutableScrobbleTelemetry.update {
                        it.copy(
                            libraryStatus = entry.status,
                            libraryProgress = watched,
                            totalEpisodes = it.totalEpisodes ?: entry.totalEpisodes,
                        )
                    }
                }
            }
        }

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

    fun setAutoSkipIntro(enabled: Boolean) {
        viewModelScope.launch { preferences.setAutoSkipIntro(enabled) }
    }

    fun setAutoSkipOutro(enabled: Boolean) {
        viewModelScope.launch { preferences.setAutoSkipOutro(enabled) }
    }

    fun setAutoplayNext(enabled: Boolean) {
        viewModelScope.launch { preferences.setAutoplayNext(enabled) }
    }

    fun dismissScrobbleNotice() {
        noticeDismissJob?.cancel()
        mutableScrobbleNotice.value = null
    }

    fun forceScrobble() {
        val ready = mutableLoadState.value as? PlayerLoadState.Ready ?: return
        val request = payload ?: return
        if (request.anilistId <= 0) return
        val snapshot = ready.engine.state.value
        val effectiveDuration = if (snapshot.durationMs > 0L) snapshot.durationMs else 1_440_000L
        val effectivePosition = if (snapshot.positionMs > 0L) snapshot.positionMs else effectiveDuration
        val forcedState = snapshot.copy(
            prepared = true,
            positionMs = effectivePosition,
            durationMs = effectiveDuration,
        )
        viewModelScope.launch {
            persistProgress(forcedState, force = true, explicitCompleted = true, manualForce = true)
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
                    val reachedThreshold = hasReachedScrobbleThreshold(state.positionMs, state.durationMs, state.ended)
                    if (reachedThreshold && !thresholdTriggerFired && !hasScrobbledThisEpisode) {
                        thresholdTriggerFired = true
                        viewModelScope.launch {
                            persistProgress(
                                state = state,
                                force = true,
                                explicitCompleted = state.ended.takeIf { it },
                                manualForce = false,
                            )
                        }
                    }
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
        startRoomSyncLoop(engine)
    }

    private fun startRoomSyncLoop(engine: PlaybackEngine) {
        roomSyncJob?.cancel()
        lastAppliedRoomSeq = -1L
        lastSyncedRoomMediaKey = null
        roomSyncJob = viewModelScope.launch {
            var lastLocalPlaying: Boolean? = null
            var lastLocalPosSec = -1.0
            var lastHeartbeatAtMs = 0L
            while (true) {
                val room = runCatching { api.currentRoom() }.getOrNull()
                if (room == null) {
                    lastLocalPlaying = null
                    lastLocalPosSec = -1.0
                    delay(ROOM_IDLE_POLL_MS)
                    continue
                }

                val st = engine.state.value
                val req = payload
                val canControl = room.isHost || room.allowGuestControl

                // Announce current episode to the room if we are Host/controller
                if (canControl && req != null && req.anilistId > 0) {
                    val epNum = resolveEpisodeNumber(req).toDouble()
                    val mediaKey = "${req.anilistId}:$epNum"
                    val sameRoomMedia = room.media?.anilistId == req.anilistId &&
                        room.media.episodeNumber == epNum
                    if (lastSyncedRoomMediaKey != mediaKey && !sameRoomMedia) {
                        lastSyncedRoomMediaKey = mediaKey
                        runCatching {
                            api.sendRoomPlayback(
                                RoomPlaybackRequestDto(
                                    action = "change_episode",
                                    anilistId = req.anilistId,
                                    episodeNumber = epNum,
                                    animeTitle = req.title,
                                    animePoster = req.poster,
                                    preferredSourceId = req.sourceId,
                                ),
                            )
                        }
                    }
                }

                // Apply remote playback sync when another peer updated the timeline
                val remotePb = room.playback
                val nowMs = System.currentTimeMillis()
                if (st.prepared && remotePb != null && remotePb.senderPeerId != room.localPeerId) {
                    val elapsedSec = if (remotePb.isPlaying && remotePb.sentAtMs > 0L) {
                        ((nowMs - remotePb.sentAtMs).coerceIn(0L, 15_000L) / 1000.0) * remotePb.playbackRate
                    } else 0.0
                    val expectedSec = (remotePb.positionSec + elapsedSec).coerceAtLeast(0.0)
                    val currentSec = st.positionMs / 1000.0
                    val drift = expectedSec - currentSec
                    val isNewSeq = remotePb.seq > lastAppliedRoomSeq

                    if (isNewSeq || kotlin.math.abs(drift) >= 0.5) {
                        suppressRoomOutboundUntilMs = nowMs + 1_800L
                        if (isNewSeq) {
                            lastAppliedRoomSeq = remotePb.seq
                            if (remotePb.isPlaying && !st.isPlaying) {
                                engine.play()
                            } else if (!remotePb.isPlaying && st.isPlaying) {
                                engine.pause()
                            }
                        }
                        when {
                            kotlin.math.abs(drift) > 2.0 -> {
                                engine.setPlaybackSpeed(remotePb.playbackRate.toFloat().coerceIn(0.5f, 2.0f))
                                engine.seekTo((expectedSec * 1000.0).toLong())
                            }
                            kotlin.math.abs(drift) >= 0.5 && remotePb.isPlaying -> {
                                val nudge = if (drift > 0.0) 1.05f else 0.95f
                                engine.setPlaybackSpeed(nudge)
                            }
                            else -> {
                                if (kotlin.math.abs(st.playbackSpeed - 1.0f) > 0.01f) {
                                    engine.setPlaybackSpeed(1.0f)
                                }
                            }
                        }
                    }
                }

                // Push local state changes if Host/controller and not suppressed by remote sync
                val curSec = st.positionMs / 1000.0
                if (st.prepared && canControl && nowMs >= suppressRoomOutboundUntilMs) {
                    val playChanged = lastLocalPlaying != null && lastLocalPlaying != st.isPlaying
                    val expectedAdvance = if (lastLocalPlaying == true) ROOM_ACTIVE_POLL_MS / 1000.0 else 0.0
                    val sought = lastLocalPosSec >= 0.0 && kotlin.math.abs((curSec - lastLocalPosSec) - expectedAdvance) > 2.6
                    when {
                        playChanged -> {
                            runCatching {
                                api.sendRoomPlayback(
                                    RoomPlaybackRequestDto(
                                        action = if (st.isPlaying) "play" else "pause",
                                        positionSec = curSec,
                                        playbackRate = st.playbackSpeed.toDouble(),
                                    ),
                                )
                            }
                            lastHeartbeatAtMs = nowMs
                        }
                        sought -> {
                            runCatching {
                                api.sendRoomPlayback(
                                    RoomPlaybackRequestDto(
                                        action = "seek",
                                        positionSec = curSec,
                                        playbackRate = st.playbackSpeed.toDouble(),
                                    ),
                                )
                            }
                            lastHeartbeatAtMs = nowMs
                        }
                        nowMs - lastHeartbeatAtMs >= 5_000L -> {
                            runCatching {
                                api.sendRoomPlayback(
                                    RoomPlaybackRequestDto(
                                        action = if (st.isPlaying) "play" else "pause",
                                        positionSec = curSec,
                                        playbackRate = st.playbackSpeed.toDouble(),
                                    ),
                                )
                            }
                            lastHeartbeatAtMs = nowMs
                        }
                    }
                } else if (nowMs - lastHeartbeatAtMs >= 5_000L) {
                    val statusStr = when {
                        !st.prepared || st.isBuffering -> "loading"
                        st.isPlaying -> "playing"
                        else -> "paused"
                    }
                    runCatching {
                        api.sendRoomPlayback(
                            RoomPlaybackRequestDto(
                                action = "player_status",
                                positionSec = curSec,
                                playerStatus = statusStr,
                            ),
                        )
                    }
                    lastHeartbeatAtMs = nowMs
                }

                if (st.prepared) {
                    lastLocalPlaying = st.isPlaying
                    lastLocalPosSec = curSec
                }
                delay(ROOM_ACTIVE_POLL_MS)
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
        scope.launch { persistProgress(snapshot, force = force) }
    }

    private suspend fun persistProgress(engine: PlaybackEngine, force: Boolean) =
        persistProgress(engine.state.value, force = force)

    private suspend fun persistProgress(
        state: PlaybackState,
        force: Boolean,
        explicitCompleted: Boolean? = null,
        manualForce: Boolean = false,
    ) {
        val request = payload ?: return
        if (request.anilistId <= 0) return
        if (!state.prepared || state.durationMs <= 0 || state.positionMs <= 0) return
        if (!force && lastSavedPositionMs >= 0 && kotlin.math.abs(state.positionMs - lastSavedPositionMs) < MIN_PROGRESS_DELTA_MS) return

        val willScrobble = manualForce ||
            explicitCompleted == true ||
            hasReachedScrobbleThreshold(state.positionMs, state.durationMs, state.ended)

        if (willScrobble) {
            mutableScrobbleTelemetry.update {
                it.copy(state = ScrobbleState.SAVING, lastError = null)
            }
        }

        runCatching {
            api.saveLibraryProgress(
                payload = request,
                currentTimeMs = state.positionMs,
                durationMs = state.durationMs,
                explicitCompleted = explicitCompleted,
            )
        }.onSuccess { response ->
            val nowMs = System.currentTimeMillis()
            lastSavedPositionMs = state.positionMs
            val percent = ((state.positionMs.toDouble() / state.durationMs.toDouble()) * 100.0)
                .roundToInt()
                .coerceIn(0, 100)
            val didScrobble = response?.scrobbled == true || (manualForce && response?.ok == true)
            val epNum = response?.episode?.takeIf { it > 0 } ?: resolveEpisodeNumber(request)

            if (didScrobble) {
                val shouldShowNotice = !hasScrobbledThisEpisode || manualForce
                hasScrobbledThisEpisode = true
                mutableScrobbleTelemetry.update {
                    it.copy(
                        state = ScrobbleState.SCROBBLED,
                        episodeNumber = epNum,
                        lastSavedPositionMs = state.positionMs,
                        lastSavedAtMs = nowMs,
                        scrobbledAtMs = it.scrobbledAtMs ?: nowMs,
                        scrobbledPositionMs = it.scrobbledPositionMs ?: state.positionMs,
                        scrobbledPercent = it.scrobbledPercent ?: percent,
                        libraryStatus = response?.status ?: it.libraryStatus,
                        libraryProgress = response?.progress ?: it.libraryProgress,
                        lastError = null,
                        reason = null,
                    )
                }
                if (shouldShowNotice) {
                    emitScrobbleNotice("Ep. $epNum marcado como visto")
                }
            } else {
                mutableScrobbleTelemetry.update {
                    it.copy(
                        state = if (hasScrobbledThisEpisode) ScrobbleState.SCROBBLED else ScrobbleState.MONITORING,
                        episodeNumber = epNum,
                        lastSavedPositionMs = state.positionMs,
                        lastSavedAtMs = nowMs,
                        libraryStatus = response?.status ?: it.libraryStatus,
                        libraryProgress = response?.progress ?: it.libraryProgress,
                        lastError = null,
                    )
                }
            }

            runCatching {
                val prefix = "${api.cacheNamespace()}::"
                sessionCache.invalidatePrefix("${prefix}home")
                sessionCache.invalidatePrefix("${prefix}details:${request.anilistId}")
            }
        }.onFailure { err ->
            if (err is CancellationException) throw err
            if (willScrobble) {
                thresholdTriggerFired = false
                mutableScrobbleTelemetry.update {
                    it.copy(
                        state = ScrobbleState.ERROR,
                        lastError = err.message?.take(80) ?: "Falha ao salvar progresso",
                    )
                }
            }
        }
    }

    private fun emitScrobbleNotice(message: String) {
        noticeDismissJob?.cancel()
        mutableScrobbleNotice.value = message
        noticeDismissJob = viewModelScope.launch {
            delay(SCROBBLE_NOTICE_DURATION_MS)
            mutableScrobbleNotice.value = null
        }
    }

    private fun hasReachedScrobbleThreshold(positionMs: Long, durationMs: Long, ended: Boolean): Boolean {
        if (ended) return true
        if (durationMs <= 0L) return false
        val percent = (positionMs * 100L) / durationMs
        if (percent >= SCROBBLE_THRESHOLD_PERCENT) return true
        return durationMs > SCROBBLE_MIN_DURATION_MS && (durationMs - positionMs) <= SCROBBLE_REMAINING_MS
    }

    private fun resolveEpisodeNumber(request: NativePlayerOpenPayload): Int {
        val raw = request.episodes.getOrNull(request.currentEpisodeIndex)?.number
            ?: (request.currentEpisodeIndex + 1).toDouble()
        return raw.roundToInt().coerceAtLeast(1)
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
        // Bucket duration to 10s intervals so minor ±1s HLS/MKV duration updates never cancel in-flight AniSkip lookups.
        val key = "${request.playbackId}:${durationSec / 10L}"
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
        noticeDismissJob?.cancel()
        roomSyncJob?.cancel()
        playerManager.releaseAll()
        super.onCleared()
    }

    companion object {
        private const val TAG = "WalunaPlayer"
        private const val RESUME_PROMPT_MIN_MS = 5_000L
        private const val PROGRESS_INITIAL_DELAY_MS = 5_000L
        private const val PROGRESS_INTERVAL_MS = 15_000L
        private const val MIN_PROGRESS_DELTA_MS = 5_000L
        private const val SCROBBLE_THRESHOLD_PERCENT = 85L
        private const val SCROBBLE_MIN_DURATION_MS = 180_000L
        private const val SCROBBLE_REMAINING_MS = 120_000L
        private const val SCROBBLE_NOTICE_DURATION_MS = 3_600L
        private const val ROOM_ACTIVE_POLL_MS = 1_500L
        private const val ROOM_IDLE_POLL_MS = 10_000L
    }
}
