package dev.kyl8.waluna.mobile.domain.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull

@Serializable
data class AnimeIds(
    val anilist: Int = 0,
    val mal: Int? = null,
)

@Serializable
data class AnimeTitles(
    val display: String = "",
    val romaji: String? = null,
    val english: String? = null,
    val native: String? = null,
    val portuguese: String? = null,
)

@Serializable
data class AnimeImageSet(
    val extraLarge: String? = null,
    val large: String? = null,
    val medium: String? = null,
    val color: String? = null,
)

@Serializable
data class AnimeArtwork(
    val cover: String? = null,
    val coverSmall: String? = null,
    val coverMedium: String? = null,
    val coverLarge: String? = null,
    val banner: String? = null,
    val poster: String? = null,
    val posterNoLogo: String? = null,
    val fanart: String? = null,
    val fanartNoLogo: String? = null,
    val fanartNoLogo2: String? = null,
    val logo: String? = null,
    val color: String? = null,
)

@Serializable
data class AnimePersonName(
    val full: String = "",
    val native: String? = null,
)

@Serializable
data class AnimePerson(
    val id: Int = 0,
    val image: String? = null,
    val name: AnimePersonName = AnimePersonName(),
)

@Serializable
data class AnimePersonCredit(
    val node: AnimePerson = AnimePerson(),
    val role: String = "",
)

@Serializable
data class AnimeStudio(
    val id: Int = 0,
    val name: String = "",
    val isMain: Boolean = false,
)

@Serializable
data class AnimeDateParts(
    val year: Int? = null,
    val month: Int? = null,
    val day: Int? = null,
)

@Serializable
data class AnimeDto(
    val id: JsonElement = JsonPrimitive(0),
    val ids: AnimeIds? = null,
    val title: JsonElement = JsonPrimitive(""),
    val titles: AnimeTitles? = null,
    val coverImage: AnimeImageSet? = null,
    val bannerImage: String? = null,
    val artwork: AnimeArtwork? = null,
    val logo: String? = null,
    val synopsis: String? = null,
    val description: String? = null,
    val score: JsonElement? = null,
    val popularity: Int? = null,
    val year: Int? = null,
    val startDate: AnimeDateParts? = null,
    val season: String? = null,
    val seasonLabel: String? = null,
    val status: String? = null,
    val statusLabel: String? = null,
    val type: String? = null,
    val format: String? = null,
    val formatLabel: String? = null,
    val episodes: Int? = null,
    val duration: JsonElement? = null,
    val genres: List<JsonElement> = emptyList(),
    val countryOfOrigin: String? = null,
    val sourceMaterial: String? = null,
    val siteUrl: String? = null,
    val studios: List<AnimeStudio> = emptyList(),
    val isAdult: Boolean = false,
    val characters: List<AnimePersonCredit> = emptyList(),
    val staff: List<AnimePersonCredit> = emptyList(),
    val relations: JsonElement? = null,
    val trailer: JsonElement? = null,
) {
    val anilistId: Int
        get() = (id as? JsonPrimitive)?.intOrNull ?: ids?.anilist ?: 0

    val malId: Int?
        get() = ids?.mal?.takeIf { it > 0 }

    val displayTitle: String
        get() = titles?.portuguese?.takeIf(String::isNotBlank)
            ?: titles?.display?.takeIf(String::isNotBlank)
            ?: (title as? JsonPrimitive)?.contentOrNull.orEmpty()
                .ifBlank { "Sem título" }

    val posterUrl: String?
        get() = artwork?.poster?.takeIf(String::isNotBlank)
            ?: artwork?.coverLarge?.takeIf(String::isNotBlank)
            ?: artwork?.coverMedium?.takeIf(String::isNotBlank)
            ?: artwork?.cover?.takeIf(String::isNotBlank)
            ?: coverImage?.extraLarge?.takeIf(String::isNotBlank)
            ?: coverImage?.large?.takeIf(String::isNotBlank)
            ?: coverImage?.medium?.takeIf(String::isNotBlank)

    val cleanHeroArtUrl: String?
        get() = artwork?.posterNoLogo?.takeIf(String::isNotBlank)
            ?: artwork?.fanartNoLogo?.takeIf(String::isNotBlank)
            ?: artwork?.fanartNoLogo2?.takeIf(String::isNotBlank)
            ?: artwork?.banner?.takeIf(String::isNotBlank)
            ?: bannerImage?.takeIf(String::isNotBlank)

    val hasVerticalCleanHeroArt: Boolean
        get() = !artwork?.posterNoLogo.isNullOrBlank()

    val heroPosterUrl: String?
        get() = cleanHeroArtUrl ?: posterUrl

    val landscapeBackdropUrl: String?
        get() {
            val poster = posterUrl
            return listOf(
                artwork?.fanartNoLogo,
                artwork?.fanartNoLogo2,
                artwork?.fanart,
                artwork?.banner,
                bannerImage,
            ).firstOrNull { !it.isNullOrBlank() && it != poster }
        }

    val backdropUrl: String?
        get() = landscapeBackdropUrl ?: posterUrl

    val logoUrl: String?
        get() = artwork?.logo?.takeIf(String::isNotBlank) ?: logo?.takeIf(String::isNotBlank)

    val genreNames: List<String>
        get() = genres.mapNotNull { (it as? JsonPrimitive)?.contentOrNull?.takeIf(String::isNotBlank) }

    val durationMinutes: Int?
        get() = (duration as? JsonPrimitive)?.intOrNull
}

@Serializable
data class AnimeListResponse(
    val ok: Boolean = false,
    val data: List<AnimeDto> = emptyList(),
    val page: Int? = null,
    val perPage: Int? = null,
    val count: Int? = null,
    val total: Int? = null,
)

@Serializable
data class ContentSettings(
    val hideAdultContent: Boolean = true,
    val preferredAudio: String = "sub",
    val enableStreaming: Boolean = false,
)

@Serializable
data class PlaybackSettings(
    val autoplay: Boolean = true,
    val trailerPreviews: Boolean = true,
)

@Serializable
data class CosmeticsSettings(
    val enableProfileCosmetics: Boolean = true,
    val animateCosmeticsOnHoverOnly: Boolean = false,
)

@Serializable
data class OstSettings(
    val enableOstPlayer: Boolean = true,
    val ostCacheMaxMb: Int = 500,
)

@Serializable
data class WalunaSettings(
    val content: ContentSettings = ContentSettings(),
    val playback: PlaybackSettings = PlaybackSettings(),
    val cosmetics: CosmeticsSettings = CosmeticsSettings(),
    val ost: OstSettings = OstSettings(),
)

@Serializable
data class SettingsPatchRequest(
    val settings: SettingsPatch,
)

@Serializable
data class SettingsPatch(
    val content: ContentSettingsPatch? = null,
    val playback: PlaybackSettingsPatch? = null,
    val cosmetics: CosmeticsSettingsPatch? = null,
    val ost: OstSettingsPatch? = null,
)

@Serializable
data class OstSettingsPatch(
    val enableOstPlayer: Boolean? = null,
    val ostCacheMaxMb: Int? = null,
)

@Serializable
data class OstTrackDto(
    val kid: String = "",
    val title: String = "",
    val singers: List<String> = emptyList(),
    val artistDisplay: String = "",
    val songType: String = "IN",
    val songOrder: Int? = null,
    val badge: String = "IN",
    val durationSec: Int = 0,
    val mediafile: String = "",
    val hardsubFile: String? = null,
    val hasVideo: Boolean = false,
    val mediaIsVideo: Boolean = false,
    val previewUrl: String? = null,
    val version: String? = null,
    val cached: Boolean = false,
    val streamUrl: String = "",
)

@Serializable
data class OstAnimeDataDto(
    val animeId: Int = 0,
    val source: String = "kara.moe",
    val enabled: Boolean = true,
    val stale: Boolean = false,
    val openings: List<OstTrackDto> = emptyList(),
    val endings: List<OstTrackDto> = emptyList(),
    val inserts: List<OstTrackDto> = emptyList(),
    val totalTracks: Int = 0,
) {
    val allTracks: List<OstTrackDto>
        get() = openings + endings + inserts
}

@Serializable
data class OstCacheStatsDto(
    val totalBytes: Long = 0,
    val trackCount: Long = 0,
    val maxMb: Long = 500,
)

@Serializable
data class OstClearCacheDto(
    val removedTracks: Long = 0,
    val freedBytes: Long = 0,
)

@Serializable
data class CosmeticsSettingsPatch(
    val enableProfileCosmetics: Boolean? = null,
    val animateCosmeticsOnHoverOnly: Boolean? = null,
)

@Serializable
data class ContentSettingsPatch(
    val hideAdultContent: Boolean? = null,
    val preferredAudio: String? = null,
    val enableStreaming: Boolean? = null,
)

@Serializable
data class PlaybackSettingsPatch(
    val autoplay: Boolean? = null,
)

@Serializable
data class AnimeDetailsResponse(
    val ok: Boolean = false,
    val data: AnimeDto,
)

@Serializable
data class EpisodeTitles(
    val display: String = "",
    val english: String? = null,
    val portuguese: String? = null,
    val native: String? = null,
)

@Serializable
data class EpisodeArtwork(
    val thumbnail: String? = null,
)

@Serializable
data class EpisodeDto(
    val id: String? = null,
    val uid: String = "",
    val absoluteNumber: Double = 0.0,
    val number: Double = 0.0,
    val season: Int = 1,
    val seasonNumber: Int? = null,
    val title: String = "",
    val titles: EpisodeTitles? = null,
    val image: String? = null,
    val artwork: EpisodeArtwork? = null,
    val overview: String = "",
    val synopsis: String? = null,
    val airDate: String = "",
    val runtime: Int = 0,
    @SerialName("aired") val isAired: Boolean = false,
) {
    val imageUrl: String?
        get() = image?.takeIf(String::isNotBlank) ?: artwork?.thumbnail?.takeIf(String::isNotBlank)
}

@Serializable
data class EpisodesResponse(
    val ok: Boolean = false,
    val data: List<EpisodeDto> = emptyList(),
    val count: Int? = null,
    val episodeCount: Int? = null,
)

@Serializable
data class AiringRelease(
    val id: String,
    val animeId: Int,
    val title: AnimeTitles = AnimeTitles(),
    val displayTitle: String = "",
    val episode: Int,
    val airingAt: Long,
    val timeUntilAiring: Long = 0,
    val format: String? = null,
    val season: String? = null,
    val seasonYear: Int? = null,
    val episodes: Int? = null,
    val duration: Int? = null,
    val genres: List<String> = emptyList(),
    val coverImage: AnimeImageSet? = null,
    val bannerImage: String? = null,
)

@Serializable
data class AiringPageInfo(
    val total: Int? = null,
    val currentPage: Int? = null,
    val hasNextPage: Boolean? = null,
    val perPage: Int? = null,
)

@Serializable
data class AiringCalendarResponse(
    val ok: Boolean = false,
    val season: String = "",
    val year: Int = 0,
    val timezone: String = "",
    val pageInfo: AiringPageInfo? = null,
    val data: List<AiringRelease> = emptyList(),
)

@Serializable
data class LibraryProgress(
    val watchedEpisodes: List<Double> = emptyList(),
    val currentEpisode: Double? = null,
    val episodeTitle: String? = null,
    val sourceEpisode: String? = null,
    val currentTime: Double? = null,
    val duration: Double? = null,
    val completed: Boolean = false,
    val started: Boolean = false,
)

@Serializable
data class LibraryAnime(
    val anilistId: Int,
    val title: String,
    val poster: String,
    val banner: String? = null,
    val totalEpisodes: Int? = null,
    val sourceId: String? = null,
    val progress: LibraryProgress = LibraryProgress(),
    val episodesWatched: Int? = null,
    val currentEpisode: Double? = null,
    val score: Double? = null,
    val rewatchCount: Int? = null,
    val notes: String? = null,
    val startedAt: Long? = null,
    val completedAt: Long? = null,
    val status: String = "watching",
    val favorite: Boolean = false,
    val updatedAt: Long = 0,
    val createdAt: Long = 0,
)

@Serializable
data class LibraryHistoryEntry(
    val id: String,
    val anilistId: Int,
    val title: String,
    val poster: String,
    val banner: String? = null,
    val episodeNumber: Double,
    val episodeTitle: String? = null,
    val currentTime: Double = 0.0,
    val duration: Double = 0.0,
    val progressPercent: Double = 0.0,
    val sourceId: String? = null,
    val watchedAt: Long = 0,
)

@Serializable
data class LibraryState(
    val version: Int = 1,
    val activeProfileId: String = "",
    val anime: List<LibraryAnime> = emptyList(),
    val history: List<LibraryHistoryEntry> = emptyList(),
)

@Serializable
data class UserProfilePreferences(
    val language: String = "pt-BR",
    val subtitleLanguage: String? = null,
    val audioLanguage: String? = null,
    val autoplay: Boolean = true,
    val skipIntro: Boolean = false,
    val matureContent: Boolean = false,
)

@Serializable
data class ProfileCosmetics(
    val avatarFrame: String? = null,
    val nameStyle: String? = null,
    val nameFont: String? = null,
    val titleStyle: String? = null,
    val titleFont: String? = null,
    val bannerEffect: String? = null,
    val selectedTitle: String? = null,
    val customTitle: String? = null,
    val customTitleColor: String? = null,
    val customTitleColorEnd: String? = null,
    val customTitleAnimated: Boolean = false,
    val customBadgeLabel: String? = null,
    val customBadgeColor: String? = null,
    val customBadgeColorEnd: String? = null,
    val customNameColor: String? = null,
    val customNameColorEnd: String? = null,
    val customNameAnimated: Boolean = false,
    val customFrameColor: String? = null,
    val customFrameColorEnd: String? = null,
    val customFrameStyle: String? = null,
)

@Serializable
data class AvatarDecorationDto(
    val id: String = "",
    val name: String = "",
    val packId: String? = null,
    val url: String = "",
    val staticUrl: String? = null,
    val scale: Float = 1.2f,
    val animated: Boolean = false,
    val isCustom: Boolean = false,
    val remoteUrl: String? = null,
)

@Serializable
data class NameplateDto(
    val id: String = "",
    val name: String = "",
    val packId: String? = null,
    val url: String = "",
    val staticUrl: String? = null,
    val paletteColor: String? = null,
    val animated: Boolean = false,
    val isCustom: Boolean = false,
    val isVideo: Boolean = false,
    val remoteUrl: String? = null,
)

@Serializable
data class NameStyleOutlineDto(
    val enabled: Boolean = false,
    val color: String = "#141418",
    val width: Float = 2.0f,
)

@Serializable
data class NameStyleDto(
    val effect: String = "none",
    val colors: List<String> = emptyList(),
    val outline: NameStyleOutlineDto? = null,
    val font: String = "default",
    val glowIntensity: Float = 1.0f,
    val speed: Float = 1.0f,
    val presetId: String? = null,
)

@Serializable
data class NameStyleMutationResponseDto(
    val ok: Boolean = true,
    val nameStyle: NameStyleDto? = null,
)

@Serializable
data class CosmeticFontInfoDto(
    val id: String = "",
    val name: String = "",
    val family: String = "",
    val category: String = "discord",
    val isCustom: Boolean = false,
    val url: String? = null,
    val format: String? = null,
)

@Serializable
data class CosmeticPackCreditDto(
    val name: String = "",
    val url: String? = null,
    val note: String? = null,
)

@Serializable
data class ProfileEffectLayerDto(
    val url: String = "",
    val zOrder: Int = 1,
    val startMs: Int = 0,
    val durationMs: Int = 3000,
    val loop: Boolean = false,
    val loopDelayMs: Int = 0,
    val position: String? = null,
)

@Serializable
data class ProfileEffectDto(
    val id: String = "",
    val name: String = "",
    val packId: String? = null,
    val staticUrl: String? = null,
    val reducedMotionUrl: String? = null,
    val layers: List<ProfileEffectLayerDto> = emptyList(),
    val animated: Boolean = false,
    val isCustom: Boolean = false,
)

@Serializable
data class CosmeticPackSummaryDto(
    val id: String = "",
    val name: String = "",
    val version: String = "1.0.0",
    val sourceUrl: String = "",
    val etag: String? = null,
    val enabled: Boolean = true,
    val lastSyncedAt: Long? = null,
    val itemCount: Int = 0,
    val credits: List<CosmeticPackCreditDto> = emptyList(),
)

@Serializable
data class CosmeticPackItemDto(
    val id: String = "",
    val type: String = "decoration",
    val packId: String = "",
    val packName: String = "",
    val name: String = "",
    val category: String = "general",
    val source: String = "",
    val animated: Boolean = false,
    val isVideo: Boolean = false,
    val url: String = "",
    val staticUrl: String? = null,
    val reducedMotionUrl: String? = null,
    val layers: List<ProfileEffectLayerDto> = emptyList(),
    val scale: Float = 1.2f,
    val paletteColor: String? = null,
    val sha256: String? = null,
    val cached: Boolean = false,
)

@Serializable
data class CosmeticsPacksResponseDto(
    val ok: Boolean = false,
    val enabled: Boolean = true,
    val animateOnHoverOnly: Boolean = false,
    val packs: List<CosmeticPackSummaryDto> = emptyList(),
    val items: List<CosmeticPackItemDto> = emptyList(),
    val error: String? = null,
)

@Serializable
data class CosmeticPackRefreshResponseDto(
    val ok: Boolean = false,
    val notModified: Boolean = false,
    val data: CosmeticPackSummaryDto? = null,
    val error: String? = null,
)

@Serializable
data class CosmeticPackDeleteResponseDto(
    val ok: Boolean = false,
    val deleted: Boolean = false,
    val prunedAssets: Int = 0,
    val error: String? = null,
)

@Serializable
data class DecorationMutationResponseDto(
    val ok: Boolean = false,
    val data: AvatarDecorationDto? = null,
    val error: String? = null,
)

@Serializable
data class NameplateMutationResponseDto(
    val ok: Boolean = false,
    val data: NameplateDto? = null,
    val error: String? = null,
)

@Serializable
data class ProfileEffectMutationResponseDto(
    val ok: Boolean = false,
    val data: ProfileEffectDto? = null,
    val error: String? = null,
)

@Serializable
data class ProfileThemeDto(
    val enabled: Boolean = false,
    val primaryColor: String = "#7f1d1d",
    val accentColor: String = "#1e3a8a",
    val intensity: Float = 0.85f,
    val presetId: String? = null,
)

@Serializable
data class ProfileThemeMutationResponseDto(
    val ok: Boolean = false,
    val profileId: String = "",
    val profileTheme: ProfileThemeDto? = null,
    val error: String? = null,
)

@Serializable
data class UserProfile(
    val id: String,
    val name: String,
    val avatar: String? = null,
    val accentColor: String? = null,
    val bio: String? = null,
    val banner: String? = null,
    val hasPin: Boolean = false,
    val topFavorites: List<String> = emptyList(),
    val pinnedBadges: List<String> = emptyList(),
    val cosmetics: ProfileCosmetics? = null,
    val avatarDecoration: AvatarDecorationDto? = null,
    val nameplate: NameplateDto? = null,
    val profileEffect: ProfileEffectDto? = null,
    val profileTheme: ProfileThemeDto? = null,
    val nameStyle: NameStyleDto? = null,
    val createdAt: Long = 0,
    val updatedAt: Long = 0,
    val preferences: UserProfilePreferences = UserProfilePreferences(),
)

@Serializable
data class ProfilesResponse(
    val ok: Boolean = false,
    val activeProfileId: String = "",
    val isFirstEntry: Boolean = false,
    val data: List<UserProfile> = emptyList(),
)

@Serializable
data class ProfileAvatar(
    val id: String,
    val name: String,
    val accent: String = "#27272a",
)

@Serializable
data class ProfileAvatarGroup(
    val title: String,
    val avatars: List<ProfileAvatar> = emptyList(),
    val sourcePlugin: String? = null,
)

@Serializable
data class ProfileAvatarGroupsResponse(
    val ok: Boolean = false,
    val count: Int = 0,
    val data: List<ProfileAvatarGroup> = emptyList(),
)

@Serializable
data class ProfileMutationRequest(
    val name: String? = null,
    val avatar: String? = null,
    val accentColor: String? = null,
    val bio: String? = null,
    val banner: String? = null,
    val cosmetics: ProfileCosmetics? = null,
)

@Serializable
data class ApiEnvelope<T>(
    val ok: Boolean = false,
    val data: T,
    val error: String? = null,
)

data class HomeFeed(
    val trending: List<AnimeDto>,
    val season: List<AnimeDto> = emptyList(),
    val airing: List<AiringRelease>,
    val continueWatching: List<LibraryAnime>,
)

data class AnimeDiscoveryFilter(
    val query: String? = null,
    val genre: String? = null,
    val status: String? = null,
    val format: String? = null,
    val sort: String = "POPULARITY_DESC",
    val year: Int? = null,
    val season: String? = null,
    val country: String? = null,
    val sourceMaterial: String? = null,
    val episodesMin: Int? = null,
    val episodesMax: Int? = null,
    val durationMin: Int? = null,
    val durationMax: Int? = null,
)

data class AnimeDetailsBundle(
    val anime: AnimeDto,
    val episodes: List<EpisodeDto>,
    val recommendations: List<AnimeDto>,
    val libraryItem: LibraryAnime? = null,
)

enum class AiringSeason { WINTER, SPRING, SUMMER, FALL }

data class SeasonSelection(val season: AiringSeason, val year: Int)

fun currentSeasonSelection(date: java.time.LocalDate = java.time.LocalDate.now()): SeasonSelection {
    val season = when (date.monthValue) {
        in 1..3 -> AiringSeason.WINTER
        in 4..6 -> AiringSeason.SPRING
        in 7..9 -> AiringSeason.SUMMER
        else -> AiringSeason.FALL
    }
    return SeasonSelection(season, date.year)
}
