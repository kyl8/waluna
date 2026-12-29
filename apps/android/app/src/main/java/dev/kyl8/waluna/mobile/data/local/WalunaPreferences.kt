package dev.kyl8.waluna.mobile.data.local

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.core.stringSetPreferencesKey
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
    val serverSelectionMode: String = "auto",
    val savedServerUrls: Set<String> = emptySet(),
    val activeServerName: String = "",
    val activeServerOrigin: String = "",
    val activeServerPingMs: Int = -1,
    val playerEngine: PlayerEnginePreference = PlayerEnginePreference.LIBMPV,
    val disableProfilePersonalization: Boolean = false,
    val enableProfileCosmetics: Boolean = true,
    val animateCosmeticsOnHoverOnly: Boolean = false,
    val autoSkipIntro: Boolean = false,
    val autoSkipOutro: Boolean = false,
    val autoplayNext: Boolean = true,
    val mobileDebugMode: Boolean = false,
)

class WalunaPreferences(private val context: Context) {
    val state: Flow<NativePreferences> = context.walunaDataStore.data.map { values ->
        NativePreferences(
            serverUrl = values[SERVER_URL].orEmpty(),
            serverSelectionMode = values[SERVER_SELECTION_MODE] ?: "auto",
            savedServerUrls = values[SAVED_SERVER_URLS] ?: emptySet(),
            activeServerName = values[ACTIVE_SERVER_NAME].orEmpty(),
            activeServerOrigin = values[ACTIVE_SERVER_ORIGIN].orEmpty(),
            activeServerPingMs = values[ACTIVE_SERVER_PING_MS] ?: -1,
            playerEngine = PlayerEnginePreference.from(values[PLAYER_ENGINE]),
            disableProfilePersonalization = values[DISABLE_PROFILE_PERSONALIZATION] ?: false,
            enableProfileCosmetics = values[ENABLE_PROFILE_COSMETICS]
                ?: !(values[DISABLE_PROFILE_PERSONALIZATION] ?: false),
            animateCosmeticsOnHoverOnly = values[ANIMATE_COSMETICS_ON_HOVER_ONLY] ?: false,
            autoSkipIntro = values[AUTO_SKIP_INTRO] ?: false,
            autoSkipOutro = values[AUTO_SKIP_OUTRO] ?: false,
            autoplayNext = values[AUTOPLAY_NEXT] ?: true,
            mobileDebugMode = values[MOBILE_DEBUG_MODE] ?: false,
        )
    }

    suspend fun setServer(url: String) {
        val normalized = url.trimEnd('/')
        context.walunaDataStore.edit {
            it[SERVER_URL] = normalized
            if (normalized.isNotBlank()) {
                it[SAVED_SERVER_URLS] = (it[SAVED_SERVER_URLS] ?: emptySet()) + normalized
            }
        }
    }

    suspend fun setActiveServerMeta(url: String, name: String, origin: String, pingMs: Int?) {
        val normalized = url.trimEnd('/')
        context.walunaDataStore.edit {
            it[SERVER_URL] = normalized
            it[ACTIVE_SERVER_NAME] = name
            it[ACTIVE_SERVER_ORIGIN] = origin
            it[ACTIVE_SERVER_PING_MS] = pingMs ?: -1
            if (normalized.isNotBlank()) {
                it[SAVED_SERVER_URLS] = (it[SAVED_SERVER_URLS] ?: emptySet()) + normalized
            }
        }
    }

    suspend fun setServerSelectionMode(mode: String) {
        val clean = if (mode == "manual") "manual" else "auto"
        context.walunaDataStore.edit { it[SERVER_SELECTION_MODE] = clean }
    }

    suspend fun addSavedServer(url: String) {
        val normalized = url.trim().trimEnd('/')
        if (normalized.isBlank()) return
        context.walunaDataStore.edit {
            it[SAVED_SERVER_URLS] = (it[SAVED_SERVER_URLS] ?: emptySet()) + normalized
        }
    }

    suspend fun removeSavedServer(url: String) {
        val normalized = url.trim().trimEnd('/')
        context.walunaDataStore.edit {
            it[SAVED_SERVER_URLS] = (it[SAVED_SERVER_URLS] ?: emptySet()) - normalized
        }
    }

    suspend fun setPlayerEngine(engine: PlayerEnginePreference) {
        context.walunaDataStore.edit { it[PLAYER_ENGINE] = engine.wireValue }
    }

    suspend fun setDisableProfilePersonalization(disabled: Boolean) {
        context.walunaDataStore.edit {
            it[DISABLE_PROFILE_PERSONALIZATION] = disabled
            it[ENABLE_PROFILE_COSMETICS] = !disabled
        }
    }

    suspend fun setEnableProfileCosmetics(enabled: Boolean) {
        context.walunaDataStore.edit {
            it[ENABLE_PROFILE_COSMETICS] = enabled
            it[DISABLE_PROFILE_PERSONALIZATION] = !enabled
        }
    }

    suspend fun setAnimateCosmeticsOnHoverOnly(enabled: Boolean) {
        context.walunaDataStore.edit { it[ANIMATE_COSMETICS_ON_HOVER_ONLY] = enabled }
    }

    suspend fun setAutoSkipIntro(enabled: Boolean) {
        context.walunaDataStore.edit { it[AUTO_SKIP_INTRO] = enabled }
    }

    suspend fun setAutoSkipOutro(enabled: Boolean) {
        context.walunaDataStore.edit { it[AUTO_SKIP_OUTRO] = enabled }
    }

    suspend fun setAutoplayNext(enabled: Boolean) {
        context.walunaDataStore.edit { it[AUTOPLAY_NEXT] = enabled }
    }

    suspend fun setMobileDebugMode(enabled: Boolean) {
        context.walunaDataStore.edit { it[MOBILE_DEBUG_MODE] = enabled }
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
        val SERVER_SELECTION_MODE = stringPreferencesKey("server_selection_mode")
        val SAVED_SERVER_URLS = stringSetPreferencesKey("saved_server_urls")
        val ACTIVE_SERVER_NAME = stringPreferencesKey("active_server_name")
        val ACTIVE_SERVER_ORIGIN = stringPreferencesKey("active_server_origin")
        val ACTIVE_SERVER_PING_MS = intPreferencesKey("active_server_ping_ms")
        val PLAYER_ENGINE = stringPreferencesKey("player_engine")
        val DISABLE_PROFILE_PERSONALIZATION = booleanPreferencesKey("disable_profile_personalization")
        val ENABLE_PROFILE_COSMETICS = booleanPreferencesKey("enable_profile_cosmetics")
        val ANIMATE_COSMETICS_ON_HOVER_ONLY = booleanPreferencesKey("animate_cosmetics_on_hover_only")
        val AUTO_SKIP_INTRO = booleanPreferencesKey("auto_skip_intro")
        val AUTO_SKIP_OUTRO = booleanPreferencesKey("auto_skip_outro")
        val AUTOPLAY_NEXT = booleanPreferencesKey("autoplay_next")
        val MOBILE_DEBUG_MODE = booleanPreferencesKey("mobile_debug_mode")
    }
}
