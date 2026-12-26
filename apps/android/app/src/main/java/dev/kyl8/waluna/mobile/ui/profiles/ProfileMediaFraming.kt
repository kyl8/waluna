package dev.kyl8.waluna.mobile.ui.profiles

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.painter.ColorPainter
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntSize
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import coil3.size.Precision
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.ui.components.LocalWalunaServerUrl
import dev.kyl8.waluna.mobile.ui.components.WalunaAssetResolver
import java.util.Locale
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.round

data class ProfileMediaFraming(
    /** Horizontal focal point in [0, 100], 50 = centered */
    val x: Float = 50f,
    /** Vertical focal point in [0, 100], 50 = centered */
    val y: Float = 50f,
    /** Zoom multiplier in [1, 3], 1 = cover fit */
    val zoom: Float = 1f,
    val flipX: Boolean = false,
    val flipY: Boolean = false,
) {
    val isDefault: Boolean
        get() = abs(x - 50f) < 0.05f &&
            abs(y - 50f) < 0.05f &&
            abs(zoom - 1f) < 0.005f &&
            !flipX &&
            !flipY

    companion object {
        const val MIN_ZOOM = 1f
        const val MAX_ZOOM = 3f
        val Default = ProfileMediaFraming()
    }
}

data class ParsedProfileMedia(
    val url: String,
    val framing: ProfileMediaFraming,
    val hasFraming: Boolean,
)

private const val FRAMING_HASH_PREFIX = "#wf="

private fun clampFloat(value: Float, min: Float, max: Float): Float =
    if (!value.isFinite()) min else value.coerceIn(min, max)

private fun roundDigits(value: Float, digits: Int): Float {
    val factor = 10.0.pow(digits).toFloat()
    return round(value * factor) / factor
}

private fun formatCompact(value: Float, digits: Int): String {
    val rounded = roundDigits(value, digits)
    val raw = String.format(Locale.US, "%.${digits}f", rounded)
    return raw.trimEnd('0').trimEnd('.')
}

fun parseProfileMediaFraming(raw: String?): ParsedProfileMedia {
    if (raw.isNullOrBlank()) {
        return ParsedProfileMedia("", ProfileMediaFraming.Default, false)
    }
    val hashIndex = raw.indexOf(FRAMING_HASH_PREFIX)
    if (hashIndex == -1) {
        return ParsedProfileMedia(raw, ProfileMediaFraming.Default, false)
    }
    val cleanUrl = raw.substring(0, hashIndex)
    val parts = raw.substring(hashIndex + FRAMING_HASH_PREFIX.length).split(',')
    val x = clampFloat(parts.getOrNull(0)?.toFloatOrNull() ?: 50f, 0f, 100f)
    val y = clampFloat(parts.getOrNull(1)?.toFloatOrNull() ?: 50f, 0f, 100f)
    val zoom = clampFloat(
        parts.getOrNull(2)?.toFloatOrNull() ?: 1f,
        ProfileMediaFraming.MIN_ZOOM,
        ProfileMediaFraming.MAX_ZOOM,
    )
    val flipX = parts.getOrNull(3) == "1"
    val flipY = parts.getOrNull(4) == "1"
    val framing = ProfileMediaFraming(x = x, y = y, zoom = zoom, flipX = flipX, flipY = flipY)
    return ParsedProfileMedia(url = cleanUrl, framing = framing, hasFraming = !framing.isDefault)
}

fun serializeProfileMediaFraming(rawUrl: String, framing: ProfileMediaFraming): String {
    val cleanUrl = parseProfileMediaFraming(rawUrl).url
    if (cleanUrl.isBlank()) return ""
    val normalized = ProfileMediaFraming(
        x = roundDigits(clampFloat(framing.x, 0f, 100f), 2),
        y = roundDigits(clampFloat(framing.y, 0f, 100f), 2),
        zoom = roundDigits(
            clampFloat(framing.zoom, ProfileMediaFraming.MIN_ZOOM, ProfileMediaFraming.MAX_ZOOM),
            3,
        ),
        flipX = framing.flipX,
        flipY = framing.flipY,
    )
    if (normalized.isDefault) return cleanUrl
    return buildString {
        append(cleanUrl)
        append(FRAMING_HASH_PREFIX)
        append(formatCompact(normalized.x, 2))
        append(',')
        append(formatCompact(normalized.y, 2))
        append(',')
        append(formatCompact(normalized.zoom, 3))
        append(',')
        append(if (normalized.flipX) '1' else '0')
        append(',')
        append(if (normalized.flipY) '1' else '0')
    }
}

internal data class CoverGeometry(
    val baseWidthPx: Float,
    val baseHeightPx: Float,
    val overflowX: Float,
    val overflowY: Float,
    val offsetX: Float,
    val offsetY: Float,
)

internal fun computeCoverGeometry(
    frameWidthPx: Float,
    frameHeightPx: Float,
    naturalWidthPx: Float,
    naturalHeightPx: Float,
    framing: ProfileMediaFraming,
): CoverGeometry {
    if (frameWidthPx <= 0f || frameHeightPx <= 0f || naturalWidthPx <= 0f || naturalHeightPx <= 0f) {
        return CoverGeometry(
            baseWidthPx = frameWidthPx.coerceAtLeast(1f),
            baseHeightPx = frameHeightPx.coerceAtLeast(1f),
            overflowX = 0f,
            overflowY = 0f,
            offsetX = 0f,
            offsetY = 0f,
        )
    }
    val coverScale = max(frameWidthPx / naturalWidthPx, frameHeightPx / naturalHeightPx)
    val baseW = naturalWidthPx * coverScale
    val baseH = naturalHeightPx * coverScale
    val zoom = clampFloat(framing.zoom, ProfileMediaFraming.MIN_ZOOM, ProfileMediaFraming.MAX_ZOOM)
    val drawW = baseW * zoom
    val drawH = baseH * zoom
    val overflowX = max(0f, drawW - frameWidthPx)
    val overflowY = max(0f, drawH - frameHeightPx)
    val offsetX = ((50f - clampFloat(framing.x, 0f, 100f)) / 100f) * overflowX
    val offsetY = ((50f - clampFloat(framing.y, 0f, 100f)) / 100f) * overflowY
    return CoverGeometry(baseW, baseH, overflowX, overflowY, offsetX, offsetY)
}

/**
 * Renders a profile avatar or banner applying non-destructive `#wf=x,y,zoom,flipX,flipY`
 * framing with pixel-exact parity to the desktop editor — preserving animated GIFs.
 */
@Composable
internal fun ProfileFramedImage(
    rawUrl: String?,
    contentDescription: String?,
    modifier: Modifier = Modifier,
    localBytes: ByteArray? = null,
    explicitFraming: ProfileMediaFraming? = null,
    proxyRemote: Boolean = true,
    backgroundColor: Color = WalunaColors.Surface,
) {
    val parsed = remember(rawUrl) { parseProfileMediaFraming(rawUrl) }
    val framing = explicitFraming ?: parsed.framing
    val serverUrl = LocalWalunaServerUrl.current
    val resolvedUrl = remember(parsed.url, serverUrl, proxyRemote) {
        WalunaAssetResolver.resolve(parsed.url.ifBlank { null }, serverUrl, proxyRemote)
    }
    val modelData: Any? = localBytes ?: resolvedUrl
    if (modelData == null) {
        if (backgroundColor != Color.Transparent) {
            Box(modifier.background(backgroundColor))
        } else {
            Box(modifier)
        }
        return
    }

    val context = LocalContext.current
    val density = LocalDensity.current
    val placeholderPainter = remember(backgroundColor) {
        if (backgroundColor == Color.Transparent) null else ColorPainter(backgroundColor)
    }
    val request = remember(modelData, context) {
        ImageRequest.Builder(context)
            .data(modelData)
            .precision(Precision.INEXACT)
            .build()
    }

    var frameSize by remember { mutableStateOf(IntSize.Zero) }
    var naturalSize by remember(modelData) { mutableStateOf(Size.Unspecified) }

    Box(
        modifier = modifier
            .clipToBounds()
            .onSizeChanged { frameSize = it },
        contentAlignment = Alignment.Center,
    ) {
        if (framing.isDefault) {
            AsyncImage(
                model = request,
                contentDescription = contentDescription,
                placeholder = placeholderPainter,
                error = placeholderPainter,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        } else {
            val hasNatural = naturalSize != Size.Unspecified &&
                naturalSize.width.isFinite() &&
                naturalSize.height.isFinite() &&
                naturalSize.width > 0f &&
                naturalSize.height > 0f &&
                frameSize.width > 0 &&
                frameSize.height > 0

            val imageModifier = if (hasNatural) {
                val geo = computeCoverGeometry(
                    frameWidthPx = frameSize.width.toFloat(),
                    frameHeightPx = frameSize.height.toFloat(),
                    naturalWidthPx = naturalSize.width,
                    naturalHeightPx = naturalSize.height,
                    framing = framing,
                )
                with(density) {
                    Modifier
                        .requiredSize(geo.baseWidthPx.toDp(), geo.baseHeightPx.toDp())
                        .graphicsLayer {
                            transformOrigin = TransformOrigin.Center
                            translationX = geo.offsetX
                            translationY = geo.offsetY
                            scaleX = framing.zoom * if (framing.flipX) -1f else 1f
                            scaleY = framing.zoom * if (framing.flipY) -1f else 1f
                        }
                }
            } else {
                Modifier
                    .fillMaxSize()
                    .graphicsLayer {
                        transformOrigin = TransformOrigin.Center
                        val tx = ((50f - framing.x) / 100f) * (framing.zoom - 1f) * size.width
                        val ty = ((50f - framing.y) / 100f) * (framing.zoom - 1f) * size.height
                        translationX = tx
                        translationY = ty
                        scaleX = framing.zoom * if (framing.flipX) -1f else 1f
                        scaleY = framing.zoom * if (framing.flipY) -1f else 1f
                    }
            }

            AsyncImage(
                model = request,
                contentDescription = contentDescription,
                placeholder = placeholderPainter,
                error = placeholderPainter,
                contentScale = if (hasNatural) ContentScale.FillBounds else ContentScale.Crop,
                onSuccess = { state ->
                    val s = state.painter.intrinsicSize
                    if (s.width.isFinite() && s.height.isFinite() && s.width > 0f && s.height > 0f) {
                        naturalSize = s
                    }
                },
                modifier = imageModifier,
            )
        }
    }
}
