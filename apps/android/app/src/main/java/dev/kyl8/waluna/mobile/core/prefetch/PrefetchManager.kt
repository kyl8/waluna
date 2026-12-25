package dev.kyl8.waluna.mobile.core.prefetch

import dev.kyl8.waluna.mobile.core.ApplicationScope
import dev.kyl8.waluna.mobile.domain.model.AnimeDiscoveryFilter
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepository
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicReference

/** Light, non-intrusive prefetch coordinator that avoids competing with active UI scroll/decode. */
class PrefetchManager(
    private val repository: WalunaRepository,
    private val images: ImagePrefetchManager,
    private val applicationScope: ApplicationScope,
) {
    private val jobs = ConcurrentHashMap<String, Job>()
    private val warmCatalog = AtomicReference<List<dev.kyl8.waluna.mobile.domain.model.AnimeDto>>(emptyList())

    fun homeVisible(items: List<dev.kyl8.waluna.mobile.domain.model.AnimeDto>) {
        if (items.isNotEmpty() && warmCatalog.get().isEmpty()) warmCatalog.set(items.take(30))
        images.preloadAnime(items.take(6), PrefetchPriority.NORMAL)
        // Warm Library, Continue Watching, and Catalog page 1 gently after initial Home frame settles
        // so tab switches open synchronously from RAM with zero FPS drop.
        launchOnce("warmup:tabs") {
            kotlinx.coroutines.delay(750)
            val lib = runCatching { repository.library(forceRefresh = false) }.getOrNull()
            val cw = runCatching { repository.continueWatching(forceRefresh = false) }.getOrNull()
            val heroIds = (cw.orEmpty().take(3).map { it.anilistId } + lib?.anime.orEmpty().take(2).map { it.anilistId })
                .filter { it > 0 }
                .distinct()
            val cwPosters = cw.orEmpty().take(6).mapNotNull { it.banner?.takeIf(String::isNotBlank) ?: it.poster.takeIf(String::isNotBlank) }
            if (cwPosters.isNotEmpty()) images.preloadUrls(cwPosters, PrefetchPriority.NORMAL)
            heroIds.forEach { aid ->
                val detail = runCatching { repository.animeArtworkDetails(aid) }.getOrNull()
                detail?.logoUrl?.takeIf(String::isNotBlank)?.let { logo ->
                    images.preloadUrls(listOf(logo), PrefetchPriority.NORMAL)
                }
            }
            kotlinx.coroutines.delay(450)
            val catalog = runCatching { repository.discover(AnimeDiscoveryFilter(), page = 1, perPage = 30) }.getOrDefault(emptyList())
            if (catalog.isNotEmpty()) {
                warmCatalog.set(catalog)
                images.preloadAnime(catalog.take(9), PrefetchPriority.LOW)
            }
        }
    }

    fun catalogWarmItems(): List<dev.kyl8.waluna.mobile.domain.model.AnimeDto> = warmCatalog.get()

    fun rail(items: List<dev.kyl8.waluna.mobile.domain.model.AnimeDto>) {
        images.preloadAnime(items.take(4), PrefetchPriority.LOW)
    }

    fun catalogPage(
        items: List<dev.kyl8.waluna.mobile.domain.model.AnimeDto>,
        filter: AnimeDiscoveryFilter,
        page: Int,
        @Suppress("UNUSED_PARAMETER") canLoadMore: Boolean,
    ) {
        if (page == 1 && filter == AnimeDiscoveryFilter() && items.isNotEmpty()) warmCatalog.set(items)
        // Avoid eagerly fetching next page + details while user is still scrolling page 1.
        images.preloadAnime(items.take(6), PrefetchPriority.LOW)
    }

    fun discovery(
        @Suppress("UNUSED_PARAMETER") items: List<dev.kyl8.waluna.mobile.domain.model.AnimeDto>,
        @Suppress("UNUSED_PARAMETER") filter: AnimeDiscoveryFilter,
    ) {
        // Intentional no-op: do not prefetch page 2 of every Home genre rail in the background.
    }

    fun details(id: Int): Job = launchOnce("details:$id") {
        images.preloadDetails(repository.details(id))
    }

    fun detailsReady(bundle: dev.kyl8.waluna.mobile.domain.model.AnimeDetailsBundle) {
        images.preloadDetails(bundle)
    }

    fun preloadLogoUrls(urls: List<String>) {
        images.preloadUrls(urls, PrefetchPriority.NORMAL)
    }

    private fun launchOnce(key: String, block: suspend () -> Unit): Job {
        jobs[key]?.takeIf(Job::isActive)?.let { return it }
        return applicationScope.io.launch {
            runCatching { block() }
            jobs.remove(key)
        }.also { jobs[key] = it }
    }
}
