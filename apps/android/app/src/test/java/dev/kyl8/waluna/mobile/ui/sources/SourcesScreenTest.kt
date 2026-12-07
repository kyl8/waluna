package dev.kyl8.waluna.mobile.ui.sources

import dev.kyl8.waluna.mobile.domain.model.SourceAuthConfig
import dev.kyl8.waluna.mobile.domain.model.SourceMobileAuthConfig
import dev.kyl8.waluna.mobile.domain.model.StreamingSource
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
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
}
