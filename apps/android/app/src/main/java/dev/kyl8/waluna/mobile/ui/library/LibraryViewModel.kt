package dev.kyl8.waluna.mobile.ui.library

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.domain.model.FullLibraryPatchRequest
import dev.kyl8.waluna.mobile.domain.model.LibraryAnime
import dev.kyl8.waluna.mobile.domain.model.LibraryState
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepository
import dev.kyl8.waluna.mobile.ui.common.UiState
import dev.kyl8.waluna.mobile.ui.common.userMessage
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

enum class LibraryRemovalMode {
    DISMISS_CONTINUE_WATCHING,
    REMOVE_FROM_LIBRARY,
}

class LibraryViewModel(private val repository: WalunaRepository) : ViewModel() {
    private val _state = MutableStateFlow<UiState<LibraryState>>(
        repository.cachedLibrarySnapshot()?.let { UiState.Content(it) } ?: UiState.Loading,
    )
    val state: StateFlow<UiState<LibraryState>> = _state.asStateFlow()

    private val _continueWatching = MutableStateFlow<List<LibraryAnime>>(
        repository.cachedContinueWatchingSnapshot().orEmpty(),
    )
    val continueWatching: StateFlow<List<LibraryAnime>> = _continueWatching.asStateFlow()

    private val _hiddenKeys = MutableStateFlow<Set<String>>(emptySet())
    val hiddenKeys: StateFlow<Set<String>> = _hiddenKeys.asStateFlow()
    private val _savingId = MutableStateFlow<Int?>(null)
    val savingId: StateFlow<Int?> = _savingId.asStateFlow()
    private val _logoByAnimeId = MutableStateFlow<Map<Int, String?>>(repository.cachedLogoSnapshot())
    val logoByAnimeId: StateFlow<Map<Int, String?>> = _logoByAnimeId.asStateFlow()

    private val pendingRemovals = mutableMapOf<String, Pair<Int, LibraryRemovalMode>>()
    private val committingKeys = mutableSetOf<String>()
    private val fetchingLogos = mutableSetOf<Int>()

    init { refresh(forceRefresh = false) }

    fun refresh(forceRefresh: Boolean = true) {
        val previous = (_state.value as? UiState.Content)?.value
        if (forceRefresh && previous != null) {
            _state.value = UiState.Content(previous, refreshing = true)
        } else if (previous == null) {
            _state.value = UiState.Loading
        }
        viewModelScope.launch {
            runCatching {
                coroutineScope {
                    val lib = async { repository.library(forceRefresh = forceRefresh) }
                    val cont = async { runCatching { repository.continueWatching(forceRefresh = forceRefresh) }.getOrDefault(emptyList()) }
                    lib.await() to cont.await()
                }
            }
                .onSuccess { (libraryState, contItems) ->
                    _continueWatching.value = contItems
                    _logoByAnimeId.update { repository.cachedLogoSnapshot() + it }
                    val priorityIds = (contItems.take(3) + libraryState.anime.take(2))
                        .map { it.anilistId }
                        .distinct()
                    priorityIds.forEach(::ensureLogo)
                    _state.value = if (libraryState.anime.isEmpty() && libraryState.history.isEmpty() && contItems.isEmpty()) {
                        UiState.Empty
                    } else {
                        UiState.Content(libraryState)
                    }
                }
                .onFailure {
                    _state.value = previous?.let { value -> UiState.Content(value) } ?: UiState.Error(it.userMessage())
                }
        }
    }

    fun ensureLogo(anilistId: Int) {
        if (anilistId <= 0 || anilistId in _logoByAnimeId.value || !fetchingLogos.add(anilistId)) return
        viewModelScope.launch {
            val logo = runCatching { repository.animeArtworkDetails(anilistId)?.logoUrl }.getOrNull()
            _logoByAnimeId.update { it + (anilistId to logo) }
            fetchingLogos.remove(anilistId)
        }
    }

    fun incrementEpisode(anime: LibraryAnime) {
        if (_savingId.value != null) return
        val currentWatched = (anime.episodesWatched ?: anime.progress.watchedEpisodes.size).coerceAtLeast(0)
        val total = anime.totalEpisodes?.takeIf { it > 0 }
        val nextWatched = if (total != null) (currentWatched + 1).coerceAtMost(total) else currentWatched + 1
        val nextStatus = if (total != null && nextWatched >= total) "completed" else anime.status.ifBlank { "watching" }
        saveEntry(
            anilistId = anime.anilistId,
            patch = FullLibraryPatchRequest(
                status = nextStatus,
                favorite = anime.favorite,
                episodesWatched = nextWatched,
            ),
        )
    }

    fun saveEntry(anilistId: Int, patch: FullLibraryPatchRequest, onDone: () -> Unit = {}) {
        if (_savingId.value != null) return
        _savingId.value = anilistId
        viewModelScope.launch {
            runCatching { repository.updateLibraryAnimeFull(anilistId, patch) }
                .onSuccess { updated ->
                    val current = (_state.value as? UiState.Content)?.value
                    if (current != null) {
                        val nextAnime = current.anime.map { if (it.anilistId == updated.anilistId) updated else it }
                        _state.value = UiState.Content(current.copy(anime = nextAnime))
                    }
                    onDone()
                }
            _savingId.value = null
        }
    }

    fun removeEntryImmediately(anilistId: Int, onDone: () -> Unit = {}) {
        if (_savingId.value != null) return
        _savingId.value = anilistId
        viewModelScope.launch {
            runCatching { repository.removeFromLibrary(anilistId) }
                .onSuccess {
                    onDone()
                    refresh()
                }
            _savingId.value = null
        }
    }

    fun stageRemove(key: String, anilistId: Int, mode: LibraryRemovalMode) {
        pendingRemovals[key] = anilistId to mode
        _hiddenKeys.update { it + key }
    }

    fun undoRemove(key: String) {
        pendingRemovals.remove(key)
        _hiddenKeys.update { it - key }
    }

    fun commitAllPendingRemovals() {
        pendingRemovals.keys.toList().forEach(::commitRemove)
    }

    fun commitRemove(key: String) {
        val target = pendingRemovals.remove(key) ?: return
        if (!committingKeys.add(key)) return
        viewModelScope.launch {
            runCatching {
                when (target.second) {
                    LibraryRemovalMode.DISMISS_CONTINUE_WATCHING -> repository.dismissContinueWatching(target.first)
                    LibraryRemovalMode.REMOVE_FROM_LIBRARY -> repository.removeFromLibrary(target.first)
                }
            }.onSuccess {
                committingKeys.remove(key)
                _hiddenKeys.update { it - key }
                refresh()
            }.onFailure {
                committingKeys.remove(key)
                _hiddenKeys.update { it - key }
            }
        }
    }
}
