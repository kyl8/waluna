package dev.kyl8.waluna.mobile.ui.profiles

import android.graphics.Color as AndroidColor
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import java.util.Locale

private val PresetSwatches = listOf(
    "#E4E4E7", "#67E8F9", "#818CF8", "#A78BFA", "#F472B6", "#FB7185", "#FBBF24", "#34D399",
)

/**
 * Custom Waluna minimalist color picker with interactive hue slider, presets,
 * and unified HEX / RGB direct input.
 */
@Composable
fun WalunaColorPicker(
    value: String?,
    onChange: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val initialColor = remember(value) { parseProfileAccent(value) }
    val initialHsv = remember(initialColor) {
        FloatArray(3).also { AndroidColor.colorToHSV(initialColor.toArgb(), it) }
    }
    var hue by remember(value) { mutableFloatStateOf(initialHsv[0]) }
    var sat by remember(value) { mutableFloatStateOf(initialHsv[1].coerceIn(0.15f, 1f)) }
    var bri by remember(value) { mutableFloatStateOf(initialHsv[2].coerceIn(0.35f, 1f)) }
    var textInput by remember(value) { mutableStateOf(toHex(initialColor)) }

    fun emitHsv(h: Float, s: Float, v: Float) {
        val hex = String.format(Locale.ROOT, "#%06X", AndroidColor.HSVToColor(floatArrayOf(h, s, v)) and 0xFFFFFF)
        textInput = hex
        onChange(hex)
    }

    Column(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(Color.White.copy(alpha = 0.04f))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        // Preset monochrome & accent dots
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            PresetSwatches.forEach { hex ->
                val color = parseHexColorOrNull(hex) ?: WalunaColors.Text
                val active = textInput.equals(hex, ignoreCase = true)
                Box(
                    Modifier
                        .size(26.dp)
                        .clip(CircleShape)
                        .background(color)
                        .walunaPressable(pressedScale = .88f) {
                            textInput = hex
                            onChange(hex)
                        },
                    contentAlignment = Alignment.Center,
                ) {
                    if (active) {
                        Box(Modifier.size(8.dp).clip(CircleShape).background(WalunaColors.Background))
                    }
                }
            }
        }

        // Smooth hue gradient bar (clipped cleanly with rounded ends)
        val hueSpectrum = remember {
            listOf(
                Color.Red, Color.Yellow, Color.Green, Color.Cyan, Color.Blue, Color.Magenta, Color.Red,
            )
        }
        Box(
            Modifier
                .fillMaxWidth()
                .height(22.dp)
                .clip(RoundedCornerShape(999.dp))
                .pointerInput(Unit) {
                    detectTapGestures { offset ->
                        val fraction = (offset.x / size.width.coerceAtLeast(1)).coerceIn(0f, 1f)
                        hue = fraction * 360f
                        emitHsv(hue, sat.coerceAtLeast(0.55f), bri.coerceAtLeast(0.85f))
                    }
                }
                .pointerInput(Unit) {
                    detectDragGestures { change, _ ->
                        change.consume()
                        val fraction = (change.position.x / size.width.coerceAtLeast(1)).coerceIn(0f, 1f)
                        hue = fraction * 360f
                        emitHsv(hue, sat.coerceAtLeast(0.55f), bri.coerceAtLeast(0.85f))
                    }
                },
        ) {
            Canvas(Modifier.fillMaxSize()) {
                drawRect(brush = Brush.horizontalGradient(hueSpectrum))
                val x = (hue / 360f).coerceIn(0f, 1f) * size.width
                drawCircle(
                    color = Color.White,
                    radius = 8.dp.toPx(),
                    center = Offset(x.coerceIn(9.dp.toPx(), size.width - 9.dp.toPx()), center.y),
                    style = Stroke(width = 2.5.dp.toPx()),
                )
            }
        }

        // Single clean HEX / RGB input with live swatch preview
        Row(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .background(WalunaColors.Background)
                .padding(horizontal = 10.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Box(Modifier.size(20.dp).clip(CircleShape).background(parseProfileAccent(textInput)))
            BasicTextField(
                value = textInput,
                onValueChange = { raw ->
                    textInput = raw
                    parseHexOrRgb(raw)?.let(onChange)
                },
                singleLine = true,
                cursorBrush = SolidColor(WalunaColors.Text),
                textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 12.5.sp),
                modifier = Modifier.weight(1f),
                decorationBox = { inner ->
                    Box {
                        if (textInput.isBlank()) {
                            Text("#HEX ou 255, 120, 80", color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
                        }
                        inner()
                    }
                },
            )
            Text("HEX / RGB", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
        }
    }
}

private fun toHex(color: Color): String =
    String.format(Locale.ROOT, "#%06X", color.toArgb() and 0xFFFFFF)

private fun parseHexOrRgb(raw: String): String? {
    val trimmed = raw.trim()
    if (trimmed.matches(Regex("^#[0-9a-fA-F]{6}$"))) return trimmed.uppercase(Locale.ROOT)
    val rgb = Regex("^rgb\\(?\\s*(\\d{1,3})\\s*,\\s*(\\d{1,3})\\s*,\\s*(\\d{1,3})\\s*\\)?$|^(\\d{1,3})\\s*,\\s*(\\d{1,3})\\s*,\\s*(\\d{1,3})$", RegexOption.IGNORE_CASE)
        .find(trimmed) ?: return null
    val r = (rgb.groupValues[1].ifBlank { rgb.groupValues[4] }).toIntOrNull()?.coerceIn(0, 255) ?: return null
    val g = (rgb.groupValues[2].ifBlank { rgb.groupValues[5] }).toIntOrNull()?.coerceIn(0, 255) ?: return null
    val b = (rgb.groupValues[3].ifBlank { rgb.groupValues[6] }).toIntOrNull()?.coerceIn(0, 255) ?: return null
    return String.format(Locale.ROOT, "#%02X%02X%02X", r, g, b)
}
