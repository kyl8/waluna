package dev.kyl8.waluna.mobile

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SourceAuthCallbackParserTest {
    @Test
    fun `parses configured tokens from the registered deep link`() {
        val callback = SourceAuthCallbackParser.parse(
            "waluna://source-auth/callback#access_token=access.jwt&refresh_token=refresh-token&expires_in=3600",
            "waluna://source-auth/callback",
            "access_token",
            "refresh_token",
        )

        assertEquals("access.jwt", callback?.accessToken)
        assertEquals("refresh-token", callback?.refreshToken)
        assertNull(callback?.error)
    }

    @Test
    fun `parses OAuth cancellation without treating it as a session`() {
        val callback = SourceAuthCallbackParser.parse(
            "waluna://source-auth/callback?error=access_denied&error_description=User%20cancelled",
            "waluna://source-auth/callback",
            "access_token",
            "refresh_token",
        )

        assertEquals("User cancelled", callback?.error)
        assertNull(callback?.accessToken)
    }

    @Test
    fun `rejects callbacks that do not belong to Waluna source auth`() {
        assertNull(
            SourceAuthCallbackParser.parse(
                "https://source.invalid/#access_token=not-ours",
                "waluna://source-auth/callback",
                "access_token",
                "refresh_token",
            ),
        )
        assertNull(
            SourceAuthCallbackParser.parse(
                "waluna://source-auth/other#access_token=not-ours",
                "waluna://source-auth/callback",
                "access_token",
                "refresh_token",
            ),
        )
    }

    @Test
    fun `uses token field names declared by each source`() {
        val callback = SourceAuthCallbackParser.parse(
            "waluna://source-auth/callback#jwt=custom-access&renew=custom-refresh",
            "waluna://source-auth/callback",
            "jwt",
            "renew",
        )

        assertEquals("custom-access", callback?.accessToken)
        assertEquals("custom-refresh", callback?.refreshToken)
    }
}
