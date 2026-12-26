package dev.kyl8.waluna.mobile.ui.notifications

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.kyl8.waluna.mobile.BuildConfig
import dev.kyl8.waluna.mobile.R
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.domain.model.PendingUpdateDto
import dev.kyl8.waluna.mobile.ui.components.WalunaBottomSheet
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaPrimaryPill
import dev.kyl8.waluna.mobile.ui.components.WalunaSecondaryPill
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL

data class MobileAppReleaseInfo(
    val version: String,
    val tag: String,
    val releaseUrl: String,
    val clientApkUrl: String?,
    val serverApkUrl: String?,
    val highlights: List<String>,
)

data class MobileNotificationsState(
    val checking: Boolean = false,
    val appUpdate: MobileAppReleaseInfo? = null,
    val extensionUpdates: List<PendingUpdateDto> = emptyList(),
    val updatingExtensions: Boolean = false,
    val feedback: String? = null,
    val lastCheckedMs: Long = 0L,
) {
    val badgeCount: Int
        get() = (if (appUpdate != null) 1 else 0) + extensionUpdates.size
}

class MobileNotificationsHub(private val api: WalunaApiClient) {
    private val mutableState = MutableStateFlow(MobileNotificationsState())
    val state: StateFlow<MobileNotificationsState> = mutableState.asStateFlow()

    suspend fun checkAll(silent: Boolean = false) {
        if (mutableState.value.checking) return
        mutableState.value = mutableState.value.copy(
            checking = true,
            feedback = if (silent) mutableState.value.feedback else null,
        )
        val appRelease = runCatching { fetchLatestAndroidRelease(BuildConfig.VERSION_NAME) }.getOrNull()
        val extUpdates = runCatching {
            runCatching { api.checkMarketplaceUpdates() }
            api.marketplaceUpdates().data
        }.getOrDefault(emptyList())

        mutableState.value = mutableState.value.copy(
            checking = false,
            appUpdate = appRelease,
            extensionUpdates = extUpdates,
            lastCheckedMs = System.currentTimeMillis(),
            feedback = if (!silent && appRelease == null && extUpdates.isEmpty()) {
                "Tudo atualizado (v${BuildConfig.VERSION_NAME})."
            } else null,
        )
    }

    suspend fun applyAllExtensionUpdates() {
        val pending = mutableState.value.extensionUpdates
        if (pending.isEmpty() || mutableState.value.updatingExtensions) return
        mutableState.value = mutableState.value.copy(updatingExtensions = true, feedback = null)
        var okCount = 0
        var lastErr: String? = null
        for (item in pending) {
            runCatching { api.applyMarketplaceUpdate(item.kind, item.id) }
                .onSuccess { okCount++ }
                .onFailure { lastErr = it.message }
        }
        val remaining = runCatching { api.marketplaceUpdates().data }.getOrDefault(emptyList())
        mutableState.value = mutableState.value.copy(
            updatingExtensions = false,
            extensionUpdates = remaining,
            feedback = when {
                remaining.isEmpty() && okCount > 0 -> "$okCount extensões atualizadas."
                lastErr != null -> lastErr
                else -> "Atualização concluída."
            },
        )
    }

    companion object {
        private const val RELEASES_API = "https://api.github.com/repos/kyl8/waluna/releases?per_page=6"

        internal fun parseSemver(raw: String?): Triple<Int, Int, Int>? {
            val cleaned = raw.orEmpty().trim().removePrefix("v").removePrefix("V").substringBefore("-")
            val parts = cleaned.split(".").mapNotNull { it.toIntOrNull() }
            if (parts.size < 2) return null
            return Triple(parts.getOrElse(0) { 0 }, parts.getOrElse(1) { 0 }, parts.getOrElse(2) { 0 })
        }

        internal fun isNewer(candidate: String, current: String): Boolean {
            val a = parseSemver(candidate) ?: return false
            val b = parseSemver(current) ?: return false
            if (a.first != b.first) return a.first > b.first
            if (a.second != b.second) return a.second > b.second
            return a.third > b.third
        }

        internal fun extractHighlights(body: String?): List<String> {
            if (body.isNullOrBlank()) return emptyList()
            val out = mutableListOf<String>()
            for (rawLine in body.lines()) {
                val trimmed = rawLine.trim()
                if (trimmed.isEmpty()) continue
                if (trimmed.startsWith("---")) break
                val cleanHeading = trimmed.removePrefix("#").trim().replace("**", "")
                if (cleanHeading.equals("Downloads", ignoreCase = true)) break
                if (!trimmed.startsWith("-") && !trimmed.startsWith("*") && !trimmed.startsWith("•")) continue
                val text = trimmed
                    .removePrefix("-")
                    .removePrefix("*")
                    .removePrefix("•")
                    .replace("**", "")
                    .replace("`", "")
                    .replace(Regex("[\\uD83C-\\uDBFF\\uDC00-\\uDFFF]+"), "")
                    .replace(Regex("\\s{2,}"), " ")
                    .trim()
                if (text.isNotBlank()) {
                    out.add(if (text.length > 105) text.take(102).trimEnd() + "…" else text)
                }
                if (out.size >= 3) break
            }
            return out
        }

        private suspend fun fetchLatestAndroidRelease(currentVersion: String): MobileAppReleaseInfo? =
            withContext(Dispatchers.IO) {
                val conn = (URL(RELEASES_API).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 7000
                    readTimeout = 7000
                    setRequestProperty("Accept", "application/vnd.github+json")
                    setRequestProperty("User-Agent", "Waluna-Android/$currentVersion")
                }
                try {
                    if (conn.responseCode !in 200..299) return@withContext null
                    val raw = conn.inputStream.bufferedReader().use { it.readText() }
                    val arr = JSONArray(raw)
                    var best: MobileAppReleaseInfo? = null
                    for (i in 0 until arr.length()) {
                        val obj = arr.optJSONObject(i) ?: continue
                        if (obj.optBoolean("draft", false)) continue
                        val tag = obj.optString("tag_name", "").trim()
                        val sem = parseSemver(tag) ?: continue
                        val version = "${sem.first}.${sem.second}.${sem.third}"
                        if (!isNewer(version, currentVersion)) continue
                        if (best != null && !isNewer(version, best.version)) continue

                        val assets = obj.optJSONArray("assets")
                        var clientApk: String? = null
                        var serverApk: String? = null
                        if (assets != null) {
                            for (j in 0 until assets.length()) {
                                val asset = assets.optJSONObject(j) ?: continue
                                val name = asset.optString("name", "").lowercase()
                                val url = asset.optString("browser_download_url", "").takeIf(String::isNotBlank) ?: continue
                                if (!name.endsWith(".apk")) continue
                                if (name.contains("server")) {
                                    serverApk = url
                                } else {
                                    clientApk = url
                                }
                            }
                        }
                        best = MobileAppReleaseInfo(
                            version = version,
                            tag = tag,
                            releaseUrl = obj.optString("html_url", "https://github.com/kyl8/waluna/releases"),
                            clientApkUrl = clientApk,
                            serverApkUrl = serverApk,
                            highlights = extractHighlights(obj.optString("body", "")),
                        )
                    }
                    best
                } finally {
                    conn.disconnect()
                }
            }
    }
}

@Composable
fun NotificationsBottomSheet(
    state: MobileNotificationsState,
    onDismiss: () -> Unit,
    onCheckNow: () -> Unit,
    onUpdateAllExtensions: () -> Unit,
    onOpenMarketplace: () -> Unit,
) {
    val uriHandler = LocalUriHandler.current

    WalunaBottomSheet(onDismiss = onDismiss) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text("Notificações", color = WalunaColors.Text, style = WalunaTypography.Title)
                WalunaSecondaryPill(
                    label = if (state.checking) "Verificando..." else "Verificar",
                    icon = WalunaIcon.REFRESH,
                    enabled = !state.checking && !state.updatingExtensions,
                    onClick = onCheckNow,
                )
            }

            state.feedback?.let { msg ->
                Text(
                    msg,
                    color = WalunaColors.TextSecondary,
                    style = WalunaTypography.Micro,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(Color.White.copy(alpha = 0.05f))
                        .padding(horizontal = 12.dp, vertical = 9.dp),
                )
            }

            state.appUpdate?.let { release ->
                Column(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(WalunaColors.Surface)
                        .padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Row(
                        Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Box(
                            Modifier.size(7.dp).clip(CircleShape).background(WalunaColors.Green),
                        )
                        Text("Nova versão do Waluna", color = WalunaColors.Text, style = WalunaTypography.CardTitle, modifier = Modifier.weight(1f))
                        Text(
                            "v${BuildConfig.VERSION_NAME} → v${release.version}",
                            color = WalunaColors.Green,
                            style = WalunaTypography.Micro,
                            modifier = Modifier
                                .clip(RoundedCornerShape(WalunaShapes.Pill))
                                .background(WalunaColors.Green.copy(alpha = 0.14f))
                                .padding(horizontal = 8.dp, vertical = 3.dp),
                        )
                    }
                    if (release.highlights.isNotEmpty()) {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            release.highlights.forEach { item ->
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    WalunaGlyph(WalunaIcon.SPARKLES, Modifier.padding(top = 3.dp).size(12.dp), WalunaColors.TextMuted)
                                    Text(item, color = WalunaColors.TextMuted, style = WalunaTypography.Micro, modifier = Modifier.weight(1f))
                                }
                            }
                        }
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        WalunaPrimaryPill(
                            label = "Baixar APK",
                            icon = WalunaIcon.DOWNLOAD,
                            modifier = Modifier.weight(1f),
                            onClick = {
                                runCatching { uriHandler.openUri(release.clientApkUrl ?: release.releaseUrl) }
                            },
                        )
                        if (release.serverApkUrl != null) {
                            WalunaSecondaryPill(
                                label = "Server APK",
                                icon = WalunaIcon.DOWNLOAD,
                                onClick = { runCatching { uriHandler.openUri(release.serverApkUrl) } },
                            )
                        }
                    }
                }
            }

            if (state.extensionUpdates.isNotEmpty()) {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(WalunaColors.Surface)
                        .padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Row(
                        Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        WalunaGlyph(WalunaIcon.STORE, Modifier.size(16.dp), WalunaColors.TextSecondary)
                        Text(
                            "${state.extensionUpdates.size} atualizações de extensões",
                            color = WalunaColors.Text,
                            style = WalunaTypography.CardTitle,
                            modifier = Modifier.weight(1f),
                        )
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        state.extensionUpdates.take(6).forEach { ext ->
                            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                Text(
                                    ext.id,
                                    color = WalunaColors.TextSecondary,
                                    style = WalunaTypography.Meta,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f),
                                )
                                Text(
                                    "v${ext.currentVersion} → v${ext.nextVersion}",
                                    color = WalunaColors.TextFaint,
                                    style = WalunaTypography.Micro,
                                )
                            }
                        }
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        WalunaPrimaryPill(
                            label = if (state.updatingExtensions) "Atualizando..." else "Atualizar tudo",
                            enabled = !state.updatingExtensions,
                            modifier = Modifier.weight(1f),
                            onClick = onUpdateAllExtensions,
                        )
                        WalunaSecondaryPill(
                            label = "Marketplace",
                            enabled = !state.updatingExtensions,
                            onClick = {
                                onDismiss()
                                onOpenMarketplace()
                            },
                        )
                    }
                }
            }

            if (state.appUpdate == null && state.extensionUpdates.isEmpty() && !state.checking) {
                Column(
                    Modifier.fillMaxWidth().padding(vertical = 24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Image(
                        painter = painterResource(R.drawable.waluna_mascot_distant),
                        contentDescription = null,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier.size(84.dp),
                    )
                    Spacer(Modifier.height(10.dp))
                    Text(
                        "Tudo atualizado por aqui.",
                        color = WalunaColors.TextMuted,
                        style = WalunaTypography.Body,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        }
    }
}
