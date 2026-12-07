package dev.kyl8.waluna.mobile.ui.details

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.data.external.ExternalContentStore
import dev.kyl8.waluna.mobile.data.external.sourceInfoFallback
import dev.kyl8.waluna.mobile.data.external.toAnimeBundle
import dev.kyl8.waluna.mobile.domain.model.AnimeDetailsBundle
import dev.kyl8.waluna.mobile.domain.model.SourceEpisode
import dev.kyl8.waluna.mobile.ui.common.UiState
import dev.kyl8.waluna.mobile.ui.common.userMessage
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

class ExternalDetailsViewModel(
    private val selectionKey: String,
    private val api: WalunaApiClient,
    private val store: ExternalContentStore,
) : ViewModel() {
    private val mutableState = MutableStateFlow<UiState<AnimeDetailsBundle>>(UiState.Loading)
    val state: StateFlow<UiState<AnimeDetailsBundle>> = mutableState.asStateFlow()

    init { load() }

    fun load() = viewModelScope.launch {
        mutableState.value = UiState.Loading
        runCatching {
            val selection = store.get(selectionKey) ?: error("Resultado externo expirou. Pesquise novamente.")
            val loaded = if (selection.info != null) {
                selection
            } else {
                val infoResponse = runCatching { api.externalInfo(selection.item) }.getOrNull()
                val info = infoResponse?.data?.takeIf { infoResponse.ok } ?: selection.item.sourceInfoFallback()
                val episodeResponse = api.externalEpisodes(selection.item.sourceId, info)
                if (!episodeResponse.ok) error(episodeResponse.error ?: "A source não retornou episódios.")
                store.update(selectionKey, info, episodeResponse.episodes)
                requireNotNull(store.get(selectionKey))
            }
            val displayEpisodes = firstPlayableListing(loaded.item.sourceId, loaded.episodes)
            loaded.copy(episodes = displayEpisodes).toAnimeBundle()
        }.onSuccess { mutableState.value = UiState.Content(it) }
            .onFailure { mutableState.value = UiState.Error(it.userMessage()) }
    }

    private suspend fun firstPlayableListing(
        sourceId: String,
        entries: List<SourceEpisode>,
        depth: Int = 0,
    ): List<SourceEpisode> {
        val playable = entries.filterNot(SourceEpisode::isDirectoryEntry)
        if (playable.isNotEmpty() || depth >= MAX_DIRECTORY_DEPTH) {
            return playable.distinctBy(SourceEpisode::id).sortedBy(SourceEpisode::number)
        }
        for (entry in entries.filter(SourceEpisode::isDirectoryEntry).take(MAX_DIRECTORY_ENTRIES)) {
            val response = runCatching { api.sourceDirectoryEpisodes(sourceId, entry) }.getOrNull()
            if (response?.ok == true && response.episodes.isNotEmpty()) {
                val nested = firstPlayableListing(sourceId, response.episodes, depth + 1)
                if (nested.isNotEmpty()) return nested
            }
        }
        return emptyList()
    }

    companion object {
        private const val MAX_DIRECTORY_DEPTH = 5
        private const val MAX_DIRECTORY_ENTRIES = 500
    }
}
