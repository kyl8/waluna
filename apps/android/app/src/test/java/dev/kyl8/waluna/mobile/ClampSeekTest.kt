package dev.kyl8.waluna.mobile

import org.junit.Assert.assertEquals
import org.junit.Test

class ClampSeekTest {
    @Test
    fun `clamps to known duration`() {
        assertEquals(60_000L, clampSeek(70_000, 60_000))
        assertEquals(0L, clampSeek(-5_000, 60_000))
    }

    @Test
    fun `does not reset to zero while duration is unknown`() {
        assertEquals(10_000L, clampSeek(10_000, 0))
        assertEquals(0L, clampSeek(-1, 0))
    }

    @Test
    fun `lifts subtitles above bottom controls bar and clamps safely`() {
        assertEquals(76, computeSubtitlePositionPercent(0, 0))
        assertEquals(72, computeSubtitlePositionPercent(1000, 250))
        assertEquals(65, computeSubtitlePositionPercent(1000, 500))
        assertEquals(92, computeSubtitlePositionPercent(1000, 20))
    }
}
