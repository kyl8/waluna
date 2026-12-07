package dev.kyl8.waluna.mobile.ui.profiles

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.ui.components.WalunaImage

@Composable
internal fun ProfileAvatarView(
    name: String,
    avatar: String?,
    accentColor: String?,
    size: Dp,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
) {
    val accent = parseProfileAccent(accentColor)
    Box(
        modifier.size(size)
            .clip(CircleShape)
            .background(
                Brush.linearGradient(
                    listOf(accent.copy(alpha = .9f), Color(0xFF15151A), Color(0xFF09090B)),
                ),
            )
            .border(if (selected) 2.dp else 1.dp, if (selected) WalunaColors.Text else WalunaColors.Border, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            initials(name),
            color = WalunaColors.Text,
            fontFamily = PublicaSansRound,
            fontSize = (size.value * .22f).coerceIn(13f, 30f).sp,
        )
        if (!avatar.isNullOrBlank() && !avatar.startsWith("waluna://avatar/")) {
            WalunaImage(
                avatar,
                name,
                Modifier.fillMaxSize().clip(CircleShape),
                ContentScale.Crop,
                proxyRemote = true,
            )
        }
    }
}

private fun initials(name: String): String = name.trim().split(Regex("\\s+"))
    .filter(String::isNotBlank)
    .take(2)
    .mapNotNull { it.firstOrNull()?.uppercase() }
    .joinToString("")
    .ifBlank { "W" }

private fun parseProfileAccent(value: String?): Color {
    val input = value.orEmpty().trim()
    if (input.startsWith('#')) {
        return runCatching { Color(android.graphics.Color.parseColor(input)) }.getOrDefault(DEFAULT_ACCENT)
    }
    val numbers = Regex("oklch\\(([-.\\d]+)\\s+([-.\\d]+)\\s+([-.\\d]+)")
        .find(input)?.destructured ?: return DEFAULT_ACCENT
    val lightness = numbers.component1().toFloatOrNull() ?: return DEFAULT_ACCENT
    val chroma = numbers.component2().toFloatOrNull() ?: return DEFAULT_ACCENT
    val hue = numbers.component3().toFloatOrNull() ?: return DEFAULT_ACCENT
    val hsv = floatArrayOf(hue.mod(360f), (chroma * 4.4f).coerceIn(.18f, .85f), (lightness * 1.18f).coerceIn(.35f, 1f))
    return Color(android.graphics.Color.HSVToColor(hsv))
}

private val DEFAULT_ACCENT = Color(0xFFE36E5A)
