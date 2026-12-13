package dev.kyl8.waluna.mobile.player

import android.content.Context
import android.view.View
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

data class PlaybackMediaSource(
    val uri: String,
    val title: String,
    val subtitle: String = "",
    val headers: Map<String, String> = emptyMap(),
    val externalSubtitles: List<ExternalSubtitle> = emptyList(),
    val startPositionMs: Long = 0,
)

data class ExternalSubtitle(val id: String, val label: String, val language: String?, val uri: String)
data class PlaybackTrack(val id: String, val label: String, val language: String? = null, val codec: String? = null)
data class PlaybackError(val message: String, val recoverable: Boolean = true)

data class SkipSegment(
    val kind: String,
    val label: String,
    val startMs: Long,
    val endMs: Long,
)

data class PlayerStatsRow(val label: String, val value: String)

data class PlayerStatsSection(val title: String, val rows: List<PlayerStatsRow>)

data class PlaybackStats(
    val sections: List<PlayerStatsSection> = emptyList(),
)

enum class VideoScaleMode(val label: String) {
    FIT("Original"),
    FILL("Preencher"),
    STRETCH("Esticar"),
    RATIO_16_9("16:9"),
    RATIO_4_3("4:3");

    fun next(): VideoScaleMode = entries[(ordinal + 1) % entries.size]
}

@Serializable
data class PlaybackTicket(
    val ok: Boolean = false,
    val mode: String = "",
    @SerialName("stream_path") val streamPath: String = "",
    val headers: Map<String, String> = emptyMap(),
    @SerialName("resume_ms") val resumeMs: Long = 0,
    val message: String? = null,
)

data class PlaybackCapabilities(
    val subtitles: Boolean,
    val audioTracks: Boolean,
    val videoTracks: Boolean,
    val playbackSpeed: Boolean,
    val hardwareDecoding: Boolean,
    val pictureInPicture: Boolean,
    val externalSubtitles: Boolean,
)

data class PlaybackState(
    val prepared: Boolean = false,
    val isPlaying: Boolean = false,
    val isBuffering: Boolean = false,
    val positionMs: Long = 0,
    val durationMs: Long = 0,
    val bufferedPositionMs: Long = 0,
    val playbackSpeed: Float = 1f,
    val volume: Float = 1f,
    val audioTracks: List<PlaybackTrack> = emptyList(),
    val subtitleTracks: List<PlaybackTrack> = emptyList(),
    val videoTracks: List<PlaybackTrack> = emptyList(),
    val selectedAudioTrack: String? = null,
    val selectedSubtitleTrack: String? = null,
    val selectedVideoTrack: String? = null,
    val videoScaleMode: VideoScaleMode = VideoScaleMode.FIT,
    val subtitleScale: Float = 1f,
    val subtitleDelaySec: Float = 0f,
    val skipSegments: List<SkipSegment> = emptyList(),
    val ended: Boolean = false,
    val error: PlaybackError? = null,
)

interface PlaybackEngine {
    val state: StateFlow<PlaybackState>
    val capabilities: PlaybackCapabilities
    fun createVideoView(context: Context): View
    suspend fun prepare(source: PlaybackMediaSource)
    fun play()
    fun pause()
    fun seekTo(positionMs: Long)
    fun setPlaybackSpeed(speed: Float)
    fun selectAudioTrack(id: String)
    fun selectSubtitleTrack(id: String?)
    fun selectVideoTrack(id: String)
    fun setVolume(volume: Float)
    fun setVideoScaleMode(mode: VideoScaleMode)
    fun setSubtitlePosition(positionPercent: Int) {}
    fun setSubtitleScale(scale: Float) {}
    fun setSubtitleDelaySec(seconds: Float) {}
    fun collectStats(): PlaybackStats = PlaybackStats()
    fun onBackground() {}
    fun onForeground() {}
    fun stop()
    fun release()
}
