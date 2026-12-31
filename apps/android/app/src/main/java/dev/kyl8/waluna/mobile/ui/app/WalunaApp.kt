package dev.kyl8.waluna.mobile.ui.app

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.toRoute
import dev.kyl8.waluna.mobile.WalunaServerStatusScreen
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaMotion
import dev.kyl8.waluna.mobile.core.design.WalunaTheme
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.data.local.WalunaPreferences
import dev.kyl8.waluna.mobile.ui.calendar.CalendarScreen
import dev.kyl8.waluna.mobile.ui.catalog.CatalogScreen
import dev.kyl8.waluna.mobile.ui.components.LocalActiveProfile
import dev.kyl8.waluna.mobile.ui.components.LocalDisablePersonalization
import dev.kyl8.waluna.mobile.ui.components.LocalNotificationBell
import dev.kyl8.waluna.mobile.ui.components.LocalProfileCosmeticsSettings
import dev.kyl8.waluna.mobile.ui.components.LocalWalunaServerUrl
import dev.kyl8.waluna.mobile.ui.components.NotificationBellHook
import dev.kyl8.waluna.mobile.ui.components.ProfileCosmeticsSettingsLocal
import dev.kyl8.waluna.mobile.ui.notifications.MobileNotificationsHub
import dev.kyl8.waluna.mobile.ui.notifications.NotificationsBottomSheet
import kotlinx.coroutines.launch
import dev.kyl8.waluna.mobile.ui.components.WalunaFpsOverlay
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.details.DetailsScreen
import dev.kyl8.waluna.mobile.ui.details.DetailsViewModel
import dev.kyl8.waluna.mobile.ui.details.ExternalDetailsScreen
import dev.kyl8.waluna.mobile.ui.details.ExternalDetailsViewModel
import dev.kyl8.waluna.mobile.ui.downloads.DownloadsScreen
import dev.kyl8.waluna.mobile.ui.home.HomeScreen
import dev.kyl8.waluna.mobile.ui.library.LibraryScreen
import dev.kyl8.waluna.mobile.ui.marketplace.MarketplaceScreen
import dev.kyl8.waluna.mobile.ui.more.MoreScreen
import dev.kyl8.waluna.mobile.player.OstPlayerController
import dev.kyl8.waluna.mobile.ui.ost.OstFloatingMiniPlayer
import dev.kyl8.waluna.mobile.ui.plugins.PluginsScreen
import dev.kyl8.waluna.mobile.ui.rooms.WatchTogetherScreen
import dev.kyl8.waluna.mobile.ui.profiles.ProfileManagementScreen
import dev.kyl8.waluna.mobile.ui.profiles.ProfileWelcomeScreen
import dev.kyl8.waluna.mobile.ui.profiles.ProfilesScreen
import dev.kyl8.waluna.mobile.ui.settings.SettingsScreen
import dev.kyl8.waluna.mobile.ui.sources.SourcesScreen
import dev.kyl8.waluna.mobile.ui.watch.ExternalWatchViewModel
import dev.kyl8.waluna.mobile.ui.watch.WatchSourceScreen
import dev.kyl8.waluna.mobile.ui.watch.WatchViewModel
import kotlinx.serialization.Serializable
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject
import org.koin.core.parameter.parametersOf

private data class BottomDestination(val route: String, val label: String, val icon: WalunaIcon)
private val bottomDestinations = listOf(
    BottomDestination("home", "Início", WalunaIcon.HOME),
    BottomDestination("catalog", "Catálogo", WalunaIcon.SEARCH),
    BottomDestination("library", "Biblioteca", WalunaIcon.LIBRARY),
    BottomDestination("more", "Mais", WalunaIcon.MORE),
)

@Serializable private data class DetailsRoute(val id: Int)
@Serializable private data class WatchRoute(val animeId: Int, val episode: Double)
@Serializable private data class ExternalDetailsRoute(val selectionKey: String)
@Serializable private data class ExternalWatchRoute(val selectionKey: String, val episode: Double)

@Composable
fun WalunaApp(viewModel: AppViewModel = koinViewModel(), preferences: WalunaPreferences = koinInject()) {
    WalunaTheme {
        val context = LocalContext.current
        val reducedMotion = remember(context) { WalunaMotion.isReducedMotionEnabled(context) }
        val state by viewModel.state.collectAsStateWithLifecycle()
        val activeProfile by viewModel.activeProfile.collectAsStateWithLifecycle()
        val nativePreferences by preferences.state.collectAsStateWithLifecycle(initialValue = dev.kyl8.waluna.mobile.data.local.NativePreferences())
        CompositionLocalProvider(
            LocalWalunaServerUrl provides nativePreferences.serverUrl,
            LocalActiveProfile provides activeProfile,
            LocalDisablePersonalization provides !nativePreferences.enableProfileCosmetics,
            LocalProfileCosmeticsSettings provides ProfileCosmeticsSettingsLocal(
                enableProfileCosmetics = nativePreferences.enableProfileCosmetics,
                animateCosmeticsOnHoverOnly = nativePreferences.animateCosmeticsOnHoverOnly,
            ),
        ) {
            // Edge-to-edge root: screens with full-bleed artwork (Home hero, Details hero) rise behind the transparent status bar.
            Box(Modifier.fillMaxSize().background(WalunaColors.Background)) {
                AnimatedContent(
                    targetState = state,
                    contentKey = { it::class },
                    transitionSpec = {
                        if (reducedMotion) {
                            EnterTransition.None togetherWith ExitTransition.None
                        } else {
                            (fadeIn(WalunaMotion.enterTween(200)) + scaleIn(WalunaMotion.enterTween(240), initialScale = .988f)) togetherWith
                                fadeOut(WalunaMotion.exitTween(130)) using
                                SizeTransform(clip = false)
                        }
                    },
                    label = "app-state",
                ) { value ->
                    when (value) {
                        AppState.Discovering -> WalunaServerStatusScreen(
                            discovering = true,
                            retrying = false,
                            onRetry = viewModel::retryDiscovery,
                            onManualConnect = viewModel::connectManual,
                        )
                        is AppState.ServerOffline -> WalunaServerStatusScreen(
                            discovering = false,
                            retrying = value.retrying,
                            lastAddress = value.lastAddress,
                            error = value.error,
                            onRetry = viewModel::retryDiscovery,
                            onManualConnect = viewModel::connectManual,
                        )
                        is AppState.ChooseProfile -> ProfilesScreen(value.profiles, value.avatarGroups, viewModel::selectProfile, viewModel::createProfile)
                        is AppState.Welcome -> ProfileWelcomeScreen(value.profile, viewModel::completeWelcome)
                        AppState.Ready -> NativeNavigation(
                            reducedMotion = reducedMotion,
                            onDisconnect = viewModel::disconnect,
                            onProfilesChanged = viewModel::refreshActiveProfile,
                        )
                    }
                }
                if (nativePreferences.mobileDebugMode) {
                    WalunaFpsOverlay()
                }
            }
        }
    }
}

@Composable
private fun NativeNavigation(
    reducedMotion: Boolean,
    onDisconnect: () -> Unit,
    onProfilesChanged: () -> Unit,
    notificationsHub: MobileNotificationsHub = koinInject(),
    ostController: OstPlayerController = koinInject(),
) {
    val navController = rememberNavController()
    val notifState by notificationsHub.state.collectAsStateWithLifecycle()
    val notifScope = rememberCoroutineScope()
    var showNotifications by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        notificationsHub.checkAll(silent = true)
    }

    val bellHook = remember(notifState.badgeCount) {
        NotificationBellHook(
            unreadCount = notifState.badgeCount,
            onOpen = { showNotifications = true },
        )
    }
    val bottomRoutes = remember { bottomDestinations.mapTo(hashSetOf()) { it.route } }
    val navigateBottom: (String) -> Unit = remember(navController, bottomRoutes) {
        { destination ->
            val currentRoute = navController.currentBackStackEntry?.destination?.route.orEmpty()
            if (currentRoute != destination) {
                navController.navigate(destination) {
                    popUpTo(navController.graph.findStartDestination().id) {
                        saveState = currentRoute in bottomRoutes && currentRoute != "more"
                    }
                    launchSingleTop = true
                    restoreState = destination != "more"
                }
            }
        }
    }
    val bottomTabOrder = remember {
        bottomDestinations.mapIndexed { idx, dest -> dest.route to idx }.toMap()
    }
    val goHome = remember(navigateBottom) { { navigateBottom("home") } }
    val goSearch = remember(navigateBottom) { { navigateBottom("catalog") } }
    val goProfiles = remember(navController) { { navController.navigate("profiles") { launchSingleTop = true } } }
    CompositionLocalProvider(LocalNotificationBell provides bellHook) {
    Box(Modifier.fillMaxSize()) {
        NavHost(
            navController = navController,
            startDestination = "home",
            enterTransition = {
                if (reducedMotion) return@NavHost EnterTransition.None
                val from = initialState.destination.route.orEmpty()
                val to = targetState.destination.route.orEmpty()
                val fromTab = bottomTabOrder[from]
                val toTab = bottomTabOrder[to]
                when {
                    fromTab != null && toTab != null -> WalunaMotion.tabEnter(if (toTab >= fromTab) 1 else -1)
                    to.contains("WatchRoute") -> WalunaMotion.sheetScreenEnter()
                    else -> WalunaMotion.drillEnter()
                }
            },
            exitTransition = {
                if (reducedMotion) return@NavHost ExitTransition.None
                val from = initialState.destination.route.orEmpty()
                val to = targetState.destination.route.orEmpty()
                val fromTab = bottomTabOrder[from]
                val toTab = bottomTabOrder[to]
                when {
                    fromTab != null && toTab != null -> WalunaMotion.tabExit(if (toTab >= fromTab) 1 else -1)
                    else -> WalunaMotion.drillExit()
                }
            },
            popEnterTransition = {
                if (reducedMotion) return@NavHost EnterTransition.None
                val from = initialState.destination.route.orEmpty()
                val to = targetState.destination.route.orEmpty()
                val fromTab = bottomTabOrder[from]
                val toTab = bottomTabOrder[to]
                when {
                    fromTab != null && toTab != null -> WalunaMotion.tabEnter(if (toTab >= fromTab) 1 else -1)
                    else -> WalunaMotion.drillPopEnter()
                }
            },
            popExitTransition = {
                if (reducedMotion) return@NavHost ExitTransition.None
                val from = initialState.destination.route.orEmpty()
                val to = targetState.destination.route.orEmpty()
                val fromTab = bottomTabOrder[from]
                val toTab = bottomTabOrder[to]
                when {
                    fromTab != null && toTab != null -> WalunaMotion.tabExit(if (toTab >= fromTab) 1 else -1)
                    from.contains("WatchRoute") -> WalunaMotion.sheetScreenPopExit()
                    else -> WalunaMotion.drillPopExit()
                }
            },
        ) {
            composable("home") {
                HomeScreen(
                    onSearch = goSearch,
                    onProfile = goProfiles,
                    onAnime = { navController.navigate(DetailsRoute(it)) },
                    onCalendar = { navController.navigate("calendar") },
                    onContinue = { id, episode -> navController.navigate(WatchRoute(id, episode)) },
                )
            }
            composable("catalog") {
                CatalogScreen(
                    onAnime = { id -> navController.navigate(DetailsRoute(id)) },
                    onExternal = { selectionKey -> navController.navigate(ExternalDetailsRoute(selectionKey)) },
                    onHome = goHome,
                    onProfile = goProfiles,
                )
            }
            composable("library") {
                LibraryScreen(
                    onAnime = { id -> navController.navigate(DetailsRoute(id)) },
                    onWatch = { id, episode -> navController.navigate(WatchRoute(id, episode)) },
                    onHome = goHome,
                    onSearch = goSearch,
                    onProfile = goProfiles,
                )
            }
            composable("calendar") {
                CalendarScreen(
                    onBack = { navController.popBackStack() },
                    onAnime = { id -> navController.navigate(DetailsRoute(id)) },
                    onHome = goHome,
                    onSearch = goSearch,
                    onProfile = goProfiles,
                    onSettings = { navController.navigate("settings") },
                )
            }
            composable("more") {
                MoreScreen(
                    onNavigate = { destination ->
                        if (destination in bottomRoutes) navigateBottom(destination)
                        else navController.navigate(destination) { launchSingleTop = true }
                    },
                    onHome = goHome,
                    onSearch = goSearch,
                    onProfile = goProfiles,
                )
            }
            composable<DetailsRoute> { backStack ->
                val args = backStack.toRoute<DetailsRoute>()
                val vm = koinViewModel<DetailsViewModel>(parameters = { parametersOf(args.id) })
                DetailsScreen({ navController.popBackStack() }, { navController.navigate(DetailsRoute(it)) }, { animeId, episode -> navController.navigate(WatchRoute(animeId, episode)) }, vm)
            }
            composable<WatchRoute> { backStack ->
                val args = backStack.toRoute<WatchRoute>()
                val vm = koinViewModel<WatchViewModel>(parameters = { parametersOf(args.animeId, args.episode) })
                Box(Modifier.fillMaxSize().background(WalunaColors.Background).statusBarsPadding().navigationBarsPadding()) {
                    WatchSourceScreen(navController::popBackStack, vm)
                }
            }
            composable<ExternalDetailsRoute> { backStack ->
                val args = backStack.toRoute<ExternalDetailsRoute>()
                val vm = koinViewModel<ExternalDetailsViewModel>(parameters = { parametersOf(args.selectionKey) })
                ExternalDetailsScreen(
                    onBack = navController::popBackStack,
                    onEpisode = { episode -> navController.navigate(ExternalWatchRoute(args.selectionKey, episode)) },
                    viewModel = vm,
                )
            }
            composable<ExternalWatchRoute> { backStack ->
                val args = backStack.toRoute<ExternalWatchRoute>()
                val vm = koinViewModel<ExternalWatchViewModel>(parameters = { parametersOf(args.selectionKey, args.episode) })
                Box(Modifier.fillMaxSize().background(WalunaColors.Background).statusBarsPadding().navigationBarsPadding()) {
                    WatchSourceScreen(navController::popBackStack, vm)
                }
            }
            composable("settings") {
                Box(Modifier.fillMaxSize().background(WalunaColors.Background).statusBarsPadding().navigationBarsPadding()) {
                    SettingsScreen({ navController.popBackStack() }, onDisconnect)
                }
            }
            composable("downloads") {
                Box(Modifier.fillMaxSize().background(WalunaColors.Background).statusBarsPadding().navigationBarsPadding()) {
                    DownloadsScreen(onBack = { navController.popBackStack() })
                }
            }
            composable("watch-together") {
                Box(Modifier.fillMaxSize().background(WalunaColors.Background).statusBarsPadding().navigationBarsPadding()) {
                    WatchTogetherScreen(
                        onBack = { navController.popBackStack() },
                        onOpenAnime = { animeId, episode ->
                            navController.navigate(WatchRoute(animeId, episode))
                        },
                    )
                }
            }
            composable("marketplace") {
                Box(Modifier.fillMaxSize().background(WalunaColors.Background).statusBarsPadding().navigationBarsPadding()) {
                    MarketplaceScreen(onBack = { navController.popBackStack() })
                }
            }
            composable("sources") {
                Box(Modifier.fillMaxSize().background(WalunaColors.Background).statusBarsPadding().navigationBarsPadding()) {
                    SourcesScreen(onBack = { navController.popBackStack() })
                }
            }
            composable("plugins") {
                Box(Modifier.fillMaxSize().background(WalunaColors.Background).statusBarsPadding().navigationBarsPadding()) {
                    PluginsScreen(navController::popBackStack)
                }
            }
            composable("profiles") {
                DisposableEffect(Unit) {
                    onDispose { onProfilesChanged() }
                }
                Box(Modifier.fillMaxSize().background(WalunaColors.Background).statusBarsPadding().navigationBarsPadding()) {
                    ProfileManagementScreen(
                        onBack = {
                            onProfilesChanged()
                            navController.popBackStack()
                        },
                    )
                }
            }
        }
        // Isolate backstack observation so tab transitions never recompose the NavHost container.
        OstMiniPlayerOverlay(
            navController = navController,
            bottomRoutes = bottomRoutes,
            ostController = ostController,
            modifier = Modifier.align(Alignment.BottomCenter),
        )
        BottomBarOverlay(
            navController = navController,
            bottomRoutes = bottomRoutes,
            reducedMotion = reducedMotion,
            onNavigate = navigateBottom,
            modifier = Modifier.align(Alignment.BottomCenter),
        )
        if (showNotifications) {
            NotificationsBottomSheet(
                state = notifState,
                onDismiss = { showNotifications = false },
                onCheckNow = { notifScope.launch { notificationsHub.checkAll(silent = false) } },
                onUpdateAllExtensions = { notifScope.launch { notificationsHub.applyAllExtensionUpdates() } },
                onOpenMarketplace = { navController.navigate("marketplace") { launchSingleTop = true } },
            )
        }
    }
    }
}

@Composable
private fun OstMiniPlayerOverlay(
    navController: androidx.navigation.NavHostController,
    bottomRoutes: Set<String>,
    ostController: OstPlayerController,
    modifier: Modifier = Modifier,
) {
    val entry by navController.currentBackStackEntryAsState()
    val route = entry?.destination?.route.orEmpty()
    val isWatch = route.contains("WatchRoute") || route == "watch-together"
    val showBottomBar = route in bottomRoutes

    LaunchedEffect(isWatch) {
        if (isWatch) {
            ostController.pause()
        }
    }

    OstFloatingMiniPlayer(
        controller = ostController,
        hidden = isWatch,
        modifier = modifier
            .navigationBarsPadding()
            .padding(bottom = if (showBottomBar) 72.dp else 12.dp),
    )
}

@Composable
private fun BottomBarOverlay(
    navController: androidx.navigation.NavHostController,
    bottomRoutes: Set<String>,
    reducedMotion: Boolean,
    onNavigate: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val entry by navController.currentBackStackEntryAsState()
    val route = entry?.destination?.route.orEmpty()
    val visible = route in bottomRoutes
    AnimatedVisibility(
        visible = visible,
        modifier = modifier,
        enter = if (reducedMotion) EnterTransition.None else slideInVertically(WalunaMotion.enterTween(240)) { it } + fadeIn(WalunaMotion.enterTween(200)),
        exit = if (reducedMotion) ExitTransition.None else slideOutVertically(WalunaMotion.exitTween(190)) { it } + fadeOut(WalunaMotion.exitTween(150)),
    ) {
        BottomBar(route, onNavigate)
    }
}

@Composable
private fun BottomBar(currentRoute: String, onNavigate: (String) -> Unit) {
    // Solid opaque monochrome bar — crisp contrast, smooth GPU pill/icon feedback, zero shadow cost.
    Column(
        Modifier
            .fillMaxWidth()
            .background(WalunaColors.Sheet)
            .navigationBarsPadding(),
    ) {
        Box(Modifier.fillMaxWidth().height(0.5.dp).background(WalunaColors.Hairline))
        Row(
            Modifier
                .fillMaxWidth()
                .height(60.dp)
                .padding(horizontal = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            bottomDestinations.forEach { destination ->
                val active = currentRoute == destination.route
                val tint by animateColorAsState(
                    targetValue = if (active) WalunaColors.Text else WalunaColors.TextFaint,
                    animationSpec = WalunaMotion.enterTween(200),
                    label = "nav-tint",
                )
                val pillBg by animateColorAsState(
                    targetValue = if (active) Color.White.copy(alpha = 0.09f) else Color.Transparent,
                    animationSpec = WalunaMotion.enterTween(200),
                    label = "nav-pill",
                )
                val iconScale by animateFloatAsState(
                    targetValue = if (active) 1.08f else 1.0f,
                    animationSpec = WalunaMotion.snappySpring(),
                    label = "nav-scale",
                )
                Column(
                    Modifier
                        .weight(1f)
                        .fillMaxSize()
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                        ) { onNavigate(destination.route) },
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = androidx.compose.foundation.layout.Arrangement.Center,
                ) {
                    Box(
                        Modifier
                            .width(48.dp)
                            .height(26.dp)
                            .clip(RoundedCornerShape(999.dp))
                            .background(pillBg),
                        contentAlignment = Alignment.Center,
                    ) {
                        WalunaGlyph(
                            destination.icon,
                            Modifier
                                .size(18.dp)
                                .graphicsLayer {
                                    scaleX = iconScale
                                    scaleY = iconScale
                                },
                            tint,
                        )
                    }
                    Text(
                        destination.label,
                        color = tint,
                        style = WalunaTypography.Nav,
                        modifier = Modifier.padding(top = 3.dp),
                    )
                }
            }
        }
    }
}
