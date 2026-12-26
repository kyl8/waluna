package dev.kyl8.waluna.mobile.ui.sources

import dev.kyl8.waluna.mobile.domain.model.SourceAuthConfig
import dev.kyl8.waluna.mobile.domain.model.SourceMobileAuthConfig
import dev.kyl8.waluna.mobile.domain.model.StreamingSource
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SourcesScreenTest {
    @Test
    fun `legacy source auth remains available on mobile`() {
        val source = StreamingSource(
            id = "legacy",
            name = "Legacy",
            hasAuth = true,
            auth = SourceAuthConfig(
                type = "browser",
                loginUrl = "https://account.example.test/login",
            ),
        )

        val launch = source.mobileAuthLaunch()
        assertNotNull(launch)
        requireNotNull(launch)
        assertEquals("https://account.example.test/login", launch.startUrl)
        assertEquals("embedded_cookie", launch.mode)
        assertEquals(listOf("account.example.test"), launch.captureHosts)
        assertEquals(listOf("*"), launch.cookieNamePrefixes)
    }

    @Test
    fun `explicit mobile auth contract takes precedence`() {
        val source = StreamingSource(
            id = "configured",
            name = "Configured",
            hasAuth = true,
            auth = SourceAuthConfig(
                type = "browser",
                loginUrl = "https://fallback.example.test/login",
                mobile = SourceMobileAuthConfig(
                    startUrl = "https://auth.example.test/start",
                    mode = "external_callback",
                    captureHosts = listOf("example.test"),
                    cookieNamePrefixes = listOf("session-"),
                ),
            ),
        )

        val launch = source.mobileAuthLaunch()
        assertNotNull(launch)
        requireNotNull(launch)
        assertEquals("https://auth.example.test/start", launch.startUrl)
        assertEquals("external_callback", launch.mode)
        assertEquals(listOf("example.test"), launch.captureHosts)
        assertEquals(listOf("session-"), launch.cookieNamePrefixes)
    }

    @Test
    fun `anitsu template placeholder startUrl does not fail URI parsing`() {
        val anitsu = StreamingSource(
            id = "anitsu",
            name = "Twicestans",
            hasAuth = true,
            auth = SourceAuthConfig(
                type = "browser",
                loginUrl = "https://twicestans.moe/login/",
                mobile = SourceMobileAuthConfig(
                    startUrl = "https://auth.twicestans.moe/auth/v1/authorize?provider=discord&redirect_to={callbackUrlEncoded}",
                    mode = "external_callback",
                    captureHosts = listOf("twicestans.moe", "nuvem.twicestans.moe", "auth.twicestans.moe"),
                    cookieNamePrefixes = listOf("sb-auth-auth-token", "sb-qzrxxwizigfdcpmwkztq-auth-token"),
                    accessTokenParam = "access_token",
                    refreshTokenParam = "refresh_token",
                ),
            ),
        )

        val launch = anitsu.mobileAuthLaunch()
        assertNotNull(launch)
        requireNotNull(launch)
        assertEquals("external_callback", launch.mode)
        assertEquals("https://twicestans.moe/login/", launch.fallbackLoginUrl)
        assertTrue("twicestans.moe" in launch.captureHosts)
    }

    @Test
    fun `parseAuthenticatedSourceIds recognizes Rust connected field`() {
        val payload = Json.parseToJsonElement(
            """
            {
              "ok": true,
              "data": [
                { "sourceId": "anitsu", "connected": true, "status": "connected" },
                { "sourceId": "anitsu-cartoons", "authSessionSource": "anitsu", "connected": true, "status": "connected" },
                { "sourceId": "other", "connected": false, "status": "disconnected" }
              ]
            }
            """.trimIndent(),
        ).jsonObject

        val ids = parseAuthenticatedSourceIds(payload)
        assertTrue("anitsu" in ids)
        assertTrue("anitsu-cartoons" in ids)
        assertTrue("other" !in ids)
    }
}
