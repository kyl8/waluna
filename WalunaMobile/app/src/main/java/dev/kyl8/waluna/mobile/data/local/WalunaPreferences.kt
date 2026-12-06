package dev.kyl8.waluna.mobile.data.local

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

private val Context.walunaDataStore by preferencesDataStore(name = "waluna_native_preferences")

enum class PlayerEnginePreference(val wireValue: String) {
    LIBVLC("libvlc"),
    LIBMPV("libmpv");

    companion object {
        fun from(value: String?): PlayerEnginePreference =
            entries.firstOrNull { it.wireValue == value } ?: LIBMPV
    }
}

data class NativePreferences(
    val serverUrl: String = "",
    val sessionCookie: String? = null,
    val playerEngine: PlayerEnginePreference = PlayerEnginePreference.LIBMPV,
)

class WalunaPreferences(private val context: Context) {
    val state: Flow<NativePreferences> = context.walunaDataStore.data.map { values ->
        NativePreferences(
            serverUrl = values[SERVER_URL].orEmpty(),
            sessionCookie = values[SESSION_COOKIE],
            playerEngine = PlayerEnginePreference.from(values[PLAYER_ENGINE]),
        )
    }

    suspend fun setServer(url: String, sessionCookie: String? = null) {
        val normalized = url.trimEnd('/')
        context.walunaDataStore.edit { values ->
            val previousUrl = values[SERVER_URL]?.trimEnd('/')
            values[SERVER_URL] = normalized
            if (!sessionCookie.isNullOrBlank()) {
                values[SESSION_COOKIE] = sessionCookie
            } else if (previousUrl != normalized) {
                values.remove(SESSION_COOKIE)
            }
        }
    }

    suspend fun setSessionCookie(cookie: String?) {
        context.walunaDataStore.edit { values ->
            if (cookie.isNullOrBlank()) values.remove(SESSION_COOKIE)
            else values[SESSION_COOKIE] = cookie
        }
    }

    suspend fun setPlayerEngine(engine: PlayerEnginePreference) {
        context.walunaDataStore.edit { it[PLAYER_ENGINE] = engine.wireValue }
    }

    suspend fun disconnect() {
        context.walunaDataStore.edit {
            it.remove(SERVER_URL)
            it.remove(SESSION_COOKIE)
        }
    }

    suspend fun migrateLegacyServerIfNeeded() {
        if (state.first().serverUrl.isNotBlank()) return
        val legacy = context.getSharedPreferences("waluna_mobile_server", Context.MODE_PRIVATE)
            .getString("server_url", null)
            ?.trim()
            .orEmpty()
        if (legacy.isNotBlank()) setServer(legacy)
    }

    private companion object {
        val SERVER_URL = stringPreferencesKey("server_url")
        val SESSION_COOKIE = stringPreferencesKey("server_session_cookie")
        val PLAYER_ENGINE = stringPreferencesKey("player_engine")
    }
}
