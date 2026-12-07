package dev.kyl8.waluna.mobile.ui.watch

import android.app.Activity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.PlayerActivity
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.AnimeDetailsBundle
import dev.kyl8.waluna.mobile.domain.model.EpisodeDto
import dev.kyl8.waluna.mobile.domain.model.SourceCandidate
import dev.kyl8.waluna.mobile.domain.model.SourceEpisode
import dev.kyl8.waluna.mobile.domain.model.TorrentFileInfo
import dev.kyl8.waluna.mobile.domain.model.TorrentResult
import dev.kyl8.waluna.mobile.player.formatEpisodeNumber
import dev.kyl8.waluna.mobile.player.resolveEpisodeTitle
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaIconButton
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import dev.kyl8.waluna.mobile.ui.components.walunaPressable

@Composable
fun WatchSourceScreen(onBack: () -> Unit, controller: WatchController) {
    val state by controller.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var sourceMenuExpanded by remember { mutableStateOf(false) }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode == Activity.RESULT_OK && result.data?.getStringExtra(PlayerActivity.EXTRA_RESULT_TYPE) == "episode.select") {
            controller.playIndex(result.data?.getIntExtra(PlayerActivity.EXTRA_RESULT_INDEX, -1) ?: -1)
        }
    }
    LaunchedEffect(state.playerRequest) {
        state.playerRequest?.let { request ->
            launcher.launch(PlayerActivity.createIntent(context, request))
            controller.playerOpened()
        }
    }

    Column(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        Row(Modifier.fillMaxWidth().height(68.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            WalunaIconButton(WalunaIcon.BACK, "Voltar", onBack, 44.dp)
            Column(Modifier.weight(1f).padding(horizontal = 8.dp)) {
                Text("Escolher reprodução", color = WalunaColors.Text, style = WalunaTypography.Section)
                state.bundle?.anime?.displayTitle?.let { Text(it, color = WalunaColors.TextMuted, style = WalunaTypography.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis) }
            }
        }
        if (state.mode == WatchMode.STREAMING && state.sources.isNotEmpty()) {
            val activeSource = state.sources.firstOrNull { it.id == state.selectedSourceId }
                ?: state.sources.first()
            Box(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
                Row(
                    Modifier.fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(WalunaColors.SurfaceRaised)
                        .border(1.dp, WalunaColors.Border, RoundedCornerShape(14.dp))
                        .walunaPressable(enabled = !state.loading) { sourceMenuExpanded = true }
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text("Source", color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
                        Text(
                            activeSource.name,
                            color = WalunaColors.Text,
                            style = WalunaTypography.CardTitle,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(top = 2.dp),
                        )
                    }
                    WalunaGlyph(WalunaIcon.ARROW_DOWN, Modifier.size(15.dp), WalunaColors.TextMuted)
                }
                DropdownMenu(
                    expanded = sourceMenuExpanded,
                    onDismissRequest = { sourceMenuExpanded = false },
                    containerColor = WalunaColors.SurfaceRaised,
                ) {
                    state.sources.forEach { source ->
                        val isCurrent = source.id == activeSource.id
                        DropdownMenuItem(
                            text = {
                                Text(
                                    source.name,
                                    color = if (isCurrent) WalunaColors.Text else WalunaColors.TextMuted,
                                    style = if (isCurrent) WalunaTypography.CardTitle else WalunaTypography.Body,
                                )
                            },
                            onClick = {
                                sourceMenuExpanded = false
                                if (!isCurrent) controller.selectSource(source.id)
                            },
                        )
                    }
                }
            }
        }
        Box(Modifier.weight(1f).fillMaxWidth().padding(top = 12.dp)) {
            if (state.mode == WatchMode.TORRENT) {
                when {
                    state.loading -> WatchSourceSkeleton()
                    state.torrentFiles.isNotEmpty() -> TorrentFilePicker(state.torrentFiles, controller::selectTorrentFile, controller::cancelTorrentFiles)
                    state.message != null -> Column(Modifier.align(Alignment.Center).padding(30.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(state.message.orEmpty(), color = WalunaColors.TextMuted, style = WalunaTypography.Body)
                        Text("Tentar novamente", color = WalunaColors.Text, style = WalunaTypography.CardTitle, modifier = Modifier.padding(top = 14.dp).clickable(onClick = controller::retryTorrents).padding(10.dp))
                    }
                    else -> LazyColumn(contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        state.notice?.let { notice -> item { Text(notice, color = WalunaColors.Green, style = WalunaTypography.Meta, modifier = Modifier.padding(vertical = 6.dp)) } }
                        itemsIndexed(state.torrentResults, key = { index, it -> "${it.provider}:${it.id ?: it.infoHashKey()}:$index" }) { _, torrent ->
                            TorrentResultRow(torrent, state.resolving, { controller.playTorrent(torrent) }, { controller.downloadTorrent(torrent) })
                        }
                    }
                }
            } else when {
                state.loading -> WatchSourceSkeleton()
                state.sourceCandidates.isNotEmpty() -> SourceCandidatePicker(
                    candidates = state.sourceCandidates,
                    sourceName = state.sources.firstOrNull { it.id == state.selectedSourceId }?.name.orEmpty(),
                    showImages = state.sources.firstOrNull { it.id == state.selectedSourceId }?.hasImages != false,
                    onSelect = controller::selectCandidate,
                )
                state.message != null && state.sourceEpisodes.isEmpty() && state.sourceDirectoryStack.isEmpty() -> Column(Modifier.align(Alignment.Center).padding(30.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(state.message.orEmpty(), color = WalunaColors.TextMuted, style = WalunaTypography.Body)
                        Text("Tentar novamente", color = WalunaColors.Text, style = WalunaTypography.CardTitle, modifier = Modifier.padding(top = 14.dp).clickable(onClick = controller::load).padding(10.dp))
                        if (state.torrentFallbackAvailable) {
                            Text(
                                "Buscar release por torrent",
                                color = WalunaColors.Background,
                                style = WalunaTypography.CardTitle,
                                modifier = Modifier.padding(top = 6.dp).background(WalunaColors.Text, RoundedCornerShape(12.dp))
                                    .walunaPressable(onClick = controller::useTorrentFallback)
                                    .padding(horizontal = 18.dp, vertical = 11.dp),
                            )
                        }
                    }
                    state.sourceEpisodes.isEmpty() && state.sourceDirectoryStack.isEmpty() -> Text("Nenhum episódio encontrado nesta source.", color = WalunaColors.TextMuted, style = WalunaTypography.Body, modifier = Modifier.align(Alignment.Center))
                    else -> LazyColumn(contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        item {
                            Column(Modifier.fillMaxWidth().padding(bottom = 6.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    state.sourceDirectoryStack.lastOrNull()?.label
                                        ?: if (state.sourceEpisodes.any(SourceEpisode::isDirectoryEntry)) "Pastas disponíveis" else "Episódios disponíveis",
                                    color = WalunaColors.Text,
                                    style = WalunaTypography.Section,
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    if (state.sourceDirectoryStack.isNotEmpty()) {
                                        Text(
                                            "Voltar pasta",
                                            color = WalunaColors.Text,
                                            style = WalunaTypography.Meta,
                                            modifier = Modifier.clip(RoundedCornerShape(10.dp))
                                                .background(WalunaColors.SurfaceRaised)
                                                .walunaPressable(onClick = controller::closeDirectory)
                                                .padding(horizontal = 12.dp, vertical = 7.dp),
                                        )
                                    }
                                    Text(
                                        "Trocar anime",
                                        color = WalunaColors.TextMuted,
                                        style = WalunaTypography.Meta,
                                        modifier = Modifier.clip(RoundedCornerShape(10.dp))
                                            .background(WalunaColors.Surface)
                                            .border(1.dp, WalunaColors.Border, RoundedCornerShape(10.dp))
                                            .walunaPressable(onClick = controller::changeSourceMatch)
                                            .padding(horizontal = 12.dp, vertical = 7.dp),
                                    )
                                }
                            }
                        }
                        state.message?.let { message ->
                            item(key = "source-message") {
                                Text(
                                    message,
                                    color = WalunaColors.TextMuted,
                                    style = WalunaTypography.Meta,
                                    modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 10.dp),
                                )
                            }
                        }
                        itemsIndexed(state.sourceEpisodes, key = { index, it -> "${it.id}:${it.number}:${it.path.orEmpty()}:$index" }) { _, episode ->
                            val presentation = remember(episode, state.bundle) {
                                buildSourceEpisodePresentation(episode, state.bundle)
                            }
                            SourceEpisodeRow(
                                episode = episode,
                                presentation = presentation,
                                selected = !episode.isDirectoryEntry && kotlin.math.abs(episode.number - state.targetEpisode) < .001,
                                disabled = state.resolving,
                                showImages = state.sources.firstOrNull { it.id == state.selectedSourceId }?.hasImages != false,
                            ) {
                                if (episode.isDirectoryEntry) controller.openDirectory(episode)
                                else controller.play(episode)
                            }
                        }
                    }
            }
            if (state.resolving) Box(Modifier.fillMaxSize().background(WalunaColors.Background.copy(alpha = .62f)), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    CircularProgressIndicator(Modifier.size(26.dp), color = WalunaColors.Text, strokeWidth = 2.dp)
                    Text(if (state.mode == WatchMode.TORRENT) "Preparando torrent…" else "Preparando stream…", color = WalunaColors.TextMuted, style = WalunaTypography.Body, modifier = Modifier.padding(top = 12.dp))
                }
            }
        }
    }
}

@Composable
private fun WatchSourceSkeleton() {
    Column(Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        WalunaSkeleton(Modifier.width(190.dp).height(24.dp))
        repeat(5) { WalunaSkeleton(Modifier.fillMaxWidth().height(94.dp)) }
    }
}

@Composable
private fun SourceCandidatePicker(
    candidates: List<SourceCandidate>,
    sourceName: String,
    showImages: Boolean,
    onSelect: (SourceCandidate) -> Unit,
) {
    LazyColumn(
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp),
        verticalArrangement = Arrangement.spacedBy(9.dp),
    ) {
        item {
            Column(Modifier.fillMaxWidth().padding(bottom = 8.dp)) {
                Text("Qual é o anime correto?", color = WalunaColors.Text, style = WalunaTypography.Section)
                Text(
                    "Escolha uma vez para associar este anime ao ${sourceName.ifBlank { "servidor de vídeo" }}.",
                    color = WalunaColors.TextMuted,
                    style = WalunaTypography.Meta,
                    modifier = Modifier.padding(top = 5.dp),
                )
            }
        }
        itemsIndexed(candidates, key = { index, it -> "${it.id}:${it.url}:${it.displayTitle}:$index" }) { _, candidate ->
            Row(
                Modifier.fillMaxWidth().height(94.dp).clip(RoundedCornerShape(15.dp))
                    .background(WalunaColors.Surface)
                    .walunaPressable(pressedScale = .992f) { onSelect(candidate) }
                    .padding(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (showImages && !candidate.imageUrl.isNullOrBlank()) {
                    WalunaImage(
                        candidate.imageUrl,
                        candidate.displayTitle,
                        Modifier.width(70.dp).fillMaxSize().clip(RoundedCornerShape(10.dp)),
                        ContentScale.Crop,
                        proxyRemote = true,
                    )
                } else if (candidate.isDirectoryEntry) {
                    Box(Modifier.size(54.dp), contentAlignment = Alignment.Center) {
                        WalunaGlyph(WalunaIcon.FOLDER, Modifier.size(28.dp), WalunaColors.TextMuted)
                    }
                }
                Column(Modifier.weight(1f).padding(horizontal = 13.dp)) {
                    Text(candidate.displayTitle, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(if (candidate.isDirectoryEntry) "Selecionar pasta do anime" else "Selecionar correspondência", color = WalunaColors.TextMuted, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 6.dp))
                }
                WalunaGlyph(WalunaIcon.CHEVRON_RIGHT, Modifier.size(16.dp), WalunaColors.TextFaint)
            }
        }
    }
}

@Composable
private fun TorrentResultRow(result: TorrentResult, disabled: Boolean, onWatch: () -> Unit, onDownload: () -> Unit) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(WalunaColors.Surface).padding(14.dp)) {
        Text(result.title, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 2, overflow = TextOverflow.Ellipsis)
        val group = result.release.groups.firstOrNull()?.let { it.displayName ?: it.name ?: it.tag }
            ?: result.release.uploader?.let { it.displayName ?: it.username }
        val quality = listOfNotNull(group, result.quality.videoType?.name, result.quality.videoCodec?.name).joinToString(" · ")
        if (quality.isNotBlank()) Text(quality, color = WalunaColors.TextMuted, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 8.dp))
        Row(Modifier.fillMaxWidth().padding(top = 9.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(result.sizeLabel ?: formatBytes(result.sizeBytes), color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
            Spacer(Modifier.weight(1f))
            Text("${result.seeders} seeders", color = WalunaColors.Green, style = WalunaTypography.Meta)
        }
        Row(Modifier.fillMaxWidth().padding(top = 13.dp), horizontalArrangement = Arrangement.spacedBy(9.dp)) {
            Text(
                "Assistir",
                color = WalunaColors.Background,
                style = WalunaTypography.CardTitle,
                textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                modifier = Modifier.weight(1f).background(WalunaColors.Text, RoundedCornerShape(12.dp)).clickable(enabled = !disabled, onClick = onWatch).padding(vertical = 11.dp),
            )
            Text(
                "Baixar",
                color = WalunaColors.Text,
                style = WalunaTypography.CardTitle,
                textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                modifier = Modifier.weight(1f).background(WalunaColors.SurfaceRaised, RoundedCornerShape(12.dp)).clickable(enabled = !disabled, onClick = onDownload).padding(vertical = 11.dp),
            )
        }
    }
}

@Composable
private fun TorrentFilePicker(files: List<TorrentFileInfo>, onSelect: (TorrentFileInfo) -> Unit, onBack: () -> Unit) {
    LazyColumn(contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            Row(Modifier.fillMaxWidth().padding(bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Escolha o arquivo", color = WalunaColors.Text, style = WalunaTypography.Section, modifier = Modifier.weight(1f))
                Text("Voltar", color = WalunaColors.TextMuted, style = WalunaTypography.Meta, modifier = Modifier.clickable(onClick = onBack).padding(8.dp))
            }
        }
        items(files, key = TorrentFileInfo::index) { file ->
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(WalunaColors.Surface).clickable { onSelect(file) }.padding(14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text(file.name, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(formatBytes(file.size), color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 5.dp))
                }
                WalunaIconButton(WalunaIcon.PLAY, "Assistir", { onSelect(file) }, 38.dp)
            }
        }
    }
}

private fun TorrentResult.infoHashKey(): String = magnet.substringAfter("btih:", title).substringBefore('&').take(48)
private fun formatBytes(bytes: Long?): String = when {
    bytes == null || bytes <= 0 -> "Tamanho indisponível"
    bytes >= 1_073_741_824 -> "%.1f GB".format(java.util.Locale.ROOT, bytes / 1_073_741_824.0)
    else -> "%.0f MB".format(java.util.Locale.ROOT, bytes / 1_048_576.0)
}

private data class SourceEpisodePresentation(
    val numberLabel: String,
    val primaryTitle: String,
    val secondaryLine: String?,
    val thumbnailUrl: String?,
)

@Composable
private fun SourceEpisodeRow(
    episode: SourceEpisode,
    presentation: SourceEpisodePresentation,
    selected: Boolean,
    disabled: Boolean,
    showImages: Boolean,
    onPlay: () -> Unit,
) {
    val thumb = presentation.thumbnailUrl?.takeIf { showImages }
    Row(
        Modifier.fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(if (selected) WalunaColors.SurfaceRaised else WalunaColors.Surface)
            .then(if (selected) Modifier.border(1.dp, WalunaColors.Text.copy(alpha = .24f), RoundedCornerShape(14.dp)) else Modifier)
            .walunaPressable(enabled = !disabled, pressedScale = .99f, onClick = onPlay)
            .padding(horizontal = 10.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (episode.isDirectoryEntry) {
            Box(
                Modifier.size(46.dp).clip(RoundedCornerShape(11.dp)).background(WalunaColors.SurfaceRaised),
                contentAlignment = Alignment.Center,
            ) {
                WalunaGlyph(WalunaIcon.FOLDER, Modifier.size(22.dp), WalunaColors.TextMuted)
            }
        } else if (!thumb.isNullOrBlank()) {
            Box(Modifier.width(104.dp).height(62.dp).clip(RoundedCornerShape(9.dp)).background(WalunaColors.SurfacePressed)) {
                WalunaImage(thumb, presentation.primaryTitle, Modifier.fillMaxSize(), ContentScale.Crop)
                Text(
                    "EP ${presentation.numberLabel}",
                    color = WalunaColors.Text,
                    style = WalunaTypography.Meta,
                    modifier = Modifier.align(Alignment.TopStart).padding(5.dp)
                        .background(WalunaColors.Background.copy(alpha = .82f), RoundedCornerShape(6.dp))
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                )
            }
        } else {
            Box(
                Modifier.size(44.dp).clip(RoundedCornerShape(11.dp))
                    .background(if (selected) WalunaColors.Text else WalunaColors.SurfaceRaised),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    presentation.numberLabel.padStart(2, '0'),
                    color = if (selected) WalunaColors.Background else WalunaColors.Text,
                    style = WalunaTypography.CardTitle,
                )
            }
        }
        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
            Text(
                presentation.primaryTitle,
                color = WalunaColors.Text,
                style = WalunaTypography.CardTitle,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            if (!presentation.secondaryLine.isNullOrBlank()) {
                Text(
                    presentation.secondaryLine,
                    color = WalunaColors.TextMuted,
                    style = WalunaTypography.Meta,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
        }
        WalunaGlyph(
            if (episode.isDirectoryEntry) WalunaIcon.CHEVRON_RIGHT else WalunaIcon.PLAY,
            Modifier.padding(end = 4.dp).size(14.dp),
            if (selected) WalunaColors.Text else WalunaColors.TextFaint,
        )
    }
}

private fun buildSourceEpisodePresentation(
    episode: SourceEpisode,
    bundle: AnimeDetailsBundle?,
): SourceEpisodePresentation {
    if (episode.isDirectoryEntry) {
        return SourceEpisodePresentation(
            numberLabel = "",
            primaryTitle = episode.title.ifBlank { "Pasta" },
            secondaryLine = "Pasta · abrir conteúdo",
            thumbnailUrl = null,
        )
    }
    val numberLabel = formatEpisodeNumber(episode.number)
    val metadata: EpisodeDto? = bundle?.episodes
        ?.minByOrNull { kotlin.math.abs(it.number - episode.number) }
        ?.takeIf { kotlin.math.abs(it.number - episode.number) < .25 }
    val realTitle = resolveEpisodeTitle(metadata, episode.number, episode.title)
    val durationLabel = metadata?.runtime?.takeIf { it > 0 }?.let { "${it}m" }
    val primaryTitle = realTitle ?: "Episódio $numberLabel"
    val secondaryLine = if (realTitle != null) {
        listOfNotNull("Episódio $numberLabel", durationLabel).joinToString(" · ")
    } else {
        durationLabel
    }
    val thumbnailUrl = episode.poster?.takeIf(String::isNotBlank) ?: metadata?.imageUrl
    return SourceEpisodePresentation(
        numberLabel = numberLabel,
        primaryTitle = primaryTitle,
        secondaryLine = secondaryLine,
        thumbnailUrl = thumbnailUrl,
    )
}
