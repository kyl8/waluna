package dev.kyl8.waluna.mobile.ui.marketplace

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.SourceAuthActivity
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.CatalogItemDto
import dev.kyl8.waluna.mobile.domain.model.MarketplaceRepoDto
import dev.kyl8.waluna.mobile.domain.model.StreamingSource
import dev.kyl8.waluna.mobile.domain.model.WalunaPlugin
import dev.kyl8.waluna.mobile.ui.components.MessageState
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
import dev.kyl8.waluna.mobile.ui.sources.mobileAuthLaunch
import org.koin.androidx.compose.koinViewModel

private enum class MarketTab(val label: String) {
    CATALOG("Catálogo"),
    INSTALLED("Instalados"),
    REPOS("Repositórios"),
}

@Composable
fun MarketplaceScreen(
    onBack: () -> Unit,
    viewModel: MarketplaceViewModel = koinViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var tab by remember { mutableStateOf(MarketTab.CATALOG) }
    var search by remember { mutableStateOf("") }
    var kindFilter by remember { mutableStateOf("all") }
    var repoUrl by remember { mutableStateOf("") }

    val authLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) {
        viewModel.load(silent = true)
    }

    Column(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        WalunaSubHeader(
            title = "Marketplace",
            onBack = onBack,
            trailing = {
                WalunaIconButton(WalunaIcon.REFRESH, "Verificar updates", viewModel::checkUpdates, size = 40.dp)
            },
        )

        // Minimalist segmented tabs
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            MarketTab.entries.forEach { item ->
                val active = tab == item
                val count = when (item) {
                    MarketTab.CATALOG -> state.catalog.size
                    MarketTab.INSTALLED -> state.sources.size + state.plugins.size
                    MarketTab.REPOS -> state.repos.size
                }
                Row(
                    Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(WalunaShapes.Pill))
                        .background(if (active) WalunaColors.Accent else WalunaColors.Surface)
                        .walunaPressable(pressedScale = .96f) { tab = item }
                        .padding(vertical = 9.dp, horizontal = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(5.dp, Alignment.CenterHorizontally),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        item.label,
                        color = if (active) WalunaColors.Background else WalunaColors.TextMuted,
                        style = WalunaTypography.Meta,
                        maxLines = 1,
                    )
                    if (count > 0) {
                        Text(
                            count.toString(),
                            color = if (active) WalunaColors.Background.copy(alpha = 0.65f) else WalunaColors.TextFaint,
                            style = WalunaTypography.Micro,
                        )
                    }
                }
            }
        }

        if (tab != MarketTab.REPOS) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    Modifier
                        .weight(1f)
                        .height(40.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(WalunaColors.Surface)
                        .padding(horizontal = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    WalunaGlyph(WalunaIcon.SEARCH, Modifier.size(14.dp), WalunaColors.TextFaint)
                    BasicTextField(
                        value = search,
                        onValueChange = { search = it },
                        singleLine = true,
                        cursorBrush = SolidColor(WalunaColors.Text),
                        textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 13.sp),
                        modifier = Modifier.weight(1f),
                        decorationBox = { inner ->
                            Box {
                                if (search.isBlank()) Text("Buscar extensões...", color = WalunaColors.TextFaint, style = WalunaTypography.Body)
                                inner()
                            }
                        },
                    )
                }
                listOf("all" to "Tudo", "source" to "Sources", "plugin" to "Plugins").forEach { (key, label) ->
                    val active = kindFilter == key
                    Text(
                        label,
                        color = if (active) WalunaColors.Background else WalunaColors.TextMuted,
                        style = WalunaTypography.Micro,
                        modifier = Modifier
                            .clip(RoundedCornerShape(WalunaShapes.Pill))
                            .background(if (active) WalunaColors.Accent else WalunaColors.Surface)
                            .walunaPressable(pressedScale = .95f) { kindFilter = key }
                            .padding(horizontal = 10.dp, vertical = 8.dp),
                    )
                }
            }
        }

        if (state.pendingUpdates.isNotEmpty() && !state.loading) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(WalunaColors.Surface)
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Column(Modifier.weight(1f)) {
                    Text(
                        "${state.pendingUpdates.size} atualizações disponíveis",
                        color = WalunaColors.Text,
                        style = WalunaTypography.CardTitle,
                    )
                    Text(
                        state.pendingUpdates.joinToString(", ") { it.id },
                        color = WalunaColors.TextFaint,
                        style = WalunaTypography.Micro,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                WalunaPrimaryPill(
                    label = if (state.busyKey == "update-all") "Atualizando..." else "Atualizar tudo",
                    enabled = state.busyKey == null,
                    onClick = viewModel::applyAllUpdates,
                )
            }
        }

        (state.error ?: state.message)?.let { feedback ->
            val isError = state.error != null
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(if (isError) WalunaColors.Red.copy(alpha = 0.12f) else WalunaColors.Green.copy(alpha = 0.12f))
                    .walunaPressable(onClick = viewModel::clearFeedback)
                    .padding(horizontal = 12.dp, vertical = 9.dp),
            ) {
                Text(feedback, color = if (isError) WalunaColors.Red else WalunaColors.Green, style = WalunaTypography.Meta, modifier = Modifier.weight(1f))
            }
        }

        when {
            state.loading -> Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                repeat(4) { WalunaSkeleton(Modifier.fillMaxWidth().height(92.dp)) }
            }

            tab == MarketTab.CATALOG -> {
                val query = search.trim().lowercase()
                val items = state.catalog.filter { item ->
                    (kindFilter == "all" || item.kind.equals(kindFilter, true)) &&
                        (query.isBlank() || item.name.lowercase().contains(query) || item.description.orEmpty().lowercase().contains(query))
                }
                if (items.isEmpty()) {
                    MessageState("Nenhuma extensão encontrada.", "Recarregar") { viewModel.load() }
                } else {
                    LazyColumn(
                        Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(16.dp, 4.dp, 16.dp, 32.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        items(items, key = { "${it.repoId}:${it.kind}:${it.id}" }) { item ->
                            CatalogItemCard(
                                item = item,
                                busy = state.busyKey != null,
                                onInstall = { viewModel.install(item) },
                                onUpdate = { viewModel.updateItem(item.kind, item.id, item.name) },
                                onUninstall = { viewModel.uninstall(item.kind, item.id, item.name) },
                            )
                        }
                    }
                }
            }

            tab == MarketTab.INSTALLED -> {
                val query = search.trim().lowercase()
                val sources = if (kindFilter == "plugin") emptyList() else state.sources.filter {
                    query.isBlank() || it.name.lowercase().contains(query)
                }
                val plugins = if (kindFilter == "source") emptyList() else state.plugins.filter {
                    query.isBlank() || it.name.lowercase().contains(query)
                }
                LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(16.dp, 4.dp, 16.dp, 32.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (sources.isNotEmpty()) {
                        item { Text("Sources (${sources.size})", color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(vertical = 4.dp)) }
                        items(sources, key = { "src:${it.id}" }) { source ->
                            val sessionKey = source.authSessionSource?.takeIf(String::isNotBlank) ?: source.id
                            val isAuthenticated = sessionKey in state.authenticatedSourceIds || source.id in state.authenticatedSourceIds
                            val pendingUpdate = state.pendingUpdates.firstOrNull { it.kind == "source" && it.id == source.id }
                            InstalledSourceCard(
                                source = source,
                                authenticated = isAuthenticated,
                                pendingUpdateVersion = pendingUpdate?.nextVersion,
                                busy = state.busyKey != null,
                                onToggle = { viewModel.toggleSource(source) },
                                onUpdate = pendingUpdate?.let { { viewModel.updateItem("source", source.id, source.name) } },
                                onMobileAuth = source.mobileAuthLaunch()?.let { auth ->
                                    {
                                        authLauncher.launch(
                                            SourceAuthActivity.createIntent(
                                                context,
                                                source.id,
                                                source.authSessionSource ?: source.id,
                                                source.name,
                                                auth.startUrl,
                                                auth.mode,
                                                auth.captureHosts,
                                                auth.cookieNamePrefixes,
                                                auth.accessTokenParam,
                                                auth.refreshTokenParam,
                                                auth.fallbackLoginUrl,
                                            ),
                                        )
                                    }
                                },
                                onDisconnectAuth = { viewModel.disconnectSourceAuth(source) },
                                onUninstall = { viewModel.uninstall("source", source.id, source.name) },
                            )
                        }
                    }
                    if (plugins.isNotEmpty()) {
                        item { Text("Plugins (${plugins.size})", color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 10.dp, bottom = 4.dp)) }
                        items(plugins, key = { "plg:${it.id}" }) { plugin ->
                            val pendingUpdate = state.pendingUpdates.firstOrNull { it.kind == "plugin" && it.id == plugin.id }
                            InstalledPluginCard(
                                plugin = plugin,
                                pendingUpdateVersion = pendingUpdate?.nextVersion,
                                busy = state.busyKey != null,
                                onToggle = { viewModel.togglePlugin(plugin) },
                                onUpdate = pendingUpdate?.let { { viewModel.updateItem("plugin", plugin.id, plugin.name) } },
                                onSyncPack = if (plugin.id == "cr_avatars" || plugin.id == "cr_banners") {
                                    { viewModel.syncProfilePack(plugin) }
                                } else null,
                                onUninstall = { viewModel.uninstall("plugin", plugin.id, plugin.name) },
                            )
                        }
                    }
                }
            }

            tab == MarketTab.REPOS -> {
                LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(16.dp, 12.dp, 16.dp, 32.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    item {
                        Row(
                            Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            BasicTextField(
                                value = repoUrl,
                                onValueChange = { repoUrl = it },
                                singleLine = true,
                                cursorBrush = SolidColor(WalunaColors.Text),
                                textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 13.sp),
                                modifier = Modifier
                                    .weight(1f)
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(WalunaColors.Surface)
                                    .padding(horizontal = 12.dp, vertical = 12.dp),
                                decorationBox = { inner ->
                                    Box {
                                        if (repoUrl.isBlank()) Text("URL do marketplace.json...", color = WalunaColors.TextFaint, style = WalunaTypography.Body)
                                        inner()
                                    }
                                },
                            )
                            WalunaPrimaryPill(
                                label = "Adicionar",
                                enabled = repoUrl.trim().startsWith("http") && state.busyKey == null,
                                onClick = {
                                    val target = repoUrl.trim()
                                    repoUrl = ""
                                    viewModel.addRepo(target)
                                },
                            )
                        }
                    }
                    items(state.repos, key = { it.id }) { repo ->
                        RepoRowCard(repo, state.busyKey != null) { viewModel.removeRepo(repo.id) }
                    }
                }
            }
        }
    }
}

@Composable
private fun CatalogItemCard(
    item: CatalogItemDto,
    busy: Boolean,
    onInstall: () -> Unit,
    onUpdate: () -> Unit,
    onUninstall: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(WalunaColors.Surface)
            .padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (!item.iconUrl.isNullOrBlank()) {
            WalunaImage(item.iconUrl, item.name, Modifier.size(42.dp).clip(RoundedCornerShape(10.dp)), proxyRemote = true)
        } else {
            Box(
                Modifier.size(42.dp).clip(RoundedCornerShape(10.dp)).background(WalunaColors.SurfaceRaised),
                contentAlignment = Alignment.Center,
            ) {
                WalunaGlyph(if (item.kind == "source") WalunaIcon.GLOBE else WalunaIcon.STORE, Modifier.size(18.dp), WalunaColors.TextMuted)
            }
        }
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(item.name, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                Text(
                    "v${item.version}",
                    color = WalunaColors.TextFaint,
                    style = WalunaTypography.Micro,
                )
            }
            item.description?.takeIf(String::isNotBlank)?.let { desc ->
                Text(desc, color = WalunaColors.TextMuted, style = WalunaTypography.Micro, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 3.dp))
            }
        }
        when (item.status) {
            "update_available" -> WalunaPrimaryPill("Atualizar", enabled = !busy, onClick = onUpdate)
            "installed" -> WalunaSecondaryPill("Remover", enabled = !busy, tint = WalunaColors.TextMuted, onClick = onUninstall)
            else -> WalunaPrimaryPill("Instalar", enabled = !busy, onClick = onInstall)
        }
    }
}

@Composable
private fun InstalledSourceCard(
    source: StreamingSource,
    authenticated: Boolean,
    pendingUpdateVersion: String?,
    busy: Boolean,
    onToggle: () -> Unit,
    onUpdate: (() -> Unit)?,
    onMobileAuth: (() -> Unit)?,
    onDisconnectAuth: () -> Unit,
    onUninstall: () -> Unit,
) {
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(WalunaColors.Surface)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    Text(source.name, color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                    if (pendingUpdateVersion != null) {
                        Text(
                            "v$pendingUpdateVersion",
                            color = WalunaColors.Green,
                            style = WalunaTypography.Micro,
                            modifier = Modifier
                                .clip(RoundedCornerShape(WalunaShapes.Pill))
                                .background(WalunaColors.Green.copy(alpha = 0.14f))
                                .padding(horizontal = 7.dp, vertical = 2.dp),
                        )
                    }
                    if (source.hasAuth) {
                        Row(
                            Modifier
                                .clip(RoundedCornerShape(WalunaShapes.Pill))
                                .background(
                                    if (authenticated) WalunaColors.Green.copy(alpha = 0.14f)
                                    else WalunaColors.Amber.copy(alpha = 0.14f),
                                )
                                .padding(horizontal = 7.dp, vertical = 2.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Box(
                                Modifier
                                    .size(5.dp)
                                    .clip(CircleShape)
                                    .background(if (authenticated) WalunaColors.Green else WalunaColors.Amber),
                            )
                            Text(
                                if (authenticated) "Conectado" else "Login",
                                color = if (authenticated) WalunaColors.Green else WalunaColors.Amber,
                                style = WalunaTypography.Micro,
                            )
                        }
                    }
                }
                if (source.description.isNotBlank()) {
                    Text(source.description, color = WalunaColors.TextFaint, style = WalunaTypography.Micro, maxLines = 2, modifier = Modifier.padding(top = 3.dp))
                }
            }
            WalunaSwitch(checked = source.enabled, enabled = !busy, onCheckedChange = { onToggle() })
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (onUpdate != null) {
                WalunaPrimaryPill("Atualizar", enabled = !busy, onClick = onUpdate)
            }
            if (source.hasAuth && onMobileAuth != null) {
                if (authenticated) {
                    WalunaSecondaryPill("Trocar conta", icon = WalunaIcon.KEY, enabled = !busy, onClick = onMobileAuth)
                    WalunaSecondaryPill("Sair", tint = WalunaColors.Red, enabled = !busy, onClick = onDisconnectAuth)
                } else {
                    WalunaPrimaryPill("Entrar", icon = WalunaIcon.KEY, enabled = !busy, onClick = onMobileAuth)
                }
            }
            Spacer(Modifier.weight(1f))
            WalunaSecondaryPill("Desinstalar", tint = WalunaColors.Red, enabled = !busy, onClick = onUninstall)
        }
    }
}

@Composable
private fun InstalledPluginCard(
    plugin: WalunaPlugin,
    pendingUpdateVersion: String?,
    busy: Boolean,
    onToggle: () -> Unit,
    onUpdate: (() -> Unit)?,
    onSyncPack: (() -> Unit)?,
    onUninstall: () -> Unit,
) {
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(WalunaColors.Surface)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                    Text(plugin.name, color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                    if (pendingUpdateVersion != null) {
                        Text(
                            "v$pendingUpdateVersion",
                            color = WalunaColors.Green,
                            style = WalunaTypography.Micro,
                            modifier = Modifier
                                .clip(RoundedCornerShape(WalunaShapes.Pill))
                                .background(WalunaColors.Green.copy(alpha = 0.14f))
                                .padding(horizontal = 7.dp, vertical = 2.dp),
                        )
                    }
                }
                Text(listOf(plugin.version, plugin.author).filter(String::isNotBlank).joinToString(" · "), color = WalunaColors.TextFaint, style = WalunaTypography.Micro, modifier = Modifier.padding(top = 2.dp))
            }
            WalunaSwitch(checked = plugin.enabled, enabled = !busy, onCheckedChange = { onToggle() })
        }
        if (plugin.description.isNotBlank()) {
            Text(plugin.description, color = WalunaColors.TextMuted, style = WalunaTypography.Micro, maxLines = 2)
        }
        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                plugin.lastError ?: plugin.runtimeStatus.ifBlank { if (plugin.enabled) "Ativo" else "Desativado" },
                color = if (plugin.lastError != null) WalunaColors.Red else WalunaColors.TextFaint,
                style = WalunaTypography.Micro,
                modifier = Modifier.weight(1f),
            )
            if (onUpdate != null) {
                WalunaPrimaryPill("Atualizar", enabled = !busy, onClick = onUpdate)
            }
            if (onSyncPack != null && plugin.enabled) {
                WalunaSecondaryPill("Sincronizar", enabled = !busy, onClick = onSyncPack)
            }
            WalunaSecondaryPill("Desinstalar", tint = WalunaColors.Red, enabled = !busy, onClick = onUninstall)
        }
    }
}

@Composable
private fun RepoRowCard(repo: MarketplaceRepoDto, busy: Boolean, onRemove: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(WalunaColors.Surface)
            .padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Text(repo.name.ifBlank { "Repositório" }, color = WalunaColors.Text, style = WalunaTypography.CardTitle)
            Text(repo.url, color = WalunaColors.TextFaint, style = WalunaTypography.Micro, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 3.dp))
        }
        Box(
            Modifier.size(34.dp).clip(RoundedCornerShape(10.dp)).background(Color.White.copy(alpha = 0.05f))
                .walunaPressable(enabled = !busy, pressedScale = .92f, onClick = onRemove),
            contentAlignment = Alignment.Center,
        ) {
            WalunaGlyph(WalunaIcon.TRASH, Modifier.size(14.dp), WalunaColors.Red)
        }
    }
}
