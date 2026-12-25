package dev.kyl8.waluna.mobile.ui.downloads

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.PlayerActivity
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.SeedTorrentDto
import dev.kyl8.waluna.mobile.domain.model.TorrentFileInfo
import dev.kyl8.waluna.mobile.ui.components.MessageState
import dev.kyl8.waluna.mobile.ui.components.WalunaBottomSheet
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaIconButton
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import dev.kyl8.waluna.mobile.ui.components.WalunaPrimaryPill
import dev.kyl8.waluna.mobile.ui.components.WalunaSecondaryPill
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import dev.kyl8.waluna.mobile.ui.components.WalunaSubHeader
import dev.kyl8.waluna.mobile.ui.components.WalunaSwitch
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import org.koin.androidx.compose.koinViewModel
import java.util.Locale

private data class PendingRemoveAction(val torrent: SeedTorrentDto, val trash: Boolean)

@Composable
@OptIn(ExperimentalMaterial3Api::class)
fun DownloadsScreen(onBack: () -> Unit, viewModel: DownloadsViewModel = koinViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var showAddMagnet by remember { mutableStateOf(false) }
    var pendingSeedConfirm by remember { mutableStateOf<PendingRemoveAction?>(null) }

    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { }
    LaunchedEffect(state.playerRequest) {
        state.playerRequest?.let { request ->
            launcher.launch(PlayerActivity.createIntent(context, request))
            viewModel.playerOpened()
        }
    }

    val totalDownMbps = state.items.sumOf { it.downloadSpeedMbps }
    val totalUpMbps = state.items.sumOf { it.uploadSpeedMbps }
    val seedingCount = state.items.count { it.isSeeding }

    Column(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        WalunaSubHeader(
            title = "Torrents",
            subtitle = if (state.items.isNotEmpty()) {
                "↓ ${formatMbps(totalDownMbps)} · ↑ ${formatMbps(totalUpMbps)}" + if (seedingCount > 0) " · $seedingCount seedando" else ""
            } else null,
            onBack = onBack,
            trailing = {
                WalunaIconButton(WalunaIcon.PLUS, "Adicionar magnet", { showAddMagnet = true }, size = 40.dp)
                WalunaIconButton(WalunaIcon.REFRESH, "Atualizar", { viewModel.refresh(false) }, size = 40.dp)
            },
        )

        state.error?.takeIf { state.items.isNotEmpty() }?.let { errorMessage ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 6.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(WalunaColors.Red.copy(alpha = .12f))
                    .walunaPressable(onClick = viewModel::dismissError)
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(errorMessage, color = WalunaColors.Text, style = WalunaTypography.Meta, modifier = Modifier.weight(1f))
                Text("Fechar", color = WalunaColors.TextMuted, style = WalunaTypography.Meta, modifier = Modifier.padding(start = 10.dp))
            }
        }

        when {
            state.loading && state.items.isEmpty() -> DownloadListSkeleton()
            state.items.isEmpty() -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                MessageState(
                    message = state.error ?: "Nenhum torrent ativo.",
                    action = "Adicionar magnet",
                    onAction = { showAddMagnet = true },
                )
            }
            else -> PullToRefreshBox(
                isRefreshing = state.loading,
                onRefresh = { viewModel.refresh(silent = false) },
                modifier = Modifier.fillMaxSize(),
            ) {
                LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    items(state.items, key = { it.downloadId }) { torrent ->
                        TorrentCard(
                            torrent = torrent,
                            busy = state.busyDownloadId == torrent.downloadId,
                            anyBusy = state.busyDownloadId != null,
                            onWatch = { viewModel.open(torrent) },
                            onPeers = { viewModel.openPeers(torrent) },
                            onTogglePause = {
                                if (isPausedStatus(torrent.state)) viewModel.resume(torrent.downloadId)
                                else viewModel.pause(torrent.downloadId)
                            },
                            onRequestStop = { trash ->
                                if (torrent.isSeeding || (torrent.finished && torrent.ratio < 2.0)) {
                                    pendingSeedConfirm = PendingRemoveAction(torrent, trash)
                                } else {
                                    viewModel.stop(torrent.downloadId, trash)
                                }
                            },
                        )
                    }
                    item { Spacer(Modifier.height(24.dp)) }
                }
            }
        }
    }

    if (showAddMagnet) {
        AddMagnetSheet(
            busy = state.addingMagnet,
            onDismiss = { if (!state.addingMagnet) showAddMagnet = false },
            onAdd = { magnet, selectFiles ->
                viewModel.addMagnet(magnet, selectFiles) { showAddMagnet = false }
            },
        )
    }

    state.peersSheet?.let { peers ->
        PeersBottomSheet(
            state = peers,
            onDismiss = viewModel::dismissPeers,
        )
    }

    val pending = state.pendingDownload
    if (pending != null && state.files.isNotEmpty()) {
        DownloadFileSheet(pending, state.files, viewModel::dismissFiles) { viewModel.selectFile(pending, it) }
    }

    pendingSeedConfirm?.let { action ->
        SeedingConfirmSheet(
            torrent = action.torrent,
            trash = action.trash,
            onDismiss = { pendingSeedConfirm = null },
            onConfirm = {
                val target = action
                pendingSeedConfirm = null
                viewModel.stop(target.torrent.downloadId, target.trash)
            },
        )
    }
}

@Composable
private fun DownloadListSkeleton() {
    Column(Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        repeat(4) { WalunaSkeleton(Modifier.fillMaxWidth().height(156.dp)) }
    }
}

@Composable
private fun TorrentCard(
    torrent: SeedTorrentDto,
    busy: Boolean,
    anyBusy: Boolean,
    onWatch: () -> Unit,
    onPeers: () -> Unit,
    onTogglePause: () -> Unit,
    onRequestStop: (Boolean) -> Unit,
) {
    val fraction = (torrent.progress / 100.0).toFloat().coerceIn(0f, 1f)
    val paused = isPausedStatus(torrent.state)
    val seeding = torrent.isSeeding || (torrent.finished && !paused)

    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(WalunaColors.Surface)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Column(Modifier.weight(1f)) {
                Text(
                    torrent.name.ifBlank { torrent.downloadId },
                    color = WalunaColors.Text,
                    style = WalunaTypography.CardTitle,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Row(
                    Modifier.padding(top = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Box(
                        Modifier
                            .size(6.dp)
                            .clip(CircleShape)
                            .background(
                                when {
                                    paused -> WalunaColors.TextFaint
                                    seeding -> WalunaColors.Green
                                    else -> WalunaColors.Text
                                },
                            ),
                    )
                    Text(
                        statusLabel(torrent.state, seeding),
                        color = if (seeding) WalunaColors.Green else WalunaColors.TextMuted,
                        style = WalunaTypography.Meta,
                    )
                    if (torrent.uploadedBytes > 0L || seeding) {
                        Text(
                            "· Ratio ${String.format(Locale.ROOT, "%.2fx", torrent.ratio)}",
                            color = WalunaColors.TextFaint,
                            style = WalunaTypography.Meta,
                        )
                    }
                }
            }
            Text(
                String.format(Locale.ROOT, "%.1f%%", torrent.progress.coerceIn(0.0, 100.0)),
                color = WalunaColors.Text,
                style = WalunaTypography.CardTitle,
            )
        }

        Canvas(Modifier.fillMaxWidth().height(6.dp)) {
            val strokeW = 4.dp.toPx()
            drawLine(Color.White.copy(alpha = 0.08f), Offset(0f, center.y), Offset(size.width, center.y), strokeW, StrokeCap.Round)
            if (fraction > 0f) {
                drawLine(
                    if (seeding) WalunaColors.Green else WalunaColors.Text,
                    Offset(0f, center.y),
                    Offset(size.width * fraction, center.y),
                    strokeW,
                    StrokeCap.Round,
                )
            }
        }

        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(
                "${formatBytes(torrent.progressBytes)} / ${formatBytes(torrent.totalBytes)}",
                color = WalunaColors.TextFaint,
                style = WalunaTypography.Micro,
            )
            Text("↓ ${formatMbps(torrent.downloadSpeedMbps)}", color = WalunaColors.TextSecondary, style = WalunaTypography.Micro)
            Text("↑ ${formatMbps(torrent.uploadSpeedMbps)}", color = if (torrent.uploadSpeedMbps > 0.0) WalunaColors.Green else WalunaColors.TextFaint, style = WalunaTypography.Micro)
            Spacer(Modifier.weight(1f))
            Row(
                Modifier
                    .clip(RoundedCornerShape(WalunaShapes.Pill))
                    .background(Color.White.copy(alpha = 0.06f))
                    .walunaPressable(pressedScale = .94f, onClick = onPeers)
                    .padding(horizontal = 8.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                WalunaGlyph(WalunaIcon.PEERS, Modifier.size(11.dp), WalunaColors.TextMuted)
                Text(
                    "${torrent.peersConnected}/${torrent.peersSeen}",
                    color = WalunaColors.TextSecondary,
                    style = WalunaTypography.Micro,
                )
            }
        }

        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            WalunaPrimaryPill(
                label = if (busy) "Preparando..." else "Assistir",
                enabled = !anyBusy,
                icon = WalunaIcon.PLAY,
                onClick = onWatch,
            )
            WalunaSecondaryPill(
                label = if (paused) "Retomar" else "Pausar",
                enabled = !anyBusy,
                onClick = onTogglePause,
            )
            Spacer(Modifier.weight(1f))
            Box(
                Modifier
                    .size(36.dp)
                    .clip(CircleShape)
                    .background(Color.White.copy(alpha = 0.05f))
                    .walunaPressable(enabled = !anyBusy, pressedScale = .9f) { onRequestStop(true) },
                contentAlignment = Alignment.Center,
            ) {
                WalunaGlyph(WalunaIcon.TRASH, Modifier.size(15.dp), WalunaColors.Red)
            }
        }
    }
}

@Composable
private fun AddMagnetSheet(
    busy: Boolean,
    onDismiss: () -> Unit,
    onAdd: (String, Boolean) -> Unit,
) {
    var magnet by remember { mutableStateOf("") }
    var selectFiles by remember { mutableStateOf(false) }

    WalunaBottomSheet(onDismiss = onDismiss) {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text("Adicionar magnet", color = WalunaColors.Text, style = WalunaTypography.Title)
            BasicTextField(
                value = magnet,
                onValueChange = { magnet = it },
                cursorBrush = SolidColor(WalunaColors.Text),
                textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 13.sp),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 76.dp, max = 140.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(Color.White.copy(alpha = 0.05f))
                    .padding(12.dp),
                decorationBox = { inner ->
                    Box {
                        if (magnet.isBlank()) Text("magnet:?xt=urn:btih:...", color = WalunaColors.TextFaint, style = WalunaTypography.Body)
                        inner()
                    }
                },
            )
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(Modifier.weight(1f).padding(end = 12.dp)) {
                    Text("Escolher arquivos antes", color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                    Text("Inspeciona os episódios antes de baixar.", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
                }
                WalunaSwitch(checked = selectFiles, enabled = !busy, onCheckedChange = { selectFiles = it })
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                WalunaSecondaryPill("Cancelar", enabled = !busy, onClick = onDismiss)
                Spacer(Modifier.width(8.dp))
                WalunaPrimaryPill(
                    label = if (busy) "Adicionando..." else "Iniciar",
                    enabled = !busy && magnet.trim().startsWith("magnet:?", ignoreCase = true),
                    onClick = { onAdd(magnet, selectFiles) },
                )
            }
        }
    }
}

@Composable
private fun PeersBottomSheet(
    state: PeersSheetState,
    onDismiss: () -> Unit,
) {
    WalunaBottomSheet(onDismiss = onDismiss) {
        Column(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 220.dp, max = 560.dp)
                .padding(horizontal = 20.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("Peers conectados", color = WalunaColors.Text, style = WalunaTypography.Title)
            Text(state.torrentName, color = WalunaColors.TextFaint, style = WalunaTypography.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis)

            when {
                state.loading -> Box(Modifier.fillMaxWidth().height(160.dp), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(Modifier.size(24.dp), color = WalunaColors.TextMuted, strokeWidth = 2.dp)
                }
                state.error != null -> Text(state.error, color = WalunaColors.Red, style = WalunaTypography.Body)
                state.peers.isEmpty() -> Text("Nenhum peer ativo no momento.", color = WalunaColors.TextMuted, style = WalunaTypography.Body, modifier = Modifier.padding(vertical = 24.dp))
                else -> LazyColumn(
                    Modifier.fillMaxWidth().weight(1f, fill = false),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    items(state.peers, key = { it.ip }) { peer ->
                        val ipOnly = peer.peerIp.ifBlank { peer.ip.substringBefore(':') }
                        val country = state.countryByIp[ipOnly]
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(Color.White.copy(alpha = 0.04f))
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            if (country != null && country != "LAN" && country.length == 2) {
                                WalunaImage(
                                    url = "https://flagcdn.com/w40/${country.lowercase(Locale.ROOT)}.png",
                                    contentDescription = country,
                                    modifier = Modifier.size(width = 20.dp, height = 14.dp).clip(RoundedCornerShape(3.dp)),
                                    contentScale = ContentScale.Crop,
                                )
                            } else {
                                Box(
                                    Modifier.size(width = 20.dp, height = 14.dp).clip(RoundedCornerShape(3.dp)).background(Color.White.copy(alpha = 0.08f)),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text(country ?: "·", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
                                }
                            }
                            Column(Modifier.weight(1f)) {
                                Text(ipOnly, color = WalunaColors.Text, style = WalunaTypography.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(
                                    if (peer.isLive) "Ativo" else peer.state.ifBlank { "Conectando" },
                                    color = if (peer.isLive) WalunaColors.Green else WalunaColors.TextFaint,
                                    style = WalunaTypography.Micro,
                                )
                            }
                            Column(horizontalAlignment = Alignment.End) {
                                Text("↓ ${formatBytes(peer.downloadedBytes)}", color = WalunaColors.TextSecondary, style = WalunaTypography.Micro)
                                Text("↑ ${formatBytes(peer.uploadedBytes)}", color = if (peer.uploadedBytes > 0) WalunaColors.Green else WalunaColors.TextFaint, style = WalunaTypography.Micro)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun SeedingConfirmSheet(
    torrent: SeedTorrentDto,
    trash: Boolean,
    onDismiss: () -> Unit,
    onConfirm: () -> Unit,
) {
    WalunaBottomSheet(onDismiss = onDismiss) {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(
                    Modifier.size(38.dp).clip(RoundedCornerShape(12.dp)).background(WalunaColors.Amber.copy(alpha = 0.14f)),
                    contentAlignment = Alignment.Center,
                ) {
                    WalunaGlyph(WalunaIcon.UPLOAD, Modifier.size(18.dp), WalunaColors.Amber)
                }
                Column(Modifier.weight(1f)) {
                    Text("Torrent em seeding", color = WalunaColors.Text, style = WalunaTypography.Title)
                    Text(
                        "Ratio atual: ${String.format(Locale.ROOT, "%.2fx", torrent.ratio)} · Enviado: ${formatBytes(torrent.uploadedBytes)}",
                        color = WalunaColors.TextMuted,
                        style = WalunaTypography.Meta,
                    )
                }
            }
            Text(
                "Este torrent está ajudando outros usuários no swarm. O recomendado é seedar pelo menos 2x o tamanho baixado antes de excluir, mas você pode remover agora se preferir.",
                color = WalunaColors.TextSecondary,
                style = WalunaTypography.Body,
            )
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                WalunaSecondaryPill("Continuar seedando", onClick = onDismiss)
                Spacer(Modifier.width(8.dp))
                WalunaSecondaryPill(
                    label = if (trash) "Excluir mesmo assim" else "Remover mesmo assim",
                    tint = WalunaColors.Red,
                    onClick = onConfirm,
                )
            }
        }
    }
}

@Composable
private fun DownloadFileSheet(
    download: SeedTorrentDto,
    files: List<TorrentFileInfo>,
    onDismiss: () -> Unit,
    onSelect: (TorrentFileInfo) -> Unit,
) {
    WalunaBottomSheet(onDismiss = onDismiss) {
        Column(
            Modifier.fillMaxWidth().heightIn(max = 520.dp).padding(horizontal = 20.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("Escolha o arquivo", color = WalunaColors.Text, style = WalunaTypography.Title)
            Text(download.name, color = WalunaColors.TextMuted, style = WalunaTypography.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
            LazyColumn(Modifier.fillMaxWidth().weight(1f, fill = false), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                items(files, key = TorrentFileInfo::index) { file ->
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(Color.White.copy(alpha = 0.045f))
                            .walunaPressable(pressedScale = .98f) { onSelect(file) }
                            .padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(file.name, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(formatBytes(file.size), color = WalunaColors.TextFaint, style = WalunaTypography.Micro, modifier = Modifier.padding(top = 3.dp))
                        }
                        WalunaGlyph(WalunaIcon.PLAY, Modifier.size(16.dp), WalunaColors.Text)
                    }
                }
            }
        }
    }
}

private fun isPausedStatus(status: String): Boolean = status.lowercase() in setOf("paused", "stopped")

private fun statusLabel(status: String, seeding: Boolean): String = when {
    isPausedStatus(status) -> "Pausado"
    seeding -> "Seedando"
    status.equals("downloading", true) || status.equals("live", true) -> "Baixando"
    status.equals("selecting_files", true) -> "Selecionando arquivos"
    status.equals("pending", true) || status.equals("initializing", true) -> "Preparando"
    else -> status.ifBlank { "Ativo" }
}

private fun formatBytes(value: Long): String = when {
    value >= 1_073_741_824 -> String.format(Locale.ROOT, "%.2f GB", value / 1_073_741_824.0)
    value >= 1_048_576 -> String.format(Locale.ROOT, "%.1f MB", value / 1_048_576.0)
    value >= 1024 -> String.format(Locale.ROOT, "%.0f KB", value / 1024.0)
    else -> "$value B"
}

private fun formatMbps(mbps: Double): String = when {
    mbps <= 0.001 -> "0 KB/s"
    mbps < 1.0 -> String.format(Locale.ROOT, "%.0f KB/s", mbps * 1024.0)
    else -> String.format(Locale.ROOT, "%.1f MB/s", mbps)
}
