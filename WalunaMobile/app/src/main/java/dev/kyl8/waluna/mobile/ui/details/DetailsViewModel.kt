package dev.kyl8.waluna.mobile.ui.details

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.domain.model.AnimeDetailsBundle
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepository
import dev.kyl8.waluna.mobile.core.prefetch.PrefetchManager
import dev.kyl8.waluna.mobile.ui.common.UiState
import dev.kyl8.waluna.mobile.ui.common.userMessage
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

class DetailsViewModel(
    private val id: Int,
    private val repository: WalunaRepository,
    private val prefetch: PrefetchManager,
) : ViewModel() {
    private val _state = MutableStateFlow<UiState<AnimeDetailsBundle>>(UiState.Loading)
    val state: StateFlow<UiState<AnimeDetailsBundle>> = _state.asStateFlow()
    private val _actionPending = MutableStateFlow(false)
    val actionPending: StateFlow<Boolean> = _actionPending.asStateFlow()
    private val _actionError = MutableStateFlow<String?>(null)
    val actionError: StateFlow<String?> = _actionError.asStateFlow()
    init {
        viewModelScope.launch {
            repository.cachedDetails(id)?.let {
                _state.value = UiState.Content(it)
                prefetch.detailsReady(it)
            }
            loadContent(showLoading = _state.value !is UiState.Content<*>)
        }
    }

    fun load() = viewModelScope.launch {
        loadContent(showLoading = _state.value !is UiState.Content<*>)
    }

    private suspend fun loadContent(showLoading: Boolean) {
        val previous = (_state.value as? UiState.Content)?.value
        if (showLoading) _state.value = UiState.Loading
        runCatching { repository.details(id, forceRefresh = false) }
            .onSuccess {
                _state.value = UiState.Content(it)
                prefetch.detailsReady(it)
            }
            .onFailure {
                _state.value = previous?.let { value -> UiState.Content(value) } ?: UiState.Error(it.userMessage())
            }
    }


    fun toggleFavorite() = mutateLibrary { bundle ->
        val current = bundle.libraryItem
        if (current == null) {
            repository.addToLibrary(bundle.anime, status = "favorite", favorite = true)
        } else {
            val next = !current.favorite
            repository.updateLibraryAnime(
                id = bundle.anime.anilistId,
                status = if (next) "favorite" else if (current.status == "favorite") "watching" else current.status,
                favorite = next,
            )
        }
    }

    fun addToPlanned() = mutateLibrary { bundle ->
        val current = bundle.libraryItem
        if (current == null) repository.addToLibrary(bundle.anime, status = "planned")
        else if (current.status == "planned") current
        else repository.updateLibraryAnime(bundle.anime.anilistId, status = "planned")
    }

    fun clearActionError() {
        _actionError.value = null
    }

    private fun mutateLibrary(block: suspend (AnimeDetailsBundle) -> dev.kyl8.waluna.mobile.domain.model.LibraryAnime) {
        if (_actionPending.value) return
        val current = (_state.value as? UiState.Content)?.value ?: return
        viewModelScope.launch {
            _actionPending.value = true
            _actionError.value = null
            runCatching { block(current) }
                .onSuccess { item -> _state.value = UiState.Content(current.copy(libraryItem = item)) }
                .onFailure { error -> _actionError.value = error.userMessage() }
            _actionPending.value = false
        }
    }
}
