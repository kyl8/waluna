package dev.kyl8.waluna.mobile

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.ui.components.WalunaWordmark
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop

@Composable
fun WalunaServerStatusScreen(
    discovering: Boolean,
    retrying: Boolean,
    lastAddress: String = "",
    error: String? = null,
    onRetry: (silent: Boolean) -> Unit,
    onManualConnect: (String) -> Unit,
) {
    val context = LocalContext.current
    val monitor = remember { NetworkMonitor(context) }
    var manualOpen by remember { mutableStateOf(false) }
    var manualInput by remember { mutableStateOf(lastAddress) }

    LaunchedEffect(lastAddress) {
        if (!manualOpen && manualInput.isBlank() && lastAddress.isNotBlank()) {
            manualInput = lastAddress
        }
    }

    // Automatically re-probe when Wi-Fi reconnects
    LaunchedEffect(monitor) {
        monitor.status
            .distinctUntilChanged()
            .drop(1)
            .collect { status ->
                if (status == NetworkStatus.CONNECTED) onRetry(true)
            }
    }

    // Periodically check in the background while server is offline so opening PC enters automatically
    LaunchedEffect(discovering, retrying, manualOpen) {
        while (!discovering && !retrying && !manualOpen) {
            delay(6_000)
            onRetry(true)
        }
    }

    val pulse = rememberInfiniteTransition(label = "lain-pulse")
    val haloAlpha by pulse.animateFloat(
        initialValue = if (discovering || retrying) 0.22f else 0.08f,
        targetValue = if (discovering || retrying) 0.55f else 0.18f,
        animationSpec = infiniteRepeatable(tween(1_500, easing = FastOutSlowInEasing), RepeatMode.Reverse),
        label = "halo-alpha",
    )

    val mascotRes = if (discovering) R.drawable.waluna_splash_poster else R.drawable.waluna_mascot_sleepy

    Box(
        Modifier
            .fillMaxSize()
            .background(WalunaColors.Background)
            .navigationBarsPadding()
            .imePadding()
            .padding(horizontal = 28.dp),
    ) {
        Column(
            Modifier
                .align(Alignment.Center)
                .widthIn(max = 360.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            WalunaWordmark(iconSize = 22.dp, fontSize = 20.sp)

            Spacer(Modifier.height(22.dp))

            // Canonical Waluna mascot with subtle obsidian halo
            Box(
                Modifier.size(176.dp),
                contentAlignment = Alignment.Center,
            ) {
                Box(
                    Modifier
                        .size(176.dp)
                        .graphicsLayer { alpha = haloAlpha }
                        .background(
                            Brush.radialGradient(
                                listOf(
                                    Color(0xFF8B8EA8).copy(alpha = .55f),
                                    Color.Transparent,
                                ),
                            ),
                            CircleShape,
                        ),
                )
                Box(
                    Modifier
                        .size(148.dp)
                        .clip(CircleShape)
                        .background(WalunaColors.SurfaceRaised)
                        .border(1.dp, WalunaColors.Border.copy(alpha = .7f), CircleShape),
                    contentAlignment = Alignment.BottomCenter,
                ) {
                    Image(
                        painter = painterResource(mascotRes),
                        contentDescription = "Waluna",
                        contentScale = ContentScale.Fit,
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(top = 8.dp, start = 8.dp, end = 8.dp),
                    )
                }
            }

            Spacer(Modifier.height(24.dp))

            if (discovering) {
                Text(
                    "Procurando o Waluna…",
                    color = WalunaColors.Text,
                    style = WalunaTypography.Title,
                    textAlign = TextAlign.Center,
                )
                Text(
                    "Conectando automaticamente na sua rede Wi-Fi.",
                    color = WalunaColors.TextMuted,
                    style = WalunaTypography.Body,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.padding(top = 8.dp),
                )
                CircularProgressIndicator(
                    color = WalunaColors.Text,
                    strokeWidth = 2.dp,
                    modifier = Modifier.padding(top = 24.dp).size(22.dp),
                )
            } else {
                Text(
                    "O servidor não está aberto",
                    color = WalunaColors.Text,
                    style = WalunaTypography.Title,
                    textAlign = TextAlign.Center,
                )
                Text(
                    "Abra o Waluna no seu computador na mesma rede Wi-Fi para entrar automaticamente.",
                    color = WalunaColors.TextMuted,
                    style = WalunaTypography.Body,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.padding(top = 10.dp),
                )
                if (!error.isNullOrBlank()) {
                    Text(
                        error,
                        color = WalunaColors.Red,
                        style = WalunaTypography.Meta,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(top = 10.dp),
                    )
                }

                Spacer(Modifier.height(26.dp))

                Row(
                    Modifier
                        .height(48.dp)
                        .clip(RoundedCornerShape(999.dp))
                        .background(WalunaColors.Text)
                        .walunaPressable(enabled = !retrying, pressedScale = .97f) { onRetry(false) }
                        .padding(horizontal = 26.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.Center,
                ) {
                    if (retrying) {
                        CircularProgressIndicator(
                            color = WalunaColors.Background,
                            strokeWidth = 2.dp,
                            modifier = Modifier.size(16.dp),
                        )
                        Spacer(Modifier.width(10.dp))
                    }
                    Text(
                        if (retrying) "Procurando…" else "Tentar novamente",
                        color = WalunaColors.Background,
                        fontFamily = PublicaSansRound,
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp,
                    )
                }

                AnimatedVisibility(
                    visible = manualOpen,
                    enter = fadeIn(tween(150)),
                    exit = fadeOut(tween(120)),
                ) {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(top = 20.dp)
                            .height(46.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .background(WalunaColors.Surface)
                            .border(1.dp, WalunaColors.Border, RoundedCornerShape(14.dp))
                            .padding(horizontal = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        BasicTextField(
                            value = manualInput,
                            onValueChange = { manualInput = it },
                            singleLine = true,
                            cursorBrush = SolidColor(WalunaColors.Text),
                            textStyle = TextStyle(
                                color = WalunaColors.Text,
                                fontFamily = PublicaSansRound,
                                fontSize = 13.sp,
                            ),
                            keyboardOptions = KeyboardOptions(
                                keyboardType = KeyboardType.Uri,
                                imeAction = ImeAction.Go,
                            ),
                            keyboardActions = KeyboardActions(
                                onGo = { if (manualInput.isNotBlank()) onManualConnect(manualInput) },
                            ),
                            modifier = Modifier.weight(1f),
                            decorationBox = { inner ->
                                Box(contentAlignment = Alignment.CenterStart) {
                                    if (manualInput.isBlank()) {
                                        Text("192.168.1.10:8080", color = WalunaColors.TextFaint, style = WalunaTypography.Body)
                                    }
                                    inner()
                                }
                            },
                        )
                        Text(
                            "Entrar",
                            color = if (manualInput.isNotBlank()) WalunaColors.Text else WalunaColors.TextFaint,
                            style = WalunaTypography.CardTitle,
                            modifier = Modifier
                                .clickable(enabled = manualInput.isNotBlank() && !retrying) {
                                    onManualConnect(manualInput)
                                }
                                .padding(start = 10.dp, top = 6.dp, bottom = 6.dp),
                        )
                    }
                }
            }
        }

        if (!discovering) {
            Text(
                if (manualOpen) "Ocultar endereço manual" else "Outro endereço ou VPN",
                color = WalunaColors.TextFaint,
                style = WalunaTypography.Meta,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = 18.dp)
                    .clickable { manualOpen = !manualOpen }
                    .padding(horizontal = 12.dp, vertical = 8.dp),
            )
        }
    }
}
