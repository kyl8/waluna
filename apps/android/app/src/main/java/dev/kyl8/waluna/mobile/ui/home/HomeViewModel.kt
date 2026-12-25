package dev.kyl8.waluna.mobile.ui.home

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.prefetch.PrefetchManager
import dev.kyl8.waluna.mobile.domain.model.AnimeDiscoveryFilter
import dev.kyl8.waluna.mobile.domain.model.AnimeDto
import dev.kyl8.waluna.mobile.domain.model.HomeFeed
import dev.kyl8.waluna.mobile.ui.common.UiState
import dev.kyl8.waluna.mobile.ui.common.userMessage
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepository
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class HomeRail(
    val key: String,
    val title: String,
    val filter: AnimeDiscoveryFilter,
)

// Focused curated rails avoid firing 12 simultaneous network requests + recomposition storms.
val homeRails = listOf(
    HomeRail("release", "Em exibição", AnimeDiscoveryFilter(status = "RELEASING", sort = "TRENDING_DESC")),
    HomeRail("action", "Ação", AnimeDiscoveryFilter(genre = "Action")),
    HomeRail("fantasy", "Fantasia", AnimeDiscoveryFilter(genre = "Fantasy")),
    HomeRail("romance", "Romance", AnimeDiscoveryFilter(genre = "Romance", sort = "SCORE_DESC")),
    HomeRail("drama", "Drama", AnimeDiscoveryFilter(genre = "Drama", sort = "SCORE_DESC")),
    HomeRail("mystery", "Mistério", AnimeDiscoveryFilter(genre = "Mystery")),
)

class HomeViewModel(
    private val repository: WalunaRepository,
    private val prefetch: PrefetchManager,
) : ViewModel() {
    private val _state = MutableStateFlow<UiState<HomeFeed>>(UiState.Loading)
    val state: StateFlow<UiState<HomeFeed>> = _state.asStateFlow()
    private val _featuredDetailsMap = MutableStateFlow<Map<Int, AnimeDto>>(emptyMap())
    val featuredDetailsMap: StateFlow<Map<Int, AnimeDto>> = _featuredDetailsMap.asStateFlow()
    private val _rails = MutableStateFlow<Map<String, UiState<List<AnimeDto>>>>(emptyMap())
    val rails: StateFlow<Map<String, UiState<List<AnimeDto>>>> = _rails.asStateFlow()
    private val loadingRails = mutableSetOf<String>()

    init { refresh() }

    fun refresh() {
        val previous = (_state.value as? UiState.Content)?.value
        _state.value = previous?.let { UiState.Content(it, refreshing = true) } ?: UiState.Loading
        viewModelScope.launch {
            runCatching { repository.home(forceRefresh = previous != null) }
                .onSuccess {
                    _state.value = UiState.Content(it)
                    prefetch.homeVisible(it.season + it.trending + it.airing.map { release -> release.asAnimeSummary() })
                    val candidates = selectFeaturedHeroCandidates(it.season, it.trending, limit = 5)
                    if (candidates.isNotEmpty()) {
                        enrichFeaturedCarousel(candidates.map(AnimeDto::anilistId).filter { id -> id > 0 })
                    }
                    // Preload top Continue Watching clearlogos in background so Library opens instantly with logos ready.
                    val cwIds = it.continueWatching.take(3).map { item -> item.anilistId }.filter { id -> id > 0 }
                    if (cwIds.isNotEmpty()) {
                        viewModelScope.launch {
                            delay(450)
                            cwIds.forEach { aid ->
                                val detail = runCatching { repository.animeArtworkDetails(aid) }.getOrNull()
                                detail?.logoUrl?.takeIf(String::isNotBlank)?.let { logo ->
                                    prefetch.preloadLogoUrls(listOf(logo))
                                }
                            }
                        }
                    }
                }
                .onFailure { _state.value = previous?.let { value -> UiState.Content(value) } ?: UiState.Error(it.userMessage()) }
        }
    }

    private fun enrichFeaturedCarousel(candidateIds: List<Int>) {
        if (candidateIds.isEmpty()) return
        val existing = _featuredDetailsMap.value
        val missing = candidateIds.filter { it !in existing }
        if (missing.isEmpty()) return
        viewModelScope.launch {
            // Enrich lead slide first, then gently stagger remaining slides so we never spike CPU/network on Home boot.
            missing.forEachIndexed { idx, animeId ->
                if (idx > 0) delay(350)
                val detail = runCatching { repository.animeArtworkDetails(animeId) }.getOrNull()
                if (detail != null) {
                    _featuredDetailsMap.value = _featuredDetailsMap.value + (animeId to detail)
                }
            }
        }
    }

    fun loadRail(rail: HomeRail) {
        if (_rails.value[rail.key] is UiState.Content || !loadingRails.add(rail.key)) return
        _rails.value = _rails.value + (rail.key to UiState.Loading)
        viewModelScope.launch {
            runCatching { repository.discover(rail.filter) }
                .onSuccess { items ->
                    _rails.value = _rails.value + (rail.key to if (items.isEmpty()) UiState.Empty else UiState.Content(items))
                    prefetch.discovery(items, rail.filter)
                }
                .onFailure { _rails.value = _rails.value + (rail.key to UiState.Error(it.userMessage())) }
            loadingRails.remove(rail.key)
        }
    }

    fun retryRail(rail: HomeRail) {
        _rails.value = _rails.value - rail.key
        loadRail(rail)
    }

    fun dismissContinueWatching(anilistId: Int) {
        val current = (_state.value as? UiState.Content)?.value ?: return
        val nextContinue = current.continueWatching.filterNot { it.anilistId == anilistId }
        _state.value = UiState.Content(current.copy(continueWatching = nextContinue))
        viewModelScope.launch {
            runCatching { repository.dismissContinueWatching(anilistId) }
                .onFailure { refresh() }
        }
    }

    fun silentRefreshContinueWatching() {
        val current = (_state.value as? UiState.Content)?.value ?: return
        viewModelScope.launch {
            runCatching { repository.continueWatching(forceRefresh = true) }
                .onSuccess { fresh ->
                    val latest = (_state.value as? UiState.Content)?.value ?: return@onSuccess
                    _state.value = UiState.Content(latest.copy(continueWatching = fresh))
                }
        }
    }

    private fun dev.kyl8.waluna.mobile.domain.model.AiringRelease.asAnimeSummary() = AnimeDto(
        id = kotlinx.serialization.json.JsonPrimitive(animeId),
        title = kotlinx.serialization.json.JsonPrimitive(displayTitle),
        coverImage = coverImage,
        bannerImage = bannerImage,
    )
}
