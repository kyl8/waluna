package dev.kyl8.waluna.mobile.ui.profiles

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.domain.model.ProfileThemeDto
import dev.kyl8.waluna.mobile.ui.components.LocalProfileCosmeticsSettings
import kotlin.math.pow

data class AndroidProfileThemePreset(
    val id: String,
    val label: String,
    val enabled: Boolean,
    val primaryColor: String,
    val accentColor: String,
    val intensity: Float = 0.85f,
)

val ANDROID_PROFILE_THEME_PRESETS = listOf(
    AndroidProfileThemePreset("crimson-web", "Crimson Web", true, "#7f1d1d", "#1e3a8a"),
    AndroidProfileThemePreset("sakura-dusk", "Sakura Dusk", true, "#9d174d", "#3b0764"),
    AndroidProfileThemePreset("midnight-violet", "Midnight Violet", true, "#312e81", "#0f172a"),
    AndroidProfileThemePreset("emerald-forest", "Emerald Forest", true, "#065f46", "#0f172a"),
    AndroidProfileThemePreset("sunset-amber", "Sunset Amber", true, "#9a3412", "#4c0519"),
    AndroidProfileThemePreset("cyber-cyan", "Cyber Cyan", true, "#155e75", "#1e1b4b"),
    AndroidProfileThemePreset("obsidian-monochrome", "Obsidian", true, "#27272a", "#09090b"),
    AndroidProfileThemePreset("default-dark", "Padrão Escuro", false, "#18181b", "#09090b"),
)

data class ResolvedProfileThemeVisuals(
    val isThemed: Boolean,
    val primary: Color,
    val accent: Color,
    val surfaceTop: Color,
    val rimBrush: Brush?,
    val bodyBrush: Brush?,
    val scrimAlpha: Float,
    val pillBackground: Color,
    val pillBorder: Color,
)

private fun parseHexOrNull(raw: String?): Color? {
    val clean = raw?.trim() ?: return null
    if (clean.length != 7 || clean[0] != '#') return null
    val rgb = clean.substring(1).toLongOrNull(16) ?: return null
    val r = ((rgb shr 16) and 0xFF).toInt()
    val g = ((rgb shr 8) and 0xFF).toInt()
    val b = (rgb and 0xFF).toInt()
    return Color(r, g, b)
}

private fun wcagLuminance(color: Color): Float {
    fun lin(c: Float): Float = if (c <= 0.03928f) c / 12.92f else ((c + 0.055f) / 1.055f).pow(2.4f)
    return 0.2126f * lin(color.red) + 0.7152f * lin(color.green) + 0.0722f * lin(color.blue)
}

private fun blendOverDarkScrim(fg: Color, scrimAlpha: Float): Color {
    val a = scrimAlpha.coerceIn(0f, 1f)
    val inv = 1f - a
    val sr = 10f / 255f
    val sg = 10f / 255f
    val sb = 14f / 255f
    return Color(
        red = (fg.red * inv + sr * a).coerceIn(0f, 1f),
        green = (fg.green * inv + sg * a).coerceIn(0f, 1f),
        blue = (fg.blue * inv + sb * a).coerceIn(0f, 1f),
        alpha = 1f,
    )
}

@Composable
fun rememberProfileThemeVisuals(theme: ProfileThemeDto?): ResolvedProfileThemeVisuals {
    val cosmetics = LocalProfileCosmeticsSettings.current
    val enabled = cosmetics.enableProfileCosmetics
    return remember(theme, enabled) {
        val primary = parseHexOrNull(theme?.primaryColor)
        val accent = parseHexOrNull(theme?.accentColor)
        if (!enabled || theme == null || !theme.enabled || primary == null || accent == null) {
            ResolvedProfileThemeVisuals(
                isThemed = false,
                primary = WalunaColors.Surface,
                accent = WalunaColors.Surface,
                surfaceTop = WalunaColors.Surface,
                rimBrush = null,
                bodyBrush = null,
                scrimAlpha = 1f,
                pillBackground = Color.White.copy(alpha = 0.06f),
                pillBorder = Color.White.copy(alpha = 0.08f),
            )
        } else {
            val intensity = theme.intensity.coerceIn(0.2f, 1.0f)
            val lumPrimary = wcagLuminance(primary)
            val lumAccent = wcagLuminance(accent)
            val avgLum = (lumPrimary + lumAccent) / 2f
            val maxLum = maxOf(lumPrimary, lumAccent)
            val baseScrim = 1f - intensity * 0.55f
            val contrastBoost = if (maxLum > 0.22f) {
                ((avgLum * 0.55f + maxLum * 0.45f - 0.16f) * 0.58f).coerceIn(0f, 0.36f)
            } else {
                0f
            }
            val scrimAlpha = (baseScrim + contrastBoost).coerceIn(0.32f, 0.82f)
            val surfaceTop = blendOverDarkScrim(primary, scrimAlpha)
            val surfaceBottom = blendOverDarkScrim(accent, (scrimAlpha + 0.06f).coerceAtMost(0.88f))
            ResolvedProfileThemeVisuals(
                isThemed = true,
                primary = primary,
                accent = accent,
                surfaceTop = surfaceTop,
                rimBrush = Brush.verticalGradient(listOf(primary, accent)),
                bodyBrush = Brush.verticalGradient(listOf(surfaceTop, surfaceBottom)),
                scrimAlpha = scrimAlpha,
                pillBackground = Color(
                    red = (accent.red * 0.22f).coerceIn(0f, 1f),
                    green = (accent.green * 0.22f).coerceIn(0f, 1f),
                    blue = (accent.blue * 0.22f).coerceIn(0f, 1f),
                    alpha = 0.55f,
                ),
                pillBorder = accent.copy(alpha = 0.42f),
            )
        }
    }
}

/**
 * Discord Nitro-style themed profile container for Jetpack Compose:
 * - Renders a subtle gradient rim border (`primaryColor` -> `accentColor`) + vertical gradient body
 *   underneath a WCAG luminance-adapted dark glass scrim.
 * - Reverts immediately to `WalunaColors.Surface` when `enableProfileCosmetics` is OFF.
 */
@Composable
fun ThemedProfileCard(
    theme: ProfileThemeDto?,
    modifier: Modifier = Modifier,
    cornerRadius: Dp = 20.dp,
    rimWidth: Dp = 1.5.dp,
    content: @Composable BoxScope.(ResolvedProfileThemeVisuals) -> Unit,
) {
    val visuals = rememberProfileThemeVisuals(theme)
    val outerShape = RoundedCornerShape(cornerRadius)
    if (!visuals.isThemed || visuals.rimBrush == null || visuals.bodyBrush == null) {
        Box(
            modifier = modifier
                .clip(outerShape)
                .background(WalunaColors.Surface),
        ) {
            content(visuals)
        }
    } else {
        val innerShape = RoundedCornerShape((cornerRadius - rimWidth).coerceAtLeast(4.dp))
        Box(
            modifier = modifier
                .clip(outerShape)
                .background(visuals.rimBrush)
                .padding(rimWidth),
        ) {
            Box(
                modifier = Modifier
                    .matchParentSize()
                    .clip(innerShape)
                    .background(visuals.bodyBrush),
            )
            Box(
                modifier = Modifier.clip(innerShape),
            ) {
                content(visuals)
            }
        }
    }
}
