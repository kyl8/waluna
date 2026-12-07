package dev.kyl8.waluna.mobile.data.external

import dev.kyl8.waluna.mobile.domain.model.ExternalSearchItem
import dev.kyl8.waluna.mobile.domain.model.ExternalSearchResult
import dev.kyl8.waluna.mobile.domain.model.SourceEpisode
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Test

class ExternalContentMapperTest {
    @Test
    fun `maps source info and episodes to the shared details model`() {
        val selection = ExternalContentSelection(
            item = ExternalSearchItem("demo", "Demo", ExternalSearchResult(id = "show-1", title = "Fallback")),
            info = buildJsonObject {
                put("title", "Título externo")
                put("poster", "/poster.jpg")
                put("year", 2026)
                put("genres", JsonArray(listOf(JsonPrimitive("Ação"))))
            },
            episodes = listOf(SourceEpisode(id = "ep-1", number = 1.0, title = "Piloto")),
        )

        val bundle = selection.toAnimeBundle()

        assertEquals("Título externo", bundle.anime.displayTitle)
        assertEquals("/poster.jpg", bundle.anime.posterUrl)
        assertEquals(2026, bundle.anime.year)
        assertEquals("Piloto", bundle.episodes.single().title)
    }

    @Test
    fun `keeps release directories out of the details episode model`() {
        val selection = ExternalContentSelection(
            item = ExternalSearchItem("animezey", "AnimeZeY", ExternalSearchResult(id = "show-1", title = "Show")),
            info = buildJsonObject { put("title", "Show") },
            episodes = listOf(
                SourceEpisode(id = "release-a", number = 1.0, title = "Release A", isDirectory = true),
                SourceEpisode(id = "ep-1", number = 1.0, title = "Episódio 1"),
            ),
        )

        val bundle = selection.toAnimeBundle()

        assertEquals(1, bundle.anime.episodes)
        assertEquals(listOf("ep-1"), bundle.episodes.map { it.uid })
    }

    @Test
    fun `source info fallback preserves directory path when getInfo is unavailable`() {
        val item = ExternalSearchItem(
            "animezey",
            "AnimeZeY",
            ExternalSearchResult(
                id = "season-1",
                title = "Temporada 1",
                url = "0:/Animes/Show/",
                raw = buildJsonObject { put("isDirectory", true) },
            ),
        )

        val info = item.sourceInfoFallback()

        assertEquals("Temporada 1", info.getValue("title").jsonPrimitive.content)
        assertEquals("0:/Animes/Show/", info.getValue("path").jsonPrimitive.content)
        assertEquals("true", info.getValue("isDirectory").jsonPrimitive.content)
    }
}
