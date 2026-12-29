package dev.kyl8.waluna.mobile.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.ripple
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.painter.ColorPainter
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import coil3.request.crossfade
import coil3.size.Precision
import dev.kyl8.waluna.mobile.R
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaSpacing
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.AnimeDto
import dev.kyl8.waluna.mobile.domain.model.UserProfile
import dev.kyl8.waluna.mobile.ui.common.UiState
import dev.kyl8.waluna.mobile.ui.profiles.ProfileAvatarView
import java.net.URI
import java.net.URLEncoder

enum class WalunaIcon {
    HOME, SEARCH, FILTER, LIBRARY, FOLDER, MORE, BACK, PROFILE, CALENDAR, DOWNLOAD,
    SETTINGS, PLAY, PAUSE, REWIND, FORWARD, ROTATE, FIT, PIP, LOCK, UNLOCK, PLUS,
    SHARE, CLOSE, REFRESH, CHEVRON_LEFT, CHEVRON_RIGHT, ARROW_UP, ARROW_DOWN, HEART,
    LIST, CHECK, DESKTOP, QR_CODE, EDIT, TRASH, SYNC, KEY, UPLOAD, PEERS, STAR,
    SPARKLES, STORE, EXTERNAL_LINK, CHEVRON_DOWN, MALE, FEMALE, CAKE, PALETTE,
    WARNING, SHUFFLE, GLOBE, INFO, ANILIST, SCROBBLE, BELL,
}

data class NotificationBellHook(
    val unreadCount: Int = 0,
    val onOpen: () -> Unit = {},
)

data class ProfileCosmeticsSettingsLocal(
    val enableProfileCosmetics: Boolean = true,
    val animateCosmeticsOnHoverOnly: Boolean = false,
)

val LocalWalunaServerUrl = compositionLocalOf { "" }
val LocalActiveProfile = compositionLocalOf<UserProfile?> { null }
val LocalDisablePersonalization = compositionLocalOf { false }
val LocalProfileCosmeticsSettings = compositionLocalOf { ProfileCosmeticsSettingsLocal() }
val LocalNotificationBell = compositionLocalOf<NotificationBellHook?> { null }

private val WalunaRipple = ripple(bounded = true, color = Color.White.copy(alpha = 0.14f))

/**
 * Zero-allocation Material 3 hardware ripple click handler — avoids spawning
 * per-card coroutines and Animatable instances during fast 120Hz scrolling.
 */
fun Modifier.walunaPressable(
    enabled: Boolean = true,
    @Suppress("UNUSED_PARAMETER") pressedScale: Float = .985f,
    onClick: () -> Unit,
): Modifier = this
    .then(if (!enabled) Modifier.graphicsLayer { alpha = .55f } else Modifier)
    .clickable(
        interactionSource = null,
        indication = WalunaRipple,
        enabled = enabled,
        onClick = onClick,
    )

@Composable
fun WalunaGlyph(
    icon: WalunaIcon,
    modifier: Modifier = Modifier,
    color: Color = WalunaColors.Text,
) {
    Image(
        imageVector = icon.toImageVector(),
        contentDescription = null,
        colorFilter = ColorFilter.tint(color),
        modifier = modifier,
    )
}

@Composable
fun WalunaImage(
    url: String?,
    contentDescription: String?,
    modifier: Modifier,
    contentScale: ContentScale = ContentScale.Crop,
    alignment: Alignment = Alignment.Center,
    proxyRemote: Boolean = false,
    backgroundColor: Color = WalunaColors.Surface,
) {
    val serverUrl = LocalWalunaServerUrl.current
    val resolvedUrl = remember(url, serverUrl, proxyRemote) {
        WalunaAssetResolver.resolve(url, serverUrl, proxyRemote)
    }
    if (resolvedUrl.isNullOrBlank()) {
        if (backgroundColor != Color.Transparent) {
            Box(modifier.background(backgroundColor))
        } else {
            Box(modifier)
        }
        return
    }
    val context = LocalContext.current
    val placeholderPainter = remember(backgroundColor) {
        if (backgroundColor == Color.Transparent) null else ColorPainter(backgroundColor)
    }
    val request = remember(resolvedUrl, context) {
        ImageRequest.Builder(context)
            .data(resolvedUrl)
            .precision(Precision.INEXACT)
            .crossfade(false)
            .build()
    }
    // Use Coil placeholder/error painters instead of Modifier.background() to eliminate 2x overdraw once loaded.
    AsyncImage(
        model = request,
        contentDescription = contentDescription,
        placeholder = placeholderPainter,
        error = placeholderPainter,
        contentScale = contentScale,
        alignment = alignment,
        modifier = modifier,
    )
}

object WalunaAssetResolver {
    private val PROXY_REQUIRED_HOST_SUFFIXES = listOf(
        "fanart.tv",
        "thetvdb.com",
        "thetvdb.org",
    )

    private fun requiresProxy(host: String): Boolean =
        PROXY_REQUIRED_HOST_SUFFIXES.any { suffix -> host == suffix || host.endsWith(".$suffix") }

    fun resolve(url: String?, serverUrl: String, proxyRemote: Boolean = false): String? {
        if (url.isNullOrBlank() || serverUrl.isBlank()) return url
        val cleanUrl = url.substringBefore("#wf=").trim()
        if (cleanUrl.isBlank()) return null
        if (cleanUrl.startsWith('/')) {
            val normalized = when {
                cleanUrl.startsWith("/avatars/") -> "/plugins/cr_avatars$cleanUrl"
                cleanUrl.startsWith("/banners/") -> "/plugins/cr_banners$cleanUrl"
                else -> cleanUrl
            }
            val path = if (normalized == "/api" || normalized.startsWith("/api/")) normalized else "/api$normalized"
            return serverUrl.trimEnd('/') + path
        }
        val parsed = runCatching { URI(cleanUrl) }.getOrNull() ?: return cleanUrl
        val host = parsed.host?.lowercase().orEmpty()
        if (host !in setOf("127.0.0.1", "localhost", "0.0.0.0")) {
            if (!proxyRemote && !requiresProxy(host)) return cleanUrl
            val encoded = URLEncoder.encode(cleanUrl, Charsets.UTF_8.name()).replace("+", "%20")
            return serverUrl.trimEnd('/') + "/api/images/proxy?url=$encoded"
        }
        val path = parsed.rawPath.orEmpty().let { if (it.startsWith("/api/")) it else "/api$it" }
        val query = parsed.rawQuery?.let { "?$it" }.orEmpty()
        return serverUrl.trimEnd('/') + path + query
    }
}

@Composable
fun WalunaWordmark(
    modifier: Modifier = Modifier,
    color: Color = WalunaColors.Text,
    iconSize: Dp = 24.dp,
    fontSize: TextUnit = 21.sp,
) {
    Row(
        modifier = modifier,
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(
            painter = painterResource(R.drawable.ic_waluna_mark),
            contentDescription = null,
            tint = color,
            modifier = Modifier.size(iconSize),
        )
        Text(
            text = "Waluna",
            color = color,
            fontFamily = PublicaSansRound,
            fontWeight = FontWeight.ExtraBold,
            fontSize = fontSize,
            letterSpacing = (-0.4).sp,
        )
    }
}

@Composable
fun WalunaTopBar(
    title: String? = null,
    avatar: String? = null,
    onBack: (() -> Unit)? = null,
    onHome: (() -> Unit)? = null,
    onSearch: (() -> Unit)? = null,
    onProfile: (() -> Unit)? = null,
) {
    val activeProfile = LocalActiveProfile.current
    val resolvedAvatar = avatar ?: activeProfile?.avatar
    val resolvedName = activeProfile?.name ?: "Waluna"
    val resolvedAccent = activeProfile?.accentColor

    Row(
        Modifier
            .fillMaxWidth()
            .statusBarsPadding()
            .height(60.dp)
            .padding(horizontal = if (onBack != null) 8.dp else WalunaSpacing.Screen),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (onBack != null) {
            WalunaIconButton(WalunaIcon.BACK, "Voltar", onBack, size = 44.dp)
            Spacer(Modifier.width(4.dp))
        }
        if (title == null) {
            WalunaWordmark()
        } else {
            Text(
                text = title,
                color = WalunaColors.Text,
                style = WalunaTypography.Title,
            )
        }
        Spacer(Modifier.weight(1f))
        LocalNotificationBell.current?.let { bell ->
            Box(
                Modifier
                    .size(42.dp)
                    .clip(CircleShape)
                    .walunaPressable(pressedScale = .92f, onClick = bell.onOpen),
                contentAlignment = Alignment.Center,
            ) {
                WalunaGlyph(WalunaIcon.BELL, Modifier.size(19.dp), WalunaColors.TextSecondary)
                if (bell.unreadCount > 0) {
                    Box(
                        Modifier
                            .align(Alignment.TopEnd)
                            .padding(top = 8.dp, end = 8.dp)
                            .size(8.dp)
                            .clip(CircleShape)
                            .background(WalunaColors.Green),
                    )
                }
            }
            Spacer(Modifier.width(2.dp))
        }
        if (onProfile != null) {
            val active = LocalActiveProfile.current
            Box(
                Modifier
                    .size(44.dp)
                    .walunaPressable(pressedScale = .92f, onClick = onProfile),
                contentAlignment = Alignment.Center,
            ) {
                ProfileAvatarView(
                    name = resolvedName,
                    avatar = resolvedAvatar,
                    accentColor = resolvedAccent,
                    size = 34.dp,
                    cosmetics = active?.cosmetics,
                    decoration = active?.avatarDecoration,
                )
            }
        }
    }
}

@Composable
fun WalunaIconButton(icon: WalunaIcon, description: String, onClick: () -> Unit, size: Dp = 40.dp) {
    Box(
        Modifier.size(size).clip(CircleShape).walunaPressable(pressedScale = .92f, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { WalunaGlyph(icon, Modifier.size(size * .52f), WalunaColors.Text) }
}

@Composable
fun SectionHeader(title: String, action: String? = null, onAction: (() -> Unit)? = null) {
    Row(Modifier.fillMaxWidth().padding(horizontal = WalunaSpacing.Screen), verticalAlignment = Alignment.CenterVertically) {
        Text(title, color = WalunaColors.Text, style = WalunaTypography.Section)
        Spacer(Modifier.weight(1f))
        if (action != null && onAction != null) Text(action, color = WalunaColors.TextMuted, style = WalunaTypography.Meta, modifier = Modifier.clickable(onClick = onAction).padding(8.dp))
    }
}

@Composable
fun PosterCard(anime: AnimeDto, width: Dp = 102.dp, showTitle: Boolean = false, onClick: () -> Unit) {
    Column(Modifier.width(width).walunaPressable(onClick = onClick)) {
        WalunaImage(anime.posterUrl, anime.displayTitle, Modifier.fillMaxWidth().aspectRatio(2f / 3f).clip(RoundedCornerShape(WalunaShapes.Card)))
        if (showTitle) Text(anime.displayTitle, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 8.dp))
    }
}

private val LandscapeScrim = Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = .74f)))
private val CardShape = RoundedCornerShape(WalunaShapes.Card)

@Composable
fun LandscapeCard(anime: AnimeDto, width: Dp = 262.dp, onClick: () -> Unit) {
    Box(Modifier.width(width).aspectRatio(16f / 9f).clip(CardShape).walunaPressable(onClick = onClick)) {
        WalunaImage(anime.backdropUrl, anime.displayTitle, Modifier.fillMaxSize())
        Box(Modifier.fillMaxSize().background(LandscapeScrim))
        Text(anime.displayTitle, color = Color.White, style = WalunaTypography.CardTitle, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.align(Alignment.BottomStart).padding(12.dp))
    }
}

@Composable
fun WalunaSkeleton(modifier: Modifier) {
    // Static tonal surface avoids running N simultaneous infinite Choreographer animations.
    Box(modifier.background(WalunaColors.SurfaceRaised, CardShape))
}

@Composable
fun <T> StatePane(
    state: UiState<T>,
    onRetry: () -> Unit,
    loading: @Composable () -> Unit = { GenericStateSkeleton() },
    content: @Composable (T) -> Unit,
) {
    when (state) {
        UiState.Loading -> loading()
        UiState.Empty -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            MessageState("Nada por aqui ainda.", null, onRetry)
        }
        is UiState.Error -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            MessageState(state.message, "Tentar novamente", onRetry)
        }
        is UiState.Content -> content(state.value)
    }
}

@Composable
private fun GenericStateSkeleton() {
    Column(
        Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        repeat(4) { WalunaSkeleton(Modifier.fillMaxWidth().height(104.dp)) }
    }
}

@Composable
fun MessageState(
    message: String,
    action: String?,
    onAction: () -> Unit,
) = MessageState(message = message, action = action, showMascot = true, onAction = onAction)

@Composable
fun MessageState(
    message: String,
    action: String?,
    showMascot: Boolean,
    onAction: () -> Unit,
) {
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 36.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        if (showMascot) {
            Image(
                painter = painterResource(R.drawable.waluna_mascot_distant),
                contentDescription = null,
                contentScale = ContentScale.Fit,
                modifier = Modifier
                    .padding(bottom = 14.dp)
                    .size(96.dp)
                    .graphicsLayer { alpha = .92f },
            )
        }
        Text(
            message,
            color = WalunaColors.TextMuted,
            style = WalunaTypography.Body,
            textAlign = TextAlign.Center,
        )
        if (action != null) {
            Text(
                action,
                color = WalunaColors.Background,
                style = WalunaTypography.CardTitle,
                modifier = Modifier
                    .padding(top = 16.dp)
                    .clip(RoundedCornerShape(WalunaShapes.Pill))
                    .background(WalunaColors.Accent)
                    .walunaPressable(pressedScale = .96f, onClick = onAction)
                    .padding(horizontal = 20.dp, vertical = 10.dp),
            )
        }
    }
}

/** Unified minimalist sub-page header used across all secondary screens. */
@Composable
fun WalunaSubHeader(
    title: String,
    onBack: () -> Unit,
    subtitle: String? = null,
    trailing: (@Composable RowScope.() -> Unit)? = null,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .height(60.dp)
            .padding(horizontal = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        WalunaIconButton(WalunaIcon.BACK, "Voltar", onBack, size = 44.dp)
        Column(Modifier.weight(1f).padding(horizontal = 4.dp)) {
            Text(
                title,
                color = WalunaColors.Text,
                style = WalunaTypography.Title,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (!subtitle.isNullOrBlank()) {
                Text(
                    subtitle,
                    color = WalunaColors.TextFaint,
                    style = WalunaTypography.Meta,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (trailing != null) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                content = trailing,
            )
        }
    }
}

/** GPU-animated monochrome toggle switch matching Waluna Desktop aesthetic. */
@Composable
fun WalunaSwitch(
    checked: Boolean,
    enabled: Boolean = true,
    onCheckedChange: (Boolean) -> Unit,
) {
    val thumbProgress by animateFloatAsState(
        targetValue = if (checked) 1f else 0f,
        animationSpec = spring(dampingRatio = 0.82f, stiffness = 560f),
        label = "waluna-switch-thumb",
    )
    val trackColor by animateColorAsState(
        targetValue = if (checked) WalunaColors.Text else WalunaColors.SurfacePressed,
        animationSpec = tween(160),
        label = "waluna-switch-track",
    )
    val thumbColor by animateColorAsState(
        targetValue = if (checked) WalunaColors.Background else WalunaColors.TextMuted,
        animationSpec = tween(160),
        label = "waluna-switch-knob",
    )
    Box(
        Modifier
            .size(width = 44.dp, height = 24.dp)
            .clip(CircleShape)
            .background(trackColor)
            .walunaPressable(enabled = enabled, pressedScale = .94f) { onCheckedChange(!checked) }
            .padding(3.dp),
    ) {
        Box(
            Modifier
                .size(18.dp)
                .graphicsLayer {
                    translationX = thumbProgress * 20.dp.toPx()
                }
                .clip(CircleShape)
                .background(thumbColor),
        )
    }
}

/** Borderless dark bottom sheet matching Waluna Desktop modal identity (#0b0b0d). */
@Composable
@OptIn(ExperimentalMaterial3Api::class)
fun WalunaBottomSheet(
    onDismiss: () -> Unit,
    content: @Composable ColumnScope.() -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = WalunaColors.Sheet,
        contentColor = WalunaColors.Text,
        scrimColor = Color.Black.copy(alpha = 0.72f),
        shape = RoundedCornerShape(topStart = WalunaShapes.Sheet, topEnd = WalunaShapes.Sheet),
        dragHandle = {
            Box(
                Modifier
                    .padding(top = 10.dp, bottom = 6.dp)
                    .width(36.dp)
                    .height(4.dp)
                    .clip(CircleShape)
                    .background(Color.White.copy(alpha = 0.16f)),
            )
        },
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .navigationBarsPadding()
                .padding(bottom = 16.dp),
            content = content,
        )
    }
}

@Composable
fun WalunaPrimaryPill(
    label: String,
    enabled: Boolean = true,
    icon: WalunaIcon? = null,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Row(
        modifier
            .clip(RoundedCornerShape(WalunaShapes.Control))
            .background(if (enabled) WalunaColors.Accent else WalunaColors.SurfacePressed)
            .walunaPressable(enabled = enabled, pressedScale = .96f, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(7.dp, Alignment.CenterHorizontally),
    ) {
        if (icon != null) {
            WalunaGlyph(icon, Modifier.size(14.dp), if (enabled) WalunaColors.Background else WalunaColors.TextFaint)
        }
        Text(
            label,
            color = if (enabled) WalunaColors.Background else WalunaColors.TextFaint,
            style = WalunaTypography.CardTitle,
            maxLines = 1,
        )
    }
}

@Composable
fun WalunaSecondaryPill(
    label: String,
    enabled: Boolean = true,
    icon: WalunaIcon? = null,
    tint: Color = WalunaColors.TextSecondary,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
) {
    Row(
        modifier
            .clip(RoundedCornerShape(WalunaShapes.Control))
            .background(Color.White.copy(alpha = 0.06f))
            .walunaPressable(enabled = enabled, pressedScale = .96f, onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(7.dp, Alignment.CenterHorizontally),
    ) {
        if (icon != null) {
            WalunaGlyph(icon, Modifier.size(14.dp), tint)
        }
        Text(label, color = tint, style = WalunaTypography.CardTitle, maxLines = 1)
    }
}
