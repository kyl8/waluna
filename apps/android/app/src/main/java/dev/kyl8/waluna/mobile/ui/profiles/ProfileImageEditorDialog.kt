package dev.kyl8.waluna.mobile.ui.profiles

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import coil3.size.Precision
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.ui.components.LocalWalunaServerUrl
import dev.kyl8.waluna.mobile.ui.components.WalunaAssetResolver
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaPrimaryPill
import dev.kyl8.waluna.mobile.ui.components.WalunaSecondaryPill
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import kotlin.math.min
import kotlin.math.roundToInt

enum class ProfileImageEditorKind { AVATAR, BANNER }

@Composable
internal fun ProfileImageEditorDialog(
    kind: ProfileImageEditorKind,
    rawUrl: String?,
    localBytes: ByteArray? = null,
    initialFraming: ProfileMediaFraming? = null,
    onDismiss: () -> Unit,
    onApply: (ProfileMediaFraming) -> Unit,
) {
    val isAvatar = kind == ProfileImageEditorKind.AVATAR
    val parsed = remember(rawUrl) { parseProfileMediaFraming(rawUrl) }
    var framing by remember(rawUrl, localBytes, initialFraming) {
        mutableStateOf(initialFraming ?: parsed.framing)
    }
    var stageSize by remember { mutableStateOf(IntSize.Zero) }
    var naturalSize by remember(rawUrl, localBytes) { mutableStateOf(Size.Unspecified) }
    var imageLoaded by remember(rawUrl, localBytes) { mutableStateOf(false) }

    val serverUrl = LocalWalunaServerUrl.current
    val resolvedUrl = remember(parsed.url, serverUrl) {
        WalunaAssetResolver.resolve(parsed.url.ifBlank { null }, serverUrl, proxyRemote = true)
    }
    val modelData: Any? = localBytes ?: resolvedUrl
    val context = LocalContext.current
    val density = LocalDensity.current
    val request = remember(modelData, context) {
        modelData?.let {
            ImageRequest.Builder(context)
                .data(it)
                .precision(Precision.INEXACT)
                .build()
        }
    }

    // Compute exact cutout rect inside stage
    val cutoutSize = remember(stageSize, isAvatar, density) {
        val sw = stageSize.width.toFloat()
        val sh = stageSize.height.toFloat()
        if (sw <= 0f || sh <= 0f) {
            Size.Zero
        } else if (isAvatar) {
            val side = min(sw, sh) * 0.76f
            Size(side, side)
        } else {
            val padPx = with(density) { 16.dp.toPx() }
            val maxW = (sw - padPx * 2f).coerceAtLeast(1f)
            val maxH = (sh - padPx * 2f).coerceAtLeast(1f)
            val targetH = maxW * (5f / 16f)
            if (targetH <= maxH) Size(maxW, targetH) else Size(maxH * (16f / 5f), maxH)
        }
    }

    val geometry = remember(cutoutSize, naturalSize, framing) {
        computeCoverGeometry(
            frameWidthPx = cutoutSize.width,
            frameHeightPx = cutoutSize.height,
            naturalWidthPx = if (naturalSize != Size.Unspecified) naturalSize.width else 0f,
            naturalHeightPx = if (naturalSize != Size.Unspecified) naturalSize.height else 0f,
            framing = framing,
        )
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        Column(
            Modifier
                .fillMaxSize()
                .background(WalunaColors.Background)
                .statusBarsPadding()
                .navigationBarsPadding(),
        ) {
            // Header
            Row(
                Modifier
                    .fillMaxWidth()
                    .height(64.dp)
                    .padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    Modifier
                        .size(40.dp)
                        .clip(CircleShape)
                        .background(WalunaColors.Surface)
                        .walunaPressable(pressedScale = 0.94f, onClick = onDismiss),
                    contentAlignment = Alignment.Center,
                ) {
                    WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(16.dp), WalunaColors.TextSecondary)
                }
                Text(
                    text = if (isAvatar) "Ajustar foto" else "Ajustar banner",
                    color = WalunaColors.Text,
                    style = WalunaTypography.Section,
                    modifier = Modifier.weight(1f).padding(horizontal = 14.dp),
                )
                WalunaPrimaryPill(
                    label = "Aplicar",
                    enabled = imageLoaded || modelData == null,
                    onClick = { onApply(framing) },
                )
            }

            // Interactive Non-Destructive Stage
            Box(
                Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .padding(horizontal = 16.dp)
                    .clip(RoundedCornerShape(20.dp))
                    .background(Color(0xFF0A0A0D))
                    .clipToBounds()
                    .onSizeChanged { stageSize = it }
                    .pointerInput(cutoutSize, naturalSize) {
                        detectTransformGestures { _, pan, gestureZoom, _ ->
                            if (cutoutSize.width <= 0f || naturalSize == Size.Unspecified) return@detectTransformGestures
                            val nextZoom = (framing.zoom * gestureZoom).coerceIn(
                                ProfileMediaFraming.MIN_ZOOM,
                                ProfileMediaFraming.MAX_ZOOM,
                            )
                            val updatedGeo = computeCoverGeometry(
                                frameWidthPx = cutoutSize.width,
                                frameHeightPx = cutoutSize.height,
                                naturalWidthPx = naturalSize.width,
                                naturalHeightPx = naturalSize.height,
                                framing = framing.copy(zoom = nextZoom),
                            )
                            val nextX = if (updatedGeo.overflowX > 0.5f) {
                                (framing.x - (pan.x / updatedGeo.overflowX) * 100f).coerceIn(0f, 100f)
                            } else 50f
                            val nextY = if (updatedGeo.overflowY > 0.5f) {
                                (framing.y - (pan.y / updatedGeo.overflowY) * 100f).coerceIn(0f, 100f)
                            } else 50f
                            framing = framing.copy(x = nextX, y = nextY, zoom = nextZoom)
                        }
                    },
                contentAlignment = Alignment.Center,
            ) {
                if (request != null) {
                    val hasDimensions = imageLoaded &&
                        cutoutSize.width > 0f &&
                        naturalSize != Size.Unspecified &&
                        naturalSize.width > 0f &&
                        naturalSize.height > 0f
                    val imgMod = if (hasDimensions) {
                        with(density) {
                            Modifier
                                .requiredSize(geometry.baseWidthPx.toDp(), geometry.baseHeightPx.toDp())
                                .graphicsLayer {
                                    transformOrigin = TransformOrigin.Center
                                    translationX = geometry.offsetX
                                    translationY = geometry.offsetY
                                    scaleX = framing.zoom * if (framing.flipX) -1f else 1f
                                    scaleY = framing.zoom * if (framing.flipY) -1f else 1f
                                }
                        }
                    } else {
                        Modifier.fillMaxSize()
                    }
                    AsyncImage(
                        model = request,
                        contentDescription = null,
                        contentScale = if (hasDimensions) ContentScale.FillBounds else ContentScale.Fit,
                        onSuccess = { state ->
                            val s = state.painter.intrinsicSize
                            if (s.width.isFinite() && s.height.isFinite() && s.width > 0f && s.height > 0f) {
                                naturalSize = s
                            }
                            imageLoaded = true
                        },
                        onError = { imageLoaded = true },
                        modifier = imgMod,
                    )
                }

                // Dimmed scrim outside the active frame cutout
                if (cutoutSize.width > 0f && cutoutSize.height > 0f) {
                    val cornerPx = with(density) { 14.dp.toPx() }
                    Canvas(
                        Modifier
                            .fillMaxSize()
                            .graphicsLayer(compositingStrategy = CompositingStrategy.Offscreen),
                    ) {
                        drawRect(color = Color(0xB809090B))
                        val left = (size.width - cutoutSize.width) / 2f
                        val top = (size.height - cutoutSize.height) / 2f
                        if (isAvatar) {
                            drawCircle(
                                color = Color.Transparent,
                                radius = cutoutSize.width / 2f,
                                center = Offset(size.width / 2f, size.height / 2f),
                                blendMode = BlendMode.Clear,
                            )
                            drawCircle(
                                color = Color.White.copy(alpha = 0.42f),
                                radius = cutoutSize.width / 2f,
                                center = Offset(size.width / 2f, size.height / 2f),
                                style = Stroke(width = 1.25.dp.toPx()),
                            )
                        } else {
                            drawRoundRect(
                                color = Color.Transparent,
                                topLeft = Offset(left, top),
                                size = cutoutSize,
                                cornerRadius = CornerRadius(cornerPx, cornerPx),
                                blendMode = BlendMode.Clear,
                            )
                            drawRoundRect(
                                color = Color.White.copy(alpha = 0.42f),
                                topLeft = Offset(left, top),
                                size = cutoutSize,
                                cornerRadius = CornerRadius(cornerPx, cornerPx),
                                style = Stroke(width = 1.25.dp.toPx()),
                            )
                        }
                    }

                    if (!isAvatar) {
                        Box(
                            Modifier
                                .align(Alignment.TopCenter)
                                .padding(top = 14.dp)
                                .clip(RoundedCornerShape(WalunaShapes.Pill))
                                .background(Color.Black.copy(alpha = 0.6f))
                                .padding(horizontal = 10.dp, vertical = 4.dp),
                        ) {
                            Text(
                                "Área do banner (16:5)",
                                color = WalunaColors.TextSecondary,
                                style = WalunaTypography.Micro,
                            )
                        }
                    }
                }

                if (!imageLoaded && request != null) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(28.dp),
                        color = WalunaColors.Text,
                        strokeWidth = 2.dp,
                    )
                }
            }

            // Minimal Controls Panel
            Column(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(
                    "Arraste para mover · Pince ou deslize para ajustar o zoom",
                    color = WalunaColors.TextFaint,
                    style = WalunaTypography.Micro,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth(),
                )

                // Zoom Slider Row
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(WalunaColors.Surface)
                        .padding(horizontal = 14.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text(
                        "−",
                        color = WalunaColors.TextMuted,
                        fontSize = 18.sp,
                        modifier = Modifier
                            .clip(CircleShape)
                            .clickable {
                                framing = framing.copy(
                                    zoom = (framing.zoom - 0.15f).coerceIn(
                                        ProfileMediaFraming.MIN_ZOOM,
                                        ProfileMediaFraming.MAX_ZOOM,
                                    ),
                                )
                            }
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    )
                    Slider(
                        value = framing.zoom,
                        onValueChange = { z ->
                            framing = framing.copy(
                                zoom = z.coerceIn(
                                    ProfileMediaFraming.MIN_ZOOM,
                                    ProfileMediaFraming.MAX_ZOOM,
                                ),
                            )
                        },
                        valueRange = ProfileMediaFraming.MIN_ZOOM..ProfileMediaFraming.MAX_ZOOM,
                        colors = SliderDefaults.colors(
                            thumbColor = WalunaColors.Text,
                            activeTrackColor = WalunaColors.Text,
                            inactiveTrackColor = Color.White.copy(alpha = 0.14f),
                        ),
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        "+",
                        color = WalunaColors.TextMuted,
                        fontSize = 18.sp,
                        modifier = Modifier
                            .clip(CircleShape)
                            .clickable {
                                framing = framing.copy(
                                    zoom = (framing.zoom + 0.15f).coerceIn(
                                        ProfileMediaFraming.MIN_ZOOM,
                                        ProfileMediaFraming.MAX_ZOOM,
                                    ),
                                )
                            }
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    )
                    Text(
                        "${(framing.zoom * 100f).roundToInt()}%",
                        color = WalunaColors.TextSecondary,
                        fontFamily = FontFamily.Monospace,
                        fontSize = 12.sp,
                        modifier = Modifier.width(42.dp),
                        textAlign = TextAlign.End,
                    )
                }

                // Flip & Reset Controls
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    EditorTogglePill(
                        label = "Espelhar H",
                        active = framing.flipX,
                        modifier = Modifier.weight(1f),
                        onClick = { framing = framing.copy(flipX = !framing.flipX) },
                    )
                    EditorTogglePill(
                        label = "Espelhar V",
                        active = framing.flipY,
                        modifier = Modifier.weight(1f),
                        onClick = { framing = framing.copy(flipY = !framing.flipY) },
                    )
                    WalunaSecondaryPill(
                        label = "Resetar",
                        enabled = !framing.isDefault,
                        onClick = { framing = ProfileMediaFraming.Default },
                    )
                }
            }
        }
    }
}

@Composable
private fun EditorTogglePill(
    label: String,
    active: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Box(
        modifier
            .height(40.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(if (active) WalunaColors.Text else WalunaColors.Surface)
            .walunaPressable(pressedScale = 0.96f, onClick = onClick)
            .padding(horizontal = 12.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            label,
            color = if (active) WalunaColors.Background else WalunaColors.TextSecondary,
            style = WalunaTypography.Meta,
        )
    }
}
