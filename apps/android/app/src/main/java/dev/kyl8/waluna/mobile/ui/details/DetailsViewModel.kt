package dev.kyl8.waluna.mobile.ui.details

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.core.prefetch.PrefetchManager
import dev.kyl8.waluna.mobile.data.settings.WalunaSettingsStore
import dev.kyl8.waluna.mobile.domain.model.AnimeDetailsBundle
import dev.kyl8.waluna.mobile.domain.model.FullLibraryPatchRequest
import dev.kyl8.waluna.mobile.domain.model.OstAnimeDataDto
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepository
import dev.kyl8.waluna.mobile.ui.common.UiState
import dev.kyl8.waluna.mobile.ui.common.userMessage
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

class DetailsViewModel(
    private val id: Int,
    private val repository: WalunaRepository,
    private val prefetch: PrefetchManager,
    private val api: WalunaApiClient,
    private val settingsStore: WalunaSettingsStore,
) : ViewModel() {
    private val _state = MutableStateFlow<UiState<AnimeDetailsBundle>>(UiState.Loading)
    val state: StateFlow<UiState<AnimeDetailsBundle>> = _state.asStateFlow()
    private val _ostData = MutableStateFlow<OstAnimeDataDto?>(null)
    val ostData: StateFlow<OstAnimeDataDto?> = _ostData.asStateFlow()
    private var ostLoadedForId: Int? = null
    private val _actionPending = MutableStateFlow(false)
    val actionPending: StateFlow<Boolean> = _actionPending.asStateFlow()
    private val _actionError = MutableStateFlow<String?>(null)
    val actionError: StateFlow<String?> = _actionError.asStateFlow()
    private val _entitySheet = MutableStateFlow(EntitySheetState())
    val entitySheet: StateFlow<EntitySheetState> = _entitySheet.asStateFlow()

    init {
        viewModelScope.launch {
            val cached = repository.cachedDetails(id)
            if (cached != null) {
                val ost = fetchSoundtracksBeforeRender(cached)
                _ostData.value = ost
                _state.value = UiState.Content(cached)
                prefetch.detailsReady(cached)
            } else {
                // Let the 260ms slide-in navigation transition complete cleanly before heavy JSON parse & image decode.
                delay(220)
                loadContent(showLoading = true)
            }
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
                val ost = fetchSoundtracksBeforeRender(it)
                _ostData.value = ost
                _state.value = UiState.Content(it)
                prefetch.detailsReady(it)
            }
            .onFailure {
                _state.value = previous?.let { value -> UiState.Content(value) } ?: UiState.Error(it.userMessage())
            }
    }

    private suspend fun fetchSoundtracksBeforeRender(bundle: AnimeDetailsBundle): OstAnimeDataDto? {
        val animeId = bundle.anime.anilistId
        if (animeId <= 0) return null
        if (ostLoadedForId == animeId) return _ostData.value
        ostLoadedForId = animeId
        val enabled = runCatching { settingsStore.get().ost.enableOstPlayer }.getOrDefault(true)
        if (!enabled) return null
        return withTimeoutOrNull(2200L) {
            runCatching {
                api.animeSoundtracks(
                    animeId = animeId,
                    romaji = bundle.anime.titles?.romaji ?: bundle.anime.displayTitle,
                    english = bundle.anime.titles?.english,
                    nativeTitle = bundle.anime.titles?.native,
                )
            }.getOrNull()?.takeIf { it.enabled && it.totalTracks > 0 }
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
                status = if (next && current.status.isBlank()) "favorite" else current.status,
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

    fun saveLibraryEntry(patch: FullLibraryPatchRequest, onDone: () -> Unit = {}) {
        if (_actionPending.value) return
        val current = (_state.value as? UiState.Content)?.value ?: return
        viewModelScope.launch {
            _actionPending.value = true
            _actionError.value = null
            runCatching {
                if (current.libraryItem == null) {
                    repository.addToLibrary(current.anime, status = patch.status ?: "watching", favorite = patch.favorite ?: false)
                }
                repository.updateLibraryAnimeFull(current.anime.anilistId, patch)
            }
                .onSuccess { item ->
                    _state.value = UiState.Content(current.copy(libraryItem = item))
                    onDone()
                }
                .onFailure { error -> _actionError.value = error.userMessage() }
            _actionPending.value = false
        }
    }

    fun removeFromLibrary(onDone: () -> Unit = {}) {
        if (_actionPending.value) return
        val current = (_state.value as? UiState.Content)?.value ?: return
        viewModelScope.launch {
            _actionPending.value = true
            _actionError.value = null
            runCatching { repository.removeFromLibrary(current.anime.anilistId) }
                .onSuccess {
                    _state.value = UiState.Content(current.copy(libraryItem = null))
                    onDone()
                }
                .onFailure { error -> _actionError.value = error.userMessage() }
            _actionPending.value = false
        }
    }

    fun openCharacter(characterId: Int) {
        if (characterId <= 0) return
        pushEntity(EntitySheetTarget.Character(characterId, id))
    }

    fun openStaff(staffId: Int) {
        if (staffId <= 0) return
        pushEntity(EntitySheetTarget.Staff(staffId))
    }

    fun openStudio(studioId: Int) {
        if (studioId <= 0) return
        pushEntity(EntitySheetTarget.Studio(studioId))
    }

    fun dismissEntitySheet() {
        _entitySheet.value = EntitySheetState()
    }

    fun dismissMentionPreview() {
        _entitySheet.value = _entitySheet.value.copy(mentionPreview = null)
    }

    fun previewMention(mention: InlineMention) {
        val alreadyHasArt = !mention.image.isNullOrBlank()
        _entitySheet.value = _entitySheet.value.copy(
            mentionPreview = MentionPreviewState(mention = mention, loading = !alreadyHasArt),
        )
        if (alreadyHasArt) return
        viewModelScope.launch {
            val enriched = runCatching {
                when (mention.kind) {
                    MentionKind.CHARACTER -> repository.characterDetails(mention.id, id).let { d ->
                        mention.copy(name = d.name.ifBlank { mention.name }, image = d.image, subtitle = d.nativeName)
                    }
                    MentionKind.STAFF -> repository.staffDetails(mention.id).let { d ->
                        mention.copy(name = d.name.ifBlank { mention.name }, image = d.image, subtitle = d.nativeName)
                    }
                    MentionKind.STUDIO -> repository.studioDetails(mention.id).let { d ->
                        mention.copy(name = d.name.ifBlank { mention.name }, subtitle = if (d.isAnimationStudio) "Estúdio de animação" else null)
                    }
                    MentionKind.ANIME -> repository.animePreview(mention.id).let { d ->
                        val sub = listOfNotNull(d.year?.toString(), d.episodes?.let { "$it eps" }).joinToString(" · ").ifBlank { null }
                        mention.copy(name = d.title.ifBlank { mention.name }, image = d.cover, subtitle = sub)
                    }
                }
            }.getOrDefault(mention)
            val currentPreview = _entitySheet.value.mentionPreview
            if (currentPreview?.mention?.kind == mention.kind && currentPreview.mention.id == mention.id) {
                _entitySheet.value = _entitySheet.value.copy(
                    mentionPreview = MentionPreviewState(mention = enriched, loading = false),
                )
            }
        }
    }

    fun popEntitySheet() {
        val currentStack = _entitySheet.value.stack
        if (currentStack.size <= 1) {
            dismissEntitySheet()
            return
        }
        val nextStack = currentStack.dropLast(1)
        loadEntity(nextStack)
    }

    private fun pushEntity(target: EntitySheetTarget) {
        val nextStack = _entitySheet.value.stack + target
        loadEntity(nextStack)
    }

    private fun loadEntity(stack: List<EntitySheetTarget>) {
        val target = stack.lastOrNull() ?: return
        _entitySheet.value = EntitySheetState(stack = stack, loading = true)
        viewModelScope.launch {
            when (target) {
                is EntitySheetTarget.Character -> runCatching { repository.characterDetails(target.id, target.mediaId) }
                    .onSuccess { detail ->
                        if (_entitySheet.value.current == target) {
                            _entitySheet.value = EntitySheetState(stack = stack, loading = false, character = detail)
                        }
                    }
                    .onFailure { err ->
                        if (_entitySheet.value.current == target) {
                            _entitySheet.value = EntitySheetState(stack = stack, loading = false, error = err.userMessage())
                        }
                    }

                is EntitySheetTarget.Staff -> runCatching { repository.staffDetails(target.id) }
                    .onSuccess { detail ->
                        if (_entitySheet.value.current == target) {
                            _entitySheet.value = EntitySheetState(stack = stack, loading = false, staff = detail)
                        }
                    }
                    .onFailure { err ->
                        if (_entitySheet.value.current == target) {
                            _entitySheet.value = EntitySheetState(stack = stack, loading = false, error = err.userMessage())
                        }
                    }

                is EntitySheetTarget.Studio -> runCatching { repository.studioDetails(target.id) }
                    .onSuccess { detail ->
                        if (_entitySheet.value.current == target) {
                            _entitySheet.value = EntitySheetState(stack = stack, loading = false, studio = detail)
                        }
                    }
                    .onFailure { err ->
                        if (_entitySheet.value.current == target) {
                            _entitySheet.value = EntitySheetState(stack = stack, loading = false, error = err.userMessage())
                        }
                    }
            }
        }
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
