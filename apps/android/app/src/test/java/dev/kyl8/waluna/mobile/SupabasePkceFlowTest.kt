package dev.kyl8.waluna.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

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
}
