package dev.kyl8.waluna.mobile.core.network

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ServerSelectionPolicyTest {

    @Test
    fun singleOnlineServerIsSelectedAutomatically() {
        val desktop = DiscoveredServer(
            url = "http://192.168.1.10:8080",
            name = "Waluna Desktop",
            platform = "desktop",
            origin = ServerOrigin.DESKTOP,
            online = true,
            pingMs = 18,
        )
        val offlinePhone = DiscoveredServer(
            url = "http://127.0.0.1:8080",
            name = "Waluna Mobile",
            platform = "android",
            origin = ServerOrigin.LOCAL,
            online = false,
            pingMs = null,
        )

        val chosen = ServerSelectionPolicy.chooseBest(listOf(offlinePhone, desktop), mode = "auto")
        assertEquals(desktop.url, chosen?.url)
    }

    @Test
    fun autoModePicksLowestLatencyAmongMultipleOnlineServers() {
        val desktop = DiscoveredServer(
            url = "http://192.168.1.10:8080",
            name = "Waluna Desktop",
            platform = "desktop",
            origin = ServerOrigin.DESKTOP,
            online = true,
            pingMs = 14,
        )
        val localPhone = DiscoveredServer(
            url = "http://127.0.0.1:8080",
            name = "Waluna Mobile",
            platform = "android",
            origin = ServerOrigin.LOCAL,
            online = true,
            pingMs = 2,
        )
        val otherServer = DiscoveredServer(
            url = "http://192.168.1.50:8080",
            name = "Waluna NAS",
            platform = "server",
            origin = ServerOrigin.OTHER,
            online = true,
            pingMs = 42,
        )

        val chosen = ServerSelectionPolicy.chooseBest(listOf(otherServer, desktop, localPhone), mode = "auto")
        assertEquals(localPhone.url, chosen?.url)
        assertEquals("Celular • 2ms", chosen?.badgeText)
    }

    @Test
    fun manualModeRespectsPreferredOnlineServerEvenWithHigherPing() {
        val desktop = DiscoveredServer(
            url = "http://192.168.1.10:8080",
            name = "Waluna Desktop",
            platform = "desktop",
            origin = ServerOrigin.DESKTOP,
            online = true,
            pingMs = 16,
        )
        val localPhone = DiscoveredServer(
            url = "http://127.0.0.1:8080",
            name = "Waluna Mobile",
            platform = "android",
            origin = ServerOrigin.LOCAL,
            online = true,
            pingMs = 2,
        )

        val chosen = ServerSelectionPolicy.chooseBest(
            candidates = listOf(localPhone, desktop),
            mode = "manual",
            preferredUrl = "http://192.168.1.10:8080/",
        )
        assertEquals(desktop.url, chosen?.url)
    }

    @Test
    fun manualModeFallsBackToBestOnlineWhenPreferredIsOffline() {
        val desktopOffline = DiscoveredServer(
            url = "http://192.168.1.10:8080",
            name = "Waluna Desktop",
            platform = "desktop",
            origin = ServerOrigin.DESKTOP,
            online = false,
            pingMs = null,
        )
        val localPhone = DiscoveredServer(
            url = "http://127.0.0.1:8080",
            name = "Waluna Mobile",
            platform = "android",
            origin = ServerOrigin.LOCAL,
            online = true,
            pingMs = 3,
        )

        val chosen = ServerSelectionPolicy.chooseBest(
            candidates = listOf(desktopOffline, localPhone),
            mode = "manual",
            preferredUrl = desktopOffline.url,
        )
        assertEquals(localPhone.url, chosen?.url)
    }

    @Test
    fun returnsNullWhenAllServersAreOffline() {
        val offline = DiscoveredServer(
            url = "http://127.0.0.1:8080",
            online = false,
        )
        assertNull(ServerSelectionPolicy.chooseBest(listOf(offline), mode = "auto"))
    }
}
