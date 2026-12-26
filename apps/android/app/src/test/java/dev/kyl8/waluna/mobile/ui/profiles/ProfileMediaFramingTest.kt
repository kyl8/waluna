package dev.kyl8.waluna.mobile.ui.profiles

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ProfileMediaFramingTest {
    @Test
    fun `round trips framing hash identically to desktop format`() {
        val framing = ProfileMediaFraming(x = 32.5f, y = 70f, zoom = 1.85f, flipX = true, flipY = false)
        val serialized = serializeProfileMediaFraming("/profiles/p1/media/avatar-1.gif", framing)
        assertEquals("/profiles/p1/media/avatar-1.gif#wf=32.5,70,1.85,1,0", serialized)

        val parsed = parseProfileMediaFraming(serialized)
        assertEquals("/profiles/p1/media/avatar-1.gif", parsed.url)
        assertTrue(parsed.hasFraming)
        assertEquals(32.5f, parsed.framing.x, 0.01f)
        assertEquals(70f, parsed.framing.y, 0.01f)
        assertEquals(1.85f, parsed.framing.zoom, 0.001f)
        assertTrue(parsed.framing.flipX)
        assertFalse(parsed.framing.flipY)
    }

    @Test
    fun `default framing strips hash cleanly`() {
        val serialized = serializeProfileMediaFraming(
            "/profiles/p1/media/avatar-1.gif#wf=20,20,2,1,0",
            ProfileMediaFraming.Default,
        )
        assertEquals("/profiles/p1/media/avatar-1.gif", serialized)
    }

    @Test
    fun `cover geometry guarantees zero black edges at extremes`() {
        val geo = computeCoverGeometry(
            frameWidthPx = 200f,
            frameHeightPx = 200f,
            naturalWidthPx = 400f,
            naturalHeightPx = 200f,
            framing = ProfileMediaFraming(x = 0f, y = 100f, zoom = 1.5f),
        )
        // baseW = 400, baseH = 200, drawW = 600 (overflowX = 400), drawH = 300 (overflowY = 100)
        assertEquals(400f, geo.baseWidthPx, 0.01f)
        assertEquals(200f, geo.baseHeightPx, 0.01f)
        assertEquals(400f, geo.overflowX, 0.01f)
        assertEquals(100f, geo.overflowY, 0.01f)
        assertEquals(200f, geo.offsetX, 0.01f)
        assertEquals(-50f, geo.offsetY, 0.01f)
    }
}
