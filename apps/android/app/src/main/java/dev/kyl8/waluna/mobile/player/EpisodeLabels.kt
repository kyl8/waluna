package dev.kyl8.waluna.mobile.player

import dev.kyl8.waluna.mobile.domain.model.EpisodeDto
import java.text.Normalizer

internal fun formatEpisodeNumber(value: Double): String =
    if (value % 1.0 == 0.0) value.toInt().toString() else value.toString()

internal fun isGenericEpisodeTitle(raw: String?, numberDisplay: String): Boolean {
    val trimmed = raw?.trim().orEmpty()
    if (trimmed.isEmpty()) return true
    if (trimmed.matches(Regex("""^\d+(?:\.\d+)?$"""))) return true

    val normalizedTitle = normalizeLabel(trimmed)
    val normalizedNumber = normalizeLabel(numberDisplay)
    if (normalizedTitle.isEmpty() || normalizedTitle == normalizedNumber) return true

    val escapedNumber = Regex.escape(normalizedNumber)
    return Regex("""^(?:ep\.?|episode|episodio)[\W_]*0*$escapedNumber$""").matches(normalizedTitle)
}

internal fun looksLikeReleaseFileName(raw: String?): Boolean {
    val trimmed = raw?.trim().orEmpty()
    if (trimmed.isEmpty()) return false
    if (VIDEO_EXT_REGEX.containsMatchIn(trimmed)) return true
    if (LEADING_GROUP_TAG_REGEX.containsMatchIn(trimmed)) return true
    if (RELEASE_TECH_TAG_REGEX.containsMatchIn(trimmed)) return true
    return false
}

internal fun meaningfulEpisodeTitle(numberDisplay: String, vararg candidates: String?): String? =
    candidates
        .asSequence()
        .mapNotNull { it?.trim()?.takeIf(String::isNotEmpty) }
        .firstOrNull { !isGenericEpisodeTitle(it, numberDisplay) }

internal fun resolveEpisodeTitle(
    metadata: EpisodeDto?,
    episodeNumber: Double,
    sourceFallback: String? = null,
): String? {
    val number = formatEpisodeNumber(episodeNumber)
    val cleanSource = sourceFallback
        ?.trim()
        ?.takeIf { it.isNotEmpty() && !looksLikeReleaseFileName(it) }
    return meaningfulEpisodeTitle(
        number,
        metadata?.titles?.portuguese,
        metadata?.titles?.english,
        metadata?.titles?.display,
        metadata?.title,
        cleanSource,
    )
}

internal fun formatPlayerEpisodeSubtitle(
    episode: NativeEpisode?,
    index: Int,
    fallbackTitle: String,
): String {
    val number = episode?.numberDisplay?.takeIf(String::isNotBlank)
        ?: episode?.number?.let(::formatEpisodeNumber)
        ?: (index + 1).toString()
    val realTitle = meaningfulEpisodeTitle(number, episode?.title, fallbackTitle)
    return listOfNotNull("Episódio $number", realTitle)
        .joinToString("  •  ")
}

private fun normalizeLabel(value: String): String =
    Normalizer.normalize(value, Normalizer.Form.NFD)
        .replace(Regex("""[\u0300-\u036f]"""), "")
        .lowercase()
        .replace(Regex("""\s+"""), " ")
        .trim()

private val VIDEO_EXT_REGEX = Regex("""\.(?:mkv|mp4|avi|mov|webm|m4v|flv|wmv|ts)$""", RegexOption.IGNORE_CASE)
private val LEADING_GROUP_TAG_REGEX = Regex("""^\[[^\]]{2,40}]\s+""")
private val RELEASE_TECH_TAG_REGEX = Regex(
    """(?:\b(?:1920x1080|1280x720|3840x2160|2160p|1080p|720p|480p|x264|x265|h\.?264|h\.?265|hevc|av1|flac|aac|opus|ac3|dts|bluray|blu-ray|bdrip|webrip|web-dl|remux|10bit|dual[\s._-]?audio)\b|\[(?:bd|web|tv|dvd)[^\]]*\])""",
    RegexOption.IGNORE_CASE,
)
