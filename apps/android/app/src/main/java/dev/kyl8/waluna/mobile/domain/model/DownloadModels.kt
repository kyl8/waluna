package dev.kyl8.waluna.mobile.domain.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class TorrentDownload(
    @SerialName("download_id") val downloadId: String,
    @SerialName("magnet_url") val magnetUrl: String = "",
    val progress: Double = 0.0,
    val status: String = "",
    val downloaded: Long = 0,
    val total: Long = 0,
    val name: String = "",
    @SerialName("download_speed") val downloadSpeed: Long = 0,
    @SerialName("upload_speed") val uploadSpeed: Long = 0,
    @SerialName("uploaded_total") val uploadedTotal: Long = 0,
    val peers: Int = 0,
    @SerialName("estimated_seeders") val estimatedSeeders: Int = 0,
    @SerialName("estimated_leechers") val estimatedLeechers: Int = 0,
    val eta: Long? = null,
)

@Serializable
data class TorrentDownloadsResponse(
    val ok: Boolean = false,
    val downloads: List<TorrentDownload> = emptyList(),
    val count: Int = 0,
)

@Serializable
data class StopTorrentRequest(val id: String, val trash: Boolean = false)
