package dev.kyl8.waluna.mobile.ui.sources

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.domain.model.StreamingSource
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull

data class SourcesState(
    val loading: Boolean = true,
    val busyId: String? = null,
    val items: List<StreamingSource> = emptyList(),
    val message: String? = null,
)

class SourcesViewModel(private val api: WalunaApiClient) : ViewModel() {
    private val mutableState = MutableStateFlow(SourcesState())
    val state: StateFlow<SourcesState> = mutableState.asStateFlow()
    init { load() }

    fun load() {
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(loading = true, message = null)
            runCatching { api.allSources().data.sortedBy(StreamingSource::priority) }
                .onSuccess { mutableState.value = SourcesState(loading = false, items = it) }
                .onFailure { mutableState.value = mutableState.value.copy(loading = false, message = it.message) }
        }
    }

    fun toggle(source: StreamingSource) = action(source.id) {
        api.setSourceEnabled(source.id, !source.enabled)
        "${source.name} ${if (source.enabled) "desativada" else "ativada"}."
    }

    fun connect(source: StreamingSource) = action(source.id) {
        val response = api.startSourceDesktopAuth(source.id)
        requireOk(response, "Não foi possível iniciar o login de ${source.name}.")
        val data = response["data"] as? JsonObject
        (data?.get("message") as? JsonPrimitive)?.contentOrNull
            ?: "A janela de login foi aberta no computador do Waluna."
    }

    fun capture(source: StreamingSource) = action(source.id) {
        val response = api.captureSourceDesktopAuth(source.id)
        requireOk(response, "Não foi possível capturar a sessão de ${source.name}.")
        "Sessão de ${source.name} capturada."
    }

    private fun requireOk(response: JsonObject, fallback: String) {
        val ok = (response["ok"] as? JsonPrimitive)?.booleanOrNull
        if (ok == false) {
            val message = (response["error"] as? JsonPrimitive)?.contentOrNull
                ?: (response["message"] as? JsonPrimitive)?.contentOrNull
                ?: fallback
            error(message)
        }
    }

    private fun action(id: String, block: suspend () -> String) {
        if (mutableState.value.busyId != null) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(busyId = id, message = null)
            runCatching { block() }
                .onSuccess { message ->
                    runCatching { api.allSources().data.sortedBy(StreamingSource::priority) }
                        .onSuccess { mutableState.value = SourcesState(loading = false, items = it, message = message) }
                        .onFailure { mutableState.value = mutableState.value.copy(busyId = null, message = message) }
                }
                .onFailure { mutableState.value = mutableState.value.copy(busyId = null, message = it.message) }
        }
    }
}
