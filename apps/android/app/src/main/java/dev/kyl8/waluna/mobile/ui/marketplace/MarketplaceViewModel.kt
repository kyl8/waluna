package dev.kyl8.waluna.mobile.ui.marketplace

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.domain.model.CatalogItemDto
import dev.kyl8.waluna.mobile.domain.model.InstallMarketplaceItemRequest
import dev.kyl8.waluna.mobile.domain.model.MarketplaceRepoDto
import dev.kyl8.waluna.mobile.domain.model.PendingUpdateDto
import dev.kyl8.waluna.mobile.domain.model.StreamingSource
import dev.kyl8.waluna.mobile.domain.model.WalunaPlugin
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class MarketplaceUiState(
    val loading: Boolean = true,
    val busyKey: String? = null,
    val checkingUpdates: Boolean = false,
    val catalog: List<CatalogItemDto> = emptyList(),
    val sources: List<StreamingSource> = emptyList(),
    val plugins: List<WalunaPlugin> = emptyList(),
    val repos: List<MarketplaceRepoDto> = emptyList(),
    val pendingUpdates: List<PendingUpdateDto> = emptyList(),
    val message: String? = null,
    val error: String? = null,
)

class MarketplaceViewModel(private val api: WalunaApiClient) : ViewModel() {
    private val mutableState = MutableStateFlow(MarketplaceUiState())
    val state: StateFlow<MarketplaceUiState> = mutableState.asStateFlow()

    init { load() }

    fun load(silent: Boolean = false) {
        viewModelScope.launch {
            if (!silent) mutableState.value = mutableState.value.copy(loading = true, error = null)
            runCatching {
                coroutineScope {
                    val catalog = async { runCatching { api.marketplaceCatalog().data }.getOrDefault(emptyList()) }
                    val sources = async { runCatching { api.allSources().data }.getOrDefault(emptyList()) }
                    val plugins = async { runCatching { api.plugins().data }.getOrDefault(emptyList()) }
                    val repos = async { runCatching { api.marketplaceRepos().data }.getOrDefault(emptyList()) }
                    val updates = async { runCatching { api.marketplaceUpdates().data }.getOrDefault(emptyList()) }
                    mutableState.value.copy(
                        loading = false,
                        catalog = catalog.await(),
                        sources = sources.await(),
                        plugins = plugins.await(),
                        repos = repos.await(),
                        pendingUpdates = updates.await(),
                        error = null,
                    )
                }
            }.onSuccess { mutableState.value = it }
                .onFailure { mutableState.value = mutableState.value.copy(loading = false, error = it.message ?: "Falha ao carregar Marketplace.") }
        }
    }

    fun install(item: CatalogItemDto) = runBusy("install:${item.kind}:${item.id}", "${item.name} instalado.") {
        api.installMarketplaceItem(
            InstallMarketplaceItemRequest(
                repoId = item.repoId,
                kind = item.kind,
                id = item.id,
                autoUpdate = true,
                manifestUrl = item.manifestUrl,
                payloadUrl = item.payloadUrl,
                sha256 = item.sha256,
            ),
        )
    }

    fun updateItem(kind: String, id: String, name: String) = runBusy("update:$kind:$id", "$name atualizado.") {
        api.applyMarketplaceUpdate(kind, id)
    }

    fun uninstall(kind: String, id: String, name: String) = runBusy("uninstall:$kind:$id", "$name removido.") {
        api.uninstallMarketplaceItem(kind, id)
    }

    fun toggleSource(source: StreamingSource) = runBusy("source:${source.id}", null) {
        api.setSourceEnabled(source.id, !source.enabled)
    }

    fun togglePlugin(plugin: WalunaPlugin) = runBusy("plugin:${plugin.id}", null) {
        api.setPluginEnabled(plugin.id, !plugin.enabled)
    }

    fun addRepo(url: String) = runBusy("add-repo", "Repositório adicionado.") {
        api.addMarketplaceRepo(url)
    }

    fun removeRepo(id: String) = runBusy("remove-repo:$id", "Repositório removido.") {
        api.removeMarketplaceRepo(id)
    }

    fun checkUpdates() {
        if (mutableState.value.checkingUpdates) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(checkingUpdates = true, error = null)
            runCatching { api.checkMarketplaceUpdates() }
                .onSuccess {
                    mutableState.value = mutableState.value.copy(checkingUpdates = false, message = "Verificação concluída.")
                    load(silent = true)
                }
                .onFailure {
                    mutableState.value = mutableState.value.copy(checkingUpdates = false, error = it.message ?: "Falha ao verificar updates.")
                }
        }
    }

    fun clearFeedback() {
        mutableState.value = mutableState.value.copy(message = null, error = null)
    }

    private fun runBusy(key: String, successMessage: String?, block: suspend () -> Unit) {
        if (mutableState.value.busyKey != null) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(busyKey = key, error = null, message = null)
            runCatching { block() }
                .onSuccess {
                    mutableState.value = mutableState.value.copy(busyKey = null, message = successMessage)
                    load(silent = true)
                }
                .onFailure {
                    mutableState.value = mutableState.value.copy(busyKey = null, error = it.message ?: "Operação falhou.")
                }
        }
    }
}
