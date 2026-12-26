package dev.kyl8.waluna.mobile.ui.sources

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.domain.model.StreamingSource
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull

data class SourcesState(
    val loading: Boolean = true,
    val busyId: String? = null,
    val items: List<StreamingSource> = emptyList(),
    val authenticatedIds: Set<String> = emptySet(),
    val message: String? = null,
)

class SourcesViewModel(private val api: WalunaApiClient) : ViewModel() {
    private val mutableState = MutableStateFlow(SourcesState())
    val state: StateFlow<SourcesState> = mutableState.asStateFlow()

    init { load() }

    fun load() {
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(loading = true, message = null)
            runCatching {
                coroutineScope {
                    val sources = async { api.allSources().data.sortedBy(StreamingSource::priority) }
                    val auth = async { runCatching { extractAuthenticatedIds(api.sourceAuthStatuses()) }.getOrDefault(emptySet()) }
                    sources.await() to auth.await()
                }
            }.onSuccess { (items, authed) ->
                mutableState.value = SourcesState(loading = false, items = items, authenticatedIds = authed)
            }.onFailure {
                mutableState.value = mutableState.value.copy(loading = false, message = it.message)
            }
        }
    }

    fun toggle(source: StreamingSource) = action(source.id) {
        api.setSourceEnabled(source.id, !source.enabled)
        "${source.name} ${if (source.enabled) "desativada" else "ativada"}."
    }

    fun disconnectAuth(source: StreamingSource) = action(source.id) {
        val targetId = source.authSessionSource?.takeIf(String::isNotBlank) ?: source.id
        val response = api.removeSourceAuth(targetId)
        requireOk(response, "Não foi possível desconectar ${source.name}.")
        "Sessão de ${source.name} desconectada."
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

    private fun extractAuthenticatedIds(payload: JsonObject): Set<String> =
        parseAuthenticatedSourceIds(payload)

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
                    runCatching {
                        coroutineScope {
                            val sources = async { api.allSources().data.sortedBy(StreamingSource::priority) }
                            val auth = async { runCatching { extractAuthenticatedIds(api.sourceAuthStatuses()) }.getOrDefault(emptySet()) }
                            sources.await() to auth.await()
                        }
                    }.onSuccess { (items, authed) ->
                        mutableState.value = SourcesState(loading = false, items = items, authenticatedIds = authed, message = message)
                    }.onFailure {
                        mutableState.value = mutableState.value.copy(busyId = null, message = message)
                    }
                }
                .onFailure { mutableState.value = mutableState.value.copy(busyId = null, message = it.message) }
        }
    }
}

internal fun parseAuthenticatedSourceIds(payload: JsonObject): Set<String> {
    val arr = payload["data"] as? JsonArray ?: return emptySet()
    val out = hashSetOf<String>()
    for (item in arr) {
        val obj = item as? JsonObject ?: continue
        val id = (obj["sourceId"] ?: obj["source_id"] ?: obj["id"])
            ?.let { (it as? JsonPrimitive)?.contentOrNull }
            ?.takeIf(String::isNotBlank)
            ?: continue
        val boolFlag = (obj["connected"] ?: obj["authenticated"] ?: obj["hasSession"] ?: obj["has_session"])
            ?.let { (it as? JsonPrimitive)?.booleanOrNull }
            ?: false
        val statusConnected = (obj["status"] as? JsonPrimitive)?.contentOrNull
            .equals("connected", ignoreCase = true)
        if (boolFlag || statusConnected) {
            out.add(id)
            val sharedId = (obj["authSessionSource"] ?: obj["auth_session_source"])
                ?.let { (it as? JsonPrimitive)?.contentOrNull }
                ?.takeIf(String::isNotBlank)
            if (sharedId != null) out.add(sharedId)
        }
    }
    return out
}
