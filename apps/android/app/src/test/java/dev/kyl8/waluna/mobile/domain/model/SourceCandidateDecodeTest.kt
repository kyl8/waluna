package dev.kyl8.waluna.mobile.domain.model

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SourceCandidateDecodeTest {
    private val json = Json { ignoreUnknownKeys = true }

    @Test
    fun `candidate response preserves identifier image and source payload`() {
        val response = json.decodeFromString<SourceCandidatesResponse>(
            """{"ok":true,"source":"animefire","data":[{"id":"1062","title":"ReZERO","poster":"https://image/poster.jpg","raw":{"id":"1062","name":"ReZERO"}}]}""",
        )

        val candidate = response.data.single()
        assertEquals("1062", candidate.id)
        assertEquals("https://image/poster.jpg", candidate.imageUrl)
        assertTrue(candidate.raw.containsKey("id"))
    }

    @Test
    fun `empty saved match response decodes as null`() {
        val response = json.decodeFromString<SourceMatchResponse>(
            """{"ok":true,"source":"animefire","data":null}""",
        )

        assertEquals(null, response.data)
    }

    @Test
    fun `source manifest preserves no images capability`() {
        val response = json.decodeFromString<StreamingSourcesResponse>(
            """{"ok":true,"data":[{"id":"animezey","name":"AnimeZeY","has_images":false}]}""",
        )

        assertFalse(response.data.single().hasImages)
    }

    @Test
    fun `authenticated source exposes mobile login configuration`() {
        val response = json.decodeFromString<StreamingSourcesResponse>(
            """{"ok":true,"data":[{"id":"example","name":"Example","has_auth":true,"auth":{"type":"browser","loginUrl":"https://example.invalid/login","mobile":{"startUrl":"https://example.invalid/login","mode":"embedded_cookie","captureHosts":["example.invalid"],"cookieNamePrefixes":["session-"],"accessTokenParam":"jwt","refreshTokenParam":"renew"}}}]}""",
        )

        val source = response.data.single()
        assertTrue(source.hasAuth)
        assertEquals("https://example.invalid/login", source.auth?.loginUrl)
        assertEquals("embedded_cookie", source.auth?.mobile?.mode)
        assertEquals(listOf("example.invalid"), source.auth?.mobile?.captureHosts)
        assertEquals(listOf("session-"), source.auth?.mobile?.cookieNamePrefixes)
        assertEquals("jwt", source.auth?.mobile?.accessTokenParam)
        assertEquals("renew", source.auth?.mobile?.refreshTokenParam)
    }

    @Test
    fun `mobile source session uses backend camel case contract`() {
        val payload = json.encodeToJsonElement(
            SourceAuthSessionRequest(
                sourceId = "anitsu",
                rawCookie = "session=local",
                accessToken = "token",
            ),
        ).jsonObject

        assertEquals("anitsu", payload.getValue("sourceId").jsonPrimitive.content)
        assertEquals("session=local", payload.getValue("rawCookie").jsonPrimitive.content)
        assertEquals("token", payload.getValue("accessToken").jsonPrimitive.content)
    }

    @Test
    fun `directory episode is not classified as playable episode`() {
        val response = json.decodeFromString<SourceEpisodesResponse>(
            """{"ok":true,"episodes":[{"id":"dir:/season-1","number":1,"title":"Temporada 1","raw":{"path":"/season-1","isDirectory":true,"type":"directory"}}]}""",
        )

        assertTrue(response.episodes.single().isDirectoryEntry)
    }

    @Test
    fun `directory payload preserves source data required by nested listing`() {
        val episode = json.decodeFromString<SourceEpisodesResponse>(
            """{"ok":true,"episodes":[{"id":"dir:/season-1","number":1,"title":"Temporada 1","path":"/season-1","raw":{"slug":"season-1","isDirectory":true}}]}""",
        ).episodes.single()

        val payload = episode.toSourcePayload()

        assertTrue(payload.getValue("isDirectory").jsonPrimitive.boolean)
        assertEquals("/season-1", payload.getValue("path").jsonPrimitive.content)
        assertEquals("season-1", payload.getValue("raw").jsonObject.getValue("slug").jsonPrimitive.content)
    }
}
