package dev.kyl8.waluna.mobile.core.network

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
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
import java.net.URI
import java.net.URL
import java.util.Collections

/**
 * Multi-server zero-config discovery for Waluna servers (local phone, desktop LAN, saved/manual).
 *
 * 1. Probes local phone loopback (`127.0.0.1:8080`), LAN UDP broadcast (`45889`), Android NSD
 *    (`_waluna._tcp.`), and all saved/manual URLs in parallel.
 * 2. Reads `GET /health` from each candidate, measuring real RTT in milliseconds and extracting
 *    server identity (`serverId`, `name`, `platform`, `version`, `port`).
 * 3. Deduplicates endpoints that share the same `serverId`, keeping the lowest-latency route.
 */
class WalunaServerDiscovery {

    suspend fun discoverAll(
        savedUrls: Set<String> = emptySet(),
        localPort: Int = 8080,
        context: Context? = null,
    ): List<DiscoveredServer> = withContext(Dispatchers.IO) {
        val normalizedSaved = savedUrls.map { it.trim().trimEnd('/') }.filter(String::isNotBlank).toSet()
        val candidateUrls = Collections.synchronizedSet(LinkedHashSet<String>())

        // 1. Always check local standalone phone server & emulator gateway
        candidateUrls += "http://127.0.0.1:$localPort"
        if (localPort != 8080) candidateUrls += "http://127.0.0.1:8080"
        candidateUrls += "http://10.0.2.2:8080"
        candidateUrls.addAll(normalizedSaved)

        // 2. Discover LAN servers in parallel (UDP broadcast + NSD _waluna._tcp.)
        coroutineScope {
            val udpJob = async { discoverAllViaUdp() }
            val nsdJob = async { if (context != null) discoverAllViaNsd(context) else emptyList() }
            candidateUrls.addAll(udpJob.await())
            candidateUrls.addAll(nsdJob.await())
        }

        // 3. Probe all discovered + saved URLs in parallel measuring real RTT via GET /health
        val probed = coroutineScope {
            val semaphore = Semaphore(16)
            candidateUrls.map { url ->
                async {
                    semaphore.withPermit {
                        probeHealth(url, saved = url in normalizedSaved)
                    }
                }
            }.awaitAll()
        }

        // 4. Deduplicate online servers by serverId (keep lowest latency URL)
        val byServerId = LinkedHashMap<String, DiscoveredServer>()
        val results = mutableListOf<DiscoveredServer>()
        for (item in probed.sortedBy { it.pingMs ?: Long.MAX_VALUE }) {
            if (!item.online) {
                if (item.saved) results.add(item)
                continue
            }
            val sid = item.serverId?.takeIf(String::isNotBlank)
            if (sid != null) {
                val existing = byServerId[sid]
                if (existing == null || (item.pingMs ?: Long.MAX_VALUE) < (existing.pingMs ?: Long.MAX_VALUE)) {
                    byServerId[sid] = item.copy(saved = item.saved || (existing?.saved == true))
                }
            } else {
                results.add(item)
            }
        }
        results.addAll(byServerId.values)
        results.sortedWith(
            compareByDescending<DiscoveredServer> { it.online }
                .thenBy { it.pingMs ?: Long.MAX_VALUE }
                .thenBy { it.origin.tieOrder },
        )
    }

    suspend fun discover(
        savedUrl: String?,
        mode: String = "auto",
        savedUrls: Set<String> = emptySet(),
        context: Context? = null,
    ): String? = withContext(Dispatchers.IO) {
        val allSaved = buildSet {
            addAll(savedUrls)
            savedUrl?.trim()?.trimEnd('/')?.takeIf(String::isNotBlank)?.let(::add)
        }
        val discovered = discoverAll(savedUrls = allSaved, context = context)
        ServerSelectionPolicy.chooseBest(discovered, mode = mode, preferredUrl = savedUrl)?.let {
            return@withContext it.url
        }

        // Fallback bounded TCP scan when UDP/NSD are blocked by router
        val normalizedSaved = savedUrl?.trim()?.trimEnd('/')?.takeIf(String::isNotBlank)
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
                                    if (probeHealth(base, saved = false).online) {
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

    suspend fun probeHealth(baseUrl: String, saved: Boolean = false): DiscoveredServer = withContext(Dispatchers.IO) {
        val clean = baseUrl.trim().trimEnd('/')
        val host = runCatching { URI(clean).host }.getOrNull()
        val startNs = System.nanoTime()
        val health = fetchHealth(clean, HTTP_CONNECT_TIMEOUT_MS, HTTP_READ_TIMEOUT_MS)
        val rttMs = ((System.nanoTime() - startNs) / 1_000_000L).coerceAtLeast(1L)
        if (health != null) {
            val origin = ServerOrigin.classify(health.platform, host)
            val displayName = health.name?.takeIf(String::isNotBlank) ?: when (origin) {
                ServerOrigin.LOCAL -> "Waluna Mobile"
                ServerOrigin.DESKTOP -> "Waluna Desktop"
                ServerOrigin.OTHER -> host ?: "Waluna Server"
            }
            DiscoveredServer(
                url = clean,
                serverId = health.serverId?.takeIf(String::isNotBlank),
                name = displayName,
                platform = health.platform?.takeIf(String::isNotBlank) ?: "server",
                origin = origin,
                version = health.version?.takeIf(String::isNotBlank),
                online = true,
                pingMs = rttMs,
                saved = saved,
            )
        } else {
            val origin = ServerOrigin.classify(null, host)
            DiscoveredServer(
                url = clean,
                name = host ?: clean,
                origin = origin,
                online = false,
                pingMs = null,
                saved = saved,
            )
        }
    }

    suspend fun probeHost(host: String, preferredPort: Int? = null): String? = withContext(Dispatchers.IO) {
        val cleanHost = host.trim()
        if (cleanHost.isBlank()) return@withContext null

        discoverAllViaUdp(targetHosts = listOf(cleanHost), totalWindowMs = 650L)
            .firstOrNull { probeHealth(it).online }
            ?.let { return@withContext it }

        val candidatePorts = buildList {
            preferredPort?.takeIf { it in 1..65535 }?.let(::add)
            addAll(WALUNA_PORTS)
        }.distinct()

        for (port in candidatePorts) {
            if (isTcpPortOpen(cleanHost, port, TCP_CONNECT_TIMEOUT_MS)) {
                val base = "http://$cleanHost:$port"
                if (probeHealth(base).online) {
                    return@withContext base
                }
            }
        }
        null
    }

    private fun discoverAllViaUdp(
        targetHosts: List<String>? = null,
        totalWindowMs: Long = UDP_TOTAL_WINDOW_MS,
    ): List<String> = runCatching {
        val targets = (targetHosts ?: broadcastTargets())
            .mapNotNull { host -> runCatching { InetAddress.getByName(host) }.getOrNull() }
            .distinct()
        if (targets.isEmpty()) return@runCatching emptyList()

        val found = LinkedHashSet<String>()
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
                    parseDiscoveryReply(payload, senderHost)?.let(found::add)
                } catch (_: SocketTimeoutException) {
                    // Wait until window ends to collect all LAN servers
                }
            }
            found.toList()
        } finally {
            socket.close()
        }
    }.getOrDefault(emptyList())

    private suspend fun discoverAllViaNsd(context: Context): List<String> = runCatching {
        val nsd = context.applicationContext.getSystemService(Context.NSD_SERVICE) as? NsdManager
            ?: return@runCatching emptyList()
        val found = Collections.synchronizedSet(LinkedHashSet<String>())
        val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(serviceType: String) = Unit
            override fun onServiceFound(serviceInfo: NsdServiceInfo) {
                if (!serviceInfo.serviceType.contains("_waluna")) return
                runCatching {
                    @Suppress("DEPRECATION")
                    nsd.resolveService(
                        serviceInfo,
                        object : NsdManager.ResolveListener {
                            override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) = Unit
                            override fun onServiceResolved(resolved: NsdServiceInfo) {
                                @Suppress("DEPRECATION")
                                val host = resolved.host?.hostAddress ?: return
                                val port = resolved.port
                                if (port in 1..65535) {
                                    found.add("http://$host:$port")
                                }
                            }
                        },
                    )
                }
            }
            override fun onServiceLost(serviceInfo: NsdServiceInfo) = Unit
            override fun onDiscoveryStopped(serviceType: String) = Unit
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
        }
        runCatching { nsd.discoverServices("_waluna._tcp.", NsdManager.PROTOCOL_DNS_SD, listener) }
        delay(850)
        runCatching { nsd.stopServiceDiscovery(listener) }
        found.toList()
    }.getOrDefault(emptyList())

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
        val out = mutableListOf<String>()
        val interfaces = NetworkInterface.getNetworkInterfaces() ?: return@runCatching out
        while (interfaces.hasMoreElements()) {
            val iface = interfaces.nextElement()
            if (!iface.isUp || iface.isLoopback || iface.isVirtual) continue
            val name = iface.name.orEmpty().lowercase()
            if (name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("dummy")) continue
            val addresses = iface.inetAddresses
            while (addresses.hasMoreElements()) {
                val addr = addresses.nextElement()
                if (addr is Inet4Address && !addr.isLoopbackAddress && addr.isSiteLocalAddress) {
                    addr.hostAddress?.let(out::add)
                }
            }
        }
        out
    }.getOrDefault(emptyList())

    private fun isTcpPortOpen(host: String, port: Int, timeoutMs: Int): Boolean = runCatching {
        Socket().use { socket ->
            socket.connect(InetSocketAddress(host, port), timeoutMs)
            true
        }
    }.getOrDefault(false)

    private fun fetchHealth(baseUrl: String, connectTimeoutMs: Int, readTimeoutMs: Int): HealthPayload? = runCatching {
        val conn = (URL("$baseUrl/health").openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = connectTimeoutMs
            readTimeout = readTimeoutMs
            setRequestProperty("Accept", "application/json")
        }
        try {
            if (conn.responseCode !in 200..299) return@runCatching null
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            if (!body.contains("\"ok\":true") && !body.contains("\"status\":\"ok\"") && !body.contains("Waluna")) {
                return@runCatching null
            }
            json.decodeFromString<HealthPayload>(body)
        } finally {
            conn.disconnect()
        }
    }.getOrNull()

    private fun extractPort(url: String): Int? = runCatching {
        val parsed = URL(url)
        parsed.port.takeIf { it in 1..65535 }
    }.getOrNull()

    private fun extractIpv4Prefix(url: String): String? = runCatching {
        val host = URL(url).host.orEmpty()
        val parts = host.split('.')
        if (parts.size == 4 && parts.all { it.toIntOrNull() in 0..255 }) {
            "${parts[0]}.${parts[1]}.${parts[2]}"
        } else null
    }.getOrNull()

    @Serializable
    private data class DiscoveryReplyPayload(
        val service: String? = null,
        val ok: Boolean = false,
        val port: Int? = null,
    )

    @Serializable
    private data class HealthPayload(
        val ok: Boolean = false,
        val status: String? = null,
        val serverId: String? = null,
        val name: String? = null,
        val platform: String? = null,
        val version: String? = null,
        val port: Int? = null,
    )

    companion object {
        internal fun parseDiscoveryReply(raw: String, senderHost: String): String? = runCatching {
            val reply = json.decodeFromString<DiscoveryReplyPayload>(raw)
            val port = reply.port ?: return@runCatching null
            if (reply.service == "waluna" && reply.ok && port in 1..65535) {
                "http://$senderHost:$port"
            } else null
        }.getOrNull()

        private val json = Json { ignoreUnknownKeys = true; isLenient = true }
        private val WALUNA_PORTS = listOf(8080, 8081, 8082, 3000, 3001)
        private const val DISCOVERY_UDP_PORT = 45889
        private const val DISCOVER_MAGIC = "WALUNA_DISCOVER_V1"
        private const val UDP_TOTAL_WINDOW_MS = 900L
        private const val UDP_RECV_SLICE_MS = 180
        private const val UDP_BURST_COUNT = 3
        private const val UDP_BURST_INTERVAL_MS = 220L
        private const val MAX_CONCURRENCY = 48
        private const val TCP_CONNECT_TIMEOUT_MS = 160
        private const val HTTP_CONNECT_TIMEOUT_MS = 750
        private const val HTTP_READ_TIMEOUT_MS = 750
    }
}
