package dev.kyl8.waluna.mobile.ui.downloads

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.PlayerActivity
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.TorrentDownload
import dev.kyl8.waluna.mobile.domain.model.TorrentFileInfo
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import org.koin.androidx.compose.koinViewModel
import java.util.Locale

@Composable
@OptIn(ExperimentalMaterial3Api::class)
fun DownloadsScreen(onBack: () -> Unit, viewModel: DownloadsViewModel = koinViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { }
    LaunchedEffect(state.playerRequest) {
        state.playerRequest?.let { request ->
            launcher.launch(PlayerActivity.createIntent(context, request))
            viewModel.playerOpened()
        }
    }
    Column(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        Row(Modifier.fillMaxWidth().height(68.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(44.dp).clickable(onClick = onBack), contentAlignment = Alignment.Center) {
                WalunaGlyph(WalunaIcon.BACK, Modifier.size(18.dp), WalunaColors.Text)
            }
            Text("Downloads", color = WalunaColors.Text, style = WalunaTypography.Title)
            Box(Modifier.weight(1f))
            Box(Modifier.size(44.dp).clickable(onClick = viewModel::refresh), contentAlignment = Alignment.Center) {
                WalunaGlyph(WalunaIcon.REFRESH, Modifier.size(18.dp), WalunaColors.TextMuted)
            }
        }
        state.error?.takeIf { state.items.isNotEmpty() }?.let { errorMessage ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 6.dp)
                    .background(WalunaColors.Red.copy(alpha = .14f), RoundedCornerShape(12.dp))
                    .border(1.dp, WalunaColors.Red.copy(alpha = .35f), RoundedCornerShape(12.dp))
                    .clickable(onClick = viewModel::dismissError)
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
                Text(state.error ?: "Nenhum download ativo.", color = WalunaColors.TextMuted, style = WalunaTypography.Body)
            }
            else -> PullToRefreshBox(
                isRefreshing = state.loading,
                onRefresh = { viewModel.refresh(silent = false) },
                modifier = Modifier.fillMaxSize(),
            ) {
                LazyColumn(Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(state.items, key = { it.downloadId }) { download ->
                        DownloadRow(
                            download = download,
                            busy = state.busyDownloadId == download.downloadId,
                            anyBusy = state.busyDownloadId != null,
                            onWatch = { viewModel.open(download) },
                            onTogglePause = {
                                if (isPausedStatus(download.status)) viewModel.resume(download.downloadId)
                                else viewModel.pause(download.downloadId)
                            },
                            onStop = { trash -> viewModel.stop(download.downloadId, trash) },
                        )
                    }
                    item { Box(Modifier.height(30.dp)) }
                }
            }
        }
    }
    val pending = state.pendingDownload
    if (pending != null && state.files.isNotEmpty()) {
        DownloadFileDialog(pending, state.files, viewModel::dismissFiles) { viewModel.selectFile(pending, it) }
    }
}

@Composable
private fun DownloadListSkeleton() {
    Column(Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        repeat(4) { WalunaSkeleton(Modifier.fillMaxWidth().height(154.dp)) }
    }
}

@Composable
private fun DownloadRow(
    download: TorrentDownload,
    busy: Boolean,
    anyBusy: Boolean,
    onWatch: () -> Unit,
    onTogglePause: () -> Unit,
    onStop: (Boolean) -> Unit,
) {
    val fraction = (download.progress / 100.0).toFloat().coerceIn(0f, 1f)
    val paused = isPausedStatus(download.status)
    val canPauseOrResume = download.status.lowercase() !in setOf("finished", "completed")
    Column(Modifier.fillMaxWidth().background(WalunaColors.Surface, RoundedCornerShape(15.dp)).padding(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(download.name.ifBlank { download.downloadId }, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(statusLabel(download.status), color = WalunaColors.TextMuted, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 5.dp))
            }
            Text(String.format(Locale.ROOT, "%.1f%%", download.progress), color = WalunaColors.Text, style = WalunaTypography.CardTitle)
        }
        Canvas(Modifier.fillMaxWidth().height(18.dp).padding(vertical = 7.dp)) {
            drawLine(WalunaColors.Border, Offset(0f, center.y), Offset(size.width, center.y), 4.dp.toPx())
            drawLine(WalunaColors.Text, Offset(0f, center.y), Offset(size.width * fraction, center.y), 4.dp.toPx())
        }
        Text(
            "${formatBytes(download.downloaded)} / ${formatBytes(download.total)}  •  ${formatSpeed(download.downloadSpeed)}  •  ${download.peers} peers",
            color = WalunaColors.TextFaint,
            style = WalunaTypography.Meta,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Row(
            Modifier.fillMaxWidth().padding(top = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                if (busy) "Preparando…" else "Assistir",
                color = WalunaColors.Background,
                style = WalunaTypography.CardTitle,
                modifier = Modifier
                    .clip(RoundedCornerShape(11.dp))
                    .background(WalunaColors.Text)
                    .clickable(enabled = !anyBusy, onClick = onWatch)
                    .padding(horizontal = 16.dp, vertical = 9.dp),
            )
            if (canPauseOrResume) {
                Text(
                    if (paused) "Retomar" else "Pausar",
                    color = WalunaColors.Text,
                    style = WalunaTypography.Meta,
                    modifier = Modifier
                        .clip(RoundedCornerShape(11.dp))
                        .background(WalunaColors.SurfaceRaised)
                        .border(1.dp, WalunaColors.Border, RoundedCornerShape(11.dp))
                        .clickable(enabled = !anyBusy, onClick = onTogglePause)
                        .padding(horizontal = 12.dp, vertical = 9.dp),
                )
            }
            Spacer(Modifier.weight(1f))
            Text(
                "Remover",
                color = WalunaColors.TextMuted,
                style = WalunaTypography.Meta,
                modifier = Modifier.clickable(enabled = !anyBusy) { onStop(false) }.padding(horizontal = 6.dp, vertical = 8.dp),
            )
            Text(
                "Excluir",
                color = WalunaColors.Red,
                style = WalunaTypography.Meta,
                modifier = Modifier.clickable(enabled = !anyBusy) { onStop(true) }.padding(horizontal = 6.dp, vertical = 8.dp),
            )
        }
    }
}

@Composable
private fun DownloadFileDialog(download: TorrentDownload, files: List<TorrentFileInfo>, onDismiss: () -> Unit, onSelect: (TorrentFileInfo) -> Unit) {
    Dialog(onDismissRequest = onDismiss) {
        Column(Modifier.fillMaxWidth().background(WalunaColors.SurfaceRaised, RoundedCornerShape(18.dp)).padding(18.dp)) {
            Text("Escolha o arquivo", color = WalunaColors.Text, style = WalunaTypography.Title)
            Text(download.name, color = WalunaColors.TextMuted, style = WalunaTypography.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 5.dp, bottom = 10.dp))
            LazyColumn(Modifier.fillMaxWidth().height((files.size.coerceAtMost(5) * 66).dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                items(files, key = TorrentFileInfo::index) { file ->
                    Row(Modifier.fillMaxWidth().background(WalunaColors.Surface, RoundedCornerShape(12.dp)).clickable { onSelect(file) }.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(file.name, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(formatBytes(file.size), color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 4.dp))
                        }
                        WalunaGlyph(WalunaIcon.PLAY, Modifier.size(18.dp), WalunaColors.Text)
                    }
                }
            }
            Text("Cancelar", color = WalunaColors.TextMuted, style = WalunaTypography.CardTitle, modifier = Modifier.align(Alignment.End).clickable(onClick = onDismiss).padding(12.dp))
        }
    }
}

private fun isPausedStatus(status: String): Boolean = status.lowercase() in setOf("paused", "stopped")

private fun statusLabel(status: String): String = when (status.lowercase()) {
    "downloading" -> "Baixando"
    "seeding" -> "Enviando"
    "finished", "completed" -> "Concluído"
    "paused", "stopped" -> "Pausado"
    "selecting_files" -> "Selecionando arquivos"
    "pending", "initializing" -> "Preparando"
    else -> status.ifBlank { "Ativo" }
}

private fun formatBytes(value: Long): String = when {
    value >= 1_073_741_824 -> String.format(Locale.ROOT, "%.1f GB", value / 1_073_741_824.0)
    value >= 1_048_576 -> String.format(Locale.ROOT, "%.0f MB", value / 1_048_576.0)
    value >= 1024 -> String.format(Locale.ROOT, "%.0f KB", value / 1024.0)
    else -> "$value B"
}

private fun formatSpeed(value: Long): String = "${formatBytes(value)}/s"
