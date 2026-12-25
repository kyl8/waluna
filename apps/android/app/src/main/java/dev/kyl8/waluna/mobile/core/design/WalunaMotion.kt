package dev.kyl8.waluna.mobile.core.design

import android.content.Context
import android.provider.Settings
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.FastOutLinearInEasing
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically

/**
 * Pure GPU-composited (graphicsLayer transform + alpha) motion system tuned for
 * both 60Hz and 120Hz displays using Material 3 Expressive easing curves.
 */
object WalunaMotion {
    const val Fast = 140
    const val Normal = 220
    const val Emphasized = 300

    val StandardEasing = FastOutSlowInEasing
    val ExitEasing = FastOutLinearInEasing
    val EmphasizedDecelerate = CubicBezierEasing(0.05f, 0.7f, 0.1f, 1.0f)
    val EmphasizedAccelerate = CubicBezierEasing(0.3f, 0.0f, 0.8f, 0.15f)
    val EmphasizedEasing = EmphasizedDecelerate

    fun <T> snappySpring() = spring<T>(
        dampingRatio = Spring.DampingRatioNoBouncy,
        stiffness = Spring.StiffnessMedium,
    )

    fun <T> smoothSpring() = spring<T>(
        dampingRatio = Spring.DampingRatioNoBouncy,
        stiffness = Spring.StiffnessMediumLow,
    )

    fun <T> enterTween(durationMs: Int = Normal) = tween<T>(durationMs, easing = EmphasizedDecelerate)
    fun <T> exitTween(durationMs: Int = Fast) = tween<T>(durationMs, easing = EmphasizedAccelerate)

    /** Directional shared-axis transition between bottom tabs (direction = +1 right, -1 left). */
    fun tabEnter(direction: Int): EnterTransition =
        slideInHorizontally(tween(250, easing = EmphasizedDecelerate)) { (it * 0.055f * direction).toInt() } +
            fadeIn(tween(210, easing = EmphasizedDecelerate))

    fun tabExit(direction: Int): ExitTransition =
        slideOutHorizontally(tween(190, easing = EmphasizedAccelerate)) { (-it * 0.04f * direction).toInt() } +
            fadeOut(tween(150, easing = EmphasizedAccelerate))

    /** Forward drill-in parallax transition (Home/Catalog/Library -> /info/ or sub-screen). */
    fun drillEnter(): EnterTransition =
        slideInHorizontally(tween(300, easing = EmphasizedDecelerate)) { (it * 0.22f).toInt() } +
            fadeIn(tween(220, easing = EmphasizedDecelerate))

    fun drillExit(): ExitTransition =
        slideOutHorizontally(tween(280, easing = EmphasizedDecelerate)) { -(it * 0.07f).toInt() } +
            scaleOut(tween(280, easing = EmphasizedDecelerate), targetScale = 0.968f) +
            fadeOut(tween(210, easing = EmphasizedAccelerate))

    fun drillPopEnter(): EnterTransition =
        slideInHorizontally(tween(280, easing = EmphasizedDecelerate)) { -(it * 0.07f).toInt() } +
            scaleIn(tween(280, easing = EmphasizedDecelerate), initialScale = 0.968f) +
            fadeIn(tween(220, easing = EmphasizedDecelerate))

    fun drillPopExit(): ExitTransition =
        slideOutHorizontally(tween(240, easing = EmphasizedAccelerate)) { (it * 0.22f).toInt() } +
            fadeOut(tween(180, easing = EmphasizedAccelerate))

    /** Vertical glide for modal-style screens like WatchSourceScreen. */
    fun sheetScreenEnter(): EnterTransition =
        slideInVertically(tween(290, easing = EmphasizedDecelerate)) { (it * 0.14f).toInt() } +
            fadeIn(tween(210, easing = EmphasizedDecelerate))

    fun sheetScreenPopExit(): ExitTransition =
        slideOutVertically(tween(230, easing = EmphasizedAccelerate)) { (it * 0.14f).toInt() } +
            fadeOut(tween(170, easing = EmphasizedAccelerate))

    fun isReducedMotionEnabled(context: Context): Boolean = runCatching {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }.getOrDefault(false)
}
