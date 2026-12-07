package dev.kyl8.waluna.mobile.ui.plugins

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.WalunaPlugin
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import org.koin.androidx.compose.koinViewModel

@Composable
fun PluginsScreen(onBack: () -> Unit, viewModel: PluginsViewModel = koinViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    Column(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        Row(Modifier.fillMaxWidth().height(68.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(44.dp).clickable(onClick = onBack), contentAlignment = Alignment.Center) { WalunaGlyph(WalunaIcon.BACK, Modifier.size(18.dp), WalunaColors.Text) }
            Text("Plugins", color = WalunaColors.Text, style = WalunaTypography.Title)
            Box(Modifier.weight(1f))
            Box(Modifier.size(44.dp).clickable(onClick = viewModel::reload), contentAlignment = Alignment.Center) { WalunaGlyph(WalunaIcon.REFRESH, Modifier.size(18.dp), WalunaColors.TextMuted) }
        }
        when {
            state.loading && state.items.isEmpty() -> Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) { repeat(3) { WalunaSkeleton(Modifier.fillMaxWidth().height(132.dp)) } }
            state.items.isEmpty() -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Text(state.message ?: "Nenhum plugin instalado.", color = WalunaColors.TextMuted, style = WalunaTypography.Body) }
            else -> LazyColumn(Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                state.message?.let { item { Text(it, color = WalunaColors.TextMuted, style = WalunaTypography.Meta, modifier = Modifier.padding(vertical = 5.dp)) } }
                items(state.items, key = WalunaPlugin::id) { plugin -> PluginRow(plugin, state.busyId == plugin.id) { viewModel.toggle(plugin) } }
                item { Box(Modifier.height(30.dp)) }
            }
        }
    }
}

@Composable
private fun PluginRow(plugin: WalunaPlugin, busy: Boolean, onToggle: () -> Unit) {
    Column(Modifier.fillMaxWidth().background(WalunaColors.Surface, RoundedCornerShape(15.dp)).padding(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(plugin.name, color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                Text(listOf(plugin.version, plugin.author).filter(String::isNotBlank).joinToString(" · "), color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 4.dp))
            }
            Box(Modifier.size(42.dp, 24.dp).clip(CircleShape).background(if (plugin.enabled) WalunaColors.Text else WalunaColors.SurfacePressed).clickable(enabled = !busy, onClick = onToggle).padding(3.dp)) {
                Box(Modifier.align(if (plugin.enabled) Alignment.CenterEnd else Alignment.CenterStart).size(18.dp).background(if (plugin.enabled) WalunaColors.Background else WalunaColors.TextFaint, CircleShape))
            }
        }
        if (plugin.description.isNotBlank()) Text(plugin.description, color = WalunaColors.TextMuted, style = WalunaTypography.Body, modifier = Modifier.padding(top = 10.dp))
        val runtime = plugin.lastError ?: plugin.runtimeStatus.ifBlank { if (plugin.enabled) "Ativo" else "Desativado" }
        Text(runtime, color = if (plugin.lastError == null) WalunaColors.TextFaint else WalunaColors.Red, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 10.dp))
    }
}
