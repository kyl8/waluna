package dev.kyl8.waluna.mobile.ui.profiles

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.ApiKeyStatusDto
import dev.kyl8.waluna.mobile.domain.model.ProfileBannerGroupDto
import dev.kyl8.waluna.mobile.domain.model.ProfileBannerSearchItemDto
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import dev.kyl8.waluna.mobile.ui.components.WalunaSecondaryPill
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
internal fun ProfileBannerPicker(
    groups: List<ProfileBannerGroupDto>,
    selectedBanner: String?,
    syncingPack: Boolean,
    onSyncPack: () -> Unit,
    onSearchOnline: suspend (String) -> Pair<ApiKeyStatusDto, List<ProfileBannerSearchItemDto>>,
    onSelect: (String?) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    val totalPacks = remember(groups) { groups.sumOf { it.banners.size } }

    Column(Modifier.fillMaxWidth().padding(top = 6.dp)) {
        Text("Banner", color = WalunaColors.TextMuted, style = WalunaTypography.Meta)
        Row(
            Modifier
                .fillMaxWidth()
                .padding(top = 8.dp)
                .clip(RoundedCornerShape(16.dp))
                .background(WalunaColors.Surface)
                .clickable { open = true }
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier
                    .width(86.dp)
                    .height(48.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(WalunaColors.SurfaceRaised),
                contentAlignment = Alignment.Center,
            ) {
                if (!selectedBanner.isNullOrBlank()) {
                    WalunaImage(
                        url = selectedBanner,
                        contentDescription = "Banner selecionado",
                        modifier = Modifier.fillMaxSize(),
                        contentScale = ContentScale.Crop,
                        proxyRemote = true,
                    )
                } else {
                    WalunaGlyph(WalunaIcon.SPARKLES, Modifier.size(16.dp), WalunaColors.TextFaint)
                }
            }
            Column(Modifier.weight(1f).padding(horizontal = 14.dp)) {
                Text("Escolher banner", color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                Text(
                    if (totalPacks > 0) "$totalPacks no pacote + busca TMDB/Fanart.tv" else "Pacote cr_banners + busca TMDB/Fanart.tv",
                    color = WalunaColors.TextFaint,
                    style = WalunaTypography.Micro,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 3.dp),
                )
            }
            WalunaGlyph(WalunaIcon.CHEVRON_RIGHT, Modifier.size(16.dp), WalunaColors.TextMuted)
        }
    }

    if (open) {
        BannerPickerDialog(
            groups = groups,
            current = selectedBanner,
            syncingPack = syncingPack,
            onSyncPack = onSyncPack,
            onSearchOnline = onSearchOnline,
            onDismiss = { open = false },
            onApply = {
                onSelect(it)
                open = false
            },
        )
    }
}

private enum class BannerPickerTab(val label: String) {
    PACKS("Pacotes"),
    SEARCH("Buscar (TMDB / Fanart)"),
}

@Composable
private fun BannerPickerDialog(
    groups: List<ProfileBannerGroupDto>,
    current: String?,
    syncingPack: Boolean,
    onSyncPack: () -> Unit,
    onSearchOnline: suspend (String) -> Pair<ApiKeyStatusDto, List<ProfileBannerSearchItemDto>>,
    onDismiss: () -> Unit,
    onApply: (String?) -> Unit,
) {
    var tab by remember { mutableStateOf(BannerPickerTab.PACKS) }
    var selection by remember(current) { mutableStateOf(current) }
    var packFilter by remember { mutableStateOf("") }
    var onlineQuery by remember { mutableStateOf("") }
    var onlineLoading by remember { mutableStateOf(false) }
    var onlineProviders by remember { mutableStateOf<ApiKeyStatusDto?>(null) }
    var onlineResults by remember { mutableStateOf<List<ProfileBannerSearchItemDto>>(emptyList()) }
    val scope = rememberCoroutineScope()

    val filteredGroups = remember(groups, packFilter) {
        val term = packFilter.trim().lowercase()
        if (term.isBlank()) groups else groups.mapNotNull { group ->
            val matchesTitle = group.title.lowercase().contains(term)
            val items = if (matchesTitle) group.banners else group.banners.filter { it.name.lowercase().contains(term) }
            group.copy(banners = items).takeIf { items.isNotEmpty() }
        }
    }

    LaunchedEffect(tab, onlineQuery) {
        if (tab != BannerPickerTab.SEARCH) return@LaunchedEffect
        val q = onlineQuery.trim()
        if (q.length < 2) {
            onlineResults = emptyList()
            onlineLoading = false
            return@LaunchedEffect
        }
        delay(350)
        onlineLoading = true
        runCatching { onSearchOnline(q) }
            .onSuccess { (providers, items) ->
                onlineProviders = providers
                onlineResults = items
                onlineLoading = false
            }
            .onFailure {
                onlineLoading = false
            }
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        Column(
            Modifier
                .fillMaxSize()
                .background(WalunaColors.Background)
                .statusBarsPadding()
                .navigationBarsPadding(),
        ) {
            Row(
                Modifier.fillMaxWidth().height(68.dp).padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Banner do perfil", color = WalunaColors.Text, style = WalunaTypography.Section)
                Spacer(Modifier.weight(1f))
                Text(
                    "Cancelar",
                    color = WalunaColors.TextMuted,
                    style = WalunaTypography.Meta,
                    modifier = Modifier.clickable(onClick = onDismiss).padding(12.dp),
                )
                Text(
                    "Aplicar",
                    color = WalunaColors.Background,
                    style = WalunaTypography.CardTitle,
                    modifier = Modifier
                        .clip(RoundedCornerShape(12.dp))
                        .background(WalunaColors.Text)
                        .clickable { onApply(selection) }
                        .padding(horizontal = 16.dp, vertical = 10.dp),
                )
            }

            // Preview strip
            Box(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
                    .height(104.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .background(WalunaColors.Surface),
                contentAlignment = Alignment.Center,
            ) {
                if (!selection.isNullOrBlank()) {
                    WalunaImage(
                        url = selection,
                        contentDescription = "Prévia do banner",
                        modifier = Modifier.fillMaxSize(),
                        contentScale = ContentScale.Crop,
                        proxyRemote = true,
                    )
                } else {
                    Text("Sem banner selecionado", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
                }
            }

            // Mode switcher
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                BannerPickerTab.entries.forEach { item ->
                    val active = tab == item
                    Text(
                        item.label,
                        color = if (active) WalunaColors.Background else WalunaColors.TextMuted,
                        style = WalunaTypography.Meta,
                        textAlign = TextAlign.Center,
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(WalunaShapes.Pill))
                            .background(if (active) WalunaColors.Accent else WalunaColors.Surface)
                            .walunaPressable(pressedScale = .96f) { tab = item }
                            .padding(vertical = 9.dp, horizontal = 8.dp),
                    )
                }
            }

            if (tab == BannerPickerTab.PACKS) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    BasicTextField(
                        value = packFilter,
                        onValueChange = { packFilter = it },
                        singleLine = true,
                        cursorBrush = SolidColor(WalunaColors.Text),
                        textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 14.sp),
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(12.dp))
                            .background(WalunaColors.SurfaceRaised)
                            .padding(horizontal = 14.dp, vertical = 11.dp),
                        decorationBox = { inner ->
                            Box {
                                if (packFilter.isBlank()) Text("Filtrar pacote cr_banners...", color = WalunaColors.TextFaint, style = WalunaTypography.Body)
                                inner()
                            }
                        },
                    )
                    WalunaSecondaryPill(
                        label = if (syncingPack) "Baixando..." else "Sincronizar",
                        enabled = !syncingPack,
                        onClick = onSyncPack,
                    )
                }

                LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(top = 14.dp, bottom = 36.dp),
                    verticalArrangement = Arrangement.spacedBy(20.dp),
                ) {
                    if (filteredGroups.isEmpty()) {
                        item {
                            Column(
                                Modifier.fillMaxWidth().padding(28.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Text(
                                    if (groups.isEmpty()) "Instale o plugin CR Banners no Marketplace e clique em Sincronizar."
                                    else "Nenhum banner encontrado.",
                                    color = WalunaColors.TextMuted,
                                    style = WalunaTypography.Body,
                                    textAlign = TextAlign.Center,
                                )
                                if (groups.isEmpty()) {
                                    WalunaSecondaryPill(
                                        label = if (syncingPack) "Sincronizando..." else "Sincronizar CR Banners",
                                        enabled = !syncingPack,
                                        onClick = onSyncPack,
                                    )
                                }
                            }
                        }
                    }
                    items(filteredGroups, key = { "${it.sourcePlugin}:${it.title}" }) { group ->
                        Column {
                            Text(
                                group.title,
                                color = WalunaColors.Text,
                                style = WalunaTypography.Section,
                                modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
                            )
                            LazyRow(
                                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                items(group.banners, key = { it.id }) { banner ->
                                    val resolved = if (banner.id.startsWith("/") || banner.id.startsWith("http")) {
                                        banner.id
                                    } else {
                                        "/plugins/${group.sourcePlugin ?: "cr_banners"}/${banner.id.trimStart('/')}"
                                    }
                                    val selected = selection == resolved || selection == banner.id
                                    Box(
                                        Modifier
                                            .width(204.dp)
                                            .aspectRatio(16f / 9f)
                                            .clip(RoundedCornerShape(14.dp))
                                            .background(if (selected) WalunaColors.Accent else WalunaColors.Surface)
                                            .padding(if (selected) 2.5.dp else 0.dp)
                                            .clip(RoundedCornerShape(12.dp))
                                            .clickable { selection = resolved },
                                    ) {
                                        WalunaImage(
                                            url = resolved,
                                            contentDescription = banner.name,
                                            modifier = Modifier.fillMaxSize(),
                                            contentScale = ContentScale.Crop,
                                            proxyRemote = true,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            } else {
                BasicTextField(
                    value = onlineQuery,
                    onValueChange = { onlineQuery = it },
                    singleLine = true,
                    cursorBrush = SolidColor(WalunaColors.Text),
                    textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 14.sp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(WalunaColors.SurfaceRaised)
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    decorationBox = { inner ->
                        Box {
                            if (onlineQuery.isBlank()) Text("Buscar anime no TMDB / Fanart.tv (ex: Frieren)...", color = WalunaColors.TextFaint, style = WalunaTypography.Body)
                            inner()
                        }
                    },
                )

                LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(16.dp, 14.dp, 16.dp, 36.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    if (onlineLoading) {
                        item { Text("Buscando fundos limpos...", color = WalunaColors.TextMuted, style = WalunaTypography.Body) }
                    } else if (onlineProviders != null && !onlineProviders!!.tmdb && !onlineProviders!!.fanartTv) {
                        item {
                            Text(
                                "Configure sua chave do TMDB ou Fanart.tv em Configurações → Metadados (APIs) para buscar banners limpos por anime.",
                                color = WalunaColors.TextMuted,
                                style = WalunaTypography.Body,
                                modifier = Modifier.padding(vertical = 12.dp),
                            )
                        }
                    } else if (onlineQuery.trim().length >= 2 && onlineResults.isEmpty()) {
                        item {
                            Text("Nenhum fundo encontrado para \"${onlineQuery.trim()}\".", color = WalunaColors.TextMuted, style = WalunaTypography.Body)
                        }
                    } else {
                        items(onlineResults, key = { it.url }) { item ->
                            val selected = selection == item.url
                            Box(
                                Modifier
                                    .fillMaxWidth()
                                    .aspectRatio(16f / 9f)
                                    .clip(RoundedCornerShape(16.dp))
                                    .background(if (selected) WalunaColors.Accent else WalunaColors.Surface)
                                    .padding(if (selected) 2.5.dp else 0.dp)
                                    .clip(RoundedCornerShape(14.dp))
                                    .clickable {
                                        scope.launch { selection = item.url }
                                    },
                            ) {
                                WalunaImage(
                                    url = item.url,
                                    contentDescription = item.source,
                                    modifier = Modifier.fillMaxSize(),
                                    contentScale = ContentScale.Crop,
                                    proxyRemote = true,
                                )
                                Text(
                                    if (item.source.equals("fanarttv", true)) "Fanart.tv" else "TMDB",
                                    color = WalunaColors.Text,
                                    style = WalunaTypography.Micro,
                                    modifier = Modifier
                                        .align(Alignment.BottomEnd)
                                        .padding(10.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(Color.Black.copy(alpha = 0.65f))
                                        .padding(horizontal = 8.dp, vertical = 4.dp),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
