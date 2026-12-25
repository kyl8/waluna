package dev.kyl8.waluna.mobile.ui.calendar

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.AiringRelease
import dev.kyl8.waluna.mobile.domain.model.AiringSeason
import dev.kyl8.waluna.mobile.domain.model.LibraryAnime
import dev.kyl8.waluna.mobile.domain.model.currentSeasonSelection
import dev.kyl8.waluna.mobile.ui.common.UiState
import dev.kyl8.waluna.mobile.ui.components.MessageState
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import dev.kyl8.waluna.mobile.ui.components.WalunaTopBar
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import kotlinx.coroutines.delay
import org.koin.androidx.compose.koinViewModel
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private enum class CalendarScope(val label: String) {
    ALL("Todos"),
    MY_LIST("Minha lista"),
    WATCHING("Assistindo"),
}

private enum class CalendarTemporal(val label: String) {
    ALL("Todos"),
    UPCOMING("Próximos"),
    AIRED("Anteriores"),
}

private enum class CalendarTab(val label: String) {
    EPISODES("Episódios"),
    RELEASES("Releases"),
}

@Composable
fun CalendarScreen(
    onBack: () -> Unit = {},
    onAnime: (Int) -> Unit,
    onHome: () -> Unit,
    onSearch: () -> Unit,
    onProfile: () -> Unit,
    onSettings: () -> Unit,
    viewModel: CalendarViewModel = koinViewModel(),
    releaseViewModel: ReleaseCalendarViewModel = koinViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val selection by viewModel.selection.collectAsStateWithLifecycle()
    val libraryById by viewModel.libraryById.collectAsStateWithLifecycle()
    var search by remember { mutableStateOf("") }
    var scope by remember { mutableStateOf(CalendarScope.ALL) }
    var temporal by remember { mutableStateOf(CalendarTemporal.ALL) }
    var tab by remember { mutableStateOf(CalendarTab.EPISODES) }
    var nowEpoch by remember { mutableLongStateOf(Instant.now().epochSecond) }

    LaunchedEffect(tab) {
        if (tab == CalendarTab.EPISODES) {
            while (true) {
                delay(60_000)
                nowEpoch = Instant.now().epochSecond
            }
        }
    }

    Column(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        WalunaTopBar(title = "Calendário", onBack = onBack, onProfile = onProfile)
        CalendarTabs(tab) { tab = it }

        if (tab == CalendarTab.RELEASES) {
            ReleaseCalendarContent(onSettings = onSettings, viewModel = releaseViewModel)
        } else {
            val isCurrentSeason = selection == currentSeasonSelection()
            SeasonBar(
                season = selection.season,
                year = selection.year,
                isCurrentSeason = isCurrentSeason,
                onPrevious = viewModel::previous,
                onNext = viewModel::next,
                onToday = viewModel::resetToCurrent,
            )

            CalendarSearch(search) { search = it }

            val allReleases = (state as? UiState.Content)?.value?.data.orEmpty()
            val myListCount = remember(allReleases, libraryById) {
                allReleases.map { it.animeId }.distinct().count { it in libraryById }
            }
            val watchingCount = remember(allReleases, libraryById) {
                allReleases.map { it.animeId }.distinct().count { libraryById[it]?.status == "watching" }
            }

            // Desktop-synced Scope + Temporal filter pills
            Row(
                Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(7.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                CalendarScope.entries.forEach { item ->
                    val count = when (item) {
                        CalendarScope.MY_LIST -> myListCount
                        CalendarScope.WATCHING -> watchingCount
                        CalendarScope.ALL -> 0
                    }
                    FilterPill(
                        label = if (count > 0) "${item.label} $count" else item.label,
                        selected = scope == item,
                    ) { scope = item }
                }
                Box(Modifier.width(1.dp).height(18.dp).background(WalunaColors.Hairline))
                CalendarTemporal.entries.forEach { item ->
                    FilterPill(
                        label = item.label,
                        selected = temporal == item,
                        subtle = true,
                    ) { temporal = item }
                }
            }

            when (val value = state) {
                UiState.Loading -> CalendarSkeleton()
                UiState.Empty -> MessageState("Nenhum episódio nesta temporada.", null) {}
                is UiState.Error -> MessageState("Não foi possível carregar o calendário.", "Tentar novamente", viewModel::load)
                is UiState.Content -> {
                    val filtered = remember(value.value.data, search, scope, temporal, libraryById, nowEpoch) {
                        filterReleases(value.value.data, search, scope, temporal, libraryById, nowEpoch)
                    }
                    CalendarList(filtered, libraryById, nowEpoch, onAnime)
                }
            }
        }
    }
}

@Composable
private fun CalendarTabs(selected: CalendarTab, onSelect: (CalendarTab) -> Unit) {
    Row(
        Modifier
            .padding(horizontal = 16.dp, vertical = 4.dp)
            .fillMaxWidth()
            .height(42.dp)
            .clip(RoundedCornerShape(WalunaShapes.Pill))
            .background(WalunaColors.Surface)
            .padding(3.dp),
    ) {
        CalendarTab.entries.forEach { tab ->
            val active = tab == selected
            Box(
                Modifier
                    .weight(1f)
                    .fillMaxSize()
                    .clip(RoundedCornerShape(WalunaShapes.Pill))
                    .background(if (active) WalunaColors.Accent else Color.Transparent)
                    .walunaPressable(pressedScale = .97f) { onSelect(tab) },
                contentAlignment = Alignment.Center,
            ) {
                Text(tab.label, color = if (active) WalunaColors.Background else WalunaColors.TextMuted, style = WalunaTypography.Meta)
            }
        }
    }
}

@Composable
private fun SeasonBar(
    season: AiringSeason,
    year: Int,
    isCurrentSeason: Boolean,
    onPrevious: () -> Unit,
    onNext: () -> Unit,
    onToday: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            Modifier
                .weight(1f)
                .clip(RoundedCornerShape(14.dp))
                .background(WalunaColors.Surface)
                .padding(horizontal = 4.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier.size(34.dp).clip(CircleShape).walunaPressable(pressedScale = .9f, onClick = onPrevious),
                contentAlignment = Alignment.Center,
            ) {
                WalunaGlyph(WalunaIcon.CHEVRON_LEFT, Modifier.size(16.dp), WalunaColors.TextMuted)
            }
            Text(
                "${seasonLabel(season)} $year",
                color = WalunaColors.Text,
                style = WalunaTypography.CardTitle,
                modifier = Modifier.weight(1f),
                textAlign = androidx.compose.ui.text.style.TextAlign.Center,
            )
            Box(
                Modifier.size(34.dp).clip(CircleShape).walunaPressable(pressedScale = .9f, onClick = onNext),
                contentAlignment = Alignment.Center,
            ) {
                WalunaGlyph(WalunaIcon.CHEVRON_RIGHT, Modifier.size(16.dp), WalunaColors.TextMuted)
            }
        }
        if (!isCurrentSeason) {
            Text(
                "Atual",
                color = WalunaColors.TextSecondary,
                style = WalunaTypography.Meta,
                modifier = Modifier
                    .clip(RoundedCornerShape(12.dp))
                    .background(WalunaColors.Surface)
                    .walunaPressable(pressedScale = .95f, onClick = onToday)
                    .padding(horizontal = 12.dp, vertical = 11.dp),
            )
        }
    }
}

@Composable
private fun CalendarSearch(value: String, onValue: (String) -> Unit) {
    Row(
        Modifier
            .padding(horizontal = 16.dp)
            .fillMaxWidth()
            .height(42.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(WalunaColors.Surface)
            .padding(horizontal = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        WalunaGlyph(WalunaIcon.SEARCH, Modifier.size(15.dp), WalunaColors.TextFaint)
        BasicTextField(
            value = value,
            onValueChange = onValue,
            singleLine = true,
            cursorBrush = SolidColor(WalunaColors.Text),
            textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 13.sp),
            modifier = Modifier.weight(1f),
            decorationBox = { content ->
                Box(contentAlignment = Alignment.CenterStart) {
                    if (value.isBlank()) Text("Buscar episódio na temporada...", color = WalunaColors.TextFaint, style = WalunaTypography.Body)
                    content()
                }
            },
        )
        if (value.isNotEmpty()) {
            Box(
                Modifier.size(26.dp).clip(CircleShape).walunaPressable(pressedScale = .9f) { onValue("") },
                contentAlignment = Alignment.Center,
            ) {
                WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(12.dp), WalunaColors.TextMuted)
            }
        }
    }
}

@Composable
private fun FilterPill(label: String, selected: Boolean, subtle: Boolean = false, onClick: () -> Unit) {
    Text(
        label,
        color = when {
            selected && !subtle -> WalunaColors.Background
            selected && subtle -> WalunaColors.Text
            else -> WalunaColors.TextMuted
        },
        style = WalunaTypography.Meta,
        modifier = Modifier
            .clip(RoundedCornerShape(WalunaShapes.Pill))
            .background(
                when {
                    selected && !subtle -> WalunaColors.Accent
                    selected && subtle -> Color.White.copy(alpha = 0.12f)
                    else -> WalunaColors.Surface
                },
            )
            .walunaPressable(pressedScale = .95f, onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 7.dp),
    )
}

@Composable
private fun CalendarList(
    releases: List<AiringRelease>,
    libraryById: Map<Int, LibraryAnime>,
    nowEpoch: Long,
    onAnime: (Int) -> Unit,
) {
    if (releases.isEmpty()) {
        MessageState("Nenhum lançamento para estes filtros.", null) {}
        return
    }
    val zone = ZoneId.systemDefault()
    val groups = remember(releases) {
        releases.groupBy { Instant.ofEpochSecond(it.airingAt).atZone(zone).toLocalDate() }.toSortedMap()
    }
    LazyColumn(
        Modifier.fillMaxSize(),
        state = rememberLazyListState(),
        contentPadding = PaddingValues(bottom = 32.dp),
    ) {
        groups.forEach { (date, entries) ->
            item(key = "day-$date") {
                Row(
                    Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(dayTitle(date), color = WalunaColors.Text, style = WalunaTypography.Section, modifier = Modifier.weight(1f))
                    Text("${entries.size}", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
                }
            }
            items(entries, key = AiringRelease::id, contentType = { "airing-row" }) { release ->
                AiringRow(release, libraryById[release.animeId], nowEpoch) { onAnime(release.animeId) }
            }
        }
    }
}

@Composable
private fun AiringRow(
    release: AiringRelease,
    libraryEntry: LibraryAnime?,
    nowEpoch: Long,
    onClick: () -> Unit,
) {
    val title = release.displayTitle.ifBlank {
        release.title.portuguese ?: release.title.english ?: release.title.romaji ?: "Sem título"
    }
    val moment = remember(release.airingAt) { Instant.ofEpochSecond(release.airingAt).atZone(ZoneId.systemDefault()) }
    val aired = release.airingAt <= nowEpoch
    val watched = libraryEntry != null && (
        (libraryEntry.episodesWatched ?: 0) >= release.episode ||
            libraryEntry.progress.watchedEpisodes.any { it.toInt() == release.episode }
        )

    Row(
        Modifier
            .padding(horizontal = 16.dp, vertical = 4.dp)
            .fillMaxWidth()
            .height(92.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(WalunaColors.Surface)
            .walunaPressable(pressedScale = .985f, onClick = onClick)
            .padding(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.width(58.dp).height(76.dp).clip(RoundedCornerShape(10.dp))) {
            WalunaImage(
                release.coverImage?.extraLarge ?: release.coverImage?.large ?: release.coverImage?.medium ?: release.bannerImage,
                title,
                Modifier.fillMaxSize(),
            )
            Text(
                "EP ${release.episode}",
                color = Color.White,
                style = WalunaTypography.Micro,
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .padding(4.dp)
                    .clip(RoundedCornerShape(4.dp))
                    .background(Color.Black.copy(alpha = 0.72f))
                    .padding(horizontal = 4.dp, vertical = 1.dp),
            )
        }
        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
            Text(title, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Row(
                Modifier.padding(top = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    countdown(release.airingAt, nowEpoch),
                    color = if (aired) WalunaColors.TextFaint else WalunaColors.TextSecondary,
                    style = WalunaTypography.Micro,
                )
                if (watched) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                        WalunaGlyph(WalunaIcon.CHECK, Modifier.size(10.dp), WalunaColors.Green)
                        Text("Visto", color = WalunaColors.Green, style = WalunaTypography.Micro)
                    }
                } else if (libraryEntry != null) {
                    Text(
                        if (libraryEntry.status == "watching") "Assistindo" else "Na lista",
                        color = WalunaColors.TextMuted,
                        style = WalunaTypography.Micro,
                        modifier = Modifier
                            .clip(RoundedCornerShape(5.dp))
                            .background(Color.White.copy(alpha = 0.06f))
                            .padding(horizontal = 5.dp, vertical = 1.dp),
                    )
                }
            }
        }
        Text(
            TimeFormatter.format(moment),
            color = WalunaColors.TextMuted,
            style = WalunaTypography.Meta,
            modifier = Modifier.padding(end = 4.dp),
        )
    }
}

@Composable
private fun CalendarSkeleton() {
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        repeat(5) { WalunaSkeleton(Modifier.fillMaxWidth().height(92.dp)) }
    }
}

private fun filterReleases(
    releases: List<AiringRelease>,
    search: String,
    scope: CalendarScope,
    temporal: CalendarTemporal,
    libraryById: Map<Int, LibraryAnime>,
    nowEpoch: Long,
): List<AiringRelease> {
    val q = search.trim().lowercase()
    return releases.filter { release ->
        val matchesScope = when (scope) {
            CalendarScope.ALL -> true
            CalendarScope.MY_LIST -> release.animeId in libraryById
            CalendarScope.WATCHING -> libraryById[release.animeId]?.status == "watching"
        }
        val matchesTemporal = when (temporal) {
            CalendarTemporal.ALL -> true
            CalendarTemporal.UPCOMING -> release.airingAt > nowEpoch
            CalendarTemporal.AIRED -> release.airingAt <= nowEpoch
        }
        val matchesQuery = q.isBlank() ||
            release.displayTitle.lowercase().contains(q) ||
            release.title.romaji.orEmpty().lowercase().contains(q) ||
            release.title.english.orEmpty().lowercase().contains(q)
        matchesScope && matchesTemporal && matchesQuery
    }.sortedBy { it.airingAt }
}

private val TimeFormatter = DateTimeFormatter.ofPattern("HH:mm", Locale("pt", "BR"))
private val DayFormatter = DateTimeFormatter.ofPattern("EEEE, d 'de' MMM", Locale("pt", "BR"))

private fun dayTitle(date: LocalDate): String {
    val today = LocalDate.now()
    return when (date) {
        today -> "Hoje"
        today.plusDays(1) -> "Amanhã"
        today.minusDays(1) -> "Ontem"
        else -> DayFormatter.format(date).replaceFirstChar { it.uppercase() }
    }
}

private fun seasonLabel(season: AiringSeason): String = when (season) {
    AiringSeason.WINTER -> "Inverno"
    AiringSeason.SPRING -> "Primavera"
    AiringSeason.SUMMER -> "Verão"
    AiringSeason.FALL -> "Outono"
}

private fun countdown(airingAt: Long, nowEpoch: Long): String {
    val diff = airingAt - nowEpoch
    if (diff <= 0L) return "Já exibido"
    val days = diff / 86_400
    val hours = (diff % 86_400) / 3_600
    val mins = (diff % 3_600) / 60
    return when {
        days > 0 -> "Em ${days}d ${hours}h"
        hours > 0 -> "Em ${hours}h ${mins}m"
        else -> "Em ${mins.coerceAtLeast(1)}m"
    }
}
