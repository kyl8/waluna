package dev.kyl8.waluna.mobile.core.network

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WalunaServerDiscoveryTest {
    @Test
    fun `parses valid UDP discovery response using sender LAN IP and advertised port`() {
        val payload = """{"service":"waluna","ok":true,"version":"0.1.5","port":54321}"""
        assertEquals(
            "http://192.168.1.3:54321",
            WalunaServerDiscovery.parseDiscoveryReply(payload, "192.168.1.3"),
        )
    }

    @Test
    fun `rejects non-waluna or invalid discovery payloads`() {
        assertNull(WalunaServerDiscovery.parseDiscoveryReply("""{"service":"other","ok":true,"port":8080}""", "192.168.1.3"))
        assertNull(WalunaServerDiscovery.parseDiscoveryReply("""{"service":"waluna","ok":false,"port":8080}""", "192.168.1.3"))
        assertNull(WalunaServerDiscovery.parseDiscoveryReply("""{"service":"waluna","ok":true,"port":0}""", "192.168.1.3"))
        assertNull(WalunaServerDiscovery.parseDiscoveryReply("not-json", "192.168.1.3"))
    }
}
