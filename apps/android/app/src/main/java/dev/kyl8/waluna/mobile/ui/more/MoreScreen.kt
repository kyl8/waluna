package dev.kyl8.waluna.mobile.ui.more

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.BuildConfig
import dev.kyl8.waluna.mobile.R
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.ui.components.LocalActiveProfile
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaTopBar
import dev.kyl8.waluna.mobile.ui.components.WalunaWordmark
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import dev.kyl8.waluna.mobile.ui.profiles.ProfileAvatarView
import dev.kyl8.waluna.mobile.ui.profiles.ProfileNameplateSurface
import org.koin.androidx.compose.koinViewModel

private const val WALUNA_GITHUB_URL = "https://github.com/kyl8/waluna"

data class MoreDestination(val label: String, val description: String, val icon: WalunaIcon, val route: String)

private val groups = listOf(
    "Conta" to listOf(
        MoreDestination("Perfil e Sincronização", "Estatísticas, personalização e AniList", WalunaIcon.PROFILE, "profiles"),
    ),
    "Biblioteca" to listOf(
        MoreDestination("Biblioteca", "Continuar assistindo, listas e histórico", WalunaIcon.LIBRARY, "library"),
        MoreDestination("WatchTogether", "Assistir sincronizado com chat e fila", WalunaIcon.PEERS, "watch-together"),
        MoreDestination("Torrents", "Downloads, seeding, magnet e peers", WalunaIcon.DOWNLOAD, "downloads"),
        MoreDestination("Calendário", "Próximos episódios e releases", WalunaIcon.CALENDAR, "calendar"),
    ),
    "Sistema" to listOf(
        MoreDestination("Marketplace", "Catálogo, sources, plugins e repositórios", WalunaIcon.STORE, "marketplace"),
        MoreDestination("Sources e Login", "Ativar fontes e conectar contas (ex: Anitsu)", WalunaIcon.KEY, "sources"),
        MoreDestination("Configurações", "APIs TMDB/Fanart, player e servidor", WalunaIcon.SETTINGS, "settings"),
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
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp, 6.dp, 16.dp, 108.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            item {
                ProfileNameplateSurface(
                    nameplate = profile?.nameplate,
                    shape = RoundedCornerShape(18.dp),
                    fallbackBackground = WalunaColors.Surface,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(bottom = 6.dp)
                        .walunaPressable(pressedScale = .98f, onClick = onProfile),
                ) {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        ProfileAvatarView(
                            name = profile?.name ?: "Waluna",
                            avatar = profile?.avatar,
                            accentColor = profile?.accentColor,
                            size = 54.dp,
                            cosmetics = profile?.cosmetics,
                            decoration = profile?.avatarDecoration,
                        )
                        Column(Modifier.padding(start = 14.dp).weight(1f)) {
                            Text("PERFIL ATIVO", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
                            Text(profile?.name ?: "Waluna", color = WalunaColors.Text, style = WalunaTypography.Title, modifier = Modifier.padding(top = 3.dp))
                        }
                        WalunaGlyph(WalunaIcon.CHEVRON_RIGHT, Modifier.size(14.dp), WalunaColors.TextFaint)
                    }
                }
            }
            groups.forEach { (title, entries) ->
                item {
                    Text(
                        title,
                        color = WalunaColors.TextFaint,
                        style = WalunaTypography.Meta,
                        modifier = Modifier.padding(top = 14.dp, bottom = 4.dp, start = 4.dp),
                    )
                }
                items(entries, key = { it.route }) { entry -> MoreRow(entry) { onNavigate(entry.route) } }
            }
            item(key = "about-waluna") {
                Text(
                    "Sobre",
                    color = WalunaColors.TextFaint,
                    style = WalunaTypography.Meta,
                    modifier = Modifier.padding(top = 14.dp, bottom = 4.dp, start = 4.dp),
                )
                AboutWalunaCard()
            }
        }
    }
}

@Composable
private fun AboutWalunaCard() {
    val uriHandler = LocalUriHandler.current
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(WalunaColors.Surface)
            .padding(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier
                    .size(48.dp)
                    .clip(CircleShape)
                    .background(WalunaColors.SurfaceRaised),
                contentAlignment = Alignment.BottomCenter,
            ) {
                Image(
                    painter = painterResource(R.drawable.waluna_splash_poster),
                    contentDescription = "Waluna",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier.fillMaxSize().padding(top = 4.dp, start = 4.dp, end = 4.dp),
                )
            }
            Column(Modifier.padding(start = 14.dp).weight(1f)) {
                WalunaWordmark(iconSize = 18.dp, fontSize = 17.sp)
                Text(
                    "Versão ${BuildConfig.VERSION_NAME}",
                    color = WalunaColors.TextFaint,
                    style = WalunaTypography.Meta,
                    modifier = Modifier.padding(top = 3.dp),
                )
            }
        }
        Text(
            "Cliente nativo para o seu servidor Waluna.",
            color = WalunaColors.TextMuted,
            style = WalunaTypography.Body,
            modifier = Modifier.padding(top = 12.dp),
        )
        Box(
            Modifier
                .padding(top = 14.dp, bottom = 12.dp)
                .fillMaxWidth()
                .height(1.dp)
                .background(WalunaColors.Hairline),
        )
        Row(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .walunaPressable(pressedScale = .98f) { runCatching { uriHandler.openUri(WALUNA_GITHUB_URL) } }
                .padding(vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text("GitHub", color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                Text("github.com/kyl8/waluna", color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 2.dp))
            }
            WalunaGlyph(WalunaIcon.EXTERNAL_LINK, Modifier.size(14.dp), WalunaColors.TextFaint)
        }
    }
}

@Composable
private fun MoreRow(entry: MoreDestination, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .height(64.dp)
            .clip(RoundedCornerShape(15.dp))
            .background(WalunaColors.Surface)
            .walunaPressable(pressedScale = .985f, onClick = onClick)
            .padding(horizontal = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.size(38.dp).clip(RoundedCornerShape(11.dp)).background(Color.White.copy(alpha = 0.06f)),
            contentAlignment = Alignment.Center,
        ) {
            WalunaGlyph(entry.icon, Modifier.size(18.dp), WalunaColors.TextSecondary)
        }
        Column(Modifier.weight(1f).padding(horizontal = 13.dp)) {
            Text(entry.label, color = WalunaColors.Text, style = WalunaTypography.CardTitle)
            Text(entry.description, color = WalunaColors.TextFaint, style = WalunaTypography.Micro, modifier = Modifier.padding(top = 2.dp))
        }
        WalunaGlyph(WalunaIcon.CHEVRON_RIGHT, Modifier.size(13.dp), WalunaColors.TextFaint)
    }
}
