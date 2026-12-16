package dev.kyl8.waluna.mobile

import org.junit.Assert.assertEquals
import org.junit.Test

class PlayerGestureZonesTest {
    private val width = 1000
    private val height = 1000
    private val horizontalSlop = 24f
    private val verticalSlop = 28f

    @Test
    fun `top 15 percent and bottom 10 percent are dead zones`() {
        assertEquals(PlayerGestureZone.DEAD_ZONE, PlayerGestureZones.classifyStartZone(200f, 0f, width, height))
        assertEquals(PlayerGestureZone.DEAD_ZONE, PlayerGestureZones.classifyStartZone(200f, 149.9f, width, height))
        assertEquals(PlayerGestureZone.BRIGHTNESS, PlayerGestureZones.classifyStartZone(200f, 150f, width, height))

        assertEquals(PlayerGestureZone.VOLUME, PlayerGestureZones.classifyStartZone(800f, 900f, width, height))
        assertEquals(PlayerGestureZone.DEAD_ZONE, PlayerGestureZones.classifyStartZone(800f, 900.1f, width, height))
        assertEquals(PlayerGestureZone.DEAD_ZONE, PlayerGestureZones.classifyStartZone(500f, 999f, width, height))
    }

    @Test
    fun `outer 8 percent left and right edges are dead zones`() {
        assertEquals(PlayerGestureZone.DEAD_ZONE, PlayerGestureZones.classifyStartZone(0f, 500f, width, height))
        assertEquals(PlayerGestureZone.DEAD_ZONE, PlayerGestureZones.classifyStartZone(79.9f, 500f, width, height))
        assertEquals(PlayerGestureZone.BRIGHTNESS, PlayerGestureZones.classifyStartZone(80f, 500f, width, height))

        assertEquals(PlayerGestureZone.VOLUME, PlayerGestureZones.classifyStartZone(920f, 500f, width, height))
        assertEquals(PlayerGestureZone.DEAD_ZONE, PlayerGestureZones.classifyStartZone(920.1f, 500f, width, height))
        assertEquals(PlayerGestureZone.DEAD_ZONE, PlayerGestureZones.classifyStartZone(1000f, 500f, width, height))
    }

    @Test
    fun `classifies brightness center and volume horizontal bands`() {
        assertEquals(PlayerGestureZone.BRIGHTNESS, PlayerGestureZones.classifyStartZone(80f, 500f, width, height))
        assertEquals(PlayerGestureZone.BRIGHTNESS, PlayerGestureZones.classifyStartZone(350f, 500f, width, height))

        assertEquals(PlayerGestureZone.CENTER, PlayerGestureZones.classifyStartZone(350.1f, 500f, width, height))
        assertEquals(PlayerGestureZone.CENTER, PlayerGestureZones.classifyStartZone(500f, 500f, width, height))
        assertEquals(PlayerGestureZone.CENTER, PlayerGestureZones.classifyStartZone(649.9f, 500f, width, height))

        assertEquals(PlayerGestureZone.VOLUME, PlayerGestureZones.classifyStartZone(650f, 500f, width, height))
        assertEquals(PlayerGestureZone.VOLUME, PlayerGestureZones.classifyStartZone(920f, 500f, width, height))
    }

    @Test
    fun `invalid dimensions and NaN coordinates fall back to dead zone`() {
        assertEquals(PlayerGestureZone.DEAD_ZONE, PlayerGestureZones.classifyStartZone(500f, 500f, 0, height))
        assertEquals(PlayerGestureZone.DEAD_ZONE, PlayerGestureZones.classifyStartZone(500f, 500f, width, 0))
        assertEquals(PlayerGestureZone.DEAD_ZONE, PlayerGestureZones.classifyStartZone(Float.NaN, 500f, width, height))
        assertEquals(PlayerGestureZone.DEAD_ZONE, PlayerGestureZones.classifyStartZone(500f, Float.NaN, width, height))
    }

    @Test
    fun `dead zone never resolves to any drag axis`() {
        assertEquals(
            PlayerDragAxis.UNDECIDED,
            PlayerGestureZones.resolveDragAxis(100f, 0f, PlayerGestureZone.DEAD_ZONE, horizontalSlop, verticalSlop),
        )
        assertEquals(
            PlayerDragAxis.UNDECIDED,
            PlayerGestureZones.resolveDragAxis(0f, -100f, PlayerGestureZone.DEAD_ZONE, horizontalSlop, verticalSlop),
        )
    }

    @Test
    fun `vertical drag requires slop and 1_5x directional dominance in brightness or volume bands`() {
        // Below 28px slop
        assertEquals(
            PlayerDragAxis.UNDECIDED,
            PlayerGestureZones.resolveDragAxis(0f, -27.9f, PlayerGestureZone.BRIGHTNESS, horizontalSlop, verticalSlop),
        )
        // Meets slop and dominance
        assertEquals(
            PlayerDragAxis.VERTICAL,
            PlayerGestureZones.resolveDragAxis(10f, -28f, PlayerGestureZone.BRIGHTNESS, horizontalSlop, verticalSlop),
        )
        assertEquals(
            PlayerDragAxis.VERTICAL,
            PlayerGestureZones.resolveDragAxis(-15f, 40f, PlayerGestureZone.VOLUME, horizontalSlop, verticalSlop),
        )
        // Diagonal swipe (ratio == 1.5x or less) rejected
        assertEquals(
            PlayerDragAxis.UNDECIDED,
            PlayerGestureZones.resolveDragAxis(20f, -30f, PlayerGestureZone.BRIGHTNESS, horizontalSlop, verticalSlop),
        )
        assertEquals(
            PlayerDragAxis.UNDECIDED,
            PlayerGestureZones.resolveDragAxis(30f, 30f, PlayerGestureZone.VOLUME, horizontalSlop, verticalSlop),
        )
    }

    @Test
    fun `center band ignores vertical drag but allows horizontal seek`() {
        assertEquals(
            PlayerDragAxis.UNDECIDED,
            PlayerGestureZones.resolveDragAxis(0f, -120f, PlayerGestureZone.CENTER, horizontalSlop, verticalSlop),
        )
        assertEquals(
            PlayerDragAxis.HORIZONTAL,
            PlayerGestureZones.resolveDragAxis(24f, 10f, PlayerGestureZone.CENTER, horizontalSlop, verticalSlop),
        )
        // Even in center, diagonal drag does not falsely trigger horizontal seek
        assertEquals(
            PlayerDragAxis.UNDECIDED,
            PlayerGestureZones.resolveDragAxis(30f, 20f, PlayerGestureZone.CENTER, horizontalSlop, verticalSlop),
        )
    }

    @Test
    fun `horizontal seek requires 24px slop and 1_5x directional dominance across all safe bands`() {
        assertEquals(
            PlayerDragAxis.UNDECIDED,
            PlayerGestureZones.resolveDragAxis(23.9f, 0f, PlayerGestureZone.BRIGHTNESS, horizontalSlop, verticalSlop),
        )
        assertEquals(
            PlayerDragAxis.HORIZONTAL,
            PlayerGestureZones.resolveDragAxis(-24f, 10f, PlayerGestureZone.BRIGHTNESS, horizontalSlop, verticalSlop),
        )
        assertEquals(
            PlayerDragAxis.HORIZONTAL,
            PlayerGestureZones.resolveDragAxis(32f, -15f, PlayerGestureZone.VOLUME, horizontalSlop, verticalSlop),
        )
        // Exact 1.5x ratio (30 / 20 == 1.5) is not strictly greater -> rejected
        assertEquals(
            PlayerDragAxis.UNDECIDED,
            PlayerGestureZones.resolveDragAxis(30f, 20f, PlayerGestureZone.BRIGHTNESS, horizontalSlop, verticalSlop),
        )
    }
}
