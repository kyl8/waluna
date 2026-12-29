package dev.kyl8.waluna.mobile.ui.home

import androidx.compose.foundation.background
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaMotion
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaSpacing
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.AiringRelease
import dev.kyl8.waluna.mobile.domain.model.AnimeArtwork
import dev.kyl8.waluna.mobile.domain.model.AnimeDto
import dev.kyl8.waluna.mobile.domain.model.LibraryAnime
import dev.kyl8.waluna.mobile.ui.common.UiState
import dev.kyl8.waluna.mobile.ui.components.LandscapeCard
import dev.kyl8.waluna.mobile.ui.components.LocalActiveProfile
import dev.kyl8.waluna.mobile.ui.components.PosterCard
import dev.kyl8.waluna.mobile.ui.components.SectionHeader
import dev.kyl8.waluna.mobile.ui.components.StatePane
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import dev.kyl8.waluna.mobile.ui.components.WalunaTopBar
import dev.kyl8.waluna.mobile.ui.components.WalunaWordmark
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import dev.kyl8.waluna.mobile.ui.profiles.ProfileAvatarView
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import org.koin.androidx.compose.koinViewModel
import java.text.Normalizer
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

@Composable
@OptIn(ExperimentalMaterial3Api::class)
fun HomeScreen(
    onSearch: () -> Unit,
    onProfile: () -> Unit,
    onAnime: (Int) -> Unit,
    onCalendar: () -> Unit,
    onContinue: (Int, Double) -> Unit,
    viewModel: HomeViewModel = koinViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val listState = rememberLazyListState()
    val refreshing = (state as? UiState.Content)?.refreshing == true
    val activeProfileId = LocalActiveProfile.current?.id
    val lifecycleOwner = LocalLifecycleOwner.current

    LaunchedEffect(activeProfileId) {
        if (activeProfileId != null && state is UiState.Content) {
            viewModel.refresh()
        }
    }

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                viewModel.silentRefreshContinueWatching()
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    Box(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        StatePane(
            state = state,
            onRetry = viewModel::refresh,
            loading = { HomeSkeleton(onProfile = onProfile) },
        ) { feed ->
            val featuredBase = remember(feed.season, feed.trending) {
                selectFeaturedHeroCandidates(feed.season, feed.trending, limit = 5)
            }
            val leadFeatured = featuredBase.firstOrNull()
            val seasonRail = remember(feed.season, leadFeatured) {
                deduplicateHomeAnimes(
                    items = feed.season.filter { isReleasedForMobileHome(it) },
                    excluded = listOfNotNull(leadFeatured),
                )
            }
            val restTrending = remember(feed.trending, feed.season, leadFeatured, seasonRail) {
                val excluded = listOfNotNull(leadFeatured) + seasonRail
                val deduped = deduplicateHomeAnimes(
                    items = feed.trending.filter { isReleasedForMobileHome(it) },
                    excluded = excluded,
                )
                if (deduped.size >= 4) deduped
                else deduplicateHomeAnimes(
                    items = feed.trending.filter { isReleasedForMobileHome(it) },
                    excluded = listOfNotNull(leadFeatured),
                )
            }

            PullToRefreshBox(
                isRefreshing = refreshing,
                onRefresh = viewModel::refresh,
                modifier = Modifier.fillMaxSize(),
            ) {
                LazyColumn(
                    state = listState,
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(bottom = 86.dp),
                ) {
                    if (featuredBase.isNotEmpty()) {
                        item(key = "featured-carousel", contentType = "hero-carousel") {
                            HomeHeroCarousel(
                                baseItems = featuredBase,
                                detailsMapFlow = viewModel.featuredDetailsMap,
                                onProfile = onProfile,
                                onWatch = { anime -> onContinue(anime.anilistId, 1.0) },
                                onDetails = { anime -> onAnime(anime.anilistId) },
                            )
                            Spacer(Modifier.height(18.dp))
                        }
                    } else {
                        item(key = "fallback-top") {
                            WalunaTopBar(onProfile = onProfile)
                        }
                    }

                    if (feed.continueWatching.isNotEmpty()) {
                        item(key = "continue-watching", contentType = "continue-rail") {
                            SectionHeader("Continuar assistindo")
                            LazyRow(
                                contentPadding = PaddingValues(horizontal = 16.dp),
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                                modifier = Modifier.padding(top = 12.dp),
                            ) {
                                items(feed.continueWatching, key = { it.anilistId }, contentType = { "continue-card" }) { item ->
                                    ContinueCard(
                                        item = item,
                                        onClick = {
                                            onContinue(item.anilistId, resolveContinueEpisode(item))
                                        },
                                        onDismiss = {
                                            viewModel.dismissContinueWatching(item.anilistId)
                                        },
                                    )
                                }
                            }
                            Spacer(Modifier.height(24.dp))
                        }
                    }

                    if (seasonRail.isNotEmpty()) {
                        item(key = "season-rail", contentType = "landscape-rail") {
                            AnimeLandscapeRail("Populares nesta temporada", seasonRail, onAnime)
                        }
                    }
                    if (restTrending.isNotEmpty()) {
                        item(key = "trending-rail", contentType = "landscape-rail") {
                            AnimeLandscapeRail("Em alta", restTrending, onAnime)
                        }
                    }
                    if (feed.airing.isNotEmpty()) {
                        item(key = "airing-section", contentType = "airing") {
                            UpcomingReleases(feed.airing, onAnime, onCalendar)
                        }
                    }
                    homeRails.forEach { rail ->
                        item(key = "rail-${rail.key}", contentType = "poster-rail") {
                            DeferredRail(rail, viewModel.rails, onAnime, viewModel::loadRail, viewModel::retryRail)
                        }
                    }
                    item(key = "surprise", contentType = "surprise") {
                        SurpriseSection(feed.season + feed.trending, onAnime)
                    }
                }
            }
        }
    }
}

private val HeroTopScrim = Brush.verticalGradient(
    0.0f to Color.Black.copy(alpha = 0.65f),
    0.55f to Color.Black.copy(alpha = 0.22f),
    1.0f to Color.Transparent,
)
private val HeroBottomScrim = Brush.verticalGradient(
    0.0f to Color.Transparent,
    0.34f to Color.Transparent,
    0.62f to WalunaColors.Background.copy(alpha = 0.68f),
    0.84f to WalunaColors.Background.copy(alpha = 0.94f),
    1.0f to WalunaColors.Background,
)

/**
 * Editorial 120Hz-smooth cinematic hero carousel using Compose Foundation HorizontalPager.
 * Zero per-frame scroll-offset recomposition, crisp clearlogo overlay, and borderless monochrome actions.
 */
@Composable
private fun HomeHeroCarousel(
    baseItems: List<AnimeDto>,
    detailsMapFlow: StateFlow<Map<Int, AnimeDto>>,
    onProfile: () -> Unit,
    onWatch: (AnimeDto) -> Unit,
    onDetails: (AnimeDto) -> Unit,
) {
    val activeProfile = LocalActiveProfile.current
    val detailsMap by detailsMapFlow.collectAsStateWithLifecycle()
    val items = remember(baseItems, detailsMap) {
        baseItems.map { base ->
            val enriched = detailsMap[base.anilistId]
            if (enriched != null) mergeFeaturedDetails(base, enriched) else base
        }
    }
    val pagerState = rememberPagerState(pageCount = { items.size })

    // Gentle auto-advance paused automatically while the user interacts
    LaunchedEffect(items.size, pagerState.isScrollInProgress) {
        if (items.size <= 1 || pagerState.isScrollInProgress) return@LaunchedEffect
        delay(6_500)
        val next = (pagerState.currentPage + 1) % items.size
        pagerState.animateScrollToPage(next)
    }

    Column(Modifier.fillMaxWidth()) {
        Box(
            Modifier
                .fillMaxWidth()
                .height(484.dp)
                .background(WalunaColors.Background),
        ) {
            HorizontalPager(
                state = pagerState,
                beyondViewportPageCount = 0,
                key = { idx -> items[idx].anilistId },
                modifier = Modifier.fillMaxSize(),
            ) { page ->
                val anime = items[page]
                HeroSlide(
                    anime = anime,
                    onWatch = { onWatch(anime) },
                    onDetails = { onDetails(anime) },
                )
            }

            // Pinned floating minimal top bar (does not move with slides)
            Row(
                Modifier
                    .fillMaxWidth()
                    .background(HeroTopScrim)
                    .statusBarsPadding()
                    .height(58.dp)
                    .padding(horizontal = WalunaSpacing.Screen),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                WalunaWordmark()
                Spacer(Modifier.weight(1f))
                Box(
                    Modifier
                        .size(42.dp)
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
        }

        // Minimalist capsule page indicator centered beneath the carousel
        if (items.size > 1) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(top = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                repeat(items.size) { index ->
                    val active = pagerState.currentPage == index
                    Box(
                        Modifier
                            .height(5.dp)
                            .width(if (active) 22.dp else 6.dp)
                            .clip(CircleShape)
                            .background(if (active) WalunaColors.Text else Color.White.copy(alpha = 0.22f)),
                    )
                }
            }
        }
    }
}

@Composable
private fun HeroSlide(
    anime: AnimeDto,
    onWatch: () -> Unit,
    onDetails: () -> Unit,
) {
    val hasCleanHeroArt = !anime.cleanHeroArtUrl.isNullOrBlank()
    val heroArtUrl = anime.cleanHeroArtUrl ?: anime.posterUrl
    val isVerticalArt = anime.hasVerticalCleanHeroArt || !hasCleanHeroArt
    val scoreNum = remember(anime.score) {
        val raw = (anime.score as? JsonPrimitive)?.doubleOrNull ?: return@remember null
        if (raw > 10.0) raw / 10.0 else raw
    }
    val meta = remember(anime.anilistId, anime.year, anime.formatLabel, anime.episodes) {
        listOfNotNull(
            anime.year?.toString(),
            anime.formatLabel ?: anime.format,
            anime.episodes?.takeIf { it > 0 }?.let { "$it eps" },
        ).joinToString(" · ")
    }
    val genres = remember(anime.anilistId, anime.genres) {
        anime.genreNames
            .filterNot { it.equals("Animation", true) || it.equals("Animação", true) }
            .take(2)
            .map(::translateHomeGenre)
    }

    Box(Modifier.fillMaxSize()) {
        WalunaImage(
            url = heroArtUrl,
            contentDescription = anime.displayTitle,
            contentScale = ContentScale.Crop,
            alignment = if (isVerticalArt) Alignment.TopCenter else Alignment.Center,
            proxyRemote = heroArtUrl?.contains("fanart.tv", ignoreCase = true) == true,
            modifier = Modifier.fillMaxSize(),
            backgroundColor = WalunaColors.Surface,
        )
        Box(Modifier.fillMaxSize().background(HeroBottomScrim))

        Column(
            Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .padding(horizontal = 20.dp, vertical = 14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            val effectiveLogoUrl = anime.logoUrl?.takeIf { it.isNotBlank() && hasCleanHeroArt }
            if (!effectiveLogoUrl.isNullOrBlank()) {
                WalunaImage(
                    url = effectiveLogoUrl,
                    contentDescription = anime.displayTitle,
                    contentScale = ContentScale.Fit,
                    alignment = Alignment.BottomCenter,
                    proxyRemote = true,
                    backgroundColor = Color.Transparent,
                    modifier = Modifier
                        .heightIn(max = 82.dp)
                        .widthIn(max = 260.dp),
                )
            } else {
                Text(
                    anime.displayTitle,
                    color = WalunaColors.Text,
                    fontFamily = PublicaSansRound,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 25.sp,
                    lineHeight = 29.sp,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                )
            }

            Row(
                Modifier.padding(top = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
            ) {
                if (scoreNum != null && scoreNum > 0.0) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                        WalunaGlyph(WalunaIcon.STAR, Modifier.size(11.dp), WalunaColors.Amber)
                        Text(String.format(Locale.ROOT, "%.1f", scoreNum), color = WalunaColors.Text, style = WalunaTypography.Meta)
                    }
                }
                if (meta.isNotBlank()) {
                    Text(meta, color = WalunaColors.TextMuted, style = WalunaTypography.Meta, maxLines = 1)
                }
            }

            if (genres.isNotEmpty()) {
                Row(
                    Modifier.padding(top = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                ) {
                    genres.forEach { genre ->
                        Text(
                            genre,
                            color = WalunaColors.TextSecondary,
                            style = WalunaTypography.Micro,
                            modifier = Modifier
                                .clip(RoundedCornerShape(WalunaShapes.Pill))
                                .background(Color.White.copy(alpha = 0.09f))
                                .padding(horizontal = 9.dp, vertical = 4.dp),
                        )
                    }
                }
            }

            Row(
                Modifier.padding(top = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    Modifier
                        .height(42.dp)
                        .clip(RoundedCornerShape(WalunaShapes.Pill))
                        .background(WalunaColors.Text)
                        .walunaPressable(onClick = onWatch)
                        .padding(horizontal = 24.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    WalunaGlyph(WalunaIcon.PLAY, Modifier.size(13.dp), WalunaColors.Background)
                    Text(
                        "Assistir",
                        color = WalunaColors.Background,
                        fontFamily = PublicaSansRound,
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.5.sp,
                    )
                }
                Row(
                    Modifier
                        .height(42.dp)
                        .clip(RoundedCornerShape(WalunaShapes.Pill))
                        .background(Color.White.copy(alpha = 0.11f))
                        .walunaPressable(onClick = onDetails)
                        .padding(horizontal = 20.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(7.dp),
                ) {
                    WalunaGlyph(WalunaIcon.INFO, Modifier.size(14.dp), WalunaColors.Text)
                    Text(
                        "Detalhes",
                        color = WalunaColors.Text,
                        fontFamily = PublicaSansRound,
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.5.sp,
                    )
                }
            }
        }
    }
}

private fun translateHomeGenre(raw: String): String = when (raw.trim().lowercase()) {
    "action" -> "Ação"
    "adventure" -> "Aventura"
    "comedy" -> "Comédia"
    "drama" -> "Drama"
    "fantasy" -> "Fantasia"
    "horror" -> "Terror"
    "mystery" -> "Mistério"
    "psychological" -> "Psicológico"
    "romance" -> "Romance"
    "sci-fi", "science fiction" -> "Ficção científica"
    "slice of life" -> "Cotidiano"
    "sports" -> "Esportes"
    "supernatural" -> "Sobrenatural"
    "thriller" -> "Suspense"
    else -> raw.trim()
}

@Composable
private fun UpcomingReleases(
    releases: List<AiringRelease>,
    onAnime: (Int) -> Unit,
    onCalendar: () -> Unit,
) {
    val rows = remember(releases) {
        releases.sortedBy(AiringRelease::airingAt).take(4).chunked(2)
    }
    Column(Modifier.padding(bottom = 24.dp)) {
        SectionHeader("Próximos lançamentos", "Ver todos", onCalendar)
        Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            rows.forEach { row ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    row.forEach { release ->
                        Column(Modifier.weight(1f).walunaPressable { onAnime(release.animeId) }) {
                            Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).clip(RoundedCornerShape(WalunaShapes.Card))) {
                                WalunaImage(
                                    release.bannerImage ?: release.coverImage?.extraLarge ?: release.coverImage?.large ?: release.coverImage?.medium,
                                    release.displayTitle,
                                    Modifier.fillMaxSize(),
                                )
                                Box(Modifier.fillMaxSize().background(UpcomingScrim))
                                Text("EP ${release.episode}", color = Color.White, style = WalunaTypography.Micro, modifier = Modifier.padding(8.dp).background(Color.Black.copy(alpha = .72f), RoundedCornerShape(6.dp)).padding(horizontal = 6.dp, vertical = 2.dp))
                            }
                            Text(release.displayTitle, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 6.dp))
                            Text(airingMoment(release.airingAt), color = WalunaColors.TextFaint, style = WalunaTypography.Micro, maxLines = 1, modifier = Modifier.padding(top = 2.dp))
                        }
                    }
                    if (row.size == 1) Spacer(Modifier.weight(1f))
                }
            }
        }
    }
}

@Composable
private fun DeferredRail(
    rail: HomeRail,
    railsFlow: StateFlow<Map<String, UiState<List<AnimeDto>>>>,
    onAnime: (Int) -> Unit,
    onLoad: (HomeRail) -> Unit,
    onRetry: (HomeRail) -> Unit,
) {
    LaunchedEffect(rail.key) { onLoad(rail) }
    val railsMap by railsFlow.collectAsStateWithLifecycle()
    val state = railsMap[rail.key]
    when (state) {
        null, UiState.Loading -> RailSkeleton(rail.title)
        UiState.Empty -> Unit
        is UiState.Error -> Column(Modifier.padding(bottom = 22.dp)) {
            SectionHeader(rail.title, "Tentar novamente") { onRetry(rail) }
            Text(state.message, color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp))
        }
        is UiState.Content -> if (state.value.size >= 4) AnimePosterRail(rail.title, state.value, onAnime)
    }
}

@Composable
private fun RailSkeleton(title: String) {
    Column {
        SectionHeader(title)
        LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(top = 12.dp)) {
            items(5) { WalunaSkeleton(Modifier.width(102.dp).aspectRatio(2f / 3f)) }
        }
        Spacer(Modifier.height(24.dp))
    }
}

private val UpcomingScrim = Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = .78f)))
private val SequelTitleRegex = Regex("(?i)\\b(season|part|cour)\\s*[2-9]\\b|\\b(II|III|IV|V)\\b")
private val AiringFormatter: DateTimeFormatter = DateTimeFormatter.ofPattern("EEE, HH:mm", Locale.forLanguageTag("pt-BR"))

@Composable
private fun SurpriseSection(pool: List<AnimeDto>, onAnime: (Int) -> Unit) {
    val candidates = remember(pool) {
        pool.filter { anime ->
            anime.anilistId > 0 && !SequelTitleRegex.containsMatchIn(anime.displayTitle)
        }.distinctBy(AnimeDto::anilistId)
    }
    Column(
        Modifier
            .padding(horizontal = 16.dp, vertical = 10.dp)
            .fillMaxWidth()
            .clip(RoundedCornerShape(20.dp))
            .background(WalunaColors.Surface)
            .padding(horizontal = 20.dp, vertical = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("Não sabe o que assistir?", color = WalunaColors.Text, style = WalunaTypography.Title)
        Text("Escolhemos um anime para você começar agora.", color = WalunaColors.TextMuted, style = WalunaTypography.Body, modifier = Modifier.padding(top = 6.dp))
        Row(
            Modifier
                .padding(top = 16.dp)
                .clip(RoundedCornerShape(WalunaShapes.Pill))
                .background(WalunaColors.Accent)
                .walunaPressable(enabled = candidates.isNotEmpty()) {
                    val index = (System.nanoTime().ushr(1) % candidates.size).toInt()
                    onAnime(candidates[index].anilistId)
                }
                .padding(horizontal = 22.dp, vertical = 11.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            WalunaGlyph(WalunaIcon.SHUFFLE, Modifier.size(14.dp), WalunaColors.Background)
            Text("Surpreenda-me", color = WalunaColors.Background, style = WalunaTypography.CardTitle)
        }
    }
    Spacer(Modifier.height(16.dp))
}

private fun airingMoment(epochSeconds: Long): String {
    val moment = Instant.ofEpochSecond(epochSeconds).atZone(ZoneId.systemDefault())
    return moment.format(AiringFormatter).replaceFirstChar { it.uppercase() }
}

private val ContinueScrim = Brush.verticalGradient(
    0.0f to Color.Black.copy(alpha = 0.25f),
    0.5f to Color.Transparent,
    1.0f to Color.Black.copy(alpha = 0.82f),
)

internal fun resolveContinueEpisode(item: LibraryAnime): Double {
    val current = item.progress.currentEpisode
        ?: item.currentEpisode
        ?: (item.episodesWatched?.toDouble() ?: 0.0)
    val base = if (current > 0.0) current else 1.0
    if (item.progress.completed) {
        val next = base + 1.0
        val total = item.totalEpisodes?.takeIf { it > 0 }?.toDouble()
        return if (total != null) next.coerceAtMost(total) else next
    }
    return base
}

@Composable
private fun ContinueCard(
    item: LibraryAnime,
    onClick: () -> Unit,
    onDismiss: () -> Unit,
) {
    val targetEp = remember(item) { resolveContinueEpisode(item) }
    val isNextEpisode = item.progress.completed
    val ratio = remember(item.progress, isNextEpisode) {
        if (isNextEpisode) return@remember 0f
        val current = item.progress.currentTime ?: 0.0
        val total = item.progress.duration ?: 0.0
        if (total > 0.0 && current > 0.0) (current / total).toFloat().coerceIn(0.04f, 1f) else 0f
    }
    val remainingLabel = remember(item.progress, isNextEpisode) {
        if (isNextEpisode) return@remember "Próximo episódio"
        val current = item.progress.currentTime ?: 0.0
        val total = item.progress.duration ?: 0.0
        val remMin = ((total - current) / 60.0).toInt()
        when {
            total > 0.0 && remMin > 0 -> "${remMin}m restantes"
            total > 0.0 && current > 0.0 -> "<1m restante"
            else -> item.progress.episodeTitle?.takeIf(String::isNotBlank)
        }
    }

    Column(Modifier.width(218.dp).walunaPressable(onClick = onClick)) {
        Box(
            Modifier
                .fillMaxWidth()
                .aspectRatio(16f / 9f)
                .clip(RoundedCornerShape(WalunaShapes.Card))
                .background(WalunaColors.Surface),
        ) {
            WalunaImage(
                url = item.banner?.takeIf(String::isNotBlank) ?: item.poster.takeIf(String::isNotBlank),
                contentDescription = item.title,
                modifier = Modifier.fillMaxSize(),
            )
            Box(Modifier.fillMaxSize().background(ContinueScrim))

            // Top-left Episode pill
            Text(
                "EP ${formatEpisode(targetEp)}",
                color = Color.White,
                style = WalunaTypography.Micro,
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .padding(8.dp)
                    .clip(RoundedCornerShape(6.dp))
                    .background(Color.Black.copy(alpha = 0.72f))
                    .padding(horizontal = 7.dp, vertical = 3.dp),
            )

            // Top-right subtle dismiss from Continue Watching (never deletes from library/AniList)
            Box(
                Modifier
                    .align(Alignment.TopEnd)
                    .padding(4.dp)
                    .size(30.dp)
                    .clip(CircleShape)
                    .background(Color.Black.copy(alpha = 0.52f))
                    .walunaPressable(onClick = onDismiss),
                contentAlignment = Alignment.Center,
            ) {
                WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(12.dp), Color.White.copy(alpha = 0.85f))
            }

            // Bottom progress bar + remaining time
            Column(
                Modifier
                    .align(Alignment.BottomStart)
                    .fillMaxWidth(),
            ) {
                remainingLabel?.let { label ->
                    Text(
                        label,
                        color = Color.White.copy(alpha = 0.82f),
                        style = WalunaTypography.Micro,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                    )
                }
                if (ratio > 0f) {
                    Box(Modifier.fillMaxWidth().height(3.dp).background(Color.White.copy(alpha = 0.18f))) {
                        Box(Modifier.fillMaxWidth(ratio).height(3.dp).background(WalunaColors.Text))
                    }
                }
            }
        }
        Text(
            item.title,
            color = WalunaColors.Text,
            style = WalunaTypography.CardTitle,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(top = 8.dp),
        )
    }
}

private fun formatEpisode(value: Double): String = if (value % 1.0 == 0.0) value.toInt().toString() else value.toString()

@Composable
private fun AnimeLandscapeRail(title: String, items: List<AnimeDto>, onAnime: (Int) -> Unit) {
    Column {
        SectionHeader(title)
        LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(top = 12.dp)) {
            itemsIndexed(items, key = { index, it -> "$title-wide-${it.anilistId}-$index" }, contentType = { _, _ -> "landscape-card" }) { _, anime ->
                LandscapeCard(anime, onClick = { onAnime(anime.anilistId) })
            }
        }
        Spacer(Modifier.height(24.dp))
    }
}

private val DiacriticsRegex = Regex("\\p{InCombiningDiacriticalMarks}+")
private val NonAlnumRegex = Regex("[^a-z0-9]+")

internal fun normalizeHomeTitleKey(title: String): String =
    Normalizer.normalize(title, Normalizer.Form.NFD)
        .replace(DiacriticsRegex, "")
        .lowercase()
        .replace(NonAlnumRegex, " ")
        .trim()

internal fun deduplicateHomeAnimes(
    items: List<AnimeDto>,
    excluded: List<AnimeDto> = emptyList(),
): List<AnimeDto> {
    val seenIds = excluded.mapTo(mutableSetOf()) { it.anilistId }
    val seenTitles = excluded.mapNotNullTo(mutableSetOf()) { normalizeHomeTitleKey(it.displayTitle).ifBlank { null } }
    val result = mutableListOf<AnimeDto>()
    for (item in items) {
        val id = item.anilistId
        val titleKey = normalizeHomeTitleKey(item.displayTitle)
        if (id > 0 && !seenIds.add(id)) continue
        if (titleKey.isNotBlank() && !seenTitles.add(titleKey)) continue
        result.add(item)
    }
    return result
}

internal fun isReleasedForMobileHome(
    anime: AnimeDto,
    today: LocalDate = LocalDate.now(),
): Boolean {
    val statusText = "${anime.status.orEmpty()} ${anime.statusLabel.orEmpty()}".uppercase()
    if (statusText.contains("NOT_YET_RELEASED") || statusText.contains("UPCOMING") || statusText.contains("EM BREVE")) {
        return false
    }
    val startYear = anime.startDate?.year
    if (startYear != null && startYear > 0) {
        val month = (anime.startDate.month ?: 1).coerceIn(1, 12)
        val day = (anime.startDate.day ?: 1).coerceIn(1, 28)
        val releaseDate = runCatching { LocalDate.of(startYear, month, day) }.getOrNull()
        if (releaseDate != null && releaseDate.isAfter(today)) return false
    }
    val effectiveYear = anime.year ?: startYear
    if (effectiveYear != null && effectiveYear > today.year) return false
    return true
}

internal fun mergeFeaturedDetails(summary: AnimeDto, detail: AnimeDto): AnimeDto {
    val sArt = summary.artwork
    val dArt = detail.artwork
    val mergedArtwork = AnimeArtwork(
        cover = dArt?.cover ?: sArt?.cover,
        coverSmall = dArt?.coverSmall ?: sArt?.coverSmall,
        coverMedium = dArt?.coverMedium ?: sArt?.coverMedium,
        coverLarge = dArt?.coverLarge ?: sArt?.coverLarge,
        banner = dArt?.banner ?: sArt?.banner,
        poster = dArt?.poster ?: sArt?.poster,
        posterNoLogo = dArt?.posterNoLogo ?: sArt?.posterNoLogo,
        fanart = dArt?.fanart ?: sArt?.fanart,
        fanartNoLogo = dArt?.fanartNoLogo ?: sArt?.fanartNoLogo,
        fanartNoLogo2 = dArt?.fanartNoLogo2 ?: sArt?.fanartNoLogo2,
        logo = dArt?.logo ?: sArt?.logo,
        color = dArt?.color ?: sArt?.color,
    )
    return summary.copy(
        titles = detail.titles ?: summary.titles,
        coverImage = detail.coverImage ?: summary.coverImage,
        bannerImage = detail.bannerImage ?: summary.bannerImage,
        artwork = mergedArtwork,
        logo = detail.logo ?: mergedArtwork.logo ?: summary.logo,
        year = detail.year ?: summary.year,
        format = detail.format ?: summary.format,
        formatLabel = detail.formatLabel ?: summary.formatLabel,
        episodes = detail.episodes ?: summary.episodes,
        genres = detail.genres.ifEmpty { summary.genres },
    )
}

internal fun selectFeaturedHero(
    season: List<AnimeDto>,
    trending: List<AnimeDto>,
    today: LocalDate = LocalDate.now(),
): AnimeDto? = selectFeaturedHeroCandidates(season, trending, today).firstOrNull()

internal fun selectFeaturedHeroCandidates(
    season: List<AnimeDto>,
    trending: List<AnimeDto>,
    today: LocalDate = LocalDate.now(),
    limit: Int = 4,
): List<AnimeDto> {
    val seasonRanks = buildMap {
        season.forEachIndexed { index, item ->
            if (item.anilistId > 0) putIfAbsent(item.anilistId, index)
        }
    }
    val trendingRanks = buildMap {
        trending.forEachIndexed { index, item ->
            if (item.anilistId > 0) putIfAbsent(item.anilistId, index)
        }
    }
    val combined = deduplicateHomeAnimes(season + trending)
    val released = combined.filter { isReleasedForMobileHome(it, today) }
    val pool = released.ifEmpty { combined }
    val japanese = pool.filter { anime ->
        val origin = anime.countryOfOrigin?.trim()?.uppercase()
        origin.isNullOrBlank() || origin == "JP"
    }.ifEmpty { pool }

    val minRecentYear = today.year - 2
    fun isRecent(anime: AnimeDto): Boolean {
        val year = anime.year ?: anime.startDate?.year
        return year == null || year >= minRecentYear
    }

    fun score(anime: AnimeDto): Double {
        var value = 0.0
        val seasonRank = seasonRanks[anime.anilistId]
        val trendingRank = trendingRanks[anime.anilistId]
        if (seasonRank != null) {
            value += 56.0 + (24 - seasonRank).coerceAtLeast(0) * 2.5
        } else if (trendingRank != null) {
            value += 24.0 + (24 - trendingRank).coerceAtLeast(0) * 1.8
        }
        val year = anime.year ?: anime.startDate?.year
        if (year == today.year) value += 14.0
        else if (year != null && year >= today.year - 1) value += 8.0
        if ((anime.format ?: anime.type).equals("TV", ignoreCase = true)) value += 8.0
        if (!anime.cleanHeroArtUrl.isNullOrBlank()) value += 26.0
        else if (!anime.posterUrl.isNullOrBlank()) value += 12.0
        if (!anime.logoUrl.isNullOrBlank()) value += 10.0
        val rating = (anime.score as? JsonPrimitive)?.doubleOrNull ?: 0.0
        if (rating > 0.0) {
            val normalized = if (rating > 10.0) rating / 10.0 else rating
            value += (normalized * 1.6).coerceAtMost(16.0)
        }
        return value
    }

    val tiers = listOf(
        japanese.filter { !it.posterUrl.isNullOrBlank() && isRecent(it) && (it.anilistId in seasonRanks || (it.year ?: it.startDate?.year) == today.year) },
        japanese.filter { !it.posterUrl.isNullOrBlank() && isRecent(it) },
        japanese.filter { !it.posterUrl.isNullOrBlank() },
        japanese,
    )
    return tiers.firstOrNull { it.isNotEmpty() }
        ?.sortedByDescending(::score)
        ?.take(limit)
        .orEmpty()
}

@Composable
private fun AnimePosterRail(title: String, items: List<AnimeDto>, onAnime: (Int) -> Unit, action: String? = null, onAction: (() -> Unit)? = null) {
    Column {
        SectionHeader(title, action, onAction)
        LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(top = 12.dp)) {
            itemsIndexed(items, key = { index, it -> "$title-${it.anilistId}-$index" }, contentType = { _, _ -> "poster-card" }) { _, anime ->
                PosterCard(anime, onClick = { onAnime(anime.anilistId) })
            }
        }
        Spacer(Modifier.height(24.dp))
    }
}

@Composable
fun HomeSkeleton(onProfile: () -> Unit = {}) {
    LazyColumn(contentPadding = PaddingValues(bottom = 86.dp)) {
        item {
            WalunaTopBar(onProfile = onProfile)
            WalunaSkeleton(Modifier.padding(horizontal = 16.dp, vertical = 6.dp).fillMaxWidth().height(340.dp))
            Spacer(Modifier.height(24.dp))
        }
        items(3) { index -> RailSkeleton(listOf("Em alta", "Em exibição", "Fantasia")[index]) }
    }
}
