package dev.kyl8.waluna.mobile.ui.catalog

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.AnimeDto
import dev.kyl8.waluna.mobile.domain.model.AnimeDiscoveryFilter
import dev.kyl8.waluna.mobile.domain.model.ExternalSearchItem
import dev.kyl8.waluna.mobile.ui.common.UiState
import dev.kyl8.waluna.mobile.ui.components.LocalActiveProfile
import dev.kyl8.waluna.mobile.ui.components.MessageState
import dev.kyl8.waluna.mobile.ui.components.WalunaBottomSheet
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import dev.kyl8.waluna.mobile.ui.components.WalunaPrimaryPill
import dev.kyl8.waluna.mobile.ui.components.WalunaSecondaryPill
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import dev.kyl8.waluna.mobile.ui.profiles.ProfileAvatarView
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import org.koin.androidx.compose.koinViewModel
import java.util.Locale

private val genreChoices = listOf(
    null to "Todos",
    "Action" to "Ação",
    "Adventure" to "Aventura",
    "Comedy" to "Comédia",
    "Drama" to "Drama",
    "Fantasy" to "Fantasia",
    "Mystery" to "Mistério",
    "Romance" to "Romance",
    "Sci-Fi" to "Ficção científica",
    "Slice of Life" to "Cotidiano",
    "Supernatural" to "Sobrenatural",
    "Thriller" to "Suspense",
    "Sports" to "Esportes",
    "Horror" to "Terror",
)

private val sortChoices = listOf(
    "POPULARITY_DESC" to "Populares",
    "TRENDING_DESC" to "Em alta",
    "SCORE_DESC" to "Melhor nota",
    "START_DATE_DESC" to "Recentes",
    "TITLE_ROMAJI" to "A–Z",
)

private val statusChoices = listOf(
    "RELEASING" to "Em exibição",
    "FINISHED" to "Finalizado",
    "NOT_YET_RELEASED" to "Em breve",
    "HIATUS" to "Em hiato",
)

private val formatChoices = listOf(
    "TV" to "TV",
    "MOVIE" to "Filme",
    "OVA" to "OVA",
    "ONA" to "ONA",
    "SPECIAL" to "Especial",
)

private val seasonChoices = listOf(
    "WINTER" to "Inverno",
    "SPRING" to "Primavera",
    "SUMMER" to "Verão",
    "FALL" to "Outono",
)

private val countryChoices = listOf(
    "JP" to "Japão",
    "KR" to "Coreia",
    "CN" to "China",
)

private val sourceChoices = listOf(
    "ORIGINAL" to "Original",
    "MANGA" to "Mangá",
    "LIGHT_NOVEL" to "Light novel",
    "VISUAL_NOVEL" to "Visual novel",
    "VIDEO_GAME" to "Jogo",
)

private val episodeChoices = listOf(
    "short" to "1–12",
    "medium" to "13–24",
    "long" to "25–60",
    "very-long" to "61+",
)

@Composable
fun CatalogScreen(
    onAnime: (Int) -> Unit,
    onExternal: (String) -> Unit,
    onHome: () -> Unit,
    onProfile: () -> Unit,
    viewModel: CatalogViewModel = koinViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val external by viewModel.external.collectAsStateWithLifecycle()
    val filters by viewModel.filters.collectAsStateWithLifecycle()
    val activeProfile = LocalActiveProfile.current
    var query by remember { mutableStateOf(filters.query.orEmpty()) }
    var filtersOpen by remember { mutableStateOf(false) }
    var sortSheetOpen by remember { mutableStateOf(false) }
    var resultTab by remember { mutableStateOf("anilist") }
    val searchFocus = remember { FocusRequester() }

    LaunchedEffect(filters.query) {
        val synced = filters.query.orEmpty()
        if (query.trim() != synced) query = synced
    }
    LaunchedEffect(query, state, external.loading, external.items.size) {
        if (
            query.isNotBlank() && !external.loading && external.items.isNotEmpty() &&
            (state == UiState.Empty || (state as? UiState.Content)?.value?.items?.isEmpty() == true)
        ) resultTab = "external"
    }

    val activeFilterCount = remember(filters) { filters.activeCount() }
    val currentSortLabel = remember(filters.sort) {
        sortChoices.firstOrNull { it.first == filters.sort }?.second ?: "Populares"
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(WalunaColors.Background)
            .statusBarsPadding()
            .imePadding(),
    ) {
        // Clean, borderless mobile header — zero background imagery, single calm heading
        Row(
            Modifier
                .fillMaxWidth()
                .padding(start = 16.dp, end = 10.dp, top = 10.dp, bottom = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                "Catálogo",
                color = WalunaColors.Text,
                style = WalunaTypography.Title,
                modifier = Modifier.weight(1f),
            )
            Box(
                Modifier
                    .size(48.dp)
                    .clip(CircleShape)
                    .walunaPressable(onClick = onProfile),
                contentAlignment = Alignment.Center,
            ) {
                ProfileAvatarView(
                    name = activeProfile?.name ?: "Waluna",
                    avatar = activeProfile?.avatar,
                    accentColor = activeProfile?.accentColor,
                    size = 34.dp,
                    cosmetics = activeProfile?.cosmetics,
                    decoration = activeProfile?.avatarDecoration,
                )
            }
        }

        // 48dp touch-target search pill + filter trigger with active count
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            SearchField(query, searchFocus, Modifier.weight(1f)) {
                query = it
                resultTab = "anilist"
                viewModel.updateQuery(it)
            }
            Box(
                Modifier
                    .size(48.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(if (activeFilterCount > 0) WalunaColors.Accent else WalunaColors.Surface)
                    .walunaPressable { filtersOpen = true },
                contentAlignment = Alignment.Center,
            ) {
                WalunaGlyph(
                    WalunaIcon.FILTER,
                    Modifier.size(18.dp),
                    if (activeFilterCount > 0) WalunaColors.Background else WalunaColors.TextSecondary,
                )
                if (activeFilterCount > 0) {
                    Box(
                        Modifier
                            .align(Alignment.TopEnd)
                            .padding(6.dp)
                            .size(16.dp)
                            .clip(CircleShape)
                            .background(WalunaColors.Background),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            activeFilterCount.toString(),
                            color = WalunaColors.Text,
                            style = WalunaTypography.Micro,
                        )
                    }
                }
            }
        }

        // Single streamlined rail: sort selector + genres (or AniList/Sources switcher while searching)
        if (query.isNotBlank()) {
            ResultTabs(
                selected = resultTab,
                anilistCount = (state as? UiState.Content)?.value?.items?.size ?: 0,
                externalCount = external.items.size,
                externalLoading = external.loading,
            ) { resultTab = it }
        } else {
            Row(
                Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                // Inline Sort trigger pill
                Row(
                    Modifier
                        .height(34.dp)
                        .clip(RoundedCornerShape(WalunaShapes.Pill))
                        .background(WalunaColors.SurfaceRaised)
                        .walunaPressable { sortSheetOpen = true }
                        .padding(horizontal = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Text(
                        currentSortLabel,
                        color = WalunaColors.Text,
                        style = WalunaTypography.Meta,
                    )
                    WalunaGlyph(WalunaIcon.CHEVRON_DOWN, Modifier.size(11.dp), WalunaColors.TextMuted)
                }

                Box(
                    Modifier
                        .padding(horizontal = 2.dp)
                        .width(1.dp)
                        .height(16.dp)
                        .background(Color.White.copy(alpha = 0.08f)),
                )

                genreChoices.forEach { (value, label) ->
                    val active = filters.genre == value
                    Box(
                        Modifier
                            .height(34.dp)
                            .clip(RoundedCornerShape(WalunaShapes.Pill))
                            .background(if (active) WalunaColors.Accent else WalunaColors.Surface)
                            .walunaPressable {
                                viewModel.applyFilters(filters.copy(genre = value))
                            }
                            .padding(horizontal = 13.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            label,
                            color = if (active) WalunaColors.Background else WalunaColors.TextMuted,
                            style = WalunaTypography.Meta,
                        )
                    }
                }

                if (activeFilterCount > 0) {
                    Box(
                        Modifier
                            .height(34.dp)
                            .clip(RoundedCornerShape(WalunaShapes.Pill))
                            .background(WalunaColors.Red.copy(alpha = 0.12f))
                            .walunaPressable { viewModel.clearFilters() }
                            .padding(horizontal = 12.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            "Limpar",
                            color = WalunaColors.Red,
                            style = WalunaTypography.Meta,
                        )
                    }
                }
            }
        }

        Box(Modifier.weight(1f).fillMaxWidth()) {
            if (resultTab == "external" && query.isNotBlank()) {
                when {
                    external.loading -> CatalogGridSkeleton()
                    external.items.isEmpty() -> MessageState("Nada encontrado nas sources externas.", null) {}
                    else -> ExternalResultList(external.items) { item -> onExternal(viewModel.retainExternal(item)) }
                }
            } else {
                when (val value = state) {
                    UiState.Loading -> CatalogGridSkeleton()
                    UiState.Empty -> MessageState("Nenhum anime encontrado.", "Limpar filtros") {
                        query = ""
                        viewModel.applyFilters(AnimeDiscoveryFilter())
                    }
                    is UiState.Error -> MessageState(value.message, "Tentar novamente") { viewModel.applyFilters(filters) }
                    is UiState.Content -> CatalogPosterGrid(
                        items = value.value.items,
                        canLoadMore = value.value.canLoadMore,
                        onAnime = onAnime,
                        onLoadMore = viewModel::loadMore,
                    )
                }
            }
        }
    }

    if (sortSheetOpen) {
        CatalogSortSheet(
            selected = filters.sort,
            onDismiss = { sortSheetOpen = false },
            onSelect = { nextSort ->
                sortSheetOpen = false
                viewModel.applyFilters(filters.copy(sort = nextSort))
            },
        )
    }

    if (filtersOpen) {
        CatalogFilterSheet(
            current = filters,
            onDismiss = { filtersOpen = false },
            onClear = {
                query = filters.query.orEmpty()
                viewModel.clearFilters()
                filtersOpen = false
            },
            onApply = {
                query = it.query.orEmpty()
                viewModel.applyFilters(it)
                filtersOpen = false
            },
        )
    }
}

@Composable
private fun CatalogSortSheet(
    selected: String,
    onDismiss: () -> Unit,
    onSelect: (String) -> Unit,
) {
    WalunaBottomSheet(onDismiss = onDismiss) {
        Column(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp, vertical = 6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text(
                "Ordenar por",
                color = WalunaColors.Text,
                style = WalunaTypography.Section,
                modifier = Modifier.padding(bottom = 6.dp),
            )
            sortChoices.forEach { (value, label) ->
                val active = value == selected
                Row(
                    Modifier
                        .fillMaxWidth()
                        .height(48.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(if (active) WalunaColors.SurfaceRaised else Color.Transparent)
                        .walunaPressable { onSelect(value) }
                        .padding(horizontal = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        label,
                        color = if (active) WalunaColors.Text else WalunaColors.TextMuted,
                        style = WalunaTypography.CardTitle,
                        modifier = Modifier.weight(1f),
                    )
                    if (active) {
                        WalunaGlyph(WalunaIcon.CHECK, Modifier.size(16.dp), WalunaColors.Text)
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
        }
    }
}

@Composable
private fun CatalogPosterGrid(
    items: List<AnimeDto>,
    canLoadMore: Boolean,
    onAnime: (Int) -> Unit,
    onLoadMore: () -> Unit,
) {
    LazyVerticalGrid(
        columns = GridCells.Adaptive(minSize = 104.dp),
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp, 6.dp, 16.dp, 88.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        itemsIndexed(
            items = items,
            key = { index, anime -> "${anime.anilistId}:$index" },
            contentType = { _, _ -> "catalog-poster" },
        ) { _, anime ->
            CatalogPosterCard(anime) { onAnime(anime.anilistId) }
        }
        if (canLoadMore) {
            item(span = { GridItemSpan(maxLineSpan) }, key = "catalog-load-more") {
                LaunchedEffect(items.size) { onLoadMore() }
                Row(
                    Modifier.fillMaxWidth().padding(vertical = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    repeat(3) {
                        WalunaSkeleton(Modifier.weight(1f).aspectRatio(2f / 3f))
                    }
                }
            }
        }
    }
}

@Composable
private fun CatalogPosterCard(anime: AnimeDto, onClick: () -> Unit) {
    val scoreNum = remember(anime.score) {
        val raw = (anime.score as? JsonPrimitive)?.doubleOrNull ?: return@remember null
        if (raw > 10.0) raw / 10.0 else raw
    }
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
            WalunaImage(
                url = anime.posterUrl,
                contentDescription = anime.displayTitle,
                modifier = Modifier.fillMaxSize(),
            )
            if (scoreNum != null && scoreNum > 0.0) {
                Row(
                    Modifier
                        .align(Alignment.TopEnd)
                        .padding(5.dp)
                        .clip(RoundedCornerShape(6.dp))
                        .background(Color.Black.copy(alpha = 0.72f))
                        .padding(horizontal = 5.dp, vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(3.dp),
                ) {
                    WalunaGlyph(WalunaIcon.STAR, Modifier.size(9.dp), WalunaColors.Amber)
                    Text(
                        String.format(Locale.ROOT, "%.1f", scoreNum),
                        color = Color.White,
                        style = WalunaTypography.Micro,
                    )
                }
            }
        }
        Text(
            anime.displayTitle,
            color = WalunaColors.Text,
            style = WalunaTypography.Meta,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(top = 6.dp),
        )
        val sub = listOfNotNull(
            anime.year?.toString(),
            anime.episodes?.takeIf { it > 0 }?.let { "${it}ep" },
        ).joinToString(" · ")
        if (sub.isNotBlank()) {
            Text(
                sub,
                color = WalunaColors.TextFaint,
                style = WalunaTypography.Micro,
                maxLines = 1,
                modifier = Modifier.padding(top = 2.dp),
            )
        }
    }
}

@Composable
private fun ResultTabs(
    selected: String,
    anilistCount: Int,
    externalCount: Int,
    externalLoading: Boolean,
    onSelect: (String) -> Unit,
) {
    Row(
        Modifier
            .padding(horizontal = 16.dp, vertical = 6.dp)
            .fillMaxWidth()
            .clip(RoundedCornerShape(WalunaShapes.Pill))
            .background(WalunaColors.Surface)
            .padding(3.dp),
    ) {
        listOf("anilist" to "AniList", "external" to "Sources").forEach { (key, label) ->
            val active = selected == key
            val countText = if (key == "external" && externalLoading) "..." else (if (key == "external") externalCount else anilistCount).toString()
            Row(
                Modifier
                    .weight(1f)
                    .height(36.dp)
                    .clip(RoundedCornerShape(WalunaShapes.Pill))
                    .background(if (active) WalunaColors.Accent else Color.Transparent)
                    .walunaPressable { onSelect(key) },
                horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(label, color = if (active) WalunaColors.Background else WalunaColors.TextMuted, style = WalunaTypography.Meta)
                Text(
                    countText,
                    color = if (active) WalunaColors.Background.copy(alpha = 0.65f) else WalunaColors.TextFaint,
                    style = WalunaTypography.Micro,
                )
            }
        }
    }
}

@Composable
private fun ExternalResultList(items: List<ExternalSearchItem>, onItem: (ExternalSearchItem) -> Unit) {
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, 88.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        items(items, key = { "${it.sourceId}:${it.result.id ?: it.result.url ?: it.result.title}" }) { item ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .height(88.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(WalunaColors.Surface)
                    .walunaPressable { onItem(item) }
                    .padding(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (!item.result.poster.isNullOrBlank()) {
                    WalunaImage(item.result.poster, item.result.title, Modifier.width(52.dp).height(72.dp).clip(RoundedCornerShape(10.dp)))
                }
                Column(Modifier.weight(1f).padding(start = 12.dp)) {
                    Text(item.result.title, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(
                        listOfNotNull(item.sourceName, item.result.year?.toString()).joinToString(" · "),
                        color = WalunaColors.TextFaint,
                        style = WalunaTypography.Micro,
                        modifier = Modifier.padding(top = 5.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun SearchField(
    value: String,
    focusRequester: FocusRequester,
    modifier: Modifier = Modifier,
    onValueChange: (String) -> Unit,
) {
    Row(
        modifier
            .height(48.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(WalunaColors.Surface)
            .padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        WalunaGlyph(WalunaIcon.SEARCH, Modifier.size(16.dp), WalunaColors.TextFaint)
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            singleLine = true,
            cursorBrush = SolidColor(WalunaColors.Text),
            textStyle = TextStyle(color = WalunaColors.Text, fontSize = 14.sp, fontFamily = PublicaSansRound),
            modifier = Modifier.weight(1f).focusRequester(focusRequester),
            decorationBox = { inner ->
                Box(contentAlignment = Alignment.CenterStart) {
                    if (value.isBlank()) Text("Buscar anime, filme ou source...", color = WalunaColors.TextFaint, style = WalunaTypography.Body)
                    inner()
                }
            },
        )
        if (value.isNotEmpty()) {
            Box(
                Modifier.size(32.dp).clip(CircleShape).walunaPressable { onValueChange("") },
                contentAlignment = Alignment.Center,
            ) {
                WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(13.dp), WalunaColors.TextMuted)
            }
        }
    }
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
private fun CatalogFilterSheet(
    current: AnimeDiscoveryFilter,
    onDismiss: () -> Unit,
    onClear: () -> Unit,
    onApply: (AnimeDiscoveryFilter) -> Unit,
) {
    var draft by remember(current) { mutableStateOf(current) }
    WalunaBottomSheet(onDismiss = onDismiss) {
        Column(
            Modifier
                .fillMaxWidth()
                .heightIn(max = 600.dp)
                .padding(horizontal = 20.dp, vertical = 4.dp),
        ) {
            Text("Filtros", color = WalunaColors.Text, style = WalunaTypography.Title)
            Column(
                Modifier
                    .weight(1f, fill = false)
                    .verticalScroll(rememberScrollState())
                    .padding(vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                FilterField("Ordenar por", sortChoices, draft.sort) { draft = draft.copy(sort = it ?: "POPULARITY_DESC") }
                FilterField("Status", statusChoices, draft.status) { draft = draft.copy(status = it) }
                FilterField("Formato", formatChoices, draft.format) { draft = draft.copy(format = it) }
                FilterField("Temporada", seasonChoices, draft.season) { draft = draft.copy(season = it) }
                val years = remember { (0..7).map { java.time.LocalDate.now().year + 1 - it }.map { it.toString() to it.toString() } }
                FilterField("Ano", years, draft.year?.toString()) { draft = draft.copy(year = it?.toIntOrNull()) }
                FilterField("País", countryChoices, draft.country) { draft = draft.copy(country = it) }
                FilterField("Origem", sourceChoices, draft.sourceMaterial) { draft = draft.copy(sourceMaterial = it) }
                val range = when {
                    draft.episodesMin == 1 && draft.episodesMax == 12 -> "short"
                    draft.episodesMin == 13 && draft.episodesMax == 24 -> "medium"
                    draft.episodesMin == 25 && draft.episodesMax == 60 -> "long"
                    draft.episodesMin == 61 -> "very-long"
                    else -> null
                }
                FilterField("Episódios", episodeChoices, range) { value ->
                    draft = when (value) {
                        "short" -> draft.copy(episodesMin = 1, episodesMax = 12)
                        "medium" -> draft.copy(episodesMin = 13, episodesMax = 24)
                        "long" -> draft.copy(episodesMin = 25, episodesMax = 60)
                        "very-long" -> draft.copy(episodesMin = 61, episodesMax = null)
                        else -> draft.copy(episodesMin = null, episodesMax = null)
                    }
                }
            }
            Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.End) {
                WalunaSecondaryPill("Limpar", onClick = onClear)
                Spacer(Modifier.width(8.dp))
                WalunaPrimaryPill("Aplicar", onClick = { onApply(draft) })
            }
        }
    }
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
private fun FilterField(
    label: String,
    choices: List<Pair<String, String>>,
    selected: String?,
    onSelect: (String?) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(label, color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(7.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
            FilterChip("Todos", selected == null) { onSelect(null) }
            choices.forEach { (value, title) ->
                FilterChip(title, selected == value) { onSelect(value) }
            }
        }
    }
}

@Composable
private fun FilterChip(label: String, selected: Boolean, onClick: () -> Unit) {
    Text(
        label,
        color = if (selected) WalunaColors.Background else WalunaColors.TextMuted,
        style = WalunaTypography.Meta,
        textAlign = TextAlign.Center,
        modifier = Modifier
            .clip(RoundedCornerShape(WalunaShapes.Pill))
            .background(if (selected) WalunaColors.Accent else Color.White.copy(alpha = 0.05f))
            .walunaPressable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 7.dp),
    )
}

@Composable
private fun CatalogGridSkeleton() {
    LazyVerticalGrid(
        columns = GridCells.Adaptive(minSize = 104.dp),
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, 88.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        items(9) {
            Column {
                WalunaSkeleton(Modifier.fillMaxWidth().aspectRatio(2f / 3f))
                WalunaSkeleton(Modifier.padding(top = 6.dp).fillMaxWidth(0.8f).height(11.dp))
            }
        }
    }
}

private fun AnimeDiscoveryFilter.activeCount(): Int = listOfNotNull(
    genre, status, format, year, season, country, sourceMaterial, episodesMin, episodesMax, durationMin, durationMax,
    sort.takeIf { it != "POPULARITY_DESC" },
).size
