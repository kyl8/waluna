package dev.kyl8.waluna.mobile.ui.settings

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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.BuildConfig
import dev.kyl8.waluna.mobile.R
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.core.network.DiscoveredServer
import dev.kyl8.waluna.mobile.core.network.ServerAddress
import dev.kyl8.waluna.mobile.core.network.ServerSelectionPolicy
import dev.kyl8.waluna.mobile.core.network.WalunaServerDiscovery
import dev.kyl8.waluna.mobile.data.local.NativePreferences
import dev.kyl8.waluna.mobile.data.local.PlayerEnginePreference
import dev.kyl8.waluna.mobile.data.local.WalunaPreferences
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepository
import dev.kyl8.waluna.mobile.ui.components.WalunaPrimaryPill
import dev.kyl8.waluna.mobile.ui.components.WalunaSecondaryPill
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import dev.kyl8.waluna.mobile.ui.components.WalunaSubHeader
import dev.kyl8.waluna.mobile.ui.components.WalunaSwitch
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import dev.kyl8.waluna.mobile.ui.notifications.MobileNotificationsHub
import kotlinx.coroutines.launch
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject

@Composable
fun SettingsScreen(
    onBack: () -> Unit,
    onDisconnect: () -> Unit,
    preferences: WalunaPreferences = koinInject(),
    discovery: WalunaServerDiscovery = koinInject(),
    repository: WalunaRepository = koinInject(),
    notificationsHub: MobileNotificationsHub = koinInject(),
    viewModel: SettingsViewModel = koinViewModel(),
) {
    val prefs by preferences.state.collectAsStateWithLifecycle(initialValue = NativePreferences())
    val state by viewModel.state.collectAsStateWithLifecycle()
    val notifState by notificationsHub.state.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var servers by remember { mutableStateOf<List<DiscoveredServer>>(emptyList()) }
    var scanningServers by remember { mutableStateOf(false) }
    var manualInput by remember { mutableStateOf("") }
    var serverMessage by remember { mutableStateOf<String?>(null) }

    fun scanServers() {
        if (scanningServers) return
        scanningServers = true
        serverMessage = null
        scope.launch {
            val allSaved = buildSet {
                addAll(prefs.savedServerUrls)
                if (prefs.serverUrl.isNotBlank()) add(prefs.serverUrl)
            }
            val found = discovery.discoverAll(savedUrls = allSaved, context = context)
            servers = found
            scanningServers = false
        }
    }

    LaunchedEffect(Unit) { scanServers() }
    LaunchedEffect(state.settings?.cosmetics) {
        val remote = state.settings?.cosmetics ?: return@LaunchedEffect
        if (prefs.enableProfileCosmetics != remote.enableProfileCosmetics) {
            preferences.setEnableProfileCosmetics(remote.enableProfileCosmetics)
        }
        if (prefs.animateCosmeticsOnHoverOnly != remote.animateCosmeticsOnHoverOnly) {
            preferences.setAnimateCosmeticsOnHoverOnly(remote.animateCosmeticsOnHoverOnly)
        }
    }

    Column(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        WalunaSubHeader(title = "Configurações", onBack = onBack)

        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp, 8.dp, 16.dp, 40.dp),
            verticalArrangement = Arrangement.spacedBy(22.dp),
        ) {
            state.error?.takeIf { state.settings != null }?.let { message ->
                item {
                    Text(
                        message,
                        color = WalunaColors.Red,
                        style = WalunaTypography.Meta,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(WalunaColors.Red.copy(alpha = 0.12f))
                            .padding(12.dp),
                    )
                }
            }

            item {
                SettingsGroup("Conteúdo") {
                    val settings = state.settings
                    when {
                        state.loading && settings == null -> SettingsContentSkeleton()
                        settings != null -> {
                            SettingsToggle(
                                title = "Ocultar conteúdo adulto",
                                description = "Remove títulos adultos do catálogo e recomendações.",
                                checked = settings.content.hideAdultContent,
                                enabled = !state.saving,
                                onChange = viewModel::setHideAdultContent,
                            )
                            SettingsDivider()
                            SettingsToggle(
                                title = "Streaming por sources",
                                description = "Resolve episódios nas sources habilitadas do servidor.",
                                checked = settings.content.enableStreaming,
                                enabled = !state.saving,
                                onChange = viewModel::setEnableStreaming,
                            )
                            SettingsDivider()
                            Column(Modifier.padding(vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                Text("Áudio preferido", color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    listOf("sub" to "Legendado", "dub" to "Dublado", "auto" to "Auto").forEach { (value, label) ->
                                        SettingsChoice(
                                            label = label,
                                            selected = settings.content.preferredAudio == value,
                                            enabled = !state.saving,
                                            modifier = Modifier.weight(1f),
                                        ) { viewModel.setPreferredAudio(value) }
                                    }
                                }
                            }
                        }
                        else -> Text(
                            state.error ?: "Não foi possível carregar as configurações.",
                            color = WalunaColors.TextMuted,
                            style = WalunaTypography.Body,
                            modifier = Modifier.fillMaxWidth().walunaPressable(onClick = viewModel::refresh).padding(vertical = 18.dp),
                        )
                    }
                }
            }

            item {
                SettingsGroup("Metadados e APIs") {
                    var tmdbInput by remember { mutableStateOf("") }
                    var fanartInput by remember { mutableStateOf("") }
                    var nekobtInput by remember { mutableStateOf("") }
                    Column(Modifier.padding(vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        Text(
                            "Configure chaves opcionais no servidor ativo para sinopses em PT-BR, clearlogos, banners e releases via nekoBT.",
                            color = WalunaColors.TextFaint,
                            style = WalunaTypography.Micro,
                        )

                        state.apiKeyFeedback?.let { msg ->
                            Text(
                                msg,
                                color = if (state.apiKeyIsError) WalunaColors.Red else WalunaColors.Green,
                                style = WalunaTypography.Micro,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(
                                        (if (state.apiKeyIsError) WalunaColors.Red else WalunaColors.Green)
                                            .copy(alpha = 0.12f),
                                    )
                                    .padding(horizontal = 10.dp, vertical = 8.dp),
                            )
                        }

                        ApiKeyConfigRow(
                            title = "TMDB",
                            description = "Sinopses e títulos em PT-BR, miniaturas de episódios e backdrops.",
                            configured = state.apiKeys.tmdb,
                            value = tmdbInput,
                            onValueChange = { tmdbInput = it },
                            busy = state.apiKeyBusy != null,
                            onTest = { viewModel.testApiKey("tmdb", tmdbInput) },
                            onSave = { viewModel.saveApiKey("tmdb", tmdbInput) { tmdbInput = "" } },
                            onRemove = { viewModel.removeApiKey("tmdb") },
                        )

                        SettingsDivider()

                        ApiKeyConfigRow(
                            title = "Fanart.tv",
                            description = "Clearlogos oficiais, artes limpas e banners em alta resolução.",
                            configured = state.apiKeys.fanartTv,
                            value = fanartInput,
                            onValueChange = { fanartInput = it },
                            busy = state.apiKeyBusy != null,
                            onTest = { viewModel.testApiKey("fanarttv", fanartInput) },
                            onSave = { viewModel.saveApiKey("fanarttv", fanartInput) { fanartInput = "" } },
                            onRemove = { viewModel.removeApiKey("fanarttv") },
                        )

                        SettingsDivider()

                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Provedor de torrents", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                SettingsChoice(
                                    label = "nekoBT",
                                    selected = state.torrentProvider.provider == "nekobt",
                                    enabled = state.apiKeyBusy == null,
                                    modifier = Modifier.weight(1f),
                                ) { viewModel.setTorrentProvider("nekobt") }
                                SettingsChoice(
                                    label = "Nyaa",
                                    selected = state.torrentProvider.provider != "nekobt",
                                    enabled = state.apiKeyBusy == null,
                                    modifier = Modifier.weight(1f),
                                ) { viewModel.setTorrentProvider("nyaa") }
                            }
                        }

                        ApiKeyConfigRow(
                            title = "nekoBT",
                            description = "API key para busca de torrents e calendário de releases em tempo real.",
                            configured = state.torrentProvider.nekobt.apiKeyConfigured,
                            value = nekobtInput,
                            onValueChange = { nekobtInput = it },
                            busy = state.apiKeyBusy != null,
                            onTest = { viewModel.testNekoBtKey(nekobtInput) },
                            onSave = { viewModel.saveNekoBtKey(nekobtInput) { nekobtInput = "" } },
                            onRemove = { viewModel.removeNekoBtKey() },
                        )
                    }
                }
            }

            item {
                SettingsGroup("Cosméticos de perfil") {
                    val enableCosmetics = state.settings?.cosmetics?.enableProfileCosmetics ?: prefs.enableProfileCosmetics
                    val hoverOnly = state.settings?.cosmetics?.animateCosmeticsOnHoverOnly ?: prefs.animateCosmeticsOnHoverOnly
                    SettingsToggle(
                        title = "Cosméticos de perfil e decorações de avatar",
                        description = "Desligar remove decorações, oculta pickers e pausa sincronização de pacotes sem apagar nada salvo.",
                        checked = enableCosmetics,
                        enabled = !state.saving,
                        onChange = { enabled ->
                            scope.launch { preferences.setEnableProfileCosmetics(enabled) }
                            viewModel.setEnableProfileCosmetics(enabled)
                        },
                    )
                    if (enableCosmetics) {
                        SettingsDivider()
                        SettingsToggle(
                            title = "Animar cosméticos apenas em foco/hover",
                            description = "Usa imagem estática em repouso quando disponível e respeita movimento reduzido do sistema.",
                            checked = hoverOnly,
                            enabled = !state.saving,
                            onChange = { enabled ->
                                scope.launch { preferences.setAnimateCosmeticsOnHoverOnly(enabled) }
                                viewModel.setAnimateCosmeticsOnHoverOnly(enabled)
                            },
                        )
                    }
                }
            }

            item {
                SettingsGroup("Trilhas sonoras (kara.moe)") {
                    val ostEnabled = state.settings?.ost?.enableOstPlayer ?: true
                    val ostLimitMb = state.settings?.ost?.ostCacheMaxMb ?: 500
                    val ostStats = state.ostCacheStats
                    val usedMb = (ostStats.totalBytes.toDouble() / (1024.0 * 1024.0))
                    val usedLabel = if (usedMb >= 1.0) String.format("%.1f MB", usedMb) else "${(ostStats.totalBytes / 1024L).coerceAtLeast(0L)} KB"

                    SettingsToggle(
                        title = "Ativar aba Música",
                        description = "Exibe aberturas, encerramentos e faixas via kara.moe com reprodução sob demanda.",
                        checked = ostEnabled,
                        enabled = !state.saving,
                        onChange = viewModel::setEnableOstPlayer,
                    )
                    if (ostEnabled) {
                        SettingsDivider()
                        Column(Modifier.padding(vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Limite do cache em disco", color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                            Text("Faixas reproduzidas são salvas localmente (LRU).", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                listOf(
                                    0 to "Stream",
                                    250 to "250M",
                                    500 to "500M",
                                    1024 to "1G",
                                    2048 to "2G",
                                ).forEach { (mb, label) ->
                                    SettingsChoice(
                                        label = label,
                                        selected = ostLimitMb == mb,
                                        enabled = !state.saving,
                                        modifier = Modifier.weight(1f),
                                    ) { viewModel.setOstCacheMaxMb(mb) }
                                }
                            }
                        }
                    }
                    SettingsDivider()
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text("Cache de trilhas", color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                            Text(
                                "$usedLabel em cache · ${ostStats.trackCount} faixas",
                                color = WalunaColors.TextFaint,
                                style = WalunaTypography.Micro,
                            )
                        }
                        WalunaSecondaryPill(
                            label = if (state.clearingOstCache) "Limpando..." else "Limpar",
                            enabled = !state.clearingOstCache,
                            onClick = viewModel::clearOstCache,
                        )
                    }
                }
            }

            item {
                SettingsGroup("Aparência") {
                    SettingsToggle(
                        title = "Modo Debug (FPS)",
                        description = "Mostra FPS em tempo real, taxa da tela (Hz), frame time e jank.",
                        checked = prefs.mobileDebugMode,
                        enabled = true,
                        onChange = { enabled ->
                            scope.launch { preferences.setMobileDebugMode(enabled) }
                        },
                    )
                }
            }

            item {
                SettingsGroup("Player") {
                    state.settings?.let { settings ->
                        SettingsToggle(
                            title = "Reprodução automática",
                            description = "Abre o próximo episódio quando o atual terminar.",
                            checked = settings.playback.autoplay,
                            enabled = !state.saving,
                            onChange = viewModel::setAutoplay,
                        )
                        SettingsDivider()
                    }
                    Column(Modifier.padding(vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Motor de reprodução", color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                        Text("Interface e controles permanecem idênticos.", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
                        Spacer(Modifier.height(2.dp))
                        PlayerChoice(
                            title = "libmpv (Recomendado)",
                            description = "Mais rápido, legendas ASS e posição dinâmica",
                            selected = prefs.playerEngine == PlayerEnginePreference.LIBMPV,
                        ) { scope.launch { preferences.setPlayerEngine(PlayerEnginePreference.LIBMPV) } }
                        PlayerChoice(
                            title = "libVLC",
                            description = "Alternativa de compatibilidade",
                            selected = prefs.playerEngine == PlayerEnginePreference.LIBVLC,
                        ) { scope.launch { preferences.setPlayerEngine(PlayerEnginePreference.LIBVLC) } }
                    }
                }
            }

            item {
                SettingsGroup("Servidores") {
                    Column(Modifier.padding(vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        // Active connection badge (e.g. "Desktop • 12ms" or "Celular • 2ms")
                        Row(
                            Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text("Conexão ativa", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
                                val badge = buildString {
                                    append(prefs.activeServerOrigin.ifBlank { "Servidor" })
                                    if (prefs.activeServerPingMs > 0) append(" • ${prefs.activeServerPingMs}ms")
                                }
                                Text(
                                    badge,
                                    color = WalunaColors.Text,
                                    style = WalunaTypography.CardTitle,
                                    modifier = Modifier.padding(top = 2.dp),
                                )
                                Text(
                                    prefs.serverUrl.ifBlank { "Não configurado" },
                                    color = WalunaColors.TextMuted,
                                    style = WalunaTypography.Micro,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            WalunaSecondaryPill(
                                label = if (scanningServers) "Buscando..." else "Buscar",
                                enabled = !scanningServers,
                                onClick = { scanServers() },
                            )
                        }

                        // Selection mode: Auto (lowest latency) vs Manual
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("Modo de seleção", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                SettingsChoice(
                                    label = "Automático",
                                    selected = prefs.serverSelectionMode != "manual",
                                    enabled = true,
                                    modifier = Modifier.weight(1f),
                                ) {
                                    scope.launch {
                                        preferences.setServerSelectionMode("auto")
                                        val best = ServerSelectionPolicy.chooseBest(servers, mode = "auto")
                                        if (best != null && best.url != prefs.serverUrl) {
                                            preferences.setActiveServerMeta(best.url, best.name, best.origin.shortLabel, best.pingMs?.toInt())
                                            repository.clearSessionCache()
                                            viewModel.refresh()
                                        }
                                    }
                                }
                                SettingsChoice(
                                    label = "Manual",
                                    selected = prefs.serverSelectionMode == "manual",
                                    enabled = true,
                                    modifier = Modifier.weight(1f),
                                ) {
                                    scope.launch { preferences.setServerSelectionMode("manual") }
                                }
                            }
                        }

                        // Discovered & saved servers list
                        if (servers.isNotEmpty()) {
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                servers.forEach { server ->
                                    val isCurrent = server.url.trimEnd('/').equals(prefs.serverUrl.trimEnd('/'), ignoreCase = true)
                                    Row(
                                        Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(12.dp))
                                            .background(if (isCurrent) WalunaColors.SurfaceRaised else Color.White.copy(alpha = 0.03f))
                                            .padding(horizontal = 12.dp, vertical = 10.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                                    ) {
                                        Box(
                                            Modifier
                                                .size(8.dp)
                                                .clip(CircleShape)
                                                .background(if (server.online) WalunaColors.Green else WalunaColors.TextFaint),
                                        )
                                        Column(Modifier.weight(1f)) {
                                            Row(
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                            ) {
                                                Text(
                                                    server.name,
                                                    color = WalunaColors.Text,
                                                    style = WalunaTypography.CardTitle,
                                                    maxLines = 1,
                                                    overflow = TextOverflow.Ellipsis,
                                                )
                                                Text(
                                                    server.origin.label,
                                                    color = WalunaColors.TextMuted,
                                                    style = WalunaTypography.Micro,
                                                    modifier = Modifier
                                                        .clip(RoundedCornerShape(6.dp))
                                                        .background(Color.White.copy(alpha = 0.07f))
                                                        .padding(horizontal = 6.dp, vertical = 2.dp),
                                                )
                                            }
                                            Text(
                                                if (server.online) "${server.url} · ${server.pingMs ?: 0}ms" else "${server.url} · Offline",
                                                color = WalunaColors.TextFaint,
                                                style = WalunaTypography.Micro,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                                modifier = Modifier.padding(top = 2.dp),
                                            )
                                        }
                                        if (isCurrent) {
                                            Text("Ativo", color = WalunaColors.Green, style = WalunaTypography.Micro)
                                        } else if (server.online) {
                                            WalunaPrimaryPill(
                                                label = "Usar",
                                                onClick = {
                                                    scope.launch {
                                                        preferences.setServerSelectionMode("manual")
                                                        preferences.setActiveServerMeta(
                                                            url = server.url,
                                                            name = server.name,
                                                            origin = server.origin.shortLabel,
                                                            pingMs = server.pingMs?.toInt(),
                                                        )
                                                        repository.clearSessionCache()
                                                        viewModel.refresh()
                                                        serverMessage = "Conectado em ${server.name} (${server.pingMs ?: 0}ms)"
                                                    }
                                                },
                                            )
                                        }
                                    }
                                }
                            }
                        }

                        // Add manual server by IP/URL
                        Row(
                            Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            BasicTextField(
                                value = manualInput,
                                onValueChange = { manualInput = it },
                                singleLine = true,
                                cursorBrush = SolidColor(WalunaColors.Text),
                                textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 13.sp),
                                modifier = Modifier
                                    .weight(1f)
                                    .height(40.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(Color.White.copy(alpha = 0.05f))
                                    .padding(horizontal = 12.dp, vertical = 10.dp),
                                decorationBox = { inner ->
                                    Box(contentAlignment = Alignment.CenterStart) {
                                        if (manualInput.isBlank()) Text("IP ou URL (ex: 192.168.1.10:8080)", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
                                        inner()
                                    }
                                },
                            )
                            WalunaSecondaryPill(
                                label = "Adicionar",
                                enabled = manualInput.isNotBlank(),
                                onClick = {
                                    scope.launch {
                                        runCatching { ServerAddress.parse(manualInput) }
                                            .onSuccess { normalized ->
                                                preferences.addSavedServer(normalized)
                                                manualInput = ""
                                                scanServers()
                                            }
                                            .onFailure {
                                                serverMessage = it.message ?: "Endereço inválido"
                                            }
                                    }
                                },
                            )
                        }

                        serverMessage?.let { msg ->
                            Text(msg, color = WalunaColors.TextSecondary, style = WalunaTypography.Micro)
                        }

                        WalunaSecondaryPill("Desconectar", tint = WalunaColors.Red, onClick = onDisconnect)
                    }
                }
            }

            item {
                val uriHandler = LocalUriHandler.current
                SettingsGroup("Atualização do App") {
                    Column(Modifier.padding(vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(
                            Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text("Waluna Android", color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                                Text(
                                    notifState.appUpdate?.let { "Nova versão v${it.version} disponível" }
                                        ?: "Versão atual: v${BuildConfig.VERSION_NAME}",
                                    color = if (notifState.appUpdate != null) WalunaColors.Green else WalunaColors.TextFaint,
                                    style = WalunaTypography.Micro,
                                    modifier = Modifier.padding(top = 2.dp),
                                )
                            }
                            WalunaSecondaryPill(
                                label = if (notifState.checking) "Verificando..." else "Verificar",
                                enabled = !notifState.checking,
                                onClick = { scope.launch { notificationsHub.checkAll(silent = false) } },
                            )
                        }
                        notifState.feedback?.let { msg ->
                            Text(msg, color = WalunaColors.TextSecondary, style = WalunaTypography.Micro)
                        }
                        notifState.appUpdate?.let { rel ->
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                WalunaPrimaryPill(
                                    label = "Baixar APK v${rel.version}",
                                    modifier = Modifier.weight(1f),
                                    onClick = { runCatching { uriHandler.openUri(rel.clientApkUrl ?: rel.releaseUrl) } },
                                )
                                if (rel.serverApkUrl != null) {
                                    WalunaSecondaryPill(
                                        label = "Server APK",
                                        onClick = { runCatching { uriHandler.openUri(rel.serverApkUrl) } },
                                    )
                                }
                            }
                        }
                    }
                }
            }

            item {
                val uriHandler = LocalUriHandler.current
                Column(
                    Modifier.fillMaxWidth().padding(top = 6.dp, bottom = 8.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(7.dp),
                    ) {
                        Icon(
                            painter = painterResource(R.drawable.ic_waluna_mark),
                            contentDescription = null,
                            tint = WalunaColors.TextMuted,
                            modifier = Modifier.size(16.dp),
                        )
                        Text("Waluna v${BuildConfig.VERSION_NAME}", color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
                    }
                    Text(
                        "github.com/kyl8/waluna",
                        color = WalunaColors.TextMuted,
                        style = WalunaTypography.Meta,
                        modifier = Modifier
                            .padding(top = 6.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .walunaPressable { runCatching { uriHandler.openUri("https://github.com/kyl8/waluna") } }
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun ApiKeyConfigRow(
    title: String,
    description: String,
    configured: Boolean,
    value: String,
    onValueChange: (String) -> Unit,
    busy: Boolean,
    onTest: () -> Unit,
    onSave: () -> Unit,
    onRemove: () -> Unit,
) {
    var reveal by remember { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column(Modifier.weight(1f).padding(end = 8.dp)) {
                Text(title, color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                Text(description, color = WalunaColors.TextFaint, style = WalunaTypography.Micro, modifier = Modifier.padding(top = 2.dp))
            }
            Text(
                if (configured) "Ativa" else "Opcional",
                color = if (configured) WalunaColors.Green else WalunaColors.TextMuted,
                style = WalunaTypography.Micro,
                modifier = Modifier
                    .clip(RoundedCornerShape(WalunaShapes.Pill))
                    .background(if (configured) WalunaColors.Green.copy(alpha = 0.14f) else Color.White.copy(alpha = 0.06f))
                    .padding(horizontal = 9.dp, vertical = 4.dp),
            )
        }
        Row(
            Modifier
                .fillMaxWidth()
                .height(40.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(Color.White.copy(alpha = 0.05f))
                .padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            BasicTextField(
                value = value,
                onValueChange = onValueChange,
                singleLine = true,
                visualTransformation = if (reveal) VisualTransformation.None else PasswordVisualTransformation(),
                cursorBrush = SolidColor(WalunaColors.Text),
                textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 13.sp),
                modifier = Modifier.weight(1f),
                decorationBox = { inner ->
                    Box(contentAlignment = Alignment.CenterStart) {
                        if (value.isBlank()) {
                            Text(
                                if (configured) "Nova chave para substituir..." else "Cole sua API key...",
                                color = WalunaColors.TextFaint,
                                style = WalunaTypography.Micro,
                            )
                        }
                        inner()
                    }
                },
            )
            if (value.isNotBlank()) {
                Text(
                    if (reveal) "Ocultar" else "Ver",
                    color = WalunaColors.TextMuted,
                    style = WalunaTypography.Micro,
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .walunaPressable { reveal = !reveal }
                        .padding(horizontal = 6.dp, vertical = 4.dp),
                )
            }
        }
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            WalunaSecondaryPill(
                label = "Testar",
                enabled = !busy && value.isNotBlank(),
                onClick = onTest,
            )
            WalunaPrimaryPill(
                label = "Salvar",
                enabled = !busy && value.isNotBlank(),
                onClick = onSave,
            )
            Spacer(Modifier.weight(1f))
            if (configured) {
                WalunaSecondaryPill(
                    label = "Remover",
                    tint = WalunaColors.Red,
                    enabled = !busy,
                    onClick = onRemove,
                )
            }
        }
    }
}

@Composable
private fun SettingsGroup(title: String, content: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(title, color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(start = 4.dp))
        Column(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(18.dp))
                .background(WalunaColors.Surface)
                .padding(horizontal = 16.dp, vertical = 4.dp),
        ) {
            content()
        }
    }
}

@Composable
private fun SettingsContentSkeleton() {
    Column(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
        repeat(2) { index ->
            Row(Modifier.fillMaxWidth().height(68.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    WalunaSkeleton(Modifier.fillMaxWidth(.58f).height(15.dp))
                    WalunaSkeleton(Modifier.padding(top = 8.dp).fillMaxWidth(.82f).height(11.dp))
                }
                WalunaSkeleton(Modifier.width(44.dp).height(24.dp))
            }
            if (index == 0) SettingsDivider()
        }
    }
}

@Composable
private fun SettingsToggle(
    title: String,
    description: String,
    checked: Boolean,
    enabled: Boolean,
    onChange: (Boolean) -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .walunaPressable(enabled = enabled, pressedScale = .99f) { onChange(!checked) }
            .padding(vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f).padding(end = 14.dp)) {
            Text(title, color = WalunaColors.Text, style = WalunaTypography.CardTitle)
            Text(description, color = WalunaColors.TextFaint, style = WalunaTypography.Micro, modifier = Modifier.padding(top = 3.dp))
        }
        WalunaSwitch(checked = checked, enabled = enabled, onCheckedChange = onChange)
    }
}

@Composable
private fun SettingsChoice(label: String, selected: Boolean, enabled: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Text(
        label,
        color = if (selected) WalunaColors.Background else WalunaColors.TextMuted,
        style = WalunaTypography.Meta,
        textAlign = TextAlign.Center,
        modifier = modifier
            .clip(RoundedCornerShape(WalunaShapes.Pill))
            .background(if (selected) WalunaColors.Accent else Color.White.copy(alpha = 0.05f))
            .walunaPressable(enabled = enabled, pressedScale = .96f, onClick = onClick)
            .padding(horizontal = 8.dp, vertical = 9.dp),
    )
}

@Composable
private fun SettingsDivider() {
    Box(Modifier.fillMaxWidth().height(1.dp).background(WalunaColors.Hairline))
}

@Composable
private fun PlayerChoice(title: String, description: String, selected: Boolean, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(if (selected) Color.White.copy(alpha = 0.07f) else Color.White.copy(alpha = 0.025f))
            .walunaPressable(pressedScale = .985f, onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier
                .size(18.dp)
                .clip(CircleShape)
                .background(if (selected) WalunaColors.Accent else Color.White.copy(alpha = 0.1f)),
            contentAlignment = Alignment.Center,
        ) {
            if (selected) Box(Modifier.size(7.dp).clip(CircleShape).background(WalunaColors.Background))
        }
        Column(Modifier.padding(start = 12.dp)) {
            Text(title, color = WalunaColors.Text, style = WalunaTypography.CardTitle)
            Text(description, color = WalunaColors.TextFaint, style = WalunaTypography.Micro, modifier = Modifier.padding(top = 2.dp))
        }
    }
}
