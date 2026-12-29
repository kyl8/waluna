package dev.kyl8.waluna.mobile.ui.profiles

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaMotion
import dev.kyl8.waluna.mobile.domain.model.AvatarDecorationDto
import dev.kyl8.waluna.mobile.domain.model.ProfileCosmetics
import dev.kyl8.waluna.mobile.ui.components.LocalDisablePersonalization
import dev.kyl8.waluna.mobile.ui.components.LocalProfileCosmeticsSettings
import dev.kyl8.waluna.mobile.ui.components.LocalWalunaServerUrl

@Composable
internal fun ProfileAvatarView(
    name: String,
    avatar: String?,
    accentColor: String?,
    size: Dp,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
    cosmetics: ProfileCosmetics? = null,
    decoration: AvatarDecorationDto? = null,
    decorationUrl: String? = null,
    decorationScale: Float = 1.2f,
) {
    val context = LocalContext.current
    val serverUrl = LocalWalunaServerUrl.current
    val cosmeticsSettings = LocalProfileCosmeticsSettings.current
    val disablePersonalization = LocalDisablePersonalization.current
    val cosmeticsEnabled = cosmeticsSettings.enableProfileCosmetics && !disablePersonalization
    val reducedMotion = remember(context) { WalunaMotion.isReducedMotionEnabled(context) }

    val activeDecorationUrl = remember(
        cosmeticsEnabled,
        cosmeticsSettings.animateCosmeticsOnHoverOnly,
        reducedMotion,
        decoration,
        decorationUrl,
        serverUrl,
    ) {
        if (!cosmeticsEnabled) return@remember null
        val preferStatic = reducedMotion || cosmeticsSettings.animateCosmeticsOnHoverOnly
        val raw = when {
            decoration != null -> {
                if (preferStatic && !decoration.staticUrl.isNullOrBlank()) {
                    decoration.staticUrl
                } else {
                    decoration.url.takeIf(String::isNotBlank) ?: decoration.staticUrl
                }
            }
            !decorationUrl.isNullOrBlank() -> decorationUrl
            else -> null
        } ?: return@remember null
        resolveDecorationUrl(raw, serverUrl)
    }

    val effectiveScale = remember(decoration, decorationScale) {
        val raw = decoration?.scale ?: decorationScale
        if (raw.isFinite() && raw > 0f) raw.coerceIn(1.0f, 1.5f) else 1.2f
    }

    val accent = remember(accentColor) { parseProfileAccent(accentColor) }
    val frameColors = remember(cosmetics, cosmeticsEnabled, activeDecorationUrl) {
        if (cosmeticsEnabled && activeDecorationUrl == null) resolveFrameColors(cosmetics) else null
    }
    val hasRing = frameColors != null || (selected && activeDecorationUrl == null)
    val ringPadding = if (hasRing) 2.5.dp else 0.dp

    // Outer Box stays unclipped (overflow: visible) so the 1.2x square decoration overlays cleanly.
    Box(modifier.size(size), contentAlignment = Alignment.Center) {
        if (frameColors != null) {
            Canvas(Modifier.fillMaxSize()) {
                drawCircle(
                    brush = Brush.linearGradient(frameColors),
                    style = Stroke(width = 2.dp.toPx()),
                )
            }
        } else if (selected && activeDecorationUrl == null) {
            Canvas(Modifier.fillMaxSize()) {
                drawCircle(
                    color = WalunaColors.Text,
                    style = Stroke(width = 2.dp.toPx()),
                )
            }
        }

        Box(
            Modifier
                .fillMaxSize()
                .padding(ringPadding)
                .clip(CircleShape)
                .background(
                    Brush.linearGradient(
                        listOf(accent.copy(alpha = .82f), Color(0xFF15151A), Color(0xFF09090B)),
                    ),
                ),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                initials(name),
                color = WalunaColors.Text,
                fontFamily = PublicaSansRound,
                fontSize = (size.value * .22f).coerceIn(13f, 30f).sp,
            )
            if (!avatar.isNullOrBlank() && !avatar.startsWith("waluna://avatar/")) {
                ProfileFramedImage(
                    rawUrl = avatar,
                    contentDescription = name,
                    modifier = Modifier.fillMaxSize().clip(CircleShape),
                    proxyRemote = true,
                    backgroundColor = Color.Transparent,
                )
            }
        }

        // Completely unmounted when enable_profile_cosmetics is false (zero Coil image requests).
        if (cosmeticsEnabled && activeDecorationUrl != null) {
            val request = remember(activeDecorationUrl, context) {
                ImageRequest.Builder(context)
                    .data(activeDecorationUrl)
                    .build()
            }
            AsyncImage(
                model = request,
                contentDescription = null,
                contentScale = ContentScale.Fit,
                modifier = Modifier.requiredSize(size * effectiveScale),
            )
        }
    }
}

private fun resolveDecorationUrl(raw: String, serverUrl: String): String? {
    val clean = raw.trim()
    if (clean.isBlank()) return null
    if (clean.startsWith("http://", ignoreCase = true) || clean.startsWith("https://", ignoreCase = true)) {
        return clean
    }
    if (serverUrl.isBlank()) return null
    val normalized = if (clean.startsWith('/')) clean else "/$clean"
    val path = if (normalized == "/api" || normalized.startsWith("/api/")) normalized else "/api$normalized"
    return serverUrl.trimEnd('/') + path
}

private fun resolveFrameColors(cosmetics: ProfileCosmetics?): List<Color>? {
    if (cosmetics == null) return null
    val customStart = cosmetics.customFrameColor?.let(::parseHexColorOrNull)
    val customEnd = cosmetics.customFrameColorEnd?.let(::parseHexColorOrNull)
    if (customStart != null) {
        return listOf(customStart, customEnd ?: customStart.copy(alpha = 0.45f))
    }
    return when (cosmetics.avatarFrame?.lowercase()?.trim()) {
        null, "", "none" -> null
        "cyber", "wired" -> listOf(Color(0xFF67E8F9), Color(0xFF818CF8))
        "crimson", "eclipse" -> listOf(Color(0xFFF87171), Color(0xFFFB923C))
        "aurora", "prism", "rainbow" -> listOf(Color(0xFF67E8F9), Color(0xFFA78BFA), Color(0xFFF472B6))
        "gold", "sakura" -> listOf(Color(0xFFFDE68A), Color(0xFFF59E0B))
        "emerald", "jade" -> listOf(Color(0xFF34D399), Color(0xFF2DD4BF))
        else -> listOf(Color(0xFFE4E4E7), Color(0xFF71717A))
    }
}

internal fun parseHexColorOrNull(raw: String?): Color? {
    val clean = raw?.trim().orEmpty()
    if (!clean.startsWith('#') || (clean.length != 7 && clean.length != 9)) return null
    return runCatching { Color(android.graphics.Color.parseColor(clean)) }.getOrNull()
}

private fun initials(name: String): String = name.trim().split(Regex("\\s+"))
    .filter(String::isNotBlank)
    .take(2)
    .mapNotNull { it.firstOrNull()?.uppercase() }
    .joinToString("")
    .ifBlank { "W" }

internal fun parseProfileAccent(value: String?): Color {
    val input = value.orEmpty().trim()
    parseHexColorOrNull(input)?.let { return it }
    val numbers = Regex("oklch\\(([-.\\d]+)\\s+([-.\\d]+)\\s+([-.\\d]+)")
        .find(input)?.destructured ?: return DEFAULT_ACCENT
    val lightness = numbers.component1().toFloatOrNull() ?: return DEFAULT_ACCENT
    val chroma = numbers.component2().toFloatOrNull() ?: return DEFAULT_ACCENT
    val hue = numbers.component3().toFloatOrNull() ?: return DEFAULT_ACCENT
    val hsv = floatArrayOf(hue.mod(360f), (chroma * 4.4f).coerceIn(.18f, .85f), (lightness * 1.18f).coerceIn(.35f, 1f))
    return Color(android.graphics.Color.HSVToColor(hsv))
}

private val DEFAULT_ACCENT = Color(0xFFE4E4E7)
