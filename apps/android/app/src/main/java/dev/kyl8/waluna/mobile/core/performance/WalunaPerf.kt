package dev.kyl8.waluna.mobile.core.performance

import android.os.SystemClock
import android.util.Log
import dev.kyl8.waluna.mobile.BuildConfig

/** Métricas locais somente em builds debug; nunca inclui headers, chaves ou URLs completas. */
object WalunaPerf {
    inline fun <T> measure(name: String, block: () -> T): T {
        if (!BuildConfig.DEBUG) return block()
        val start = SystemClock.elapsedRealtime()
        return block().also { event(name, SystemClock.elapsedRealtime() - start) }
    }

    fun event(name: String, elapsedMs: Long? = null, detail: String? = null) {
        if (!BuildConfig.DEBUG) return
        val suffix = buildString {
            elapsedMs?.let { append(" elapsed_ms=").append(it) }
            detail?.takeIf(String::isNotBlank)?.let { append(' ').append(it) }
        }
        runCatching { Log.d("WalunaPerf", "$name$suffix") }
    }
}
