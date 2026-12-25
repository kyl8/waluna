package app.waluna.server

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

@Serializable
data class ServerStatusDto(
    val running: Boolean = false,
    val port: Int = 0,
    val allowLan: Boolean = false,
    val startedAtMs: Long = 0L,
    val serverId: String = "",
    val name: String = "Waluna Mobile",
    val platform: String = "android",
    val version: String = BuildConfig.VERSION_NAME,
    val lastError: String? = null,
)

@Serializable
data class ServerLogEntry(
    val id: Long = 0L,
    val tag: String = "INFO",
    val timestampMs: Long = 0L,
    val formattedTime: String = "",
    val message: String = "",
    val line: String = "",
)

object WalunaNativeBridge {
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
    }

    val isNativeLoaded: Boolean = runCatching {
        System.loadLibrary("waluna_mobile")
        true
    }.getOrDefault(false)

    @JvmStatic
    external fun startServer(dataDir: String, cacheDir: String, port: Int, allowLan: Boolean): Int

    @JvmStatic
    external fun stopServer()

    @JvmStatic
    external fun isRunning(): Boolean

    @JvmStatic
    external fun getServerStatusJson(): String

    @JvmStatic
    external fun getRecentLogsJson(sinceId: Long): String

    @JvmStatic
    external fun clearLogs()

    fun safeStart(dataDir: String, cacheDir: String, port: Int, allowLan: Boolean): Int {
        if (!isNativeLoaded) return -99
        return runCatching { startServer(dataDir, cacheDir, port, allowLan) }.getOrDefault(-98)
    }

    fun safeStop() {
        if (!isNativeLoaded) return
        runCatching { stopServer() }
    }

    fun safeIsRunning(): Boolean {
        if (!isNativeLoaded) return false
        return runCatching { isRunning() }.getOrDefault(false)
    }

    fun safeStatus(): ServerStatusDto {
        if (!isNativeLoaded) {
            return ServerStatusDto(
                running = false,
                lastError = "Biblioteca nativa libwaluna_mobile.so não encontrada neste APK.",
            )
        }
        return runCatching {
            val raw = getServerStatusJson()
            json.decodeFromString<ServerStatusDto>(raw)
        }.getOrElse { ServerStatusDto(running = false) }
    }

    fun safeRecentLogs(sinceId: Long): List<ServerLogEntry> {
        if (!isNativeLoaded) return emptyList()
        return runCatching {
            val raw = getRecentLogsJson(sinceId)
            json.decodeFromString<List<ServerLogEntry>>(raw)
        }.getOrDefault(emptyList())
    }

    fun safeClearLogs() {
        if (!isNativeLoaded) return
        runCatching { clearLogs() }
    }
}
