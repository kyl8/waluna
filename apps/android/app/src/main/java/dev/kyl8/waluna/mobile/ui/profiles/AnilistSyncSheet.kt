package dev.kyl8.waluna.mobile.ui.profiles

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.AnilistConflictItemDto
import dev.kyl8.waluna.mobile.domain.model.AnilistSyncStatusDto
import dev.kyl8.waluna.mobile.domain.model.UpsertAnilistSyncRequest
import dev.kyl8.waluna.mobile.ui.components.WalunaBottomSheet
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import dev.kyl8.waluna.mobile.ui.components.WalunaPrimaryPill
import dev.kyl8.waluna.mobile.ui.components.WalunaSecondaryPill
import dev.kyl8.waluna.mobile.ui.components.walunaPressable

/**
 * Full bidirectional AniList Sync & Conflict Resolution sheet ("Sincronização").
 */
@Composable
@OptIn(ExperimentalLayoutApi::class)
fun AnilistSyncSheet(
    status: AnilistSyncStatusDto?,
    conflicts: List<AnilistConflictItemDto>,
    busy: Boolean,
    error: String?,
    onDismiss: () -> Unit,
    onSaveConfig: (UpsertAnilistSyncRequest) -> Unit,
    onRunNow: () -> Unit,
    onConnectToken: (String, String, String) -> Unit,
    onDisconnectToken: () -> Unit,
    onUnlink: () -> Unit,
    onResolveConflicts: (List<Long>, String) -> Unit,
) {
    val uriHandler = LocalUriHandler.current
    var username by remember(status?.anilistUsername) { mutableStateOf(status?.anilistUsername.orEmpty()) }
    var direction by remember(status?.syncDirection) { mutableStateOf(status?.syncDirection?.ifBlank { "pull" } ?: "pull") }
    var conflictPolicy by remember(status?.conflictPolicy) { mutableStateOf(status?.conflictPolicy?.ifBlank { "ask" } ?: "ask") }
    var intervalMinutes by remember(status?.intervalMinutes, status?.intervalHours) {
        mutableStateOf(status?.intervalMinutes ?: ((status?.intervalHours ?: 1) * 60))
    }
    var tokenInput by remember { mutableStateOf("") }
    var showConflicts by remember { mutableStateOf(false) }

    val needsAuth = direction == "push" || direction == "both"
    val hasToken = status?.hasAuthToken == true

    WalunaBottomSheet(onDismiss = onDismiss) {
        Column(
            Modifier
                .fillMaxWidth()
                .heightIn(max = 660.dp)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Sincronização", color = WalunaColors.Text, style = WalunaTypography.Title)
                    status?.anilistUsername?.takeIf(String::isNotBlank)?.let { nick ->
                        Row(
                            Modifier.padding(top = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            WalunaGlyph(WalunaIcon.ANILIST, Modifier.size(14.dp), WalunaColors.Text)
                            Text(
                                nick,
                                color = WalunaColors.Text,
                                style = WalunaTypography.Meta,
                            )
                            Text(
                                "· ${directionSymbol(status.syncDirection)} ${directionShortLabel(status.syncDirection)}",
                                color = WalunaColors.TextMuted,
                                style = WalunaTypography.Meta,
                            )
                        }
                    }
                }
                if (status?.linked == true) {
                    WalunaPrimaryPill(
                        label = if (busy) "Sincronizando..." else "Sincronizar",
                        enabled = !busy,
                        icon = WalunaIcon.SYNC,
                        onClick = onRunNow,
                    )
                }
            }

            error?.let { msg ->
                Text(
                    msg,
                    color = WalunaColors.Red,
                    style = WalunaTypography.Meta,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(WalunaColors.Red.copy(alpha = 0.1f))
                        .padding(12.dp),
                )
            }

            if (status?.lastStatus == "auth_expired") {
                Text(
                    "Sessão AniList expirada. Conecte novamente para retomar o envio.",
                    color = WalunaColors.Amber,
                    style = WalunaTypography.Meta,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(WalunaColors.Amber.copy(alpha = 0.1f))
                        .padding(12.dp),
                )
            }

            if ((status?.pendingConflictCount ?: 0) > 0 || conflicts.isNotEmpty()) {
                val count = maxOf(status?.pendingConflictCount ?: 0, conflicts.size)
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(WalunaColors.Amber.copy(alpha = 0.12f))
                        .walunaPressable(pressedScale = .98f) { showConflicts = !showConflicts }
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    WalunaGlyph(WalunaIcon.WARNING, Modifier.size(16.dp), WalunaColors.Amber)
                    Text(
                        "$count ${if (count == 1) "conflito pendente" else "conflitos pendentes"}",
                        color = WalunaColors.Text,
                        style = WalunaTypography.CardTitle,
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        if (showConflicts) "Ocultar" else "Resolver",
                        color = WalunaColors.Amber,
                        style = WalunaTypography.Meta,
                    )
                }
            }

            if (showConflicts && conflicts.isNotEmpty()) {
                ConflictsPanel(
                    conflicts = conflicts,
                    busy = busy,
                    onResolve = onResolveConflicts,
                )
            }

            // Summary counters
            if (status?.linked == true) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    SyncStatTile("↓ Recebidos", (status.lastSummary?.pulled ?: status.lastSummary?.added ?: 0).toString(), Modifier.weight(1f))
                    SyncStatTile("↑ Enviados", (status.lastSummary?.pushed ?: 0).toString(), Modifier.weight(1f))
                    SyncStatTile("Na fila", status.pendingPushCount.toString(), Modifier.weight(1f))
                    SyncStatTile("Conflitos", status.pendingConflictCount.toString(), Modifier.weight(1f))
                }
            }

            // Username input
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Usuário AniList", color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
                BasicTextField(
                    value = username,
                    onValueChange = { username = it },
                    singleLine = true,
                    cursorBrush = SolidColor(WalunaColors.Text),
                    textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 14.sp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(Color.White.copy(alpha = 0.05f))
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    decorationBox = { inner ->
                        Box {
                            if (username.isBlank()) Text("Seu nick no AniList", color = WalunaColors.TextFaint, style = WalunaTypography.Body)
                            inner()
                        }
                    },
                )
            }

            // Direction selector (3 active directions + off)
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Direção", color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(
                        "pull" to "↓ AniList → Waluna",
                        "push" to "↑ Waluna → AniList",
                        "both" to "⇄ Bidirecional",
                        "none" to "Desativado",
                    ).forEach { (key, label) ->
                        val active = direction == key
                        Text(
                            label,
                            color = if (active) WalunaColors.Background else WalunaColors.TextMuted,
                            style = WalunaTypography.Meta,
                            modifier = Modifier
                                .clip(RoundedCornerShape(WalunaShapes.Pill))
                                .background(if (active) WalunaColors.Accent else Color.White.copy(alpha = 0.05f))
                                .walunaPressable(pressedScale = .96f) { direction = key }
                                .padding(horizontal = 12.dp, vertical = 8.dp),
                        )
                    }
                }
            }

            // OAuth / Token block (clean & centered, matching Desktop polish)
            if (needsAuth || hasToken) {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(Color.White.copy(alpha = 0.04f))
                        .padding(14.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (hasToken) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            WalunaGlyph(WalunaIcon.KEY, Modifier.size(16.dp), WalunaColors.Green)
                            WalunaSecondaryPill(
                                label = "Desconectar token",
                                enabled = !busy,
                                onClick = onDisconnectToken,
                            )
                        }
                    } else {
                        status?.oauthAuthorizeUrl?.takeIf(String::isNotBlank)?.let { authUrl ->
                            WalunaPrimaryPill(
                                label = "Conectar conta (OAuth)",
                                icon = WalunaIcon.KEY,
                                enabled = !busy,
                                modifier = Modifier.fillMaxWidth(),
                                onClick = { runCatching { uriHandler.openUri(authUrl) } },
                            )
                        }
                        BasicTextField(
                            value = tokenInput,
                            onValueChange = { tokenInput = it },
                            singleLine = true,
                            cursorBrush = SolidColor(WalunaColors.Text),
                            textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 12.5.sp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(WalunaColors.Background)
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                            decorationBox = { inner ->
                                Box {
                                    if (tokenInput.isBlank()) Text("Ou cole o access_token aqui...", color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
                                    inner()
                                }
                            },
                        )
                        if (tokenInput.isNotBlank()) {
                            WalunaSecondaryPill(
                                label = "Validar token",
                                enabled = !busy,
                                modifier = Modifier.fillMaxWidth(),
                                onClick = {
                                    val clean = tokenInput.trim()
                                    tokenInput = ""
                                    onConnectToken(clean, direction, conflictPolicy)
                                },
                            )
                        }
                    }
                }
            }

            // Conflict policy (visible in bidirectional mode)
            if (direction == "both") {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Regra de conflito", color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf(
                            "ask" to "Perguntar antes",
                            "newest_wins" to "Mais recente",
                            "highest_progress" to "Maior progresso",
                            "waluna_wins" to "Waluna vence",
                            "anilist_wins" to "AniList vence",
                        ).forEach { (key, label) ->
                            val active = conflictPolicy == key
                            Text(
                                label,
                                color = if (active) WalunaColors.Background else WalunaColors.TextMuted,
                                style = WalunaTypography.Meta,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(WalunaShapes.Pill))
                                    .background(if (active) WalunaColors.Accent else Color.White.copy(alpha = 0.05f))
                                    .walunaPressable(pressedScale = .96f) { conflictPolicy = key }
                                    .padding(horizontal = 11.dp, vertical = 7.dp),
                            )
                        }
                    }
                }
            }

            // Interval selector
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Intervalo automático", color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(15 to "15m", 30 to "30m", 60 to "1h", 360 to "6h").forEach { (mins, label) ->
                        val active = intervalMinutes == mins
                        Text(
                            label,
                            color = if (active) WalunaColors.Background else WalunaColors.TextMuted,
                            style = WalunaTypography.Meta,
                            modifier = Modifier
                                .clip(RoundedCornerShape(WalunaShapes.Pill))
                                .background(if (active) WalunaColors.Accent else Color.White.copy(alpha = 0.05f))
                                .walunaPressable(pressedScale = .95f) { intervalMinutes = mins }
                                .padding(horizontal = 12.dp, vertical = 7.dp),
                        )
                    }
                }
            }

            Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (status?.linked == true) {
                    WalunaSecondaryPill(label = "Desvincular", enabled = !busy, tint = WalunaColors.Red, onClick = onUnlink)
                }
                Spacer(Modifier.weight(1f))
                WalunaPrimaryPill(
                    label = "Salvar",
                    enabled = !busy && username.isNotBlank(),
                    onClick = {
                        onSaveConfig(
                            UpsertAnilistSyncRequest(
                                username = username.trim(),
                                enabled = direction != "none",
                                intervalMinutes = intervalMinutes,
                                syncDirection = direction,
                                conflictPolicy = conflictPolicy,
                            ),
                        )
                    },
                )
            }
        }
    }
}

@Composable
private fun SyncStatTile(label: String, value: String, modifier: Modifier = Modifier) {
    Column(
        modifier
            .clip(RoundedCornerShape(12.dp))
            .background(Color.White.copy(alpha = 0.04f))
            .padding(vertical = 10.dp, horizontal = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(value, color = WalunaColors.Text, style = WalunaTypography.Section)
        Text(label, color = WalunaColors.TextFaint, style = WalunaTypography.Micro, maxLines = 1, modifier = Modifier.padding(top = 2.dp))
    }
}

@Composable
private fun ConflictsPanel(
    conflicts: List<AnilistConflictItemDto>,
    busy: Boolean,
    onResolve: (List<Long>, String) -> Unit,
) {
    val allIds = remember(conflicts) { conflicts.map { it.id } }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            BatchResolveChip("Todos Waluna", !busy, Modifier.weight(1f)) { onResolve(allIds, "keep_waluna") }
            BatchResolveChip("Todos AniList", !busy, Modifier.weight(1f)) { onResolve(allIds, "keep_anilist") }
            BatchResolveChip("Maior prog.", !busy, Modifier.weight(1f)) { onResolve(allIds, "merge_highest") }
        }
        conflicts.forEach { item ->
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(Color.White.copy(alpha = 0.04f))
                    .padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    WalunaImage(item.coverUrl, item.animeTitle, Modifier.size(34.dp).clip(RoundedCornerShape(7.dp)))
                    Text(item.animeTitle, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    ConflictSideCard("Waluna", item.local.status, item.local.progress, item.local.score, item.diffFields, Modifier.weight(1f))
                    ConflictSideCard("AniList", item.remote.status, item.remote.progress, item.remote.score, item.diffFields, Modifier.weight(1f))
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    BatchResolveChip("Manter Waluna", !busy, Modifier.weight(1f)) { onResolve(listOf(item.id), "keep_waluna") }
                    BatchResolveChip("Usar AniList", !busy, Modifier.weight(1f)) { onResolve(listOf(item.id), "keep_anilist") }
                    BatchResolveChip("Maior", !busy, Modifier.weight(1f)) { onResolve(listOf(item.id), "merge_highest") }
                }
            }
        }
    }
}

@Composable
private fun ConflictSideCard(
    side: String,
    status: String,
    progress: Int,
    score: Double,
    diffFields: List<String>,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier.clip(RoundedCornerShape(10.dp)).background(WalunaColors.Background).padding(10.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Text(side, color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
        Text("Status: $status", color = if ("status" in diffFields) WalunaColors.Amber else WalunaColors.TextSecondary, style = WalunaTypography.Meta, maxLines = 1)
        Text("Ep: $progress", color = if ("progress" in diffFields) WalunaColors.Amber else WalunaColors.TextSecondary, style = WalunaTypography.Meta)
        Text("Nota: ${if (score > 0) score else "—"}", color = if ("score" in diffFields) WalunaColors.Amber else WalunaColors.TextSecondary, style = WalunaTypography.Meta)
    }
}

@Composable
private fun BatchResolveChip(label: String, enabled: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Box(
        modifier
            .clip(RoundedCornerShape(9.dp))
            .background(Color.White.copy(alpha = 0.08f))
            .walunaPressable(enabled = enabled, pressedScale = .95f, onClick = onClick)
            .padding(vertical = 7.dp, horizontal = 6.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, color = WalunaColors.Text, style = WalunaTypography.Micro, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

internal fun directionSymbol(direction: String?): String = when (direction?.lowercase()) {
    "pull" -> "↓"
    "push" -> "↑"
    "both" -> "⇄"
    else -> "—"
}

private fun directionShortLabel(direction: String?): String = when (direction?.lowercase()) {
    "pull" -> "Importar"
    "push" -> "Enviar"
    "both" -> "Bidirecional"
    else -> "Desativado"
}
