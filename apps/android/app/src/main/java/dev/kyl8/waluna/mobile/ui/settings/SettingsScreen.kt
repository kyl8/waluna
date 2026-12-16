package dev.kyl8.waluna.mobile.ui.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.BuildConfig
import dev.kyl8.waluna.mobile.R
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.data.local.PlayerEnginePreference
import dev.kyl8.waluna.mobile.data.local.WalunaPreferences
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import kotlinx.coroutines.launch
import org.koin.compose.koinInject
import org.koin.androidx.compose.koinViewModel

@Composable
fun SettingsScreen(
    onBack: () -> Unit,
    onDisconnect: () -> Unit,
    preferences: WalunaPreferences = koinInject(),
    viewModel: SettingsViewModel = koinViewModel(),
) {
    val prefs by preferences.state.collectAsStateWithLifecycle(initialValue = dev.kyl8.waluna.mobile.data.local.NativePreferences())
    val state by viewModel.state.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        Row(Modifier.fillMaxWidth().height(68.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(44.dp).clickable(onClick = onBack), contentAlignment = Alignment.Center) { WalunaGlyph(WalunaIcon.BACK, Modifier.size(18.dp), WalunaColors.Text) }
            Text("Configurações", color = WalunaColors.Text, style = WalunaTypography.Title)
        }
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp, 12.dp, 16.dp, 40.dp)) {
            state.error?.takeIf { state.settings != null }?.let { message ->
                item {
                    Text(
                        message,
                        color = WalunaColors.Red,
                        style = WalunaTypography.Meta,
                        modifier = Modifier.padding(bottom = 12.dp),
                    )
                }
            }
            item {
                Text("Conteúdo", color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
                Column(Modifier.padding(top = 10.dp).fillMaxWidth().background(WalunaColors.Surface, RoundedCornerShape(16.dp)).padding(horizontal = 16.dp, vertical = 8.dp)) {
                    val settings = state.settings
                    when {
                        state.loading && settings == null -> SettingsContentSkeleton()
                        settings != null -> {
                            SettingsToggle(
                                title = "Ocultar conteúdo adulto",
                                description = "Remove títulos adultos do catálogo e das recomendações.",
                                checked = settings.content.hideAdultContent,
                                enabled = !state.saving,
                                onChange = viewModel::setHideAdultContent,
                            )
                            SettingsDivider()
                            SettingsToggle(
                                title = "Streaming por sources",
                                description = "Permite resolver episódios nas sources habilitadas do servidor.",
                                checked = settings.content.enableStreaming,
                                enabled = !state.saving,
                                onChange = viewModel::setEnableStreaming,
                            )
                            SettingsDivider()
                            Text("Áudio preferido", color = WalunaColors.Text, style = WalunaTypography.CardTitle, modifier = Modifier.padding(top = 12.dp))
                            Row(Modifier.padding(top = 10.dp, bottom = 10.dp)) {
                                listOf("sub" to "Legendado", "dub" to "Dublado", "auto" to "Automático").forEach { (value, label) ->
                                    SettingsChoice(
                                        label = label,
                                        selected = settings.content.preferredAudio == value,
                                        enabled = !state.saving,
                                        modifier = Modifier.weight(1f),
                                    ) { viewModel.setPreferredAudio(value) }
                                }
                            }
                        }
                        else -> Text(
                            state.error ?: "Não foi possível carregar as configurações.",
                            color = WalunaColors.TextMuted,
                            style = WalunaTypography.Body,
                            modifier = Modifier.fillMaxWidth().clickable(onClick = viewModel::refresh).padding(vertical = 18.dp),
                        )
                    }
                }
            }
            item {
                Text("Player", color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 28.dp))
                Column(Modifier.padding(top = 10.dp).fillMaxWidth().background(WalunaColors.Surface, RoundedCornerShape(16.dp)).padding(16.dp)) {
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
                    Text("Motor de reprodução", color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                    Text("A interface e os controles permanecem os mesmos.", color = WalunaColors.TextMuted, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 5.dp, bottom = 14.dp))
                    PlayerChoice("libmpv (Recomendado)", "Mais rápido, legendas ASS e posição dinâmica acima da barra", prefs.playerEngine == PlayerEnginePreference.LIBMPV) { scope.launch { preferences.setPlayerEngine(PlayerEnginePreference.LIBMPV) } }
                    Spacer(Modifier.height(8.dp))
                    PlayerChoice("libVLC", "Alternativa de compatibilidade", prefs.playerEngine == PlayerEnginePreference.LIBVLC) { scope.launch { preferences.setPlayerEngine(PlayerEnginePreference.LIBVLC) } }
                }
            }
            item {
                Text("Servidor", color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 28.dp))
                Column(Modifier.padding(top = 10.dp).fillMaxWidth().background(WalunaColors.Surface, RoundedCornerShape(16.dp)).padding(16.dp)) {
                    Text("Endereço atual", color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                    Text(prefs.serverUrl.ifBlank { "Não configurado" }, color = WalunaColors.TextMuted, style = WalunaTypography.Body, modifier = Modifier.padding(top = 7.dp))
                    Text("Desconectar", color = WalunaColors.Text, style = WalunaTypography.CardTitle, modifier = Modifier.padding(top = 18.dp).border(1.dp, WalunaColors.Border, RoundedCornerShape(12.dp)).clickable(onClick = onDisconnect).padding(horizontal = 16.dp, vertical = 11.dp))
                }
            }
            item {
                val uriHandler = LocalUriHandler.current
                Column(
                    Modifier.fillMaxWidth().padding(top = 28.dp, bottom = 8.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Icon(
                            painter = painterResource(R.drawable.ic_waluna_mark),
                            contentDescription = null,
                            tint = WalunaColors.TextFaint,
                            modifier = Modifier.size(16.dp),
                        )
                        Text(
                            "Waluna v${BuildConfig.VERSION_NAME}",
                            color = WalunaColors.TextFaint,
                            style = WalunaTypography.Meta,
                        )
                    }
                    Text(
                        "github.com/kyl8/waluna",
                        color = WalunaColors.TextMuted,
                        style = WalunaTypography.Meta,
                        modifier = Modifier
                            .padding(top = 6.dp)
                            .clickable { runCatching { uriHandler.openUri("https://github.com/kyl8/waluna") } }
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun SettingsContentSkeleton() {
    Column(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
        repeat(2) { index ->
            Row(Modifier.fillMaxWidth().height(74.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    WalunaSkeleton(Modifier.fillMaxWidth(.58f).height(16.dp))
                    WalunaSkeleton(Modifier.padding(top = 8.dp).fillMaxWidth(.82f).height(12.dp))
                }
                WalunaSkeleton(Modifier.width(42.dp).height(24.dp))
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
        Modifier.fillMaxWidth().clickable(enabled = enabled) { onChange(!checked) }.padding(vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f).padding(end = 14.dp)) {
            Text(title, color = WalunaColors.Text, style = WalunaTypography.CardTitle)
            Text(description, color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 4.dp))
        }
        Box(
            Modifier.width(42.dp).height(24.dp).background(
                if (checked) WalunaColors.Text else WalunaColors.SurfaceRaised,
                CircleShape,
            ).padding(3.dp),
        ) {
            Box(
                Modifier.size(18.dp).align(if (checked) Alignment.CenterEnd else Alignment.CenterStart)
                    .background(if (checked) WalunaColors.Background else WalunaColors.TextFaint, CircleShape),
            )
        }
    }
}

@Composable
private fun SettingsChoice(label: String, selected: Boolean, enabled: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Text(
        label,
        color = if (selected) WalunaColors.Background else WalunaColors.TextMuted,
        style = WalunaTypography.Meta,
        modifier = modifier.padding(end = 6.dp).background(
            if (selected) WalunaColors.Text else WalunaColors.SurfaceRaised,
            RoundedCornerShape(10.dp),
        ).clickable(enabled = enabled, onClick = onClick).padding(horizontal = 7.dp, vertical = 9.dp),
    )
}

@Composable
private fun SettingsDivider() {
    Box(Modifier.fillMaxWidth().height(1.dp).background(WalunaColors.Border))
}

@Composable
private fun PlayerChoice(title: String, description: String, selected: Boolean, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(20.dp).border(1.dp, if (selected) WalunaColors.Text else WalunaColors.TextFaint, CircleShape), contentAlignment = Alignment.Center) { if (selected) Box(Modifier.size(10.dp).background(WalunaColors.Text, CircleShape)) }
        Column(Modifier.padding(start = 12.dp)) {
            Text(title, color = WalunaColors.Text, style = WalunaTypography.CardTitle)
            Text(description, color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 3.dp))
        }
    }
}
