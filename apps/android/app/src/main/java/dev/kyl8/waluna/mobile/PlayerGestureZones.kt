package dev.kyl8.waluna.mobile

import kotlin.math.abs

internal enum class PlayerGestureZone {
    DEAD_ZONE,
    BRIGHTNESS,
    CENTER,
    VOLUME,
}

internal enum class PlayerDragAxis {
    UNDECIDED,
    HORIZONTAL,
    VERTICAL,
}

internal object PlayerGestureZones {
    const val TOP_DEAD_ZONE_RATIO = 0.15f
    const val BOTTOM_SAFE_MAX_Y_RATIO = 0.90f
    const val LEFT_DEAD_ZONE_RATIO = 0.08f
    const val RIGHT_SAFE_MAX_X_RATIO = 0.92f
    const val BRIGHTNESS_MAX_X_RATIO = 0.35f
    const val VOLUME_MIN_X_RATIO = 0.65f

    const val VERTICAL_SLOP_DP = 28f
    const val HORIZONTAL_SLOP_DP = 24f
    const val DIRECTIONAL_RATIO = 1.5f

    fun classifyStartZone(
        startX: Float,
        startY: Float,
        width: Int,
        height: Int,
    ): PlayerGestureZone {
        if (width <= 0 || height <= 0) return PlayerGestureZone.DEAD_ZONE
        val w = width.toFloat()
        val h = height.toFloat()
        val inSafeY = startY in (h * TOP_DEAD_ZONE_RATIO)..(h * BOTTOM_SAFE_MAX_Y_RATIO)
        val inSafeX = startX in (w * LEFT_DEAD_ZONE_RATIO)..(w * RIGHT_SAFE_MAX_X_RATIO)
        if (!inSafeY || !inSafeX) return PlayerGestureZone.DEAD_ZONE

        return when {
            startX <= w * BRIGHTNESS_MAX_X_RATIO -> PlayerGestureZone.BRIGHTNESS
            startX >= w * VOLUME_MIN_X_RATIO -> PlayerGestureZone.VOLUME
            else -> PlayerGestureZone.CENTER
        }
    }

    fun resolveDragAxis(
        cumDx: Float,
        cumDy: Float,
        zone: PlayerGestureZone,
        horizontalSlopPx: Float,
        verticalSlopPx: Float,
    ): PlayerDragAxis {
        if (zone == PlayerGestureZone.DEAD_ZONE) return PlayerDragAxis.UNDECIDED
        val ax = abs(cumDx)
        val ay = abs(cumDy)
        val allowsVertical = zone == PlayerGestureZone.BRIGHTNESS || zone == PlayerGestureZone.VOLUME
        if (allowsVertical && ay >= verticalSlopPx && ay > ax * DIRECTIONAL_RATIO) {
            return PlayerDragAxis.VERTICAL
        }
        if (ax >= horizontalSlopPx && ax > ay * DIRECTIONAL_RATIO) {
            return PlayerDragAxis.HORIZONTAL
        }
        return PlayerDragAxis.UNDECIDED
    }
}
