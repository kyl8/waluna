package dev.kyl8.waluna.mobile.core.design

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.kyl8.waluna.mobile.R

/**
 * Waluna monochrome dark identity — deep obsidian background, borderless tonal surfaces,
 * subtle white alpha elevation, and crisp neutral contrast.
 */
object WalunaColors {
    val Background = Color(0xFF08080A)
    val Sheet = Color(0xFF0B0B0D)
    val Navigation = Color(0xEB0E0E12)
    val Surface = Color(0xFF101013)
    val SurfaceRaised = Color(0xFF16161A)
    val SurfacePressed = Color(0xFF1D1D22)
    val SurfaceSubtle = Color(0x0AFFFFFF)
    val Hairline = Color(0x0EFFFFFF)
    val Border = Color(0x16FFFFFF)
    val Text = Color(0xFFF4F4F5)
    val TextSecondary = Color(0xFFD4D4D8)
    val TextMuted = Color(0xFFA1A1AA)
    val TextFaint = Color(0xFF71717A)
    val Accent = Color(0xFFE4E4E7)
    val Cyan = Color(0xFF67E8F9)
    val Green = Color(0xFF34D399)
    val Amber = Color(0xFFFBBF24)
    val Red = Color(0xFFF87171)
}

object WalunaSpacing {
    val Screen = 16.dp
    val Section = 24.dp
    val Item = 12.dp
    val Tight = 8.dp
}

object WalunaShapes {
    val Card = 12.dp
    val Sheet = 24.dp
    val Control = 14.dp
    val Pill = 999.dp
}

val PublicaSansRound = FontFamily(
    Font(R.font.publica_sans_round_rg, FontWeight.Normal),
    Font(R.font.publica_sans_round_md, FontWeight.Medium),
    Font(R.font.publica_sans_round_bd, FontWeight.Bold),
    Font(R.font.publica_sans_round_xbd, FontWeight.ExtraBold),
)

object WalunaTypography {
    val Display = TextStyle(fontFamily = PublicaSansRound, fontWeight = FontWeight.ExtraBold, fontSize = 26.sp, lineHeight = 30.sp, letterSpacing = (-0.5).sp)
    val Title = TextStyle(fontFamily = PublicaSansRound, fontWeight = FontWeight.ExtraBold, fontSize = 20.sp, lineHeight = 24.sp, letterSpacing = (-0.3).sp)
    val Section = TextStyle(fontFamily = PublicaSansRound, fontWeight = FontWeight.Bold, fontSize = 16.sp, lineHeight = 20.sp, letterSpacing = (-0.2).sp)
    val CardTitle = TextStyle(fontFamily = PublicaSansRound, fontWeight = FontWeight.Bold, fontSize = 13.5.sp, lineHeight = 17.sp)
    val Body = TextStyle(fontFamily = PublicaSansRound, fontWeight = FontWeight.Normal, fontSize = 13.sp, lineHeight = 19.sp)
    val Meta = TextStyle(fontFamily = PublicaSansRound, fontWeight = FontWeight.Medium, fontSize = 11.sp, lineHeight = 14.sp)
    val Micro = TextStyle(fontFamily = PublicaSansRound, fontWeight = FontWeight.Medium, fontSize = 10.sp, lineHeight = 13.sp)
    val Nav = TextStyle(fontFamily = PublicaSansRound, fontWeight = FontWeight.Medium, fontSize = 10.5.sp, lineHeight = 13.sp)
}

private val WalunaScheme = darkColorScheme(
    background = WalunaColors.Background,
    surface = WalunaColors.Surface,
    surfaceVariant = WalunaColors.SurfaceRaised,
    onBackground = WalunaColors.Text,
    onSurface = WalunaColors.Text,
    primary = WalunaColors.Text,
    onPrimary = Color.Black,
    error = WalunaColors.Red,
)

@Composable
fun WalunaTheme(content: @Composable () -> Unit) {
    @Suppress("UNUSED_VARIABLE") val dark = isSystemInDarkTheme()
    MaterialTheme(colorScheme = WalunaScheme, typography = MaterialTheme.typography, content = content)
}
