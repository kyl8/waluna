package dev.kyl8.waluna.mobile.ui.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.data.settings.WalunaSettingsStore
import dev.kyl8.waluna.mobile.domain.model.ContentSettingsPatch
import dev.kyl8.waluna.mobile.domain.model.PlaybackSettingsPatch
import dev.kyl8.waluna.mobile.domain.model.SettingsPatch
import dev.kyl8.waluna.mobile.domain.model.WalunaSettings
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class SettingsUiState(
    val loading: Boolean = true,
    val saving: Boolean = false,
    val settings: WalunaSettings? = null,
    val error: String? = null,
)

class SettingsViewModel(
    private val store: WalunaSettingsStore,
    private val repository: WalunaRepository,
) : ViewModel() {
    private val mutableState = MutableStateFlow(SettingsUiState())
    val state: StateFlow<SettingsUiState> = mutableState.asStateFlow()

    init { refresh() }

    fun refresh() = viewModelScope.launch {
        mutableState.value = mutableState.value.copy(loading = true, error = null)
        runCatching { store.get(force = true) }
            .onSuccess { mutableState.value = SettingsUiState(settings = it, loading = false) }
            .onFailure { mutableState.value = mutableState.value.copy(loading = false, error = it.message ?: "Não foi possível carregar as configurações.") }
    }

    fun setHideAdultContent(value: Boolean) = update(SettingsPatch(content = ContentSettingsPatch(hideAdultContent = value)))
    fun setEnableStreaming(value: Boolean) = update(SettingsPatch(content = ContentSettingsPatch(enableStreaming = value)))
    fun setPreferredAudio(value: String) = update(SettingsPatch(content = ContentSettingsPatch(preferredAudio = value)))
    fun setAutoplay(value: Boolean) = update(SettingsPatch(playback = PlaybackSettingsPatch(autoplay = value)))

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
                .onSuccess { mutableState.value = SettingsUiState(settings = it, loading = false) }
                .onFailure { mutableState.value = mutableState.value.copy(saving = false, error = it.message ?: "Não foi possível salvar.") }
        }
    }
}
