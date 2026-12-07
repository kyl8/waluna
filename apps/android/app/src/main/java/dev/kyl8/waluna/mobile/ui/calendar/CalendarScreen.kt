package dev.kyl8.waluna.mobile.ui.calendar

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.AiringRelease
import dev.kyl8.waluna.mobile.domain.model.AiringSeason
import dev.kyl8.waluna.mobile.ui.common.UiState
import dev.kyl8.waluna.mobile.ui.components.MessageState
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import dev.kyl8.waluna.mobile.ui.components.WalunaTopBar
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.coroutines.delay
import org.koin.androidx.compose.koinViewModel

private enum class CalendarFilter(val label: String) {
    ALL("Todos"), TODAY("Hoje"), WEEK("Próximos 7 dias"), AIRED("Já lançados"),
}

private enum class CalendarTab(val label: String) { RELEASES("Releases"), EPISODES("Episódios") }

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
    var search by remember { mutableStateOf("") }
    var filter by remember { mutableStateOf(CalendarFilter.ALL) }
    var tab by remember { mutableStateOf(CalendarTab.RELEASES) }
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
            SeasonNavigation(
                season = selection.season,
                year = selection.year,
                onPrevious = viewModel::previous,
                onNext = viewModel::next,
                onSeason = viewModel::select,
            )
            CalendarSearch(search) { search = it }
            FilterRow(filter) { filter = it }
            when (val value = state) {
                UiState.Loading -> CalendarSkeleton()
                UiState.Empty -> MessageState("Nenhum lançamento", null) {}
                is UiState.Error -> MessageState("Não foi possível carregar o calendário.", "Tentar novamente", viewModel::load)
                is UiState.Content -> {
                    val filtered = remember(value.value.data, search, filter, nowEpoch) {
                        filterReleases(value.value.data, search, filter, nowEpoch)
                    }
                    CalendarList(filtered, nowEpoch, onAnime)
                }
            }
        }
    }
}

@Composable
private fun CalendarTabs(selected: CalendarTab, onSelect: (CalendarTab) -> Unit) {
    Row(
        Modifier.padding(horizontal = 16.dp, vertical = 4.dp).fillMaxWidth().height(46.dp)
            .background(WalunaColors.Surface, RoundedCornerShape(23.dp)).padding(3.dp),
    ) {
        CalendarTab.entries.forEach { tab ->
            val active = tab == selected
            Box(
                Modifier.weight(1f).fillMaxSize().clip(RoundedCornerShape(20.dp))
                    .background(if (active) WalunaColors.Text else Color.Transparent)
                    .clickable { onSelect(tab) },
                contentAlignment = Alignment.Center,
            ) {
                Text(tab.label, color = if (active) WalunaColors.Background else WalunaColors.TextMuted, style = WalunaTypography.CardTitle)
            }
        }
    }
}

@Composable
private fun SeasonNavigation(
    season: AiringSeason,
    year: Int,
    onPrevious: () -> Unit,
    onNext: () -> Unit,
    onSeason: (AiringSeason) -> Unit,
) {
    Column(Modifier.padding(bottom = 12.dp)) {
        Row(Modifier.fillMaxWidth().height(48.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(40.dp).clickable(onClick = onPrevious), contentAlignment = Alignment.Center) {
                WalunaGlyph(WalunaIcon.CHEVRON_LEFT, Modifier.size(18.dp), WalunaColors.TextMuted)
            }
            Text("Calendário AniList", color = WalunaColors.TextMuted, style = WalunaTypography.CardTitle, modifier = Modifier.weight(1f), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
            Box(Modifier.size(40.dp).clickable(onClick = onNext), contentAlignment = Alignment.Center) {
                WalunaGlyph(WalunaIcon.CHEVRON_RIGHT, Modifier.size(18.dp), WalunaColors.TextMuted)
            }
        }
        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            AiringSeason.entries.forEach { item ->
                val selected = item == season
                Column(
                    Modifier.width(104.dp).clip(RoundedCornerShape(16.dp))
                        .background(if (selected) WalunaColors.Text else WalunaColors.Surface)
                        .then(if (selected) Modifier else Modifier.border(1.dp, WalunaColors.Border, RoundedCornerShape(16.dp)))
                        .clickable { onSeason(item) }.padding(horizontal = 14.dp, vertical = 12.dp),
                ) {
                    Text(seasonLabel(item), color = if (selected) Color.Black else WalunaColors.TextMuted, style = WalunaTypography.CardTitle)
                    Text(year.toString(), color = if (selected) Color.Black.copy(alpha = .64f) else WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 4.dp))
                }
            }
        }
    }
}

@Composable
private fun CalendarSearch(value: String, onValue: (String) -> Unit) {
    Row(
        Modifier.padding(horizontal = 16.dp).fillMaxWidth().height(48.dp)
            .background(WalunaColors.Surface, RoundedCornerShape(16.dp))
            .border(1.dp, WalunaColors.Border, RoundedCornerShape(16.dp)),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        WalunaGlyph(WalunaIcon.SEARCH, Modifier.padding(start = 16.dp).size(19.dp), WalunaColors.TextFaint)
        BasicTextField(
            value = value,
            onValueChange = onValue,
            singleLine = true,
            cursorBrush = SolidColor(WalunaColors.Text),
            textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 14.sp),
            modifier = Modifier.weight(1f).padding(horizontal = 12.dp),
            decorationBox = { content -> Box(contentAlignment = Alignment.CenterStart) { if (value.isBlank()) Text("Buscar lançamento", color = WalunaColors.TextFaint, style = WalunaTypography.Body); content() } },
        )
    }
}

@Composable
private fun FilterRow(selected: CalendarFilter, onSelect: (CalendarFilter) -> Unit) {
    Row(
        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        CalendarFilter.entries.forEach { filter ->
            val active = filter == selected
            Text(
                filter.label,
                color = if (active) Color.Black else WalunaColors.TextMuted,
                style = WalunaTypography.CardTitle,
                modifier = Modifier.height(40.dp).clip(RoundedCornerShape(999.dp))
                    .background(if (active) WalunaColors.Text else Color.Transparent)
                    .then(if (active) Modifier else Modifier.border(1.dp, WalunaColors.Border, RoundedCornerShape(999.dp)))
                    .clickable { onSelect(filter) }.padding(horizontal = 16.dp, vertical = 12.dp),
            )
        }
    }
}

@Composable
private fun CalendarList(releases: List<AiringRelease>, nowEpoch: Long, onAnime: (Int) -> Unit) {
    if (releases.isEmpty()) {
        MessageState("Nenhum lançamento. Ajuste a busca, filtro ou season.", null) {}
        return
    }
    val zone = ZoneId.systemDefault()
    val groups = releases.groupBy { Instant.ofEpochSecond(it.airingAt).atZone(zone).toLocalDate() }.toSortedMap()
    LazyColumn(Modifier.fillMaxSize(), state = rememberLazyListState(), contentPadding = PaddingValues(bottom = 88.dp)) {
        groups.forEach { (date, entries) ->
            item(key = "day-$date") {
                Text(dayTitle(date), color = WalunaColors.Text, style = WalunaTypography.Section, modifier = Modifier.padding(start = 16.dp, top = 10.dp, bottom = 7.dp))
            }
            items(entries, key = AiringRelease::id) { release -> AiringRow(release, nowEpoch) { onAnime(release.animeId) } }
        }
    }
}

@Composable
private fun AiringRow(release: AiringRelease, nowEpoch: Long, onClick: () -> Unit) {
    val title = release.displayTitle.ifBlank { release.title.portuguese ?: release.title.english ?: release.title.romaji ?: "Sem título" }
    val moment = Instant.ofEpochSecond(release.airingAt).atZone(ZoneId.systemDefault())
    Row(
        Modifier.padding(horizontal = 16.dp, vertical = 4.dp).fillMaxWidth().height(98.dp)
            .clip(RoundedCornerShape(16.dp)).background(WalunaColors.Surface.copy(alpha = .82f)).clickable(onClick = onClick).padding(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.width(64.dp).height(86.dp).clip(RoundedCornerShape(12.dp))) {
            WalunaImage(release.coverImage?.extraLarge ?: release.coverImage?.large ?: release.coverImage?.medium ?: release.bannerImage, title, Modifier.fillMaxSize())
            Text("EP ${release.episode}", color = Color.White, style = WalunaTypography.Meta, modifier = Modifier.align(Alignment.BottomStart).padding(6.dp).background(Color.Black.copy(alpha = .66f), RoundedCornerShape(5.dp)).padding(horizontal = 5.dp, vertical = 2.dp))
        }
        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
            Text(title, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(countdown(release.airingAt, nowEpoch), color = WalunaColors.Cyan, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 6.dp))
            val meta = listOfNotNull(release.format, release.genres.take(2).joinToString(" · ").takeIf(String::isNotBlank)).joinToString(" · ")
            if (meta.isNotBlank()) Text(meta, color = WalunaColors.TextFaint, style = WalunaTypography.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
        }
        Text(moment.format(DateTimeFormatter.ofPattern("HH:mm")), color = WalunaColors.TextMuted, style = WalunaTypography.CardTitle, modifier = Modifier.padding(end = 8.dp))
    }
}

@Composable
private fun CalendarSkeleton() {
    Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        repeat(3) { WalunaSkeleton(Modifier.fillMaxWidth().height(98.dp)) }
    }
}

private fun filterReleases(items: List<AiringRelease>, search: String, filter: CalendarFilter, now: Long): List<AiringRelease> {
    val zone = ZoneId.systemDefault()
    val today = Instant.ofEpochSecond(now).atZone(zone).toLocalDate()
    val query = search.trim().lowercase(Locale.getDefault())
    return items.asSequence().filter { release ->
        query.isBlank() || release.displayTitle.lowercase(Locale.getDefault()).contains(query) ||
            listOfNotNull(release.title.portuguese, release.title.english, release.title.romaji, release.title.native).any { it.lowercase(Locale.getDefault()).contains(query) }
    }.filter { release ->
        val day = Instant.ofEpochSecond(release.airingAt).atZone(zone).toLocalDate()
        when (filter) {
            CalendarFilter.ALL -> true
            CalendarFilter.TODAY -> day == today
            CalendarFilter.WEEK -> !day.isBefore(today) && !day.isAfter(today.plusDays(7))
            CalendarFilter.AIRED -> release.airingAt <= now
        }
    }.sortedBy(AiringRelease::airingAt).toList()
}

private fun countdown(epochSeconds: Long, now: Long): String {
    val delta = epochSeconds - now
    return when {
        delta > 172_800 -> "em ${delta / 86_400} dias"
        delta > 86_400 -> "amanhã"
        delta > 3_600 -> "em ${delta / 3_600}h"
        delta > 60 -> "em ${delta / 60} min"
        delta >= -60 -> "agora"
        delta > -3_600 -> "lançado há ${-delta / 60} min"
        else -> "já lançado"
    }
}

private fun dayTitle(date: LocalDate): String {
    val today = LocalDate.now()
    if (date == today) return "Hoje"
    if (date == today.plusDays(1)) return "Amanhã"
    return date.format(DateTimeFormatter.ofPattern("EEEE, d MMM", Locale.forLanguageTag("pt-BR"))).replaceFirstChar { it.uppercase() }
}

private fun seasonLabel(season: AiringSeason) = when (season) {
    AiringSeason.WINTER -> "Inverno"
    AiringSeason.SPRING -> "Primavera"
    AiringSeason.SUMMER -> "Verão"
    AiringSeason.FALL -> "Outono"
}
