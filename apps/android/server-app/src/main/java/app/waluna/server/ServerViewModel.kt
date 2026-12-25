package app.waluna.server

import android.app.Application
import android.content.Context
import android.os.Build
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.Inet4Address
import java.net.NetworkInterface
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

data class ServerUiState(
    val running: Boolean = false,
    val busy: Boolean = false,
    val port: Int = 8080,
    val allowLan: Boolean = true,
    val startedAtMs: Long = 0L,
    val uptimeText: String = "00:00:00",
    val lanIp: String? = null,
    val nativeLoaded: Boolean = WalunaNativeBridge.isNativeLoaded,
    val lastError: String? = null,
    val logs: List<ServerLogEntry> = emptyList(),
    val selectedTag: String = "TODOS",
)

class ServerViewModel(application: Application) : AndroidViewModel(application) {
    private val prefs = ServerPreferences(application)
    val settings: StateFlow<ServerSettings> = prefs.state.stateIn(
        scope = viewModelScope,
        started = SharingStarted.Eagerly,
        initialValue = ServerSettings(),
    )

    private val _uiState = MutableStateFlow(ServerUiState(lanIp = detectLanIpv4()))
    val uiState: StateFlow<ServerUiState> = _uiState.asStateFlow()

    private var lastLogId = 0L
    private var localLogCounter = -1L

    init {
        startStatusAndLogPolling()
        viewModelScope.launch {
            val saved = prefs.state.first()
            _uiState.update { it.copy(port = saved.port, allowLan = saved.allowLan) }
            if (saved.autoStart && !WalunaNativeBridge.safeIsRunning() && WalunaNativeBridge.isNativeLoaded) {
                startServer()
            }
        }
    }

    fun toggleServer() {
        if (_uiState.value.running) stopServer() else startServer()
    }

    fun startServer() {
        val current = settings.value
        val ctx = getApplication<Application>()
        if (!WalunaNativeBridge.isNativeLoaded) {
            appendLocalLog("ERR", "Biblioteca nativa libwaluna_mobile.so não empacotada neste APK")
            _uiState.update { it.copy(lastError = "Compile libwaluna_mobile.so via cargo-ndk para iniciar o core nativo.") }
            return
        }
        _uiState.update { it.copy(busy = true, lastError = null) }
        val intent = WalunaServerService.startIntent(ctx, current.port, current.allowLan)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ctx.startForegroundService(intent)
        } else {
            ctx.startService(intent)
        }
    }

    fun stopServer() {
        val ctx = getApplication<Application>()
        _uiState.update { it.copy(busy = true) }
        ctx.startService(WalunaServerService.stopIntent(ctx))
    }

    fun selectTag(tag: String) {
        _uiState.update { it.copy(selectedTag = tag) }
    }

    fun clearLogs() {
        WalunaNativeBridge.safeClearLogs()
        lastLogId = 0L
        _uiState.update { it.copy(logs = emptyList()) }
    }

    fun saveSettings(port: Int, allowLan: Boolean, autoStart: Boolean) {
        viewModelScope.launch {
            prefs.update(port, allowLan, autoStart)
            _uiState.update { it.copy(port = port, allowLan = allowLan) }
            appendLocalLog("INFO", "Configurações salvas (porta $port, LAN ${if (allowLan) "ativa" else "desativada"})")
        }
    }

    private fun appendLocalLog(tag: String, message: String) {
        val formatted = LocalDateTime.now().format(DateTimeFormatter.ofPattern("dd/MM HH:mm"))
        val entry = ServerLogEntry(
            id = localLogCounter--,
            tag = tag,
            timestampMs = System.currentTimeMillis(),
            formattedTime = formatted,
            message = message,
            line = "[$tag] $formatted - $message",
        )
        _uiState.update { it.copy(logs = (it.logs + entry).takeLast(400)) }
    }

    private fun startStatusAndLogPolling() {
        viewModelScope.launch {
            var tick = 0
            while (true) {
                val (status, newLogs) = withContext(Dispatchers.IO) {
                    val s = WalunaNativeBridge.safeStatus()
                    val logs = WalunaNativeBridge.safeRecentLogs(lastLogId)
                    s to logs
                }
                if (newLogs.isNotEmpty()) {
                    lastLogId = maxOf(lastLogId, newLogs.maxOf { it.id })
                }
                val lanIp = if (tick % 6 == 0) detectLanIpv4() else _uiState.value.lanIp
                tick++
                val uptimeText = if (status.running && status.startedAtMs > 0L) {
                    formatUptime((System.currentTimeMillis() - status.startedAtMs).coerceAtLeast(0L))
                } else {
                    "00:00:00"
                }
                _uiState.update { cur ->
                    val mergedLogs = if (newLogs.isEmpty()) cur.logs else (cur.logs + newLogs).takeLast(400)
                    cur.copy(
                        running = status.running,
                        busy = false,
                        port = if (status.running && status.port > 0) status.port else settings.value.port,
                        allowLan = if (status.running) status.allowLan else settings.value.allowLan,
                        startedAtMs = status.startedAtMs,
                        uptimeText = uptimeText,
                        lanIp = lanIp,
                        lastError = status.lastError,
                        logs = mergedLogs,
                    )
                }
                delay(1_000)
            }
        }
    }

    private fun formatUptime(elapsedMs: Long): String {
        val totalSec = elapsedMs / 1000L
        val h = totalSec / 3600L
        val m = (totalSec % 3600L) / 60L
        val s = totalSec % 60L
        return "%02d:%02d:%02d".format(h, m, s)
    }

    private fun detectLanIpv4(): String? = runCatching {
        val interfaces = NetworkInterface.getNetworkInterfaces() ?: return@runCatching null
        while (interfaces.hasMoreElements()) {
            val iface = interfaces.nextElement()
            if (!iface.isUp || iface.isLoopback || iface.isVirtual) continue
            val name = iface.name.orEmpty().lowercase()
            if (name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("dummy")) continue
            val addrs = iface.inetAddresses
            while (addrs.hasMoreElements()) {
                val addr = addrs.nextElement()
                if (addr is Inet4Address && !addr.isLoopbackAddress && addr.isSiteLocalAddress) {
                    return@runCatching addr.hostAddress
                }
            }
        }
        null
    }.getOrNull()
}
