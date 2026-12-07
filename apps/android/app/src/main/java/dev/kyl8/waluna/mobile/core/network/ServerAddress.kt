package dev.kyl8.waluna.mobile.core.network

import java.net.URI
import java.net.URLDecoder

data class ServerTarget(
    val baseUrl: String,
    val pairSession: String? = null,
    val pairSecret: String? = null,
)

object ServerAddress {
    fun parse(raw: String): ServerTarget {
        val trimmed = raw.trim()
        require(trimmed.isNotEmpty()) { "Informe o endereço do Waluna" }
        parsePairUrl(trimmed)?.let { return it }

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
        return ServerTarget("$scheme://$host:$port")
    }

    private fun parsePairUrl(value: String): ServerTarget? {
        val uri = runCatching { URI(value) }.getOrNull() ?: return null
        if (uri.host?.lowercase() != "waluna.kyl8.dev" || !uri.path.orEmpty().startsWith("/pair")) {
            return null
        }
        val params = uri.rawFragment.orEmpty().split('&').mapNotNull { part ->
            val separator = part.indexOf('=')
            if (separator <= 0) null else decode(part.take(separator)) to decode(part.drop(separator + 1))
        }.toMap()
        val hostValue = params["ip"] ?: params["host"] ?: error("QR sem host local")
        val hostUri = runCatching {
            URI(if (hostValue.contains("://")) hostValue else "http://$hostValue")
        }.getOrElse { throw IllegalArgumentException("QR com host inválido") }
        val host = hostUri.host ?: hostValue.substringBefore(':')
        require(host.isNotBlank() && isAllowedHost(host)) { "QR não aponta para a rede local" }
        val portParam = params["port"]
        val port = when {
            portParam != null -> portParam.toIntOrNull()?.takeIf { it in 1..65535 }
                ?: throw IllegalArgumentException("QR com porta inválida")
            hostUri.port > 0 -> hostUri.port.takeIf { it in 1..65535 }
                ?: throw IllegalArgumentException("QR com porta inválida")
            else -> 8080
        }
        return ServerTarget(
            baseUrl = "http://$host:$port",
            pairSession = params["session"] ?: error("QR sem sessão"),
            pairSecret = params["secret"] ?: error("QR sem segredo"),
        )
    }

    private fun decode(value: String): String = URLDecoder.decode(value, Charsets.UTF_8.name())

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
