package dev.kyl8.waluna.mobile.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class EpisodeSkipsFetcherTest {
    @Test
    fun parseAniSkipResponse_extractsOpeningAndEndingWithinDurationTolerance() {
        val body = """
            {
              "found": true,
              "results": [
                {
                  "skipType": "op",
                  "episodeLength": 1440.0,
                  "interval": { "startTime": 85.0, "endTime": 175.0 }
                },
                {
                  "skipType": "ed",
                  "episodeLength": 1440.0,
                  "interval": { "startTime": 1320.0, "endTime": 1410.0 }
                }
              ]
            }
        """.trimIndent()

        val skips = parseAniSkipResponse(body, durationSec = 1438.0, requireNonZeroLength = false)
        assertEquals(2, skips.size)
        assertEquals(SkipSegment("op", "Pular abertura", 85_000L, 175_000L), skips[0])
        assertEquals(SkipSegment("ed", "Pular encerramento", 1_320_000L, 1_410_000L), skips[1])
    }

    @Test
    fun parseAnimeSkipResponse_fillsOpeningAndEndingFromMatchingEpisode() {
        val body = """
            {
              "data": {
                "findShowsByExternalId": [
                  {
                    "episodes": [
                      {
                        "number": "2",
                        "baseDuration": 1440.0,
                        "timestamps": [
                          { "at": 0.0, "type": { "name": "Canon" } },
                          { "at": 60.0, "type": { "name": "Intro" } },
                          { "at": 150.0, "type": { "name": "Canon" } },
                          { "at": 1350.0, "type": { "name": "Credits" } }
                        ]
                      }
                    ]
                  }
                ]
              }
            }
        """.trimIndent()

        val skips = parseAnimeSkipResponse(body, episode = 2, durationSec = 1440.0)
        assertEquals(2, skips.size)
        assertEquals(SkipSegment("op", "Pular abertura", 60_000L, 150_000L), skips[0])
        assertEquals(SkipSegment("ed", "Pular encerramento", 1_350_000L, 1_440_000L), skips[1])
    }

    @Test
    fun mergeSkipSegments_prefersRemotePerKindAndFillsGapsFromChapters() {
        val remote = listOf(SkipSegment("op", "Pular abertura", 80_000L, 170_000L))
        val chapters = listOf(
            SkipSegment("op", "Pular abertura", 75_000L, 165_000L),
            SkipSegment("ed", "Pular encerramento", 1_320_000L, 1_410_000L),
        )

        val merged = mergeSkipSegments(remote, chapters)
        assertEquals(2, merged.size)
        assertEquals(80_000L, merged.first { it.kind == "op" }.startMs)
        assertEquals(1_320_000L, merged.first { it.kind == "ed" }.startMs)
    }

    @Test
    fun resolveEpisodeNumber_readsListedEpisodeOrFallsBackToTitle() {
        val listed = NativePlayerOpenPayload(
            playbackId = "p1",
            streamPath = "/stream?id=abc&file=0",
            title = "Mushishi",
            episodes = listOf(NativeEpisode(id = "e2", number = 2.0, title = "A luz da pálpebra")),
            currentEpisodeIndex = 0,
        )
        assertEquals(2, resolveEpisodeNumber(listed))

        val fromTitle = NativePlayerOpenPayload(
            playbackId = "p2",
            streamPath = "/stream?id=abc&file=0",
            title = "Mushishi",
            episodeTitle = "Episódio 05 - O Pântano Viajante",
        )
        assertEquals(5, resolveEpisodeNumber(fromTitle))

        val unknown = NativePlayerOpenPayload(
            playbackId = "p3",
            streamPath = "/stream?id=abc&file=0",
            title = "Mushishi",
            episodeTitle = "Especial",
        )
        assertNull(resolveEpisodeNumber(unknown))
    }
}
