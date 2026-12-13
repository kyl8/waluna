package dev.kyl8.waluna.mobile.player

import org.junit.Assert.assertEquals
import org.json.JSONObject
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class NativePlayerOpenPayloadTest {
    @org.junit.Test
    fun `reads tickets from a core that still sends legacy fields`() {
        val json = kotlinx.serialization.json.Json { ignoreUnknownKeys = true }
        val ticket = json.decodeFromString<PlaybackTicket>(
            """{"ok":true,"playback_id":"old","mode":"hls","stream_path":"/sources/a/proxy/t/playlist.m3u8","headers":{"X-Test":"ok"},"resume_ms":1200,"expires_in":300}""",
        )
        org.junit.Assert.assertEquals("hls", ticket.mode)
        org.junit.Assert.assertEquals("/sources/a/proxy/t/playlist.m3u8", ticket.streamPath)
        org.junit.Assert.assertEquals("ok", ticket.headers["X-Test"])
        org.junit.Assert.assertEquals(1200L, ticket.resumeMs)
    }
    @Test
    fun `accepts proxied source stream`() {
        val payload = NativePlayerOpenPayload(
            playbackId = "source-test",
            streamPath = "/api/sources/demo/proxy/token",
            title = "Teste",
        )
        assertEquals("/api/sources/demo/proxy/token", payload.streamPath)
    }

    @Test
    fun `rejects arbitrary external stream url`() {
        assertThrows(IllegalArgumentException::class.java) {
            NativePlayerOpenPayload(
                playbackId = "external-test",
                streamPath = "https://example.com/video.m3u8",
                title = "Teste",
            )
        }
    }

    @Test
    fun `accepts native direct torrent stream and preserves autoplay preference`() {
        val payload = NativePlayerOpenPayload(
            playbackId = "torrent-test",
            streamPath = "/stream?id=abc&file=2",
            title = "Teste",
            autoplay = false,
        )
        assertEquals(false, payload.autoplay)
        assertEquals("/stream?id=abc&file=2", payload.streamPath)
    }

    private val anitsuPath = "Animes/Letra M/Mushishi/1. Mushishi [Season 01]/Mushishi [BD 1080p] [Trial-Áudio] " +
        "[Fansub Desconhecido]/Mushishi - 01 [BD 1080p][Tri Áudio].mkv"

    @Test
    fun `builds bounded deterministic playback id from long episode paths`() {
        val id = NativePlayerOpenPayload.buildPlaybackId("source", "anitsu", 457, anitsuPath, 1L)
        assertTrue(id.length <= 160)
        assertTrue(id.startsWith("source-"))
        assertEquals(id, NativePlayerOpenPayload.buildPlaybackId("source", "anitsu", 457, anitsuPath, 1L))
        assertNotEquals(id, NativePlayerOpenPayload.buildPlaybackId("source", "anitsu", 457, anitsuPath, 2L))
        NativePlayerOpenPayload(playbackId = id, streamPath = "/api/sources/anitsu/proxy/t", title = "Mushishi")
    }

    @Test
    fun `normalizes oversized bridge playback ids`() {
        val payload = NativePlayerOpenPayload.fromJson(
            JSONObject()
                .put("playbackId", "direct:/api/sources/anitsu/proxy/$anitsuPath$anitsuPath")
                .put("streamPath", "/api/sources/anitsu/proxy/token")
                .put("title", "Mushishi"),
        )
        assertTrue(payload.playbackId.length <= 160)
        assertEquals("ok-id", NativePlayerOpenPayload.normalizePlaybackId(" ok-id "))
    }
}
