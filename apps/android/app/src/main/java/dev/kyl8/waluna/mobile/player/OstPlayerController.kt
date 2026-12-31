package dev.kyl8.waluna.mobile.player

import android.media.AudioAttributes
import android.media.MediaPlayer
import android.view.SurfaceHolder
import dev.kyl8.waluna.mobile.core.ApplicationScope
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.domain.model.OstTrackDto
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

data class OstPlayerUiState(
    val currentTrack: OstTrackDto? = null,
    val animeId: Int = 0,
    val animeTitle: String = "",
    val queue: List<OstTrackDto> = emptyList(),
    val currentIndex: Int = -1,
    val isPlaying: Boolean = false,
    val isLoading: Boolean = false,
    val positionMs: Long = 0L,
    val durationMs: Long = 0L,
    val videoOpen: Boolean = false,
    val error: String? = null,
)

/**
 * Persistent app-wide soundtrack playback controller powered by Android MediaPlayer.
 * Keeps a single stream alive across screens and shares the exact same player/buffer
 * when toggling Video mode on or off (zero re-download).
 */
class OstPlayerController(
    private val api: WalunaApiClient,
    private val appScope: ApplicationScope,
) {
    private val _state = MutableStateFlow(OstPlayerUiState())
    val state: StateFlow<OstPlayerUiState> = _state.asStateFlow()

    private var mediaPlayer: MediaPlayer? = null
    private var attachedHolder: SurfaceHolder? = null
    private var progressJob: Job? = null
    private var usingHardsub: Boolean = false

    fun playTrack(
        track: OstTrackDto,
        queue: List<OstTrackDto>,
        animeId: Int,
        animeTitle: String,
    ) {
        val current = _state.value.currentTrack
        if (current?.kid == track.kid && mediaPlayer != null) {
            togglePlay()
            return
        }
        val idx = queue.indexOfFirst { it.kid == track.kid }.coerceAtLeast(0)
        startTrack(track, queue, idx, animeId, animeTitle, seekMs = 0L, forceHardsub = false)
    }

    private fun startTrack(
        track: OstTrackDto,
        queue: List<OstTrackDto>,
        index: Int,
        animeId: Int,
        animeTitle: String,
        seekMs: Long,
        forceHardsub: Boolean,
    ) {
        val wantsVideo = _state.value.videoOpen && track.hasVideo
        val hardsub = forceHardsub || !track.hardsubFile.isNullOrBlank()
        usingHardsub = hardsub

        _state.value = _state.value.copy(
            currentTrack = track,
            animeId = animeId,
            animeTitle = animeTitle,
            queue = queue,
            currentIndex = index,
            isPlaying = false,
            isLoading = true,
            positionMs = seekMs,
            durationMs = (track.durationSec.toLong() * 1000L).coerceAtLeast(0L),
            videoOpen = wantsVideo,
            error = null,
        )

        appScope.io.launch(Dispatchers.IO) {
            val url = runCatching { api.resolveOstStreamUrl(track.kid, hardsub = hardsub) }.getOrNull()
            if (url.isNullOrBlank()) {
                _state.value = _state.value.copy(isLoading = false, error = "Servidor indisponível")
                return@launch
            }
            launch(Dispatchers.Main) {
                prepareMediaPlayer(url, seekMs)
            }
        }
    }

    private fun prepareMediaPlayer(url: String, seekMs: Long) {
        releasePlayerOnly()
        try {
            val mp = MediaPlayer().apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build(),
                )
                setDataSource(url)
                attachedHolder?.takeIf { _state.value.videoOpen }?.let { holder ->
                    runCatching { setDisplay(holder) }
                }
                setOnPreparedListener { prepared ->
                    val dur = prepared.duration.toLong().coerceAtLeast(_state.value.durationMs)
                    if (seekMs > 0L && dur > 0L) {
                        runCatching { prepared.seekTo(seekMs.coerceAtMost(dur).toInt()) }
                    }
                    prepared.start()
                    _state.value = _state.value.copy(
                        isPlaying = true,
                        isLoading = false,
                        durationMs = dur,
                        error = null,
                    )
                    startProgressPolling()
                }
                setOnCompletionListener {
                    val cur = _state.value
                    if (cur.queue.size > 1) {
                        next()
                    } else {
                        _state.value = cur.copy(isPlaying = false, positionMs = cur.durationMs)
                    }
                }
                setOnErrorListener { _, _, _ ->
                    _state.value = _state.value.copy(
                        isPlaying = false,
                        isLoading = false,
                        error = "Falha ao reproduzir faixa",
                    )
                    true
                }
                prepareAsync()
            }
            mediaPlayer = mp
        } catch (_: Throwable) {
            _state.value = _state.value.copy(
                isPlaying = false,
                isLoading = false,
                error = "Falha ao iniciar reprodução",
            )
        }
    }

    fun togglePlay() {
        val mp = mediaPlayer ?: return
        runCatching {
            if (mp.isPlaying) {
                mp.pause()
                _state.value = _state.value.copy(isPlaying = false)
            } else {
                mp.start()
                _state.value = _state.value.copy(isPlaying = true)
                startProgressPolling()
            }
        }
    }

    fun pause() {
        val mp = mediaPlayer ?: return
        runCatching {
            if (mp.isPlaying) {
                mp.pause()
            }
        }
        if (_state.value.isPlaying) {
            _state.value = _state.value.copy(isPlaying = false)
        }
    }

    fun next() {
        val cur = _state.value
        if (cur.queue.isEmpty()) return
        val nextIndex = (cur.currentIndex + 1) % cur.queue.size
        startTrack(cur.queue[nextIndex], cur.queue, nextIndex, cur.animeId, cur.animeTitle, 0L, false)
    }

    fun prev() {
        val cur = _state.value
        if (cur.positionMs > 3000L) {
            seekTo(0L)
            return
        }
        if (cur.queue.isEmpty()) return
        val prevIndex = (cur.currentIndex - 1 + cur.queue.size) % cur.queue.size
        startTrack(cur.queue[prevIndex], cur.queue, prevIndex, cur.animeId, cur.animeTitle, 0L, false)
    }

    fun seekTo(ms: Long) {
        val mp = mediaPlayer ?: return
        val target = ms.coerceIn(0L, _state.value.durationMs.coerceAtLeast(ms))
        runCatching { mp.seekTo(target.toInt()) }
        _state.value = _state.value.copy(positionMs = target)
    }

    fun setVideoOpen(open: Boolean) {
        val cur = _state.value
        val track = cur.currentTrack ?: return
        if (open && !track.hasVideo) return
        _state.value = cur.copy(videoOpen = open)

        if (!open) {
            runCatching { mediaPlayer?.setDisplay(null) }
            return
        }

        // If audio-only track has a hardsub MP4, switch cleanly preserving playback position
        if (!track.mediaIsVideo && !track.hardsubFile.isNullOrBlank() && !usingHardsub) {
            val savedPos = runCatching { mediaPlayer?.currentPosition?.toLong() }.getOrNull() ?: cur.positionMs
            startTrack(track, cur.queue, cur.currentIndex, cur.animeId, cur.animeTitle, savedPos, forceHardsub = true)
            return
        }

        attachedHolder?.let { holder ->
            runCatching { mediaPlayer?.setDisplay(holder) }
        }
    }

    fun toggleVideo() = setVideoOpen(!_state.value.videoOpen)

    fun attachSurface(holder: SurfaceHolder?) {
        attachedHolder = holder
        runCatching {
            if (_state.value.videoOpen) {
                mediaPlayer?.setDisplay(holder)
            } else {
                mediaPlayer?.setDisplay(null)
            }
        }
    }

    fun close() {
        releasePlayerOnly()
        attachedHolder = null
        usingHardsub = false
        _state.value = OstPlayerUiState()
    }

    private fun startProgressPolling() {
        progressJob?.cancel()
        progressJob = appScope.io.launch(Dispatchers.Main) {
            while (isActive) {
                val mp = mediaPlayer ?: break
                val playing = runCatching { mp.isPlaying }.getOrDefault(false)
                if (playing) {
                    val pos = runCatching { mp.currentPosition.toLong() }.getOrDefault(_state.value.positionMs)
                    val dur = runCatching { mp.duration.toLong() }.getOrDefault(_state.value.durationMs)
                    _state.value = _state.value.copy(
                        positionMs = pos.coerceAtLeast(0L),
                        durationMs = if (dur > 0L) dur else _state.value.durationMs,
                        isPlaying = true,
                    )
                }
                delay(350)
            }
        }
    }

    private fun releasePlayerOnly() {
        progressJob?.cancel()
        progressJob = null
        mediaPlayer?.let { mp ->
            runCatching { mp.setDisplay(null) }
            runCatching { mp.stop() }
            runCatching { mp.reset() }
            runCatching { mp.release() }
        }
        mediaPlayer = null
    }
}
