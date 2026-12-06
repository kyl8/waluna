package dev.kyl8.waluna.mobile.domain.repository

import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.core.cache.SessionRequestCache
import dev.kyl8.waluna.mobile.data.settings.WalunaSettingsStore
import dev.kyl8.waluna.mobile.domain.model.AiringCalendarResponse
import dev.kyl8.waluna.mobile.domain.model.AnimeDetailsBundle
import dev.kyl8.waluna.mobile.domain.model.AnimeDto
import dev.kyl8.waluna.mobile.domain.model.AnimeDiscoveryFilter
import dev.kyl8.waluna.mobile.domain.model.HomeFeed
import dev.kyl8.waluna.mobile.domain.model.LibraryState
import dev.kyl8.waluna.mobile.domain.model.LibraryAnime
import dev.kyl8.waluna.mobile.domain.model.ProfilesResponse
import dev.kyl8.waluna.mobile.domain.model.ProfileAvatarGroupsResponse
import dev.kyl8.waluna.mobile.domain.model.UserProfile
import dev.kyl8.waluna.mobile.domain.model.SeasonSelection
import dev.kyl8.waluna.mobile.domain.model.currentSeasonSelection
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope

interface WalunaRepository {
    suspend fun home(forceRefresh: Boolean = false): HomeFeed
    suspend fun search(query: String?, genre: String?, page: Int, forceRefresh: Boolean = false): List<AnimeDto>
    suspend fun discover(filter: AnimeDiscoveryFilter, page: Int = 1, perPage: Int = 14, forceRefresh: Boolean = false): List<AnimeDto>
    suspend fun cachedDiscovery(filter: AnimeDiscoveryFilter, page: Int = 1, perPage: Int = 14): List<AnimeDto>?
    suspend fun details(id: Int, forceRefresh: Boolean = false): AnimeDetailsBundle
    suspend fun animeArtworkDetails(id: Int): AnimeDto?
    suspend fun cachedDetails(id: Int): AnimeDetailsBundle?
    suspend fun calendar(selection: SeasonSelection, page: Int = 1, forceRefresh: Boolean = false): AiringCalendarResponse
    suspend fun library(): LibraryState
    suspend fun profiles(): ProfilesResponse
    suspend fun profileAvatars(): ProfileAvatarGroupsResponse
    suspend fun activateProfile(id: String): UserProfile
    suspend fun removeFromLibrary(id: Int)
    suspend fun createProfile(name: String, avatar: String? = null, accentColor: String? = null): UserProfile
    suspend fun updateProfile(id: String, name: String, avatar: String? = null, accentColor: String? = null): UserProfile
    suspend fun deleteProfile(id: String)
    suspend fun addToLibrary(anime: AnimeDto, status: String, favorite: Boolean = false): LibraryAnime
    suspend fun updateLibraryAnime(id: Int, status: String? = null, favorite: Boolean? = null): LibraryAnime
    suspend fun clearSessionCache()
}

class WalunaRepositoryImpl(
    private val api: WalunaApiClient,
    private val settingsStore: WalunaSettingsStore,
    private val sessionCache: SessionRequestCache,
) : WalunaRepository {
    override suspend fun home(forceRefresh: Boolean): HomeFeed = cached("home", HOME_MAX_AGE_MS, forceRefresh) {
        coroutineScope {
            val trending = async { api.trending().data }
            val season = async { runCatching { api.currentSeason().data }.getOrDefault(emptyList()) }
            val airing = async {
                runCatching { calendar(currentSeasonSelection()).data }.getOrDefault(emptyList())
            }
            val watching = async { runCatching { api.continueWatching() }.getOrDefault(emptyList()) }
            HomeFeed(
                trending = visible(trending.await()),
                season = visible(season.await()),
                airing = airing.await(),
                continueWatching = watching.await(),
            )
        }
    }

    override suspend fun search(query: String?, genre: String?, page: Int, forceRefresh: Boolean): List<AnimeDto> =
        cached("search:${query.orEmpty().trim()}:${genre.orEmpty()}:$page", LIST_MAX_AGE_MS, forceRefresh) {
            visible(api.searchAnime(query, genre, page).data)
        }

    override suspend fun discover(filter: AnimeDiscoveryFilter, page: Int, perPage: Int, forceRefresh: Boolean): List<AnimeDto> =
        cached(discoverKey(filter, page, perPage), LIST_MAX_AGE_MS, forceRefresh) {
            visible(api.searchAnime(
                query = filter.query,
                genre = filter.genre,
                page = page,
                perPage = perPage,
                status = filter.status,
                format = filter.format,
                sort = filter.sort,
                year = filter.year,
                season = filter.season,
                country = filter.country,
                sourceMaterial = filter.sourceMaterial,
                episodesMin = filter.episodesMin,
                episodesMax = filter.episodesMax,
                durationMin = filter.durationMin,
                durationMax = filter.durationMax,
            ).data)
        }

    override suspend fun cachedDiscovery(filter: AnimeDiscoveryFilter, page: Int, perPage: Int): List<AnimeDto>? =
        sessionCache.peek(scoped(discoverKey(filter, page, perPage)), LIST_MAX_AGE_MS)

    override suspend fun details(id: Int, forceRefresh: Boolean): AnimeDetailsBundle =
        cached(detailsKey(id), DETAILS_MAX_AGE_MS, forceRefresh) {
            coroutineScope {
                val details = async { api.animeDetails(id).data }
                val episodes = async { api.animeEpisodes(id).data }
                val recommendations = async {
                    runCatching { visible(api.recommendations(id).data) }.getOrDefault(emptyList())
                }
                val libraryItem = async { runCatching { api.libraryAnime(id) }.getOrNull() }
                AnimeDetailsBundle(details.await(), episodes.await(), recommendations.await(), libraryItem.await())
            }
        }

    override suspend fun animeArtworkDetails(id: Int): AnimeDto? =
        cached("anime-hero:$id", DETAILS_MAX_AGE_MS, forceRefresh = false) {
            api.animeDetails(id).data
        }

    override suspend fun cachedDetails(id: Int): AnimeDetailsBundle? =
        sessionCache.peek(scoped(detailsKey(id)), DETAILS_MAX_AGE_MS)

    override suspend fun calendar(selection: SeasonSelection, page: Int, forceRefresh: Boolean): AiringCalendarResponse =
        cached("calendar:${selection.season}:${selection.year}:$page", CALENDAR_MAX_AGE_MS, forceRefresh) {
            api.calendar(selection.season.name, selection.year, page)
        }

    override suspend fun library(): LibraryState = api.library()
    override suspend fun profiles(): ProfilesResponse = api.profiles()
    override suspend fun profileAvatars(): ProfileAvatarGroupsResponse = api.profileAvatars()
    override suspend fun activateProfile(id: String): UserProfile = api.activateProfile(id).also { sessionCache.clear() }
    override suspend fun removeFromLibrary(id: Int) {
        api.deleteLibraryAnime(id)
        invalidateUserData(id)
    }
    override suspend fun createProfile(name: String, avatar: String?, accentColor: String?): UserProfile = api.createProfile(name, avatar, accentColor)
    override suspend fun updateProfile(id: String, name: String, avatar: String?, accentColor: String?): UserProfile = api.updateProfile(id, name, avatar, accentColor)
    override suspend fun deleteProfile(id: String) { api.deleteProfile(id) }
    override suspend fun addToLibrary(anime: AnimeDto, status: String, favorite: Boolean): LibraryAnime =
        api.addLibraryAnime(anime, status, favorite).also { invalidateUserData(anime.anilistId) }
    override suspend fun updateLibraryAnime(id: Int, status: String?, favorite: Boolean?): LibraryAnime =
        api.patchLibraryAnime(id, status, favorite).also { invalidateUserData(id) }

    override suspend fun clearSessionCache() {
        sessionCache.clear()
    }

    private suspend fun <T : Any> cached(
        key: String,
        maxAgeMs: Long,
        forceRefresh: Boolean,
        loader: suspend () -> T,
    ): T = sessionCache.getOrLoad(scoped(key), maxAgeMs, forceRefresh, loader)

    private suspend fun scoped(key: String): String = "${api.cacheNamespace()}::$key"

    private fun detailsKey(id: Int): String = "details:$id"
    private fun discoverKey(filter: AnimeDiscoveryFilter, page: Int, perPage: Int): String =
        "discover:$filter:$page:$perPage"

    private suspend fun invalidateUserData(id: Int) {
        val prefix = "${api.cacheNamespace()}::"
        sessionCache.invalidatePrefix(prefix + "home")
        sessionCache.invalidatePrefix(prefix + detailsKey(id))
    }

    private suspend fun visible(items: List<AnimeDto>): List<AnimeDto> {
        val hideAdult = runCatching { settingsStore.get().content.hideAdultContent }.getOrDefault(true)
        return if (hideAdult) items.filterNot(AnimeDto::isAdult) else items
    }

    private companion object {
        const val HOME_MAX_AGE_MS = 60_000L
        const val LIST_MAX_AGE_MS = 120_000L
        const val CALENDAR_MAX_AGE_MS = 120_000L
        const val DETAILS_MAX_AGE_MS = 300_000L
    }
}
