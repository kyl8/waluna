package dev.kyl8.waluna.mobile.ui.library

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.domain.model.LibraryState
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepository
import dev.kyl8.waluna.mobile.ui.common.UiState
import dev.kyl8.waluna.mobile.ui.common.userMessage
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class LibraryViewModel(private val repository: WalunaRepository) : ViewModel() {
    private val _state = MutableStateFlow<UiState<LibraryState>>(UiState.Loading)
    val state: StateFlow<UiState<LibraryState>> = _state.asStateFlow()

    private val _hiddenIds = MutableStateFlow<Set<Int>>(emptySet())
    val hiddenIds: StateFlow<Set<Int>> = _hiddenIds.asStateFlow()
    private val committingIds = mutableSetOf<Int>()

    init { refresh() }

    fun refresh() {
        val previous = (_state.value as? UiState.Content)?.value
        _state.value = previous?.let { UiState.Content(it, refreshing = true) } ?: UiState.Loading
        viewModelScope.launch {
            runCatching { repository.library() }
                .onSuccess {
                    _state.value = if (it.anime.isEmpty() && it.history.isEmpty()) UiState.Empty else UiState.Content(it)
                }
                .onFailure {
                    _state.value = previous?.let { value -> UiState.Content(value) } ?: UiState.Error(it.userMessage())
                }
        }
    }

    /** Hides item optimistically so the user can tap Undo before deletion commits. */
    fun stageRemove(id: Int) {
        _hiddenIds.update { it + id }
    }

    fun undoRemove(id: Int) {
        _hiddenIds.update { it - id }
    }

    fun commitAllPendingRemovals() {
        val pending = _hiddenIds.value.toList()
        pending.forEach(::commitRemove)
    }

    fun commitRemove(id: Int) {
        if (id !in _hiddenIds.value || !committingIds.add(id)) return
        viewModelScope.launch {
            runCatching { repository.removeFromLibrary(id) }
                .onSuccess {
                    committingIds.remove(id)
                    _hiddenIds.update { it - id }
                    refresh()
                }
                .onFailure {
                    committingIds.remove(id)
                    _hiddenIds.update { it - id }
                }
        }
    }
}
