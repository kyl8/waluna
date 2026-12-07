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

object WalunaColors {
    val Background = Color(0xFF0A0A0B)
    val Navigation = Color(0xFF0D0D0F)
    val Surface = Color(0xFF111113)
    val SurfaceRaised = Color(0xFF171719)
    val SurfacePressed = Color(0xFF1C1C1F)
    val Border = Color(0xFF27272A)
    val Text = Color(0xFFF4F4F5)
    val TextMuted = Color(0xFFA1A1AA)
    val TextFaint = Color(0xFF71717A)
    val Cyan = Color(0xFF67E8F9)
    val Green = Color(0xFF34D399)
    val Red = Color(0xFFF87171)
}

object WalunaSpacing {
    val Screen = 16.dp
    val Section = 24.dp
    val Item = 12.dp
    val Tight = 8.dp
}

object WalunaShapes {
    val Card = 8.dp
    val Control = 16.dp
    val Pill = 999.dp
}

val PublicaSansRound = FontFamily(
    Font(R.font.publica_sans_round_rg, FontWeight.Normal),
    Font(R.font.publica_sans_round_md, FontWeight.Medium),
    Font(R.font.publica_sans_round_bd, FontWeight.Bold),
    Font(R.font.publica_sans_round_xbd, FontWeight.ExtraBold),
)

object WalunaTypography {
    val Title = TextStyle(fontFamily = PublicaSansRound, fontWeight = FontWeight.ExtraBold, fontSize = 20.sp, lineHeight = 24.sp)
    val Section = TextStyle(fontFamily = PublicaSansRound, fontWeight = FontWeight.Bold, fontSize = 17.sp, lineHeight = 21.sp)
    val CardTitle = TextStyle(fontFamily = PublicaSansRound, fontWeight = FontWeight.Bold, fontSize = 13.sp, lineHeight = 16.sp)
    val Body = TextStyle(fontFamily = PublicaSansRound, fontWeight = FontWeight.Normal, fontSize = 13.sp, lineHeight = 18.sp)
    val Meta = TextStyle(fontFamily = PublicaSansRound, fontWeight = FontWeight.Medium, fontSize = 11.sp, lineHeight = 14.sp)
    val Nav = TextStyle(fontFamily = PublicaSansRound, fontWeight = FontWeight.Medium, fontSize = 11.sp, lineHeight = 13.sp)
}

private val WalunaScheme = darkColorScheme(
    background = WalunaColors.Background,
    surface = WalunaColors.Surface,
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
