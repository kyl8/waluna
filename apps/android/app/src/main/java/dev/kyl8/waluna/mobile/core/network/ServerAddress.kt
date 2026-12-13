package dev.kyl8.waluna.mobile.core.network

import java.net.URI

object ServerAddress {
    fun parse(raw: String): String {
        val trimmed = raw.trim()
        require(trimmed.isNotEmpty()) { "Informe o endereço do Waluna" }

        val value = if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            trimmed
        } else {
            "http://$trimmed"
        }
        val uri = runCatching { URI(value) }.getOrElse { throw IllegalArgumentException("Endereço inválido") }
        val scheme = uri.scheme?.lowercase()
        require(scheme == "http" || scheme == "https") { "Use http:// ou https://" }
        val host = requireNotNull(uri.host) { "Host inválido" }
        require(isAllowedHost(host)) { "Use um IP LAN privado ou hostname .local" }
        val port = when {
            uri.port > 0 -> uri.port
            scheme == "https" -> 443
            else -> 8080
        }
        require(port in 1..65535) { "Porta inválida" }
        return "$scheme://$host:$port"
    }

    private fun isAllowedHost(host: String): Boolean {
        val value = host.lowercase()
        if (value.endsWith(".local") || value == "10.0.2.2" || value == "127.0.0.1" || value == "localhost") return true
        val parts = value.split('.').mapNotNull(String::toIntOrNull)
        return parts.size == 4 && parts.all { it in 0..255 } && (
            parts[0] == 10 ||
                parts[0] == 172 && parts[1] in 16..31 ||
                parts[0] == 192 && parts[1] == 168
            )
    }
}
