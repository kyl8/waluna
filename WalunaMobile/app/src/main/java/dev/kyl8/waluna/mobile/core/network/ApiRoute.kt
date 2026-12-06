package dev.kyl8.waluna.mobile.core.network

internal object ApiRoute {
    fun resolve(base: String, path: String): String {
        if (base.isBlank()) throw WalunaNetworkException.NotConfigured()
        val normalized = if (path == "/api" || path.startsWith("/api/")) {
            path
        } else {
            "/api${if (path.startsWith('/')) path else "/$path"}"
        }
        return base.trimEnd('/') + normalized
    }
}
