package dev.kyl8.waluna.mobile.ui.watch

import android.app.Activity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.PlayerActivity
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.AnimeDetailsBundle
import dev.kyl8.waluna.mobile.domain.model.EpisodeDto
import dev.kyl8.waluna.mobile.domain.model.SourceCandidate
import dev.kyl8.waluna.mobile.domain.model.SourceEpisode
import dev.kyl8.waluna.mobile.domain.model.StreamingSource
import dev.kyl8.waluna.mobile.domain.model.TorrentFileInfo
import dev.kyl8.waluna.mobile.domain.model.TorrentResult
import dev.kyl8.waluna.mobile.player.formatEpisodeNumber
import dev.kyl8.waluna.mobile.player.resolveEpisodeTitle
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaIconButton
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import dev.kyl8.waluna.mobile.ui.components.walunaPressable

@Composable
fun WatchSourceScreen(onBack: () -> Unit, controller: WatchController) {
    val state by controller.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var sourceQuery by remember { mutableStateOf("") }
    var searchVisible by remember { mutableStateOf(false) }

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

    val anime = state.bundle?.anime
    val logoUrl = anime?.logoUrl?.takeIf(String::isNotBlank)
    val filteredSources = remember(state.sources, sourceQuery) {
        val q = sourceQuery.trim().lowercase()
        if (q.isBlank()) state.sources
        else state.sources.filter { it.name.lowercase().contains(q) || it.id.lowercase().contains(q) }
    }

    Column(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        // Desktop-inspired centered anime clearlogo header adapted natively for mobile
        Box(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp, vertical = 8.dp),
        ) {
            WalunaIconButton(
                WalunaIcon.BACK,
                "Voltar",
                onBack,
                size = 44.dp,
            )
            Column(
                Modifier
                    .align(Alignment.Center)
                    .padding(horizontal = 52.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                if (!logoUrl.isNullOrBlank()) {
                    WalunaImage(
                        url = logoUrl,
                        contentDescription = anime.displayTitle,
                        contentScale = ContentScale.Fit,
                        alignment = Alignment.Center,
                        proxyRemote = true,
                        backgroundColor = Color.Transparent,
                        modifier = Modifier
                            .heightIn(max = 46.dp)
                            .widthIn(max = 210.dp),
                    )
                } else {
                    Text(
                        anime?.displayTitle ?: "Escolher reprodução",
                        color = WalunaColors.Text,
                        style = WalunaTypography.Section,
                        textAlign = TextAlign.Center,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Text(
                    "Episódio ${formatEpisodeNumber(state.targetEpisode)}",
                    color = WalunaColors.TextFaint,
                    style = WalunaTypography.Meta,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
            Box(Modifier.align(Alignment.CenterEnd)) {
                WalunaIconButton(
                    WalunaIcon.REFRESH,
                    "Recarregar",
                    onClick = {
                        if (state.mode == WatchMode.TORRENT) controller.retryTorrents()
                        else controller.load()
                    },
                    size = 44.dp,
                )
            }
        }

        // Mobile-native horizontal Source selector bar with actual source favicons + optional search
        if (state.mode == WatchMode.STREAMING && state.sources.isNotEmpty()) {
            Column(Modifier.fillMaxWidth()) {
                if (searchVisible) {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 4.dp)
                            .height(42.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(WalunaColors.Surface)
                            .padding(horizontal = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        WalunaGlyph(WalunaIcon.SEARCH, Modifier.size(14.dp), WalunaColors.TextFaint)
                        BasicTextField(
                            value = sourceQuery,
                            onValueChange = { sourceQuery = it },
                            singleLine = true,
                            cursorBrush = SolidColor(WalunaColors.Text),
                            textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 13.sp),
                            modifier = Modifier.weight(1f),
                            decorationBox = { inner ->
                                Box(contentAlignment = Alignment.CenterStart) {
                                    if (sourceQuery.isBlank()) Text("Buscar source...", color = WalunaColors.TextFaint, style = WalunaTypography.Body)
                                    inner()
                                }
                            },
                        )
                        Box(
                            Modifier.size(28.dp).clip(CircleShape).walunaPressable {
                                sourceQuery = ""
                                searchVisible = false
                            },
                            contentAlignment = Alignment.Center,
                        ) {
                            WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(12.dp), WalunaColors.TextMuted)
                        }
                    }
                }

                Row(
                    Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState())
                        .padding(horizontal = 16.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (state.sources.size >= 5 && !searchVisible) {
                        Box(
                            Modifier
                                .size(38.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(WalunaColors.Surface)
                                .walunaPressable { searchVisible = true },
                            contentAlignment = Alignment.Center,
                        ) {
                            WalunaGlyph(WalunaIcon.SEARCH, Modifier.size(15.dp), WalunaColors.TextMuted)
                        }
                    }
                    filteredSources.forEach { source ->
                        val active = source.id == state.selectedSourceId
                        SourcePillChip(
                            source = source,
                            active = active,
                            enabled = !state.loading && !state.resolving,
                            onClick = { if (!active) controller.selectSource(source.id) },
                        )
                    }
                }
            }
        }

        Box(Modifier.weight(1f).fillMaxWidth().padding(top = 6.dp)) {
            if (state.mode == WatchMode.TORRENT) {
                when {
                    state.loading -> WatchSourceSkeleton()
                    state.torrentFiles.isNotEmpty() -> TorrentFilePicker(state.torrentFiles, controller::selectTorrentFile, controller::cancelTorrentFiles)
                    state.message != null -> Column(Modifier.align(Alignment.Center).padding(30.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(state.message.orEmpty(), color = WalunaColors.TextMuted, style = WalunaTypography.Body, textAlign = TextAlign.Center)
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
                    Text(state.message.orEmpty(), color = WalunaColors.TextMuted, style = WalunaTypography.Body, textAlign = TextAlign.Center)
                    Text("Tentar novamente", color = WalunaColors.Text, style = WalunaTypography.CardTitle, modifier = Modifier.padding(top = 14.dp).clickable(onClick = controller::load).padding(10.dp))
                    if (state.torrentFallbackAvailable) {
                        Text(
                            "Buscar release por torrent",
                            color = WalunaColors.Background,
                            style = WalunaTypography.CardTitle,
                            modifier = Modifier.padding(top = 6.dp).clip(RoundedCornerShape(WalunaShapes.Pill)).background(WalunaColors.Text)
                                .walunaPressable(onClick = controller::useTorrentFallback)
                                .padding(horizontal = 18.dp, vertical = 11.dp),
                        )
                    }
                }
                state.sourceEpisodes.isEmpty() && state.sourceDirectoryStack.isEmpty() -> Text("Nenhum episódio encontrado nesta source.", color = WalunaColors.TextMuted, style = WalunaTypography.Body, modifier = Modifier.align(Alignment.Center))
                else -> LazyColumn(contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    item {
                        Row(
                            Modifier.fillMaxWidth().padding(bottom = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text(
                                state.sourceDirectoryStack.lastOrNull()?.label
                                    ?: if (state.sourceEpisodes.any(SourceEpisode::isDirectoryEntry)) "Pastas" else "Episódios",
                                color = WalunaColors.Text,
                                style = WalunaTypography.Section,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f),
                            )
                            if (state.sourceDirectoryStack.isNotEmpty()) {
                                Text(
                                    "Voltar pasta",
                                    color = WalunaColors.Text,
                                    style = WalunaTypography.Meta,
                                    modifier = Modifier.clip(RoundedCornerShape(WalunaShapes.Pill))
                                        .background(WalunaColors.SurfaceRaised)
                                        .walunaPressable(onClick = controller::closeDirectory)
                                        .padding(horizontal = 12.dp, vertical = 7.dp),
                                )
                            }
                            Text(
                                "Trocar anime",
                                color = WalunaColors.TextMuted,
                                style = WalunaTypography.Meta,
                                modifier = Modifier.clip(RoundedCornerShape(WalunaShapes.Pill))
                                    .background(WalunaColors.Surface)
                                    .walunaPressable(onClick = controller::changeSourceMatch)
                                    .padding(horizontal = 12.dp, vertical = 7.dp),
                            )
                        }
                    }
                    state.message?.let { message ->
                        item(key = "source-message") {
                            Text(
                                message,
                                color = WalunaColors.TextMuted,
                                style = WalunaTypography.Meta,
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 8.dp),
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
            if (state.resolving) Box(Modifier.fillMaxSize().background(WalunaColors.Background.copy(alpha = .72f)), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    CircularProgressIndicator(Modifier.size(26.dp), color = WalunaColors.Text, strokeWidth = 2.dp)
                    Text(if (state.mode == WatchMode.TORRENT) "Preparando torrent…" else "Preparando stream…", color = WalunaColors.TextMuted, style = WalunaTypography.Body, modifier = Modifier.padding(top = 12.dp))
                }
            }
        }
    }
}

@Composable
private fun SourcePillChip(
    source: StreamingSource,
    active: Boolean,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    Row(
        Modifier
            .height(38.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(if (active) WalunaColors.SurfaceRaised else WalunaColors.Surface)
            .walunaPressable(enabled = enabled, onClick = onClick)
            .padding(horizontal = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (!source.iconUrl.isNullOrBlank()) {
            WalunaImage(
                url = source.iconUrl,
                contentDescription = source.name,
                contentScale = ContentScale.Crop,
                backgroundColor = Color.White.copy(alpha = 0.06f),
                modifier = Modifier.size(18.dp).clip(CircleShape),
            )
        } else {
            Box(
                Modifier
                    .size(18.dp)
                    .clip(CircleShape)
                    .background(Color.White.copy(alpha = 0.08f)),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    source.name.take(1).uppercase(),
                    color = WalunaColors.TextMuted,
                    style = WalunaTypography.Micro,
                )
            }
        }
        Text(
            source.name,
            color = if (active) WalunaColors.Text else WalunaColors.TextMuted,
            fontFamily = PublicaSansRound,
            fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
            fontSize = 12.5.sp,
            maxLines = 1,
        )
    }
}

@Composable
private fun WatchSourceSkeleton() {
    Column(Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        WalunaSkeleton(Modifier.width(160.dp).height(22.dp))
        repeat(5) { WalunaSkeleton(Modifier.fillMaxWidth().height(84.dp)) }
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
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 6.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item {
            Text(
                "Correspondências em ${sourceName.ifBlank { "source" }}",
                color = WalunaColors.TextFaint,
                style = WalunaTypography.Meta,
                modifier = Modifier.padding(bottom = 2.dp),
            )
        }
        itemsIndexed(candidates, key = { index, it -> "${it.id}:${it.url}:${it.displayTitle}:$index" }) { _, candidate ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(WalunaColors.Surface)
                    .walunaPressable { onSelect(candidate) }
                    .padding(10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                if (showImages && !candidate.imageUrl.isNullOrBlank()) {
                    WalunaImage(
                        url = candidate.imageUrl,
                        contentDescription = candidate.displayTitle,
                        modifier = Modifier.width(48.dp).height(68.dp).clip(RoundedCornerShape(8.dp)),
                        contentScale = ContentScale.Crop,
                        proxyRemote = true,
                    )
                } else if (candidate.isDirectoryEntry) {
                    Box(
                        Modifier.size(48.dp).clip(RoundedCornerShape(10.dp)).background(WalunaColors.SurfaceRaised),
                        contentAlignment = Alignment.Center,
                    ) {
                        WalunaGlyph(WalunaIcon.FOLDER, Modifier.size(22.dp), WalunaColors.TextMuted)
                    }
                }
                Text(
                    candidate.displayTitle,
                    color = WalunaColors.Text,
                    style = WalunaTypography.CardTitle,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Text(
                    "Escolher",
                    color = WalunaColors.Background,
                    fontFamily = PublicaSansRound,
                    fontWeight = FontWeight.Bold,
                    fontSize = 12.sp,
                    modifier = Modifier
                        .clip(RoundedCornerShape(WalunaShapes.Pill))
                        .background(WalunaColors.Text)
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                )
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
                textAlign = TextAlign.Center,
                modifier = Modifier.weight(1f).clip(RoundedCornerShape(WalunaShapes.Pill)).background(WalunaColors.Text).walunaPressable(enabled = !disabled, onClick = onWatch).padding(vertical = 11.dp),
            )
            Text(
                "Baixar",
                color = WalunaColors.Text,
                style = WalunaTypography.CardTitle,
                textAlign = TextAlign.Center,
                modifier = Modifier.weight(1f).clip(RoundedCornerShape(WalunaShapes.Pill)).background(WalunaColors.SurfaceRaised).walunaPressable(enabled = !disabled, onClick = onDownload).padding(vertical = 11.dp),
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
                Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(WalunaColors.Surface).walunaPressable { onSelect(file) }.padding(14.dp),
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
            .walunaPressable(enabled = !disabled, onClick = onPlay)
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
    val seasonPrefix = episode.season?.takeIf { it > 1 }?.let { "T$it" }
    val metadata: EpisodeDto? = bundle?.episodes
        ?.minByOrNull { kotlin.math.abs(it.number - episode.number) }
        ?.takeIf { kotlin.math.abs(it.number - episode.number) < .25 }
    val realTitle = resolveEpisodeTitle(metadata, episode.number, episode.title)
    val durationLabel = metadata?.runtime?.takeIf { it > 0 }?.let { "${it}m" }
    val primaryTitle = realTitle ?: "Episódio $numberLabel"
    val secondaryLine = if (realTitle != null) {
        listOfNotNull(seasonPrefix, "Episódio $numberLabel", durationLabel).joinToString(" · ")
    } else {
        listOfNotNull(seasonPrefix, durationLabel).joinToString(" · ").ifBlank { null }
    }
    val thumbnailUrl = episode.poster?.takeIf(String::isNotBlank) ?: metadata?.imageUrl
    return SourceEpisodePresentation(
        numberLabel = numberLabel,
        primaryTitle = primaryTitle,
        secondaryLine = secondaryLine,
        thumbnailUrl = thumbnailUrl,
    )
}
