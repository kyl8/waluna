package dev.kyl8.waluna.mobile.core.network

import org.junit.Assert.assertEquals
import org.junit.Test

class ApiRouteTest {
    @Test
    fun `routes backend endpoints through frontend api proxy`() {
        assertEquals("http://192.168.1.20:3000/api/anime/trending", ApiRoute.resolve("http://192.168.1.20:3000", "/anime/trending"))
    }

    @Test
    fun `does not duplicate existing api prefix`() {
        assertEquals("http://192.168.1.20:3000/api/native/playback-ticket", ApiRoute.resolve("http://192.168.1.20:3000/", "/api/native/playback-ticket"))
    }
}
