package dev.kyl8.waluna.mobile.ui.components

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.IndicationNodeFactory
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.InteractionSource
import androidx.compose.foundation.interaction.PressInteraction
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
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
import androidx.compose.ui.graphics.drawscope.ContentDrawScope
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.node.DelegatableNode
import androidx.compose.ui.node.DrawModifierNode
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.bumptech.glide.integration.compose.CrossFade
import com.bumptech.glide.integration.compose.ExperimentalGlideComposeApi
import com.bumptech.glide.integration.compose.GlideImage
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
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import java.net.URI
import java.net.URLEncoder

enum class WalunaIcon {
    HOME, SEARCH, FILTER, LIBRARY, FOLDER, MORE, BACK, PROFILE, CALENDAR, DOWNLOAD,
    SETTINGS, PLAY, PAUSE, REWIND, FORWARD, ROTATE, FIT, PIP, LOCK, UNLOCK, PLUS,
    SHARE, CLOSE, REFRESH, CHEVRON_LEFT, CHEVRON_RIGHT, ARROW_UP, ARROW_DOWN, HEART,
    LIST, CHECK, DESKTOP, QR_CODE,
}

val LocalWalunaServerUrl = compositionLocalOf { "" }
val LocalActiveProfile = compositionLocalOf<UserProfile?> { null }

private data class WalunaPressIndication(private val pressedScale: Float) : IndicationNodeFactory {
    override fun create(interactionSource: InteractionSource): DelegatableNode =
        WalunaPressIndicationNode(interactionSource, pressedScale)
}

private class WalunaPressIndicationNode(
    private val interactionSource: InteractionSource,
    private val pressedScale: Float,
) : Modifier.Node(), DrawModifierNode {
    private val scaleAnim = Animatable(1f)

    override fun onAttach() {
        coroutineScope.launch {
            interactionSource.interactions.collectLatest { interaction ->
                when (interaction) {
                    is PressInteraction.Press -> scaleAnim.animateTo(pressedScale, tween(80))
                    is PressInteraction.Release, is PressInteraction.Cancel ->
                        scaleAnim.animateTo(1f, spring(stiffness = 700f, dampingRatio = .78f))
                }
            }
        }
    }

    override fun ContentDrawScope.draw() {
        val current = scaleAnim.value
        if (current == 1f) {
            drawContent()
        } else {
            scale(current, current) {
                this@draw.drawContent()
            }
        }
    }
}

private val DefaultPressIndication = WalunaPressIndication(.985f)

fun Modifier.walunaPressable(
    enabled: Boolean = true,
    pressedScale: Float = .985f,
    onClick: () -> Unit,
): Modifier {
    val indication = if (pressedScale == .985f) DefaultPressIndication else WalunaPressIndication(pressedScale)
    return this
        .then(if (!enabled) Modifier.graphicsLayer { alpha = .55f } else Modifier)
        .clickable(
            interactionSource = null,
            indication = indication,
            enabled = enabled,
            onClick = onClick,
        )
}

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
@OptIn(ExperimentalGlideComposeApi::class)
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
    Box(modifier.background(backgroundColor)) {
        if (!resolvedUrl.isNullOrBlank()) {
            GlideImage(
                model = resolvedUrl,
                contentDescription = contentDescription,
                contentScale = contentScale,
                alignment = alignment,
                transition = CrossFade,
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}

object WalunaAssetResolver {
    fun resolve(url: String?, serverUrl: String, proxyRemote: Boolean = false): String? {
        if (url.isNullOrBlank() || serverUrl.isBlank()) return url
        if (url.startsWith('/')) {
            val normalized = if (url.startsWith("/avatars/")) "/plugins/cr_avatars$url" else url
            val path = if (normalized == "/api" || normalized.startsWith("/api/")) normalized else "/api$normalized"
            return serverUrl.trimEnd('/') + path
        }
        val parsed = runCatching { URI(url) }.getOrNull() ?: return url
        val host = parsed.host?.lowercase().orEmpty()
        if (host !in setOf("127.0.0.1", "localhost", "0.0.0.0")) {
            if (!proxyRemote) return url
            val encoded = URLEncoder.encode(url, Charsets.UTF_8.name()).replace("+", "%20")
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
        if (onProfile != null) {
            Box(
                Modifier
                    .size(44.dp)
                    .clip(CircleShape)
                    .walunaPressable(pressedScale = .92f, onClick = onProfile),
                contentAlignment = Alignment.Center,
            ) {
                ProfileAvatarView(
                    name = resolvedName,
                    avatar = resolvedAvatar,
                    accentColor = resolvedAccent,
                    size = 34.dp,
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
    val transition = rememberInfiniteTransition(label = "skeleton")
    val alpha by transition.animateFloat(
        initialValue = .38f,
        targetValue = .78f,
        animationSpec = infiniteRepeatable(tween(950, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "alpha",
    )
    // Read animated alpha in draw/layer phase only to avoid per-frame recompositions.
    Box(
        modifier
            .graphicsLayer { this.alpha = alpha }
            .background(WalunaColors.SurfaceRaised, CardShape),
    )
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
        UiState.Empty -> MessageState("Nada por aqui ainda.", null, onRetry)
        is UiState.Error -> MessageState(state.message, "Tentar novamente", onRetry)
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
            Box(
                Modifier
                    .padding(bottom = 14.dp)
                    .size(84.dp)
                    .clip(CircleShape)
                    .background(WalunaColors.SurfaceRaised.copy(alpha = .75f))
                    .border(1.dp, WalunaColors.Border.copy(alpha = .55f), CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Image(
                    painter = painterResource(R.drawable.waluna_mascot_distant),
                    contentDescription = null,
                    contentScale = ContentScale.Fit,
                    modifier = Modifier
                        .size(74.dp)
                        .padding(top = 6.dp)
                        .graphicsLayer { alpha = .9f },
                )
            }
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
                color = WalunaColors.Text,
                style = WalunaTypography.CardTitle,
                modifier = Modifier
                    .padding(top = 14.dp)
                    .border(1.dp, WalunaColors.Border, RoundedCornerShape(16.dp))
                    .clickable(onClick = onAction)
                    .padding(horizontal = 18.dp, vertical = 10.dp),
            )
        }
    }
}
