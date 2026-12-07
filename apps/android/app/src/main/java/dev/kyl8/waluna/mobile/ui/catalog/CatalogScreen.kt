package dev.kyl8.waluna.mobile.ui.catalog

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.AnimeDto
import dev.kyl8.waluna.mobile.domain.model.AnimeDiscoveryFilter
import dev.kyl8.waluna.mobile.domain.model.ExternalSearchItem
import dev.kyl8.waluna.mobile.ui.common.UiState
import dev.kyl8.waluna.mobile.ui.components.MessageState
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import dev.kyl8.waluna.mobile.ui.components.WalunaTopBar
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import org.koin.androidx.compose.koinViewModel

private data class Category(val label: String, val value: String, val color: Color)

private val categories = listOf(
    Category("Aventura", "Adventure", Color(0xFF6EA3D1)),
    Category("Ação", "Action", Color(0xFF35647D)),
    Category("Comédia", "Comedy", Color(0xFFB83210)),
    Category("Mistério", "Mystery", Color(0xFF41975A)),
    Category("Drama", "Drama", Color(0xFF29384A)),
    Category("Esportes", "Sports", Color(0xFF675650)),
    Category("Fantasia", "Fantasy", Color(0xFFF07117)),
    Category("Romance", "Romance", Color(0xFF9698A4)),
    Category("Slice Of Life", "Slice of Life", Color(0xFFE67894)),
    Category("Sobrenatural", "Supernatural", Color(0xFF938BB9)),
    Category("Sci-Fi", "Sci-Fi", Color(0xFFC7B79D)),
    Category("Suspense", "Thriller", Color(0xFF314582)),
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
    val categoryItems by viewModel.categoryItems.collectAsStateWithLifecycle()
    val external by viewModel.external.collectAsStateWithLifecycle()
    val filters by viewModel.filters.collectAsStateWithLifecycle()
    var query by remember { mutableStateOf(filters.query.orEmpty()) }
    var filtersOpen by remember { mutableStateOf(false) }
    var resultTab by remember { mutableStateOf("anilist") }
    val searchFocus = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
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
    Column(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        WalunaTopBar(
            title = "Catálogo",
            onHome = onHome,
            onSearch = { searchFocus.requestFocus(); keyboard?.show() },
            onProfile = onProfile,
        )
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            SearchField(query, searchFocus, Modifier.weight(1f)) {
                query = it
                resultTab = "anilist"
                viewModel.updateQuery(it)
            }
            Box(Modifier.padding(start = 8.dp).size(54.dp)) {
                Box(
                    Modifier.align(Alignment.BottomStart).size(48.dp).clip(RoundedCornerShape(16.dp))
                        .background(WalunaColors.Surface).border(1.dp, WalunaColors.Border, RoundedCornerShape(16.dp))
                        .clickable { filtersOpen = true },
                    contentAlignment = Alignment.Center,
                ) {
                    WalunaGlyph(WalunaIcon.FILTER, Modifier.size(20.dp), if (filters.activeCount() > 0) WalunaColors.Text else WalunaColors.TextFaint)
                }
                if (filters.activeCount() > 0) {
                    Box(
                        Modifier.align(Alignment.TopEnd).size(19.dp).background(WalunaColors.Text, CircleShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(filters.activeCount().toString(), color = WalunaColors.Background, style = WalunaTypography.Meta)
                    }
                }
            }
        }
        when {
            query.isBlank() && filters.query.isNullOrBlank() && filters.activeCount() == 0 -> {
                CategoryGrid(categoryItems) { category ->
                    viewModel.search("", category.value)
                }
            }
            else -> Column(Modifier.fillMaxSize()) {
                if (query.isNotBlank()) {
                    ResultTabs(
                        selected = resultTab,
                        anilistCount = (state as? UiState.Content)?.value?.items?.size ?: 0,
                        externalCount = external.items.size,
                        externalLoading = external.loading,
                    ) { resultTab = it }
                }
                Box(Modifier.weight(1f).fillMaxWidth()) {
                    if (resultTab == "external" && query.isNotBlank()) {
                        when {
                            external.loading -> CatalogLoading()
                            external.items.isEmpty() -> MessageState("Nada encontrado nas sources externas.", null) {}
                            else -> ExternalResultList(external.items) { item -> onExternal(viewModel.retainExternal(item)) }
                        }
                    } else when (val value = state) {
                        UiState.Loading -> CatalogLoading()
                        UiState.Empty -> MessageState("Nada encontrado. Ajuste a busca ou filtros.", null) {}
                        is UiState.Error -> MessageState(value.message, "Tentar novamente") { viewModel.applyFilters(filters) }
                        is UiState.Content -> ResultList(value.value.items, onAnime, viewModel::loadMore, value.value.canLoadMore)
                    }
                }
            }
        }
    }
    if (filtersOpen) {
        CatalogFilterDialog(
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
private fun ResultTabs(
    selected: String,
    anilistCount: Int,
    externalCount: Int,
    externalLoading: Boolean,
    onSelect: (String) -> Unit,
) {
    Row(Modifier.padding(horizontal = 16.dp, vertical = 4.dp).fillMaxWidth().height(48.dp)) {
        listOf("anilist" to "AniList", "external" to "Sources externas").forEach { (key, label) ->
            val active = selected == key
            Box(Modifier.weight(1f).fillMaxSize().clickable { onSelect(key) }, contentAlignment = Alignment.Center) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(label, color = if (active) WalunaColors.Text else WalunaColors.TextFaint, style = WalunaTypography.Meta)
                    Text(
                        if (key == "external" && externalLoading) "…" else (if (key == "external") externalCount else anilistCount).toString(),
                        color = WalunaColors.TextMuted,
                        style = WalunaTypography.Meta,
                        modifier = Modifier.padding(start = 7.dp).background(WalunaColors.SurfaceRaised, RoundedCornerShape(999.dp)).padding(horizontal = 7.dp, vertical = 2.dp),
                    )
                }
                if (active) Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(2.dp).background(WalunaColors.Text))
            }
        }
    }
}

@Composable
private fun ExternalResultList(items: List<ExternalSearchItem>, onItem: (ExternalSearchItem) -> Unit) {
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp, 10.dp, 16.dp, 88.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        items(items, key = { "${it.sourceId}:${it.result.id ?: it.result.url ?: it.result.title}" }) { item ->
            Row(
                Modifier.fillMaxWidth().height(92.dp).clip(RoundedCornerShape(16.dp))
                    .background(WalunaColors.Surface).clickable { onItem(item) }.padding(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (!item.result.poster.isNullOrBlank()) {
                    WalunaImage(item.result.poster, item.result.title, Modifier.width(54.dp).height(76.dp).clip(RoundedCornerShape(12.dp)))
                }
                Column(Modifier.weight(1f).padding(start = 12.dp)) {
                    Text(item.result.title, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(
                        listOfNotNull(item.sourceName, item.result.year?.toString()).joinToString(" · "),
                        color = WalunaColors.TextMuted,
                        style = WalunaTypography.Meta,
                        modifier = Modifier.padding(top = 7.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun SearchField(value: String, focusRequester: FocusRequester, modifier: Modifier = Modifier, onValueChange: (String) -> Unit) {
    Row(
        modifier.height(48.dp)
            .background(WalunaColors.Surface, RoundedCornerShape(16.dp))
            .border(1.dp, WalunaColors.Border, RoundedCornerShape(16.dp)),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        WalunaGlyph(WalunaIcon.SEARCH, Modifier.padding(start = 16.dp).size(19.dp), WalunaColors.TextFaint)
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            singleLine = true,
            cursorBrush = SolidColor(WalunaColors.Text),
            textStyle = TextStyle(color = WalunaColors.Text, fontSize = 14.sp, fontFamily = PublicaSansRound),
            modifier = Modifier.weight(1f).padding(horizontal = 12.dp).focusRequester(focusRequester),
            decorationBox = { inner ->
                Box(contentAlignment = Alignment.CenterStart) {
                    if (value.isBlank()) Text("Buscar anime, mangá ou filme", color = WalunaColors.TextFaint, style = WalunaTypography.Body)
                    inner()
                }
            },
        )
        if (value.isNotEmpty()) Box(Modifier.padding(end = 12.dp).size(28.dp).clickable { onValueChange("") }, contentAlignment = Alignment.Center) {
            WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(13.dp), WalunaColors.TextMuted)
        }
    }
}

@Composable
private fun CategoryGrid(animes: List<AnimeDto>, onCategory: (Category) -> Unit) {
    val selected = remember(animes) {
        val used = mutableSetOf<Int>()
        categories.mapIndexed { index, category ->
            val match = animes.firstOrNull { anime ->
                anime.anilistId !in used && anime.genres.any { it.toString().trim('"').equals(category.value, true) }
            } ?: animes.firstOrNull { it.anilistId !in used }
                ?: animes.getOrNull(index % animes.size.coerceAtLeast(1))
            match?.also { used += it.anilistId }
        }
    }
    LazyVerticalGrid(
        columns = GridCells.Fixed(2),
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp, 12.dp, 16.dp, 88.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item(span = { androidx.compose.foundation.lazy.grid.GridItemSpan(2) }) {
            Text("Categorias", color = WalunaColors.Text, style = WalunaTypography.Title, modifier = Modifier.padding(bottom = 2.dp))
        }
        items(categories.size, key = { categories[it].label }) { index ->
            val category = categories[index]
            val tintBrush = remember(category.color) {
                Brush.horizontalGradient(
                    listOf(
                        category.color.copy(alpha = .24f),
                        WalunaColors.Surface,
                    ),
                )
            }
            Box(
                Modifier.fillMaxWidth().height(88.dp).clip(RoundedCornerShape(14.dp))
                    .background(WalunaColors.Surface)
                    .background(tintBrush)
                    .border(1.dp, WalunaColors.Border.copy(alpha = .7f), RoundedCornerShape(14.dp))
                    .walunaPressable(pressedScale = .975f) { onCategory(category) },
            ) {
                Text(category.label, color = WalunaColors.Text, style = WalunaTypography.CardTitle, modifier = Modifier.align(Alignment.BottomStart).padding(13.dp))
                val imageModifier = Modifier.align(Alignment.CenterEnd).width(70.dp).height(102.dp)
                    .graphicsLayer(rotationZ = 14f, translationX = 8f).clip(RoundedCornerShape(8.dp))
                val poster = selected[index]?.posterUrl
                if (!poster.isNullOrBlank()) {
                    WalunaImage(poster, category.label, imageModifier)
                } else {
                    WalunaSkeleton(imageModifier)
                }
            }
        }
    }
}

@Composable
private fun ResultList(items: List<AnimeDto>, onAnime: (Int) -> Unit, loadMore: () -> Unit, canLoadMore: Boolean) {
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp, 10.dp, 16.dp, 88.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        itemsIndexed(items, key = { index, anime -> "${anime.anilistId}:$index" }) { _, anime ->
            Row(
                Modifier.fillMaxWidth().height(100.dp).clip(RoundedCornerShape(16.dp))
                    .background(WalunaColors.Surface).clickable { onAnime(anime.anilistId) }.padding(8.dp),
            ) {
                WalunaImage(anime.posterUrl, anime.displayTitle, Modifier.width(64.dp).height(84.dp).clip(RoundedCornerShape(12.dp)))
                Column(Modifier.padding(horizontal = 12.dp).weight(1f).align(Alignment.CenterVertically)) {
                    Text(anime.displayTitle, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(listOfNotNull(anime.season, anime.year?.toString(), anime.format, anime.episodes?.let { "$it eps" }).joinToString(" · "), color = WalunaColors.TextMuted, style = WalunaTypography.Meta, maxLines = 1, modifier = Modifier.padding(top = 7.dp))
                }
            }
        }
        if (canLoadMore) item {
            LaunchedEffect(items.size, canLoadMore) { loadMore() }
            WalunaSkeleton(Modifier.fillMaxWidth().height(100.dp))
        }
    }
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
private fun CatalogFilterDialog(
    current: AnimeDiscoveryFilter,
    onDismiss: () -> Unit,
    onClear: () -> Unit,
    onApply: (AnimeDiscoveryFilter) -> Unit,
) {
    var draft by remember(current) { mutableStateOf(current) }
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Column(
            Modifier.fillMaxWidth(.94f).fillMaxHeight(.90f).clip(RoundedCornerShape(24.dp))
                .background(Color(0xFF0C0C0F)).padding(vertical = 20.dp),
        ) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Filtros", color = WalunaColors.Text, style = WalunaTypography.Title)
                    Text("Os filtros são enviados ao AniList pelo servidor.", color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 4.dp))
                }
                Box(Modifier.size(36.dp).clickable(onClick = onDismiss), contentAlignment = Alignment.Center) {
                    WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(14.dp), WalunaColors.TextMuted)
                }
            }
            LazyColumn(Modifier.weight(1f).padding(top = 12.dp), contentPadding = PaddingValues(bottom = 10.dp)) {
                item { FilterField("Ordenar por", sortChoices, draft.sort) { draft = draft.copy(sort = it ?: "POPULARITY_DESC") } }
                item { FilterField("Status", statusChoices, draft.status) { draft = draft.copy(status = it) } }
                item { FilterField("Formato", formatChoices, draft.format) { draft = draft.copy(format = it) } }
                item { FilterField("Temporada", seasonChoices, draft.season) { draft = draft.copy(season = it) } }
                item {
                    val years = remember { (0..6).map { java.time.LocalDate.now().year + 1 - it }.map { it.toString() to it.toString() } }
                    FilterField("Ano", years, draft.year?.toString()) { draft = draft.copy(year = it?.toIntOrNull()) }
                }
                item { FilterField("País", countryChoices, draft.country) { draft = draft.copy(country = it) } }
                item { FilterField("Material de origem", sourceChoices, draft.sourceMaterial) { draft = draft.copy(sourceMaterial = it) } }
                item {
                    val range = when {
                        draft.episodesMin == 1 && draft.episodesMax == 12 -> "short"
                        draft.episodesMin == 13 && draft.episodesMax == 24 -> "medium"
                        draft.episodesMin == 25 && draft.episodesMax == 60 -> "long"
                        draft.episodesMin == 61 -> "very-long"
                        else -> null
                    }
                    FilterField("Quantidade de episódios", episodeChoices, range) { value ->
                        draft = when (value) {
                            "short" -> draft.copy(episodesMin = 1, episodesMax = 12)
                            "medium" -> draft.copy(episodesMin = 13, episodesMax = 24)
                            "long" -> draft.copy(episodesMin = 25, episodesMax = 60)
                            "very-long" -> draft.copy(episodesMin = 61, episodesMax = null)
                            else -> draft.copy(episodesMin = null, episodesMax = null)
                        }
                    }
                }
            }
            Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 4.dp), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
                Text("Limpar", color = WalunaColors.TextMuted, style = WalunaTypography.CardTitle, modifier = Modifier.clickable(onClick = onClear).padding(12.dp))
                Text(
                    "Aplicar",
                    color = WalunaColors.Background,
                    style = WalunaTypography.CardTitle,
                    modifier = Modifier.padding(start = 8.dp).background(WalunaColors.Text, RoundedCornerShape(14.dp)).clickable { onApply(draft) }.padding(horizontal = 20.dp, vertical = 12.dp),
                )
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
    Column(Modifier.fillMaxWidth().padding(top = 14.dp)) {
        Text(label, color = WalunaColors.TextMuted, style = WalunaTypography.Meta, modifier = Modifier.padding(horizontal = 20.dp, vertical = 7.dp))
        FlowRow(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            FilterChip("Todos", selected == null) { onSelect(null) }
            choices.forEach { choice -> FilterChip(choice.second, selected == choice.first) { onSelect(choice.first) } }
        }
    }
}

@Composable
private fun FilterChip(label: String, selected: Boolean, onClick: () -> Unit) {
    Text(
        label,
        color = if (selected) WalunaColors.Background else WalunaColors.TextMuted,
        style = WalunaTypography.Meta,
        modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(if (selected) WalunaColors.Text else WalunaColors.Surface)
            .clickable(onClick = onClick).padding(horizontal = 13.dp, vertical = 9.dp),
    )
}

private fun AnimeDiscoveryFilter.activeCount(): Int = listOfNotNull(
    genre, status, format, year, season, country, sourceMaterial, episodesMin, episodesMax, durationMin, durationMax,
    sort.takeIf { it != "POPULARITY_DESC" },
).size

private val sortChoices = listOf("POPULARITY_DESC" to "Popularidade", "TRENDING_DESC" to "Em alta", "SCORE_DESC" to "Melhor nota", "START_DATE_DESC" to "Mais recentes", "TITLE_ROMAJI" to "Título A–Z")
private val statusChoices = listOf("RELEASING" to "Em exibição", "FINISHED" to "Finalizado", "NOT_YET_RELEASED" to "Em breve", "CANCELLED" to "Cancelado", "HIATUS" to "Em hiato")
private val formatChoices = listOf("TV" to "TV", "TV_SHORT" to "TV curta", "MOVIE" to "Filme", "OVA" to "OVA", "ONA" to "ONA", "SPECIAL" to "Especial")
private val seasonChoices = listOf("WINTER" to "Inverno", "SPRING" to "Primavera", "SUMMER" to "Verão", "FALL" to "Outono")
private val countryChoices = listOf("JP" to "Japão", "KR" to "Coreia", "CN" to "China", "TW" to "Taiwan")
private val sourceChoices = listOf("ORIGINAL" to "Original", "MANGA" to "Mangá", "LIGHT_NOVEL" to "Light novel", "VISUAL_NOVEL" to "Visual novel", "VIDEO_GAME" to "Jogo")
private val episodeChoices = listOf("short" to "1–12", "medium" to "13–24", "long" to "25–60", "very-long" to "61+")

@Composable
private fun CatalogLoading() {
    Column(Modifier.padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        repeat(3) { WalunaSkeleton(Modifier.fillMaxWidth().height(100.dp)) }
    }
}
