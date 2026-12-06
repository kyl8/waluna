package dev.kyl8.waluna.mobile.ui.more

import androidx.compose.foundation.background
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.ui.components.LocalActiveProfile
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaTopBar
import dev.kyl8.waluna.mobile.ui.profiles.ProfileAvatarView
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import org.koin.androidx.compose.koinViewModel

data class MoreDestination(val label: String, val description: String, val icon: WalunaIcon, val route: String)

private val groups = listOf(
    "Conta" to listOf(MoreDestination("Perfis", "Gerencie quem está assistindo", WalunaIcon.PROFILE, "profiles")),
    "Biblioteca" to listOf(
        MoreDestination("Histórico", "Episódios vistos e progresso", WalunaIcon.LIBRARY, "library"),
        MoreDestination("Downloads", "Downloads e torrents ativos", WalunaIcon.DOWNLOAD, "downloads"),
        MoreDestination("Calendário", "Próximos episódios", WalunaIcon.CALENDAR, "calendar"),
    ),
    "Sistema" to listOf(
        MoreDestination("Sources", "Catálogos e streaming", WalunaIcon.SEARCH, "sources"),
        MoreDestination("Plugins", "Extensões do Waluna", WalunaIcon.MORE, "plugins"),
        MoreDestination("Configurações", "Player e servidor", WalunaIcon.SETTINGS, "settings"),
    ),
)

@Composable
fun MoreScreen(
    onNavigate: (String) -> Unit,
    onHome: () -> Unit,
    onSearch: () -> Unit,
    onProfile: () -> Unit,
    viewModel: MoreViewModel = koinViewModel(),
) {
    val vmProfile by viewModel.profile.collectAsStateWithLifecycle()
    val profile = LocalActiveProfile.current ?: vmProfile
    Column(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        WalunaTopBar(title = "Mais", avatar = profile?.avatar, onHome = onHome, onSearch = onSearch, onProfile = onProfile)
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp, 6.dp, 16.dp, 88.dp)) {
            item {
                Row(
                    Modifier.fillMaxWidth().padding(bottom = 6.dp).background(WalunaColors.Surface, RoundedCornerShape(16.dp)).clickable(onClick = onProfile).padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    ProfileAvatarView(
                        name = profile?.name ?: "Waluna",
                        avatar = profile?.avatar,
                        accentColor = profile?.accentColor,
                        size = 56.dp,
                    )
                    Column(Modifier.padding(start = 14.dp).weight(1f)) {
                        Text("PERFIL ATIVO", color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
                        Text(profile?.name ?: "Waluna", color = WalunaColors.Text, style = WalunaTypography.Title, modifier = Modifier.padding(top = 4.dp))
                    }
                }
            }
            groups.forEach { (title, entries) ->
                item { Text(title, color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 20.dp, bottom = 9.dp)) }
                items(entries, key = { it.route }) { entry -> MoreRow(entry) { onNavigate(entry.route) } }
            }
        }
    }
}

@Composable
private fun MoreRow(entry: MoreDestination, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().height(68.dp).clip(RoundedCornerShape(14.dp)).clickable(onClick = onClick).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(42.dp).background(WalunaColors.SurfaceRaised, RoundedCornerShape(13.dp)), contentAlignment = Alignment.Center) { WalunaGlyph(entry.icon, Modifier.size(19.dp), WalunaColors.TextMuted) }
        Column(Modifier.weight(1f).padding(horizontal = 13.dp)) {
            Text(entry.label, color = WalunaColors.Text, style = WalunaTypography.CardTitle)
            Text(entry.description, color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 4.dp))
        }
        WalunaGlyph(WalunaIcon.CHEVRON_RIGHT, Modifier.size(14.dp), WalunaColors.TextFaint)
    }
}
