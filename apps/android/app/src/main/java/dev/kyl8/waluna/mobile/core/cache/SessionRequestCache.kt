package dev.kyl8.waluna.mobile.core.cache

import dev.kyl8.waluna.mobile.core.ApplicationScope
import dev.kyl8.waluna.mobile.core.performance.WalunaPerf
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * Cache efêmero e coalescing de requests da sessão Android.
 *
 * O servidor Rust/SQLite continua sendo a fonte persistente e responsável por
 * TTL/stale dos providers. Esta camada só evita que navegação e ViewModels
 * simultâneos repitam o mesmo IPC HTTP durante a sessão do app.
 */
class SessionRequestCache(private val applicationScope: ApplicationScope) {
    private data class Entry(val value: Any, val storedAtMs: Long)

    private val mutex = Mutex()
    private val entries = mutableMapOf<String, Entry>()
    private val inFlight = mutableMapOf<String, Deferred<Any>>()
    private var generation: Long = 0L

    suspend fun <T : Any> peek(key: String, maxAgeMs: Long = Long.MAX_VALUE): T? = mutex.withLock {
        val entry = entries[key] ?: return@withLock null
        if (now() - entry.storedAtMs > maxAgeMs) return@withLock null
        @Suppress("UNCHECKED_CAST")
        entry.value as? T
    }

    suspend fun <T : Any> getOrLoad(
        key: String,
        maxAgeMs: Long,
        forceRefresh: Boolean = false,
        loader: suspend () -> T,
    ): T {
        var attempt = 0
        while (true) {
            val (stale, requestGeneration) = mutex.withLock {
                @Suppress("UNCHECKED_CAST")
                val cached = entries[key]?.value as? T
                if (!forceRefresh && cached != null) {
                    val entry = entries[key]
                    if (entry != null && now() - entry.storedAtMs <= maxAgeMs) {
                        WalunaPerf.event("session_cache_hit", detail = "group=${metricGroup(key)}")
                        return cached
                    }
                }
                cached to generation
            }

            val deferred = mutex.withLock {
                @Suppress("UNCHECKED_CAST")
                (inFlight[key] as? Deferred<T>)?.also {
                    WalunaPerf.event("request_coalesced", detail = "group=${metricGroup(key)}")
                } ?: applicationScope.io.async {
                    val started = System.nanoTime()
                    loader().also {
                        WalunaPerf.event(
                            "session_cache_miss",
                            (System.nanoTime() - started) / 1_000_000,
                            "group=${metricGroup(key)}",
                        )
                    }
                }.also { created ->
                    @Suppress("UNCHECKED_CAST")
                    val cast = created as Deferred<Any>
                    inFlight[key] = cast
                    created.invokeOnCompletion {
                        applicationScope.io.launch {
                            mutex.withLock {
                                if (inFlight[key] === cast) inFlight.remove(key)
                            }
                        }
                    }
                }
            }

            return try {
                deferred.await().also { value ->
                    mutex.withLock {
                        if (generation == requestGeneration) {
                            entries[key] = Entry(value, now())
                        }
                    }
                }
            } catch (cancelled: CancellationException) {
                if (!currentCoroutineContext().isActive) throw cancelled
                if (attempt == 0) {
                    attempt += 1
                    continue
                }
                stale ?: throw cancelled
            } catch (error: Throwable) {
                if (stale != null) WalunaPerf.event("session_cache_stale", detail = "group=${metricGroup(key)}")
                stale ?: throw error
            }
        }
    }

    suspend fun put(key: String, value: Any) {
        mutex.withLock { entries[key] = Entry(value, now()) }
    }

    suspend fun invalidatePrefix(prefix: String) {
        val matching = mutex.withLock {
            generation += 1L
            entries.keys.removeAll { it.startsWith(prefix) }
            inFlight.entries
                .filter { it.key.startsWith(prefix) }
                .map { it.key to it.value }
                .onEach { (k, _) -> inFlight.remove(k) }
                .map { it.second }
        }
        matching.forEach { it.cancel() }
    }

    suspend fun clear() {
        val active = mutex.withLock {
            generation += 1L
            entries.clear()
            inFlight.values.toList().also { inFlight.clear() }
        }
        active.forEach { it.cancel() }
    }

    private fun now(): Long = System.currentTimeMillis()

    private fun metricGroup(key: String): String =
        key.substringAfter("::", key).substringBefore(':').take(32)
}
