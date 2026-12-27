package dev.kyl8.waluna.mobile.domain.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// --- Anime Entity Details (Character / Staff / Studio / Relations) ---

@Serializable
data class CharacterVoiceActorDto(
    val id: Int = 0,
    val name: String = "",
    val nativeName: String? = null,
    val image: String? = null,
    val language: String? = null,
)

@Serializable
data class CharacterMentionRefDto(
    val id: Int = 0,
    val name: String = "",
    val nativeName: String? = null,
    val image: String? = null,
)

@Serializable
data class CharacterAppearanceRefDto(
    val id: Int = 0,
    val title: String = "",
    val cover: String? = null,
    val year: Int? = null,
    val role: String? = null,
)

@Serializable
data class CharacterDetailDto(
    val id: Int = 0,
    val name: String = "",
    val nativeName: String? = null,
    val alternativeNames: List<String> = emptyList(),
    val image: String? = null,
    val description: String? = null,
    val gender: String? = null,
    val age: String? = null,
    val bloodType: String? = null,
    val birthday: String? = null,
    val favourites: Int? = null,
    val siteUrl: String? = null,
    val role: String? = null,
    val voiceActor: CharacterVoiceActorDto? = null,
    val relatedCharacters: List<CharacterMentionRefDto> = emptyList(),
    val appearances: List<CharacterAppearanceRefDto> = emptyList(),
)

@Serializable
data class StaffWorkRefDto(
    val id: Int = 0,
    val title: String = "",
    val cover: String? = null,
    val role: String? = null,
    val year: Int? = null,
)

@Serializable
data class StaffVoicedCharacterRefDto(
    val id: Int = 0,
    val name: String = "",
    val nativeName: String? = null,
    val image: String? = null,
    val role: String? = null,
    val animeId: Int? = null,
    val animeTitle: String? = null,
    val animeCover: String? = null,
    val year: Int? = null,
)

@Serializable
data class StaffDetailDto(
    val id: Int = 0,
    val name: String = "",
    val nativeName: String? = null,
    val image: String? = null,
    val description: String? = null,
    val language: String? = null,
    val gender: String? = null,
    val age: Int? = null,
    val birthday: String? = null,
    val homeTown: String? = null,
    val occupations: List<String> = emptyList(),
    val favourites: Int? = null,
    val siteUrl: String? = null,
    val works: List<StaffWorkRefDto> = emptyList(),
    val voicedCharacters: List<StaffVoicedCharacterRefDto> = emptyList(),
)

@Serializable
data class StudioWorkRefDto(
    val id: Int = 0,
    val title: String = "",
    val cover: String? = null,
    val year: Int? = null,
    val format: String? = null,
)

@Serializable
data class StudioDetailDto(
    val id: Int = 0,
    val name: String = "",
    val isAnimationStudio: Boolean = false,
    val favourites: Int? = null,
    val siteUrl: String? = null,
    val works: List<StudioWorkRefDto> = emptyList(),
)

@Serializable
data class AnimePreviewRefDto(
    val id: Int = 0,
    val title: String = "",
    val cover: String? = null,
    val year: Int? = null,
    val format: String? = null,
    val episodes: Int? = null,
    val score: Double? = null,
)

data class AnimeRelationItem(
    val id: Int,
    val title: String,
    val poster: String?,
    val relationType: String,
    val mediaType: String,
    val format: String?,
    val siteUrl: String?,
)

// --- Profile Stats, Banners & AniList Bidirectional Sync ---

@Serializable
data class ProfileGenreCountDto(
    val genre: String = "",
    val count: Int = 0,
)

@Serializable
data class ProfileScoreBucketDto(
    val score: Int = 0,
    val count: Int = 0,
)

@Serializable
data class ProfileBadgeDto(
    val id: String = "",
    val name: String = "",
    val description: String = "",
    val rarity: String? = null,
    val animeRef: String? = null,
    val unlocked: Boolean = false,
    val progress: Int = 0,
    val target: Int = 1,
)

@Serializable
data class ProfileHeatmapDayDto(
    val date: String = "",
    val count: Int = 0,
)

@Serializable
data class ProfileStatsDto(
    val profileId: String = "",
    val totalWatchMinutes: Int = 0,
    val episodesWatched: Int = 0,
    val completedAnimeCount: Int = 0,
    val totalAnimeCount: Int = 0,
    val meanScore: Double = 0.0,
    val currentStreakDays: Int = 0,
    val longestStreakDays: Int = 0,
    val scoreDistribution: List<ProfileScoreBucketDto> = emptyList(),
    val topGenres: List<ProfileGenreCountDto> = emptyList(),
    val heatmap: List<ProfileHeatmapDayDto> = emptyList(),
    val badges: List<ProfileBadgeDto> = emptyList(),
)

@Serializable
data class ProfileBannerDto(
    val id: String = "",
    val name: String = "",
)

@Serializable
data class ProfileBannerGroupDto(
    val title: String = "",
    val banners: List<ProfileBannerDto> = emptyList(),
    val sourcePlugin: String? = null,
)

@Serializable
data class ProfileBannersResponse(
    val ok: Boolean = false,
    val count: Int = 0,
    val data: List<ProfileBannerGroupDto> = emptyList(),
)

@Serializable
data class AnilistSyncSummaryDto(
    val added: Int = 0,
    val updated: Int = 0,
    val total: Int = 0,
    val pulled: Int = 0,
    val pushed: Int = 0,
    val conflicts: Int = 0,
)

@Serializable
data class AnilistSyncLogEntryDto(
    val id: Long = 0,
    val syncedAt: Long = 0,
    val status: String = "",
    val added: Int = 0,
    val updated: Int = 0,
    val total: Int = 0,
    val pulled: Int = 0,
    val pushed: Int = 0,
    val error: String? = null,
)

@Serializable
data class AnilistSyncStatusDto(
    val linked: Boolean = false,
    val profileId: String = "",
    val anilistUsername: String? = null,
    val anilistUserId: Int? = null,
    val anilistAvatarUrl: String? = null,
    val anilistSiteUrl: String? = null,
    val hasAuthToken: Boolean = false,
    val tokenExpiresAt: Long? = null,
    val oauthAuthorizeUrl: String? = null,
    val oauthCallbackUrl: String? = null,
    val syncDirection: String = "pull",
    val conflictPolicy: String = "ask",
    val enabled: Boolean = false,
    val intervalHours: Int = 1,
    val intervalMinutes: Int? = null,
    val mergeMode: String = "merge",
    val lastSyncedAt: Long? = null,
    val nextSyncAt: Long? = null,
    val lastStatus: String = "idle",
    val lastError: String? = null,
    val lastSummary: AnilistSyncSummaryDto? = null,
    val pendingPushCount: Int = 0,
    val pendingConflictCount: Int = 0,
    val cooldownRemainingSecs: Int = 0,
    val logs: List<AnilistSyncLogEntryDto> = emptyList(),
)

@Serializable
data class UpsertAnilistSyncRequest(
    val username: String,
    val enabled: Boolean = true,
    val intervalMinutes: Int? = null,
    val syncDirection: String = "pull",
    val conflictPolicy: String = "ask",
)

@Serializable
data class ConnectAnilistAuthRequest(
    val accessToken: String,
    val syncDirection: String? = null,
    val conflictPolicy: String? = null,
)

@Serializable
data class ConflictSideSnapshotDto(
    val status: String = "",
    val progress: Int = 0,
    val score: Double = 0.0,
    val updatedAt: Long = 0,
)

@Serializable
data class AnilistConflictItemDto(
    val id: Long = 0,
    val profileId: String = "",
    val anilistId: Int = 0,
    val animeTitle: String = "",
    val coverUrl: String? = null,
    val local: ConflictSideSnapshotDto = ConflictSideSnapshotDto(),
    val remote: ConflictSideSnapshotDto = ConflictSideSnapshotDto(),
    val diffFields: List<String> = emptyList(),
    val detectedAt: Long = 0,
)

@Serializable
data class ResolveConflictsRequest(
    val conflictIds: List<Long>,
    val resolution: String,
)

@Serializable
data class ResolveConflictsResponseDto(
    val resolved: Int = 0,
    val status: AnilistSyncStatusDto = AnilistSyncStatusDto(),
)

@Serializable
data class RunAnilistSyncResponseDto(
    val ran: Boolean = false,
    val rateLimited: Boolean = false,
    val cooldownRemainingSecs: Int = 0,
    val summary: AnilistSyncSummaryDto? = null,
    val status: AnilistSyncStatusDto = AnilistSyncStatusDto(),
)

// --- Torrents v2 (Seeding & Peers) ---

@Serializable
data class SeedTorrentDto(
    val id: Int = 0,
    @SerialName("download_id") val downloadId: String = "",
    val name: String = "",
    val state: String = "",
    val progress: Double = 0.0,
    @SerialName("progress_bytes") val progressBytes: Long = 0,
    @SerialName("total_bytes") val totalBytes: Long = 0,
    @SerialName("uploaded_bytes") val uploadedBytes: Long = 0,
    @SerialName("download_speed_mbps") val downloadSpeedMbps: Double = 0.0,
    @SerialName("upload_speed_mbps") val uploadSpeedMbps: Double = 0.0,
    @SerialName("peers_connected") val peersConnected: Int = 0,
    @SerialName("peers_seen") val peersSeen: Int = 0,
    @SerialName("peers_queued") val peersQueued: Int = 0,
    @SerialName("peers_dead") val peersDead: Int = 0,
    val finished: Boolean = false,
    @SerialName("is_seeding") val isSeeding: Boolean = false,
    @SerialName("selecting_files") val selectingFiles: Boolean = false,
    val eta: String? = null,
    val error: String? = null,
) {
    val ratio: Double
        get() = if (totalBytes > 0L) uploadedBytes.toDouble() / totalBytes.toDouble() else 0.0
}

@Serializable
data class SeedListResponse(
    val ok: Boolean = false,
    val torrents: List<SeedTorrentDto> = emptyList(),
    val count: Int = 0,
)

@Serializable
data class TorrentPeerDto(
    val ip: String = "",
    @SerialName("peer_ip") val peerIp: String = "",
    @SerialName("is_live") val isLive: Boolean = false,
    val state: String = "",
    @SerialName("downloaded_bytes") val downloadedBytes: Long = 0,
    @SerialName("uploaded_bytes") val uploadedBytes: Long = 0,
    @SerialName("connection_time_ms") val connectionTimeMs: Long = 0,
    val errors: Int = 0,
)

@Serializable
data class TorrentPeersResponse(
    val ok: Boolean = false,
    val peers: List<TorrentPeerDto> = emptyList(),
)

// --- Marketplace Unified ---

@Serializable
data class MarketplaceRepoDto(
    val id: String = "",
    val name: String = "",
    val url: String = "",
    val enabled: Boolean = true,
    val autoUpdate: Boolean = false,
    val lastFetchedAt: Long? = null,
    val lastError: String? = null,
    val addedAt: Long = 0,
)

@Serializable
data class MarketplaceReposResponse(
    val ok: Boolean = false,
    val data: List<MarketplaceRepoDto> = emptyList(),
    val error: String? = null,
)

@Serializable
data class CatalogItemDto(
    val id: String = "",
    val kind: String = "source",
    val name: String = "",
    val version: String = "",
    val media: String? = null,
    val languages: List<String> = emptyList(),
    val nsfw: Boolean = false,
    val description: String? = null,
    val author: String? = null,
    val iconUrl: String? = null,
    val manifestUrl: String = "",
    val payloadUrl: String = "",
    val sha256: String? = null,
    val permissions: List<String> = emptyList(),
    val sourceType: String? = null,
    val repoId: String = "",
    val repoName: String = "",
    val status: String = "not_installed",
    val installedVersion: String? = null,
    val updateVersion: String? = null,
    val autoUpdate: Boolean = false,
)

@Serializable
data class MarketplaceCatalogResponse(
    val ok: Boolean = false,
    val count: Int = 0,
    val data: List<CatalogItemDto> = emptyList(),
    val error: String? = null,
)

@Serializable
data class InstallMarketplaceItemRequest(
    val repoId: String,
    val kind: String,
    val id: String,
    val autoUpdate: Boolean = true,
    val manifestUrl: String? = null,
    val payloadUrl: String? = null,
    val sha256: String? = null,
)

@Serializable
data class PendingUpdateDto(
    val kind: String = "",
    val id: String = "",
    val currentVersion: String = "",
    val nextVersion: String = "",
    val securityChanged: Boolean = false,
)

@Serializable
data class PendingUpdatesResponse(
    val ok: Boolean = false,
    val data: List<PendingUpdateDto> = emptyList(),
    val error: String? = null,
)

@Serializable
data class AddMarketplaceRepoRequest(
    val url: String,
    val name: String? = null,
)

@Serializable
data class ApplyMarketplaceUpdateRequest(
    val kind: String,
    val id: String,
    val acceptPermissions: Boolean = true,
)

@Serializable
data class FullLibraryPatchRequest(
    val status: String? = null,
    val favorite: Boolean? = null,
    val score: Double? = null,
    val episodesWatched: Int? = null,
    val rewatchCount: Int? = null,
    val notes: String? = null,
    val startedAt: Long? = null,
    val completedAt: Long? = null,
)

@Serializable
data class ScrobbleProgressResponseDto(
    val ok: Boolean = false,
    val scrobbled: Boolean = false,
    val episode: Int = 0,
    val status: String? = null,
    val progress: Int? = null,
)

@Serializable
data class ApiKeyStatusDto(
    val tmdb: Boolean = false,
    val fanartTv: Boolean = false,
)

@Serializable
data class ApiKeyStatusResponseDto(
    val ok: Boolean = false,
    val data: ApiKeyStatusDto = ApiKeyStatusDto(),
    val error: String? = null,
)

@Serializable
data class TestApiKeyRequestDto(
    val provider: String,
    val key: String,
)

@Serializable
data class TestApiKeyResponseDto(
    val ok: Boolean = false,
    val status: Int? = null,
    val error: String? = null,
)

@Serializable
data class ProfileBannerSearchItemDto(
    val url: String = "",
    val source: String = "",
)

@Serializable
data class ProfileBannerSearchResponseDto(
    val ok: Boolean = false,
    val query: String = "",
    val providers: ApiKeyStatusDto = ApiKeyStatusDto(),
    val data: List<ProfileBannerSearchItemDto> = emptyList(),
)

@Serializable
data class ProfilePackSyncStatusDto(
    val pluginId: String = "",
    val running: Boolean = false,
    val total: Int = 0,
    val completed: Int = 0,
    val failed: Int = 0,
    val downloaded: Int = 0,
    val message: String? = null,
)

@Serializable
data class ProfilePacksStatusResponseDto(
    val ok: Boolean = false,
    val data: List<ProfilePackSyncStatusDto> = emptyList(),
)

@Serializable
data class TriggerProfilePackSyncRequestDto(
    val pluginId: String? = null,
    val retryFailed: Boolean = false,
)
