package dev.kyl8.waluna.mobile.di

import dev.kyl8.waluna.mobile.BuildConfig
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.core.network.WalunaServerDiscovery
import dev.kyl8.waluna.mobile.core.ApplicationScope
import dev.kyl8.waluna.mobile.core.cache.SessionRequestCache
import dev.kyl8.waluna.mobile.core.prefetch.ImagePrefetchManager
import dev.kyl8.waluna.mobile.core.prefetch.PrefetchManager
import dev.kyl8.waluna.mobile.data.local.WalunaPreferences
import dev.kyl8.waluna.mobile.data.settings.WalunaSettingsStore
import dev.kyl8.waluna.mobile.data.external.ExternalContentStore
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepository
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepositoryImpl
import dev.kyl8.waluna.mobile.player.EpisodeSkipsFetcher
import dev.kyl8.waluna.mobile.player.LibVlcPlaybackEngine
import dev.kyl8.waluna.mobile.player.MpvPlaybackEngine
import dev.kyl8.waluna.mobile.player.OstPlayerController
import dev.kyl8.waluna.mobile.player.PlayerManager
import dev.kyl8.waluna.mobile.player.PlayerViewModel
import dev.kyl8.waluna.mobile.ui.app.AppViewModel
import dev.kyl8.waluna.mobile.ui.calendar.CalendarViewModel
import dev.kyl8.waluna.mobile.ui.calendar.ReleaseCalendarViewModel
import dev.kyl8.waluna.mobile.ui.catalog.CatalogViewModel
import dev.kyl8.waluna.mobile.ui.details.DetailsViewModel
import dev.kyl8.waluna.mobile.ui.details.ExternalDetailsViewModel
import dev.kyl8.waluna.mobile.ui.home.HomeViewModel
import dev.kyl8.waluna.mobile.ui.library.LibraryViewModel
import dev.kyl8.waluna.mobile.ui.watch.WatchViewModel
import dev.kyl8.waluna.mobile.ui.watch.ExternalWatchViewModel
import dev.kyl8.waluna.mobile.ui.profiles.ProfileManagementViewModel
import dev.kyl8.waluna.mobile.ui.downloads.DownloadsViewModel
import dev.kyl8.waluna.mobile.ui.sources.SourcesViewModel
import dev.kyl8.waluna.mobile.ui.more.MoreViewModel
import dev.kyl8.waluna.mobile.ui.notifications.MobileNotificationsHub
import dev.kyl8.waluna.mobile.ui.marketplace.MarketplaceViewModel
import dev.kyl8.waluna.mobile.ui.plugins.PluginsViewModel
import dev.kyl8.waluna.mobile.ui.rooms.WatchTogetherViewModel
import dev.kyl8.waluna.mobile.ui.settings.SettingsViewModel
import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.plugins.logging.LogLevel
import io.ktor.client.plugins.logging.Logging
import io.ktor.serialization.kotlinx.json.json
import kotlinx.serialization.json.Json
import org.koin.android.ext.koin.androidContext
import org.koin.core.module.dsl.viewModel
import org.koin.dsl.module

private val coreModule = module {
    single {
        Json {
            ignoreUnknownKeys = true
            explicitNulls = false
            coerceInputValues = true
            isLenient = true
        }
    }
    single {
        HttpClient(OkHttp) {
            expectSuccess = false
            install(io.ktor.client.plugins.HttpRedirect) { checkHttpMethod = false }
            install(ContentNegotiation) { json(get()) }
            install(HttpTimeout) {
                connectTimeoutMillis = 10_000
                requestTimeoutMillis = 45_000
                socketTimeoutMillis = 45_000
            }
            install(Logging) {
                level = LogLevel.NONE
                sanitizeHeader { header ->
                    header.equals("Authorization", true) ||
                        header.equals("Cookie", true) ||
                        header.contains("Api-Key", true)
                }
            }
        }
    }
    single { WalunaPreferences(androidContext()) }
    single { ApplicationScope() }
    single { SessionRequestCache(get()) }
    single { ImagePrefetchManager(androidContext(), get(), get()) }
    single { WalunaServerDiscovery() }
    single { WalunaApiClient(get(), get(), get()) }
    single { MobileNotificationsHub(get()) }
    single { WalunaSettingsStore(get()) }
    single { ExternalContentStore() }
    single<WalunaRepository> { WalunaRepositoryImpl(get(), get(), get()) }
    single { PrefetchManager(get(), get(), get()) }
    factory { LibVlcPlaybackEngine(androidContext()) }
    factory { MpvPlaybackEngine(androidContext()) }
    factory { PlayerManager(get(), get()) }
    single { EpisodeSkipsFetcher(get(), get()) }
    single { OstPlayerController(get(), get()) }
}

private val viewModelModule = module {
    viewModel { AppViewModel(get(), get(), get(), get(), get(), get()) }
    viewModel { HomeViewModel(get(), get()) }
    viewModel { CatalogViewModel(get(), get(), get(), get()) }
    viewModel { LibraryViewModel(get()) }
    viewModel { CalendarViewModel(get()) }
    viewModel { ReleaseCalendarViewModel(get(), get(), get()) }
    viewModel { parameters -> DetailsViewModel(parameters.get(), get(), get(), get(), get()) }
    viewModel { parameters -> ExternalDetailsViewModel(parameters.get(), get(), get()) }
    viewModel { PlayerViewModel(get(), get(), get(), get(), get(), get()) }
    viewModel { parameters -> WatchViewModel(parameters.get(), parameters.get(), get(), get(), get(), get()) }
    viewModel { parameters -> ExternalWatchViewModel(parameters.get(), parameters.get(), get(), get(), get()) }
    viewModel { ProfileManagementViewModel(get(), get()) }
    viewModel { DownloadsViewModel(get()) }
    viewModel { SourcesViewModel(get()) }
    viewModel { MarketplaceViewModel(get()) }
    viewModel { MoreViewModel(get()) }
    viewModel { WatchTogetherViewModel(get()) }
    viewModel { PluginsViewModel(get()) }
    viewModel { SettingsViewModel(get(), get(), get(), get()) }
}

val walunaModules = listOf(coreModule, viewModelModule)
