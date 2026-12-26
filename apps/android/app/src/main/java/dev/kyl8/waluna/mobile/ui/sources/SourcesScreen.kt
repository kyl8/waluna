package dev.kyl8.waluna.mobile.ui.sources

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.SourceAuthActivity
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.data.local.NativePreferences
import dev.kyl8.waluna.mobile.data.local.WalunaPreferences
import dev.kyl8.waluna.mobile.domain.model.StreamingSource
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import dev.kyl8.waluna.mobile.ui.components.WalunaPrimaryPill
import dev.kyl8.waluna.mobile.ui.components.WalunaSecondaryPill
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import dev.kyl8.waluna.mobile.ui.components.WalunaSubHeader
import dev.kyl8.waluna.mobile.ui.components.WalunaSwitch
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject
import java.net.URI

internal data class SupabasePkceLaunch(
    val authorizationUrl: String,
    val tokenUrl: String,
    val redirectUrl: String,
    val apiKey: String,
)

internal data class MobileAuthLaunch(
    val startUrl: String,
    val mode: String,
    val captureHosts: List<String>,
    val cookieNamePrefixes: List<String>,
    val accessTokenParam: String,
    val refreshTokenParam: String,
    val fallbackLoginUrl: String? = null,
    val pkce: SupabasePkceLaunch? = null,
)

internal fun StreamingSource.mobileAuthLaunch(allSources: List<StreamingSource> = emptyList()): MobileAuthLaunch? {
    val sharedParent = authSessionSource
        ?.takeIf(String::isNotBlank)
        ?.takeIf { it != id }
        ?.let { parentId -> allSources.firstOrNull { it.id == parentId } }
    val authConfig = auth ?: sharedParent?.auth ?: return null
    val pkceSource = authConfig.desktop?.supabasePkce ?: sharedParent?.auth?.desktop?.supabasePkce
    val renewHeaders = authConfig.renewHeaders.ifEmpty { sharedParent?.auth?.renewHeaders.orEmpty() }
    val pkceApiKey = renewHeaders.entries
        .firstOrNull { (k, _) -> k.equals("apikey", ignoreCase = true) }
        ?.value
        ?.trim()
        ?.takeIf(String::isNotBlank)

    val mobileConfig = authConfig.mobile ?: sharedParent?.auth?.mobile
    val loginUrl = authConfig.loginUrl?.takeIf(String::isNotBlank)
        ?: sharedParent?.auth?.loginUrl?.takeIf(String::isNotBlank)

    if (pkceSource != null && pkceApiKey != null) {
        val pkceHost = runCatching { URI(pkceSource.authorizationUrl).host }.getOrNull()
        val hosts = mobileConfig?.captureHosts?.takeIf(List<String>::isNotEmpty)
            ?: listOfNotNull(pkceHost)
        return MobileAuthLaunch(
            startUrl = pkceSource.authorizationUrl,
            mode = SourceAuthActivity.MODE_EMBEDDED_SUPABASE_PKCE,
            captureHosts = hosts,
            cookieNamePrefixes = mobileConfig?.cookieNamePrefixes?.takeIf(List<String>::isNotEmpty)
                ?: listOf("*"),
            accessTokenParam = mobileConfig?.accessTokenParam ?: "access_token",
            refreshTokenParam = mobileConfig?.refreshTokenParam ?: "refresh_token",
            fallbackLoginUrl = loginUrl,
            pkce = SupabasePkceLaunch(
                authorizationUrl = pkceSource.authorizationUrl,
                tokenUrl = pkceSource.tokenUrl,
                redirectUrl = pkceSource.redirectUrl,
                apiKey = pkceApiKey,
            ),
        )
    }

    val resolvedStartUrl = mobileConfig?.startUrl?.takeIf(String::isNotBlank)
        ?: loginUrl
        ?: return null
    val sanitizedForUri = resolvedStartUrl
        .replace("{callbackUrlEncoded}", "waluna%3A%2F%2Fsource-auth%2Fcallback")
        .replace("{callbackUrl}", "waluna://source-auth/callback")
    val loginHost = runCatching { URI(sanitizedForUri).host }
        .getOrNull()
        ?.trim()
        ?.takeIf(String::isNotBlank)
        ?: loginUrl?.let { runCatching { URI(it).host }.getOrNull()?.trim()?.takeIf(String::isNotBlank) }
    val hosts = mobileConfig?.captureHosts?.takeIf(List<String>::isNotEmpty)
        ?: loginHost?.let(::listOf)
        ?: return null
    return MobileAuthLaunch(
        startUrl = resolvedStartUrl,
        mode = mobileConfig?.mode ?: "embedded_cookie",
        captureHosts = hosts,
        cookieNamePrefixes = mobileConfig?.cookieNamePrefixes?.takeIf(List<String>::isNotEmpty)
            ?: listOf("*"),
        accessTokenParam = mobileConfig?.accessTokenParam ?: "access_token",
        refreshTokenParam = mobileConfig?.refreshTokenParam ?: "refresh_token",
        fallbackLoginUrl = loginUrl,
    )
}

@Composable
fun SourcesScreen(
    onBack: () -> Unit,
    viewModel: SourcesViewModel = koinViewModel(),
    preferences: WalunaPreferences = koinInject(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val prefs by preferences.state.collectAsStateWithLifecycle(initialValue = NativePreferences())
    val context = LocalContext.current
    val isDesktopServer = prefs.activeServerOrigin.equals("Desktop", ignoreCase = true)

    val authLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) {
        // Immediately refresh auth statuses upon returning from Chrome Custom Tabs / WebView login
        viewModel.load()
    }

    val openMobileLogin: (StreamingSource, Boolean) -> Unit = { source, switchAccount ->
        source.mobileAuthLaunch(state.items)?.let { auth ->
            authLauncher.launch(
                SourceAuthActivity.createIntent(
                    context = context,
                    sourceId = source.id,
                    sessionSourceId = source.authSessionSource ?: source.id,
                    sourceName = source.name,
                    startUrl = auth.startUrl,
                    mode = auth.mode,
                    captureHosts = auth.captureHosts,
                    cookieNamePrefixes = auth.cookieNamePrefixes,
                    accessTokenParam = auth.accessTokenParam,
                    refreshTokenParam = auth.refreshTokenParam,
                    fallbackLoginUrl = auth.fallbackLoginUrl,
                    pkceAuthorizationUrl = auth.pkce?.authorizationUrl,
                    pkceTokenUrl = auth.pkce?.tokenUrl,
                    pkceRedirectUrl = auth.pkce?.redirectUrl,
                    pkceApiKey = auth.pkce?.apiKey,
                    switchAccount = switchAccount,
                ),
            )
        }
    }

    Column(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        WalunaSubHeader(
            title = "Sources",
            onBack = onBack,
            trailing = {
                Box(
                    Modifier.size(44.dp).clip(CircleShape).clickable(onClick = viewModel::load),
                    contentAlignment = Alignment.Center,
                ) {
                    WalunaGlyph(WalunaIcon.REFRESH, Modifier.size(18.dp), WalunaColors.TextMuted)
                }
            },
        )
        when {
            state.loading -> SourceListSkeleton()
            state.items.isEmpty() -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text(state.message ?: "Nenhuma source instalada.", color = WalunaColors.TextMuted, style = WalunaTypography.Body)
            }
            else -> LazyColumn(Modifier.fillMaxSize().padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                state.message?.let {
                    item {
                        Text(
                            it,
                            color = WalunaColors.TextSecondary,
                            style = WalunaTypography.Meta,
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(WalunaColors.SurfaceRaised)
                                .padding(horizontal = 12.dp, vertical = 9.dp),
                        )
                    }
                }
                items(state.items, key = { it.id }) { source ->
                    val sessionKey = source.authSessionSource?.takeIf(String::isNotBlank) ?: source.id
                    val isAuthenticated = sessionKey in state.authenticatedIds || source.id in state.authenticatedIds
                    SourceRow(
                        source = source,
                        allSources = state.items,
                        authenticated = isAuthenticated,
                        showDesktopActions = isDesktopServer,
                        busy = state.busyId == source.id,
                        onToggle = { viewModel.toggle(source) },
                        onMobileConnect = { openMobileLogin(source, isAuthenticated) },
                        onDisconnect = { viewModel.disconnectAuth(source) },
                        onDesktopConnect = { viewModel.connect(source) },
                        onCapture = { viewModel.capture(source) },
                    )
                }
                item { Spacer(Modifier.height(30.dp)) }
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
    allSources: List<StreamingSource>,
    authenticated: Boolean,
    showDesktopActions: Boolean,
    busy: Boolean,
    onToggle: () -> Unit,
    onMobileConnect: () -> Unit,
    onDisconnect: () -> Unit,
    onDesktopConnect: () -> Unit,
    onCapture: () -> Unit,
) {
    val hasMobileLogin = source.mobileAuthLaunch(allSources) != null
    val supportsAuth = source.hasAuth || hasMobileLogin
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(WalunaColors.Surface)
            .padding(14.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            if (!source.iconUrl.isNullOrBlank()) {
                WalunaImage(
                    url = source.iconUrl,
                    contentDescription = source.name,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.size(34.dp).clip(RoundedCornerShape(9.dp)),
                )
            }
            Column(Modifier.weight(1f)) {
                Text(source.name, color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                if (source.description.isNotBlank()) {
                    Text(source.description, color = WalunaColors.TextFaint, style = WalunaTypography.Meta, maxLines = 2, modifier = Modifier.padding(top = 3.dp))
                }
            }
            WalunaSwitch(checked = source.enabled, enabled = !busy, onCheckedChange = { onToggle() })
        }

        Row(
            Modifier.padding(top = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(7.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                source.sourceType,
                color = WalunaColors.TextMuted,
                style = WalunaTypography.Micro,
                modifier = Modifier.clip(RoundedCornerShape(WalunaShapes.Pill)).background(WalunaColors.SurfaceRaised).padding(horizontal = 9.dp, vertical = 4.dp),
            )
            Text(
                "Prioridade ${source.priority}",
                color = WalunaColors.TextMuted,
                style = WalunaTypography.Micro,
                modifier = Modifier.clip(RoundedCornerShape(WalunaShapes.Pill)).background(WalunaColors.SurfaceRaised).padding(horizontal = 9.dp, vertical = 4.dp),
            )
            if (supportsAuth) {
                Row(
                    Modifier
                        .clip(RoundedCornerShape(WalunaShapes.Pill))
                        .background(if (authenticated) WalunaColors.Green.copy(alpha = 0.14f) else Color.White.copy(alpha = 0.05f))
                        .padding(horizontal = 9.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Box(
                        Modifier
                            .size(6.dp)
                            .clip(CircleShape)
                            .background(if (authenticated) WalunaColors.Green else WalunaColors.TextFaint),
                    )
                    Text(
                        if (authenticated) "Conectado" else "Não conectado",
                        color = if (authenticated) WalunaColors.Green else WalunaColors.TextMuted,
                        style = WalunaTypography.Micro,
                    )
                }
            }
        }

        if (supportsAuth) {
            Row(
                Modifier.fillMaxWidth().padding(top = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (hasMobileLogin) {
                    WalunaPrimaryPill(
                        label = if (authenticated) "Trocar conta" else "Entrar neste celular",
                        enabled = !busy,
                        modifier = Modifier.weight(1f),
                        onClick = onMobileConnect,
                    )
                }
                if (authenticated) {
                    WalunaSecondaryPill(
                        label = "Desconectar",
                        tint = WalunaColors.Red,
                        enabled = !busy,
                        onClick = onDisconnect,
                    )
                }
            }
            if (showDesktopActions) {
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
}
