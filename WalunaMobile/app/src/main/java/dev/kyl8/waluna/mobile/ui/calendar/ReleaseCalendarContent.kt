package dev.kyl8.waluna.mobile.ui.calendar

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.PlayerActivity
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.NekoBtMedia
import dev.kyl8.waluna.mobile.domain.model.ReleaseCalendarFilter
import dev.kyl8.waluna.mobile.domain.model.TorrentFileInfo
import dev.kyl8.waluna.mobile.domain.model.TorrentMetadataValue
import dev.kyl8.waluna.mobile.domain.model.TorrentResult
import dev.kyl8.waluna.mobile.ui.components.MessageState
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import org.koin.androidx.compose.koinViewModel
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private data class ReleaseGroup(
    val key: String,
    val media: NekoBtMedia?,
    val releases: List<TorrentResult>,
) {
    val primary: TorrentResult get() = releases.first()
}

private data class ReleaseFilterOptions(
    val videoTypes: List<TorrentMetadataValue>,
    val codecs: List<TorrentMetadataValue>,
    val audio: List<String>,
    val subtitles: List<String>,
)

@Composable
fun ReleaseCalendarContent(
    onSettings: () -> Unit,
    viewModel: ReleaseCalendarViewModel = koinViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { }
    var filtersOpen by remember { mutableStateOf(false) }
    var alternatives by remember { mutableStateOf<ReleaseGroup?>(null) }
    LaunchedEffect(state.playerRequest) {
        state.playerRequest?.let {
            launcher.launch(PlayerActivity.createIntent(context, it))
            viewModel.playerOpened()
        }
    }

    when {
        state.checkingConfig -> ReleaseSkeleton()
        !state.configured -> MessageState(
            state.error ?: "O calendário de releases usa o nekoBT. Configure o provider e uma API key para ativar.",
            "Abrir configurações",
            onSettings,
        )
        else -> Column(Modifier.fillMaxSize()) {
            ReleaseSearch(
                value = state.query,
                activeFilters = state.filter.activeCount(),
                onValue = viewModel::search,
                onFilters = { filtersOpen = true },
                onRefresh = viewModel::refresh,
            )
            if (state.error != null || state.notice != null) {
                Text(
                    state.error ?: state.notice.orEmpty(),
                    color = if (state.error != null) Color(0xFFFF8A8A) else Color(0xFF65D9AD),
                    style = WalunaTypography.Meta,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 7.dp).walunaPressable { viewModel.clearMessage() },
                )
            }
            when {
                state.loading -> ReleaseSkeleton()
                state.releases.isEmpty() -> MessageState("Nenhum release encontrado.", "Atualizar", viewModel::refresh)
                else -> {
                    val groups = remember(state.releases, state.media) { releaseGroups(state.releases, state.media) }
                    val byDay = remember(groups) { groups.groupBy { releaseDay(it.primary.uploadedAt) }.toSortedMap(compareByDescending { it }) }
                    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 88.dp)) {
                        byDay.forEach { (day, dayGroups) ->
                            item(key = "release-day-$day") {
                                Text(releaseDayTitle(day), color = WalunaColors.Text, style = WalunaTypography.Section, modifier = Modifier.padding(start = 16.dp, top = 14.dp, bottom = 6.dp))
                            }
                            items(dayGroups, key = ReleaseGroup::key, contentType = { "release-card" }) { group ->
                                ReleaseCard(
                                    group = group,
                                    busy = state.busyId == group.primary.key(),
                                    onWatch = { viewModel.watch(group.primary) },
                                    onDownload = { viewModel.download(group.primary) },
                                    onAlternatives = { alternatives = group },
                                )
                            }
                        }
                        if (state.more) {
                            item(key = "release-more") {
                                LaunchedEffect(state.releases.size, state.more) { viewModel.loadMore() }
                                WalunaSkeleton(Modifier.padding(horizontal = 16.dp, vertical = 8.dp).fillMaxWidth().height(116.dp))
                            }
                        }
                    }
                }
            }
        }
    }

    if (filtersOpen) {
        ReleaseFilterDialog(
            current = state.filter,
            options = remember(state.releases) { collectOptions(state.releases) },
            onDismiss = { filtersOpen = false },
            onApply = {
                filtersOpen = false
                viewModel.applyFilter(it)
            },
        )
    }
    alternatives?.let { group ->
        AlternativesDialog(group, { alternatives = null }, viewModel::watch, viewModel::download)
    }
    if (state.pendingTorrent != null && state.pendingFiles.isNotEmpty()) {
        ReleaseFileDialog(state.pendingFiles, viewModel::dismissFiles, viewModel::selectFile)
    }
}

@Composable
private fun ReleaseSearch(
    value: String,
    activeFilters: Int,
    onValue: (String) -> Unit,
    onFilters: () -> Unit,
    onRefresh: () -> Unit,
) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Row(
            Modifier.weight(1f).height(48.dp).background(WalunaColors.Surface, RoundedCornerShape(16.dp))
                .border(1.dp, WalunaColors.Border, RoundedCornerShape(16.dp)),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            WalunaGlyph(WalunaIcon.SEARCH, Modifier.padding(start = 15.dp).size(18.dp), WalunaColors.TextFaint)
            BasicTextField(
                value = value,
                onValueChange = onValue,
                singleLine = true,
                cursorBrush = SolidColor(WalunaColors.Text),
                textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 14.sp),
                modifier = Modifier.weight(1f).padding(horizontal = 11.dp),
                decorationBox = { inner -> Box(contentAlignment = Alignment.CenterStart) { if (value.isBlank()) Text("Buscar releases", color = WalunaColors.TextFaint, style = WalunaTypography.Body); inner() } },
            )
        }
        Box(
            Modifier.padding(start = 8.dp).size(48.dp).background(WalunaColors.Surface, RoundedCornerShape(16.dp)).walunaPressable(onClick = onFilters),
            contentAlignment = Alignment.Center,
        ) {
            WalunaGlyph(WalunaIcon.FILTER, Modifier.size(19.dp), if (activeFilters > 0) WalunaColors.Text else WalunaColors.TextFaint)
            if (activeFilters > 0) Text(activeFilters.toString(), color = WalunaColors.Background, style = WalunaTypography.Meta, modifier = Modifier.align(Alignment.TopEnd).background(WalunaColors.Text, RoundedCornerShape(99.dp)).padding(horizontal = 5.dp))
        }
        Box(Modifier.size(42.dp).walunaPressable(pressedScale = .9f, onClick = onRefresh), contentAlignment = Alignment.Center) {
            WalunaGlyph(WalunaIcon.REFRESH, Modifier.size(18.dp), WalunaColors.TextMuted)
        }
    }
}

@Composable
private fun ReleaseCard(
    group: ReleaseGroup,
    busy: Boolean,
    onWatch: () -> Unit,
    onDownload: () -> Unit,
    onAlternatives: () -> Unit,
) {
    val release = group.primary
    Row(
        Modifier.padding(horizontal = 16.dp, vertical = 6.dp).fillMaxWidth().height(132.dp)
            .clip(RoundedCornerShape(17.dp)).background(WalunaColors.Surface).padding(9.dp),
    ) {
        WalunaImage(group.media?.bannerUrl, group.media?.title ?: release.title, Modifier.width(78.dp).fillMaxSize().clip(RoundedCornerShape(12.dp)), ContentScale.Crop)
        Column(Modifier.weight(1f).padding(start = 12.dp)) {
            Text(group.media?.title?.takeIf(String::isNotBlank) ?: release.title, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(releaseEpisodeLabel(release, group.media), color = WalunaColors.TextMuted, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 4.dp))
            Text(releaseMeta(release), color = WalunaColors.TextFaint, style = WalunaTypography.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 6.dp))
            Row(Modifier.padding(top = 7.dp), horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                ReleaseAction("Assistir", WalunaIcon.PLAY, busy, onWatch)
                ReleaseAction("Baixar", WalunaIcon.DOWNLOAD, busy, onDownload)
                if (group.releases.size > 1) {
                    Text(
                        "+${group.releases.size - 1}",
                        color = WalunaColors.TextMuted,
                        style = WalunaTypography.Meta,
                        modifier = Modifier.background(WalunaColors.SurfaceRaised, RoundedCornerShape(10.dp)).walunaPressable(onClick = onAlternatives).padding(horizontal = 10.dp, vertical = 8.dp),
                    )
                }
            }
        }
        Column(horizontalAlignment = Alignment.End) {
            Text("${release.seeders} seeders", color = Color(0xFF45D8A0), style = WalunaTypography.Meta)
            Text(formatTime(release.uploadedAt), color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 6.dp))
        }
    }
}

@Composable
private fun ReleaseAction(label: String, icon: WalunaIcon, busy: Boolean, onClick: () -> Unit) {
    Row(
        Modifier.height(34.dp).clip(RoundedCornerShape(11.dp)).background(if (label == "Assistir") WalunaColors.Text else WalunaColors.SurfaceRaised)
            .walunaPressable(enabled = !busy, pressedScale = .94f, onClick = onClick).padding(horizontal = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (busy) CircularProgressIndicator(Modifier.size(13.dp), color = if (label == "Assistir") WalunaColors.Background else WalunaColors.Text, strokeWidth = 1.5.dp)
        else WalunaGlyph(icon, Modifier.size(13.dp), if (label == "Assistir") WalunaColors.Background else WalunaColors.TextMuted)
        Text(label, color = if (label == "Assistir") WalunaColors.Background else WalunaColors.TextMuted, style = WalunaTypography.Meta, modifier = Modifier.padding(start = 6.dp))
    }
}

@Composable
private fun ReleaseFilterDialog(
    current: ReleaseCalendarFilter,
    options: ReleaseFilterOptions,
    onDismiss: () -> Unit,
    onApply: (ReleaseCalendarFilter) -> Unit,
) {
    var draft by remember(current) { mutableStateOf(current) }
    Dialog(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().heightIn(max = 520.dp).clip(RoundedCornerShape(24.dp)).background(Color(0xFF0C0C0F)).padding(vertical = 20.dp)) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Filtros de releases", color = WalunaColors.Text, style = WalunaTypography.Title)
                    Text("Valores estruturados retornados pelo nekoBT.", color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 4.dp))
                }
                Box(Modifier.size(36.dp).walunaPressable(onClick = onDismiss), contentAlignment = Alignment.Center) { WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(14.dp), WalunaColors.TextMuted) }
            }
            LazyColumn(Modifier.weight(1f).padding(top = 8.dp)) {
                item { ReleaseChoiceField("Qualidade", options.videoTypes.map { it.id.toString() to it.name }, draft.videoType?.toString()) { draft = draft.copy(videoType = it?.toIntOrNull()) } }
                item { ReleaseChoiceField("Codec", options.codecs.map { it.id.toString() to it.name }, draft.videoCodec?.toString()) { draft = draft.copy(videoCodec = it?.toIntOrNull()) } }
                item { ReleaseChoiceField("Áudio", options.audio.map { it to it.uppercase() }, draft.audioLanguage) { draft = draft.copy(audioLanguage = it) } }
                item { ReleaseChoiceField("Legendas", options.subtitles.map { it to it.uppercase() }, draft.subtitleLanguage) { draft = draft.copy(subtitleLanguage = it) } }
                item { ReleaseChoiceField("Batch", listOf("true" to "Somente batch", "false" to "Sem batch"), draft.batch?.toString()) { draft = draft.copy(batch = it?.toBooleanStrictOrNull()) } }
                item { ReleaseChoiceField("Hardsub", listOf("true" to "Com hardsub", "false" to "Sem hardsub"), draft.hardsub?.toString()) { draft = draft.copy(hardsub = it?.toBooleanStrictOrNull()) } }
            }
            Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 4.dp), horizontalArrangement = Arrangement.End) {
                Text("Limpar", color = WalunaColors.TextMuted, style = WalunaTypography.CardTitle, modifier = Modifier.walunaPressable { draft = ReleaseCalendarFilter() }.padding(12.dp))
                Text("Aplicar", color = WalunaColors.Background, style = WalunaTypography.CardTitle, modifier = Modifier.padding(start = 8.dp).background(WalunaColors.Text, RoundedCornerShape(14.dp)).walunaPressable { onApply(draft) }.padding(horizontal = 20.dp, vertical = 12.dp))
            }
        }
    }
}

@Composable
private fun ReleaseChoiceField(label: String, choices: List<Pair<String, String>>, selected: String?, onSelect: (String?) -> Unit) {
    if (choices.isEmpty() && label !in setOf("Batch", "Hardsub")) return
    Column(Modifier.padding(top = 13.dp)) {
        Text(label, color = WalunaColors.TextMuted, style = WalunaTypography.Meta, modifier = Modifier.padding(horizontal = 20.dp, vertical = 7.dp))
        LazyRow(contentPadding = PaddingValues(horizontal = 20.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            item { ReleaseChoice("Todos", selected == null) { onSelect(null) } }
            items(choices, key = { it.first }) { (value, title) -> ReleaseChoice(title, selected == value) { onSelect(value) } }
        }
    }
}

@Composable
private fun ReleaseChoice(label: String, selected: Boolean, onClick: () -> Unit) {
    Text(label, color = if (selected) WalunaColors.Background else WalunaColors.TextMuted, style = WalunaTypography.Meta, modifier = Modifier.background(if (selected) WalunaColors.Text else WalunaColors.Surface, RoundedCornerShape(99.dp)).walunaPressable(onClick = onClick).padding(horizontal = 13.dp, vertical = 9.dp))
}

@Composable
private fun AlternativesDialog(group: ReleaseGroup, onDismiss: () -> Unit, onWatch: (TorrentResult) -> Unit, onDownload: (TorrentResult) -> Unit) {
    Dialog(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().heightIn(max = 510.dp).clip(RoundedCornerShape(22.dp)).background(Color(0xFF0C0C0F)).padding(18.dp)) {
            Text(group.media?.title ?: "Outros releases", color = WalunaColors.Text, style = WalunaTypography.Title)
            Text("${group.releases.size} versões disponíveis", color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 4.dp, bottom = 10.dp))
            LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(group.releases, key = { it.key() }) { release ->
                    Column(Modifier.fillMaxWidth().background(WalunaColors.Surface, RoundedCornerShape(14.dp)).padding(12.dp)) {
                        Text(release.release.groups.firstOrNull()?.displayName ?: release.release.uploader?.displayName ?: "Release", color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                        Text(releaseMeta(release), color = WalunaColors.TextMuted, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 5.dp))
                        Row(Modifier.padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            ReleaseAction("Assistir", WalunaIcon.PLAY, false) { onDismiss(); onWatch(release) }
                            ReleaseAction("Baixar", WalunaIcon.DOWNLOAD, false) { onDismiss(); onDownload(release) }
                        }
                    }
                }
            }
            Text("Fechar", color = WalunaColors.TextMuted, style = WalunaTypography.CardTitle, modifier = Modifier.align(Alignment.End).walunaPressable(onClick = onDismiss).padding(12.dp))
        }
    }
}

@Composable
private fun ReleaseFileDialog(files: List<TorrentFileInfo>, onDismiss: () -> Unit, onSelect: (TorrentFileInfo) -> Unit) {
    Dialog(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().heightIn(max = 500.dp).clip(RoundedCornerShape(22.dp)).background(Color(0xFF0C0C0F)).padding(18.dp)) {
            Text("Escolha o episódio", color = WalunaColors.Text, style = WalunaTypography.Title)
            Text("Este torrent possui mais de um arquivo de vídeo.", color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 4.dp, bottom = 12.dp))
            LazyColumn(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                items(files, key = TorrentFileInfo::index) { file ->
                    Row(Modifier.fillMaxWidth().background(WalunaColors.Surface, RoundedCornerShape(12.dp)).walunaPressable { onSelect(file) }.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        WalunaGlyph(WalunaIcon.PLAY, Modifier.size(15.dp), WalunaColors.TextMuted)
                        Text(file.name.ifBlank { file.path }, color = WalunaColors.Text, style = WalunaTypography.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 10.dp).weight(1f))
                    }
                }
            }
            Text("Cancelar", color = WalunaColors.TextMuted, style = WalunaTypography.CardTitle, modifier = Modifier.align(Alignment.End).walunaPressable(onClick = onDismiss).padding(12.dp))
        }
    }
}

@Composable
private fun ReleaseSkeleton() {
    Column(Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        WalunaSkeleton(Modifier.fillMaxWidth().height(48.dp))
        repeat(3) { WalunaSkeleton(Modifier.fillMaxWidth().height(132.dp)) }
    }
}

private fun releaseGroups(releases: List<TorrentResult>, media: Map<String, NekoBtMedia>): List<ReleaseGroup> =
    releases.groupBy { release ->
        if (release.mediaId != null && release.mediaEpisodeIds.isNotEmpty()) "${release.mediaId}:${release.mediaEpisodeIds.sorted().joinToString(",")}" else release.key()
    }.map { (key, values) -> ReleaseGroup(key, values.first().mediaId?.let(media::get), values.sortedByDescending { it.uploadedAt ?: 0L }) }
        .sortedByDescending { it.primary.uploadedAt ?: 0L }

private fun collectOptions(releases: List<TorrentResult>) = ReleaseFilterOptions(
    videoTypes = releases.mapNotNull { it.quality.videoType }.distinctBy(TorrentMetadataValue::id).sortedBy(TorrentMetadataValue::name),
    codecs = releases.mapNotNull { it.quality.videoCodec }.distinctBy(TorrentMetadataValue::id).sortedBy(TorrentMetadataValue::name),
    audio = releases.flatMap { it.quality.audioLanguages }.distinct().sorted(),
    subtitles = releases.flatMap { it.quality.subtitleLanguages + it.quality.fansubLanguages }.distinct().sorted(),
)

private fun ReleaseCalendarFilter.activeCount() = listOfNotNull(videoType, videoCodec, audioLanguage, subtitleLanguage, groupId, batch, hardsub).size

private fun releaseEpisodeLabel(release: TorrentResult, media: NekoBtMedia?): String {
    if (release.release.batch == true) return "Batch"
    val episodeIds = release.mediaEpisodeIds.toSet()
    val episodes = media?.episodes.orEmpty().filter { it.id in episodeIds }.mapNotNull { it.episode }
    return when {
        episodes.size == 1 -> "Episódio ${formatEpisode(episodes.first())}"
        episodes.size > 1 -> "Episódios ${formatEpisode(episodes.min())}–${formatEpisode(episodes.max())}"
        else -> "Release"
    }
}

private fun releaseMeta(release: TorrentResult): String = listOfNotNull(
    release.release.groups.firstOrNull()?.displayName ?: release.release.uploader?.displayName,
    release.quality.videoType?.name,
    release.quality.videoCodec?.name,
    release.sizeLabel ?: release.sizeBytes?.let(::formatBytes),
    (release.quality.audioLanguages + release.quality.subtitleLanguages + release.quality.fansubLanguages).distinct().take(3).joinToString("/").takeIf(String::isNotBlank),
).joinToString(" · ")

private fun releaseDay(uploadedAt: Long?): java.time.LocalDate = Instant.ofEpochMilli(normalizeEpoch(uploadedAt)).atZone(ZoneId.systemDefault()).toLocalDate()

private fun releaseDayTitle(day: java.time.LocalDate): String = when (day) {
    java.time.LocalDate.now() -> "Hoje"
    java.time.LocalDate.now().minusDays(1) -> "Ontem"
    else -> day.format(DateTimeFormatter.ofPattern("d 'de' MMMM", Locale.forLanguageTag("pt-BR"))).replaceFirstChar(Char::uppercase)
}

private fun formatTime(value: Long?): String = Instant.ofEpochMilli(normalizeEpoch(value)).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("HH:mm"))

private fun normalizeEpoch(value: Long?): Long {
    val epoch = value ?: System.currentTimeMillis()
    return if (epoch < 10_000_000_000L) epoch * 1_000 else epoch
}

private fun formatBytes(value: Long): String = when {
    value >= 1_073_741_824 -> String.format(Locale.ROOT, "%.1f GB", value / 1_073_741_824.0)
    value >= 1_048_576 -> String.format(Locale.ROOT, "%.0f MB", value / 1_048_576.0)
    else -> String.format(Locale.ROOT, "%.0f KB", value / 1024.0)
}

private fun formatEpisode(value: Double): String = if (value % 1.0 == 0.0) value.toInt().toString() else value.toString()

private fun TorrentResult.key(): String = id ?: magnet
