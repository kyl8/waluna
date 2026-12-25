package dev.kyl8.waluna.mobile.ui.calendar

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.domain.model.AiringCalendarResponse
import dev.kyl8.waluna.mobile.domain.model.AiringSeason
import dev.kyl8.waluna.mobile.domain.model.LibraryAnime
import dev.kyl8.waluna.mobile.domain.model.SeasonSelection
import dev.kyl8.waluna.mobile.domain.model.currentSeasonSelection
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepository
import dev.kyl8.waluna.mobile.ui.common.UiState
import dev.kyl8.waluna.mobile.ui.common.userMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

class CalendarViewModel(private val repository: WalunaRepository) : ViewModel() {
    private val _selection = MutableStateFlow(currentSeasonSelection())
    val selection: StateFlow<SeasonSelection> = _selection.asStateFlow()
    private val _state = MutableStateFlow<UiState<AiringCalendarResponse>>(UiState.Loading)
    val state: StateFlow<UiState<AiringCalendarResponse>> = _state.asStateFlow()
    private val _libraryById = MutableStateFlow<Map<Int, LibraryAnime>>(emptyMap())
    val libraryById: StateFlow<Map<Int, LibraryAnime>> = _libraryById.asStateFlow()
    private var loadJob: Job? = null

    init { load() }

    fun previous() { _selection.value = move(_selection.value, -1); load() }
    fun next() { _selection.value = move(_selection.value, 1); load() }
    fun resetToCurrent() {
        val current = currentSeasonSelection()
        if (_selection.value == current) return
        _selection.value = current
        load()
    }
    fun select(season: AiringSeason) {
        if (_selection.value.season == season) return
        _selection.value = _selection.value.copy(season = season)
        load()
    }

    fun load() {
        loadJob?.cancel()
        loadJob = viewModelScope.launch {
            _state.value = UiState.Loading
            runCatching {
                coroutineScope {
                    val cal = async { repository.calendar(_selection.value) }
                    val lib = async { runCatching { repository.library().anime.associateBy { it.anilistId } }.getOrDefault(emptyMap()) }
                    cal.await() to lib.await()
                }
            }.onSuccess { (cal, lib) ->
                _libraryById.value = lib
                _state.value = if (cal.data.isEmpty()) UiState.Empty else UiState.Content(cal)
            }.onFailure {
                if (it is CancellationException) throw it
                _state.value = UiState.Error(it.userMessage())
            }
        }
    }

    private fun move(value: SeasonSelection, direction: Int): SeasonSelection {
        val all = AiringSeason.entries
        val raw = all.indexOf(value.season) + direction
        return when {
            raw < 0 -> SeasonSelection(AiringSeason.FALL, value.year - 1)
            raw >= all.size -> SeasonSelection(AiringSeason.WINTER, value.year + 1)
            else -> SeasonSelection(all[raw], value.year)
        }
    }
}
