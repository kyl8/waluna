package dev.kyl8.waluna.mobile.ui.plugins

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.domain.model.WalunaPlugin
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class PluginsState(
    val loading: Boolean = true,
    val busyId: String? = null,
    val items: List<WalunaPlugin> = emptyList(),
    val message: String? = null,
)

class PluginsViewModel(private val api: WalunaApiClient) : ViewModel() {
    private val mutableState = MutableStateFlow(PluginsState())
    val state: StateFlow<PluginsState> = mutableState.asStateFlow()

    init { load() }

    fun load() = viewModelScope.launch {
        mutableState.value = mutableState.value.copy(loading = true, message = null)
        runCatching { api.plugins().data }
            .onSuccess { mutableState.value = PluginsState(loading = false, items = it) }
            .onFailure { mutableState.value = mutableState.value.copy(loading = false, message = it.message) }
    }

    fun toggle(plugin: WalunaPlugin) {
        if (mutableState.value.busyId != null || mutableState.value.loading) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(busyId = plugin.id, message = null)
            runCatching { api.setPluginEnabled(plugin.id, !plugin.enabled); api.plugins().data }
                .onSuccess { mutableState.value = PluginsState(loading = false, items = it) }
                .onFailure { mutableState.value = mutableState.value.copy(busyId = null, message = it.message) }
        }
    }

    fun reload() {
        if (mutableState.value.loading || mutableState.value.busyId != null) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(loading = true, message = null)
            runCatching { api.reloadPlugins(); api.plugins().data }
                .onSuccess { mutableState.value = PluginsState(loading = false, items = it, message = "Plugins recarregados.") }
                .onFailure { mutableState.value = mutableState.value.copy(loading = false, message = it.message) }
        }
    }
}
