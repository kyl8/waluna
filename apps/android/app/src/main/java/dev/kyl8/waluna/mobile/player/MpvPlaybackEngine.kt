package dev.kyl8.waluna.mobile.player

import android.content.Context
import android.graphics.SurfaceTexture
import android.os.SystemClock
import android.view.Surface
import android.view.TextureView
import android.view.View
import dev.jdtech.mpv.MPVLib
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlin.math.abs

class MpvPlaybackEngine(private val context: Context) : PlaybackEngine, MPVLib.EventObserver {
    private val mutableState = MutableStateFlow(PlaybackState())
    override val state: StateFlow<PlaybackState> = mutableState.asStateFlow()
    override val capabilities = PlaybackCapabilities(true, true, true, true, true, true, true)
    private val nativeLock = Any()
    @Volatile private var mpv: MPVLib? = null
    private var textureView: TextureView? = null
    private var renderSurface: Surface? = null
    private var surfaceAttached = false
    private var resumeOnForeground = false
    private var desiredSubtitlePos = 100
    @Volatile private var lastTimePosEmitMs = 0L
    @Volatile private var lastCacheEmitMs = 0L
    @Volatile private var pendingSubtitles: List<ExternalSubtitle> = emptyList()

    override fun createVideoView(context: Context): View = TextureView(context).also { view ->
        view.keepScreenOn = true
        textureView = view
        view.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
            override fun onSurfaceTextureAvailable(texture: SurfaceTexture, width: Int, height: Int) {
                attachSurfaceToMpv(Surface(texture), width, height)
            }

            override fun onSurfaceTextureSizeChanged(texture: SurfaceTexture, width: Int, height: Int) {
                if (width > 0 && height > 0) {
                    runCatching { mpv?.setPropertyString("android-surface-size", "${width}x$height") }
                }
            }

            override fun onSurfaceTextureDestroyed(texture: SurfaceTexture): Boolean {
                detachSurfaceFromMpv()
                return true
            }

            override fun onSurfaceTextureUpdated(texture: SurfaceTexture) = Unit
        }
        if (view.isAvailable) {
            view.surfaceTexture?.let {
                attachSurfaceToMpv(Surface(it), view.width, view.height)
            }
        }
    }

    override suspend fun prepare(source: PlaybackMediaSource) {
        releasePlayer()
        mutableState.value = PlaybackState(isBuffering = true)
        lastTimePosEmitMs = 0L
        lastCacheEmitMs = 0L
        val instance = MPVLib.create(context) ?: error("Não foi possível iniciar libmpv")
        try {
            instance.addObserver(this)
            instance.setOptionString("vo", "gpu")
            instance.setOptionString("gpu-context", "android")
            instance.setOptionString("opengl-es", "yes")
            instance.setOptionString("hwdec", "mediacodec,mediacodec-copy")
            instance.setOptionString("ao", "audiotrack,opensles")
            instance.setOptionString("video-sync", "audio")
            instance.setOptionString("hr-seek", "no")
            instance.setOptionString("network-timeout", "15")
            instance.setOptionString("cache", "yes")
            instance.setOptionString("demuxer-readahead-secs", "20")
            instance.setOptionString("demuxer-max-bytes", "64MiB")
            instance.setOptionString("demuxer-max-back-bytes", "16MiB")
            instance.setOptionString("force-seekable", "yes")
            instance.setOptionString("sub-pos", desiredSubtitlePos.toString())
            instance.setOptionString("sub-use-margins", "yes")
            instance.setOptionString("sub-ass-force-margins", "no")
            instance.setOptionString("embeddedfonts", "yes")
            instance.setOptionString("sub-ass-vsfilter-aspect-compat", "yes")
            runCatching { instance.setOptionString("sub-ass-justify", "no") }
            val systemFontsDir = java.io.File("/system/fonts")
            if (systemFontsDir.isDirectory) {
                runCatching { instance.setOptionString("sub-fonts-dir", systemFontsDir.absolutePath) }
                runCatching { instance.setOptionString("sub-font", "Roboto") }
            }
            instance.setOptionString("ytdl", "no")
            // Resume via the `start` option: a `seek` sent right after async `loadfile` is dropped.
            if (source.startPositionMs > 0) instance.setOptionString("start", (source.startPositionMs / 1000.0).toString())
            // `-append` adds one entry without splitting on commas (cookies/UA values contain them).
            source.headers.forEach { (key, value) ->
                if (key.isNotBlank() && key.none { it == '\r' || it == '\n' } && value.none { it == '\r' || it == '\n' }) {
                    instance.setOptionString("http-header-fields-append", "$key: $value")
                }
            }
            instance.init()
            instance.observeProperty("pause", MPVLib.MpvFormat.MPV_FORMAT_FLAG)
            instance.observeProperty("paused-for-cache", MPVLib.MpvFormat.MPV_FORMAT_FLAG)
            instance.observeProperty("time-pos", MPVLib.MpvFormat.MPV_FORMAT_DOUBLE)
            instance.observeProperty("duration", MPVLib.MpvFormat.MPV_FORMAT_DOUBLE)
            instance.observeProperty("demuxer-cache-time", MPVLib.MpvFormat.MPV_FORMAT_DOUBLE)
            instance.observeProperty("speed", MPVLib.MpvFormat.MPV_FORMAT_DOUBLE)
            instance.observeProperty("volume", MPVLib.MpvFormat.MPV_FORMAT_DOUBLE)
            instance.observeProperty("track-list/count", MPVLib.MpvFormat.MPV_FORMAT_INT64)
            mpv = instance
            val surface = renderSurface?.takeIf { it.isValid }
                ?: textureView?.takeIf { it.isAvailable }?.surfaceTexture?.let(::Surface)?.also { renderSurface = it }
            if (surface != null) {
                runCatching { instance.attachSurface(surface) }
                surfaceAttached = true
                val view = textureView
                if (view != null && view.width > 0 && view.height > 0) {
                    runCatching { instance.setPropertyString("android-surface-size", "${view.width}x${view.height}") }
                }
                runCatching { instance.setPropertyString("force-window", "yes") }
                runCatching { instance.setPropertyString("vo", "gpu") }
            }
            pendingSubtitles = source.externalSubtitles
            instance.command(arrayOf("loadfile", source.uri, "replace"))
        } catch (error: Throwable) {
            mpv = null
            surfaceAttached = false
            runCatching { instance.removeObserver(this) }
            runCatching { instance.detachSurface() }
            runCatching { instance.destroy() }
            mutableState.value = PlaybackState()
            throw error
        }
    }

    override fun setSubtitlePosition(positionPercent: Int) {
        val clamped = positionPercent.coerceIn(65, 100)
        if (desiredSubtitlePos == clamped) return
        desiredSubtitlePos = clamped
        runCatching { mpv?.setPropertyInt("sub-pos", clamped) }
    }

    override fun setSubtitleScale(scale: Float) {
        val clamped = scale.coerceIn(0.5f, 2.0f)
        runCatching { mpv?.setPropertyDouble("sub-scale", clamped.toDouble()) }
        mutableState.update { it.copy(subtitleScale = clamped) }
    }

    override fun setSubtitleDelaySec(seconds: Float) {
        val clamped = seconds.coerceIn(-30f, 30f)
        runCatching { mpv?.setPropertyDouble("sub-delay", clamped.toDouble()) }
        mutableState.update { it.copy(subtitleDelaySec = clamped) }
    }

    override fun collectStats(): PlaybackStats = synchronized(nativeLock) {
        val instance = mpv ?: return PlaybackStats()
        val s = mutableState.value
        fun propStr(name: String): String? = runCatching { instance.getPropertyString(name) }.getOrNull()?.trim()?.takeIf(String::isNotEmpty)
        fun propInt(name: String): Int? = runCatching { instance.getPropertyInt(name) }.getOrNull()
        fun propDouble(name: String): Double? = runCatching { instance.getPropertyDouble(name) }.getOrNull()?.takeIf { it.isFinite() }
        fun propBool(name: String): Boolean? = runCatching { instance.getPropertyBoolean(name) }.getOrNull()
        fun yesNo(v: Boolean?): String = when (v) { true -> "Sim"; false -> "Não"; null -> "—" }
        fun fixed(v: Double?, unit: String = "", digits: Int = 0): String =
            v?.let { String.format(java.util.Locale.ROOT, "%.${digits}f%s", it, unit) } ?: "—"
        fun fmtBytes(bytes: Double?, suffix: String = ""): String {
            val b = bytes?.takeIf { it >= 0.0 } ?: return "—"
            return when {
                b >= 1_073_741_824.0 -> String.format(java.util.Locale.ROOT, "%.2f GB%s", b / 1_073_741_824.0, suffix)
                b >= 1_048_576.0 -> String.format(java.util.Locale.ROOT, "%.1f MB%s", b / 1_048_576.0, suffix)
                b >= 1024.0 -> String.format(java.util.Locale.ROOT, "%.0f KB%s", b / 1024.0, suffix)
                else -> "${b.toLong()} B$suffix"
            }
        }
        fun fmtBitrate(bps: Double?): String = bps?.takeIf { it > 0.0 }?.let {
            val kbps = it / 1000.0
            if (kbps >= 1000.0) String.format(java.util.Locale.ROOT, "%.2f Mb/s", kbps / 1000.0)
            else String.format(java.util.Locale.ROOT, "%.0f kb/s", kbps)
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

        val vw = propInt("video-params/w")
        val vh = propInt("video-params/h")
        val resolution = if (vw != null && vh != null && vw > 0 && vh > 0) "${vw}×${vh}" else "—"
        val outW = propInt("osd-width")
        val outH = propInt("osd-height")
        val viewportOut = if (outW != null && outH != null && outW > 0 && outH > 0) "${outW}×${outH}" else "—"
        val hwdecCurrent = propStr("hwdec-current").let { if (it == null || it == "no") "Software" else it }
        val profileDecoder = listOfNotNull(
            propStr("current-tracks/video/codec-profile"),
            propStr("current-tracks/video/decoder"),
        ).joinToString(" · ").ifBlank { "—" }
        val colorMatrix = listOfNotNull(
            propStr("video-params/colormatrix"),
            propStr("video-params/colorlevels"),
        ).joinToString(" · ").ifBlank { "—" }
        val primaries = listOfNotNull(
            propStr("video-params/primaries"),
            propStr("video-params/gamma"),
        ).joinToString(" · ").ifBlank { "—" }
        val aspectRotate = "${fixed(propDouble("video-params/aspect"), ":1", 2)} · ${fixed(propDouble("video-params/rotate"), "°", 0)}"

        val playbackStateLabel = when {
            s.ended -> "Finalizado"
            s.isBuffering -> "Bufferizando"
            !s.prepared -> "Carregando"
            propBool("seeking") == true -> "Buscando"
            !s.isPlaying -> "Pausado"
            else -> "Reproduzindo"
        }
        val audioTrack = s.audioTracks.firstOrNull { it.id == s.selectedAudioTrack }
            ?.let { listOfNotNull("#${it.id}", it.label, it.language, it.codec).joinToString(" · ") }
            ?: "—"
        val subTrack = s.subtitleTracks.firstOrNull { it.id == s.selectedSubtitleTrack }
            ?.let { listOfNotNull("#${it.id}", it.label, it.language, it.codec).joinToString(" · ") }
            ?: if (s.prepared) "Desligada" else "—"

        val sections = listOf(
            PlayerStatsSection(
                title = "Vídeo",
                rows = listOf(
                    PlayerStatsRow("Resolução do vídeo", resolution),
                    PlayerStatsRow("Saída na tela", viewportOut),
                    PlayerStatsRow("Codec", propStr("video-codec") ?: "—"),
                    PlayerStatsRow("Perfil / decoder", profileDecoder),
                    PlayerStatsRow("Decodificação", hwdecCurrent),
                    PlayerStatsRow("Bitrate de vídeo", fmtBitrate(propDouble("video-bitrate"))),
                    PlayerStatsRow("Formato de pixels", propStr("video-params/pixelformat") ?: "—"),
                    PlayerStatsRow("Proporção / rotação", aspectRotate),
                    PlayerStatsRow("Matriz / faixa de cor", colorMatrix),
                    PlayerStatsRow("Primárias / transferência", primaries),
                    PlayerStatsRow("Pico do sinal", fixed(propDouble("video-params/sig-peak"), "", 2)),
                ),
            ),
            PlayerStatsSection(
                title = "Reprodução e quadros",
                rows = listOf(
                    PlayerStatsRow("Estado", playbackStateLabel),
                    PlayerStatsRow("Posição / duração", "${fmtTime(s.positionMs)} / ${if (s.durationMs > 0) fmtTime(s.durationMs) else "—"}"),
                    PlayerStatsRow("Velocidade / proporção", "${fixed(s.playbackSpeed.toDouble(), "×", 2)} · ${s.videoScaleMode.label}"),
                    PlayerStatsRow("FPS da fonte", fixed(propDouble("container-fps"), " fps", 2)),
                    PlayerStatsRow("FPS da cadeia", fixed(propDouble("estimated-vf-fps"), " fps", 2)),
                    PlayerStatsRow("Descartes na saída", propInt("frame-drop-count")?.toString() ?: "—"),
                    PlayerStatsRow("Descartes no decoder", propInt("decoder-frame-drop-count")?.toString() ?: "—"),
                    PlayerStatsRow(
                        "Fora de sincronia / atrasados",
                        "${propInt("mistimed-frame-count")?.toString() ?: "—"} / ${propInt("vo-delayed-frame-count")?.toString() ?: "—"}",
                    ),
                    PlayerStatsRow("Capítulos do arquivo", propInt("chapter-list/count")?.toString() ?: "—"),
                ),
            ),
            PlayerStatsSection(
                title = "Áudio e legendas",
                rows = listOf(
                    PlayerStatsRow("Faixa de áudio", audioTrack),
                    PlayerStatsRow("Codec de áudio", propStr("audio-codec-name") ?: "—"),
                    PlayerStatsRow("Bitrate de áudio", fmtBitrate(propDouble("audio-bitrate"))),
                    PlayerStatsRow(
                        "Entrada · freq. / canais",
                        "${fixed(propDouble("audio-params/samplerate"), " Hz")} · ${propStr("audio-params/hr-channels") ?: "—"}",
                    ),
                    PlayerStatsRow(
                        "Saída · freq. / canais",
                        "${fixed(propDouble("audio-out-params/samplerate"), " Hz")} · ${propStr("audio-out-params/hr-channels") ?: "—"}",
                    ),
                    PlayerStatsRow("Formato de amostra", propStr("audio-params/format") ?: "—"),
                    PlayerStatsRow("Diferença A/V", fixed(propDouble("avsync")?.times(1000.0), " ms", 1)),
                    PlayerStatsRow("Correção A/V acumulada", fixed(propDouble("total-avsync-change")?.times(1000.0), " ms", 1)),
                    PlayerStatsRow("Atraso de áudio", fixed(propDouble("audio-delay"), " s", 3)),
                    PlayerStatsRow("Faixa de legenda", subTrack),
                    PlayerStatsRow("Atraso da legenda", fixed(propDouble("sub-delay"), " s", 3)),
                ),
            ),
            PlayerStatsSection(
                title = "Entrada e buffer",
                rows = listOf(
                    PlayerStatsRow("Contêiner", propStr("file-format") ?: "—"),
                    PlayerStatsRow("Tamanho da mídia", fmtBytes(propDouble("file-size"))),
                    PlayerStatsRow("Posição de leitura", fmtBytes(propDouble("stream-pos"))),
                    PlayerStatsRow("Busca disponível", yesNo(propBool("seekable"))),
                    PlayerStatsRow("Taxa de leitura", fmtBytes(propDouble("cache-speed"), "/s")),
                    PlayerStatsRow("Duração do buffer", fixed(propDouble("demuxer-cache-duration"), " s", 1)),
                    PlayerStatsRow("Dados à frente", fmtBytes(propDouble("demuxer-cache-state/fw-bytes"))),
                    PlayerStatsRow("Buffer até", fixed(propDouble("demuxer-cache-time"), " s", 1)),
                    PlayerStatsRow("Preenchimento", fixed(propDouble("cache-buffering-state"), "%", 0)),
                    PlayerStatsRow("Leitura em espera", yesNo(propBool("demuxer-cache-idle"))),
                    PlayerStatsRow("Fim da mídia no cache", yesNo(propBool("demuxer-cache-state/eof-cached"))),
                ),
            ),
        )
        PlaybackStats(sections = sections)
    }

    override fun onBackground() {
        val instance = mpv ?: return
        resumeOnForeground = mutableState.value.isPlaying
        if (resumeOnForeground) {
            runCatching { instance.setPropertyBoolean("pause", true) }
        }
    }

    override fun onForeground() {
        val instance = mpv ?: return
        val shouldResume = resumeOnForeground
        resumeOnForeground = false
        val view = textureView
        if (view != null && view.isAvailable && !surfaceAttached) {
            view.surfaceTexture?.let { attachSurfaceToMpv(Surface(it), view.width, view.height) }
        } else if (surfaceAttached) {
            if (view != null && view.width > 0 && view.height > 0) {
                runCatching { instance.setPropertyString("android-surface-size", "${view.width}x${view.height}") }
            }
            runCatching { instance.setPropertyString("force-window", "yes") }
            runCatching { instance.setPropertyString("vo", "gpu") }
        }
        if (shouldResume) {
            runCatching { instance.setPropertyBoolean("pause", false) }
        }
    }

    override fun play() {
        resumeOnForeground = false
        mpv?.setPropertyBoolean("pause", false)
    }

    override fun pause() {
        resumeOnForeground = false
        mpv?.setPropertyBoolean("pause", true)
    }

    override fun seekTo(positionMs: Long) {
        lastTimePosEmitMs = 0L
        mpv?.command(arrayOf("seek", (positionMs / 1000.0).toString(), "absolute", "keyframes"))
    }

    override fun setPlaybackSpeed(speed: Float) { mpv?.setPropertyDouble("speed", speed.coerceIn(.25f, 4f).toDouble()) }
    override fun selectAudioTrack(id: String) { mpv?.setPropertyString("aid", id); refreshTracks() }
    override fun selectSubtitleTrack(id: String?) { mpv?.setPropertyString("sid", id ?: "no"); refreshTracks() }
    override fun selectVideoTrack(id: String) { mpv?.setPropertyString("vid", id); refreshTracks() }
    override fun setVolume(volume: Float) { mpv?.setPropertyDouble("volume", (volume.coerceIn(0f, 1f) * 100).toDouble()) }
    override fun setVideoScaleMode(mode: VideoScaleMode) {
        val instance = mpv
        if (instance != null) {
            applyScaleMode(instance, mode)
        }
        mutableState.update { it.copy(videoScaleMode = mode) }
    }

    private fun applyScaleMode(instance: MPVLib, mode: VideoScaleMode) {
        when (mode) {
            VideoScaleMode.FIT -> {
                runCatching { instance.setPropertyString("keepaspect", "yes") }
                runCatching { instance.setPropertyString("video-aspect-override", "-1") }
                runCatching { instance.setPropertyDouble("panscan", 0.0) }
            }
            VideoScaleMode.FILL -> {
                runCatching { instance.setPropertyString("keepaspect", "yes") }
                runCatching { instance.setPropertyString("video-aspect-override", "-1") }
                runCatching { instance.setPropertyDouble("panscan", 1.0) }
            }
            VideoScaleMode.STRETCH -> {
                runCatching { instance.setPropertyDouble("panscan", 0.0) }
                runCatching { instance.setPropertyString("video-aspect-override", "-1") }
                runCatching { instance.setPropertyString("keepaspect", "no") }
            }
            VideoScaleMode.RATIO_16_9 -> {
                runCatching { instance.setPropertyString("keepaspect", "yes") }
                runCatching { instance.setPropertyDouble("panscan", 0.0) }
                runCatching { instance.setPropertyString("video-aspect-override", "16:9") }
            }
            VideoScaleMode.RATIO_4_3 -> {
                runCatching { instance.setPropertyString("keepaspect", "yes") }
                runCatching { instance.setPropertyDouble("panscan", 0.0) }
                runCatching { instance.setPropertyString("video-aspect-override", "4:3") }
            }
        }
    }
    override fun stop() { mpv?.command(arrayOf("stop")) }
    override fun release() {
        releasePlayer()
        releaseRenderSurface()
        textureView = null
        mutableState.value = PlaybackState()
    }

    private fun releasePlayer() = synchronized(nativeLock) {
        val instance = mpv ?: return
        resumeOnForeground = false
        runCatching { instance.removeObserver(this) }
        if (surfaceAttached) {
            runCatching { instance.setPropertyString("vo", "null") }
            runCatching { instance.detachSurface() }
            surfaceAttached = false
        }
        mpv = null
        pendingSubtitles = emptyList()
        runCatching { instance.destroy() }
        mutableState.value = PlaybackState()
    }

    private fun attachSurfaceToMpv(surface: Surface, width: Int, height: Int) {
        val instance = mpv
        if (instance != null && surfaceAttached) {
            runCatching { instance.setPropertyString("vo", "null") }
            runCatching { instance.detachSurface() }
            surfaceAttached = false
        }
        releaseRenderSurface()
        renderSurface = surface
        if (instance != null && surface.isValid) {
            runCatching { instance.attachSurface(surface) }
            surfaceAttached = true
            if (width > 0 && height > 0) {
                runCatching { instance.setPropertyString("android-surface-size", "${width}x$height") }
            }
            runCatching { instance.setPropertyString("force-window", "yes") }
            runCatching { instance.setPropertyString("vo", "gpu") }
        }
    }

    private fun detachSurfaceFromMpv() {
        val instance = mpv
        if (instance != null && surfaceAttached) {
            runCatching { instance.setPropertyString("vo", "null") }
            runCatching { instance.setPropertyString("force-window", "no") }
            runCatching { instance.detachSurface() }
        }
        surfaceAttached = false
        releaseRenderSurface()
    }

    private fun releaseRenderSurface() {
        renderSurface?.release()
        renderSurface = null
    }

    override fun eventProperty(property: String) = Unit
    override fun eventProperty(property: String, value: Long) {
        if (property == "track-list/count") refreshTracks()
    }
    override fun eventProperty(property: String, value: Double) {
        val ms = (value * 1000).toLong().coerceAtLeast(0)
        val now = SystemClock.elapsedRealtime()
        when (property) {
            "time-pos" -> {
                val prev = mutableState.value.positionMs
                if (now - lastTimePosEmitMs < POSITION_THROTTLE_MS && abs(ms - prev) < 1_000L) return
                lastTimePosEmitMs = now
                mutableState.update { it.copy(positionMs = ms) }
            }
            "demuxer-cache-time" -> {
                if (now - lastCacheEmitMs < CACHE_THROTTLE_MS) return
                lastCacheEmitMs = now
                mutableState.update { it.copy(bufferedPositionMs = ms) }
            }
            "duration" -> mutableState.update { if (it.durationMs == ms) it else it.copy(durationMs = ms) }
            "speed" -> mutableState.update { it.copy(playbackSpeed = value.toFloat()) }
            "volume" -> mutableState.update { it.copy(volume = (value / 100.0).toFloat().coerceIn(0f, 1f)) }
        }
    }
    override fun eventProperty(property: String, value: Boolean) {
        mutableState.update { state ->
            when (property) {
                "pause" -> state.copy(isPlaying = !value)
                "paused-for-cache" -> state.copy(isBuffering = value)
                else -> state
            }
        }
    }
    override fun eventProperty(property: String, value: String) = Unit
    override fun event(eventId: Int) {
        when (eventId) {
            MPVLib.MpvEvent.MPV_EVENT_FILE_LOADED -> {
                val instance = mpv
                runCatching { instance?.setPropertyInt("sub-pos", desiredSubtitlePos) }
                if (instance != null) applyScaleMode(instance, mutableState.value.videoScaleMode)
                pendingSubtitles.also { pendingSubtitles = emptyList() }.forEach { subtitle ->
                    runCatching { instance?.command(arrayOf("sub-add", subtitle.uri, "auto", subtitle.label, subtitle.language.orEmpty())) }
                }
                refreshTracks()
                val skips = readChapterSkips(instance)
                mutableState.update {
                    it.copy(
                        prepared = true,
                        isBuffering = false,
                        ended = false,
                        error = null,
                        skipSegments = skips,
                    )
                }
            }
            MPVLib.MpvEvent.MPV_EVENT_PLAYBACK_RESTART -> mutableState.update { it.copy(isBuffering = false) }
            // END_FILE before FILE_LOADED or without reaching real EOF (e.g. network drop)
            // surfaces an error instead of flagging `ended`, preventing silent autoplay skips.
            MPVLib.MpvEvent.MPV_EVENT_END_FILE -> {
                val reachedEof = runCatching { mpv?.getPropertyBoolean("eof-reached") == true }.getOrDefault(false)
                mutableState.update {
                    when {
                        it.prepared && (reachedEof || (it.durationMs > 0 && it.positionMs >= it.durationMs - 5_000L)) ->
                            it.copy(isPlaying = false, isBuffering = false, ended = true)
                        it.prepared ->
                            it.copy(isPlaying = false, isBuffering = false, error = PlaybackError("A conexão com o vídeo foi interrompida."))
                        else ->
                            it.copy(isPlaying = false, isBuffering = false, error = PlaybackError("Não foi possível abrir o vídeo."))
                    }
                }
            }
            MPVLib.MpvEvent.MPV_EVENT_SHUTDOWN -> mutableState.update { it.copy(isPlaying = false, error = PlaybackError("libmpv foi encerrado.")) }
        }
    }

    private fun refreshTracks() = runCatching {
        val instance = mpv ?: return@runCatching
        val count = instance.getPropertyInt("track-list/count") ?: return@runCatching
        val audio = mutableListOf<PlaybackTrack>()
        val subtitles = mutableListOf<PlaybackTrack>()
        val video = mutableListOf<PlaybackTrack>()
        var selectedAudio: String? = null
        var selectedSubtitle: String? = null
        var selectedVideo: String? = null
        repeat(count.coerceAtLeast(0)) { index ->
            val prefix = "track-list/$index"
            val type = instance.getPropertyString("$prefix/type") ?: return@repeat
            val id = instance.getPropertyInt("$prefix/id")?.toString() ?: return@repeat
            val track = PlaybackTrack(id, instance.getPropertyString("$prefix/title") ?: instance.getPropertyString("$prefix/lang") ?: "Faixa $id", instance.getPropertyString("$prefix/lang"), instance.getPropertyString("$prefix/codec"))
            val selected = instance.getPropertyBoolean("$prefix/selected") == true
            when (type) {
                "audio" -> { audio += track; if (selected) selectedAudio = id }
                "sub" -> { subtitles += track; if (selected) selectedSubtitle = id }
                "video" -> { video += track; if (selected) selectedVideo = id }
            }
        }
        mutableState.update { it.copy(audioTracks = audio, subtitleTracks = subtitles, videoTracks = video, selectedAudioTrack = selectedAudio, selectedSubtitleTrack = selectedSubtitle, selectedVideoTrack = selectedVideo) }
    }

    private fun readChapterSkips(instance: MPVLib?): List<SkipSegment> {
        val player = instance ?: return emptyList()
        val count = runCatching { player.getPropertyInt("chapter-list/count") }.getOrNull() ?: return emptyList()
        if (count <= 0) return emptyList()
        val durationMs = runCatching { player.getPropertyDouble("duration") }.getOrNull()
            ?.takeIf { it.isFinite() && it > 0.0 }
            ?.times(1000.0)
            ?.toLong()
            ?: 0L
        val chapters = (0 until count.coerceAtMost(40)).mapNotNull { i ->
            val timeSec = runCatching { player.getPropertyDouble("chapter-list/$i/time") }.getOrNull()
                ?.takeIf { it.isFinite() && it >= 0.0 } ?: return@mapNotNull null
            val title = runCatching { player.getPropertyString("chapter-list/$i/title") }.getOrNull().orEmpty().trim()
            (timeSec * 1000.0).toLong() to title
        }
        return chapters.mapIndexedNotNull { index, (startMs, title) ->
            if (title.isBlank()) return@mapIndexedNotNull null
            val endMs = chapters.getOrNull(index + 1)?.first
                ?: if (durationMs > startMs) durationMs else startMs + 90_000L
            val lengthMs = endMs - startMs
            if (lengthMs !in 25_000L..180_000L) return@mapIndexedNotNull null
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
        const val POSITION_THROTTLE_MS = 250L
        const val CACHE_THROTTLE_MS = 1_000L
        val OPENING_CHAPTER_REGEX = Regex("""(?i)\b(op|opening|intro|abertura|theme\s*song)\b""")
        val ENDING_CHAPTER_REGEX = Regex("""(?i)\b(ed|ending|outro|credits|encerramento)\b""")
    }
}
