package dev.kyl8.waluna.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

class SupabasePkceFlowTest {
    private val session = SupabasePkceFlow.create(
        authorizationUrl = "https://auth.twicestans.moe/auth/v1/authorize?provider=discord",
        tokenUrl = "https://auth.twicestans.moe/auth/v1/token",
        redirectUrl = "http://localhost:3000/auth/callback",
        apiKey = "anon",
    )

    @Test
    fun `start url carries challenge and redirect`() {
        assertTrue(session.startUrl.contains("code_challenge="))
        assertTrue(session.startUrl.contains("code_challenge_method=s256"))
        assertTrue(session.startUrl.contains("redirect_to=http%3A%2F%2Flocalhost%3A3000%2Fauth%2Fcallback"))
        assertEquals("https://auth.twicestans.moe/auth/v1/token?grant_type=pkce", session.tokenUrl)
    }

    @Test
    fun `callback match extracts code only on exact redirect`() {
        assertEquals("abc", SupabasePkceFlow.matchCallback(session.redirectUrl, "http://localhost:3000/auth/callback?code=abc")?.code)
        assertNull(SupabasePkceFlow.matchCallback(session.redirectUrl, "http://localhost:3001/auth/callback?code=abc"))
        assertNull(SupabasePkceFlow.matchCallback(session.redirectUrl, "https://discord.com/login"))
    }

    @Test
    fun `loopback server ignores favicon and captures pkce code from localhost callback`() {
        val latch = CountDownLatch(1)
        val captured = AtomicReference<SupabasePkceCallbackMatch?>()
        val server = PkceLoopbackCallbackServer.tryStart(
            redirectUrl = "http://localhost:3000/auth/callback",
            deepLinkReturnUrl = "waluna://source-auth/callback",
            overridePort = 0,
            onCallback = {
                captured.set(it)
                latch.countDown()
            },
        )
        assertNotNull(server)
        requireNotNull(server)
        try {
            val faviconConn = (URL("http://127.0.0.1:${server.boundPort}/favicon.ico").openConnection() as HttpURLConnection)
            assertEquals(204, faviconConn.responseCode)
            faviconConn.disconnect()

            val cbConn = (URL("http://127.0.0.1:${server.boundPort}/auth/callback?code=discord-pkce-999").openConnection() as HttpURLConnection)
            assertEquals(200, cbConn.responseCode)
            val body = cbConn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            cbConn.disconnect()

            assertTrue(body.contains("waluna://source-auth/callback?pkce_done=1"))
            assertTrue(latch.await(3, TimeUnit.SECONDS))
            assertEquals("discord-pkce-999", captured.get()?.code)
        } finally {
            server.close()
        }
    }
}
