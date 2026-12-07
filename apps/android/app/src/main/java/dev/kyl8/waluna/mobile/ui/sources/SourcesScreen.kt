package dev.kyl8.waluna.mobile.ui.sources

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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.SourceAuthActivity
import dev.kyl8.waluna.mobile.domain.model.StreamingSource
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import org.koin.androidx.compose.koinViewModel
import java.net.URI

internal data class MobileAuthLaunch(
    val startUrl: String,
    val mode: String,
    val captureHosts: List<String>,
    val cookieNamePrefixes: List<String>,
    val accessTokenParam: String,
    val refreshTokenParam: String,
)

internal fun StreamingSource.mobileAuthLaunch(): MobileAuthLaunch? {
    val authConfig = auth ?: return null
    val mobileConfig = authConfig.mobile
    val resolvedStartUrl = mobileConfig?.startUrl?.takeIf(String::isNotBlank)
        ?: authConfig.loginUrl?.takeIf(String::isNotBlank)
        ?: return null
    val loginHost = runCatching { URI(resolvedStartUrl).host }
        .getOrNull()
        ?.trim()
        ?.takeIf(String::isNotBlank)
        ?: return null
    return MobileAuthLaunch(
        startUrl = resolvedStartUrl,
        mode = mobileConfig?.mode ?: "embedded_cookie",
        captureHosts = mobileConfig?.captureHosts?.takeIf(List<String>::isNotEmpty)
            ?: listOf(loginHost),
        cookieNamePrefixes = mobileConfig?.cookieNamePrefixes?.takeIf(List<String>::isNotEmpty)
            ?: listOf("*"),
        accessTokenParam = mobileConfig?.accessTokenParam ?: "access_token",
        refreshTokenParam = mobileConfig?.refreshTokenParam ?: "refresh_token",
    )
}

@Composable
fun SourcesScreen(onBack: () -> Unit, viewModel: SourcesViewModel = koinViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val openMobileLogin: (StreamingSource) -> Unit = { source ->
        source.mobileAuthLaunch()?.let { auth ->
            context.startActivity(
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
                ),
            )
        }
    }
    Column(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        Row(Modifier.fillMaxWidth().height(68.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(44.dp).clickable(onClick = onBack), contentAlignment = Alignment.Center) { WalunaGlyph(WalunaIcon.BACK, Modifier.size(18.dp), WalunaColors.Text) }
            Text("Sources", color = WalunaColors.Text, style = WalunaTypography.Title)
            Box(Modifier.weight(1f))
            Box(Modifier.size(44.dp).clickable(onClick = viewModel::load), contentAlignment = Alignment.Center) { WalunaGlyph(WalunaIcon.REFRESH, Modifier.size(18.dp), WalunaColors.TextMuted) }
        }
        when {
            state.loading -> SourceListSkeleton()
            state.items.isEmpty() -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Text(state.message ?: "Nenhuma source instalada.", color = WalunaColors.TextMuted, style = WalunaTypography.Body) }
            else -> LazyColumn(Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                state.message?.let { item { Text(it, color = WalunaColors.TextMuted, style = WalunaTypography.Meta, modifier = Modifier.padding(vertical = 6.dp)) } }
                items(state.items, key = { it.id }) { source ->
                    SourceRow(
                        source,
                        state.busyId == source.id,
                        { viewModel.toggle(source) },
                        { openMobileLogin(source) },
                        { viewModel.connect(source) },
                        { viewModel.capture(source) },
                    )
                }
                item { Box(Modifier.height(30.dp)) }
            }
        }
    }
}

@Composable
private fun SourceListSkeleton() {
    Column(Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        repeat(5) { WalunaSkeleton(Modifier.fillMaxWidth().height(112.dp)) }
    }
}

@Composable
private fun SourceRow(
    source: StreamingSource,
    busy: Boolean,
    onToggle: () -> Unit,
    onMobileConnect: () -> Unit,
    onDesktopConnect: () -> Unit,
    onCapture: () -> Unit,
) {
    val hasMobileLogin = source.mobileAuthLaunch() != null
    Column(Modifier.fillMaxWidth().background(WalunaColors.Surface, RoundedCornerShape(15.dp)).padding(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(source.name, color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                Text(source.description, color = WalunaColors.TextFaint, style = WalunaTypography.Meta, maxLines = 2, modifier = Modifier.padding(top = 5.dp))
            }
            Box(Modifier.size(42.dp, 24.dp).clip(CircleShape).background(if (source.enabled) WalunaColors.Text else WalunaColors.SurfacePressed).clickable(enabled = !busy, onClick = onToggle).padding(3.dp)) {
                Box(Modifier.align(if (source.enabled) Alignment.CenterEnd else Alignment.CenterStart).size(18.dp).background(if (source.enabled) WalunaColors.Background else WalunaColors.TextFaint, CircleShape))
            }
        }
        Row(Modifier.padding(top = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(source.sourceType, color = WalunaColors.TextMuted, style = WalunaTypography.Meta, modifier = Modifier.background(WalunaColors.SurfaceRaised, RoundedCornerShape(999.dp)).padding(horizontal = 9.dp, vertical = 5.dp))
            Text("Prioridade ${source.priority}", color = WalunaColors.TextMuted, style = WalunaTypography.Meta, modifier = Modifier.background(WalunaColors.SurfaceRaised, RoundedCornerShape(999.dp)).padding(horizontal = 9.dp, vertical = 5.dp))
        }
        if (source.hasAuth) {
            if (hasMobileLogin) {
                Box(
                    Modifier.fillMaxWidth().padding(top = 12.dp)
                        .background(WalunaColors.Text, RoundedCornerShape(11.dp))
                        .clickable(enabled = !busy, onClick = onMobileConnect)
                        .padding(horizontal = 12.dp, vertical = 11.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        "Entrar neste celular",
                        color = WalunaColors.Background,
                        style = WalunaTypography.CardTitle,
                    )
                }
            }
            Row(
                Modifier.fillMaxWidth().padding(top = 4.dp),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Login no PC", color = WalunaColors.TextMuted, style = WalunaTypography.Meta, modifier = Modifier.clickable(enabled = !busy, onClick = onDesktopConnect).padding(9.dp))
                Text("Capturar PC", color = WalunaColors.Text, style = WalunaTypography.Meta, modifier = Modifier.clickable(enabled = !busy, onClick = onCapture).padding(9.dp))
            }
        }
    }
}
