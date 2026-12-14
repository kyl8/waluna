package dev.kyl8.waluna.mobile.player

import dev.kyl8.waluna.mobile.domain.model.SourceStream
import dev.kyl8.waluna.mobile.domain.model.SourceStreamsResponse
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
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

    @Test
    fun parseAnimeSkipResponse_picksClosestDurationWhenMultipleEntriesExist() {
        val body = """
            {
              "data": {
                "findShowsByExternalId": [
                  {
                    "episodes": [
                      {
                        "number": "1",
                        "baseDuration": 1412.0,
                        "timestamps": [
                          { "at": 20.0, "type": { "name": "Intro" } },
                          { "at": 110.0, "type": { "name": "Canon" } }
                        ]
                      },
                      {
                        "number": "1",
                        "baseDuration": 1421.0,
                        "timestamps": [
                          { "at": 85.0, "type": { "name": "Intro" } },
                          { "at": 175.0, "type": { "name": "Canon" } }
                        ]
                      }
                    ]
                  }
                ]
              }
            }
        """.trimIndent()

        val skips = parseAnimeSkipResponse(body, episode = 1, durationSec = 1420.0)
        assertEquals(listOf(SkipSegment("op", "Pular abertura", 85_000L, 175_000L)), skips)
    }

    @Test
    fun buildNativeQualityOptions_and_extractSourceSkips_workForMultiStreamSources() {
        val raw = Json.parseToJsonElement("""{"chapters":[{"start":90,"end":180,"title":"Opening"}]}""")
        val response = SourceStreamsResponse(
            ok = true,
            url = "http://127.0.0.1:8080/sources/onlinecc/proxy/1/720.mp4",
            streams = listOf(
                SourceStream(
                    url = "http://127.0.0.1:8080/sources/onlinecc/proxy/1/360.mp4",
                    quality = "360p",
                    streamType = "direct",
                ),
                SourceStream(
                    url = "http://127.0.0.1:8080/sources/onlinecc/proxy/1/720.mp4",
                    quality = "720p",
                    streamType = "direct",
                    raw = raw as kotlinx.serialization.json.JsonObject,
                ),
            ),
            qualities = mapOf(
                "360p" to "http://127.0.0.1:8080/sources/onlinecc/proxy/1/360.mp4",
                "720p" to "http://127.0.0.1:8080/sources/onlinecc/proxy/1/720.mp4",
            ),
        )
        val (options, selected) = runBlocking {
            buildNativeQualityOptions(response) { url ->
                url.removePrefix("http://127.0.0.1:8080")
            }
        }
        assertEquals("720p", selected)
        assertEquals(listOf("720p", "360p"), options.map { it.label })
        assertEquals(
            listOf(NativeSkipSegment("op", "Pular abertura", 90_000L, 180_000L)),
            extractSourceSkips(response.streams),
        )
    }
}
