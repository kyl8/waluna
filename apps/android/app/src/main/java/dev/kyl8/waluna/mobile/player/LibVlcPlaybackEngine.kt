package dev.kyl8.waluna.mobile.player

import android.content.Context
import android.view.View
import androidx.core.net.toUri
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.videolan.libvlc.LibVLC
import org.videolan.libvlc.Media
import org.videolan.libvlc.MediaPlayer
import org.videolan.libvlc.interfaces.IMedia
import org.videolan.libvlc.util.VLCVideoLayout

class LibVlcPlaybackEngine(private val context: Context) : PlaybackEngine {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val mutableState = MutableStateFlow(PlaybackState())
    override val state: StateFlow<PlaybackState> = mutableState.asStateFlow()
    override val capabilities = PlaybackCapabilities(true, true, true, true, true, true, true)
    private val nativeLock = Any()
    private var videoLayout: VLCVideoLayout? = null
    @Volatile private var libVlc: LibVLC? = null
    @Volatile private var player: MediaPlayer? = null
    private var ticker: Job? = null
    private var resumeOnForeground = false
    private var desiredSubtitlePos = 100
    private var appliedBottomPaddingPx = 0

    override fun createVideoView(context: Context): View = VLCVideoLayout(context).apply {
        keepScreenOn = true
    }.also { videoLayout = it }

    override suspend fun prepare(source: PlaybackMediaSource) {
        releasePlayer()
        val layout = videoLayout ?: error("A superfície VLC ainda não foi criada")
        mutableState.value = PlaybackState(isBuffering = true)
        val lib = LibVLC(
            context,
            arrayListOf(
                "--network-caching=600",
                "--http-reconnect",
                "--drop-late-frames",
                "--skip-frames",
                "--sub-margin=42",
            ),
        )
        val mediaPlayer = MediaPlayer(lib)
        val media = Media(lib, source.uri.toUri())
        source.headers.forEach { (key, value) -> media.addOption(":http-header=$key: $value") }
        source.externalSubtitles.forEach { subtitle -> media.addSlave(IMedia.Slave(IMedia.Slave.Type.Subtitle, 4, subtitle.uri)) }
        media.setHWDecoderEnabled(true, false)
        if (source.startPositionMs > 0) media.addOption(":start-time=${source.startPositionMs / 1000}")
        // libVLC 3.6.5 inverts the final flag inside VideoHelper; false inflates its
        // TextureView path. Keeping video in the view hierarchy preserves Compose chrome.
        mediaPlayer.attachViews(layout, null, false, false)
        mediaPlayer.setEventListener { event ->
            scope.launch {
                when (event.type) {
                    MediaPlayer.Event.Buffering -> mutableState.value = mutableState.value.copy(isBuffering = event.buffering < 100f)
                    MediaPlayer.Event.Playing -> {
                        refreshTracks()
                        val skips = readChapterSkips(mediaPlayer)
                        mutableState.value = mutableState.value.copy(
                            prepared = true,
                            isPlaying = true,
                            isBuffering = false,
                            ended = false,
                            error = null,
                            skipSegments = skips,
                        )
                        applySubtitlePadding()
                    }
                    MediaPlayer.Event.Paused -> mutableState.value = mutableState.value.copy(isPlaying = false)
                    MediaPlayer.Event.Stopped -> mutableState.value = mutableState.value.copy(isPlaying = false, isBuffering = false)
                    MediaPlayer.Event.EndReached -> {
                        val current = mutableState.value
                        mutableState.value = if (current.prepared) {
                            current.copy(
                                isPlaying = false,
                                isBuffering = false,
                                ended = true,
                                positionMs = current.durationMs.takeIf { it > 0 } ?: current.positionMs,
                            )
                        } else {
                            current.copy(
                                isPlaying = false,
                                isBuffering = false,
                                error = PlaybackError("Não foi possível abrir o vídeo nesta engine."),
                            )
                        }
                    }
                    MediaPlayer.Event.EncounteredError -> mutableState.value = mutableState.value.copy(
                        isPlaying = false,
                        isBuffering = false,
                        error = PlaybackError("Não foi possível reproduzir nesta engine."),
                    )
                }
            }
        }
        mediaPlayer.media = media
        media.release()
        libVlc = lib
        player = mediaPlayer
        mediaPlayer.play()
        ticker = scope.launch {
            while (isActive) {
                val current = player ?: break
                val rawTime = current.time
                val nextDur = current.length.coerceAtLeast(0)
                val prev = mutableState.value
                if (!prev.ended && rawTime >= 0) {
                    if (prev.positionMs != rawTime || prev.durationMs != nextDur) {
                        mutableState.value = prev.copy(
                            positionMs = rawTime,
                            durationMs = nextDur,
                            playbackSpeed = current.rate,
                            volume = (current.volume / 100f).coerceIn(0f, 1f),
                        )
                    }
                }
                delay(500)
            }
        }
    }

    override fun onBackground() {
        val current = player ?: return
        resumeOnForeground = current.isPlaying
        // Keep views attached so quick switches don't tear down MediaCodec; only reattach if Android dropped vout.
        if (resumeOnForeground) {
            runCatching { current.pause() }
        }
    }

    override fun onForeground() {
        val layout = videoLayout ?: return
        val shouldResume = resumeOnForeground
        resumeOnForeground = false
        layout.post {
            val activePlayer = player ?: return@post
            val activeLayout = videoLayout ?: return@post
            val voutWasAttached = runCatching { activePlayer.vlcVout.areViewsAttached() }.getOrDefault(false)
            if (!voutWasAttached) {
                runCatching { activePlayer.detachViews() }
                runCatching { activePlayer.attachViews(activeLayout, null, false, false) }
            }
            runCatching { activePlayer.updateVideoSurfaces() }
            if (shouldResume) {
                runCatching { activePlayer.play() }
            } else if (!voutWasAttached && mutableState.value.prepared && !activePlayer.isPlaying) {
                val savedPos = activePlayer.time.coerceAtLeast(0)
                runCatching { activePlayer.play() }
                foregroundKickJob?.cancel()
                foregroundKickJob = scope.launch {
                    delay(100)
                    if (player === activePlayer && !resumeOnForeground) {
                        runCatching { activePlayer.pause() }
                        if (savedPos > 0) runCatching { activePlayer.time = savedPos }
                    }
                }
            }
        }
    }

    private var foregroundKickJob: Job? = null

    override fun play() {
        foregroundKickJob?.cancel()
        foregroundKickJob = null
        resumeOnForeground = false
        val activePlayer = player ?: return
        val activeLayout = videoLayout
        if (activeLayout != null && !runCatching { activePlayer.vlcVout.areViewsAttached() }.getOrDefault(true)) {
            runCatching { activePlayer.detachViews() }
            runCatching { activePlayer.attachViews(activeLayout, null, false, false) }
            runCatching { activePlayer.updateVideoSurfaces() }
        }
        activePlayer.play()
    }

    override fun pause() {
        foregroundKickJob?.cancel()
        foregroundKickJob = null
        resumeOnForeground = false
        player?.pause()
    }

    override fun seekTo(positionMs: Long) { player?.time = positionMs.coerceAtLeast(0) }
    override fun setPlaybackSpeed(speed: Float) {
        val clamped = speed.coerceIn(.25f, 4f)
        player?.rate = clamped
        mutableState.value = mutableState.value.copy(playbackSpeed = clamped)
    }
    override fun selectAudioTrack(id: String) { player?.setAudioTrack(id.toIntOrNull() ?: return); refreshTracks() }
    override fun selectSubtitleTrack(id: String?) {
        player?.setSpuTrack(id?.toIntOrNull() ?: -1)
        refreshTracks()
        applySubtitlePadding()
    }
    override fun setSubtitleDelaySec(seconds: Float) {
        val clamped = seconds.coerceIn(-30f, 30f)
        runCatching { player?.spuDelay = (clamped * 1_000_000L).toLong() }
        mutableState.value = mutableState.value.copy(subtitleDelaySec = clamped)
    }
    override fun setSubtitlePosition(positionPercent: Int) {
        val clamped = positionPercent.coerceIn(65, 100)
        if (desiredSubtitlePos == clamped) return
        desiredSubtitlePos = clamped
        applySubtitlePadding()
    }

    private fun applySubtitlePadding() {
        val layout = videoLayout ?: return
        val hasSubtitle = mutableState.value.selectedSubtitleTrack != null
        layout.post {
            val activeLayout = videoLayout ?: return@post
            val targetPx = if (!hasSubtitle || desiredSubtitlePos >= 100) {
                0
            } else {
                val baseHeight = activeLayout.height
                val rawPx = if (baseHeight > 0) {
                    ((100 - desiredSubtitlePos) / 100f * baseHeight).toInt()
                } else {
                    ((100 - desiredSubtitlePos) * 2.4f * context.resources.displayMetrics.density).toInt()
                }
                val maxPx = if (baseHeight > 0) (baseHeight * 0.28f).toInt() else rawPx
                rawPx.coerceIn(0, maxPx.coerceAtLeast(0))
            }
            if (appliedBottomPaddingPx == targetPx) return@post
            appliedBottomPaddingPx = targetPx
            activeLayout.setPadding(0, 0, 0, targetPx)
            runCatching { player?.updateVideoSurfaces() }
        }
    }
    override fun selectVideoTrack(id: String) { player?.setVideoTrack(id.toIntOrNull() ?: return); refreshTracks() }
    override fun setVolume(volume: Float) { player?.volume = (volume.coerceIn(0f, 1f) * 100).toInt() }
    override fun setVideoScaleMode(mode: VideoScaleMode) {
        val current = player
        if (current != null) {
            runCatching { current.setAspectRatio(null) }
            runCatching { current.setScale(0f) }
            val scaleType = when (mode) {
                VideoScaleMode.FIT -> MediaPlayer.ScaleType.SURFACE_BEST_FIT
                VideoScaleMode.FILL -> MediaPlayer.ScaleType.SURFACE_FIT_SCREEN
                VideoScaleMode.STRETCH -> MediaPlayer.ScaleType.SURFACE_FILL
                VideoScaleMode.RATIO_16_9 -> MediaPlayer.ScaleType.SURFACE_16_9
                VideoScaleMode.RATIO_4_3 -> MediaPlayer.ScaleType.SURFACE_4_3
            }
            runCatching { current.videoScale = scaleType }
            runCatching { current.updateVideoSurfaces() }
        }
        mutableState.value = mutableState.value.copy(videoScaleMode = mode)
    }
    override fun stop() { player?.stop() }

    private fun readChapterSkips(mediaPlayer: MediaPlayer): List<SkipSegment> {
        val chapters = runCatching { mediaPlayer.getChapters(-1) }.getOrNull() ?: return emptyList()
        return chapters.mapNotNull { chapter ->
            val title = chapter.name?.trim().orEmpty()
            if (title.isBlank()) return@mapNotNull null
            val startMs = chapter.timeOffset.coerceAtLeast(0L)
            val lengthMs = chapter.duration.coerceAtLeast(0L)
            if (lengthMs !in 25_000L..180_000L) return@mapNotNull null
            val endMs = startMs + lengthMs
            when {
                OPENING_CHAPTER_REGEX.containsMatchIn(title) ->
                    SkipSegment(kind = "op", label = "Pular abertura", startMs = startMs, endMs = endMs)
                ENDING_CHAPTER_REGEX.containsMatchIn(title) ->
                    SkipSegment(kind = "ed", label = "Pular encerramento", startMs = startMs, endMs = endMs)
                else -> null
            }
        }
    }

    private companion object {
        val OPENING_CHAPTER_REGEX = Regex("""(?i)\b(op|opening|intro|abertura|theme\s*song)\b""")
        val ENDING_CHAPTER_REGEX = Regex("""(?i)\b(ed|ending|outro|credits|encerramento)\b""")
    }

    override fun collectStats(): PlaybackStats {
        val snapshot = synchronized(nativeLock) {
            val current = player ?: return PlaybackStats()
            val videoTrack = runCatching { current.currentVideoTrack }.getOrNull()
            val stats = runCatching {
                val media = current.media
                try {
                    media?.stats
                } finally {
                    media?.release()
                }
            }.getOrNull()
            videoTrack to stats
        }
        val (videoTrack, stats) = snapshot
        val s = mutableState.value
        val resolution = videoTrack?.let { if (it.width > 0 && it.height > 0) "${it.width}×${it.height}" else null } ?: "—"
        val fps = videoTrack?.let {
            if (it.frameRateNum > 0 && it.frameRateDen > 0) {
                String.format(java.util.Locale.ROOT, "%.2f fps", it.frameRateNum.toDouble() / it.frameRateDen.toDouble())
            } else null
        } ?: "—"
        fun fmtRate(bytesPerSec: Float?): String = bytesPerSec?.takeIf { it > 0f }?.let {
            val kbps = it * 8.0
            if (kbps >= 1000.0) String.format(java.util.Locale.ROOT, "%.2f Mb/s", kbps / 1000.0)
            else String.format(java.util.Locale.ROOT, "%.0f kb/s", kbps)
        } ?: "—"
        fun fmtBytes(bytes: Int?): String = bytes?.takeIf { it >= 0 }?.let { b ->
            when {
                b >= 1_073_741_824 -> String.format(java.util.Locale.ROOT, "%.2f GB", b / 1_073_741_824.0)
                b >= 1_048_576 -> String.format(java.util.Locale.ROOT, "%.1f MB", b / 1_048_576.0)
                b >= 1024 -> String.format(java.util.Locale.ROOT, "%.0f KB", b / 1024.0)
                else -> "$b B"
            }
        } ?: "—"
        fun fmtTime(ms: Long): String {
            if (ms <= 0L) return "00:00"
            val sec = ms / 1000
            val h = sec / 3600
            val m = (sec / 60) % 60
            val sc = sec % 60
            return if (h > 0) String.format(java.util.Locale.ROOT, "%d:%02d:%02d", h, m, sc)
            else String.format(java.util.Locale.ROOT, "%02d:%02d", m, sc)
        }
        val audioName = s.audioTracks.firstOrNull { it.id == s.selectedAudioTrack }?.label ?: "—"
        val subName = s.subtitleTracks.firstOrNull { it.id == s.selectedSubtitleTrack }?.label ?: "Desligada"
        return PlaybackStats(
            sections = listOf(
                PlayerStatsSection(
                    title = "Vídeo",
                    rows = listOf(
                        PlayerStatsRow("Resolução do vídeo", resolution),
                        PlayerStatsRow("Codec", videoTrack?.codec?.takeIf(String::isNotBlank) ?: "—"),
                        PlayerStatsRow("Bitrate de entrada", fmtRate(stats?.inputBitrate)),
                        PlayerStatsRow("Bitrate do demuxer", fmtRate(stats?.demuxBitrate)),
                        PlayerStatsRow("FPS da fonte", fps),
                    ),
                ),
                PlayerStatsSection(
                    title = "Reprodução e quadros",
                    rows = listOf(
                        PlayerStatsRow("Estado", if (s.isBuffering) "Bufferizando" else if (s.isPlaying) "Reproduzindo" else "Pausado"),
                        PlayerStatsRow("Posição / duração", "${fmtTime(s.positionMs)} / ${if (s.durationMs > 0) fmtTime(s.durationMs) else "—"}"),
                        PlayerStatsRow("Velocidade / proporção", "${String.format(java.util.Locale.ROOT, "%.2f×", s.playbackSpeed)} · ${s.videoScaleMode.label}"),
                        PlayerStatsRow("Quadros decodificados", stats?.decodedVideo?.toString() ?: "—"),
                        PlayerStatsRow("Quadros exibidos", stats?.displayedPictures?.toString() ?: "—"),
                        PlayerStatsRow("Quadros perdidos", stats?.lostPictures?.toString() ?: "—"),
                    ),
                ),
                PlayerStatsSection(
                    title = "Áudio e legendas",
                    rows = listOf(
                        PlayerStatsRow("Faixa de áudio", audioName),
                        PlayerStatsRow("Blocos de áudio", stats?.decodedAudio?.toString() ?: "—"),
                        PlayerStatsRow("Buffers reproduzidos", stats?.playedAbuffers?.toString() ?: "—"),
                        PlayerStatsRow("Buffers perdidos", stats?.lostAbuffers?.toString() ?: "—"),
                        PlayerStatsRow("Faixa de legenda", subName),
                    ),
                ),
                PlayerStatsSection(
                    title = "Entrada e rede",
                    rows = listOf(
                        PlayerStatsRow("Bytes lidos", fmtBytes(stats?.readBytes)),
                        PlayerStatsRow("Bytes demux", fmtBytes(stats?.demuxReadBytes)),
                        PlayerStatsRow("Pacotes corrompidos", stats?.demuxCorrupted?.toString() ?: "—"),
                        PlayerStatsRow("Descontinuidades", stats?.demuxDiscontinuity?.toString() ?: "—"),
                    ),
                ),
            ),
        )
    }
    override fun release() {
        releasePlayer()
        videoLayout = null
        scope.cancel()
        mutableState.value = PlaybackState()
    }

    private fun refreshTracks() {
        val current = player ?: return
        mutableState.value = mutableState.value.copy(
            audioTracks = current.audioTracks?.filter { it.id >= 0 }?.map { PlaybackTrack(it.id.toString(), it.name) }.orEmpty(),
            subtitleTracks = current.spuTracks?.filter { it.id >= 0 }?.map { PlaybackTrack(it.id.toString(), it.name) }.orEmpty(),
            videoTracks = current.videoTracks?.filter { it.id >= 0 }?.map { PlaybackTrack(it.id.toString(), it.name) }.orEmpty(),
            selectedAudioTrack = current.audioTrack.takeIf { it >= 0 }?.toString(),
            selectedSubtitleTrack = current.spuTrack.takeIf { it >= 0 }?.toString(),
            selectedVideoTrack = current.videoTrack.takeIf { it >= 0 }?.toString(),
        )
    }

    private fun releasePlayer() = synchronized(nativeLock) {
        ticker?.cancel()
        ticker = null
        resumeOnForeground = false
        val currentPlayer = player
        val currentLibVlc = libVlc
        player = null
        libVlc = null
        currentPlayer?.setEventListener(null)
        runCatching { currentPlayer?.stop() }
        runCatching { currentPlayer?.detachViews() }
        runCatching { currentPlayer?.release() }
        runCatching { currentLibVlc?.release() }
    }
}
