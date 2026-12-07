package dev.kyl8.waluna.mobile.core.cache

import dev.kyl8.waluna.mobile.core.ApplicationScope
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test

class SessionRequestCacheTest {
    @Test
    fun `fresh entry avoids a second load`() = runBlocking {
        val cache = SessionRequestCache(ApplicationScope())
        val calls = AtomicInteger()

        repeat(2) {
            assertEquals("ready", cache.getOrLoad("server::catalog", 60_000) {
                calls.incrementAndGet()
                "ready"
            })
        }

        assertEquals(1, calls.get())
    }

    @Test
    fun `concurrent misses are coalesced`() = runBlocking {
        val cache = SessionRequestCache(ApplicationScope())
        val calls = AtomicInteger()

        val results = List(12) {
            async {
                cache.getOrLoad("server::details:21", 60_000) {
                    calls.incrementAndGet()
                    delay(40)
                    21
                }
            }
        }.awaitAll()

        assertEquals(List(12) { 21 }, results)
        assertEquals(1, calls.get())
    }
}
