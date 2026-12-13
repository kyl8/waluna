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
    val playerEngine: PlayerEnginePreference = PlayerEnginePreference.LIBMPV,
)

class WalunaPreferences(private val context: Context) {
    val state: Flow<NativePreferences> = context.walunaDataStore.data.map { values ->
        NativePreferences(
            serverUrl = values[SERVER_URL].orEmpty(),
            playerEngine = PlayerEnginePreference.from(values[PLAYER_ENGINE]),
        )
    }

    suspend fun setServer(url: String) {
        val normalized = url.trimEnd('/')
        context.walunaDataStore.edit { it[SERVER_URL] = normalized }
    }

    suspend fun setPlayerEngine(engine: PlayerEnginePreference) {
        context.walunaDataStore.edit { it[PLAYER_ENGINE] = engine.wireValue }
    }

    suspend fun disconnect() {
        context.walunaDataStore.edit {
            it.remove(SERVER_URL)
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
        val PLAYER_ENGINE = stringPreferencesKey("player_engine")
    }
}
