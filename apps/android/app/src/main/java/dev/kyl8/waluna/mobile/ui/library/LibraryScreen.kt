package dev.kyl8.waluna.mobile.ui.library

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.AnimeDto
import dev.kyl8.waluna.mobile.domain.model.AnimeIds
import dev.kyl8.waluna.mobile.domain.model.AnimeTitles
import dev.kyl8.waluna.mobile.domain.model.LibraryAnime
import dev.kyl8.waluna.mobile.domain.model.LibraryHistoryEntry
import dev.kyl8.waluna.mobile.domain.model.LibraryState
import dev.kyl8.waluna.mobile.ui.common.UiState
import dev.kyl8.waluna.mobile.ui.components.LocalActiveProfile
import dev.kyl8.waluna.mobile.ui.components.MessageState
import dev.kyl8.waluna.mobile.ui.components.StatePane
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import dev.kyl8.waluna.mobile.ui.details.LibraryEntryEditorSheet
import dev.kyl8.waluna.mobile.ui.profiles.ProfileAvatarView
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive
import org.koin.androidx.compose.koinViewModel
import java.util.Locale

private enum class LibraryTab(val label: String) {
    CONTINUE("Continuar"),
    WATCHING("Assistindo"),
    COMPLETED("Completos"),
    PLANNED("Planejados"),
    PAUSED("Pausados"),
    DROPPED("Dropados"),
    FAVORITES("Favoritos"),
    HISTORY("Histórico"),
}

private enum class LibrarySortMode(val label: String) {
    RECENT("Recentes"),
    SCORE("Nota"),
    TITLE("A–Z"),
    PROGRESS("Progresso"),
}

private enum class LibraryViewLayout { GRID, LIST }

private data class LibraryRowItem(
    val anilistId: Int,
    val title: String,
    val poster: String?,
    val banner: String?,
    val subtitle: String,
    val score: Double?,
    val episode: Double?,
    val progress: Float,
    val updatedAt: Long,
    val entry: LibraryAnime?,
)

@Composable
@OptIn(ExperimentalMaterial3Api::class)
fun LibraryScreen(
    onAnime: (Int) -> Unit,
    onWatch: (Int, Double) -> Unit,
    onHome: () -> Unit,
    onSearch: () -> Unit,
    onProfile: () -> Unit,
    viewModel: LibraryViewModel = koinViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val continueWatching by viewModel.continueWatching.collectAsStateWithLifecycle()
    val hiddenKeys by viewModel.hiddenKeys.collectAsStateWithLifecycle()
    val savingId by viewModel.savingId.collectAsStateWithLifecycle()
    val logoByAnimeId by viewModel.logoByAnimeId.collectAsStateWithLifecycle()
    val lifecycleOwner = LocalLifecycleOwner.current
    var tab by remember { mutableStateOf(LibraryTab.CONTINUE) }
    var sort by remember { mutableStateOf(LibrarySortMode.RECENT) }
    var layout by remember { mutableStateOf(LibraryViewLayout.GRID) }
    var search by remember { mutableStateOf("") }
    var editingEntry by remember { mutableStateOf<LibraryAnime?>(null) }
    val snackbarHostState = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val refreshing = (state as? UiState.Content)?.refreshing == true
    val activeProfile = LocalActiveProfile.current

    LaunchedEffect(activeProfile?.id) {
        if (activeProfile?.id != null && state !is UiState.Loading) {
            viewModel.refresh()
        }
    }

    LaunchedEffect(editingEntry?.anilistId) {
        editingEntry?.anilistId?.let(viewModel::ensureLogo)
    }

    DisposableEffect(viewModel, lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME && state is UiState.Content) {
                viewModel.refresh(forceRefresh = false)
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            viewModel.commitAllPendingRemovals()
        }
    }

    val openEditor: (LibraryAnime) -> Unit = { entry ->
        viewModel.ensureLogo(entry.anilistId)
        editingEntry = entry
    }

    val triggerRemove: (LibraryRowItem, LibraryRemovalMode) -> Unit = { item, removalMode ->
        val itemKey = "${tab.name}:${item.anilistId}"
        viewModel.stageRemove(itemKey, item.anilistId, removalMode)
        scope.launch {
            snackbarHostState.currentSnackbarData?.dismiss()
            val msg = if (removalMode == LibraryRemovalMode.DISMISS_CONTINUE_WATCHING) {
                "Removido de Continuar assistindo"
            } else {
                "${item.title} removido da biblioteca"
            }
            val result = snackbarHostState.showSnackbar(
                message = msg,
                actionLabel = "Desfazer",
                duration = SnackbarDuration.Short,
            )
            if (result == SnackbarResult.ActionPerformed) {
                viewModel.undoRemove(itemKey)
            } else {
                viewModel.commitRemove(itemKey)
            }
        }
    }

    Box(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        StatePane(state, { viewModel.refresh(forceRefresh = true) }, loading = { LibrarySkeleton() }) { content ->
            val query = search.trim().lowercase()
            val items = remember(content, continueWatching, tab, hiddenKeys, query, sort) {
                val base = content.rows(tab, continueWatching)
                    .filterNot { "${tab.name}:${it.anilistId}" in hiddenKeys }
                    .filter { query.isBlank() || it.title.lowercase().contains(query) }
                when (sort) {
                    LibrarySortMode.RECENT -> base.sortedByDescending { it.updatedAt }
                    LibrarySortMode.SCORE -> base.sortedByDescending { it.score ?: -1.0 }
                    LibrarySortMode.TITLE -> base.sortedBy { it.title.lowercase() }
                    LibrarySortMode.PROGRESS -> base.sortedByDescending { it.progress }
                }
            }
            val heroItem = items.firstOrNull()
            LaunchedEffect(heroItem?.anilistId) {
                heroItem?.anilistId?.let(viewModel::ensureLogo)
            }
            val counts = remember(content.anime, content.history, continueWatching, hiddenKeys) {
                val historyIds = content.history.mapTo(hashSetOf()) { it.anilistId }
                mapOf(
                    LibraryTab.CONTINUE to continueWatching.count { "${LibraryTab.CONTINUE.name}:${it.anilistId}" !in hiddenKeys },
                    LibraryTab.WATCHING to content.anime.count { it.status == "watching" && "${LibraryTab.WATCHING.name}:${it.anilistId}" !in hiddenKeys },
                    LibraryTab.COMPLETED to content.anime.count { it.status == "completed" && "${LibraryTab.COMPLETED.name}:${it.anilistId}" !in hiddenKeys },
                    LibraryTab.PLANNED to content.anime.count { it.status == "planned" && "${LibraryTab.PLANNED.name}:${it.anilistId}" !in hiddenKeys },
                    LibraryTab.PAUSED to content.anime.count { it.status == "paused" && "${LibraryTab.PAUSED.name}:${it.anilistId}" !in hiddenKeys },
                    LibraryTab.DROPPED to content.anime.count { it.status == "dropped" && "${LibraryTab.DROPPED.name}:${it.anilistId}" !in hiddenKeys },
                    LibraryTab.FAVORITES to content.anime.count { it.favorite && "${LibraryTab.FAVORITES.name}:${it.anilistId}" !in hiddenKeys },
                    LibraryTab.HISTORY to historyIds.count { "${LibraryTab.HISTORY.name}:$it" !in hiddenKeys },
                )
            }
            val effectiveLayout = if (tab == LibraryTab.HISTORY) LibraryViewLayout.LIST else layout
            val removalMode = if (tab == LibraryTab.CONTINUE || tab == LibraryTab.HISTORY) {
                LibraryRemovalMode.DISMISS_CONTINUE_WATCHING
            } else {
                LibraryRemovalMode.REMOVE_FROM_LIBRARY
            }

            PullToRefreshBox(
                isRefreshing = refreshing,
                onRefresh = { viewModel.refresh(forceRefresh = true) },
                modifier = Modifier.fillMaxSize(),
            ) {
                if (effectiveLayout == LibraryViewLayout.GRID) {
                    LazyVerticalGrid(
                        columns = GridCells.Fixed(3),
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(bottom = 86.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        item(span = { GridItemSpan(3) }, key = "lib-header") {
                            LibraryTopSection(
                                heroItem = heroItem,
                                heroLogoUrl = heroItem?.anilistId?.let { logoByAnimeId[it] },
                                heroLogoKnown = heroItem?.anilistId?.let { it in logoByAnimeId } ?: true,
                                activeProfileName = activeProfile?.name ?: "Waluna",
                                activeProfileAvatar = activeProfile?.avatar,
                                activeProfileAccent = activeProfile?.accentColor,
                                activeProfileCosmetics = activeProfile?.cosmetics,
                                tab = tab,
                                counts = counts,
                                search = search,
                                sort = sort,
                                layout = effectiveLayout,
                                showLayoutToggle = tab != LibraryTab.HISTORY,
                                onProfile = onProfile,
                                onTabSelect = { tab = it },
                                onSearchChange = { search = it },
                                onSortChange = { sort = it },
                                onToggleLayout = {
                                    layout = if (layout == LibraryViewLayout.GRID) LibraryViewLayout.LIST else LibraryViewLayout.GRID
                                },
                                onHeroPrimary = { hero ->
                                    val ep = hero.episode
                                    if ((tab == LibraryTab.CONTINUE || tab == LibraryTab.WATCHING) && ep != null) {
                                        onWatch(hero.anilistId, ep)
                                    } else {
                                        onAnime(hero.anilistId)
                                    }
                                },
                                onHeroEdit = { hero -> hero.entry?.let(openEditor) },
                            )
                        }

                        if (items.isEmpty()) {
                            item(span = { GridItemSpan(3) }, key = "lib-empty") {
                                MessageState(
                                    if (query.isNotBlank()) "Nenhum resultado para \"$search\"." else emptyMessage(tab),
                                    null,
                                ) {}
                            }
                        } else {
                            itemsIndexed(items, key = { _, it -> "${tab.name}:grid:${it.anilistId}" }, contentType = { _, _ -> "lib-grid-card" }) { index, item ->
                                val col = index % 3
                                Box(
                                    Modifier.padding(
                                        start = if (col == 0) 16.dp else 0.dp,
                                        end = if (col == 2) 16.dp else 0.dp,
                                    ),
                                ) {
                                    LibraryGridCard(
                                        item = item,
                                        onClick = {
                                            val ep = item.episode
                                            if (tab == LibraryTab.CONTINUE && ep != null) onWatch(item.anilistId, ep)
                                            else onAnime(item.anilistId)
                                        },
                                        onEdit = item.entry?.let { e -> { openEditor(e) } },
                                    )
                                }
                            }
                        }
                    }
                } else {
                    LazyColumn(
                        Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(bottom = 86.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        item(key = "lib-header") {
                            LibraryTopSection(
                                heroItem = heroItem,
                                heroLogoUrl = heroItem?.anilistId?.let { logoByAnimeId[it] },
                                heroLogoKnown = heroItem?.anilistId?.let { it in logoByAnimeId } ?: true,
                                activeProfileName = activeProfile?.name ?: "Waluna",
                                activeProfileAvatar = activeProfile?.avatar,
                                activeProfileAccent = activeProfile?.accentColor,
                                activeProfileCosmetics = activeProfile?.cosmetics,
                                tab = tab,
                                counts = counts,
                                search = search,
                                sort = sort,
                                layout = effectiveLayout,
                                showLayoutToggle = tab != LibraryTab.HISTORY,
                                onProfile = onProfile,
                                onTabSelect = { tab = it },
                                onSearchChange = { search = it },
                                onSortChange = { sort = it },
                                onToggleLayout = {
                                    layout = if (layout == LibraryViewLayout.GRID) LibraryViewLayout.LIST else LibraryViewLayout.GRID
                                },
                                onHeroPrimary = { hero ->
                                    val ep = hero.episode
                                    if ((tab == LibraryTab.CONTINUE || tab == LibraryTab.WATCHING || tab == LibraryTab.HISTORY) && ep != null) {
                                        onWatch(hero.anilistId, ep)
                                    } else {
                                        onAnime(hero.anilistId)
                                    }
                                },
                                onHeroEdit = { hero -> hero.entry?.let(openEditor) },
                            )
                        }

                        if (items.isEmpty()) {
                            item(key = "lib-empty") {
                                MessageState(
                                    if (query.isNotBlank()) "Nenhum resultado para \"$search\"." else emptyMessage(tab),
                                    null,
                                ) {}
                            }
                        } else {
                            items(items, key = { "${tab.name}:list:${it.anilistId}" }, contentType = { "lib-list-row" }) { item ->
                                Box(Modifier.padding(horizontal = 16.dp)) {
                                    LibraryListRow(
                                        item = item,
                                        busy = savingId == item.anilistId,
                                        onClick = {
                                            val ep = item.episode
                                            if ((tab == LibraryTab.CONTINUE || tab == LibraryTab.HISTORY) && ep != null) {
                                                onWatch(item.anilistId, ep)
                                            } else {
                                                onAnime(item.anilistId)
                                            }
                                        },
                                        onQuickIncrement = item.entry?.takeIf {
                                            it.status != "completed" && (it.totalEpisodes == null || (it.episodesWatched ?: it.progress.watchedEpisodes.size) < it.totalEpisodes)
                                        }?.let { e -> { viewModel.incrementEpisode(e) } },
                                        onEdit = item.entry?.let { e -> { openEditor(e) } },
                                        onRemove = { triggerRemove(item, removalMode) },
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        SnackbarHost(
            hostState = snackbarHostState,
            modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 72.dp),
        )
    }

    editingEntry?.let { entry ->
        LibraryEntryEditorSheet(
            anime = AnimeDto(
                id = JsonPrimitive(entry.anilistId),
                ids = AnimeIds(anilist = entry.anilistId),
                title = JsonPrimitive(entry.title),
                titles = AnimeTitles(display = entry.title),
                episodes = entry.totalEpisodes,
            ),
            entry = entry,
            saving = savingId == entry.anilistId,
            logoUrl = logoByAnimeId[entry.anilistId],
            onDismiss = { editingEntry = null },
            onSave = { patch ->
                viewModel.saveEntry(entry.anilistId, patch) { editingEntry = null }
            },
            onRemove = {
                viewModel.removeEntryImmediately(entry.anilistId) { editingEntry = null }
            },
        )
    }
}

private val LibHeroScrim = Brush.verticalGradient(
    0.0f to WalunaColors.Background.copy(alpha = 0.55f),
    0.5f to WalunaColors.Background.copy(alpha = 0.80f),
    1.0f to WalunaColors.Background,
)

@Composable
private fun LibraryTopSection(
    heroItem: LibraryRowItem?,
    heroLogoUrl: String?,
    heroLogoKnown: Boolean,
    activeProfileName: String,
    activeProfileAvatar: String?,
    activeProfileAccent: String?,
    activeProfileCosmetics: dev.kyl8.waluna.mobile.domain.model.ProfileCosmetics?,
    tab: LibraryTab,
    counts: Map<LibraryTab, Int>,
    search: String,
    sort: LibrarySortMode,
    layout: LibraryViewLayout,
    showLayoutToggle: Boolean,
    onProfile: () -> Unit,
    onTabSelect: (LibraryTab) -> Unit,
    onSearchChange: (String) -> Unit,
    onSortChange: (LibrarySortMode) -> Unit,
    onToggleLayout: () -> Unit,
    onHeroPrimary: (LibraryRowItem) -> Unit,
    onHeroEdit: (LibraryRowItem) -> Unit,
) {
    Column(Modifier.fillMaxWidth()) {
        // Compact Desktop-inspired Library Hero with centered clearlogo & quick actions
        Box(
            Modifier
                .fillMaxWidth()
                .heightIn(min = if (heroItem != null) 256.dp else 88.dp)
                .background(WalunaColors.Background),
        ) {
            if (heroItem != null) {
                WalunaImage(
                    url = heroItem.banner?.takeIf(String::isNotBlank) ?: heroItem.poster?.takeIf(String::isNotBlank),
                    contentDescription = heroItem.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.matchParentSize(),
                    backgroundColor = WalunaColors.Surface,
                )
                Box(Modifier.matchParentSize().background(LibHeroScrim))
            }

            Column(Modifier.fillMaxWidth().statusBarsPadding()) {
                // Top bar
                Row(
                    Modifier
                        .fillMaxWidth()
                        .height(54.dp)
                        .padding(horizontal = 16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Biblioteca", color = WalunaColors.Text, style = WalunaTypography.Title, modifier = Modifier.weight(1f))
                    Box(
                        Modifier.size(40.dp).walunaPressable(onClick = onProfile),
                        contentAlignment = Alignment.Center,
                    ) {
                        ProfileAvatarView(
                            name = activeProfileName,
                            avatar = activeProfileAvatar,
                            accentColor = activeProfileAccent,
                            size = 32.dp,
                            cosmetics = activeProfileCosmetics,
                            decoration = dev.kyl8.waluna.mobile.ui.components.LocalActiveProfile.current?.avatarDecoration,
                        )
                    }
                }

                // Centered Hero Spotlight (matching Desktop LibraryHero with centered clearlogo)
                if (heroItem != null) {
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 24.dp, vertical = 14.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        if (!heroLogoUrl.isNullOrBlank()) {
                            WalunaImage(
                                url = heroLogoUrl,
                                contentDescription = heroItem.title,
                                contentScale = ContentScale.Fit,
                                alignment = Alignment.Center,
                                proxyRemote = true,
                                backgroundColor = Color.Transparent,
                                modifier = Modifier
                                    .heightIn(max = 58.dp)
                                    .widthIn(max = 240.dp),
                            )
                        } else if (!heroLogoKnown) {
                            // Reserve clean height while clearlogo lookup finishes so raw text never flashes and morphs.
                            Spacer(Modifier.height(58.dp))
                        } else {
                            Text(
                                heroItem.title,
                                color = WalunaColors.Text,
                                style = WalunaTypography.Title,
                                textAlign = TextAlign.Center,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        if (heroItem.subtitle.isNotBlank()) {
                            Text(
                                heroItem.subtitle,
                                color = WalunaColors.TextMuted,
                                style = WalunaTypography.Meta,
                                modifier = Modifier.padding(top = 6.dp),
                            )
                        }
                        Row(
                            Modifier.padding(top = 14.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Row(
                                Modifier
                                    .height(38.dp)
                                    .clip(RoundedCornerShape(WalunaShapes.Pill))
                                    .background(WalunaColors.Accent)
                                    .walunaPressable { onHeroPrimary(heroItem) }
                                    .padding(horizontal = 18.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                WalunaGlyph(WalunaIcon.PLAY, Modifier.size(12.dp), WalunaColors.Background)
                                Text(
                                    if (tab == LibraryTab.CONTINUE || tab == LibraryTab.WATCHING) "Continuar" else "Abrir",
                                    color = WalunaColors.Background,
                                    style = WalunaTypography.Meta,
                                )
                            }
                            if (heroItem.entry != null) {
                                Row(
                                    Modifier
                                        .height(38.dp)
                                        .clip(RoundedCornerShape(WalunaShapes.Pill))
                                        .background(Color.White.copy(alpha = 0.1f))
                                        .walunaPressable { onHeroEdit(heroItem) }
                                        .padding(horizontal = 15.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    WalunaGlyph(WalunaIcon.EDIT, Modifier.size(12.dp), WalunaColors.Text)
                                    Text("Editar", color = WalunaColors.Text, style = WalunaTypography.Meta)
                                }
                            }
                        }
                    }
                }
            }
        }

        // Tabs row
        Row(
            Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(7.dp),
        ) {
            LibraryTab.entries.forEach { item ->
                val active = tab == item
                val count = counts[item] ?: 0
                Row(
                    Modifier
                        .clip(RoundedCornerShape(WalunaShapes.Pill))
                        .background(if (active) WalunaColors.Accent else WalunaColors.Surface)
                        .walunaPressable { onTabSelect(item) }
                        .padding(horizontal = 12.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Text(
                        item.label,
                        color = if (active) WalunaColors.Background else WalunaColors.TextMuted,
                        style = WalunaTypography.Meta,
                    )
                    if (count > 0) {
                        Text(
                            count.toString(),
                            color = if (active) WalunaColors.Background.copy(alpha = 0.65f) else WalunaColors.TextFaint,
                            style = WalunaTypography.Micro,
                        )
                    }
                }
            }
        }

        // Search + Grid/List toggle
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                Modifier
                    .weight(1f)
                    .height(40.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(WalunaColors.Surface)
                    .padding(horizontal = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                WalunaGlyph(WalunaIcon.SEARCH, Modifier.size(14.dp), WalunaColors.TextFaint)
                BasicTextField(
                    value = search,
                    onValueChange = onSearchChange,
                    singleLine = true,
                    cursorBrush = SolidColor(WalunaColors.Text),
                    textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 13.sp),
                    modifier = Modifier.weight(1f),
                    decorationBox = { inner ->
                        Box {
                            if (search.isBlank()) Text("Filtrar na lista...", color = WalunaColors.TextFaint, style = WalunaTypography.Body)
                            inner()
                        }
                    },
                )
                if (search.isNotBlank()) {
                    Box(
                        Modifier.size(24.dp).clip(CircleShape).walunaPressable { onSearchChange("") },
                        contentAlignment = Alignment.Center,
                    ) {
                        WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(11.dp), WalunaColors.TextMuted)
                    }
                }
            }
            if (showLayoutToggle) {
                Box(
                    Modifier
                        .size(40.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(WalunaColors.Surface)
                        .walunaPressable(onClick = onToggleLayout),
                    contentAlignment = Alignment.Center,
                ) {
                    WalunaGlyph(
                        if (layout == LibraryViewLayout.GRID) WalunaIcon.LIST else WalunaIcon.FILTER,
                        Modifier.size(16.dp),
                        WalunaColors.TextSecondary,
                    )
                }
            }
        }

        // Compact sort pills
        Row(
            Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            LibrarySortMode.entries.forEach { mode ->
                val active = sort == mode
                Text(
                    mode.label,
                    color = if (active) WalunaColors.Text else WalunaColors.TextFaint,
                    style = WalunaTypography.Micro,
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(if (active) Color.White.copy(alpha = 0.09f) else Color.Transparent)
                        .walunaPressable { onSortChange(mode) }
                        .padding(horizontal = 9.dp, vertical = 5.dp),
                )
            }
        }
    }
}

@Composable
private fun LibraryGridCard(
    item: LibraryRowItem,
    onClick: () -> Unit,
    onEdit: (() -> Unit)?,
) {
    Column(
        Modifier
            .fillMaxWidth()
            .walunaPressable(onClick = onClick),
    ) {
        Box(
            Modifier
                .fillMaxWidth()
                .aspectRatio(2f / 3f)
                .clip(RoundedCornerShape(10.dp))
                .background(WalunaColors.Surface),
        ) {
            WalunaImage(item.poster, item.title, Modifier.fillMaxSize())
            if (item.score != null && item.score > 0.0) {
                Row(
                    Modifier
                        .align(Alignment.TopStart)
                        .padding(5.dp)
                        .clip(RoundedCornerShape(6.dp))
                        .background(Color.Black.copy(alpha = 0.72f))
                        .padding(horizontal = 5.dp, vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    WalunaGlyph(WalunaIcon.STAR, Modifier.size(9.dp), WalunaColors.Amber)
                    Text(String.format(Locale.ROOT, "%.1f", item.score), color = Color.White, style = WalunaTypography.Micro)
                }
            }
            if (onEdit != null) {
                Box(
                    Modifier
                        .align(Alignment.TopEnd)
                        .padding(5.dp)
                        .size(26.dp)
                        .clip(CircleShape)
                        .background(Color.Black.copy(alpha = 0.72f))
                        .walunaPressable(onClick = onEdit),
                    contentAlignment = Alignment.Center,
                ) {
                    WalunaGlyph(WalunaIcon.EDIT, Modifier.size(11.dp), Color.White)
                }
            }
            if (item.progress > 0f) {
                Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(3.dp).background(Color.Black.copy(alpha = 0.55f))) {
                    Box(Modifier.fillMaxWidth(item.progress).height(3.dp).background(WalunaColors.Text))
                }
            }
        }
        Text(
            item.title,
            color = WalunaColors.Text,
            style = WalunaTypography.Meta,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(top = 6.dp),
        )
        if (item.subtitle.isNotBlank()) {
            Text(
                item.subtitle,
                color = WalunaColors.TextFaint,
                style = WalunaTypography.Micro,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = 2.dp),
            )
        }
    }
}

@Composable
private fun LibraryListRow(
    item: LibraryRowItem,
    busy: Boolean,
    onClick: () -> Unit,
    onQuickIncrement: (() -> Unit)?,
    onEdit: (() -> Unit)?,
    onRemove: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .height(98.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(WalunaColors.Surface)
            .walunaPressable(onClick = onClick),
    ) {
        Box(Modifier.width(68.dp).fillMaxSize()) {
            WalunaImage(item.poster, item.title, Modifier.fillMaxSize())
            if (item.progress > 0f) {
                Box(Modifier.align(Alignment.BottomStart).fillMaxWidth(item.progress).height(3.dp).background(WalunaColors.Text))
            }
        }
        Column(Modifier.weight(1f).align(Alignment.CenterVertically).padding(start = 12.dp, end = 6.dp)) {
            Text(item.title, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Row(
                Modifier.padding(top = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (item.subtitle.isNotBlank()) {
                    Text(item.subtitle, color = WalunaColors.TextMuted, style = WalunaTypography.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                }
                item.score?.takeIf { it > 0.0 }?.let { score ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                        WalunaGlyph(WalunaIcon.STAR, Modifier.size(11.dp), WalunaColors.Amber)
                        Text(String.format(Locale.ROOT, "%.1f", score), color = WalunaColors.TextSecondary, style = WalunaTypography.Meta)
                    }
                }
            }
        }
        Row(
            Modifier.align(Alignment.CenterVertically).padding(end = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            if (onQuickIncrement != null) {
                Box(
                    Modifier
                        .height(32.dp)
                        .clip(RoundedCornerShape(WalunaShapes.Pill))
                        .background(Color.White.copy(alpha = 0.09f))
                        .walunaPressable(enabled = !busy, onClick = onQuickIncrement)
                        .padding(horizontal = 9.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text("+1", color = WalunaColors.Text, style = WalunaTypography.Meta)
                }
            }
            if (onEdit != null) {
                Box(
                    Modifier
                        .size(32.dp)
                        .clip(CircleShape)
                        .background(Color.White.copy(alpha = 0.05f))
                        .walunaPressable(enabled = !busy, onClick = onEdit),
                    contentAlignment = Alignment.Center,
                ) {
                    WalunaGlyph(WalunaIcon.EDIT, Modifier.size(13.dp), WalunaColors.TextSecondary)
                }
            }
            Box(
                Modifier.size(32.dp).clip(CircleShape).walunaPressable(enabled = !busy, onClick = onRemove),
                contentAlignment = Alignment.Center,
            ) {
                WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(13.dp), WalunaColors.TextFaint)
            }
        }
    }
}

@Composable
private fun LibrarySkeleton() {
    Column(Modifier.fillMaxSize().statusBarsPadding().padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        WalunaSkeleton(Modifier.fillMaxWidth().height(200.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            repeat(3) { WalunaSkeleton(Modifier.weight(1f).aspectRatio(2f / 3f)) }
        }
    }
}

private fun LibraryState.rows(
    tab: LibraryTab,
    serverContinueWatching: List<LibraryAnime>,
): List<LibraryRowItem> {
    val animeById = anime.associateBy { it.anilistId }
    return when (tab) {
        LibraryTab.CONTINUE -> serverContinueWatching
            .map(LibraryAnime::asContinueRow)
            .sortedByDescending(LibraryRowItem::updatedAt)
        LibraryTab.WATCHING -> anime.filter { it.status == "watching" }.map(LibraryAnime::asRow)
        LibraryTab.COMPLETED -> anime.filter { it.status == "completed" }.map(LibraryAnime::asRow)
        LibraryTab.PLANNED -> anime.filter { it.status == "planned" }.map(LibraryAnime::asRow)
        LibraryTab.PAUSED -> anime.filter { it.status == "paused" }.map(LibraryAnime::asRow)
        LibraryTab.DROPPED -> anime.filter { it.status == "dropped" }.map(LibraryAnime::asRow)
        LibraryTab.FAVORITES -> anime.filter(LibraryAnime::favorite).map(LibraryAnime::asRow)
        LibraryTab.HISTORY -> history.groupBy(LibraryHistoryEntry::anilistId)
            .values
            .map { it.maxByOrNull(LibraryHistoryEntry::watchedAt)!! }
            .map { it.asRow(animeById[it.anilistId]) }
    }
}

private fun LibraryAnime.asContinueRow(): LibraryRowItem {
    val current = progress.currentEpisode ?: currentEpisode ?: (episodesWatched?.toDouble() ?: 0.0)
    val base = if (current > 0.0) current else 1.0
    val targetEp = if (progress.completed) {
        val next = base + 1.0
        val total = totalEpisodes?.takeIf { it > 0 }?.toDouble()
        if (total != null) next.coerceAtMost(total) else next
    } else {
        base
    }
    val pct = if (progress.completed) {
        0f
    } else {
        val cur = progress.currentTime ?: 0.0
        val dur = progress.duration ?: 0.0
        if (dur > 0.0 && cur > 0.0) (cur / dur).toFloat().coerceIn(0.04f, 1f) else 0f
    }
    val sub = if (progress.completed) {
        "Próximo · Ep. ${formatEp(targetEp)}"
    } else {
        val cur = progress.currentTime ?: 0.0
        val dur = progress.duration ?: 0.0
        val remMin = ((dur - cur) / 60.0).toInt()
        if (dur > 0.0 && remMin > 0) "Ep. ${formatEp(targetEp)} · ${remMin}m"
        else "Ep. ${formatEp(targetEp)}"
    }
    return LibraryRowItem(
        anilistId = anilistId,
        title = title,
        poster = poster,
        banner = banner,
        subtitle = sub,
        score = score,
        episode = targetEp,
        progress = pct,
        updatedAt = updatedAt,
        entry = this,
    )
}

private fun LibraryAnime.asRow(): LibraryRowItem {
    val watched = episodesWatched ?: progress.watchedEpisodes.size
    val epText = when {
        totalEpisodes != null && totalEpisodes > 0 -> "$watched/$totalEpisodes eps"
        watched > 0 -> "$watched eps"
        progress.currentEpisode != null -> "Ep. ${formatEp(progress.currentEpisode)}"
        else -> ""
    }
    val pct = when {
        totalEpisodes != null && totalEpisodes > 0 && watched > 0 -> (watched.toFloat() / totalEpisodes.toFloat()).coerceIn(0f, 1f)
        progress.duration != null && progress.duration > 0.0 && progress.currentTime != null ->
            (progress.currentTime / progress.duration).toFloat().coerceIn(0f, 1f)
        else -> 0f
    }
    return LibraryRowItem(
        anilistId = anilistId,
        title = title,
        poster = poster,
        banner = banner,
        subtitle = epText,
        score = score,
        episode = progress.currentEpisode ?: (watched + 1).toDouble().takeIf { watched > 0 },
        progress = pct,
        updatedAt = updatedAt,
        entry = this,
    )
}

private fun LibraryHistoryEntry.asRow(linked: LibraryAnime?) = LibraryRowItem(
    anilistId = anilistId,
    title = title,
    poster = poster,
    banner = banner ?: linked?.banner,
    subtitle = "Ep. ${formatEp(episodeNumber)}",
    score = linked?.score,
    episode = episodeNumber,
    progress = (progressPercent / 100.0).toFloat().coerceIn(0f, 1f),
    updatedAt = watchedAt,
    entry = linked,
)

private fun formatEp(value: Double): String = if (value % 1.0 == 0.0) value.toInt().toString() else value.toString()

private fun emptyMessage(tab: LibraryTab): String = when (tab) {
    LibraryTab.CONTINUE -> "Nenhum episódio em andamento."
    LibraryTab.WATCHING -> "Nenhum anime em Assistindo."
    LibraryTab.COMPLETED -> "Nenhum anime completo ainda."
    LibraryTab.PLANNED -> "Sua lista de planejados está vazia."
    LibraryTab.PAUSED -> "Nenhum anime pausado."
    LibraryTab.DROPPED -> "Nenhum anime dropado."
    LibraryTab.FAVORITES -> "Você ainda não favoritou nenhum anime."
    LibraryTab.HISTORY -> "Seu histórico está vazio."
}
