package dev.kyl8.waluna.mobile

import android.app.Activity
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.graphics.Rect
import android.graphics.drawable.Icon
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.util.Rational
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaMotion
import dev.kyl8.waluna.mobile.core.design.WalunaTheme
import dev.kyl8.waluna.mobile.player.NativeEpisode
import dev.kyl8.waluna.mobile.player.NativePlayerOpenPayload
import dev.kyl8.waluna.mobile.player.NativeQualityOption
import dev.kyl8.waluna.mobile.player.PlaybackEngine
import dev.kyl8.waluna.mobile.player.PlaybackMediaSource
import dev.kyl8.waluna.mobile.player.PlaybackState
import dev.kyl8.waluna.mobile.player.PlaybackStats
import dev.kyl8.waluna.mobile.player.PlayerStatsSection
import dev.kyl8.waluna.mobile.player.PlaybackTrack
import dev.kyl8.waluna.mobile.player.PlayerLoadState
import dev.kyl8.waluna.mobile.player.PlayerViewModel
import dev.kyl8.waluna.mobile.player.VideoScaleMode
import dev.kyl8.waluna.mobile.player.formatEpisodeNumber
import dev.kyl8.waluna.mobile.player.SkipSegment
import dev.kyl8.waluna.mobile.player.formatPlayerEpisodeSubtitle
import dev.kyl8.waluna.mobile.player.mergeSkipSegments
import dev.kyl8.waluna.mobile.player.meaningfulEpisodeTitle
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import org.koin.androidx.compose.koinViewModel
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

class PlayerActivity : ComponentActivity() {
    private lateinit var payload: NativePlayerOpenPayload
    private var inPipMode by mutableStateOf(false)
    private var isPlaybackActive = false
    private var activeViewModel: PlayerViewModel? = null
    private var pipReceiverRegistered = false

    private val pipActionReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == ACTION_PIP_TOGGLE_PLAY_PAUSE) {
                activeViewModel?.togglePlayPause()
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        payload = runCatching {
            NativePlayerOpenPayload.fromJsonString(intent.getStringExtra(EXTRA_PLAYER_PAYLOAD).orEmpty())
        }.getOrElse {
            android.util.Log.e("WalunaPlayer", "Payload do player inválido", it)
            android.widget.Toast.makeText(
                this,
                it.message ?: "Não foi possível abrir o player.",
                android.widget.Toast.LENGTH_LONG,
            ).show()
            finish()
            return
        }
        ContextCompat.registerReceiver(
            this,
            pipActionReceiver,
            IntentFilter(ACTION_PIP_TOGGLE_PLAY_PAUSE),
            ContextCompat.RECEIVER_NOT_EXPORTED,
        )
        pipReceiverRegistered = true
        enterImmersiveMode()
        setContent {
            WalunaTheme {
                PlayerRoute(
                    payload = payload,
                    inPipMode = inPipMode,
                    onBindViewModel = { activeViewModel = it },
                    onPlaybackPlayingChanged = ::updatePlaybackState,
                    onClose = ::finish,
                    onPictureInPicture = ::enterPip,
                    onRotate = ::rotateScreen,
                    onEpisode = ::selectEpisode,
                )
            }
        }
    }

    override fun onDestroy() {
        if (pipReceiverRegistered) {
            runCatching { unregisterReceiver(pipActionReceiver) }
            pipReceiverRegistered = false
        }
        activeViewModel = null
        super.onDestroy()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && !inPipMode) {
            enterImmersiveMode()
            applyPictureInPictureParams(isPlaybackActive)
        }
    }

    override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: Configuration) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        inPipMode = isInPictureInPictureMode
        if (!isInPictureInPictureMode) {
            enterImmersiveMode()
        }
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S && isPlaybackActive && !isChangingConfigurations) {
            enterPip()
        }
    }

    private fun updatePlaybackState(isPlaying: Boolean) {
        isPlaybackActive = isPlaying
        if (isPlaying) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
        applyPictureInPictureParams(isPlaying)
    }

    private fun enterImmersiveMode() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
    }

    private fun supportsPip(): Boolean =
        packageManager.hasSystemFeature("android.software.picture_in_picture")

    private fun buildPipParams(isPlaying: Boolean): PictureInPictureParams {
        val builder = PictureInPictureParams.Builder()
            .setAspectRatio(Rational(16, 9))
            .setActions(listOf(buildPlayPauseAction(isPlaying)))
        val sourceRect = Rect()
        if (window.decorView.getGlobalVisibleRect(sourceRect) && sourceRect.width() > 0 && sourceRect.height() > 0) {
            builder.setSourceRectHint(sourceRect)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setAutoEnterEnabled(isPlaying)
            builder.setSeamlessResizeEnabled(true)
        }
        return builder.build()
    }

    private fun buildPlayPauseAction(isPlaying: Boolean): RemoteAction {
        val intent = Intent(ACTION_PIP_TOGGLE_PLAY_PAUSE).setPackage(packageName)
        val pendingIntent = PendingIntent.getBroadcast(
            this,
            if (isPlaying) 1 else 2,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val iconRes = if (isPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
        val label = if (isPlaying) "Pausar" else "Reproduzir"
        return RemoteAction(Icon.createWithResource(this, iconRes), label, label, pendingIntent)
    }

    private fun applyPictureInPictureParams(isPlaying: Boolean) {
        if (!supportsPip() || isFinishing || isDestroyed) return
        runCatching { setPictureInPictureParams(buildPipParams(isPlaying)) }
    }

    private fun enterPip() {
        if (!supportsPip() || isFinishing || isDestroyed) return
        runCatching { enterPictureInPictureMode(buildPipParams(isPlaybackActive)) }
    }

    private fun rotateScreen() {
        requestedOrientation = if (requestedOrientation == ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE) {
            ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
        } else {
            ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE
        }
    }

    private fun selectEpisode(index: Int) {
        setResult(
            RESULT_OK,
            Intent().putExtra(EXTRA_RESULT_TYPE, "episode.select").putExtra(EXTRA_RESULT_INDEX, index),
        )
        finish()
    }

    companion object {
        const val EXTRA_RESULT_TYPE = "result_type"
        const val EXTRA_RESULT_INDEX = "result_index"
        private const val EXTRA_PLAYER_PAYLOAD = "player_payload"
        private const val ACTION_PIP_TOGGLE_PLAY_PAUSE = "dev.kyl8.waluna.mobile.action.PIP_TOGGLE_PLAY_PAUSE"

        fun createIntent(context: Context, payload: NativePlayerOpenPayload): Intent =
            Intent(context, PlayerActivity::class.java)
                .putExtra(EXTRA_PLAYER_PAYLOAD, payload.toJsonString())
    }
}

private val PlayerSurface = Color(0xFF05070C)
private val PlayerPanel = Color(0xFF0E1118)
private val PlayerPanelSoft = Color(0xFF242934)
private val PlayerText = Color(0xFFEFF2F7)
private val PlayerTextSoft = Color(0xFFCFD7E2)
private val PlayerMuted = Color(0xFF8F99A9)
private val PlayerAccent = Color(0xFF74C1FF)
private val PlayerCurrent = Color(0xFF3DDC84)

private enum class PlayerSheet { EPISODES, SETTINGS, AUDIO, SUBTITLES, QUALITY }

@Composable
private fun PlayerRoute(
    payload: NativePlayerOpenPayload,
    inPipMode: Boolean,
    onBindViewModel: (PlayerViewModel) -> Unit,
    onPlaybackPlayingChanged: (Boolean) -> Unit,
    onClose: () -> Unit,
    onPictureInPicture: () -> Unit,
    onRotate: () -> Unit,
    onEpisode: (Int) -> Unit,
    viewModel: PlayerViewModel = koinViewModel(),
) {
    val loadState by viewModel.loadState.collectAsStateWithLifecycle()
    val remoteSkipSegments by viewModel.remoteSkipSegments.collectAsStateWithLifecycle()
    val activePayload by viewModel.activePayload.collectAsStateWithLifecycle()
    val effectivePayload = activePayload ?: payload
    DisposableEffect(viewModel) {
        onBindViewModel(viewModel)
        onDispose { }
    }
    LaunchedEffect(payload.playbackId) { viewModel.initialize(payload) }
    when (val load = loadState) {
        PlayerLoadState.Idle, PlayerLoadState.Loading -> {
            LaunchedEffect(Unit) { onPlaybackPlayingChanged(false) }
            PlayerLoading()
        }
        is PlayerLoadState.AwaitingResume -> {
            LaunchedEffect(Unit) { onPlaybackPlayingChanged(false) }
            PlayerResumePrompt(
                title = load.title,
                subtitle = load.subtitle,
                resumeMs = load.resumeMs,
                onStartOver = viewModel::chooseStartOver,
                onResume = viewModel::chooseResume,
                onClose = onClose,
            )
        }
        is PlayerLoadState.Error -> {
            LaunchedEffect(Unit) { onPlaybackPlayingChanged(false) }
            PlayerError(load.message, viewModel::retry, onClose)
        }
        is PlayerLoadState.Ready -> PlayerReady(
            load = load,
            payload = effectivePayload,
            remoteSkipSegments = remoteSkipSegments,
            inPipMode = inPipMode,
            onPlaybackPlayingChanged = onPlaybackPlayingChanged,
            onPrepare = viewModel::prepare,
            onRetry = viewModel::retry,
            onClose = onClose,
            onPictureInPicture = onPictureInPicture,
            onRotate = onRotate,
            onEpisode = onEpisode,
            onSelectQuality = viewModel::selectQuality,
            onPlayerDispose = { viewModel.persistProgress(force = true) },
        )
    }
}

@Composable
private fun PlayerLoading() {
    Box(Modifier.fillMaxSize().background(PlayerSurface), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(Modifier.size(34.dp), color = PlayerAccent, strokeWidth = 3.dp)
    }
}

@Composable
private fun PlayerResumePrompt(
    title: String,
    subtitle: String,
    resumeMs: Long,
    onStartOver: () -> Unit,
    onResume: () -> Unit,
    onClose: () -> Unit,
) {
    BackHandler(onBack = onClose)
    Box(Modifier.fillMaxSize().background(PlayerSurface)) {
        PlayerRoundButton(
            icon = WalunaIcon.BACK,
            label = "Voltar",
            onClick = onClose,
            modifier = Modifier.align(Alignment.TopStart).padding(14.dp).size(42.dp),
        )
        Column(
            Modifier
                .align(Alignment.Center)
                .widthIn(min = 300.dp, max = 400.dp)
                .padding(horizontal = 24.dp)
                .clip(RoundedCornerShape(18.dp))
                .background(PlayerPanel)
                .padding(horizontal = 24.dp, vertical = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                "Continuar assistindo?",
                color = PlayerText,
                fontFamily = PublicaSansRound,
                fontWeight = FontWeight.Bold,
                fontSize = 20.sp,
            )
            Text(
                "Você parou em ${formatTime(resumeMs)}.",
                color = PlayerTextSoft,
                fontFamily = PublicaSansRound,
                fontSize = 14.sp,
                modifier = Modifier.padding(top = 8.dp),
            )
            Row(
                Modifier.padding(top = 22.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                PlayerTextButton("Do começo", onStartOver)
                PlayerTextButton("Continuar", onResume, emphasized = true)
            }
        }
    }
}

@Composable
private fun PlayerError(message: String, onRetry: () -> Unit, onClose: () -> Unit) {
    Column(
        Modifier.fillMaxSize().background(PlayerSurface).padding(28.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(message, color = PlayerText, fontFamily = PublicaSansRound, fontSize = 15.sp)
        Row(Modifier.padding(top = 18.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            PlayerTextButton("Voltar", onClose)
            PlayerTextButton("Tentar novamente", onRetry, emphasized = true)
        }
    }
}

@Composable
private fun PlayerReady(
    load: PlayerLoadState.Ready,
    payload: NativePlayerOpenPayload,
    remoteSkipSegments: List<SkipSegment>,
    inPipMode: Boolean,
    onPlaybackPlayingChanged: (Boolean) -> Unit,
    onPrepare: (PlaybackEngine, PlaybackMediaSource) -> Unit,
    onRetry: () -> Unit,
    onClose: () -> Unit,
    onPictureInPicture: () -> Unit,
    onRotate: () -> Unit,
    onEpisode: (Int) -> Unit,
    onSelectQuality: (NativeQualityOption) -> Unit,
    onPlayerDispose: () -> Unit,
) {
    val playback by load.engine.state.collectAsStateWithLifecycle()
    var controlsVisible by remember { mutableStateOf(true) }
    var locked by remember { mutableStateOf(false) }
    var unlockVisible by remember { mutableStateOf(false) }
    var sheet by remember { mutableStateOf<PlayerSheet?>(null) }
    var surfaceReady by remember(load.engine) { mutableStateOf(false) }
    var wasInPip by remember { mutableStateOf(inPipMode) }
    var viewportWidthPx by remember { mutableIntStateOf(0) }
    var viewportHeightPx by remember { mutableIntStateOf(0) }
    var controlsBarHeightPx by remember { mutableIntStateOf(0) }
    var scaleFeedback by remember { mutableStateOf<String?>(null) }
    var showStats by remember { mutableStateOf(false) }
    var stats by remember(load.engine) { mutableStateOf<PlaybackStats?>(null) }
    val showChrome = controlsVisible && !locked && !inPipMode

    AndroidBackHandler(
        sheet = sheet,
        locked = locked,
        onSheet = { sheet = it },
        onRevealUnlock = { unlockVisible = true },
        onClose = onClose,
    )
    LaunchedEffect(playback.isPlaying) {
        onPlaybackPlayingChanged(playback.isPlaying)
    }
    val lifecycleOwner = LocalLifecycleOwner.current
    LaunchedEffect(inPipMode) {
        if (inPipMode) {
            controlsVisible = false
            unlockVisible = false
            sheet = null
        } else if (wasInPip && lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) {
            load.engine.onForeground()
        }
        wasInPip = inPipMode
    }
    LaunchedEffect(showChrome, viewportHeightPx, controlsBarHeightPx, playback.prepared) {
        val targetPos = if (showChrome) {
            computeSubtitlePositionPercent(viewportHeightPx, controlsBarHeightPx)
        } else {
            100
        }
        load.engine.setSubtitlePosition(targetPos)
    }
    LaunchedEffect(surfaceReady, load.media.uri) {
        if (surfaceReady) onPrepare(load.engine, load.media)
    }
    LaunchedEffect(playback.ended) {
        if (playback.ended && payload.autoplay && payload.currentEpisodeIndex < payload.episodes.lastIndex) {
            onEpisode(payload.currentEpisodeIndex + 1)
        }
    }
    var isScrubbing by remember { mutableStateOf(false) }
    LaunchedEffect(showChrome) {
        if (!showChrome) isScrubbing = false
    }
    LaunchedEffect(controlsVisible, playback.isPlaying, sheet, locked, inPipMode, isScrubbing) {
        if (!inPipMode && controlsVisible && playback.isPlaying && sheet == null && !locked && !isScrubbing) {
            delay(4_000)
            controlsVisible = false
        }
    }
    LaunchedEffect(locked, unlockVisible) {
        if (locked && unlockVisible) {
            delay(3_000)
            unlockVisible = false
        }
    }
    LaunchedEffect(scaleFeedback) {
        if (scaleFeedback != null) {
            delay(1_200)
            scaleFeedback = null
        }
    }
    LaunchedEffect(showStats, load.engine) {
        if (!showStats) {
            stats = null
            return@LaunchedEffect
        }
        while (true) {
            stats = withContext(Dispatchers.IO) { load.engine.collectStats() }
            delay(1_000)
        }
    }

    Box(
        Modifier
            .fillMaxSize()
            .background(Color.Black)
            .onSizeChanged {
                viewportWidthPx = it.width
                viewportHeightPx = it.height
            },
    ) {
        // Keep AndroidView unconditionally mounted at index 0 so PiP transitions never detach the video surface.
        AndroidView(
            factory = { context ->
                load.engine.createVideoView(context).also { view ->
                    view.post { surfaceReady = true }
                }
            },
            modifier = Modifier.fillMaxSize(),
        )
        if (!inPipMode) {
            PlayerGestureLayer(
                state = playback,
                engine = load.engine,
                locked = locked,
                onTap = {
                    if (locked) unlockVisible = !unlockVisible
                    else controlsVisible = !controlsVisible
                },
            )
            AnimatedVisibility(
                visible = showChrome,
                enter = fadeIn(tween(150)),
                exit = fadeOut(tween(180)),
            ) {
                PlayerChrome(
                    payload = payload,
                    state = playback,
                    engine = load.engine,
                    onControlsBarMeasured = { controlsBarHeightPx = it },
                    onScrubbingChanged = { isScrubbing = it },
                    onToggleScale = {
                        val next = playback.videoScaleMode.next()
                        load.engine.setVideoScaleMode(next)
                        scaleFeedback = "Proporção: ${next.label}"
                    },
                    onClose = onClose,
                    onRotate = onRotate,
                    onEpisodes = { sheet = PlayerSheet.EPISODES },
                    onPip = onPictureInPicture,
                    onSettings = { sheet = PlayerSheet.SETTINGS },
                    onLock = {
                        locked = true
                        controlsVisible = false
                        unlockVisible = false
                    },
                )
            }
            AnimatedVisibility(
                visible = showStats && stats != null,
                enter = fadeIn(tween(140)),
                exit = fadeOut(tween(140)),
                modifier = Modifier.fillMaxSize(),
            ) {
                stats?.let { snapshot ->
                    PlayerStatsOverlay(
                        stats = snapshot,
                        viewportWidthPx = viewportWidthPx,
                        viewportHeightPx = viewportHeightPx,
                        onDismiss = { showStats = false },
                    )
                }
            }
            AnimatedVisibility(
                visible = scaleFeedback != null,
                enter = fadeIn(tween(120)),
                exit = fadeOut(tween(180)),
                modifier = Modifier.align(Alignment.TopCenter).padding(top = 22.dp),
            ) {
                Text(
                    scaleFeedback.orEmpty(),
                    color = PlayerText,
                    fontFamily = PublicaSansRound,
                    fontWeight = FontWeight.Bold,
                    fontSize = 13.sp,
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .background(Color.Black.copy(alpha = .72f))
                        .padding(horizontal = 16.dp, vertical = 8.dp),
                )
            }
            // Floating Skip Intro/Outro & Next Episode pills (glides smoothly above bottom progress bar)
            var dismissedSkipKey by remember(payload.playbackId) { mutableStateOf<String?>(null) }
            val mergedSkips = remember(remoteSkipSegments, payload.sourceSkips, playback.skipSegments) {
                val sourceSkips = payload.sourceSkips.map { it.toSkipSegment() }
                mergeSkipSegments(remoteSkipSegments.ifEmpty { sourceSkips }, playback.skipSegments)
            }
            val currentChapterSkip = remember(mergedSkips, playback.positionMs) {
                mergedSkips.firstOrNull { playback.positionMs in it.startMs until (it.endMs - 1_500L) }
            }
            val activeSkip = currentChapterSkip?.takeUnless { "${it.kind}:${it.startMs}" == dismissedSkipKey }
            LaunchedEffect(currentChapterSkip) {
                if (currentChapterSkip == null) dismissedSkipKey = null
            }
            val showNextEpisode = activeSkip == null &&
                playback.prepared &&
                playback.durationMs > 90_000L &&
                (playback.durationMs - playback.positionMs) in 1_000L..45_000L &&
                payload.currentEpisodeIndex < payload.episodes.lastIndex
            val actionBottomPadding by animateDpAsState(
                targetValue = if (showChrome) 118.dp else 28.dp,
                animationSpec = WalunaMotion.snappySpring(),
                label = "player-action-pill-bottom",
            )
            var lastSkipLabel by remember { mutableStateOf("Pular abertura") }
            activeSkip?.label?.let { lastSkipLabel = it }

            AnimatedVisibility(
                visible = !locked && activeSkip != null,
                enter = fadeIn(WalunaMotion.enterTween(180)) + slideInVertically(WalunaMotion.enterTween(200)) { it / 3 },
                exit = fadeOut(WalunaMotion.exitTween(140)),
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(end = 22.dp, bottom = actionBottomPadding),
            ) {
                Row(
                    Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .background(PlayerText)
                        .clickable {
                            activeSkip?.let { skip ->
                                dismissedSkipKey = "${skip.kind}:${skip.startMs}"
                                load.engine.seekTo(skip.endMs + 500L)
                            }
                        }
                        .padding(horizontal = 18.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        activeSkip?.label ?: lastSkipLabel,
                        color = PlayerSurface,
                        fontFamily = PublicaSansRound,
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.sp,
                    )
                    WalunaGlyph(WalunaIcon.FORWARD, Modifier.size(13.dp), PlayerSurface)
                }
            }
            AnimatedVisibility(
                visible = !locked && showNextEpisode,
                enter = fadeIn(WalunaMotion.enterTween(180)) + slideInVertically(WalunaMotion.enterTween(200)) { it / 3 },
                exit = fadeOut(WalunaMotion.exitTween(140)),
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(end = 22.dp, bottom = actionBottomPadding),
            ) {
                Row(
                    Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .background(PlayerText)
                        .clickable { onEpisode(payload.currentEpisodeIndex + 1) }
                        .padding(horizontal = 18.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        "Próximo episódio",
                        color = PlayerSurface,
                        fontFamily = PublicaSansRound,
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.sp,
                    )
                    WalunaGlyph(WalunaIcon.FORWARD, Modifier.size(13.dp), PlayerSurface)
                }
            }
            AnimatedVisibility(
                visible = locked && unlockVisible,
                enter = fadeIn(tween(150)),
                exit = fadeOut(tween(180)),
                modifier = Modifier.align(Alignment.TopCenter).padding(top = 10.dp),
            ) {
                PlayerChip(
                    icon = WalunaIcon.UNLOCK,
                    label = "Desbloquear",
                    onClick = {
                        locked = false
                        unlockVisible = false
                        controlsVisible = true
                    },
                )
            }
            if (playback.isBuffering) {
                CircularProgressIndicator(Modifier.align(Alignment.Center).size(34.dp), color = PlayerAccent, strokeWidth = 3.dp)
            }
            playback.error?.let { error ->
                Column(
                    Modifier
                        .align(Alignment.Center)
                        .widthIn(max = 360.dp)
                        .background(PlayerPanel.copy(alpha = .94f), RoundedCornerShape(14.dp))
                        .padding(18.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(
                        error.message,
                        color = PlayerText,
                        fontFamily = PublicaSansRound,
                        fontSize = 13.sp,
                    )
                    Row(Modifier.padding(top = 14.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        PlayerTextButton("Voltar", onClose)
                        PlayerTextButton("Tentar novamente", onRetry, emphasized = true)
                    }
                }
            }
            PlayerEpisodePanel(
                visible = sheet == PlayerSheet.EPISODES,
                payload = payload,
                onDismiss = { sheet = null },
                onEpisode = onEpisode,
            )
            PlayerBottomSheet(
                sheet = sheet?.takeUnless { it == PlayerSheet.EPISODES },
                payload = payload,
                state = playback,
                engine = load.engine,
                showStats = showStats,
                onToggleStats = { showStats = !showStats },
                onSelectQuality = onSelectQuality,
                onDismiss = { sheet = null },
                onOpen = { sheet = it },
            )
        } else if (playback.isBuffering) {
            CircularProgressIndicator(Modifier.align(Alignment.Center).size(22.dp), color = PlayerAccent, strokeWidth = 2.dp)
        }
    }
    val focusContext = LocalContext.current
    DisposableEffect(load.engine) {
        val engine = load.engine
        val audio = focusContext.getSystemService(AudioManager::class.java)
        val focus = android.media.AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(
                android.media.AudioAttributes.Builder()
                    .setUsage(android.media.AudioAttributes.USAGE_MEDIA)
                    .setContentType(android.media.AudioAttributes.CONTENT_TYPE_MOVIE)
                    .build(),
            )
            .setOnAudioFocusChangeListener { change ->
                if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) engine.pause()
            }
            .build()
        audio?.requestAudioFocus(focus)
        val activity = focusContext as? Activity
        val lifecycle = (focusContext as? LifecycleOwner)?.lifecycle
        val observer = LifecycleEventObserver { _, event ->
            // ON_STOP does not run while visible in PiP; it only runs when backgrounded or PiP is dismissed.
            when (event) {
                Lifecycle.Event.ON_STOP -> {
                    if (activity?.isChangingConfigurations != true) {
                        onPlayerDispose()
                        engine.onBackground()
                    }
                }
                Lifecycle.Event.ON_START -> {
                    if (activity?.isChangingConfigurations != true) {
                        engine.onForeground()
                    }
                }
                else -> Unit
            }
        }
        lifecycle?.addObserver(observer)
        onDispose {
            lifecycle?.removeObserver(observer)
            audio?.abandonAudioFocusRequest(focus)
            onPlayerDispose()
        }
    }
}

@Composable
private fun AndroidBackHandler(
    sheet: PlayerSheet?,
    locked: Boolean,
    onSheet: (PlayerSheet?) -> Unit,
    onRevealUnlock: () -> Unit,
    onClose: () -> Unit,
) {
    BackHandler {
        when {
            locked -> onRevealUnlock()
            sheet != null -> onSheet(null)
            else -> onClose()
        }
    }
}

@Composable
private fun PlayerGestureLayer(
    state: PlaybackState,
    engine: PlaybackEngine,
    locked: Boolean,
    onTap: () -> Unit,
) {
    val context = LocalContext.current
    val activity = context as? Activity
    val audio = remember { context.getSystemService(Context.AUDIO_SERVICE) as AudioManager }
    var feedback by remember { mutableStateOf<String?>(null) }
    var verticalHud by remember { mutableStateOf<Pair<Boolean, Float>?>(null) } // first: true=brightness(left), false=volume(right)
    var boosting2x by remember { mutableStateOf(false) }
    var speedBeforeBoost by remember { mutableFloatStateOf(1f) }
    var width by remember { mutableIntStateOf(1) }
    var startPosition by remember { mutableLongStateOf(0L) }
    var horizontalDrag by remember { mutableFloatStateOf(0f) }
    var pendingSeekMs by remember { mutableStateOf<Long?>(null) }
    var startVolume by remember { mutableFloatStateOf(0f) }
    var startBrightness by remember { mutableFloatStateOf(.55f) }
    var startZone by remember { mutableStateOf(PlayerGestureZone.DEAD_ZONE) }
    var dragAxis by remember { mutableStateOf(PlayerDragAxis.UNDECIDED) }
    var cumDx by remember { mutableFloatStateOf(0f) }
    var cumDy by remember { mutableFloatStateOf(0f) }

    LaunchedEffect(feedback, pendingSeekMs) {
        if (feedback != null && pendingSeekMs == null) {
            delay(850)
            feedback = null
        }
    }
    LaunchedEffect(verticalHud) {
        if (verticalHud != null) {
            delay(950)
            verticalHud = null
        }
    }
    // Gesture detectors must not restart on every position tick; read the latest state instead.
    val latest by rememberUpdatedState(state)
    Box(
        Modifier.fillMaxSize().onSizeChanged { width = it.width.coerceAtLeast(1) }
            .pointerInput(locked) {
                detectTapGestures(
                    onTap = { onTap() },
                    onDoubleTap = { offset ->
                        if (!locked) {
                            val delta = if (offset.x < width / 2f) -10_000 else 10_000
                            engine.seekTo(clampSeek(latest.positionMs + delta, latest.durationMs))
                            feedback = if (delta < 0) "−10s" else "+10s"
                        }
                    },
                    onLongPress = {
                        if (!locked && latest.isPlaying) {
                            speedBeforeBoost = latest.playbackSpeed
                            boosting2x = true
                            engine.setPlaybackSpeed(2f)
                        }
                    },
                    onPress = {
                        try {
                            tryAwaitRelease()
                        } finally {
                            if (boosting2x) {
                                boosting2x = false
                                engine.setPlaybackSpeed(speedBeforeBoost)
                            }
                        }
                    },
                )
            }.pointerInput(locked) {
                val verticalSlopPx = PlayerGestureZones.VERTICAL_SLOP_DP.dp.toPx()
                val horizontalSlopPx = PlayerGestureZones.HORIZONTAL_SLOP_DP.dp.toPx()
                if (!locked) detectDragGestures(
                    onDragStart = { startOffset ->
                        startZone = PlayerGestureZones.classifyStartZone(
                            startX = startOffset.x,
                            startY = startOffset.y,
                            width = size.width,
                            height = size.height,
                        )
                        horizontalDrag = 0f
                        pendingSeekMs = null
                        dragAxis = PlayerDragAxis.UNDECIDED
                        cumDx = 0f
                        cumDy = 0f
                        if (startZone == PlayerGestureZone.DEAD_ZONE) return@detectDragGestures
                        startPosition = latest.positionMs
                        startVolume = audio.getStreamVolume(AudioManager.STREAM_MUSIC).toFloat()
                        val windowBrightness = activity?.window?.attributes?.screenBrightness
                        startBrightness = if (windowBrightness != null && windowBrightness >= 0f) {
                            windowBrightness.coerceIn(.05f, 1f)
                        } else {
                            runCatching {
                                android.provider.Settings.System.getInt(
                                    context.contentResolver,
                                    android.provider.Settings.System.SCREEN_BRIGHTNESS,
                                    140,
                                ) / 255f
                            }.getOrDefault(.55f).coerceIn(.05f, 1f)
                        }
                    },
                    onDragEnd = {
                        pendingSeekMs?.let { target ->
                            engine.seekTo(target)
                        }
                        pendingSeekMs = null
                        dragAxis = PlayerDragAxis.UNDECIDED
                        startZone = PlayerGestureZone.DEAD_ZONE
                        cumDx = 0f
                        cumDy = 0f
                    },
                    onDragCancel = {
                        pendingSeekMs = null
                        dragAxis = PlayerDragAxis.UNDECIDED
                        startZone = PlayerGestureZone.DEAD_ZONE
                        cumDx = 0f
                        cumDy = 0f
                    },
                    onDrag = { change, amount ->
                        if (startZone == PlayerGestureZone.DEAD_ZONE) return@detectDragGestures
                        cumDx += amount.x
                        cumDy += amount.y
                        if (dragAxis == PlayerDragAxis.UNDECIDED) {
                            dragAxis = PlayerGestureZones.resolveDragAxis(
                                cumDx = cumDx,
                                cumDy = cumDy,
                                zone = startZone,
                                horizontalSlopPx = horizontalSlopPx,
                                verticalSlopPx = verticalSlopPx,
                            )
                            if (dragAxis == PlayerDragAxis.UNDECIDED) return@detectDragGestures
                        }
                        change.consume()
                        if (dragAxis == PlayerDragAxis.HORIZONTAL) {
                            horizontalDrag += amount.x
                            val target = clampSeek((startPosition + horizontalDrag * 220).toLong(), latest.durationMs)
                            pendingSeekMs = target
                            feedback = formatTime(target)
                        } else if (dragAxis == PlayerDragAxis.VERTICAL) {
                            val fraction = (-amount.y / size.height.coerceAtLeast(1) * 1.6f)
                            if (startZone == PlayerGestureZone.BRIGHTNESS) {
                                val next = (startBrightness + fraction).coerceIn(.05f, 1f)
                                activity?.window?.attributes = activity?.window?.attributes?.apply { screenBrightness = next }
                                startBrightness = next
                                verticalHud = true to next
                            } else if (startZone == PlayerGestureZone.VOLUME) {
                                val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
                                val nextFloat = (startVolume + fraction * max).coerceIn(0f, max.toFloat())
                                val nextInt = nextFloat.roundToInt().coerceIn(0, max)
                                audio.setStreamVolume(AudioManager.STREAM_MUSIC, nextInt, 0)
                                startVolume = nextFloat
                                verticalHud = false to (nextFloat / max.toFloat())
                            }
                        }
                    },
                )
            },
    ) {
        // Hold-to-2x sleek pill at top
        AnimatedVisibility(
            visible = boosting2x,
            modifier = Modifier.align(Alignment.TopCenter).padding(top = 22.dp),
            enter = fadeIn(tween(120)),
            exit = fadeOut(tween(140)),
        ) {
            Row(
                Modifier
                    .clip(RoundedCornerShape(999.dp))
                    .background(Color.Black.copy(alpha = .74f))
                    .padding(horizontal = 16.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text("2x", color = PlayerText, fontFamily = PublicaSansRound, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                WalunaGlyph(WalunaIcon.FORWARD, Modifier.size(12.dp), PlayerAccent)
            }
        }
        // Minimal vertical brightness/volume HUD bar on the side (never blocks faces)
        val hud = verticalHud
        AnimatedVisibility(
            visible = hud != null,
            modifier = Modifier
                .align(if (hud?.first == true) Alignment.CenterStart else Alignment.CenterEnd)
                .padding(horizontal = 24.dp),
            enter = fadeIn(tween(100)),
            exit = fadeOut(tween(180)),
        ) {
            val active = hud ?: return@AnimatedVisibility
            Column(
                Modifier
                    .clip(RoundedCornerShape(14.dp))
                    .background(Color.Black.copy(alpha = .68f))
                    .padding(horizontal = 10.dp, vertical = 12.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    if (active.first) "Brilho" else "Vol",
                    color = PlayerMuted,
                    fontFamily = PublicaSansRound,
                    fontWeight = FontWeight.Bold,
                    fontSize = 10.sp,
                )
                Box(
                    Modifier
                        .width(5.dp)
                        .height(110.dp)
                        .clip(RoundedCornerShape(999.dp))
                        .background(Color.White.copy(alpha = .22f)),
                    contentAlignment = Alignment.BottomCenter,
                ) {
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .fillMaxHeight(active.second.coerceIn(0f, 1f))
                            .clip(RoundedCornerShape(999.dp))
                            .background(PlayerText),
                    )
                }
                Text(
                    "${(active.second * 100).roundToInt()}%",
                    color = PlayerText,
                    fontFamily = PublicaSansRound,
                    fontWeight = FontWeight.Bold,
                    fontSize = 10.sp,
                )
            }
        }
        AnimatedVisibility(feedback != null, Modifier.align(Alignment.Center), enter = fadeIn(), exit = fadeOut()) {
            Text(
                feedback.orEmpty(),
                color = PlayerText,
                fontFamily = PublicaSansRound,
                fontWeight = FontWeight.Bold,
                fontSize = 18.sp,
                modifier = Modifier.background(Color.Black.copy(alpha = .58f), RoundedCornerShape(12.dp)).padding(horizontal = 16.dp, vertical = 10.dp),
            )
        }
    }
}

@Composable
private fun PlayerChrome(
    payload: NativePlayerOpenPayload,
    state: PlaybackState,
    engine: PlaybackEngine,
    onControlsBarMeasured: (Int) -> Unit,
    onScrubbingChanged: (Boolean) -> Unit,
    onToggleScale: () -> Unit,
    onClose: () -> Unit,
    onRotate: () -> Unit,
    onEpisodes: () -> Unit,
    onPip: () -> Unit,
    onSettings: () -> Unit,
    onLock: () -> Unit,
) {
    val episodeSubtitle = remember(payload.playbackId, payload.currentEpisodeIndex, payload.episodeTitle) {
        formatPlayerEpisodeSubtitle(
            payload.episodes.getOrNull(payload.currentEpisodeIndex),
            payload.currentEpisodeIndex,
            payload.episodeTitle,
        )
    }
    Box(
        Modifier.fillMaxSize().drawWithContent {
            drawRect(Brush.verticalGradient(listOf(Color.Black.copy(alpha = .62f), Color.Transparent), endY = size.height * .28f))
            drawRect(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = .82f)), startY = size.height * .55f))
            drawContent()
        },
    ) {
        Box(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 14.dp, vertical = 10.dp),
        ) {
            PlayerRoundButton(
                WalunaIcon.BACK,
                "Voltar",
                onClose,
                Modifier.align(Alignment.CenterStart).size(42.dp),
            )
            Box(Modifier.align(Alignment.Center)) {
                PlayerChip(WalunaIcon.LOCK, "Bloquear", onLock)
            }
            Row(
                Modifier.align(Alignment.CenterEnd),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                PlayerChip(WalunaIcon.ROTATE, "Girar", onRotate)
                Spacer(Modifier.width(6.dp))
                PlayerChip(WalunaIcon.LIST, "Episódios", onEpisodes)
            }
        }
        Row(Modifier.align(Alignment.Center), horizontalArrangement = Arrangement.spacedBy(56.dp), verticalAlignment = Alignment.CenterVertically) {
            PlayerRoundButton(WalunaIcon.REWIND, "Voltar 10 segundos", { engine.seekTo((state.positionMs - 10_000).coerceAtLeast(0)) }, Modifier.size(54.dp))
            PlayerRoundButton(
                if (state.isPlaying) WalunaIcon.PAUSE else WalunaIcon.PLAY,
                if (state.isPlaying) "Pausar" else "Reproduzir",
                { if (state.isPlaying) engine.pause() else engine.play() },
                Modifier.size(72.dp),
                filled = true,
            )
            PlayerRoundButton(WalunaIcon.FORWARD, "Avançar 10 segundos", { engine.seekTo(clampSeek(state.positionMs + 10_000, state.durationMs)) }, Modifier.size(54.dp))
        }
        Column(Modifier.align(Alignment.BottomStart).padding(start = 22.dp, bottom = 120.dp)) {
            Text("VOCÊ ESTÁ ASSISTINDO", color = PlayerMuted, fontFamily = PublicaSansRound, fontWeight = FontWeight.Bold, fontSize = 10.sp, letterSpacing = 1.2.sp)
            Text(payload.title, color = PlayerText, fontFamily = PublicaSansRound, fontWeight = FontWeight.Bold, fontSize = 22.sp, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 5.dp))
            Text(
                episodeSubtitle,
                color = PlayerTextSoft,
                fontFamily = PublicaSansRound,
                fontSize = 14.sp,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = 7.dp),
            )
        }
        Column(
            Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .onSizeChanged { onControlsBarMeasured(it.height) }
                .padding(horizontal = 22.dp, vertical = 18.dp),
        ) {
            var scrubMs by remember { mutableStateOf<Long?>(null) }
            val shownPosition = scrubMs ?: state.positionMs
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("${formatTime(shownPosition)} / ${formatTime(state.durationMs)}", color = PlayerTextSoft, fontFamily = PublicaSansRound, fontSize = 12.sp, modifier = Modifier.width(102.dp))
                PlayerTimeline(
                    position = shownPosition,
                    buffered = state.bufferedPositionMs,
                    duration = state.durationMs,
                    onScrub = { target ->
                        scrubMs = target
                        onScrubbingChanged(target != null)
                    },
                    onSeek = { target ->
                        scrubMs = null
                        onScrubbingChanged(false)
                        engine.seekTo(target)
                    },
                    modifier = Modifier.weight(1f),
                )
            }
            Row(Modifier.fillMaxWidth().height(46.dp).padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                PlayerChip(WalunaIcon.FIT, state.videoScaleMode.label, onToggleScale)
                if (engine.capabilities.pictureInPicture) {
                    Spacer(Modifier.width(6.dp))
                    PlayerRoundButton(WalunaIcon.PIP, "Picture-in-picture", onPip, Modifier.size(42.dp))
                }
                Spacer(Modifier.weight(1f))
                PlayerRoundButton(WalunaIcon.SETTINGS, "Opções", onSettings, Modifier.size(42.dp))
            }
        }
    }
}

@Composable
private fun PlayerTimeline(
    position: Long,
    buffered: Long,
    duration: Long,
    onScrub: (Long?) -> Unit,
    onSeek: (Long) -> Unit,
    modifier: Modifier,
) {
    var width by remember { mutableIntStateOf(1) }
    var dragTargetMs by remember { mutableStateOf<Long?>(null) }
    val latestDuration by rememberUpdatedState(duration)
    val latestOnScrub by rememberUpdatedState(onScrub)
    val latestOnSeek by rememberUpdatedState(onSeek)
    val progress = if (duration > 0) position.toFloat() / duration else 0f
    val bufferedProgress = if (duration > 0) buffered.toFloat() / duration else 0f
    Canvas(
        modifier.height(24.dp).onSizeChanged { width = it.width.coerceAtLeast(1) }
            .pointerInput(Unit) {
                detectTapGestures { offset ->
                    val d = latestDuration
                    if (d > 0) latestOnSeek((d * (offset.x / width).coerceIn(0f, 1f)).toLong())
                }
            }
            .pointerInput(Unit) {
                detectDragGestures(
                    onDragStart = { offset ->
                        val d = latestDuration
                        if (d > 0) {
                            val target = (d * (offset.x / width).coerceIn(0f, 1f)).toLong()
                            dragTargetMs = target
                            latestOnScrub(target)
                        }
                    },
                    onDrag = { change, _ ->
                        change.consume()
                        val d = latestDuration
                        if (d > 0) {
                            val target = (d * (change.position.x / width).coerceIn(0f, 1f)).toLong()
                            dragTargetMs = target
                            latestOnScrub(target)
                        }
                    },
                    onDragEnd = {
                        dragTargetMs?.let(latestOnSeek) ?: latestOnScrub(null)
                        dragTargetMs = null
                    },
                    onDragCancel = {
                        dragTargetMs = null
                        latestOnScrub(null)
                    },
                )
            },
    ) {
        val y = size.height / 2f
        drawLine(Color.White.copy(alpha = .28f), Offset(0f, y), Offset(size.width, y), 4.dp.toPx(), StrokeCap.Round)
        drawLine(Color.White.copy(alpha = .38f), Offset(0f, y), Offset(size.width * bufferedProgress.coerceIn(0f, 1f), y), 4.dp.toPx(), StrokeCap.Round)
        drawLine(PlayerAccent, Offset(0f, y), Offset(size.width * progress.coerceIn(0f, 1f), y), 4.dp.toPx(), StrokeCap.Round)
        drawCircle(PlayerText, 7.dp.toPx(), Offset(size.width * progress.coerceIn(0f, 1f), y))
    }
}

@Composable
private fun PlayerBottomSheet(
    sheet: PlayerSheet?,
    payload: NativePlayerOpenPayload,
    state: PlaybackState,
    engine: PlaybackEngine,
    showStats: Boolean,
    onToggleStats: () -> Unit,
    onSelectQuality: (NativeQualityOption) -> Unit,
    onDismiss: () -> Unit,
    onOpen: (PlayerSheet) -> Unit,
) {
    AnimatedVisibility(sheet != null, enter = fadeIn(), exit = fadeOut()) {
        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .48f)).clickable(onClick = onDismiss))
    }
    AnimatedVisibility(
        sheet != null,
        modifier = Modifier.fillMaxSize(),
        enter = slideInVertically { it },
        exit = slideOutVertically { it },
    ) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) {
            Column(
                Modifier.fillMaxWidth().fillMaxHeight(.72f).background(PlayerPanel, RoundedCornerShape(topStart = 18.dp, topEnd = 18.dp)).clickable(
                    interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = {},
                ).padding(top = 18.dp),
            ) {
                Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(sheetTitle(sheet), color = PlayerText, fontFamily = PublicaSansRound, fontWeight = FontWeight.Bold, fontSize = 20.sp)
                    Spacer(Modifier.weight(1f))
                    PlayerRoundButton(WalunaIcon.CLOSE, "Fechar", onDismiss, Modifier.size(40.dp))
                }
                when (sheet) {
                    PlayerSheet.SETTINGS -> SettingsSheet(payload, state, engine, showStats, onToggleStats, onOpen, onDismiss)
                    PlayerSheet.AUDIO -> TrackSheet(state.audioTracks, state.selectedAudioTrack) { engine.selectAudioTrack(it); onDismiss() }
                    PlayerSheet.SUBTITLES -> SubtitleSheet(state, engine, onDismiss)
                    PlayerSheet.QUALITY -> QualitySheet(payload, state, engine, onSelectQuality, onDismiss)
                    PlayerSheet.EPISODES, null -> Unit
                }
            }
        }
    }
}

@Composable
private fun PlayerEpisodePanel(
    visible: Boolean,
    payload: NativePlayerOpenPayload,
    onDismiss: () -> Unit,
    onEpisode: (Int) -> Unit,
) {
    Box(Modifier.fillMaxSize()) {
        AnimatedVisibility(visible, enter = fadeIn(tween(160)), exit = fadeOut(tween(120))) {
            Box(
                Modifier.fillMaxSize().background(Color.Black.copy(alpha = .18f)).clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                    onClick = onDismiss,
                ),
            )
        }
        AnimatedVisibility(
            visible = visible,
            modifier = Modifier.align(Alignment.CenterEnd).padding(top = 14.dp, end = 12.dp, bottom = 14.dp),
            enter = slideInHorizontally(tween(220)) { it } + fadeIn(tween(160)),
            exit = slideOutHorizontally(tween(180)) { it } + fadeOut(tween(120)),
        ) {
            Column(
                Modifier.widthIn(min = 270.dp, max = 320.dp).fillMaxHeight()
                    .clip(RoundedCornerShape(14.dp))
                    .background(PlayerPanel.copy(alpha = .96f))
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = {},
                    )
                    .padding(8.dp),
            ) {
                Row(
                    Modifier.fillMaxWidth().height(38.dp).padding(horizontal = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    WalunaGlyph(WalunaIcon.LIBRARY, Modifier.size(15.dp), PlayerMuted)
                    Text(
                        "Episódios (${payload.episodes.size})",
                        color = PlayerTextSoft,
                        fontFamily = PublicaSansRound,
                        fontWeight = FontWeight.Bold,
                        fontSize = 12.sp,
                        modifier = Modifier.padding(start = 8.dp),
                    )
                    Spacer(Modifier.weight(1f))
                    PlayerRoundButton(WalunaIcon.CLOSE, "Fechar episódios", onDismiss, Modifier.size(32.dp))
                }
                if (payload.episodes.isEmpty()) {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Text("Nenhum episódio disponível.", color = PlayerMuted, fontFamily = PublicaSansRound, fontSize = 12.sp)
                    }
                } else {
                    LazyColumn(
                        Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(bottom = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        itemsIndexed(payload.episodes, key = { index, episode -> "$index:${episode.id}" }) { index, episode ->
                            PlayerEpisodeCard(
                                episode = episode,
                                selected = index == payload.currentEpisodeIndex,
                                onClick = { onEpisode(index) },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PlayerEpisodeCard(
    episode: NativeEpisode,
    selected: Boolean,
    onClick: () -> Unit,
) {
    val number = episode.numberDisplay?.takeIf(String::isNotBlank) ?: formatEpisodeNumber(episode.number)
    val realTitle = meaningfulEpisodeTitle(number, episode.title)
    val height by animateDpAsState(if (selected) 120.dp else 54.dp, tween(180), label = "episode-card-height")
    Box(
        Modifier.fillMaxWidth().height(height).clip(RoundedCornerShape(10.dp)).clickable(onClick = onClick),
    ) {
        WalunaImage(
            episode.image,
            realTitle ?: "Episódio $number",
            Modifier.fillMaxSize(),
        )
        Box(
            Modifier.fillMaxSize().background(
                Brush.horizontalGradient(
                    listOf(Color.Black.copy(alpha = .55f), Color.Black.copy(alpha = .22f), Color.Black.copy(alpha = .62f)),
                ),
            ),
        )
        Column(
            Modifier.align(Alignment.BottomStart).fillMaxWidth().padding(horizontal = 10.dp, vertical = if (selected) 9.dp else 6.dp),
        ) {
            if (realTitle != null) {
                Text(
                    "Episódio $number",
                    color = PlayerTextSoft.copy(alpha = .78f),
                    fontFamily = PublicaSansRound,
                    fontSize = 9.sp,
                    maxLines = 1,
                )
                Text(
                    realTitle,
                    color = PlayerText,
                    fontFamily = PublicaSansRound,
                    fontWeight = FontWeight.Bold,
                    fontSize = 12.sp,
                    maxLines = if (selected) 2 else 1,
                    overflow = TextOverflow.Ellipsis,
                )
            } else {
                Text(
                    "Episódio $number",
                    color = PlayerText,
                    fontFamily = PublicaSansRound,
                    fontWeight = FontWeight.Bold,
                    fontSize = 12.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                episode.duration?.takeIf(String::isNotBlank)?.let { duration ->
                    Text(
                        duration,
                        color = PlayerTextSoft.copy(alpha = .78f),
                        fontFamily = PublicaSansRound,
                        fontSize = 9.sp,
                        maxLines = 1,
                    )
                }
            }
            if (selected && !episode.description.isNullOrBlank()) {
                Text(
                    episode.description,
                    color = PlayerTextSoft,
                    fontFamily = PublicaSansRound,
                    fontSize = 10.sp,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 5.dp),
                )
            }
        }
        if (selected) {
            WalunaGlyph(
                WalunaIcon.CHECK,
                Modifier.align(Alignment.TopEnd).padding(10.dp).size(13.dp),
                PlayerCurrent,
            )
        }
    }
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
private fun SettingsSheet(
    payload: NativePlayerOpenPayload,
    state: PlaybackState,
    engine: PlaybackEngine,
    showStats: Boolean,
    onToggleStats: () -> Unit,
    onOpen: (PlayerSheet) -> Unit,
    onDismiss: () -> Unit,
) {
    val activeQualityLabel = if (payload.qualities.isNotEmpty()) {
        payload.qualities.firstOrNull { it.id == payload.selectedQualityId }?.label
            ?: payload.qualities.firstOrNull()?.label
            ?: "Automático"
    } else {
        selectedTrackLabel(state.videoTracks, state.selectedVideoTrack)
    }
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (payload.qualities.isNotEmpty() || (engine.capabilities.videoTracks && state.videoTracks.size > 1)) {
            SettingRow("Qualidade", activeQualityLabel, { onOpen(PlayerSheet.QUALITY) })
        }
        if (engine.capabilities.audioTracks) SettingRow("Áudio", selectedTrackLabel(state.audioTracks, state.selectedAudioTrack), { onOpen(PlayerSheet.AUDIO) })
        if (engine.capabilities.subtitles) SettingRow("Legendas", selectedTrackLabel(state.subtitleTracks, state.selectedSubtitleTrack, "Desativadas"), { onOpen(PlayerSheet.SUBTITLES) })
        SettingRow(
            title = "Estatísticas de vídeo",
            subtitle = if (showStats) "Visível na tela" else "Oculta",
            onClick = {
                onToggleStats()
                onDismiss()
            },
            selected = showStats,
        )
        if (engine.capabilities.playbackSpeed) {
            Text("Velocidade", color = PlayerMuted, fontFamily = PublicaSansRound, fontSize = 11.sp, modifier = Modifier.padding(top = 8.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(.5f, .75f, 1f, 1.25f, 1.5f, 2f).forEach { speed ->
                    val selected = abs(state.playbackSpeed - speed) < .02f
                    PlayerTextButton(if (speed == 1f) "Normal" else "${speed}x", { engine.setPlaybackSpeed(speed) }, selected)
                }
            }
        }
        Text("Proporção da tela", color = PlayerMuted, fontFamily = PublicaSansRound, fontSize = 11.sp, modifier = Modifier.padding(top = 12.dp))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            VideoScaleMode.entries.forEach { mode ->
                PlayerTextButton(
                    label = mode.label,
                    onClick = { engine.setVideoScaleMode(mode) },
                    emphasized = state.videoScaleMode == mode,
                )
            }
        }
        Spacer(Modifier.height(20.dp))
    }
}

@Composable
private fun PlayerStatsOverlay(
    stats: PlaybackStats,
    viewportWidthPx: Int,
    viewportHeightPx: Int,
    onDismiss: () -> Unit,
) {
    val density = LocalDensity.current
    val marginPx = with(density) { 12.dp.toPx() }
    val minWidthPx = with(density) { 248.dp.toPx() }
    val minHeightPx = with(density) { 148.dp.toPx() }
    val maxWidthPx = (viewportWidthPx - marginPx * 2f).coerceAtLeast(minWidthPx)
    val maxHeightPx = (viewportHeightPx - marginPx * 2f).coerceAtLeast(minHeightPx)
    val defaultWidthPx = with(density) { 360.dp.toPx() }.coerceIn(minWidthPx, maxWidthPx)
    val defaultHeightPx = with(density) { 230.dp.toPx() }.coerceIn(minHeightPx, maxHeightPx)

    var widthPx by remember { mutableFloatStateOf(defaultWidthPx) }
    var heightPx by remember { mutableFloatStateOf(defaultHeightPx) }
    var offsetX by remember { mutableFloatStateOf(marginPx) }
    var offsetY by remember { mutableFloatStateOf(with(density) { 58.dp.toPx() }) }

    LaunchedEffect(viewportWidthPx, viewportHeightPx) {
        if (viewportWidthPx > 0 && viewportHeightPx > 0) {
            widthPx = widthPx.coerceIn(minWidthPx, maxWidthPx)
            heightPx = heightPx.coerceIn(minHeightPx, maxHeightPx)
            offsetX = offsetX.coerceIn(0f, (viewportWidthPx - widthPx).coerceAtLeast(0f))
            offsetY = offsetY.coerceIn(0f, (viewportHeightPx - heightPx).coerceAtLeast(0f))
        }
    }

    val widthDp = with(density) { widthPx.toDp() }
    val heightDp = with(density) { heightPx.toDp() }
    val twoColumns = widthDp >= 460.dp

    Box(Modifier.fillMaxSize()) {
        Box(
            Modifier
                .offset { IntOffset(offsetX.roundToInt(), offsetY.roundToInt()) }
                .width(widthDp)
                .height(heightDp)
                .clip(RoundedCornerShape(14.dp))
                .background(Color(0xFF0A0C12).copy(alpha = .90f))
                .border(1.dp, Color.White.copy(alpha = .12f), RoundedCornerShape(14.dp)),
        ) {
            Column(Modifier.fillMaxSize()) {
                // Draggable header bar
                Row(
                    Modifier
                        .fillMaxWidth()
                        .background(Color.White.copy(alpha = .05f))
                        .pointerInput(viewportWidthPx, viewportHeightPx) {
                            detectDragGestures { change, dragAmount ->
                                change.consume()
                                val maxX = (viewportWidthPx - widthPx).coerceAtLeast(0f)
                                val maxY = (viewportHeightPx - heightPx).coerceAtLeast(0f)
                                offsetX = (offsetX + dragAmount.x).coerceIn(0f, maxX)
                                offsetY = (offsetY + dragAmount.y).coerceIn(0f, maxY)
                            }
                        }
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        Modifier
                            .width(20.dp)
                            .height(3.dp)
                            .clip(RoundedCornerShape(999.dp))
                            .background(PlayerMuted.copy(alpha = .55f)),
                    )
                    Text(
                        "Estatísticas de vídeo",
                        color = PlayerText,
                        fontFamily = PublicaSansRound,
                        fontWeight = FontWeight.Bold,
                        fontSize = 11.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(start = 8.dp).weight(1f),
                    )
                    Box(
                        Modifier.size(24.dp).clip(CircleShape).clickable(onClick = onDismiss),
                        contentAlignment = Alignment.Center,
                    ) {
                        WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(12.dp), PlayerTextSoft)
                    }
                }
                // Scrollable responsive sections
                Column(
                    Modifier
                        .weight(1f)
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState())
                        .padding(start = 12.dp, end = 12.dp, top = 8.dp, bottom = 18.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (twoColumns) {
                        stats.sections.chunked(2).forEach { pair ->
                            Row(
                                Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                pair.forEach { section ->
                                    StatsSectionBlock(section, Modifier.weight(1f))
                                }
                                if (pair.size == 1) Spacer(Modifier.weight(1f))
                            }
                        }
                    } else {
                        stats.sections.forEach { section ->
                            StatsSectionBlock(section, Modifier.fillMaxWidth())
                        }
                    }
                }
            }
            // Bottom-right resize grip (matching PC modal)
            Box(
                Modifier
                    .align(Alignment.BottomEnd)
                    .size(26.dp)
                    .pointerInput(viewportWidthPx, viewportHeightPx) {
                        detectDragGestures { change, dragAmount ->
                            change.consume()
                            val availW = (viewportWidthPx - offsetX).coerceAtLeast(minWidthPx)
                            val availH = (viewportHeightPx - offsetY).coerceAtLeast(minHeightPx)
                            widthPx = (widthPx + dragAmount.x).coerceIn(minWidthPx, availW)
                            heightPx = (heightPx + dragAmount.y).coerceIn(minHeightPx, availH)
                        }
                    },
                contentAlignment = Alignment.BottomEnd,
            ) {
                Canvas(Modifier.size(14.dp).padding(3.dp)) {
                    drawLine(PlayerMuted.copy(alpha = .7f), Offset(size.width, 0f), Offset(0f, size.height), 1.5.dp.toPx(), StrokeCap.Round)
                    drawLine(PlayerMuted.copy(alpha = .7f), Offset(size.width, size.height * .45f), Offset(size.width * .45f, size.height), 1.5.dp.toPx(), StrokeCap.Round)
                }
            }
        }
    }
}

@Composable
private fun StatsSectionBlock(section: PlayerStatsSection, modifier: Modifier = Modifier) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Text(
            section.title.uppercase(Locale.ROOT),
            color = PlayerAccent,
            fontFamily = PublicaSansRound,
            fontWeight = FontWeight.Bold,
            fontSize = 9.5.sp,
            letterSpacing = 0.7.sp,
            modifier = Modifier.padding(bottom = 2.dp),
        )
        section.rows.forEach { row ->
            StatsLine(row.label, row.value)
        }
    }
}

@Composable
private fun StatsLine(label: String, value: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
            label,
            color = PlayerMuted,
            fontFamily = PublicaSansRound,
            fontSize = 10.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Text(
            value,
            color = PlayerText,
            fontFamily = PublicaSansRound,
            fontWeight = FontWeight.Bold,
            fontSize = 10.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun QualitySheet(
    payload: NativePlayerOpenPayload,
    state: PlaybackState,
    engine: PlaybackEngine,
    onSelectQuality: (NativeQualityOption) -> Unit,
    onDismiss: () -> Unit,
) {
    if (payload.qualities.isNotEmpty()) {
        LazyColumn(Modifier.fillMaxSize().padding(top = 12.dp, bottom = 20.dp)) {
            itemsIndexed(payload.qualities, key = { _, item -> item.id }) { _, option ->
                SettingRow(
                    title = option.label,
                    subtitle = "",
                    onClick = {
                        onSelectQuality(option)
                        onDismiss()
                    },
                    selected = option.id == payload.selectedQualityId,
                )
            }
        }
    } else {
        TrackSheet(state.videoTracks, state.selectedVideoTrack) {
            engine.selectVideoTrack(it)
            onDismiss()
        }
    }
}

@Composable
private fun TrackSheet(tracks: List<PlaybackTrack>, selected: String?, onSelect: (String) -> Unit) {
    LazyColumn(Modifier.fillMaxSize().padding(top = 12.dp, bottom = 20.dp)) {
        itemsIndexed(tracks, key = { _, track -> track.id }) { _, track ->
            SettingRow(track.label, track.language.orEmpty(), { onSelect(track.id) }, track.id == selected)
        }
    }
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
private fun SubtitleSheet(state: PlaybackState, engine: PlaybackEngine, onDismiss: () -> Unit) {
    LazyColumn(Modifier.fillMaxSize().padding(top = 12.dp, bottom = 20.dp)) {
        item {
            Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Tamanho", color = PlayerMuted, fontFamily = PublicaSansRound, fontSize = 11.sp)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(0.75f to "Pequena", 1.0f to "Normal", 1.25f to "Grande", 1.5f to "Extra").forEach { (scale, label) ->
                        PlayerTextButton(
                            label = label,
                            onClick = { engine.setSubtitleScale(scale) },
                            emphasized = abs(state.subtitleScale - scale) < .05f,
                        )
                    }
                }
                Text(
                    "Sincronia (${String.format(Locale.ROOT, "%+.1fs", state.subtitleDelaySec)})",
                    color = PlayerMuted,
                    fontFamily = PublicaSansRound,
                    fontSize = 11.sp,
                    modifier = Modifier.padding(top = 4.dp),
                )
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    PlayerTextButton("−0.5s", { engine.setSubtitleDelaySec(state.subtitleDelaySec - 0.5f) })
                    PlayerTextButton("−0.1s", { engine.setSubtitleDelaySec(state.subtitleDelaySec - 0.1f) })
                    PlayerTextButton("0s", { engine.setSubtitleDelaySec(0f) }, emphasized = abs(state.subtitleDelaySec) < .02f)
                    PlayerTextButton("+0.1s", { engine.setSubtitleDelaySec(state.subtitleDelaySec + 0.1f) })
                    PlayerTextButton("+0.5s", { engine.setSubtitleDelaySec(state.subtitleDelaySec + 0.5f) })
                }
                Text("Faixas", color = PlayerMuted, fontFamily = PublicaSansRound, fontSize = 11.sp, modifier = Modifier.padding(top = 6.dp))
            }
        }
        item { SettingRow("Desativadas", "", { engine.selectSubtitleTrack(null); onDismiss() }, state.selectedSubtitleTrack == null) }
        itemsIndexed(state.subtitleTracks, key = { _, track -> track.id }) { _, track ->
            SettingRow(track.label, track.language.orEmpty(), { engine.selectSubtitleTrack(track.id); onDismiss() }, track.id == state.selectedSubtitleTrack)
        }
    }
}

@Composable
private fun SettingRow(title: String, subtitle: String, onClick: () -> Unit, selected: Boolean = false) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).background(if (selected) PlayerPanelSoft else Color.Transparent).padding(horizontal = 20.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, color = PlayerText, fontFamily = PublicaSansRound, fontWeight = FontWeight.Bold, fontSize = 14.sp)
            if (subtitle.isNotBlank()) Text(subtitle, color = PlayerMuted, fontFamily = PublicaSansRound, fontSize = 11.sp, modifier = Modifier.padding(top = 3.dp))
        }
        if (selected) Canvas(Modifier.size(16.dp)) { drawCircle(PlayerAccent, size.minDimension / 2); drawCircle(PlayerPanel, size.minDimension / 5) }
    }
}

@Composable
private fun PlayerChip(icon: WalunaIcon, label: String, onClick: () -> Unit) {
    Row(
        Modifier.height(42.dp).clip(RoundedCornerShape(999.dp)).background(Color.Black.copy(alpha = .32f)).clickable(onClick = onClick).padding(horizontal = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        WalunaGlyph(icon, Modifier.size(18.dp), PlayerText)
        Text(label, color = PlayerText, fontFamily = PublicaSansRound, fontWeight = FontWeight.Bold, fontSize = 12.sp, modifier = Modifier.padding(start = 8.dp))
    }
}

@Composable
private fun PlayerRoundButton(icon: WalunaIcon, label: String, onClick: () -> Unit, modifier: Modifier, filled: Boolean = false) {
    Box(
        modifier.clip(CircleShape).background(if (filled) PlayerText else Color.Transparent).clickable(
            interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onClick,
        ),
        contentAlignment = Alignment.Center,
    ) { WalunaGlyph(icon, Modifier.size(if (filled) 30.dp else 24.dp), if (filled) PlayerSurface else PlayerText) }
}

@Composable
private fun PlayerTextButton(label: String, onClick: () -> Unit, emphasized: Boolean = false) {
    Text(
        label,
        color = if (emphasized) PlayerSurface else PlayerText,
        fontFamily = PublicaSansRound,
        fontWeight = FontWeight.Bold,
        fontSize = 13.sp,
        modifier = Modifier.clip(RoundedCornerShape(14.dp)).background(if (emphasized) PlayerText else PlayerPanelSoft).clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 10.dp),
    )
}

private fun selectedTrackLabel(tracks: List<PlaybackTrack>, selected: String?, fallback: String = "Automático"): String =
    tracks.firstOrNull { it.id == selected }?.label ?: fallback

private fun sheetTitle(sheet: PlayerSheet?): String = when (sheet) {
    PlayerSheet.EPISODES -> "Episódios"
    PlayerSheet.SETTINGS -> "Opções"
    PlayerSheet.AUDIO -> "Áudio"
    PlayerSheet.SUBTITLES -> "Legendas"
    PlayerSheet.QUALITY -> "Qualidade"
    null -> ""
}

/** Mirrors desktop mpv-player subtitle lift: clears bottom progress bar when chrome is visible. */
internal fun computeSubtitlePositionPercent(viewportHeightPx: Int, controlsBarHeightPx: Int): Int {
    if (viewportHeightPx <= 0 || controlsBarHeightPx <= 0) return 76
    val ratio = (controlsBarHeightPx.toFloat() / viewportHeightPx.toFloat()) * 100f
    return (100f - ratio - 3f).roundToInt().coerceIn(65, 92)
}

/** Unknown duration (0, before metadata / live) must not clamp every seek to 00:00. */
internal fun clampSeek(target: Long, durationMs: Long): Long =
    if (durationMs > 0) target.coerceIn(0, durationMs) else target.coerceAtLeast(0)

private fun formatTime(ms: Long): String {
    if (ms <= 0) return "00:00"
    val seconds = ms / 1000
    val h = seconds / 3600
    val m = (seconds / 60) % 60
    val s = seconds % 60
    return if (h > 0) "%d:%02d:%02d".format(Locale.ROOT, h, m, s) else "%02d:%02d".format(Locale.ROOT, m, s)
}
