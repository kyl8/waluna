package dev.kyl8.waluna.mobile.ui.home

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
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
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import dev.kyl8.waluna.mobile.ui.profiles.ProfileAvatarView
import org.koin.androidx.compose.koinViewModel
import java.text.Normalizer
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull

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
    val featuredDetails by viewModel.featuredDetails.collectAsStateWithLifecycle()
    val rails by viewModel.rails.collectAsStateWithLifecycle()
    val listState = rememberLazyListState()
    val refreshing = (state as? UiState.Content)?.refreshing == true
    val activeProfileId = LocalActiveProfile.current?.id
    LaunchedEffect(activeProfileId) {
        if (activeProfileId != null && state is UiState.Content) {
            viewModel.refresh()
        }
    }

    Box(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        StatePane(
            state = state,
            onRetry = viewModel::refresh,
            loading = { HomeSkeleton(onProfile = onProfile) },
        ) { feed ->
            val featuredBase = remember(feed.season, feed.trending) {
                selectFeaturedHero(feed.season, feed.trending)
            }
            val featured = remember(featuredBase, featuredDetails, feed.season, feed.trending) {
                val enriched = featuredDetails
                when {
                    featuredBase == null -> enriched
                    enriched == null -> featuredBase
                    enriched.anilistId == featuredBase.anilistId -> mergeFeaturedDetails(featuredBase, enriched)
                    else -> {
                        val matchingBase = (feed.season + feed.trending).firstOrNull { it.anilistId == enriched.anilistId }
                        if (matchingBase != null) mergeFeaturedDetails(matchingBase, enriched) else featuredBase
                    }
                }
            }
            val seasonRail = remember(feed.season, featured) {
                deduplicateHomeAnimes(
                    items = feed.season.filter { isReleasedForMobileHome(it) },
                    excluded = listOfNotNull(featured),
                )
            }
            val restTrending = remember(feed.trending, feed.season, featured, seasonRail) {
                val excluded = listOfNotNull(featured) + seasonRail
                val deduped = deduplicateHomeAnimes(
                    items = feed.trending.filter { isReleasedForMobileHome(it) },
                    excluded = excluded,
                )
                if (deduped.size >= 4) {
                    deduped
                } else {
                    deduplicateHomeAnimes(
                        items = feed.trending.filter { isReleasedForMobileHome(it) },
                        excluded = listOfNotNull(featured),
                    )
                }
            }
            PullToRefreshBox(
                isRefreshing = refreshing,
                onRefresh = viewModel::refresh,
                modifier = Modifier.fillMaxSize(),
            ) {
                LazyColumn(
                    state = listState,
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(bottom = 104.dp),
                ) {
                    if (featured != null) {
                        item(key = "featured-hero") {
                            HomeFeaturedHero(
                                anime = featured,
                                scrollOffsetPx = {
                                    if (listState.firstVisibleItemIndex == 0) listState.firstVisibleItemScrollOffset else 600
                                },
                                onProfile = onProfile,
                                onWatch = { onContinue(featured.anilistId, 1.0) },
                                onDetails = { onAnime(featured.anilistId) },
                            )
                            Spacer(Modifier.height(22.dp))
                        }
                    } else {
                        item(key = "fallback-top") {
                            WalunaTopBar(onProfile = onProfile)
                        }
                    }
                    if (feed.continueWatching.isNotEmpty()) {
                        item(key = "continue-watching") {
                            SectionHeader("Continuar assistindo")
                            LazyRow(
                                contentPadding = PaddingValues(horizontal = 16.dp),
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                                modifier = Modifier.padding(top = 12.dp),
                            ) {
                                items(feed.continueWatching, key = { it.anilistId }) { item ->
                                    ContinueCard(item) {
                                        onContinue(item.anilistId, item.progress.currentEpisode ?: 1.0)
                                    }
                                }
                            }
                            Spacer(Modifier.height(26.dp))
                        }
                    }
                    if (seasonRail.isNotEmpty()) {
                        item(key = "season-rail") { AnimeLandscapeRail("Populares nesta temporada", seasonRail, onAnime) }
                    }
                    if (restTrending.isNotEmpty()) {
                        item(key = "trending-rail") { AnimeLandscapeRail("Em alta", restTrending, onAnime) }
                    }
                    if (feed.airing.isNotEmpty()) {
                        item(key = "airing-section") { UpcomingReleases(feed.airing, onAnime, onCalendar) }
                    }
                    homeRails.forEach { rail ->
                        item(key = "rail-${rail.key}") {
                            DeferredRail(rail, rails[rail.key], onAnime, viewModel::loadRail, viewModel::retryRail)
                        }
                    }
                    item(key = "surprise") { SurpriseSection(rails, onAnime) }
                }
            }
        }
    }
}

private val HeroTopScrim = Brush.verticalGradient(listOf(Color.Black.copy(alpha = .56f), Color.Transparent))
private val HeroBottomScrim = Brush.verticalGradient(
    0.0f to Color.Transparent,
    0.36f to Color.Transparent,
    0.64f to WalunaColors.Background.copy(alpha = .66f),
    0.84f to WalunaColors.Background.copy(alpha = .94f),
    1.0f to WalunaColors.Background,
)

@Composable
private fun HomeFeaturedHero(
    anime: AnimeDto,
    scrollOffsetPx: () -> Int,
    onProfile: () -> Unit,
    onWatch: () -> Unit,
    onDetails: () -> Unit,
) {
    val activeProfile = LocalActiveProfile.current
    val meta = remember(anime.anilistId) {
        listOfNotNull(
            anime.year?.toString(),
            anime.formatLabel ?: anime.format,
            anime.episodes?.let { "$it episódios" },
        ).joinToString("  ·  ")
    }
    Box(
        Modifier
            .fillMaxWidth()
            .height(472.dp)
            .clipToBounds()
            .background(WalunaColors.Surface),
    ) {
        // Mobile hero strictly prefers clean textless art (posterNoLogo -> fanartNoLogo -> banner)
        // so the floating clear logo is never duplicated over a logo-baked poster.
        val hasCleanHeroArt = !anime.cleanHeroArtUrl.isNullOrBlank()
        val heroArtUrl = anime.cleanHeroArtUrl ?: anime.posterUrl
        val isVerticalArt = anime.hasVerticalCleanHeroArt || !hasCleanHeroArt
        WalunaImage(
            url = heroArtUrl,
            contentDescription = anime.displayTitle,
            contentScale = ContentScale.Crop,
            alignment = if (isVerticalArt) Alignment.TopCenter else Alignment.Center,
            proxyRemote = heroArtUrl?.contains("fanart.tv", ignoreCase = true) == true,
            modifier = Modifier
                .fillMaxSize()
                .graphicsLayer {
                    val scroll = scrollOffsetPx().toFloat()
                    translationY = scroll * 0.24f
                    alpha = (1f - (scroll / 900f)).coerceIn(0.45f, 1f)
                },
            backgroundColor = Color.Transparent,
        )
        Box(Modifier.fillMaxWidth().height(120.dp).background(HeroTopScrim))
        Box(Modifier.fillMaxSize().background(HeroBottomScrim))

        // Floating minimal top bar
        Row(
            Modifier
                .fillMaxWidth()
                .statusBarsPadding()
                .height(58.dp)
                .padding(horizontal = WalunaSpacing.Screen),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                "Waluna",
                color = WalunaColors.Text,
                fontFamily = PublicaSansRound,
                fontWeight = FontWeight.ExtraBold,
                fontSize = 21.sp,
                letterSpacing = (-0.4).sp,
            )
            Spacer(Modifier.weight(1f))
            Box(
                Modifier
                    .size(44.dp)
                    .clip(CircleShape)
                    .walunaPressable(pressedScale = .92f, onClick = onProfile),
                contentAlignment = Alignment.Center,
            ) {
                ProfileAvatarView(
                    name = activeProfile?.name ?: "Waluna",
                    avatar = activeProfile?.avatar,
                    accentColor = activeProfile?.accentColor,
                    size = 34.dp,
                )
            }
        }

        // Bottom editorial title + primary actions
        Column(
            Modifier
                .align(Alignment.BottomStart)
                .fillMaxWidth()
                .padding(horizontal = 20.dp, vertical = 18.dp),
        ) {
            val effectiveLogoUrl = anime.logoUrl?.takeIf { it.isNotBlank() && hasCleanHeroArt }
            AnimatedContent(
                targetState = effectiveLogoUrl,
                transitionSpec = { fadeIn(tween(260)) togetherWith fadeOut(tween(180)) },
                label = "hero-logo-title",
            ) { clearLogoUrl ->
                if (!clearLogoUrl.isNullOrBlank()) {
                    WalunaImage(
                        url = clearLogoUrl,
                        contentDescription = anime.displayTitle,
                        contentScale = ContentScale.Fit,
                        alignment = Alignment.BottomStart,
                        proxyRemote = true,
                        backgroundColor = Color.Transparent,
                        modifier = Modifier
                            .heightIn(max = 84.dp)
                            .widthIn(max = 260.dp),
                    )
                } else {
                    Text(
                        anime.displayTitle,
                        color = WalunaColors.Text,
                        fontFamily = PublicaSansRound,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 26.sp,
                        lineHeight = 30.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (meta.isNotBlank()) {
                Text(
                    meta,
                    color = WalunaColors.TextMuted,
                    style = WalunaTypography.Meta,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 8.dp),
                )
            }
            Row(
                Modifier.padding(top = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    Modifier
                        .height(44.dp)
                        .clip(RoundedCornerShape(999.dp))
                        .background(WalunaColors.Text)
                        .walunaPressable(pressedScale = .96f, onClick = onWatch)
                        .padding(horizontal = 22.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    WalunaGlyph(WalunaIcon.PLAY, Modifier.size(14.dp), WalunaColors.Background)
                    Text(
                        "Assistir",
                        color = WalunaColors.Background,
                        fontFamily = PublicaSansRound,
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp,
                    )
                }
                Row(
                    Modifier
                        .height(44.dp)
                        .clip(RoundedCornerShape(999.dp))
                        .background(WalunaColors.SurfaceRaised.copy(alpha = .9f))
                        .border(1.dp, WalunaColors.Border, RoundedCornerShape(999.dp))
                        .walunaPressable(pressedScale = .96f, onClick = onDetails)
                        .padding(horizontal = 20.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "Detalhes",
                        color = WalunaColors.Text,
                        fontFamily = PublicaSansRound,
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp,
                    )
                }
            }
        }
    }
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
    Column(Modifier.padding(bottom = 26.dp)) {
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
                                Text("EP ${release.episode}", color = Color.White, style = WalunaTypography.Meta, modifier = Modifier.padding(8.dp).background(Color.Black.copy(alpha = .68f), RoundedCornerShape(6.dp)).padding(horizontal = 6.dp, vertical = 3.dp))
                            }
                            Text(release.displayTitle, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 6.dp, start = 1.dp, end = 1.dp))
                            Text(airingMoment(release.airingAt), color = WalunaColors.TextMuted, style = WalunaTypography.Meta, maxLines = 1, modifier = Modifier.padding(top = 2.dp, start = 1.dp, end = 1.dp))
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
    state: UiState<List<AnimeDto>>?,
    onAnime: (Int) -> Unit,
    onLoad: (HomeRail) -> Unit,
    onRetry: (HomeRail) -> Unit,
) {
    LaunchedEffect(rail.key) { onLoad(rail) }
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
        Spacer(Modifier.height(26.dp))
    }
}

private val UpcomingScrim = Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = .78f)))
private val SurpriseBg = Brush.verticalGradient(listOf(Color(0xFF15151A), WalunaColors.Background))
private val SequelTitleRegex = Regex("(?i)\\b(season|part|cour)\\s*[2-9]\\b|\\b(II|III|IV|V)\\b")
private val AiringFormatter: DateTimeFormatter = DateTimeFormatter.ofPattern("EEE, HH:mm", java.util.Locale.forLanguageTag("pt-BR"))

@Composable
private fun SurpriseSection(rails: Map<String, UiState<List<AnimeDto>>>, onAnime: (Int) -> Unit) {
    val candidates = remember(rails) {
        rails.values.filterIsInstance<UiState.Content<List<AnimeDto>>>()
            .flatMap { it.value }
            .filter { anime ->
                anime.anilistId > 0 && anime.status?.uppercase()?.contains("FINISHED") == true &&
                    anime.format?.uppercase() == "TV" && (anime.episodes ?: 0) in 8..30 &&
                    !SequelTitleRegex.containsMatchIn(anime.displayTitle)
            }
            .distinctBy(AnimeDto::anilistId)
    }
    Column(
        Modifier.padding(horizontal = 16.dp, vertical = 10.dp).fillMaxWidth()
            .background(SurpriseBg, RoundedCornerShape(20.dp))
            .border(1.dp, WalunaColors.Border.copy(alpha = .55f), RoundedCornerShape(20.dp))
            .padding(horizontal = 20.dp, vertical = 26.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("Não sabe o que assistir?", color = WalunaColors.Text, style = WalunaTypography.Title)
        Text("Escolhemos um anime fechado para você começar agora.", color = WalunaColors.TextMuted, style = WalunaTypography.Body, modifier = Modifier.padding(top = 8.dp))
        Text(
            "Surpreenda-me",
            color = WalunaColors.Background,
            style = WalunaTypography.CardTitle,
            modifier = Modifier.padding(top = 18.dp).clip(RoundedCornerShape(999.dp)).background(WalunaColors.Text)
                .walunaPressable(enabled = candidates.isNotEmpty(), pressedScale = .96f) {
                    val index = (System.nanoTime().ushr(1) % candidates.size).toInt()
                    onAnime(candidates[index].anilistId)
                }.padding(horizontal = 26.dp, vertical = 12.dp),
        )
    }
    Spacer(Modifier.height(20.dp))
}

private fun airingMoment(epochSeconds: Long): String {
    val moment = Instant.ofEpochSecond(epochSeconds).atZone(ZoneId.systemDefault())
    return moment.format(AiringFormatter)
        .replaceFirstChar { it.uppercase() }
}

@Composable
private fun ContinueCard(item: LibraryAnime, onClick: () -> Unit) {
    val ratio = remember(item.progress) {
        val current = item.progress.currentTime ?: 0.0
        val total = item.progress.duration ?: 0.0
        if (total > 0.0) (current / total).toFloat().coerceIn(0.04f, 1f) else 0f
    }
    Column(Modifier.width(156.dp).walunaPressable(onClick = onClick)) {
        Box(
            Modifier.fillMaxWidth().aspectRatio(2f / 3f).clip(RoundedCornerShape(WalunaShapes.Card)),
        ) {
            WalunaImage(item.poster.takeIf(String::isNotBlank) ?: item.banner, item.title, Modifier.fillMaxSize())
            Text(
                "EP ${formatEpisode(item.progress.currentEpisode ?: 1.0)}",
                color = Color.White,
                style = WalunaTypography.Meta,
                modifier = Modifier.padding(8.dp).background(Color.Black.copy(alpha = .72f), RoundedCornerShape(6.dp)).padding(horizontal = 7.dp, vertical = 3.dp),
            )
            if (ratio > 0f) {
                Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(3.dp).background(Color.Black.copy(alpha = .5f))) {
                    Box(Modifier.fillMaxWidth(ratio).height(3.dp).background(WalunaColors.Text))
                }
            }
        }
        Text(item.title, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 8.dp))
    }
}

private fun formatEpisode(value: Double): String = if (value % 1.0 == 0.0) value.toInt().toString() else value.toString()

@Composable
private fun AnimeLandscapeRail(title: String, items: List<AnimeDto>, onAnime: (Int) -> Unit) {
    Column {
        SectionHeader(title)
        LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.padding(top = 12.dp)) {
            itemsIndexed(items, key = { index, it -> "$title-wide-${it.anilistId}-$index" }) { _, anime -> LandscapeCard(anime, onClick = { onAnime(anime.anilistId) }) }
        }
        Spacer(Modifier.height(26.dp))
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
        // Strongly respect backend popularity rank so true seasonal hits lead the hero
        // instead of low-vote shows with an inflated rating.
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
            itemsIndexed(items, key = { index, it -> "$title-${it.anilistId}-$index" }) { _, anime -> PosterCard(anime, onClick = { onAnime(anime.anilistId) }) }
        }
        Spacer(Modifier.height(26.dp))
    }
}

@Composable
fun HomeSkeleton(onProfile: () -> Unit = {}) {
    LazyColumn(contentPadding = PaddingValues(bottom = 96.dp)) {
        item {
            WalunaTopBar(onProfile = onProfile)
            WalunaSkeleton(Modifier.padding(horizontal = 16.dp, vertical = 6.dp).fillMaxWidth().height(320.dp))
            Spacer(Modifier.height(24.dp))
        }
        items(3) { index -> RailSkeleton(listOf("Em alta", "Lançamento", "Recomendados")[index]) }
    }
}
