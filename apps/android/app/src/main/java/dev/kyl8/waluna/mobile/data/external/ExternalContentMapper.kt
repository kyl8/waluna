package dev.kyl8.waluna.mobile.data.external

import dev.kyl8.waluna.mobile.domain.model.AnimeArtwork
import dev.kyl8.waluna.mobile.domain.model.AnimeDetailsBundle
import dev.kyl8.waluna.mobile.domain.model.AnimeDto
import dev.kyl8.waluna.mobile.domain.model.AnimeImageSet
import dev.kyl8.waluna.mobile.domain.model.AnimeTitles
import dev.kyl8.waluna.mobile.domain.model.EpisodeDto
import dev.kyl8.waluna.mobile.domain.model.EpisodeTitles
import dev.kyl8.waluna.mobile.domain.model.ExternalSearchItem
import dev.kyl8.waluna.mobile.domain.model.SourceEpisode
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.put

fun ExternalContentSelection.toAnimeBundle(): AnimeDetailsBundle {
    val info = requireNotNull(info) { "Os detalhes externos ainda não foram carregados" }
    val fallback = item.result
    val title = info.text("title") ?: fallback.title
    val poster = info.text("poster") ?: fallback.poster
    val banner = info.text("banner")
    val logo = info.text("logo")
    val description = info.text("description")
    val playableEpisodes = episodes.filterNot(SourceEpisode::isDirectoryEntry)
    val anime = AnimeDto(
        id = JsonPrimitive(fallback.id ?: fallback.url ?: "${item.sourceId}:$title"),
        title = JsonPrimitive(title),
        titles = AnimeTitles(
            display = title,
            romaji = info.text("originalTitle"),
            english = info.text("originalTitle"),
        ),
        coverImage = AnimeImageSet(large = poster),
        bannerImage = banner,
        artwork = AnimeArtwork(poster = poster, coverLarge = poster, banner = banner, logo = logo),
        logo = logo,
        synopsis = description,
        description = description,
        year = info.int("year") ?: fallback.year,
        status = info.text("status"),
        type = info.text("type"),
        format = info.text("type"),
        episodes = info.int("episodesCount") ?: playableEpisodes.size.takeIf { it > 0 },
        duration = info["duration"],
        genres = (info["genres"] as? JsonArray)?.toList().orEmpty(),
    )
    return AnimeDetailsBundle(
        anime = anime,
        episodes = playableEpisodes.map { episode ->
            EpisodeDto(
                id = episode.id,
                uid = episode.id,
                absoluteNumber = episode.number,
                number = episode.number,
                season = episode.season ?: 1,
                seasonNumber = episode.season,
                title = episode.title,
                titles = EpisodeTitles(display = episode.title),
                image = episode.poster.orEmpty(),
                airDate = episode.airDate.orEmpty(),
                isAired = true,
            )
        },
        recommendations = emptyList(),
    )
}

fun ExternalSearchItem.sourceInfoFallback(): JsonObject {
    val raw = result.raw as? JsonObject
    return buildJsonObject {
        raw?.forEach { (key, value) -> put(key, value) }
        put("title", result.title)
        result.id?.let { put("id", it) }
        result.url?.let {
            put("url", it)
            if (raw?.containsKey("path") != true) put("path", it)
        }
        result.poster?.let { put("poster", it) }
        result.year?.let { put("year", it) }
    }
}

fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.contentOrNull?.takeIf(String::isNotBlank)
fun JsonObject.int(key: String): Int? = (this[key] as? JsonPrimitive)?.intOrNull

fun JsonObject.aliases(): List<String> = buildList {
    text("title")?.let(::add)
    text("originalTitle")?.let(::add)
    (this@aliases["searchAliases"] as? JsonArray)?.forEach { value ->
        (value as? JsonPrimitive)?.contentOrNull?.takeIf(String::isNotBlank)?.let(::add)
    }
}.distinct()
