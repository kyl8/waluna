package dev.kyl8.waluna.mobile.ui.library

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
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
import kotlinx.coroutines.launch
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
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
import dev.kyl8.waluna.mobile.ui.components.WalunaTopBar
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import org.koin.androidx.compose.koinViewModel

private enum class LibraryTab(val label: String) {
    HISTORY("Histórico"),
    FAVORITES("Favoritos"),
    PLANNED("Minha lista"),
}

private data class LibraryRowItem(
    val anilistId: Int,
    val title: String,
    val poster: String?,
    val subtitle: String,
    val episode: Double?,
    val progress: Float,
    val updatedAt: Long,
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
    val hiddenIds by viewModel.hiddenIds.collectAsStateWithLifecycle()
    var tab by remember { mutableStateOf(LibraryTab.HISTORY) }
    val snackbarHostState = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val refreshing = (state as? UiState.Content)?.refreshing == true
    val activeProfileId = LocalActiveProfile.current?.id

    LaunchedEffect(activeProfileId) {
        if (activeProfileId != null && state !is UiState.Loading) {
            viewModel.refresh()
        }
    }

    DisposableEffect(viewModel) {
        onDispose { viewModel.commitAllPendingRemovals() }
    }

    Box(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        Column(Modifier.fillMaxSize()) {
            WalunaTopBar(title = "Biblioteca", onProfile = onProfile)
            val library = (state as? UiState.Content)?.value
            LibraryTabs(
                selected = tab,
                counts = mapOf(
                    LibraryTab.HISTORY to (library?.history?.map(LibraryHistoryEntry::anilistId)?.distinct()?.count { it !in hiddenIds } ?: 0),
                    LibraryTab.FAVORITES to (library?.anime?.count { it.favorite && it.anilistId !in hiddenIds } ?: 0),
                    LibraryTab.PLANNED to (library?.anime?.count { it.status == "planned" && it.anilistId !in hiddenIds } ?: 0),
                ),
            ) { tab = it }
            StatePane(state, viewModel::refresh, loading = { LibrarySkeleton() }) { content ->
                val items = remember(content, tab, hiddenIds) {
                    content.rows(tab).filterNot { it.anilistId in hiddenIds }
                }
                PullToRefreshBox(
                    isRefreshing = refreshing,
                    onRefresh = viewModel::refresh,
                    modifier = Modifier.fillMaxSize(),
                ) {
                    if (items.isEmpty()) {
                        MessageState(emptyMessage(tab), null) {}
                    } else {
                        LazyColumn(
                            Modifier.fillMaxSize(),
                            contentPadding = PaddingValues(16.dp, 14.dp, 16.dp, 100.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            items(items, key = { "${tab.name}:${it.anilistId}" }, contentType = { "library-row" }) { item ->
                                LibraryRow(
                                    item = item,
                                    onClick = {
                                        val episode = item.episode
                                        if (tab == LibraryTab.HISTORY && episode != null) onWatch(item.anilistId, episode)
                                        else onAnime(item.anilistId)
                                    },
                                    onRemove = {
                                        viewModel.stageRemove(item.anilistId)
                                        scope.launch {
                                            snackbarHostState.currentSnackbarData?.dismiss()
                                            val result = snackbarHostState.showSnackbar(
                                                message = "${item.title} removido",
                                                actionLabel = "Desfazer",
                                                duration = SnackbarDuration.Short,
                                            )
                                            if (result == SnackbarResult.ActionPerformed) {
                                                viewModel.undoRemove(item.anilistId)
                                            } else {
                                                viewModel.commitRemove(item.anilistId)
                                            }
                                        }
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }
        SnackbarHost(
            hostState = snackbarHostState,
            modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 78.dp),
        )
    }
}

@Composable
private fun LibrarySkeleton() {
    Column(Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        repeat(5) {
            Row(Modifier.fillMaxWidth().height(112.dp)) {
                WalunaSkeleton(Modifier.width(78.dp).fillMaxSize())
                Column(Modifier.weight(1f).padding(start = 13.dp, top = 23.dp)) {
                    WalunaSkeleton(Modifier.fillMaxWidth(.76f).height(18.dp))
                    WalunaSkeleton(Modifier.padding(top = 12.dp).fillMaxWidth(.45f).height(13.dp))
                }
            }
        }
    }
}

@Composable
private fun LibraryTabs(selected: LibraryTab, counts: Map<LibraryTab, Int>, onSelect: (LibraryTab) -> Unit) {
    Row(
        Modifier.padding(horizontal = 16.dp).fillMaxWidth().height(46.dp)
            .background(WalunaColors.Surface, RoundedCornerShape(23.dp)).padding(3.dp),
    ) {
        LibraryTab.entries.forEach { tab ->
            val active = selected == tab
            Row(
                Modifier.weight(1f).fillMaxSize().clip(RoundedCornerShape(20.dp))
                    .background(if (active) WalunaColors.Text else Color.Transparent)
                    .walunaPressable(pressedScale = .97f) { onSelect(tab) },
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(tab.label, color = if (active) Color.Black else WalunaColors.TextMuted, style = WalunaTypography.Meta, maxLines = 1)
                val count = counts[tab] ?: 0
                if (count > 0) {
                    Text(
                        count.toString(),
                        color = if (active) Color.Black.copy(alpha = .65f) else WalunaColors.TextFaint,
                        style = WalunaTypography.Meta,
                        modifier = Modifier.padding(start = 5.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun LibraryRow(item: LibraryRowItem, onClick: () -> Unit, onRemove: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().height(112.dp).clip(RoundedCornerShape(14.dp))
            .background(WalunaColors.Surface).walunaPressable(onClick = onClick),
    ) {
        Box(Modifier.width(78.dp).fillMaxSize()) {
            WalunaImage(item.poster, item.title, Modifier.fillMaxSize())
            if (item.progress > 0f) {
                Box(Modifier.align(Alignment.BottomStart).fillMaxWidth(item.progress).height(3.dp).background(WalunaColors.Text))
            }
        }
        Column(Modifier.weight(1f).align(Alignment.CenterVertically).padding(horizontal = 13.dp)) {
            Text(item.title, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (item.subtitle.isNotBlank()) {
                Text(item.subtitle, color = WalunaColors.TextMuted, style = WalunaTypography.Meta, maxLines = 1, modifier = Modifier.padding(top = 8.dp))
            }
        }
        Box(
            Modifier.size(46.dp).align(Alignment.CenterVertically).walunaPressable(pressedScale = .9f, onClick = onRemove),
            contentAlignment = Alignment.Center,
        ) {
            WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(14.dp), WalunaColors.TextFaint)
        }
    }
}

private fun LibraryState.rows(tab: LibraryTab): List<LibraryRowItem> = when (tab) {
    LibraryTab.FAVORITES -> anime.filter(LibraryAnime::favorite).map(LibraryAnime::asRow)
    LibraryTab.PLANNED -> anime.filter { it.status == "planned" }.map(LibraryAnime::asRow)
    LibraryTab.HISTORY -> {
        val historyByAnime = history.groupBy(LibraryHistoryEntry::anilistId).mapValues { (_, values) ->
            values.maxByOrNull(LibraryHistoryEntry::watchedAt)!!
        }
        val rows = historyByAnime.values.map(LibraryHistoryEntry::asRow).toMutableList()
        anime.asSequence()
            .filter { it.progress.started && it.anilistId !in historyByAnime }
            .map(LibraryAnime::asRow)
            .forEach(rows::add)
        rows.sortedByDescending(LibraryRowItem::updatedAt)
    }
}

private fun LibraryAnime.asRow() = LibraryRowItem(
    anilistId = anilistId,
    title = title,
    poster = poster,
    subtitle = progress.episodeTitle ?: progress.currentEpisode?.let { "Episódio ${formatEpisode(it)}" }.orEmpty(),
    episode = progress.currentEpisode,
    progress = ((progress.currentTime ?: 0.0) / (progress.duration ?: 1.0)).toFloat().coerceIn(0f, 1f),
    updatedAt = updatedAt,
)

private fun LibraryHistoryEntry.asRow() = LibraryRowItem(
    anilistId = anilistId,
    title = title,
    poster = poster,
    subtitle = episodeTitle ?: "Episódio ${formatEpisode(episodeNumber)}",
    episode = episodeNumber,
    progress = (progressPercent / 100.0).toFloat().coerceIn(0f, 1f),
    updatedAt = watchedAt,
)

private fun emptyMessage(tab: LibraryTab): String = when (tab) {
    LibraryTab.HISTORY -> "Você ainda não começou nenhum episódio."
    LibraryTab.FAVORITES -> "Seus favoritos aparecerão aqui."
    LibraryTab.PLANNED -> "Sua lista está vazia."
}

private fun formatEpisode(value: Double): String = if (value % 1.0 == 0.0) value.toInt().toString() else value.toString()
