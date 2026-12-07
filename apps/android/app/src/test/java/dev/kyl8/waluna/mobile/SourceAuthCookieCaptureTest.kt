package dev.kyl8.waluna.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SourceAuthCookieCaptureTest {
    @Test
    fun `captures only configured session cookies on allowed host`() {
        val captured = SourceAuthCookieCapture.extract(
            "https://account.example.test/callback",
            "https://account.example.test/callback",
            "theme=dark; session-token.0=first; session-token.1=second",
            listOf("example.test"),
            listOf("session-token"),
        )

        assertEquals("session-token.0=first; session-token.1=second", captured)
    }

    @Test
    fun `rejects cookies reported by oauth provider host`() {
        val captured = SourceAuthCookieCapture.extract(
            "https://discord.com/login",
            "https://discord.com/login",
            "session-token=secret",
            listOf("example.test"),
            listOf("session-token"),
        )

        assertNull(captured)
    }

    @Test
    fun `captures source cookies for legacy auth configuration`() {
        val captured = SourceAuthCookieCapture.extract(
            "https://account.example.test/",
            "https://account.example.test/",
            "theme=dark; session=authenticated",
            listOf("example.test"),
            listOf("*"),
        )

        assertEquals("theme=dark; session=authenticated", captured)
    }

    @Test
    fun `rejects host suffix impersonation and insecure pages`() {
        assertNull(
            SourceAuthCookieCapture.extract(
                "https://example.test.attacker.invalid/",
                "https://example.test.attacker.invalid/",
                "session-token=secret",
                listOf("example.test"),
                listOf("session-token"),
            ),
        )
        assertNull(
            SourceAuthCookieCapture.extract(
                "http://example.test/",
                "http://example.test/",
                "session-token=secret",
                listOf("example.test"),
                listOf("session-token"),
            ),
        )
    }
}
