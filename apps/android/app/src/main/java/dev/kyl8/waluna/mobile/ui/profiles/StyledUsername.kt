package dev.kyl8.waluna.mobile.ui.profiles

import android.graphics.Typeface
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.offset
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.kyl8.waluna.mobile.R
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.domain.model.NameStyleDto
import dev.kyl8.waluna.mobile.domain.model.NameStyleOutlineDto
import dev.kyl8.waluna.mobile.ui.components.LocalProfileCosmeticsSettings
import java.io.File
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin

data class AndroidNameFontOption(
    val id: String,
    val label: String,
    val category: String,
    val resId: Int?,
)

val ANDROID_NAME_FONTS = listOf(
    AndroidNameFontOption("default", "Default", "discord", null),
    AndroidNameFontOption("zilla-slab", "Tempo", "discord", R.font.ns_zilla_slab),
    AndroidNameFontOption("cherry-bomb-one", "Sakura", "discord", R.font.ns_cherry_bomb_one),
    AndroidNameFontOption("chicle", "Jellybean", "discord", R.font.ns_chicle),
    AndroidNameFontOption("museo-moderno", "Modern", "discord", R.font.ns_museo_moderno),
    AndroidNameFontOption("cinzel-decorative", "Medieval", "discord", R.font.ns_cinzel_decorative),
    AndroidNameFontOption("pixelify-sans", "8Bit", "discord", R.font.ns_pixelify_sans),
    AndroidNameFontOption("unifraktur-maguntia", "Vampyre", "discord", R.font.ns_unifraktur_maguntia),
    AndroidNameFontOption("bangers", "Monkey Bars", "discord", R.font.ns_bangers),
    AndroidNameFontOption("orbitron", "Mainframe", "discord", R.font.ns_orbitron),
    AndroidNameFontOption("metal-mania", "Headbang", "discord", R.font.ns_metal_mania),
    AndroidNameFontOption("permanent-marker", "Journal", "discord", R.font.ns_permanent_marker),
    AndroidNameFontOption("biorhyme", "BioRhyme", "discord", R.font.ns_biorhyme),
    AndroidNameFontOption("cormorant-garamond", "Frieren Serif", "discord", R.font.ns_cormorant_garamond),
    AndroidNameFontOption("love-letter-tw", "Love Letter Tw", "lain", R.font.ns_courier_prime),
    AndroidNameFontOption("trixie-cyrg-plain", "TrixieCyrG Plain", "lain", R.font.ns_special_elite),
    AndroidNameFontOption("narrowband-prime", "Narrowband Prime ICG", "lain", R.font.ns_vt323),
    AndroidNameFontOption("moms-typewriter", "Mom's Typewriter", "lain", R.font.ns_special_elite),
)

data class AndroidNameStylePreset(
    val id: String,
    val label: String,
    val dto: NameStyleDto?,
)

val ANDROID_NAME_STYLE_PRESETS = listOf(
    AndroidNameStylePreset(
        "candy-gothic",
        "Candy Gothic",
        NameStyleDto("gummy", listOf("#ff6b6b", "#facc15", "#4ade80", "#60a5fa"), null, "unifraktur-maguntia", 1.0f, 1.0f, "candy-gothic"),
    ),
    AndroidNameStylePreset(
        "sakura-toon",
        "Sakura Toon",
        NameStyleDto("toon", listOf("#ec4899"), null, "cherry-bomb-one", 1.0f, 1.0f, "sakura-toon"),
    ),
    AndroidNameStylePreset(
        "neon-flicker",
        "Neon Flicker",
        NameStyleDto("neon", listOf("#38bdf8"), null, "orbitron", 1.1f, 1.0f, "neon-flicker"),
    ),
    AndroidNameStylePreset(
        "five-color-prism",
        "5-Color Prism",
        NameStyleDto("prism", listOf("#ff5f6d", "#ffc371", "#47e891", "#4facfe", "#b06ab3"), null, "museo-moderno", 1.0f, 1.0f, "five-color-prism"),
    ),
    AndroidNameStylePreset(
        "white-pop",
        "White Pop",
        NameStyleDto("pop", listOf("#a855f7"), null, "bangers", 1.0f, 1.0f, "white-pop"),
    ),
    AndroidNameStylePreset(
        "pink-bloom",
        "Pink Bloom",
        NameStyleDto("glow", listOf("#ff6ec7"), null, "chicle", 1.15f, 1.0f, "pink-bloom"),
    ),
    AndroidNameStylePreset(
        "rainbow-flow",
        "Rainbow Flow",
        NameStyleDto("rainbow", listOf("#ff4d6d", "#ffe66d", "#38bdf8"), NameStyleOutlineDto(true, "#141418", 2.0f), "default", 1.0f, 1.0f, "rainbow-flow"),
    ),
    AndroidNameStylePreset(
        "rgb-shift",
        "RGB Shift",
        NameStyleDto("hue-cycle", listOf("#ff5ca8"), null, "pixelify-sans", 1.1f, 1.0f, "rgb-shift"),
    ),
    AndroidNameStylePreset(
        "wired-lain",
        "Wired Lain",
        NameStyleDto("glitch", listOf("#e4e4e7"), null, "trixie-cyrg-plain", 1.0f, 1.0f, "wired-lain"),
    ),
    AndroidNameStylePreset(
        "cyberia-lain",
        "Cyberia Lain",
        NameStyleDto("neon", listOf("#f43f5e"), null, "love-letter-tw", 1.15f, 1.0f, "cyberia-lain"),
    ),
    AndroidNameStylePreset(
        "layer-07-crt",
        "Layer 07 CRT",
        NameStyleDto("shiny", listOf("#38bdf8"), null, "narrowband-prime", 1.0f, 1.1f, "layer-07-crt"),
    ),
    AndroidNameStylePreset(
        "moms-protocol",
        "Mom's Protocol",
        NameStyleDto("gradient", listOf("#f43f5e", "#6366f1"), null, "moms-typewriter", 1.0f, 1.0f, "moms-protocol"),
    ),
    AndroidNameStylePreset(
        "frieren-serif",
        "Frieren Serif",
        NameStyleDto("shiny", listOf("#e2e8f0"), null, "cormorant-garamond", 1.0f, 0.9f, "frieren-serif"),
    ),
    AndroidNameStylePreset("default-clean", "Padrão", null),
)

fun generateSurpriseAndroidNameStyle(): NameStyleDto {
    val nonNull = ANDROID_NAME_STYLE_PRESETS.mapNotNull { it.dto }
    return nonNull.random().copy(presetId = null)
}

private fun parseStyleHex(raw: String?, fallback: Color = Color.White): Color {
    val clean = raw?.trim() ?: return fallback
    if (clean.length != 7 || clean[0] != '#') return fallback
    val rgb = clean.substring(1).toLongOrNull(16) ?: return fallback
    return Color(
        red = ((rgb shr 16) and 0xFF).toInt(),
        green = ((rgb shr 8) and 0xFF).toInt(),
        blue = (rgb and 0xFF).toInt(),
    )
}

private fun lightenColor(c: Color, factor: Float): Color = Color(
    red = (c.red + (1f - c.red) * factor).coerceIn(0f, 1f),
    green = (c.green + (1f - c.green) * factor).coerceIn(0f, 1f),
    blue = (c.blue + (1f - c.blue) * factor).coerceIn(0f, 1f),
    alpha = 1f,
)

private fun darkenColor(c: Color, factor: Float): Color = Color(
    red = (c.red * (1f - factor)).coerceIn(0f, 1f),
    green = (c.green * (1f - factor)).coerceIn(0f, 1f),
    blue = (c.blue * (1f - factor)).coerceIn(0f, 1f),
    alpha = 1f,
)

private fun hsvColor(hueDeg: Float, sat: Float = 0.85f, value: Float = 0.98f): Color {
    val h = ((hueDeg % 360f) + 360f) % 360f
    val c = value * sat
    val x = c * (1f - abs((h / 60f) % 2f - 1f))
    val m = value - c
    val (r, g, b) = when {
        h < 60f -> Triple(c, x, 0f)
        h < 120f -> Triple(x, c, 0f)
        h < 180f -> Triple(0f, c, x)
        h < 240f -> Triple(0f, x, c)
        h < 300f -> Triple(x, 0f, c)
        else -> Triple(c, 0f, x)
    }
    return Color(r + m, g + m, b + m, 1f)
}

@Composable
fun rememberNameFontFamily(fontId: String?, customFontFile: File? = null): FontFamily {
    return remember(fontId, customFontFile?.absolutePath) {
        if (customFontFile != null && customFontFile.isFile) {
            runCatching { FontFamily(Typeface.createFromFile(customFontFile)) }.getOrNull()
                ?: PublicaSansRound
        } else {
            val resId = ANDROID_NAME_FONTS.firstOrNull { it.id == fontId }?.resId
            if (resId != null) FontFamily(Font(resId)) else PublicaSansRound
        }
    }
}

/**
 * Reusable 1:1 Discord + Custom Waluna StyledUsername for Jetpack Compose.
 * - Uses dual-draw (`Stroke` behind `Fill`) so outer outlines remain razor-sharp at small sizes.
 * - Immediately reverts to default monochromatic text when `enableProfileCosmetics` is OFF.
 * - Respects `animateCosmeticsOnHoverOnly` (pauses loops unless `alwaysAnimate` is true).
 */
@Composable
fun StyledUsername(
    name: String,
    nameStyle: NameStyleDto?,
    style: TextStyle,
    modifier: Modifier = Modifier,
    maxLines: Int = 1,
    alwaysAnimate: Boolean = false,
) {
    val cosmetics = LocalProfileCosmeticsSettings.current
    val active = cosmetics.enableProfileCosmetics &&
        nameStyle != null &&
        (nameStyle.effect != "none" || nameStyle.font != "default" || nameStyle.outline?.enabled == true)

    if (!active || nameStyle == null) {
        Text(
            text = name,
            color = WalunaColors.Text,
            style = style,
            maxLines = maxLines,
            overflow = TextOverflow.Ellipsis,
            modifier = modifier,
        )
        return
    }

    val fontFamily = rememberNameFontFamily(nameStyle.font)
    val baseStyle = style.copy(fontFamily = fontFamily)
    val colors = remember(nameStyle.colors) {
        if (nameStyle.colors.isEmpty()) listOf(Color.White)
        else nameStyle.colors.map { parseStyleHex(it) }
    }
    val mainColor = colors.first()
    val speed = nameStyle.speed.coerceIn(0.5f, 2.0f)
    val glow = nameStyle.glowIntensity.coerceIn(0.5f, 1.5f)
    val animate = alwaysAnimate || !cosmetics.animateCosmeticsOnHoverOnly

    val transition = rememberInfiniteTransition(label = "waluna_ns")
    val phase by if (animate) {
        transition.animateFloat(
            initialValue = 0f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(
                animation = tween((3400f / speed).toInt().coerceAtLeast(800), easing = LinearEasing),
                repeatMode = RepeatMode.Restart,
            ),
            label = "ns_phase",
        )
    } else {
        remember { androidx.compose.runtime.mutableFloatStateOf(0f) }
    }

    val outline = nameStyle.outline?.takeIf { it.enabled }

    when (nameStyle.effect.lowercase()) {
        "gummy" -> {
            val candy = if (colors.size >= 2) colors else listOf(
                Color(0xFFFF6B6B), Color(0xFFFACC15), Color(0xFF4ADE80), Color(0xFF60A5FA),
            )
            Row(modifier = modifier) {
                name.forEachIndexed { idx, ch ->
                    val offsetPhase = (phase + idx * 0.045f) % 1f
                    val squish = if (animate && offsetPhase < 0.35f) {
                        sin((offsetPhase / 0.35f) * PI * 2.0).toFloat()
                    } else 0f
                    Text(
                        text = ch.toString(),
                        color = candy[idx % candy.size],
                        style = baseStyle,
                        maxLines = 1,
                        modifier = Modifier.graphicsLayer {
                            scaleX = 1f + squish * 0.22f
                            scaleY = 1f - squish * 0.20f
                        },
                    )
                }
            }
        }

        "toon" -> {
            val strokeColor = if (outline != null) parseStyleHex(outline.color, darkenColor(mainColor, 0.62f))
            else darkenColor(mainColor, 0.62f)
            val glossBrush = Brush.verticalGradient(
                listOf(Color.White, lightenColor(mainColor, 0.45f), mainColor, darkenColor(mainColor, 0.15f)),
            )
            Box(modifier = modifier) {
                Text(
                    text = name,
                    color = strokeColor,
                    style = baseStyle.copy(
                        drawStyle = Stroke(width = 7f, join = StrokeJoin.Round),
                    ),
                    maxLines = maxLines,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = name,
                    style = baseStyle.copy(brush = glossBrush),
                    maxLines = maxLines,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        "pop" -> {
            Box(modifier = modifier) {
                Text(
                    text = name,
                    color = darkenColor(mainColor, 0.35f),
                    style = baseStyle,
                    maxLines = maxLines,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.offset(y = 2.5.dp),
                )
                Text(
                    text = name,
                    color = mainColor,
                    style = baseStyle,
                    maxLines = maxLines,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.offset(y = 1.5.dp),
                )
                Text(
                    text = name,
                    color = Color.White,
                    style = baseStyle,
                    maxLines = maxLines,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        "neon" -> {
            val flickerAlpha = if (animate && ((phase > 0.15f && phase < 0.18f) || (phase > 0.22f && phase < 0.25f))) 0.78f else 1f
            Text(
                text = name,
                color = Color.White.copy(alpha = flickerAlpha),
                style = baseStyle.copy(
                    shadow = Shadow(
                        color = mainColor,
                        offset = Offset.Zero,
                        blurRadius = 18f * glow,
                    ),
                ),
                maxLines = maxLines,
                overflow = TextOverflow.Ellipsis,
                modifier = modifier,
            )
        }

        "glow" -> {
            Text(
                text = name,
                color = mainColor,
                style = baseStyle.copy(
                    shadow = Shadow(
                        color = mainColor.copy(alpha = 0.85f),
                        offset = Offset.Zero,
                        blurRadius = 22f * glow,
                    ),
                ),
                maxLines = maxLines,
                overflow = TextOverflow.Ellipsis,
                modifier = modifier,
            )
        }

        "hue-cycle" -> {
            val dynamicColor = if (animate) hsvColor(phase * 360f) else mainColor
            Text(
                text = name,
                color = dynamicColor,
                style = baseStyle.copy(
                    shadow = Shadow(
                        color = dynamicColor.copy(alpha = 0.7f),
                        offset = Offset.Zero,
                        blurRadius = 14f * glow,
                    ),
                ),
                maxLines = maxLines,
                overflow = TextOverflow.Ellipsis,
                modifier = modifier,
            )
        }

        "gradient", "prism", "rainbow", "aurora", "shiny" -> {
            val stops = when (nameStyle.effect.lowercase()) {
                "rainbow" -> listOf(
                    Color(0xFFFF4D6D), Color(0xFFFF9F1C), Color(0xFFFFE66D),
                    Color(0xFF4ADE80), Color(0xFF38BDF8), Color(0xFFA855F7), Color(0xFFFF4D6D),
                )
                "shiny" -> listOf(mainColor, Color.White, mainColor)
                else -> if (colors.size >= 2) colors + colors.first() else listOf(lightenColor(mainColor, 0.35f), mainColor)
            }
            val shift = phase * 320f
            val brush = Brush.linearGradient(
                colors = stops,
                start = Offset(shift - 160f, 0f),
                end = Offset(shift + 220f, 40f),
            )
            Box(modifier = modifier) {
                if (outline != null) {
                    Text(
                        text = name,
                        color = parseStyleHex(outline.color, Color(0xFF141418)),
                        style = baseStyle.copy(
                            drawStyle = Stroke(width = (outline.width * 2.5f).coerceIn(2f, 10f), join = StrokeJoin.Round),
                        ),
                        maxLines = maxLines,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Text(
                    text = name,
                    style = baseStyle.copy(brush = brush),
                    maxLines = maxLines,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        "glitch" -> {
            val glitching = animate && phase > 0.86f
            Box(modifier = modifier) {
                if (glitching) {
                    Text(
                        text = name,
                        color = Color(0xFF22D3EE).copy(alpha = 0.85f),
                        style = baseStyle,
                        maxLines = maxLines,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.offset(x = (-1.5).dp),
                    )
                    Text(
                        text = name,
                        color = Color(0xFFF43F5E).copy(alpha = 0.85f),
                        style = baseStyle,
                        maxLines = maxLines,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.offset(x = 1.5.dp),
                    )
                }
                Text(
                    text = name,
                    color = mainColor,
                    style = baseStyle,
                    maxLines = maxLines,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        else -> {
            // solid / sparkles / none with custom font or outline
            Box(modifier = modifier) {
                if (outline != null) {
                    Text(
                        text = name,
                        color = parseStyleHex(outline.color, Color(0xFF141418)),
                        style = baseStyle.copy(
                            drawStyle = Stroke(width = (outline.width * 2.5f).coerceIn(2f, 10f), join = StrokeJoin.Round),
                        ),
                        maxLines = maxLines,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Text(
                    text = name,
                    color = if (nameStyle.effect == "none") WalunaColors.Text else mainColor,
                    style = baseStyle,
                    maxLines = maxLines,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}
