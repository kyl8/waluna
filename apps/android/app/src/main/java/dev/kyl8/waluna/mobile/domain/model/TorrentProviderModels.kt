package dev.kyl8.waluna.mobile.domain.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class TorrentProviderCapabilities(
    val torrentDetails: Boolean = false,
    val detailedMetadata: Boolean = false,
    val structuredQuality: Boolean = false,
    val screenshots: Boolean = false,
    val mediainfo: Boolean = false,
    val health: Boolean = false,
)

@Serializable
data class TorrentMetadataValue(val id: Int, val name: String)

@Serializable
data class TorrentQuality(
    val videoType: TorrentMetadataValue? = null,
    val videoCodec: TorrentMetadataValue? = null,
    val audioLanguages: List<String> = emptyList(),
    val subtitleLanguages: List<String> = emptyList(),
    val fansubLanguages: List<String> = emptyList(),
    val forcedSubtitleLanguages: List<String> = emptyList(),
    val hardsub: Boolean? = null,
)

@Serializable
data class TorrentUploader(
    val id: String = "",
    val username: String? = null,
    val displayName: String? = null,
)

@Serializable
data class TorrentGroup(
    val id: String = "",
    val name: String? = null,
    val displayName: String? = null,
    val tag: String? = null,
)

@Serializable
data class TorrentRelease(
    val batch: Boolean? = null,
    val level: Int? = null,
    val uploader: TorrentUploader? = null,
    val groups: List<TorrentGroup> = emptyList(),
)

@Serializable
data class TorrentProviderFile(
    val index: Int,
    val path: String,
    val name: String = "",
    val length: Long = 0,
)

@Serializable
data class TorrentResult(
    val provider: String,
    val id: String? = null,
    val title: String,
    val magnet: String,
    val sizeBytes: Long? = null,
    val sizeLabel: String? = null,
    val uploadedAt: Long? = null,
    val seeders: Long = 0,
    val leechers: Long = 0,
    val completed: Long = 0,
    val mediaId: String? = null,
    val mediaEpisodeIds: List<String> = emptyList(),
    val quality: TorrentQuality = TorrentQuality(),
    val release: TorrentRelease = TorrentRelease(),
    val health: Long? = null,
    val activity: Long? = null,
    val files: List<TorrentProviderFile>? = null,
    val capabilities: TorrentProviderCapabilities = TorrentProviderCapabilities(),
)

@Serializable
data class TorrentProviderConfig(
    val provider: String = "nyaa",
    val fallback: TorrentFallbackConfig = TorrentFallbackConfig(),
    val nekobt: NekoBtConfigState = NekoBtConfigState(),
)

@Serializable
data class TorrentFallbackConfig(val provider: String = "nyaa", val enabled: Boolean = true)

@Serializable
data class NekoBtConfigState(val apiKeyConfigured: Boolean = false)

@Serializable
data class NekoBtMediaEpisode(
    val id: String,
    val title: String? = null,
    val season: Int? = null,
    val episode: Double? = null,
    val absolute: Double? = null,
    val overview: String? = null,
    val runtime: Int? = null,
    val airDateUtc: String? = null,
)

@Serializable
data class NekoBtMedia(
    val id: String,
    val title: String = "",
    val year: Int? = null,
    val genres: List<String> = emptyList(),
    val overview: String? = null,
    val status: String? = null,
    val bannerUrl: String? = null,
    val episodes: List<NekoBtMediaEpisode> = emptyList(),
)

@Serializable
data class NekoBtReleasesResponse(
    val ok: Boolean = false,
    val provider: String = "",
    val count: Int = 0,
    val data: List<TorrentResult> = emptyList(),
    val media: Map<String, NekoBtMedia> = emptyMap(),
    val more: Boolean = false,
    val offset: Int = 0,
)

data class ReleaseCalendarFilter(
    val videoType: Int? = null,
    val videoCodec: Int? = null,
    val audioLanguage: String? = null,
    val subtitleLanguage: String? = null,
    val groupId: String? = null,
    val batch: Boolean? = null,
    val hardsub: Boolean? = null,
)

@Serializable
data class TorrentSearchResponse(
    val ok: Boolean = false,
    val provider: String = "",
    val count: Int = 0,
    val data: List<TorrentResult> = emptyList(),
    val more: Boolean = false,
)

@Serializable
data class TorrentDetailsResponse(
    val ok: Boolean = false,
    val data: TorrentResult,
)

@Serializable
data class StartTorrentRequest(
    val magnet: String,
    @SerialName("select_files") val selectFiles: Boolean = false,
)

@Serializable
data class StartTorrentResponse(
    val ok: Boolean = false,
    @SerialName("download_id") val downloadId: String? = null,
    val id: String? = null,
    val error: String? = null,
)

@Serializable
data class TorrentFileInfo(
    val name: String,
    val path: String,
    val size: Long,
    val index: Int,
)

@Serializable
data class TorrentFilesResponse(
    val ok: Boolean = false,
    @SerialName("download_id") val downloadId: String = "",
    val pending: Boolean = false,
    val files: List<TorrentFileInfo> = emptyList(),
    val count: Int = 0,
    val error: String? = null,
)

@Serializable
data class SelectTorrentFilesRequest(@SerialName("only_files") val onlyFiles: List<Int>)
