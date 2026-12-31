package dev.kyl8.waluna.mobile.ui.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.data.settings.WalunaSettingsStore
import dev.kyl8.waluna.mobile.domain.model.ApiKeyStatusDto
import dev.kyl8.waluna.mobile.domain.model.ContentSettingsPatch
import dev.kyl8.waluna.mobile.domain.model.CosmeticsSettingsPatch
import dev.kyl8.waluna.mobile.domain.model.OstCacheStatsDto
import dev.kyl8.waluna.mobile.domain.model.OstSettingsPatch
import dev.kyl8.waluna.mobile.domain.model.PlaybackSettingsPatch
import dev.kyl8.waluna.mobile.domain.model.SettingsPatch
import dev.kyl8.waluna.mobile.domain.model.TorrentProviderConfig
import dev.kyl8.waluna.mobile.domain.model.WalunaSettings
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepository
import dev.kyl8.waluna.mobile.player.OstPlayerController
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class SettingsUiState(
    val loading: Boolean = true,
    val saving: Boolean = false,
    val settings: WalunaSettings? = null,
    val ostCacheStats: OstCacheStatsDto = OstCacheStatsDto(),
    val clearingOstCache: Boolean = false,
    val apiKeys: ApiKeyStatusDto = ApiKeyStatusDto(),
    val torrentProvider: TorrentProviderConfig = TorrentProviderConfig(),
    val apiKeyBusy: String? = null,
    val apiKeyFeedback: String? = null,
    val apiKeyIsError: Boolean = false,
    val error: String? = null,
)

class SettingsViewModel(
    private val store: WalunaSettingsStore,
    private val repository: WalunaRepository,
    private val api: WalunaApiClient,
    private val ostController: OstPlayerController,
) : ViewModel() {
    private val mutableState = MutableStateFlow(SettingsUiState())
    val state: StateFlow<SettingsUiState> = mutableState.asStateFlow()

    init { refresh() }

    fun refresh() = viewModelScope.launch {
        mutableState.value = mutableState.value.copy(loading = true, error = null)
        runCatching {
            coroutineScope {
                val settingsDeferred = async { store.get(force = true) }
                val keysDeferred = async { runCatching { api.apiKeysStatus() }.getOrDefault(ApiKeyStatusDto()) }
                val torrentDeferred = async { runCatching { api.torrentProviderConfig() }.getOrDefault(TorrentProviderConfig()) }
                val ostStatsDeferred = async { runCatching { api.ostCacheStats() }.getOrDefault(OstCacheStatsDto()) }
                mutableState.value = mutableState.value.copy(
                    ostCacheStats = ostStatsDeferred.await(),
                )
                Triple(settingsDeferred.await(), keysDeferred.await(), torrentDeferred.await())
            }
        }
            .onSuccess { (settings, keys, torrentCfg) ->
                mutableState.value = mutableState.value.copy(
                    settings = settings,
                    apiKeys = keys,
                    torrentProvider = torrentCfg,
                    loading = false,
                    error = null,
                )
            }
            .onFailure {
                mutableState.value = mutableState.value.copy(
                    loading = false,
                    error = it.message ?: "Não foi possível carregar as configurações.",
                )
            }
    }

    fun setHideAdultContent(value: Boolean) = update(SettingsPatch(content = ContentSettingsPatch(hideAdultContent = value)))
    fun setEnableStreaming(value: Boolean) = update(SettingsPatch(content = ContentSettingsPatch(enableStreaming = value)))
    fun setPreferredAudio(value: String) = update(SettingsPatch(content = ContentSettingsPatch(preferredAudio = value)))
    fun setAutoplay(value: Boolean) = update(SettingsPatch(playback = PlaybackSettingsPatch(autoplay = value)))
    fun setEnableProfileCosmetics(value: Boolean) = update(SettingsPatch(cosmetics = CosmeticsSettingsPatch(enableProfileCosmetics = value)))
    fun setAnimateCosmeticsOnHoverOnly(value: Boolean) = update(SettingsPatch(cosmetics = CosmeticsSettingsPatch(animateCosmeticsOnHoverOnly = value)))
    fun setEnableOstPlayer(value: Boolean) {
        if (!value) ostController.close()
        update(SettingsPatch(ost = OstSettingsPatch(enableOstPlayer = value)))
    }
    fun setOstCacheMaxMb(value: Int) = update(SettingsPatch(ost = OstSettingsPatch(ostCacheMaxMb = value)))
    fun clearOstCache() {
        if (mutableState.value.clearingOstCache) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(clearingOstCache = true, error = null)
            runCatching {
                api.clearOstCache()
                api.ostCacheStats()
            }
                .onSuccess { stats ->
                    mutableState.value = mutableState.value.copy(
                        ostCacheStats = stats,
                        clearingOstCache = false,
                    )
                }
                .onFailure {
                    mutableState.value = mutableState.value.copy(
                        clearingOstCache = false,
                        error = it.message ?: "Não foi possível limpar o cache de trilhas.",
                    )
                }
        }
    }

    fun testApiKey(provider: String, key: String) {
        if (mutableState.value.apiKeyBusy != null) return
        val cleaned = key.trim()
        if (cleaned.isBlank()) {
            mutableState.value = mutableState.value.copy(
                apiKeyFeedback = "Informe uma chave para testar.",
                apiKeyIsError = true,
            )
            return
        }
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(
                apiKeyBusy = "test:$provider",
                apiKeyFeedback = null,
                apiKeyIsError = false,
            )
            runCatching { api.testApiKey(provider, cleaned) }
                .onSuccess { res ->
                    val label = if (provider == "tmdb") "TMDB" else "Fanart.tv"
                    mutableState.value = mutableState.value.copy(
                        apiKeyBusy = null,
                        apiKeyFeedback = if (res.ok) "Chave $label válida!" else (res.error ?: "Chave $label inválida."),
                        apiKeyIsError = !res.ok,
                    )
                }
                .onFailure {
                    mutableState.value = mutableState.value.copy(
                        apiKeyBusy = null,
                        apiKeyFeedback = it.message ?: "Falha ao testar a chave.",
                        apiKeyIsError = true,
                    )
                }
        }
    }

    fun saveApiKey(provider: String, key: String, onSaved: () -> Unit = {}) {
        if (mutableState.value.apiKeyBusy != null) return
        val cleaned = key.trim()
        if (cleaned.isBlank()) {
            mutableState.value = mutableState.value.copy(
                apiKeyFeedback = "Digite uma chave válida antes de salvar.",
                apiKeyIsError = true,
            )
            return
        }
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(
                apiKeyBusy = "save:$provider",
                apiKeyFeedback = null,
                apiKeyIsError = false,
            )
            runCatching {
                val updated = if (provider == "tmdb") {
                    api.updateApiKeys(tmdb = cleaned, includeTmdb = true)
                } else {
                    api.updateApiKeys(fanartTv = cleaned, includeFanartTv = true)
                }
                repository.clearSessionCache()
                updated
            }
                .onSuccess { status ->
                    val label = if (provider == "tmdb") "TMDB" else "Fanart.tv"
                    mutableState.value = mutableState.value.copy(
                        apiKeys = status,
                        apiKeyBusy = null,
                        apiKeyFeedback = "Chave $label salva e cache atualizado.",
                        apiKeyIsError = false,
                    )
                    onSaved()
                }
                .onFailure {
                    mutableState.value = mutableState.value.copy(
                        apiKeyBusy = null,
                        apiKeyFeedback = it.message ?: "Não foi possível salvar a chave.",
                        apiKeyIsError = true,
                    )
                }
        }
    }

    fun setTorrentProvider(provider: String) {
        if (mutableState.value.apiKeyBusy != null) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(apiKeyBusy = "torrent:provider", apiKeyFeedback = null)
            runCatching { api.updateTorrentProviderConfig(provider = provider) }
                .onSuccess { cfg ->
                    mutableState.value = mutableState.value.copy(
                        torrentProvider = cfg,
                        apiKeyBusy = null,
                        apiKeyFeedback = "Provedor de torrents alterado para ${if (provider == "nekobt") "nekoBT" else "Nyaa"}.",
                        apiKeyIsError = false,
                    )
                }
                .onFailure {
                    mutableState.value = mutableState.value.copy(
                        apiKeyBusy = null,
                        apiKeyFeedback = it.message ?: "Não foi possível alterar o provedor.",
                        apiKeyIsError = true,
                    )
                }
        }
    }

    fun testNekoBtKey(key: String) {
        if (mutableState.value.apiKeyBusy != null) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(apiKeyBusy = "test:nekobt", apiKeyFeedback = null)
            runCatching { api.testNekoBtApiKey(key) }
                .onSuccess { (ok, msg) ->
                    mutableState.value = mutableState.value.copy(
                        apiKeyBusy = null,
                        apiKeyFeedback = msg,
                        apiKeyIsError = !ok,
                    )
                }
                .onFailure {
                    mutableState.value = mutableState.value.copy(
                        apiKeyBusy = null,
                        apiKeyFeedback = it.message ?: "Falha ao testar chave nekoBT.",
                        apiKeyIsError = true,
                    )
                }
        }
    }

    fun saveNekoBtKey(key: String, onSaved: () -> Unit = {}) {
        if (mutableState.value.apiKeyBusy != null) return
        val cleaned = key.trim()
        if (cleaned.isBlank()) {
            mutableState.value = mutableState.value.copy(
                apiKeyFeedback = "Digite a API key do nekoBT antes de salvar.",
                apiKeyIsError = true,
            )
            return
        }
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(apiKeyBusy = "save:nekobt", apiKeyFeedback = null)
            runCatching { api.updateTorrentProviderConfig(provider = "nekobt", fallbackEnabled = true, apiKey = cleaned) }
                .onSuccess { cfg ->
                    mutableState.value = mutableState.value.copy(
                        torrentProvider = cfg,
                        apiKeyBusy = null,
                        apiKeyFeedback = "Chave nekoBT salva e ativada.",
                        apiKeyIsError = false,
                    )
                    onSaved()
                }
                .onFailure {
                    mutableState.value = mutableState.value.copy(
                        apiKeyBusy = null,
                        apiKeyFeedback = it.message ?: "Não foi possível salvar a chave nekoBT.",
                        apiKeyIsError = true,
                    )
                }
        }
    }

    fun removeNekoBtKey() {
        if (mutableState.value.apiKeyBusy != null) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(apiKeyBusy = "remove:nekobt", apiKeyFeedback = null)
            runCatching { api.updateTorrentProviderConfig(clearApiKey = true) }
                .onSuccess { cfg ->
                    mutableState.value = mutableState.value.copy(
                        torrentProvider = cfg,
                        apiKeyBusy = null,
                        apiKeyFeedback = "Chave nekoBT removida.",
                        apiKeyIsError = false,
                    )
                }
                .onFailure {
                    mutableState.value = mutableState.value.copy(
                        apiKeyBusy = null,
                        apiKeyFeedback = it.message ?: "Não foi possível remover a chave nekoBT.",
                        apiKeyIsError = true,
                    )
                }
        }
    }

    fun removeApiKey(provider: String) {
        if (mutableState.value.apiKeyBusy != null) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(
                apiKeyBusy = "remove:$provider",
                apiKeyFeedback = null,
                apiKeyIsError = false,
            )
            runCatching {
                val updated = if (provider == "tmdb") {
                    api.updateApiKeys(tmdb = null, includeTmdb = true)
                } else {
                    api.updateApiKeys(fanartTv = null, includeFanartTv = true)
                }
                repository.clearSessionCache()
                updated
            }
                .onSuccess { status ->
                    val label = if (provider == "tmdb") "TMDB" else "Fanart.tv"
                    mutableState.value = mutableState.value.copy(
                        apiKeys = status,
                        apiKeyBusy = null,
                        apiKeyFeedback = "Chave $label removida.",
                        apiKeyIsError = false,
                    )
                }
                .onFailure {
                    mutableState.value = mutableState.value.copy(
                        apiKeyBusy = null,
                        apiKeyFeedback = it.message ?: "Não foi possível remover a chave.",
                        apiKeyIsError = true,
                    )
                }
        }
    }

    private fun update(patch: SettingsPatch) {
        if (mutableState.value.saving) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(saving = true, error = null)
            runCatching {
                val updated = store.patch(patch)
                if (patch.content?.hideAdultContent != null) {
                    repository.clearSessionCache()
                }
                updated
            }
                .onSuccess { mutableState.value = mutableState.value.copy(settings = it, saving = false, loading = false) }
                .onFailure { mutableState.value = mutableState.value.copy(saving = false, error = it.message ?: "Não foi possível salvar.") }
        }
    }
}
