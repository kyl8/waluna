package dev.kyl8.waluna.mobile.core.network

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class ServerAddressTest {
    @Test
    fun `adds default scheme and port for private LAN address`() {
        assertEquals("http://192.168.1.20:8080", ServerAddress.parse("192.168.1.20").baseUrl)
    }

    @Test
    fun `defaults https port to 443 when omitted`() {
        assertEquals("https://waluna.local:443", ServerAddress.parse("https://waluna.local").baseUrl)
    }

    @Test
    fun `keeps explicit scheme and port`() {
        assertEquals("https://waluna.local:8443", ServerAddress.parse("https://waluna.local:8443").baseUrl)
    }

    @Test
    fun `parses public pairing QR without contacting public host`() {
        val target = ServerAddress.parse("https://waluna.kyl8.dev/pair#ip=192.168.0.5&port=3001&session=abc&secret=xyz")
        assertEquals("http://192.168.0.5:3001", target.baseUrl)
        assertEquals("abc", target.pairSession)
        assertEquals("xyz", target.pairSecret)
    }

    @Test
    fun `rejects invalid QR port`() {
        assertThrows(IllegalArgumentException::class.java) {
            ServerAddress.parse("https://waluna.kyl8.dev/pair#ip=192.168.0.5&port=99999&session=abc&secret=xyz")
        }
    }

    @Test
    fun `rejects public API hosts`() {
        assertThrows(IllegalArgumentException::class.java) { ServerAddress.parse("https://example.com") }
    }
}
