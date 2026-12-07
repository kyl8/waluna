package dev.kyl8.waluna.mobile.core.prefetch

import dev.kyl8.waluna.mobile.core.ApplicationScope
import dev.kyl8.waluna.mobile.domain.model.AnimeDiscoveryFilter
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepository
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicReference

/** Coordena preparação previsível sem criar uma segunda fonte persistente. */
class PrefetchManager(
    private val repository: WalunaRepository,
    private val images: ImagePrefetchManager,
    private val applicationScope: ApplicationScope,
) {
    private val jobs = ConcurrentHashMap<String, Job>()
    private val warmCatalog = AtomicReference<List<dev.kyl8.waluna.mobile.domain.model.AnimeDto>>(emptyList())

    fun homeVisible(items: List<dev.kyl8.waluna.mobile.domain.model.AnimeDto>) {
        if (items.isNotEmpty() && warmCatalog.get().isEmpty()) warmCatalog.set(items.take(30))
        images.preloadAnime(items, PrefetchPriority.URGENT)
        items.firstOrNull()?.anilistId?.takeIf { it > 0 }?.let(::details)
        launchOnce("catalog:first") {
            // Use exatamente a mesma key/consulta da primeira abertura do catálogo.
            // Assim o tap encontra a lista já coalescida em RAM, sem uma segunda rota
            // semanticamente equivalente disputando rede com o conteúdo visível.
            val catalog = repository.discover(AnimeDiscoveryFilter(), page = 1, perPage = 30)
            if (catalog.isNotEmpty()) warmCatalog.set(catalog)
            images.preloadAnime(catalog, PrefetchPriority.NORMAL)
        }
    }

    fun catalogWarmItems(): List<dev.kyl8.waluna.mobile.domain.model.AnimeDto> = warmCatalog.get()

    fun rail(items: List<dev.kyl8.waluna.mobile.domain.model.AnimeDto>) {
        images.preloadAnime(items, PrefetchPriority.HIGH)
    }

    fun catalogPage(
        items: List<dev.kyl8.waluna.mobile.domain.model.AnimeDto>,
        filter: AnimeDiscoveryFilter,
        page: Int,
        canLoadMore: Boolean,
    ) {
        if (page == 1 && filter == AnimeDiscoveryFilter() && items.isNotEmpty()) warmCatalog.set(items)
        images.preloadAnime(items, PrefetchPriority.URGENT)
        items.firstOrNull()?.anilistId?.takeIf { page == 1 && it > 0 }?.let(::details)
        if (canLoadMore) launchOnce("catalog:$filter:${page + 1}") {
            val next = repository.discover(filter, page + 1, perPage = 30)
            images.preloadAnime(next, PrefetchPriority.LOW)
        }
    }

    fun discovery(items: List<dev.kyl8.waluna.mobile.domain.model.AnimeDto>, filter: AnimeDiscoveryFilter) {
        images.preloadAnime(items, PrefetchPriority.HIGH)
        launchOnce("discover:$filter:2") {
            val next = repository.discover(filter, page = 2)
            images.preloadAnime(next, PrefetchPriority.LOW)
        }
    }

    fun details(id: Int): Job = launchOnce("details:$id") {
        images.preloadDetails(repository.details(id))
    }

    fun detailsReady(bundle: dev.kyl8.waluna.mobile.domain.model.AnimeDetailsBundle) {
        images.preloadDetails(bundle)
    }

    private fun launchOnce(key: String, block: suspend () -> Unit): Job {
        jobs[key]?.takeIf(Job::isActive)?.let { return it }
        return applicationScope.io.launch {
            runCatching { block() }
            jobs.remove(key)
        }.also { jobs[key] = it }
    }
}
