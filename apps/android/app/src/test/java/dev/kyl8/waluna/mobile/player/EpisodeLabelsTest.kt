package dev.kyl8.waluna.mobile.player

import dev.kyl8.waluna.mobile.domain.model.EpisodeDto
import dev.kyl8.waluna.mobile.domain.model.EpisodeTitles
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class EpisodeLabelsTest {
    @Test
    fun detectsGenericEpisodeTitlesIncludingDiacriticsAndZeroPadding() {
        assertTrue(isGenericEpisodeTitle("Episódio 1", "1"))
        assertTrue(isGenericEpisodeTitle("Episodio 01", "1"))
        assertTrue(isGenericEpisodeTitle("Episode 1", "1"))
        assertTrue(isGenericEpisodeTitle("Ep. 01", "1"))
        assertTrue(isGenericEpisodeTitle("1", "1"))
        assertTrue(isGenericEpisodeTitle("  ", "1"))
        assertFalse(isGenericEpisodeTitle("First Words", "1"))
        assertFalse(isGenericEpisodeTitle("Episódio 1 - O Começo", "1"))
    }

    @Test
    fun detectsReleaseFilenamesAndRejectsThemAsEpisodeTitles() {
        assertTrue(looksLikeReleaseFileName("[107room CR] Durarara!! 01 [BD 1920x1080 x264 FLAC]"))
        assertTrue(looksLikeReleaseFileName("Durarara!! - 01.mkv"))
        assertTrue(looksLikeReleaseFileName("Anime.S01E01.1080p.WEB-DL.x264.AAC"))
        assertFalse(looksLikeReleaseFileName("First Words"))
        assertFalse(looksLikeReleaseFileName("Exit 1st"))
    }

    @Test
    fun fallsBackToEnglishWhenPortugueseIsGenericPlaceholder() {
        val metadata = EpisodeDto(
            number = 1.0,
            titles = EpisodeTitles(
                display = "Episódio 1",
                portuguese = "Episódio 1",
                english = "First Words",
            ),
        )
        assertEquals(
            "First Words",
            resolveEpisodeTitle(
                metadata = metadata,
                episodeNumber = 1.0,
                sourceFallback = "[107room CR] Durarara!! 01 [BD 1920x1080 x264 FLAC]",
            ),
        )
    }

    @Test
    fun ignoresReleaseFilenameWhenNoMetadataTitleExists() {
        assertNull(
            resolveEpisodeTitle(
                metadata = EpisodeDto(
                    number = 1.0,
                    titles = EpisodeTitles(display = "Episódio 1", portuguese = "Episódio 1"),
                ),
                episodeNumber = 1.0,
                sourceFallback = "[107room CR] Durarara!! 01 [BD 1920x1080 x264 FLAC]",
            ),
        )
    }

    @Test
    fun prefersRealPortugueseOverEnglishWhenAvailable() {
        val metadata = EpisodeDto(
            number = 1.0,
            titles = EpisodeTitles(
                display = "Primeiras Palavras",
                portuguese = "Primeiras Palavras",
                english = "First Words",
            ),
        )
        assertEquals("Primeiras Palavras", resolveEpisodeTitle(metadata, 1.0))
    }

    @Test
    fun returnsFirstMeaningfulCandidateOrNull() {
        assertNull(meaningfulEpisodeTitle("1", "Episódio 1", "Episode 01", "1"))
        assertEquals(
            "First Words",
            meaningfulEpisodeTitle("1", "Episódio 1", "First Words"),
        )
    }

    @Test
    fun playerSubtitleNeverDuplicatesGenericEpisodeLabel() {
        val episode = NativeEpisode(
            id = "ep-1",
            number = 1.0,
            numberDisplay = "1",
            title = "Episódio 1",
            duration = "25m",
        )
        assertEquals(
            "Episódio 1",
            formatPlayerEpisodeSubtitle(episode, index = 0, fallbackTitle = "Episódio 1"),
        )
    }

    @Test
    fun playerSubtitleIncludesRealTitleWithoutDuration() {
        val episode = NativeEpisode(
            id = "ep-1",
            number = 1.0,
            numberDisplay = "1",
            title = "First Words",
            duration = "25m",
        )
        assertEquals(
            "Episódio 1  •  First Words",
            formatPlayerEpisodeSubtitle(episode, index = 0, fallbackTitle = "Episódio 1"),
        )
    }

    @Test
    fun formatsFractionalAndIntegerEpisodeNumbers() {
        assertEquals("12", formatEpisodeNumber(12.0))
        assertEquals("12.5", formatEpisodeNumber(12.5))
    }
}
