package app.waluna.server

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.serverDataStore by preferencesDataStore(name = "waluna_server_prefs")

data class ServerSettings(
    val port: Int = 8080,
    val allowLan: Boolean = true,
    val autoStart: Boolean = false,
)

class ServerPreferences(private val context: Context) {
    val state: Flow<ServerSettings> = context.serverDataStore.data.map { prefs ->
        ServerSettings(
            port = (prefs[KEY_PORT] ?: 8080).coerceIn(1024, 65535),
            allowLan = prefs[KEY_ALLOW_LAN] ?: true,
            autoStart = prefs[KEY_AUTO_START] ?: false,
        )
    }

    suspend fun update(port: Int, allowLan: Boolean, autoStart: Boolean) {
        context.serverDataStore.edit {
            it[KEY_PORT] = port.coerceIn(1024, 65535)
            it[KEY_ALLOW_LAN] = allowLan
            it[KEY_AUTO_START] = autoStart
        }
    }

    private companion object {
        val KEY_PORT = intPreferencesKey("server_port")
        val KEY_ALLOW_LAN = booleanPreferencesKey("allow_lan")
        val KEY_AUTO_START = booleanPreferencesKey("auto_start")
    }
}
