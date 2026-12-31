package dev.kyl8.waluna.mobile.ui.details

import android.content.Intent
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaMotion
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.AnimeDetailsBundle
import dev.kyl8.waluna.mobile.domain.model.AnimeDto
import dev.kyl8.waluna.mobile.domain.model.AnimePersonCredit
import dev.kyl8.waluna.mobile.domain.model.AnimeRelationItem
import dev.kyl8.waluna.mobile.domain.model.EpisodeDto
import dev.kyl8.waluna.mobile.domain.model.LibraryAnime
import dev.kyl8.waluna.mobile.domain.model.LibraryProgress
import dev.kyl8.waluna.mobile.domain.model.OstAnimeDataDto
import dev.kyl8.waluna.mobile.player.OstPlayerController
import dev.kyl8.waluna.mobile.player.resolveEpisodeTitle
import dev.kyl8.waluna.mobile.ui.common.UiState
import dev.kyl8.waluna.mobile.ui.components.MessageState
import dev.kyl8.waluna.mobile.ui.components.PosterCard
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaIconButton
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import dev.kyl8.waluna.mobile.ui.ost.OstTracklistContent
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject
import kotlin.math.roundToInt

private enum class DetailsTab(val label: String) {
    EPISODES("Episódios"),
    SOUNDTRACK("Música"),
    DETAILS("Detalhes"),
    SIMILAR("Similares"),
}

private enum class EpisodeOrder(val label: String) {
    OLDEST("Mais antigos"),
    NEWEST("Mais novos"),
}

@Composable
fun DetailsScreen(
    onBack: () -> Unit,
    onAnime: (Int) -> Unit,
    onEpisode: (animeId: Int, episode: Double) -> Unit,
    viewModel: DetailsViewModel = koinViewModel(),
    ostController: OstPlayerController = koinInject(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val ostData by viewModel.ostData.collectAsStateWithLifecycle()
    val actionPending by viewModel.actionPending.collectAsStateWithLifecycle()
    val actionError by viewModel.actionError.collectAsStateWithLifecycle()
    val entitySheet by viewModel.entitySheet.collectAsStateWithLifecycle()
    var showLibraryEditor by remember { mutableStateOf(false) }

    Box(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        when (val value = state) {
            UiState.Loading -> DetailsSkeleton()
            UiState.Empty -> MessageState("Nenhuma informação disponível.", null, viewModel::load)
            is UiState.Error -> MessageState(value.message, "Tentar novamente", viewModel::load)
            is UiState.Content -> {
                DetailsContent(
                    bundle = value.value,
                    ostData = ostData,
                    ostController = ostController,
                    onBack = onBack,
                    onAnime = onAnime,
                    onEpisode = { episode ->
                        ostController.pause()
                        onEpisode(value.value.anime.anilistId, episode)
                    },
                    actionPending = actionPending,
                    onFavorite = viewModel::toggleFavorite,
                    onPlanned = { showLibraryEditor = true },
                    onCharacter = viewModel::openCharacter,
                    onStaff = viewModel::openStaff,
                    onStudio = viewModel::openStudio,
                )
                if (showLibraryEditor) {
                    LibraryEntryEditorSheet(
                        anime = value.value.anime,
                        entry = value.value.libraryItem,
                        saving = actionPending,
                        onDismiss = { showLibraryEditor = false },
                        onSave = { patch -> viewModel.saveLibraryEntry(patch) { showLibraryEditor = false } },
                        onRemove = value.value.libraryItem?.let {
                            { viewModel.removeFromLibrary { showLibraryEditor = false } }
                        },
                    )
                }
            }
        }
        EntityDetailSheet(
            state = entitySheet,
            onDismiss = viewModel::dismissEntitySheet,
            onBack = viewModel::popEntitySheet,
            onOpenCharacter = viewModel::openCharacter,
            onOpenStaff = viewModel::openStaff,
            onOpenStudio = viewModel::openStudio,
            onOpenAnime = { animeId ->
                viewModel.dismissEntitySheet()
                onAnime(animeId)
            },
            onPreviewMention = viewModel::previewMention,
            onDismissMentionPreview = viewModel::dismissMentionPreview,
        )
        actionError?.let { message ->
            Row(
                Modifier
                    .align(Alignment.BottomCenter)
                    .padding(horizontal = 16.dp, vertical = 16.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(WalunaColors.SurfaceRaised)
                    .walunaPressable(onClick = viewModel::clearActionError)
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(
                    message,
                    color = WalunaColors.Text,
                    style = WalunaTypography.Meta,
                    modifier = Modifier.weight(1f, fill = false),
                )
                Text("OK", color = WalunaColors.Red, style = WalunaTypography.CardTitle)
            }
        }
    }
}

@Composable
fun ExternalDetailsScreen(
    onBack: () -> Unit,
    onEpisode: (Double) -> Unit,
    viewModel: ExternalDetailsViewModel,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    Box(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        when (val value = state) {
            UiState.Loading -> DetailsSkeleton()
            UiState.Empty -> MessageState("Nenhuma informação disponível.", null, viewModel::load)
            is UiState.Error -> MessageState(value.message, "Tentar novamente", viewModel::load)
            is UiState.Content -> DetailsContent(
                bundle = value.value,
                onBack = onBack,
                onAnime = {},
                onEpisode = onEpisode,
                actionPending = false,
                onFavorite = null,
                onPlanned = null,
            )
        }
    }
}

@Composable
internal fun DetailsContent(
    bundle: AnimeDetailsBundle,
    ostData: OstAnimeDataDto? = null,
    ostController: OstPlayerController? = null,
    onBack: () -> Unit,
    onAnime: (Int) -> Unit,
    onEpisode: (Double) -> Unit,
    actionPending: Boolean,
    onFavorite: (() -> Unit)?,
    onPlanned: (() -> Unit)?,
    onCharacter: ((Int) -> Unit)? = null,
    onStaff: ((Int) -> Unit)? = null,
    onStudio: ((Int) -> Unit)? = null,
) {
    val hasSoundtrack = ostData != null && ostData.enabled && ostData.totalTracks > 0 && ostController != null
    val visibleTabs = remember(hasSoundtrack) {
        if (hasSoundtrack) {
            listOf(DetailsTab.EPISODES, DetailsTab.SOUNDTRACK, DetailsTab.DETAILS, DetailsTab.SIMILAR)
        } else {
            listOf(DetailsTab.EPISODES, DetailsTab.DETAILS, DetailsTab.SIMILAR)
        }
    }
    var tab by remember(bundle.anime.anilistId) { mutableStateOf(DetailsTab.EPISODES) }
    LaunchedEffect(hasSoundtrack) {
        if (!hasSoundtrack && tab == DetailsTab.SOUNDTRACK) {
            tab = DetailsTab.EPISODES
        }
    }
    var synopsisExpanded by remember(bundle.anime.anilistId) { mutableStateOf(false) }
    var order by remember(bundle.anime.anilistId) { mutableStateOf(EpisodeOrder.OLDEST) }
    val seasons = remember(bundle.episodes) {
        val grouped = bundle.episodes.groupBy { (it.seasonNumber ?: it.season).coerceAtLeast(1) }
        if (grouped.size <= 1) {
            listOf(1)
        } else {
            val seenNumbers = hashSetOf<Double>()
            val resetsAcrossSeasons = grouped.values.any { seasonEps ->
                seasonEps.map(EpisodeDto::number).distinct().any { !seenNumbers.add(it) }
            }
            if (resetsAcrossSeasons) grouped.keys.sorted() else listOf(1)
        }
    }
    var selectedSeason by remember(bundle.anime.anilistId) { mutableIntStateOf(seasons.firstOrNull() ?: 1) }
    val effectiveSeason = if (selectedSeason in seasons) selectedSeason else (seasons.firstOrNull() ?: 1)
    LaunchedEffect(seasons) {
        if (selectedSeason !in seasons && seasons.isNotEmpty()) selectedSeason = seasons.first()
    }
    val episodes = remember(bundle.episodes, seasons, effectiveSeason, order) {
        bundle.episodes.asSequence()
            .filter { seasons.size <= 1 || (it.seasonNumber ?: it.season).coerceAtLeast(1) == effectiveSeason }
            .sortedWith(if (order == EpisodeOrder.NEWEST) compareByDescending(EpisodeDto::number) else compareBy(EpisodeDto::number))
            .toList()
    }
    val context = LocalContext.current

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = 32.dp),
    ) {
        item(key = "hero") {
            DetailsHero(
                bundle = bundle,
                synopsisExpanded = synopsisExpanded,
                actionPending = actionPending,
                onBack = onBack,
                onShare = {
                    context.startActivity(
                        Intent.createChooser(
                            Intent(Intent.ACTION_SEND).apply {
                                type = "text/plain"
                                putExtra(Intent.EXTRA_TEXT, bundle.anime.displayTitle)
                            },
                            "Compartilhar",
                        ),
                    )
                },
                onSynopsis = { synopsisExpanded = !synopsisExpanded },
                onFavorite = onFavorite,
                onPlanned = onPlanned,
            )
        }
        stickyHeader(key = "tabs") {
            DetailsTabs(visibleTabs, tab) { tab = it }
        }

        when (tab) {
            DetailsTab.EPISODES -> {
                item(key = "episode-tools") {
                    EpisodeTools(
                        seasons = seasons,
                        selectedSeason = effectiveSeason,
                        order = order,
                        onSeason = { selectedSeason = it },
                        onOrder = { order = if (order == EpisodeOrder.OLDEST) EpisodeOrder.NEWEST else EpisodeOrder.OLDEST },
                    )
                }
                if (episodes.isEmpty()) {
                    val upcoming = resolveUpcomingReleaseMobile(bundle.anime)
                    if (upcoming != null) {
                        item(key = "episode-upcoming") { UpcomingReleaseCard(upcoming) }
                    } else {
                        item(key = "episode-empty") { MessageState("Nenhum episódio disponível.", null) {} }
                    }
                } else {
                    itemsIndexed(episodes, key = { index, ep -> "${ep.uid.ifBlank { "${ep.seasonNumber ?: ep.season}-${ep.number}" }}:$index" }) { _, episode ->
                        EpisodeRow(episode, bundle.libraryItem) { onEpisode(episode.number) }
                    }
                }
            }

            DetailsTab.SOUNDTRACK -> if (ostData != null && ostController != null) {
                item(key = "soundtrack-content") {
                    OstTracklistContent(
                        data = ostData,
                        animeId = bundle.anime.anilistId,
                        animeTitle = bundle.anime.displayTitle,
                        fallbackImage = bundle.anime.backdropUrl ?: bundle.anime.posterUrl,
                        controller = ostController,
                    )
                }
            }

            DetailsTab.DETAILS -> item(key = "details-content") {
                DetailsTabContent(
                    bundle = bundle,
                    onAnime = onAnime,
                    onCharacter = onCharacter,
                    onStaff = onStaff,
                    onStudio = onStudio,
                )
            }

            DetailsTab.SIMILAR -> item(key = "similar-content") {
                if (bundle.recommendations.isEmpty()) {
                    MessageState("Nenhum título similar encontrado.", null) {}
                } else {
                    SimilarGrid(bundle.recommendations, onAnime)
                }
            }
        }
    }
}

@Composable
private fun DetailsHero(
    bundle: AnimeDetailsBundle,
    synopsisExpanded: Boolean,
    actionPending: Boolean,
    onBack: () -> Unit,
    onShare: () -> Unit,
    onSynopsis: () -> Unit,
    onFavorite: (() -> Unit)?,
    onPlanned: (() -> Unit)?,
) {
    val screenHeight = LocalConfiguration.current.screenHeightDp.dp
    val heroHeight = (screenHeight * .72f).coerceIn(420.dp, 540.dp)
    val hasCleanHeroArt = !bundle.anime.cleanHeroArtUrl.isNullOrBlank()
    val heroArtUrl = bundle.anime.cleanHeroArtUrl ?: bundle.anime.posterUrl
    val isVerticalArt = bundle.anime.hasVerticalCleanHeroArt || !hasCleanHeroArt
    Box(
        Modifier
            .fillMaxWidth()
            .heightIn(min = heroHeight)
            .clipToBounds()
            .background(
                Brush.linearGradient(listOf(Color(0xFF202129), Color(0xFF111218), WalunaColors.Background)),
            ),
    ) {
        WalunaImage(
            url = heroArtUrl,
            contentDescription = bundle.anime.displayTitle,
            modifier = Modifier.matchParentSize(),
            contentScale = ContentScale.Crop,
            alignment = if (isVerticalArt) Alignment.TopCenter else Alignment.Center,
            proxyRemote = heroArtUrl?.contains("fanart.tv", ignoreCase = true) == true,
            backgroundColor = Color.Transparent,
        )
        Box(
            Modifier
                .matchParentSize()
                .background(
                    Brush.verticalGradient(
                        0.0f to Color.Black.copy(alpha = 0.46f),
                        0.22f to Color.Black.copy(alpha = 0.14f),
                        0.46f to WalunaColors.Background.copy(alpha = 0.56f),
                        0.72f to WalunaColors.Background.copy(alpha = 0.94f),
                        1.0f to WalunaColors.Background,
                    ),
                ),
        )
        Row(
            Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 8.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            WalunaIconButton(WalunaIcon.BACK, "Voltar", onBack, 44.dp)
            Spacer(Modifier.weight(1f))
            WalunaIconButton(WalunaIcon.SHARE, "Compartilhar", onShare, 44.dp)
        }
        Column(
            Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .padding(start = 16.dp, end = 16.dp, top = 164.dp, bottom = 22.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                HeroAction(
                    icon = WalunaIcon.HEART,
                    description = if (bundle.libraryItem?.favorite == true) "Remover dos favoritos" else "Adicionar aos favoritos",
                    selected = bundle.libraryItem?.favorite == true,
                    selectedColor = Color(0xFFFF6B7A),
                    enabled = onFavorite != null && !actionPending,
                    onClick = onFavorite ?: {},
                )
                Box(Modifier.weight(1f).heightIn(min = 72.dp, max = 102.dp), contentAlignment = Alignment.Center) {
                    val effectiveLogoUrl = bundle.anime.logoUrl?.takeIf { it.isNotBlank() && hasCleanHeroArt }
                    if (!effectiveLogoUrl.isNullOrBlank()) {
                        WalunaImage(
                            effectiveLogoUrl,
                            bundle.anime.displayTitle,
                            Modifier.fillMaxWidth().height(92.dp).widthIn(max = 270.dp),
                            ContentScale.Fit,
                            proxyRemote = true,
                            backgroundColor = Color.Transparent,
                        )
                    } else {
                        Text(
                            bundle.anime.displayTitle,
                            color = Color.White,
                            fontFamily = PublicaSansRound,
                            fontSize = 30.sp,
                            lineHeight = 33.sp,
                            textAlign = TextAlign.Center,
                            maxLines = 3,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                HeroAction(
                    icon = WalunaIcon.LIST,
                    description = if (bundle.libraryItem?.status == "planned") "Na minha lista" else "Adicionar à minha lista",
                    selected = bundle.libraryItem?.status == "planned",
                    selectedColor = Color(0xFF74C1FF),
                    enabled = onPlanned != null && !actionPending,
                    onClick = onPlanned ?: {},
                )
            }
            HeroMetadata(bundle)
            Text(
                bundle.anime.synopsis ?: bundle.anime.description.orEmpty(),
                color = Color(0xFFE4E4E7),
                style = WalunaTypography.Body.copy(lineHeight = 22.sp),
                maxLines = if (synopsisExpanded) Int.MAX_VALUE else 3,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(top = 14.dp).animateContentSize().walunaPressable(onClick = onSynopsis),
            )
        }
    }
}

@Composable
private fun HeroAction(
    icon: WalunaIcon,
    description: String,
    selected: Boolean,
    selectedColor: Color,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    Box(
        Modifier.size(44.dp).clip(CircleShape).semantics { contentDescription = description }
            .walunaPressable(enabled = enabled, pressedScale = .9f, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        WalunaGlyph(
            icon,
            Modifier.size(28.dp),
            if (selected) selectedColor else Color.White,
        )
    }
}

@Composable
private fun HeroMetadata(bundle: AnimeDetailsBundle) {
    val score = (bundle.anime.score as? JsonPrimitive)?.doubleOrNull
    val season = seasonPresentation(bundle.anime.season, bundle.anime.seasonLabel)
    val rawFormat = bundle.anime.format.orEmpty().uppercase()
    val isMovie = rawFormat == "MOVIE" || bundle.anime.formatLabel.equals("Filme", true)
    val episodeCount = (bundle.anime.episodes ?: bundle.episodes.size).takeIf { it > 0 }
    val metadata = buildList<Triple<String, String?, Color>> {
        score?.takeIf { it > 0 }?.let {
            val percent = if (it <= 10.0) it * 10.0 else it
            add(Triple("${percent.coerceAtMost(100.0).roundToInt()}%", null, WalunaColors.Green))
        }
        season?.let { add(Triple(it.label, it.icon, it.color)) }
        add(Triple(if (isMovie) "FILME" else "SÉRIE", null, Color.White.copy(alpha = .82f)))
        if (!isMovie) episodeCount?.let {
            add(
                Triple(
                    if (it == 1) "1 EPISÓDIO" else "$it EPISÓDIOS",
                    null,
                    Color.White.copy(alpha = .82f),
                ),
            )
        }
    }
    FlowRow(
        Modifier.padding(top = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
        verticalArrangement = Arrangement.spacedBy(5.dp),
        maxItemsInEachRow = 4,
    ) {
        metadata.forEachIndexed { index, (label, icon, color) ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (index > 0) {
                    Text("•", color = Color.White.copy(alpha = .38f), style = WalunaTypography.Meta, modifier = Modifier.padding(end = 8.dp))
                }
                if (!icon.isNullOrBlank()) {
                    Text(icon, color = color, style = WalunaTypography.Meta, modifier = Modifier.padding(end = 4.dp))
                }
                Text(label, color = color, style = WalunaTypography.Meta)
            }
        }
    }
}

private data class UpcomingReleaseMobile(
    val title: String,
    val description: String,
    val scheduleLabel: String?,
    val countdownLabel: String?,
)

private fun resolveUpcomingReleaseMobile(anime: AnimeDto): UpcomingReleaseMobile? {
    val statusRaw = "${anime.status.orEmpty()} ${anime.statusLabel.orEmpty()}".uppercase()
    val explicitlyUpcoming = statusRaw.contains("NOT_YET_RELEASED") ||
        statusRaw.contains("UPCOMING") ||
        statusRaw.contains("EM BREVE") ||
        statusRaw.contains("NÃO LANÇADO")

    val today = java.time.LocalDate.now()
    val d = anime.startDate
    val effectiveYear = d?.year ?: anime.year
    val seasonMonth = when ((anime.season ?: anime.seasonLabel).orEmpty().trim().uppercase()) {
        "WINTER", "INVERNO" -> 1
        "SPRING", "PRIMAVERA" -> 4
        "SUMMER", "VERÃO", "VERAO" -> 7
        "FALL", "AUTUMN", "OUTONO" -> 10
        else -> null
    }
    val seasonPt = when ((anime.season ?: anime.seasonLabel).orEmpty().trim().uppercase()) {
        "WINTER", "INVERNO" -> "Inverno"
        "SPRING", "PRIMAVERA" -> "Primavera"
        "SUMMER", "VERÃO", "VERAO" -> "Verão"
        "FALL", "AUTUMN", "OUTONO" -> "Outono"
        else -> anime.seasonLabel?.takeIf(String::isNotBlank)
    }
    val monthsPt = listOf(
        "janeiro", "fevereiro", "março", "abril", "maio", "junho",
        "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
    )

    var daysUntil: Long? = null
    val dateIsFuture = when {
        d?.year != null && d.month != null && d.day != null -> runCatching {
            val target = java.time.LocalDate.of(d.year, d.month, d.day)
            val diff = java.time.temporal.ChronoUnit.DAYS.between(today, target)
            if (diff > 0) {
                daysUntil = diff
                true
            } else {
                false
            }
        }.getOrDefault(false)
        d?.year != null && d.month != null ->
            d.year > today.year || (d.year == today.year && d.month > today.monthValue)
        effectiveYear != null && seasonMonth != null ->
            effectiveYear > today.year || (effectiveYear == today.year && seasonMonth > today.monthValue)
        effectiveYear != null -> effectiveYear > today.year
        else -> false
    }

    if (!explicitlyUpcoming && !dateIsFuture) return null

    val schedule = when {
        d?.year != null && d.month != null && d.day != null && d.month in 1..12 ->
            "${d.day} de ${monthsPt[d.month - 1]} de ${d.year}"
        d?.year != null && d.month != null && d.month in 1..12 ->
            "${monthsPt[d.month - 1].replaceFirstChar(Char::uppercase)} de ${d.year}"
        seasonPt != null && effectiveYear != null -> "$seasonPt de $effectiveYear"
        effectiveYear != null -> "$effectiveYear"
        seasonPt != null -> seasonPt
        else -> null
    }
    val desc = if (schedule != null) {
        "Estreia prevista"
    } else {
        "A data de estreia ainda não foi anunciada."
    }
    val countdown = daysUntil?.takeIf { it in 1..180 }?.let { days ->
        if (days == 1L) "Estreia amanhã" else "Em $days dias"
    }

    return UpcomingReleaseMobile(
        title = "Este anime ainda não lançou",
        description = desc,
        scheduleLabel = schedule,
        countdownLabel = countdown,
    )
}

@Composable
private fun UpcomingReleaseCard(info: UpcomingReleaseMobile) {
    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 14.dp)
            .clip(RoundedCornerShape(18.dp))
            .background(WalunaColors.Surface)
            .padding(horizontal = 20.dp, vertical = 28.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(
            Modifier
                .size(42.dp)
                .clip(CircleShape)
                .background(Color.White.copy(alpha = 0.05f)),
            contentAlignment = Alignment.Center,
        ) {
            WalunaGlyph(WalunaIcon.CALENDAR, Modifier.size(18.dp), WalunaColors.TextSecondary)
        }
        Spacer(Modifier.height(2.dp))
        Text(
            info.title,
            color = WalunaColors.Text,
            style = WalunaTypography.CardTitle,
            textAlign = TextAlign.Center,
        )
        Text(
            info.description,
            color = WalunaColors.TextMuted,
            style = WalunaTypography.Meta,
            textAlign = TextAlign.Center,
        )
        if (info.scheduleLabel != null || info.countdownLabel != null) {
            WalunaGlyph(
                WalunaIcon.CHEVRON_DOWN,
                Modifier.padding(vertical = 2.dp).size(13.dp),
                WalunaColors.TextFaint,
            )
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                info.scheduleLabel?.let { label ->
                    Row(
                        Modifier
                            .clip(CircleShape)
                            .background(Color.White.copy(alpha = 0.06f))
                            .padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        WalunaGlyph(WalunaIcon.CALENDAR, Modifier.size(12.dp), WalunaColors.TextMuted)
                        Text(label, color = WalunaColors.Text, style = WalunaTypography.Micro)
                    }
                }
                info.countdownLabel?.let { badge ->
                    Text(
                        badge,
                        color = WalunaColors.Background,
                        style = WalunaTypography.Micro,
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(WalunaColors.Accent)
                            .padding(horizontal = 12.dp, vertical = 6.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun DetailsTabs(
    tabs: List<DetailsTab>,
    selected: DetailsTab,
    onSelect: (DetailsTab) -> Unit,
) {
    val selectedIndex = tabs.indexOf(selected).coerceAtLeast(0)
    val indicatorFraction by animateFloatAsState(
        targetValue = selectedIndex.toFloat(),
        animationSpec = WalunaMotion.snappySpring(),
        label = "details-tab-indicator",
    )
    Box(Modifier.fillMaxWidth().height(54.dp).background(WalunaColors.Background.copy(alpha = .98f))) {
        Row(Modifier.fillMaxSize()) {
            tabs.forEach { tab ->
                val active = selected == tab
                val textColor by animateColorAsState(
                    targetValue = if (active) WalunaColors.Text else WalunaColors.TextFaint,
                    animationSpec = WalunaMotion.enterTween(180),
                    label = "details-tab-color",
                )
                Box(
                    Modifier.weight(1f).fillMaxSize().walunaPressable { onSelect(tab) },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(tab.label, color = textColor, style = WalunaTypography.CardTitle)
                }
            }
        }
        // Pure GPU-translated sliding indicator bar (zero relayout)
        Box(
            Modifier
                .align(Alignment.BottomStart)
                .fillMaxWidth(1f / tabs.size.coerceAtLeast(1).toFloat())
                .height(2.dp)
                .graphicsLayer {
                    translationX = size.width * indicatorFraction
                }
                .background(WalunaColors.Text),
        )
    }
}

@Composable
private fun EpisodeTools(
    seasons: List<Int>,
    selectedSeason: Int,
    order: EpisodeOrder,
    onSeason: (Int) -> Unit,
    onOrder: () -> Unit,
) {
    Column(Modifier.fillMaxWidth().padding(top = 12.dp)) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.End,
        ) {
            AnimatedContent(
                targetState = order,
                transitionSpec = { fadeIn(tween(150)) togetherWith fadeOut(tween(100)) },
                label = "episode-order",
            ) { current ->
                Row(
                    modifier = Modifier.background(WalunaColors.Surface, RoundedCornerShape(999.dp))
                        .walunaPressable(pressedScale = .96f, onClick = onOrder)
                        .padding(horizontal = 13.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    WalunaGlyph(
                        if (current == EpisodeOrder.OLDEST) WalunaIcon.ARROW_UP else WalunaIcon.ARROW_DOWN,
                        Modifier.size(13.dp),
                        WalunaColors.TextMuted,
                    )
                    Text(current.label, color = WalunaColors.TextMuted, style = WalunaTypography.Meta)
                }
            }
        }
        if (seasons.size > 1) {
            LazyRow(
                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                items(seasons, key = { it }) { season ->
                    val active = season == selectedSeason
                    Text(
                        "Temporada $season",
                        color = if (active) WalunaColors.Background else WalunaColors.TextMuted,
                        style = WalunaTypography.Meta,
                        modifier = Modifier.clip(RoundedCornerShape(999.dp))
                            .background(if (active) WalunaColors.Text else WalunaColors.Surface)
                            .walunaPressable(pressedScale = .96f) { onSeason(season) }
                            .padding(horizontal = 13.dp, vertical = 9.dp),
                    )
                }
            }
        } else {
            Spacer(Modifier.height(10.dp))
        }
    }
}

@Composable
private fun EpisodeRow(episode: EpisodeDto, libraryItem: LibraryAnime?, onClick: () -> Unit) {
    val progress = libraryItem?.progress
    val currentEp = progress?.currentEpisode
    val watchedUpTo = libraryItem?.episodesWatched ?: 0
    val isCurrent = currentEp != null && kotlin.math.abs(currentEp - episode.number) < 0.01
    val watched = (watchedUpTo > 0 && episode.number <= watchedUpTo + 0.01) ||
        progress?.watchedEpisodes?.any { kotlin.math.abs(it - episode.number) < 0.01 } == true ||
        (currentEp != null && (episode.number < currentEp - 0.01 || (isCurrent && progress.completed))) ||
        libraryItem?.status == "completed"
    val ratio = if (isCurrent && !watched) {
        val current = progress?.currentTime ?: 0.0
        val total = progress?.duration ?: 0.0
        if (total > 0.0) (current / total).toFloat().coerceIn(0.05f, 1f) else 0f
    } else 0f

    Row(
        Modifier.padding(horizontal = 16.dp, vertical = 6.dp).fillMaxWidth().height(96.dp)
            .clip(RoundedCornerShape(16.dp)).background(Color(0xFF0E0E11))
            .walunaPressable(onClick = onClick).padding(8.dp),
    ) {
        Box(Modifier.width(142.dp).fillMaxSize().clip(RoundedCornerShape(10.dp))) {
            WalunaImage(episode.imageUrl, episode.title, Modifier.fillMaxSize())
            if (watched) {
                Row(
                    Modifier
                        .align(Alignment.TopStart)
                        .padding(6.dp)
                        .background(Color.Black.copy(.74f), RoundedCornerShape(6.dp))
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    WalunaGlyph(WalunaIcon.CHECK, Modifier.size(10.dp), WalunaColors.Green)
                    Text("Visto", color = Color.White, style = WalunaTypography.Meta)
                }
            }
            if (episode.runtime > 0) {
                Text(
                    "${episode.runtime}m",
                    color = Color.White,
                    style = WalunaTypography.Meta,
                    modifier = Modifier.align(Alignment.BottomEnd).padding(6.dp)
                        .background(Color.Black.copy(.72f), RoundedCornerShape(5.dp))
                        .padding(horizontal = 5.dp, vertical = 2.dp),
                )
            }
            if (ratio > 0f) {
                Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(3.dp).background(Color.Black.copy(.55f))) {
                    Box(Modifier.fillMaxWidth(ratio).height(3.dp).background(WalunaColors.Text))
                }
            }
        }
        Column(Modifier.weight(1f).padding(start = 12.dp).align(Alignment.CenterVertically)) {
            val episodeNumberLabel = "Episódio ${formatEpisode(episode.number)}"
            val realTitle = resolveEpisodeTitle(episode, episode.number)
            if (realTitle != null) {
                Text(episodeNumberLabel, color = WalunaColors.TextMuted, style = WalunaTypography.Meta)
                Text(
                    realTitle,
                    color = WalunaColors.Text,
                    style = WalunaTypography.CardTitle,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 5.dp),
                )
            } else {
                Text(
                    episodeNumberLabel,
                    color = WalunaColors.Text,
                    style = WalunaTypography.CardTitle,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            val summary = episode.synopsis ?: episode.overview
            if (summary.isNotBlank()) {
                Text(summary, color = WalunaColors.TextFaint, style = WalunaTypography.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 5.dp))
            }
        }
    }
}

@Composable
private fun DetailsTabContent(
    bundle: AnimeDetailsBundle,
    onAnime: (Int) -> Unit,
    onCharacter: ((Int) -> Unit)?,
    onStaff: ((Int) -> Unit)?,
    onStudio: ((Int) -> Unit)?,
) {
    val uriHandler = LocalUriHandler.current
    val relations = remember(bundle.anime.relations) { parseAnimeRelations(bundle.anime.relations) }
    val sourceLink = remember(relations) {
        relations.firstOrNull { it.relationType == "SOURCE" || it.relationType == "ADAPTATION" && it.mediaType != "ANIME" }
    }
    val visibleRelations = remember(relations) {
        relations.filter { rel ->
            val fmt = rel.format.orEmpty().uppercase()
            fmt != "MUSIC" && rel.relationType != "CHARACTER"
        }
    }
    val translatedGenres = remember(bundle.anime.genreNames) {
        bundle.anime.genreNames
            .mapNotNull(::translateGenre)
            .distinct()
    }

    Column(Modifier.fillMaxWidth().padding(vertical = 20.dp)) {
        Text("Informações", color = WalunaColors.Text, style = WalunaTypography.Section, modifier = Modifier.padding(horizontal = 16.dp))
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            InfoCard("Status", bundle.anime.statusLabel ?: statusLabelPt(bundle.anime.status), Modifier.weight(1f))
            InfoCard("Formato", bundle.anime.formatLabel ?: formatLabelPt(bundle.anime.format), Modifier.weight(1f))
            InfoCard("Duração", bundle.anime.durationMinutes?.let { "$it min" } ?: "—", Modifier.weight(1f))
        }
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            InfoCard("Temporada", bundle.anime.seasonLabel ?: seasonLabelPt(bundle.anime.season), Modifier.weight(1f))
            InfoCard(
                label = "Origem",
                value = sourceLabel(bundle.anime.sourceMaterial),
                modifier = Modifier.weight(1f),
                onClick = sourceLink?.siteUrl?.let { url -> { runCatching { uriHandler.openUri(url) } } },
            )
            InfoCard("País", countryLabel(bundle.anime.countryOfOrigin), Modifier.weight(1f))
        }

        if (translatedGenres.isNotEmpty()) {
            DetailLabel("Gêneros")
            FlowRow(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
                verticalArrangement = Arrangement.spacedBy(8.dp),
                maxItemsInEachRow = 4,
            ) {
                translatedGenres.forEach { genre -> DetailChip(genre) }
            }
        }
        if (bundle.anime.studios.isNotEmpty()) {
            DetailLabel("Estúdios")
            FlowRow(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
                verticalArrangement = Arrangement.spacedBy(8.dp),
                maxItemsInEachRow = 4,
            ) {
                bundle.anime.studios.distinctBy { it.id to it.name }.forEach { studio ->
                    DetailChip(
                        value = studio.name,
                        emphasized = studio.isMain,
                        onClick = if (onStudio != null && studio.id > 0) ({ onStudio(studio.id) }) else null,
                    )
                }
            }
        }
        PeopleRail("Personagens", bundle.anime.characters, limit = 16, onPersonClick = onCharacter)
        PeopleRail("Criadores e equipe", bundle.anime.staff, limit = 12, onPersonClick = onStaff)
        if (visibleRelations.isNotEmpty()) {
            RelationsRail(
                relations = visibleRelations,
                onAnime = onAnime,
                onExternalUrl = { url -> runCatching { uriHandler.openUri(url) } },
            )
        }
    }
}

@Composable
private fun InfoCard(label: String, value: String, modifier: Modifier = Modifier, onClick: (() -> Unit)? = null) {
    Column(
        modifier
            .clip(RoundedCornerShape(14.dp))
            .background(WalunaColors.Surface)
            .then(if (onClick != null) Modifier.walunaPressable(pressedScale = .97f, onClick = onClick) else Modifier)
            .padding(12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(label.uppercase(), color = WalunaColors.TextFaint, style = WalunaTypography.Micro, maxLines = 1)
            if (onClick != null) {
                WalunaGlyph(WalunaIcon.EXTERNAL_LINK, Modifier.size(10.dp), WalunaColors.TextFaint)
            }
        }
        Text(value, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 6.dp))
    }
}

@Composable
private fun DetailLabel(value: String) {
    Text(value, color = WalunaColors.Text, style = WalunaTypography.Section, modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 24.dp, bottom = 10.dp))
}

@Composable
private fun DetailChip(value: String, emphasized: Boolean = false, onClick: (() -> Unit)? = null) {
    Text(
        value,
        color = if (emphasized) WalunaColors.Background else WalunaColors.TextMuted,
        style = WalunaTypography.Meta,
        modifier = Modifier
            .clip(RoundedCornerShape(999.dp))
            .background(if (emphasized) WalunaColors.Accent else WalunaColors.Surface)
            .then(if (onClick != null) Modifier.walunaPressable(pressedScale = .95f, onClick = onClick) else Modifier)
            .padding(horizontal = 12.dp, vertical = 8.dp),
    )
}

@Composable
private fun PeopleRail(
    title: String,
    items: List<AnimePersonCredit>,
    limit: Int,
    onPersonClick: ((Int) -> Unit)? = null,
) {
    if (items.isEmpty()) return
    DetailLabel(title)
    BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
        val cardWidth = (maxWidth - 14.dp) / 2
        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(14.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
            maxItemsInEachRow = 2,
        ) {
            items.take(limit).forEach { credit ->
                val clickable = onPersonClick != null && credit.node.id > 0
                Column(
                    Modifier
                        .width(cardWidth)
                        .clip(RoundedCornerShape(14.dp))
                        .then(
                            if (clickable) Modifier.walunaPressable(pressedScale = .96f) { onPersonClick?.invoke(credit.node.id) }
                            else Modifier,
                        )
                        .padding(vertical = 4.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    if (hasUsablePersonImage(credit.node.image)) {
                        WalunaImage(
                            credit.node.image,
                            credit.node.name.full,
                            Modifier.size(92.dp).clip(CircleShape),
                            ContentScale.Crop,
                        )
                    } else {
                        PersonImagePlaceholder(credit.node.name.full)
                    }
                    Text(
                        credit.node.name.full.ifBlank { "Sem nome" },
                        color = WalunaColors.Text,
                        style = WalunaTypography.CardTitle,
                        textAlign = TextAlign.Center,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(top = 8.dp),
                    )
                    Text(
                        roleLabel(credit.role),
                        color = WalunaColors.TextFaint,
                        style = WalunaTypography.Meta,
                        textAlign = TextAlign.Center,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(top = 3.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun RelationsRail(
    relations: List<AnimeRelationItem>,
    onAnime: (Int) -> Unit,
    onExternalUrl: (String) -> Unit,
) {
    DetailLabel("Relacionados")
    LazyRow(
        contentPadding = PaddingValues(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        items(relations, key = { "${it.id}:${it.relationType}" }) { rel ->
            Column(
                Modifier
                    .width(106.dp)
                    .walunaPressable(pressedScale = .96f) {
                        if (rel.mediaType.equals("ANIME", ignoreCase = true) && rel.id > 0) {
                            onAnime(rel.id)
                        } else if (!rel.siteUrl.isNullOrBlank()) {
                            onExternalUrl(rel.siteUrl)
                        }
                    },
            ) {
                WalunaImage(
                    url = rel.poster,
                    contentDescription = rel.title,
                    modifier = Modifier.fillMaxWidth().aspectRatio(2f / 3f).clip(RoundedCornerShape(10.dp)),
                )
                Text(
                    relationTypeLabel(rel.relationType),
                    color = WalunaColors.TextFaint,
                    style = WalunaTypography.Micro,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 7.dp),
                )
                Text(
                    rel.title,
                    color = WalunaColors.Text,
                    style = WalunaTypography.Meta,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
    }
}

@Composable
private fun PersonImagePlaceholder(name: String) {
    Box(
        Modifier.size(92.dp).clip(CircleShape)
            .background(Brush.linearGradient(listOf(Color(0xFF282A32), Color(0xFF15161C), Color(0xFF0E0F13))))
            .semantics { contentDescription = "Sem imagem para $name" },
        contentAlignment = Alignment.Center,
    ) {
        WalunaGlyph(WalunaIcon.PROFILE, Modifier.size(30.dp), Color.White.copy(alpha = .32f))
    }
}

private fun hasUsablePersonImage(url: String?): Boolean {
    val normalized = url.orEmpty().lowercase()
    return normalized.isNotBlank() && listOf("/default.", "no_image", "no-image", "noimage").none(normalized::contains)
}

@Composable
private fun SimilarGrid(items: List<AnimeDto>, onAnime: (Int) -> Unit) {
    BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 20.dp)) {
        val gap = 10.dp
        val columns = when {
            maxWidth < 420.dp -> 3
            maxWidth < 600.dp -> 4
            maxWidth < 840.dp -> 5
            else -> 6
        }
        // Leave a tiny rounding allowance so FlowRow does not wrap the last card.
        val cardWidth = (maxWidth - gap * (columns - 1) - 1.dp) / columns
        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(gap),
            verticalArrangement = Arrangement.spacedBy(18.dp),
            maxItemsInEachRow = columns,
        ) {
            items.forEach { anime ->
                PosterCard(anime, width = cardWidth, showTitle = true) { onAnime(anime.anilistId) }
            }
        }
    }
}

private data class SeasonPresentation(val label: String, val icon: String, val color: Color)

private fun seasonPresentation(season: String?, localized: String?): SeasonPresentation? {
    val normalized = (season ?: localized)?.uppercase()?.trim().orEmpty()
    return when (normalized) {
        "WINTER", "INVERNO" -> SeasonPresentation("INVERNO", "", Color(0xFF93C5FD))
        "SPRING", "PRIMAVERA" -> SeasonPresentation("PRIMAVERA", "", Color(0xFF86EFAC))
        "SUMMER", "VERÃO", "VERAO" -> SeasonPresentation("VERÃO", "", Color(0xFFFCD34D))
        "FALL", "AUTUMN", "OUTONO" -> SeasonPresentation("OUTONO", "", Color(0xFFFDBA74))
        else -> localized?.takeIf(String::isNotBlank)?.let {
            SeasonPresentation(it.uppercase(), "", WalunaColors.TextMuted)
        }
    }
}

private fun parseAnimeRelations(raw: JsonElement?): List<AnimeRelationItem> {
    val array = when (raw) {
        is JsonArray -> raw
        is JsonObject -> (raw["edges"] as? JsonArray) ?: (raw["nodes"] as? JsonArray)
        else -> null
    } ?: return emptyList()

    return array.mapNotNull { entry ->
        val obj = entry as? JsonObject ?: return@mapNotNull null
        val node = (obj["node"] as? JsonObject) ?: obj
        val id = (node["id"] as? JsonPrimitive)?.intOrNull ?: return@mapNotNull null
        val titleObj = node["title"] as? JsonObject
        val title = (node["title"] as? JsonPrimitive)?.contentOrNull
            ?: (titleObj?.get("userPreferred") as? JsonPrimitive)?.contentOrNull
            ?: (titleObj?.get("romaji") as? JsonPrimitive)?.contentOrNull
            ?: (titleObj?.get("english") as? JsonPrimitive)?.contentOrNull
            ?: return@mapNotNull null
        val coverObj = node["coverImage"] as? JsonObject
        val poster = (node["poster"] as? JsonPrimitive)?.contentOrNull
            ?: (coverObj?.get("large") as? JsonPrimitive)?.contentOrNull
            ?: (coverObj?.get("medium") as? JsonPrimitive)?.contentOrNull
        val relType = (obj["relationType"] as? JsonPrimitive)?.contentOrNull
            ?: (obj["relation"] as? JsonPrimitive)?.contentOrNull
            ?: "OTHER"
        val mediaType = (node["type"] as? JsonPrimitive)?.contentOrNull ?: "ANIME"
        val format = (node["format"] as? JsonPrimitive)?.contentOrNull
        val siteUrl = (node["siteUrl"] as? JsonPrimitive)?.contentOrNull
            ?: if (mediaType.equals("MANGA", true)) "https://anilist.co/manga/$id" else "https://anilist.co/anime/$id"
        AnimeRelationItem(
            id = id,
            title = title,
            poster = poster,
            relationType = relType.uppercase(),
            mediaType = mediaType.uppercase(),
            format = format,
            siteUrl = siteUrl,
        )
    }.distinctBy { it.id to it.relationType }
}

private fun relationTypeLabel(type: String): String = when (type.uppercase()) {
    "SEQUEL" -> "Sequência"
    "PREQUEL" -> "Prequela"
    "SIDE_STORY" -> "História paralela"
    "ALTERNATIVE" -> "Alternativo"
    "SPIN_OFF" -> "Spin-off"
    "ADAPTATION" -> "Adaptação"
    "SOURCE" -> "Obra original"
    "SUMMARY" -> "Resumo"
    "PARENT" -> "Obra principal"
    "COMPILATION" -> "Compilação"
    else -> "Relacionado"
}

private fun translateGenre(raw: String): String? {
    val clean = raw.trim()
    val lower = clean.lowercase()
    if (lower in setOf("animation", "animação", "animacao")) return null
    return when (lower) {
        "action" -> "Ação"
        "adventure" -> "Aventura"
        "comedy" -> "Comédia"
        "drama" -> "Drama"
        "ecchi" -> "Ecchi"
        "fantasy" -> "Fantasia"
        "horror" -> "Terror"
        "mahou shoujo" -> "Garotas mágicas"
        "mecha" -> "Mecha"
        "music" -> "Música"
        "mystery" -> "Mistério"
        "psychological" -> "Psicológico"
        "romance" -> "Romance"
        "sci-fi", "science fiction" -> "Ficção científica"
        "slice of life" -> "Cotidiano"
        "sports" -> "Esportes"
        "supernatural" -> "Sobrenatural"
        "thriller" -> "Suspense"
        else -> clean
    }
}

@Composable
private fun DetailsSkeleton() {
    Column(Modifier.fillMaxSize()) {
        WalunaSkeleton(Modifier.fillMaxWidth().weight(1f))
        Row(Modifier.fillMaxWidth().height(56.dp), horizontalArrangement = Arrangement.SpaceEvenly, verticalAlignment = Alignment.CenterVertically) {
            repeat(3) { WalunaSkeleton(Modifier.width(92.dp).height(18.dp)) }
        }
        repeat(2) { WalunaSkeleton(Modifier.padding(horizontal = 16.dp, vertical = 6.dp).fillMaxWidth().height(96.dp)) }
    }
}

private fun roleLabel(value: String): String = when (value.uppercase()) {
    "MAIN" -> "Principal"
    "SUPPORTING" -> "Coadjuvante"
    "BACKGROUND" -> "Figurante"
    "ORIGINAL STORY" -> "História original"
    "ORIGINAL CHARACTER DESIGN" -> "Design original"
    "DIRECTOR" -> "Direção"
    "SERIES COMPOSITION" -> "Composição da série"
    else -> value.ifBlank { "Equipe" }
}

private fun statusLabelPt(value: String?): String = when (value?.trim()?.uppercase()) {
    "RELEASING", "CURRENTLY_AIRING", "AIRING" -> "Em exibição"
    "FINISHED", "FINISHED_AIRING", "COMPLETED" -> "Finalizado"
    "NOT_YET_RELEASED", "NOT_YET_AIRED", "UPCOMING" -> "Em breve"
    "CANCELLED", "CANCELED" -> "Cancelado"
    "HIATUS" -> "Em hiato"
    null, "" -> "—"
    else -> value
}

private fun formatLabelPt(value: String?): String = when (value?.trim()?.uppercase()) {
    "TV" -> "Série"
    "TV_SHORT" -> "TV Curta"
    "MOVIE" -> "Filme"
    "OVA" -> "OVA"
    "ONA" -> "ONA"
    "SPECIAL" -> "Especial"
    "MUSIC" -> "Música"
    null, "" -> "—"
    else -> value
}

private fun seasonLabelPt(value: String?): String = when (value?.trim()?.uppercase()) {
    "WINTER" -> "Inverno"
    "SPRING" -> "Primavera"
    "SUMMER" -> "Verão"
    "FALL", "AUTUMN" -> "Outono"
    null, "" -> "—"
    else -> value
}

private fun sourceLabel(value: String?): String = when (value) {
    "MANGA" -> "Mangá"
    "LIGHT_NOVEL" -> "Light novel"
    "VISUAL_NOVEL" -> "Visual novel"
    "VIDEO_GAME", "GAME" -> "Jogo"
    "ORIGINAL" -> "Original"
    null -> "—"
    else -> value.lowercase().replace('_', ' ').replaceFirstChar(Char::uppercase)
}

private fun countryLabel(value: String?): String = when (value) {
    "JP" -> "Japão"
    "KR" -> "Coreia"
    "CN" -> "China"
    "TW" -> "Taiwan"
    null -> "—"
    else -> value
}

private fun formatEpisode(value: Double): String = if (value % 1.0 == 0.0) value.toInt().toString() else value.toString()
