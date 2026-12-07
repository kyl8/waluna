package dev.kyl8.waluna.mobile.domain.model

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class TorrentProviderDecodeTest {
    private val json = Json { ignoreUnknownKeys = true }

    @Test
    fun `release list keeps structured neko metadata`() {
        val response = json.decodeFromString<NekoBtReleasesResponse>(
            """{"ok":true,"provider":"nekobt","data":[{"provider":"nekobt","id":"44","title":"Release","magnet":"magnet:?xt=test","uploadedAt":1786572000,"seeders":30,"mediaId":"21","quality":{"videoType":{"id":1,"name":"1080p"},"videoCodec":{"id":2,"name":"HEVC"},"audioLanguages":["JA"]},"release":{"batch":true,"groups":[{"id":"3","name":"Group"}]},"capabilities":{"detailedMetadata":true,"structuredQuality":true}}],"more":true}""",
        )

        val torrent = response.data.single()
        assertEquals("1080p", torrent.quality.videoType?.name)
        assertEquals("HEVC", torrent.quality.videoCodec?.name)
        assertEquals("Group", torrent.release.groups.single().name)
        assertEquals(30, torrent.seeders)
        assertTrue(response.more)
    }
}
