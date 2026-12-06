package dev.kyl8.waluna.mobile.core.prefetch

import android.content.Context
import android.net.ConnectivityManager
import com.bumptech.glide.Glide
import dev.kyl8.waluna.mobile.core.ApplicationScope
import dev.kyl8.waluna.mobile.data.local.WalunaPreferences
import dev.kyl8.waluna.mobile.domain.model.AnimeDetailsBundle
import dev.kyl8.waluna.mobile.domain.model.AnimeDto
import dev.kyl8.waluna.mobile.ui.components.WalunaAssetResolver
import dev.kyl8.waluna.mobile.core.performance.WalunaPerf
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

enum class PrefetchPriority(val itemBudget: Int) {
    URGENT(16),
    HIGH(12),
    NORMAL(8),
    LOW(4),
}

/** Enfileira apenas URLs já resolvidas pelo backend; Glide cuida dos bytes e backpressure. */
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
            urls = items.flatMap { listOfNotNull(it.posterUrl, it.backdropUrl, it.logoUrl) },
            priority = priority,
            width = POSTER_WIDTH_PX,
            height = POSTER_HEIGHT_PX,
        )
    }

    fun preloadDetails(bundle: AnimeDetailsBundle) {
        enqueue(
            urls = buildList {
                addAll(listOfNotNull(bundle.anime.backdropUrl, bundle.anime.posterUrl, bundle.anime.logoUrl))
                addAll(bundle.episodes.take(8).mapNotNull { it.imageUrl })
                addAll(bundle.anime.characters.take(8).mapNotNull { it.node.image })
                addAll(bundle.anime.staff.take(6).mapNotNull { it.node.image })
                addAll(bundle.recommendations.take(8).mapNotNull { it.posterUrl })
            },
            priority = PrefetchPriority.URGENT,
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
            WalunaPerf.event("image_prefetch", detail = "priority=${priority.name} count=${pending.size}")
            trimHistory()
            withContext(Dispatchers.Main.immediate) {
                val glide = Glide.with(appContext)
                pending.forEach { glide.load(it).override(width, height).preload(width, height) }
            }
        }
    }

    private suspend fun trimHistory() = mutex.withLock {
        while (warmed.size > MAX_TRACKED_URLS) warmed.remove(warmed.first())
    }

    private companion object {
        const val POSTER_WIDTH_PX = 360
        const val POSTER_HEIGHT_PX = 540
        const val BACKDROP_WIDTH_PX = 960
        const val BACKDROP_HEIGHT_PX = 540
        const val MAX_TRACKED_URLS = 512
    }
}
