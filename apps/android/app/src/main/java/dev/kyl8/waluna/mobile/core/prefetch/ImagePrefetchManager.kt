package dev.kyl8.waluna.mobile.core.prefetch

import android.content.Context
import android.net.ConnectivityManager
import coil3.SingletonImageLoader
import coil3.request.ImageRequest
import coil3.size.Precision
import coil3.size.Scale
import dev.kyl8.waluna.mobile.core.ApplicationScope
import dev.kyl8.waluna.mobile.data.local.WalunaPreferences
import dev.kyl8.waluna.mobile.domain.model.AnimeDetailsBundle
import dev.kyl8.waluna.mobile.domain.model.AnimeDto
import dev.kyl8.waluna.mobile.ui.components.WalunaAssetResolver
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

enum class PrefetchPriority(val itemBudget: Int) {
    URGENT(6),
    HIGH(4),
    NORMAL(3),
    LOW(2),
}

/** Light, deferred prefetch into Coil 3's disk + inexact RAM cache without competing with active scrolling. */
class ImagePrefetchManager(
    context: Context,
    private val preferences: WalunaPreferences,
    private val applicationScope: ApplicationScope,
) {
    private val appContext = context.applicationContext
    private val connectivity = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val mutex = Mutex()
    private val warmed = LinkedHashSet<String>()

    fun preloadAnime(items: List<AnimeDto>, priority: PrefetchPriority) {
        enqueue(
            urls = items.take(priority.itemBudget).mapNotNull { it.posterUrl ?: it.backdropUrl },
            priority = priority,
            width = POSTER_WIDTH_PX,
            height = POSTER_HEIGHT_PX,
        )
    }

    fun preloadDetails(bundle: AnimeDetailsBundle) {
        enqueue(
            urls = buildList {
                addAll(listOfNotNull(bundle.anime.backdropUrl, bundle.anime.logoUrl))
                addAll(bundle.episodes.take(4).mapNotNull { it.imageUrl })
            },
            priority = PrefetchPriority.HIGH,
            width = BACKDROP_WIDTH_PX,
            height = BACKDROP_HEIGHT_PX,
        )
    }

    fun preloadUrls(urls: List<String>, priority: PrefetchPriority = PrefetchPriority.NORMAL) {
        enqueue(urls, priority, BACKDROP_WIDTH_PX, BACKDROP_HEIGHT_PX)
    }

    private fun enqueue(urls: List<String>, priority: PrefetchPriority, width: Int, height: Int) {
        if (urls.isEmpty()) return
        applicationScope.io.launch {
            // Defer slightly so visible screen layout & first scroll frames always get full CPU priority.
            delay(500)
            val meteredBudget = if (connectivity.isActiveNetworkMetered) {
                (priority.itemBudget / 2).coerceAtLeast(2)
            } else {
                priority.itemBudget
            }
            val serverUrl = preferences.state.first().serverUrl
            val candidates = urls.asSequence()
                .filter(String::isNotBlank)
                .distinct()
                .mapNotNull { WalunaAssetResolver.resolve(it, serverUrl) }
                .toList()
            val pending = mutex.withLock {
                candidates.filter { warmed.add(it) }.take(meteredBudget)
            }

            if (pending.isEmpty()) return@launch
            trimHistory()

            val imageLoader = SingletonImageLoader.get(appContext)
            pending.forEach { url ->
                val request = ImageRequest.Builder(appContext)
                    .data(url)
                    .size(width, height)
                    .precision(Precision.INEXACT)
                    .scale(Scale.FILL)
                    .build()
                imageLoader.enqueue(request)
            }
        }
    }

    private suspend fun trimHistory() = mutex.withLock {
        while (warmed.size > MAX_TRACKED_URLS) warmed.remove(warmed.first())
    }

    private companion object {
        const val POSTER_WIDTH_PX = 360
        const val POSTER_HEIGHT_PX = 540
        const val BACKDROP_WIDTH_PX = 720
        const val BACKDROP_HEIGHT_PX = 405
        const val MAX_TRACKED_URLS = 256
    }
}
