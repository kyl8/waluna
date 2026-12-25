package app.waluna.server

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

class WalunaServerService : Service() {
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var wifiLock: WifiManager.WifiLock? = null
    private var nsdManager: NsdManager? = null
    private var nsdListener: NsdManager.RegistrationListener? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopWalunaServer()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_START, null -> {
                val port = intent?.getIntExtra(EXTRA_PORT, 8080) ?: 8080
                val allowLan = intent?.getBooleanExtra(EXTRA_ALLOW_LAN, true) ?: true
                ensureChannel()
                val notification = buildNotification(port)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(
                        NOTIFICATION_ID,
                        notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
                    )
                } else {
                    startForeground(NOTIFICATION_ID, notification)
                }
                startWalunaServer(port, allowLan)
            }
        }
        return START_STICKY
    }

    private fun startWalunaServer(port: Int, allowLan: Boolean) {
        acquireWifiLock()
        serviceScope.launch {
            val dataDir = filesDir.resolve("waluna-data").apply { mkdirs() }.absolutePath
            val cacheDir = cacheDir.resolve("waluna-cache").apply { mkdirs() }.absolutePath
            val boundPort = WalunaNativeBridge.safeStart(dataDir, cacheDir, port, allowLan)
            if (boundPort > 0) {
                val nm = getSystemService(NotificationManager::class.java)
                nm?.notify(NOTIFICATION_ID, buildNotification(boundPort))
                if (allowLan) {
                    registerNsd(boundPort)
                }
            } else {
                releaseWifiLock()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
        }
    }

    private fun stopWalunaServer() {
        unregisterNsd()
        WalunaNativeBridge.safeStop()
        releaseWifiLock()
    }

    private fun acquireWifiLock() {
        runCatching {
            if (wifiLock?.isHeld == true) return
            val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager ?: return
            val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                WifiManager.WIFI_MODE_FULL_LOW_LATENCY
            } else {
                @Suppress("DEPRECATION")
                WifiManager.WIFI_MODE_FULL_HIGH_PERF
            }
            wifiLock = wm.createWifiLock(mode, "WalunaServer:WifiLock").apply {
                setReferenceCounted(false)
                acquire()
            }
        }
    }

    private fun releaseWifiLock() {
        runCatching {
            if (wifiLock?.isHeld == true) wifiLock?.release()
        }
        wifiLock = null
    }

    private fun registerNsd(port: Int) {
        unregisterNsd()
        runCatching {
            val manager = getSystemService(Context.NSD_SERVICE) as? NsdManager ?: return
            val info = NsdServiceInfo().apply {
                serviceName = "Waluna Mobile"
                serviceType = "_waluna._tcp."
                setPort(port)
            }
            val listener = object : NsdManager.RegistrationListener {
                override fun onServiceRegistered(serviceInfo: NsdServiceInfo) = Unit
                override fun onRegistrationFailed(serviceInfo: NsdServiceInfo, errorCode: Int) = Unit
                override fun onServiceUnregistered(serviceInfo: NsdServiceInfo) = Unit
                override fun onUnregistrationFailed(serviceInfo: NsdServiceInfo, errorCode: Int) = Unit
            }
            manager.registerService(info, NsdManager.PROTOCOL_DNS_SD, listener)
            nsdManager = manager
            nsdListener = listener
        }
    }

    private fun unregisterNsd() {
        runCatching {
            nsdListener?.let { listener -> nsdManager?.unregisterService(listener) }
        }
        nsdListener = null
        nsdManager = null
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Waluna Server",
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = "Mantém o servidor local do Waluna ativo em segundo plano"
                setShowBadge(false)
            }
            getSystemService(NotificationManager::class.java)?.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(port: Int): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            1,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val stopIntent = PendingIntent.getService(
            this,
            2,
            Intent(this, WalunaServerService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_upload_done)
            .setContentTitle("Waluna Server")
            .setContentText("Waluna Server ativo na porta $port")
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(openIntent)
            .addAction(0, "Parar", stopIntent)
            .build()
    }

    override fun onDestroy() {
        stopWalunaServer()
        serviceScope.cancel()
        super.onDestroy()
    }

    companion object {
        const val ACTION_START = "app.waluna.server.action.START"
        const val ACTION_STOP = "app.waluna.server.action.STOP"
        const val EXTRA_PORT = "port"
        const val EXTRA_ALLOW_LAN = "allow_lan"
        private const val CHANNEL_ID = "waluna_server_channel"
        private const val NOTIFICATION_ID = 4102

        fun startIntent(context: Context, port: Int, allowLan: Boolean): Intent =
            Intent(context, WalunaServerService::class.java)
                .setAction(ACTION_START)
                .putExtra(EXTRA_PORT, port)
                .putExtra(EXTRA_ALLOW_LAN, allowLan)

        fun stopIntent(context: Context): Intent =
            Intent(context, WalunaServerService::class.java)
                .setAction(ACTION_STOP)
    }
}
