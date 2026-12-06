package dev.kyl8.waluna.mobile.ui.home

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.domain.model.HomeFeed
import dev.kyl8.waluna.mobile.domain.model.AnimeDto
import dev.kyl8.waluna.mobile.domain.model.AnimeDiscoveryFilter
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepository
import dev.kyl8.waluna.mobile.core.prefetch.PrefetchManager
import dev.kyl8.waluna.mobile.ui.common.UiState
import dev.kyl8.waluna.mobile.ui.common.userMessage
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class HomeRail(
    val key: String,
    val title: String,
    val filter: AnimeDiscoveryFilter,
)

val homeRails = listOf(
    HomeRail("release", "Lançamento", AnimeDiscoveryFilter(status = "RELEASING", sort = "TRENDING_DESC")),
    HomeRail("action", "Ação", AnimeDiscoveryFilter(genre = "Action")),
    HomeRail("adventure", "Aventura", AnimeDiscoveryFilter(genre = "Adventure")),
    HomeRail("comedy", "Comédia", AnimeDiscoveryFilter(genre = "Comedy")),
    HomeRail("recommended", "Recomendados", AnimeDiscoveryFilter(genre = "Fantasy", sort = "SCORE_DESC")),
    HomeRail("liked", "Os mais curtidos de hoje!", AnimeDiscoveryFilter(genre = "Romance", sort = "POPULARITY_DESC")),
    HomeRail("slice", "Slice Of Life", AnimeDiscoveryFilter(genre = "Slice of Life")),
    HomeRail("romance", "Romance", AnimeDiscoveryFilter(genre = "Romance", sort = "SCORE_DESC")),
    HomeRail("maybe", "Talvez você goste", AnimeDiscoveryFilter(genre = "Drama", sort = "SCORE_DESC")),
    HomeRail("fantasy", "Fantasia", AnimeDiscoveryFilter(genre = "Fantasy")),
    HomeRail("drama", "Drama", AnimeDiscoveryFilter(genre = "Drama")),
    HomeRail("mystery", "Mistério", AnimeDiscoveryFilter(genre = "Mystery")),
)

class HomeViewModel(
    private val repository: WalunaRepository,
    private val prefetch: PrefetchManager,
) : ViewModel() {
    private val _state = MutableStateFlow<UiState<HomeFeed>>(UiState.Loading)
    val state: StateFlow<UiState<HomeFeed>> = _state.asStateFlow()
    private val _featuredDetails = MutableStateFlow<AnimeDto?>(null)
    val featuredDetails: StateFlow<AnimeDto?> = _featuredDetails.asStateFlow()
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
                    val candidates = selectFeaturedHeroCandidates(it.season, it.trending, limit = 6)
                    if (candidates.isNotEmpty()) {
                        enrichFeaturedHero(candidates.map(AnimeDto::anilistId).filter { id -> id > 0 })
                    }
                }
                .onFailure { _state.value = previous?.let { value -> UiState.Content(value) } ?: UiState.Error(it.userMessage()) }
        }
    }

    private fun enrichFeaturedHero(candidateIds: List<Int>) {
        if (candidateIds.isEmpty()) return
        val current = _featuredDetails.value
        if (current != null &&
            current.anilistId in candidateIds &&
            !current.cleanHeroArtUrl.isNullOrBlank() &&
            !current.logoUrl.isNullOrBlank()
        ) return
        viewModelScope.launch {
            var bestFallback: AnimeDto? = null
            var bestCleanBackdropWithLogo: AnimeDto? = null
            for (animeId in candidateIds) {
                val detailed = runCatching { repository.animeArtworkDetails(animeId) }.getOrNull() ?: continue
                if (bestFallback == null) {
                    bestFallback = detailed
                    _featuredDetails.value = detailed
                }
                val hasCleanArt = !detailed.cleanHeroArtUrl.isNullOrBlank()
                val hasLogo = !detailed.logoUrl.isNullOrBlank()
                if (detailed.hasVerticalCleanHeroArt && hasLogo) {
                    _featuredDetails.value = detailed
                    return@launch
                }
                if (hasCleanArt && hasLogo && bestCleanBackdropWithLogo == null) {
                    bestCleanBackdropWithLogo = detailed
                    _featuredDetails.value = detailed
                }
            }
            if (bestCleanBackdropWithLogo != null) {
                _featuredDetails.value = bestCleanBackdropWithLogo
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
}

private fun dev.kyl8.waluna.mobile.domain.model.AiringRelease.asAnimeSummary() = AnimeDto(
    id = kotlinx.serialization.json.JsonPrimitive(animeId),
    titles = title,
    artwork = dev.kyl8.waluna.mobile.domain.model.AnimeArtwork(
        coverLarge = coverImage?.extraLarge ?: coverImage?.large,
        coverMedium = coverImage?.medium,
        banner = bannerImage,
    ),
)
