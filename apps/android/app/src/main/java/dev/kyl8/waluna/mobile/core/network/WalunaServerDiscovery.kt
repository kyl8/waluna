package dev.kyl8.waluna.mobile.core.network

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.net.SocketTimeoutException
import java.net.URL

/**
 * Automatic zero-config LAN discovery for Waluna servers.
 *
 * 1. Probes the last saved URL first for fast (<100ms) reconnect.
 * 2. Sends UDP broadcast probes on port 45889 (`WALUNA_DISCOVER_V1`) so desktop servers on any
 *    DHCP LAN IP or dynamic port respond immediately without hardcoded ports.
 * 3. Falls back to bounded TCP subnet scanning (`8080`, `3000`, `3001`) if UDP broadcasts are
 *    filtered by the local router.
 */
class WalunaServerDiscovery {

    suspend fun discover(savedUrl: String?): String? = withContext(Dispatchers.IO) {
        val normalizedSaved = savedUrl?.trim()?.trimEnd('/')?.takeIf(String::isNotBlank)
        if (normalizedSaved != null && isWalunaServer(normalizedSaved, connectTimeoutMs = 700, readTimeoutMs = 700)) {
            return@withContext normalizedSaved
        }

        discoverViaUdp()?.let { return@withContext it }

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

    suspend fun probeHost(host: String, preferredPort: Int? = null): String? = withContext(Dispatchers.IO) {
        val cleanHost = host.trim()
        if (cleanHost.isBlank()) return@withContext null

        discoverViaUdp(targetHosts = listOf(cleanHost), totalWindowMs = 650L)?.let { return@withContext it }

        val candidatePorts = buildList {
            preferredPort?.takeIf { it in 1..65535 }?.let(::add)
            addAll(WALUNA_PORTS)
        }.distinct()

        for (port in candidatePorts) {
            if (isTcpPortOpen(cleanHost, port, TCP_CONNECT_TIMEOUT_MS)) {
                val base = "http://$cleanHost:$port"
                if (isWalunaServer(base, HTTP_CONNECT_TIMEOUT_MS, HTTP_READ_TIMEOUT_MS)) {
                    return@withContext base
                }
            }
        }
        null
    }

    private fun discoverViaUdp(
        targetHosts: List<String>? = null,
        totalWindowMs: Long = UDP_TOTAL_WINDOW_MS,
    ): String? = runCatching {
        val targets = (targetHosts ?: broadcastTargets())
            .mapNotNull { host -> runCatching { InetAddress.getByName(host) }.getOrNull() }
            .distinct()
        if (targets.isEmpty()) return@runCatching null

        val socket = DatagramSocket().apply {
            broadcast = true
            soTimeout = UDP_RECV_SLICE_MS
        }
        try {
            val probeBytes = DISCOVER_MAGIC.toByteArray(Charsets.UTF_8)
            val buffer = ByteArray(1024)
            val startedAt = System.currentTimeMillis()
            var nextSendAt = 0L
            var sends = 0

            while (System.currentTimeMillis() - startedAt < totalWindowMs) {
                val now = System.currentTimeMillis()
                if (sends < UDP_BURST_COUNT && now >= nextSendAt) {
                    for (addr in targets) {
                        runCatching {
                            socket.send(DatagramPacket(probeBytes, probeBytes.size, addr, DISCOVERY_UDP_PORT))
                        }
                    }
                    sends += 1
                    nextSendAt = now + UDP_BURST_INTERVAL_MS
                }

                val packet = DatagramPacket(buffer, buffer.size)
                try {
                    socket.receive(packet)
                    val senderHost = packet.address?.hostAddress?.takeIf(String::isNotBlank) ?: continue
                    val payload = String(packet.data, packet.offset, packet.length, Charsets.UTF_8)
                    val candidate = parseDiscoveryReply(payload, senderHost) ?: continue
                    if (isWalunaServer(candidate, HTTP_CONNECT_TIMEOUT_MS, HTTP_READ_TIMEOUT_MS)) {
                        return@runCatching candidate
                    }
                } catch (_: SocketTimeoutException) {
                    // Continue burst / listen window until totalWindowMs expires
                }
            }
            null
        } finally {
            socket.close()
        }
    }.getOrNull()

    private fun broadcastTargets(): List<String> {
        val targets = LinkedHashSet<String>()
        runCatching {
            val interfaces = NetworkInterface.getNetworkInterfaces() ?: return@runCatching
            while (interfaces.hasMoreElements()) {
                val iface = interfaces.nextElement()
                if (!iface.isUp || iface.isLoopback || iface.isVirtual) continue
                val name = iface.name.orEmpty().lowercase()
                if (name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("dummy")) continue
                for (ifaceAddr in iface.interfaceAddresses) {
                    val addr = ifaceAddr.address
                    if (addr is Inet4Address && !addr.isLoopbackAddress && addr.isSiteLocalAddress) {
                        ifaceAddr.broadcast?.hostAddress?.let(targets::add)
                    }
                }
            }
        }
        targets += "255.255.255.255"
        targets += "10.0.2.2"
        targets += "127.0.0.1"
        return targets.toList()
    }

    private fun buildCandidateEndpoints(savedUrl: String?): List<Pair<String, Int>> {
        val result = LinkedHashSet<Pair<String, Int>>()
        val candidatePorts = buildList {
            savedUrl?.let(::extractPort)?.let(::add)
            addAll(WALUNA_PORTS)
        }.distinct()

        // Always probe loopback / emulator gateway first (works with `adb reverse tcp:8080 tcp:8080`)
        for (port in candidatePorts) {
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
            for (port in candidatePorts) {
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

    private fun extractPort(url: String): Int? = runCatching {
        URL(url).port.takeIf { it in 1..65535 }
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

    @Serializable
    private data class DiscoveryReply(
        val service: String? = null,
        val ok: Boolean = false,
        val port: Int? = null,
    )

    internal companion object {
        const val DISCOVERY_UDP_PORT = 45889
        const val DISCOVER_MAGIC = "WALUNA_DISCOVER_V1"
        private val REPLY_JSON = Json { ignoreUnknownKeys = true; isLenient = true }
        val WALUNA_PORTS = listOf(8080, 3000, 3001)
        const val MAX_CONCURRENCY = 48
        const val UDP_TOTAL_WINDOW_MS = 1_100L
        const val UDP_BURST_COUNT = 3
        const val UDP_BURST_INTERVAL_MS = 220L
        const val UDP_RECV_SLICE_MS = 240
        const val TCP_CONNECT_TIMEOUT_MS = 260
        const val HTTP_CONNECT_TIMEOUT_MS = 700
        const val HTTP_READ_TIMEOUT_MS = 700
        val IPV4_REGEX = Regex("""^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$""")

        fun parseDiscoveryReply(payload: String, senderHost: String): String? {
            val cleanHost = senderHost.trim()
            if (cleanHost.isEmpty()) return null
            val parsed = runCatching { REPLY_JSON.decodeFromString<DiscoveryReply>(payload.trim()) }.getOrNull()
                ?: return null
            if (!parsed.service.equals("waluna", ignoreCase = true) || !parsed.ok) return null
            val port = parsed.port?.takeIf { it in 1..65535 } ?: return null
            return "http://$cleanHost:$port"
        }
    }
}
