package dev.kyl8.waluna.mobile.data.settings

import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.domain.model.SettingsPatch
import dev.kyl8.waluna.mobile.domain.model.WalunaSettings
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Session-only mirror. Rust/SQLite remains the persistent source of truth. */
class WalunaSettingsStore(private val api: WalunaApiClient) {
    private val mutex = Mutex()
    private val mutableState = MutableStateFlow<WalunaSettings?>(null)
    val state: StateFlow<WalunaSettings?> = mutableState.asStateFlow()

    suspend fun get(force: Boolean = false): WalunaSettings {
        if (!force) mutableState.value?.let { return it }
        return mutex.withLock {
            if (!force) mutableState.value?.let { return@withLock it }
            api.appSettings().also { mutableState.value = it }
        }
    }

    suspend fun patch(patch: SettingsPatch): WalunaSettings = mutex.withLock {
        api.patchAppSettings(patch).also { mutableState.value = it }
    }

    fun clearSession() {
        mutableState.value = null
    }
}
