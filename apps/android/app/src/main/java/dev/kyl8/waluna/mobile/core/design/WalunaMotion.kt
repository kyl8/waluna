package dev.kyl8.waluna.mobile.core.design

import android.content.Context
import android.provider.Settings
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween

/**
 * Waluna native motion tokens:
 * - Apple/iOS-grade exponential ease-out (`0.16, 1, 0.3, 1`) for arrivals.
 * - Faster exits than entrances so navigation never feels sluggish.
 * - Critically damped springs for tactile controls and indicator shifts.
 */
object WalunaMotion {
    const val Fast = 130
    const val Normal = 220
    const val Emphasized = 340

    /** Confident quintic ease-out (Apple / Netflix feel). */
    val StandardEasing = CubicBezierEasing(0.16f, 1f, 0.3f, 1f)
    val ExitEasing = CubicBezierEasing(0.4f, 0f, 1f, 1f)
    val EmphasizedEasing = CubicBezierEasing(0.16f, 1f, 0.3f, 1f)

    fun <T> snappySpring() = spring<T>(
        dampingRatio = 0.84f,
        stiffness = 520f,
    )

    fun <T> smoothSpring() = spring<T>(
        dampingRatio = 0.88f,
        stiffness = Spring.StiffnessMediumLow,
    )

    fun <T> enterTween(durationMs: Int = Normal) = tween<T>(durationMs, easing = StandardEasing)
    fun <T> exitTween(durationMs: Int = Fast) = tween<T>(durationMs, easing = ExitEasing)

    fun isReducedMotionEnabled(context: Context): Boolean = runCatching {
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    }.getOrDefault(false)
}
