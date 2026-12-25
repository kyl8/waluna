package dev.kyl8.waluna.mobile.core.network

enum class ServerOrigin(val label: String, val shortLabel: String, val tieOrder: Int) {
    LOCAL("Este celular", "Celular", 0),
    DESKTOP("Desktop", "Desktop", 1),
    OTHER("Outro", "Outro", 2);

    companion object {
        fun classify(platform: String?, host: String?): ServerOrigin {
            val normalizedPlatform = platform?.trim()?.lowercase().orEmpty()
            val normalizedHost = host?.trim()?.lowercase().orEmpty()
            return when {
                normalizedPlatform == "android" || normalizedPlatform == "mobile" -> LOCAL
                normalizedPlatform == "desktop" -> DESKTOP
                normalizedHost in setOf("127.0.0.1", "localhost", "::1") -> LOCAL
                else -> OTHER
            }
        }
    }
}

data class DiscoveredServer(
    val url: String,
    val serverId: String? = null,
    val name: String = "Waluna",
    val platform: String = "server",
    val origin: ServerOrigin = ServerOrigin.OTHER,
    val version: String? = null,
    val online: Boolean = false,
    val pingMs: Long? = null,
    val saved: Boolean = false,
) {
    val badgeText: String
        get() = pingMs?.let { "${origin.shortLabel} • ${it}ms" } ?: origin.shortLabel
}

object ServerSelectionPolicy {
    /**
     * Chooses the best server from discovered candidates:
     * - Manual mode: prefers `preferredUrl` when online; falls back to healthiest lowest-latency server if offline.
     * - Auto mode with 1 online server: connects to that server directly.
     * - Auto mode with 2+ online servers: picks the online server with the lowest measured RTT (`pingMs`),
     *   tie-breaking by `ServerOrigin.tieOrder` (Local < Desktop < Other).
     */
    fun chooseBest(
        candidates: List<DiscoveredServer>,
        mode: String = "auto",
        preferredUrl: String? = null,
    ): DiscoveredServer? {
        val online = candidates.filter { it.online }
        if (online.isEmpty()) return null

        val normalizedPreferred = preferredUrl?.trim()?.trimEnd('/')?.takeIf(String::isNotBlank)
        if (mode == "manual" && normalizedPreferred != null) {
            online.firstOrNull { it.url.trimEnd('/').equals(normalizedPreferred, ignoreCase = true) }
                ?.let { return it }
        }

        if (online.size == 1) return online.first()

        return online.sortedWith(
            compareBy<DiscoveredServer>(
                { it.pingMs ?: Long.MAX_VALUE },
                { it.origin.tieOrder },
                { it.url },
            ),
        ).first()
    }
}
