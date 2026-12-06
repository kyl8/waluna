package dev.kyl8.waluna.mobile.ui.catalog

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.domain.model.AnimeDto
import dev.kyl8.waluna.mobile.domain.model.AnimeDiscoveryFilter
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.data.external.ExternalContentStore
import dev.kyl8.waluna.mobile.domain.model.ExternalSearchItem
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepository
import dev.kyl8.waluna.mobile.core.prefetch.PrefetchManager
import dev.kyl8.waluna.mobile.ui.common.UiState
import dev.kyl8.waluna.mobile.ui.common.userMessage
import kotlinx.coroutines.Job
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.ensureActive
import kotlin.coroutines.coroutineContext

data class CatalogContent(val items: List<AnimeDto>, val filters: AnimeDiscoveryFilter, val page: Int, val canLoadMore: Boolean)
data class ExternalCatalogState(val loading: Boolean = false, val items: List<ExternalSearchItem> = emptyList())

class CatalogViewModel(
    private val repository: WalunaRepository,
    private val api: WalunaApiClient,
    private val externalStore: ExternalContentStore,
    private val prefetch: PrefetchManager,
) : ViewModel() {
    private val initialFilter = AnimeDiscoveryFilter()
    private val initialItems = prefetch.catalogWarmItems()
    private val _state = MutableStateFlow<UiState<CatalogContent>>(
        UiState.Content(CatalogContent(initialItems, initialFilter, if (initialItems.isEmpty()) 0 else 1, initialItems.size >= 30)),
    )
    val state: StateFlow<UiState<CatalogContent>> = _state.asStateFlow()
    private val mutableCategoryItems = MutableStateFlow(initialItems)
    val categoryItems: StateFlow<List<AnimeDto>> = mutableCategoryItems.asStateFlow()
    private val mutableFilters = MutableStateFlow(AnimeDiscoveryFilter())
    val filters: StateFlow<AnimeDiscoveryFilter> = mutableFilters.asStateFlow()
    private val mutableExternal = MutableStateFlow(ExternalCatalogState())
    val external: StateFlow<ExternalCatalogState> = mutableExternal.asStateFlow()
    private var searchJob: Job? = null
    private var pagingJob: Job? = null

    init { schedule(initialFilter, debounceQuery = false) }

    fun search(query: String, genre: String? = null) {
        val next = mutableFilters.value.copy(query = query.trim().takeIf(String::isNotBlank), genre = genre)
        schedule(next, debounceQuery = query.isNotBlank())
    }

    fun updateQuery(query: String) = schedule(
        mutableFilters.value.copy(query = query.trim().takeIf(String::isNotBlank)),
        debounceQuery = query.isNotBlank(),
    )

    fun applyFilters(filter: AnimeDiscoveryFilter) {
        schedule(filter, debounceQuery = false)
    }

    private fun schedule(filter: AnimeDiscoveryFilter, debounceQuery: Boolean) {
        searchJob?.cancel()
        pagingJob?.cancel()
        mutableFilters.value = filter
        searchJob = viewModelScope.launch {
            try {
                if (debounceQuery) delay(300)
                if (filter.query.orEmpty().length >= 2) {
                    coroutineScope {
                        val catalog = async { load(filter, 1, append = false) }
                        val external = async { loadExternal(filter.query.orEmpty()) }
                        catalog.await()
                        external.await()
                    }
                } else {
                    mutableExternal.value = ExternalCatalogState()
                    load(filter, 1, append = false)
                }
            } catch (cancelled: CancellationException) {
                throw cancelled
            }
        }
    }

    fun clearFilters() = applyFilters(AnimeDiscoveryFilter(query = mutableFilters.value.query))

    fun loadMore() {
        val current = (_state.value as? UiState.Content)?.value ?: return
        if (current.canLoadMore && pagingJob?.isActive != true) {
            pagingJob = viewModelScope.launch { load(current.filters, current.page + 1, append = true) }
        }
    }

    private suspend fun load(filter: AnimeDiscoveryFilter, page: Int, append: Boolean) {
        val current = (_state.value as? UiState.Content)?.value
        if (!append) {
            val warm = repository.cachedDiscovery(filter, page, perPage = 30)
                ?: prefetch.catalogWarmItems().takeIf { page == 1 && filter == AnimeDiscoveryFilter() && it.isNotEmpty() }
            _state.value = if (warm == null) UiState.Loading
            else UiState.Content(CatalogContent(warm, filter, page, warm.size >= 30))
        }
        try {
            val items = repository.discover(filter, page, perPage = 30)
            coroutineContext.ensureActive()
            if (filter != mutableFilters.value) return
            val merged = (if (append) current.orEmptyItems() + items else items)
                .distinctBy { if (it.anilistId > 0) it.anilistId else it.displayTitle.hashCode() }
            if (filter == initialFilter && merged.isNotEmpty()) {
                mutableCategoryItems.value = merged
            }
            _state.value = if (merged.isEmpty() && filter.hasActiveConstraints()) UiState.Empty
            else UiState.Content(CatalogContent(merged, filter, page, items.size >= 30))
            prefetch.catalogPage(items, filter, page, items.size >= 30)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: Throwable) {
            if (append && current != null) {
                _state.value = UiState.Content(current.copy(canLoadMore = false))
            } else {
                _state.value = UiState.Error(error.userMessage())
            }
        }
    }

    private fun CatalogContent?.orEmptyItems(): List<AnimeDto> = this?.items.orEmpty()

    fun retainExternal(item: ExternalSearchItem): String = externalStore.save(item)

    private suspend fun loadExternal(query: String) {
        mutableExternal.value = ExternalCatalogState(loading = true)
        try {
            mutableExternal.value = ExternalCatalogState(items = api.searchExternalSources(query))
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Throwable) {
            mutableExternal.value = ExternalCatalogState()
        }
    }
}

private fun AnimeDiscoveryFilter.hasActiveConstraints(): Boolean =
    query != null || genre != null || status != null || format != null || year != null || season != null ||
        country != null || sourceMaterial != null || episodesMin != null || episodesMax != null ||
        durationMin != null || durationMax != null || sort != "POPULARITY_DESC"
