package dev.kyl8.waluna.mobile.ui.home

import dev.kyl8.waluna.mobile.domain.model.AnimeArtwork
import dev.kyl8.waluna.mobile.domain.model.AnimeDateParts
import dev.kyl8.waluna.mobile.domain.model.AnimeDto
import dev.kyl8.waluna.mobile.domain.model.AnimeTitles
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

class HomeHeroSelectionTest {
    private val today = LocalDate.of(2026, 5, 15)

    private fun anime(
        id: Int,
        title: String,
        year: Int = 2026,
        startDate: AnimeDateParts? = AnimeDateParts(year, 4, 5),
        status: String = "RELEASING",
        format: String = "TV",
        country: String? = "JP",
        banner: String? = "https://img.example/backdrop-$id.jpg",
        poster: String = "https://img.example/poster-$id.jpg",
        logo: String? = null,
        score: Double = 8.4,
    ) = AnimeDto(
        id = JsonPrimitive(id),
        title = JsonPrimitive(title),
        titles = AnimeTitles(display = title),
        artwork = AnimeArtwork(coverLarge = poster, poster = poster, banner = banner, logo = logo),
        bannerImage = banner,
        year = year,
        startDate = startDate,
        status = status,
        format = format,
        countryOfOrigin = country,
        score = JsonPrimitive(score),
    )

    @Test
    fun rejectsFutureReleaseEvenWhenTaggedReleasing() {
        val future = anime(
            id = 1,
            title = "Unreleased Show",
            startDate = AnimeDateParts(2026, 7, 10),
            status = "RELEASING",
        )
        assertFalse(isReleasedForMobileHome(future, today))
    }

    @Test
    fun picksMostPopularReleasedSeasonalJapaneseAnimeOver1990MovieChineseAndLowRankHighScore() {
        val oldMovie = anime(
            id = 1,
            title = "Chibi Maruko-chan",
            year = 1990,
            startDate = AnimeDateParts(1990, 12, 15),
            format = "MOVIE",
            score = 9.9,
            logo = "https://img.example/old-logo.png",
        )
        val chineseShow = anime(
            id = 2,
            title = "Donghua Hit",
            country = "CN",
            score = 9.8,
        )
        val noPoster = anime(
            id = 3,
            title = "No Poster Show",
            poster = "",
            score = 9.7,
        )
        val topSeasonalHit = anime(
            id = 4,
            title = "Witch Hat Atelier",
            score = 8.4,
        )
        val lowRankHighScore = anime(
            id = 5,
            title = "Obscure Show",
            score = 9.6,
        )
        val filler = (100..115).map { idx -> anime(id = idx, title = "Seasonal $idx", score = 7.5) }

        val picked = selectFeaturedHero(
            season = listOf(chineseShow, noPoster, topSeasonalHit) + filler + listOf(lowRankHighScore),
            trending = listOf(oldMovie, topSeasonalHit),
            today = today,
        )

        assertEquals(4, picked?.anilistId)
    }

    @Test
    fun deduplicatesByIdAndNormalizedTitle() {
        val hero = anime(id = 10, title = "Frieren: Beyond Journey's End")
        val duplicateTitle = anime(id = 99, title = "Frieren Beyond Journey's End")
        val other = anime(id = 20, title = "Dungeon Meshi")

        val result = deduplicateHomeAnimes(
            items = listOf(hero, duplicateTitle, other, other),
            excluded = listOf(hero),
        )

        assertEquals(listOf(20), result.map { it.anilistId })
        assertTrue(hero.landscapeBackdropUrl != null)
    }

    @Test
    fun cleanHeroArtPrefersTextlessPosterThenFanartNoLogoAndNeverUsesLogoStampedPoster() {
        val withTextlessPoster = AnimeDto(
            id = JsonPrimitive(1),
            title = JsonPrimitive("Show A"),
            artwork = AnimeArtwork(
                poster = "https://img.example/poster-with-logo.jpg",
                posterNoLogo = "https://img.example/poster-clean.jpg",
                fanartNoLogo = "https://img.example/bg-clean.jpg",
            ),
        )
        assertEquals("https://img.example/poster-clean.jpg", withTextlessPoster.cleanHeroArtUrl)
        assertTrue(withTextlessPoster.hasVerticalCleanHeroArt)

        val withCleanBackdropOnly = AnimeDto(
            id = JsonPrimitive(2),
            title = JsonPrimitive("Show B"),
            artwork = AnimeArtwork(
                poster = "https://img.example/poster-with-logo.jpg",
                fanartNoLogo = "https://img.example/bg-clean.jpg",
            ),
        )
        assertEquals("https://img.example/bg-clean.jpg", withCleanBackdropOnly.cleanHeroArtUrl)
        assertFalse(withCleanBackdropOnly.hasVerticalCleanHeroArt)

        val posterOnly = AnimeDto(
            id = JsonPrimitive(3),
            title = JsonPrimitive("Show C"),
            artwork = AnimeArtwork(
                poster = "https://img.example/poster-with-logo.jpg",
            ),
        )
        assertEquals(null, posterOnly.cleanHeroArtUrl)
        assertEquals("https://img.example/poster-with-logo.jpg", posterOnly.heroPosterUrl)
    }
}
