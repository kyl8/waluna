package dev.kyl8.waluna.mobile.core.network

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class ServerAddressTest {
    @Test
    fun `adds default scheme and port for private LAN address`() {
        assertEquals("http://192.168.1.20:8080", ServerAddress.parse("192.168.1.20"))
    }

    @Test
    fun `defaults https port to 443 when omitted`() {
        assertEquals("https://waluna.local:443", ServerAddress.parse("https://waluna.local"))
    }

    @Test
    fun `keeps explicit scheme and port`() {
        assertEquals("https://waluna.local:8443", ServerAddress.parse("https://waluna.local:8443"))
    }

    @Test
    fun `rejects public API hosts`() {
        assertThrows(IllegalArgumentException::class.java) { ServerAddress.parse("https://example.com") }
    }

    @Test
    fun `does not accept the retired public pairing link`() {
        assertThrows(IllegalArgumentException::class.java) {
            ServerAddress.parse("https://waluna.kyl8.dev/pair#ip=192.168.0.5")
        }
    }
}
