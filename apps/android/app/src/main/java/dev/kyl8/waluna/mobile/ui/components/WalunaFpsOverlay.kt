package dev.kyl8.waluna.mobile.ui.components

import android.app.Activity
import android.os.Build
import android.view.Choreographer
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.util.Locale
import kotlin.math.roundToInt

private data class FpsSnapshot(
    val fps: Int = 0,
    val displayHz: Int = 60,
    val avgMs: Float = 0f,
    val maxMs: Float = 0f,
    val jankCount: Int = 0,
    val heapMb: Int = 0,
)

/**
 * Isolated Choreographer-driven FPS / Frame-Time / Refresh-Rate debug HUD.
 * Runs in its own state scope so toggling or updating it never recomposes app screens.
 */
@Composable
fun WalunaFpsOverlay(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    var snapshot by remember { mutableStateOf(FpsSnapshot()) }
    var offsetX by remember { mutableFloatStateOf(0f) }
    var offsetY by remember { mutableFloatStateOf(0f) }

    DisposableEffect(context) {
        val choreographer = Choreographer.getInstance()
        val activity = context as? Activity
        var lastFrameNanos = 0L
        var windowStartNanos = 0L
        var frameCount = 0
        var sumMs = 0f
        var maxMs = 0f
        var jankCount = 0
        var active = true

        fun readDisplayHz(): Int {
            val hz = runCatching {
                val disp = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    activity?.display
                } else {
                    @Suppress("DEPRECATION")
                    activity?.windowManager?.defaultDisplay
                }
                disp?.refreshRate ?: 60f
            }.getOrDefault(60f)
            return hz.roundToInt().coerceAtLeast(30)
        }

        val callback = object : Choreographer.FrameCallback {
            override fun doFrame(frameTimeNanos: Long) {
                if (!active) return
                if (lastFrameNanos != 0L) {
                    val deltaMs = (frameTimeNanos - lastFrameNanos) / 1_000_000f
                    if (deltaMs in 0.5f..500f) {
                        frameCount++
                        sumMs += deltaMs
                        if (deltaMs > maxMs) maxMs = deltaMs
                        val hz = readDisplayHz()
                        val budgetMs = (1000f / hz) * 1.35f
                        if (deltaMs > budgetMs) jankCount++
                    }
                } else {
                    windowStartNanos = frameTimeNanos
                }
                lastFrameNanos = frameTimeNanos

                val elapsedNanos = frameTimeNanos - windowStartNanos
                if (elapsedNanos >= 500_000_000L && frameCount > 0) {
                    val hz = readDisplayHz()
                    val seconds = elapsedNanos / 1_000_000_000f
                    val fps = (frameCount / seconds).roundToInt().coerceIn(0, hz + 5)
                    val avg = sumMs / frameCount
                    val rt = Runtime.getRuntime()
                    val heapMb = ((rt.totalMemory() - rt.freeMemory()) / (1024L * 1024L)).toInt()
                    snapshot = FpsSnapshot(
                        fps = fps,
                        displayHz = hz,
                        avgMs = avg,
                        maxMs = maxMs,
                        jankCount = jankCount,
                        heapMb = heapMb,
                    )
                    windowStartNanos = frameTimeNanos
                    frameCount = 0
                    sumMs = 0f
                    maxMs = 0f
                    jankCount = 0
                }
                choreographer.postFrameCallback(this)
            }
        }
        choreographer.postFrameCallback(callback)
        onDispose {
            active = false
            choreographer.removeFrameCallback(callback)
        }
    }

    val ratio = if (snapshot.displayHz > 0) snapshot.fps.toFloat() / snapshot.displayHz.toFloat() else 1f
    val dotColor = when {
        ratio >= 0.88f && snapshot.jankCount == 0 -> Color(0xFF34D399)
        ratio >= 0.65f -> Color(0xFFFBBF24)
        else -> Color(0xFFEF4444)
    }

    Box(
        modifier
            .fillMaxSize()
            .statusBarsPadding()
            .padding(top = 6.dp, start = 10.dp),
    ) {
        Column(
            Modifier
                .align(Alignment.TopStart)
                .offset { IntOffset(offsetX.roundToInt(), offsetY.roundToInt()) }
                .clip(RoundedCornerShape(10.dp))
                .background(Color(0xD908080A))
                .pointerInput(Unit) {
                    detectDragGestures { change, dragAmount ->
                        change.consume()
                        offsetX += dragAmount.x
                        offsetY += dragAmount.y
                    }
                }
                .padding(horizontal = 9.dp, vertical = 6.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Box(Modifier.size(7.dp).clip(CircleShape).background(dotColor))
                Text(
                    "${snapshot.fps} FPS / ${snapshot.displayHz}Hz",
                    color = Color(0xFFF4F4F5),
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    fontSize = 10.5.sp,
                )
            }
            Text(
                String.format(
                    Locale.ROOT,
                    "avg %.1fms · max %.1fms · jank %d · %dMB",
                    snapshot.avgMs,
                    snapshot.maxMs,
                    snapshot.jankCount,
                    snapshot.heapMb,
                ),
                color = Color(0xFFA1A1AA),
                fontFamily = FontFamily.Monospace,
                fontSize = 9.5.sp,
            )
        }
    }
}
