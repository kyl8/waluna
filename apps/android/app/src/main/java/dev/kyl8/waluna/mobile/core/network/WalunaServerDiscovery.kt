package dev.kyl8.waluna.mobile.core.network

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.net.URL

/**
 * Automatic zero-config LAN discovery for Waluna servers.
 *
 * 1. Probes the last saved URL first for instant (<100ms) reconnect.
 * 2. Scans local loopback (adb reverse / emulator) + all active private IPv4 /24 subnets
 *    on ports 8080 and 3001 using fast bounded TCP knocks followed by `/api/health`
 *    verification (`"Waluna"` + `"ok"`).
 */
class WalunaServerDiscovery {

    suspend fun discover(savedUrl: String?): String? = withContext(Dispatchers.IO) {
        val normalizedSaved = savedUrl?.trim()?.trimEnd('/')?.takeIf(String::isNotBlank)
        if (normalizedSaved != null && isWalunaServer(normalizedSaved, connectTimeoutMs = 900, readTimeoutMs = 900)) {
            return@withContext normalizedSaved
        }

        val candidates = buildCandidateEndpoints(normalizedSaved)
        if (candidates.isEmpty()) return@withContext null

        val found = CompletableDeferred<String?>()
        val semaphore = Semaphore(MAX_CONCURRENCY)

        coroutineScope {
            val scanJob = launch {
                coroutineScope {
                    for ((host, port) in candidates) {
                        if (found.isCompleted) break
                        launch {
                            semaphore.withPermit {
                                if (found.isCompleted) return@withPermit
                                if (isTcpPortOpen(host, port, TCP_CONNECT_TIMEOUT_MS)) {
                                    val base = "http://$host:$port"
                                    if (isWalunaServer(base, HTTP_CONNECT_TIMEOUT_MS, HTTP_READ_TIMEOUT_MS)) {
                                        found.complete(base)
                                    }
                                }
                            }
                        }
                    }
                }
                if (!found.isCompleted) found.complete(null)
            }
            val result = found.await()
            scanJob.cancel()
            result
        }
    }

    private fun buildCandidateEndpoints(savedUrl: String?): List<Pair<String, Int>> {
        val result = LinkedHashSet<Pair<String, Int>>()
        // Always probe loopback / emulator gateway first (works with `adb reverse tcp:8080 tcp:8080`)
        for (port in WALUNA_PORTS) {
            result += "127.0.0.1" to port
            result += "10.0.2.2" to port
        }

        val prefixes = LinkedHashSet<String>()
        savedUrl?.let { extractIpv4Prefix(it) }?.let { prefixes += it }
        for (localIp in localPrivateIpv4Addresses()) {
            val prefix = localIp.substringBeforeLast('.', "")
            if (prefix.isNotBlank()) prefixes += prefix
        }

        val ownIps = localPrivateIpv4Addresses().toSet()
        for (prefix in prefixes) {
            for (port in WALUNA_PORTS) {
                for (hostOctet in 1..254) {
                    val ip = "$prefix.$hostOctet"
                    if (ip !in ownIps) {
                        result += ip to port
                    }
                }
            }
        }
        return result.toList()
    }

    private fun localPrivateIpv4Addresses(): List<String> = runCatching {
        val addresses = mutableListOf<String>()
        val interfaces = NetworkInterface.getNetworkInterfaces() ?: return emptyList()
        while (interfaces.hasMoreElements()) {
            val iface = interfaces.nextElement()
            if (!iface.isUp || iface.isLoopback || iface.isVirtual) continue
            val name = iface.name.orEmpty().lowercase()
            if (name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("dummy")) continue
            val inetAddresses = iface.inetAddresses
            while (inetAddresses.hasMoreElements()) {
                val addr = inetAddresses.nextElement()
                if (addr is Inet4Address && !addr.isLoopbackAddress && addr.isSiteLocalAddress) {
                    addr.hostAddress?.let(addresses::add)
                }
            }
        }
        addresses
    }.getOrDefault(emptyList())

    private fun extractIpv4Prefix(url: String): String? = runCatching {
        val host = URL(url).host.orEmpty()
        if (!IPV4_REGEX.matches(host) || host == "127.0.0.1" || host == "10.0.2.2") return@runCatching null
        host.substringBeforeLast('.')
    }.getOrNull()

    private fun isTcpPortOpen(host: String, port: Int, timeoutMs: Int): Boolean = runCatching {
        Socket().use { socket ->
            socket.connect(InetSocketAddress(host, port), timeoutMs)
            true
        }
    }.getOrDefault(false)

    private fun isWalunaServer(baseUrl: String, connectTimeoutMs: Int, readTimeoutMs: Int): Boolean = runCatching {
        val connection = (URL("$baseUrl/api/health").openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = connectTimeoutMs
            readTimeout = readTimeoutMs
            setRequestProperty("Accept", "application/json")
            setRequestProperty("X-Waluna-Client", "android-native")
        }
        try {
            if (connection.responseCode !in 200..299) return false
            val body = connection.inputStream.bufferedReader().use { it.readText() }
            body.contains("Waluna", ignoreCase = true) && body.contains("\"ok\"", ignoreCase = true)
        } finally {
            connection.disconnect()
        }
    }.getOrDefault(false)

    private companion object {
        val WALUNA_PORTS = listOf(8080, 3001)
        const val MAX_CONCURRENCY = 48
        const val TCP_CONNECT_TIMEOUT_MS = 260
        const val HTTP_CONNECT_TIMEOUT_MS = 700
        const val HTTP_READ_TIMEOUT_MS = 700
        val IPV4_REGEX = Regex("""^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$""")
    }
}
