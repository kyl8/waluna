package dev.kyl8.waluna.mobile.domain.model

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Test

class AnimeDetailsDecodeTest {
    private val json = Json { ignoreUnknownKeys = true }

    @Test
    fun `details accepts structured character and staff arrays`() {
        val response = json.decodeFromString<AnimeDetailsResponse>(
            """{"ok":true,"data":{"id":"202269","title":"Anime","artwork":{"logo":"https://image/logo.png"},"characters":[{"node":{"id":1,"name":{"full":"Personagem"}}}],"staff":[{"node":{"id":2,"name":{"full":"Criador"}}}],"studios":[{"id":3,"name":"Studio","isMain":true}],"trailer":{"id":"video"}}}""",
        )

        assertEquals(202269, response.data.anilistId)
        assertEquals(1, response.data.characters.single().node.id)
        assertEquals("Personagem", response.data.characters.single().node.name.full)
        assertEquals(2, response.data.staff.single().node.id)
        assertEquals("https://image/logo.png", response.data.logoUrl)
        assertEquals("Studio", response.data.studios.single().name)
    }

    @Test
    fun `episode uses backend artwork thumbnail`() {
        val response = json.decodeFromString<EpisodesResponse>(
            """{"ok":true,"data":[{"id":"episode-1","number":1,"artwork":{"thumbnail":"https://image/1.jpg"}}]}""",
        )

        assertEquals("https://image/1.jpg", response.data.single().imageUrl)
    }
}
