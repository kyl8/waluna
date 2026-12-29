package dev.kyl8.waluna.mobile.ui.profiles

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaMotion
import dev.kyl8.waluna.mobile.domain.model.NameplateDto
import dev.kyl8.waluna.mobile.ui.components.LocalDisablePersonalization
import dev.kyl8.waluna.mobile.ui.components.LocalProfileCosmeticsSettings
import dev.kyl8.waluna.mobile.ui.components.LocalWalunaServerUrl

/**
 * Discord-style 16:3 Nameplate surface for Android Jetpack Compose.
 * Completely unmounts artwork (zero Coil image requests) when `enableProfileCosmetics` is OFF.
 */
@Composable
internal fun ProfileNameplateSurface(
    nameplate: NameplateDto? = null,
    nameplateUrl: String? = null,
    paletteColor: String? = null,
    shape: Shape = RoundedCornerShape(14.dp),
    fallbackBackground: Color = WalunaColors.Surface,
    modifier: Modifier = Modifier,
    content: @Composable BoxScope.() -> Unit,
) {
    val context = LocalContext.current
    val serverUrl = LocalWalunaServerUrl.current
    val cosmeticsSettings = LocalProfileCosmeticsSettings.current
    val disablePersonalization = LocalDisablePersonalization.current
    val cosmeticsEnabled = cosmeticsSettings.enableProfileCosmetics && !disablePersonalization
    val reducedMotion = remember(context) { WalunaMotion.isReducedMotionEnabled(context) }

    val resolvedUrl = remember(
        cosmeticsEnabled,
        cosmeticsSettings.animateCosmeticsOnHoverOnly,
        reducedMotion,
        nameplate,
        nameplateUrl,
        serverUrl,
    ) {
        if (!cosmeticsEnabled) return@remember null
        val preferStatic = reducedMotion || cosmeticsSettings.animateCosmeticsOnHoverOnly
        val raw = when {
            nameplate != null -> {
                if ((preferStatic || nameplate.isVideo) && !nameplate.staticUrl.isNullOrBlank()) {
                    nameplate.staticUrl
                } else if (!nameplate.isVideo) {
                    nameplate.url.takeIf(String::isNotBlank) ?: nameplate.staticUrl
                } else {
                    nameplate.staticUrl
                }
            }
            !nameplateUrl.isNullOrBlank() -> nameplateUrl
            else -> null
        } ?: return@remember null
        resolveNameplateAssetUrl(raw, serverUrl)
    }

    val tint = remember(nameplate?.paletteColor, paletteColor) {
        parseHexColorOrNull(nameplate?.paletteColor ?: paletteColor) ?: Color(0xFFA1A1AA)
    }

    Box(
        modifier = modifier
            .clip(shape)
            .background(fallbackBackground),
    ) {
        if (cosmeticsEnabled && resolvedUrl != null) {
            Box(
                Modifier
                    .matchParentSize()
                    .background(
                        Brush.horizontalGradient(
                            0.0f to Color(0xFF101014).copy(alpha = 0.42f),
                            0.50f to tint.copy(alpha = 0.14f),
                            1.0f to tint.copy(alpha = 0.24f),
                        ),
                    ),
            )
            val request = remember(resolvedUrl, context) {
                ImageRequest.Builder(context)
                    .data(resolvedUrl)
                    .build()
            }
            AsyncImage(
                model = request,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                alignment = Alignment.CenterEnd,
                alpha = 0.80f,
                modifier = Modifier
                    .align(Alignment.CenterEnd)
                    .fillMaxWidth(0.76f)
                    .fillMaxHeight(),
            )
            Box(
                Modifier
                    .matchParentSize()
                    .background(
                        Brush.horizontalGradient(
                            0.0f to Color(0xFF0A0A0D).copy(alpha = 0.62f),
                            0.44f to Color(0xFF0A0A0D).copy(alpha = 0.22f),
                            1.0f to Color.Transparent,
                        ),
                    ),
            )
        }
        content()
    }
}

private fun resolveNameplateAssetUrl(raw: String, serverUrl: String): String? {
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
