package dev.kyl8.waluna.mobile.ui.profiles

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.zIndex
import coil3.SingletonImageLoader
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import dev.kyl8.waluna.mobile.core.design.WalunaMotion
import dev.kyl8.waluna.mobile.domain.model.ProfileEffectDto
import dev.kyl8.waluna.mobile.ui.components.LocalDisablePersonalization
import dev.kyl8.waluna.mobile.ui.components.LocalProfileCosmeticsSettings
import dev.kyl8.waluna.mobile.ui.components.LocalWalunaServerUrl
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private data class ActiveEffectLayer(
    val slotKey: String,
    val url: String,
    val zOrder: Int,
    val cycle: Int,
)

/**
 * Multi-layer animated Profile Effect overlay for Android Jetpack Compose.
 * - Preloads all layers via Coil before starting the intro -> loop timeline.
 * - Honors startMs, durationMs, loop, loopDelayMs, and zOrder.
 * - Completely unmounts (zero Coil image requests) when `enableProfileCosmetics` is OFF.
 * - Falls back to `reducedMotionUrl` / `staticUrl` when reduced motion or idle mode is active.
 */
@Composable
internal fun ProfileEffectOverlay(
    effect: ProfileEffectDto?,
    active: Boolean = true,
    alwaysAnimate: Boolean = false,
    replayKey: Int = 0,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val serverUrl = LocalWalunaServerUrl.current
    val cosmeticsSettings = LocalProfileCosmeticsSettings.current
    val disablePersonalization = LocalDisablePersonalization.current
    val cosmeticsEnabled = cosmeticsSettings.enableProfileCosmetics && !disablePersonalization
    if (!cosmeticsEnabled || effect == null) return

    val reducedMotion = remember(context) { WalunaMotion.isReducedMotionEnabled(context) }
    val resolvedLayers = remember(effect, serverUrl) {
        effect.layers.mapNotNull { layer ->
            val url = resolveProfileEffectAssetUrl(layer.url, serverUrl) ?: return@mapNotNull null
            layer.copy(url = url)
        }.sortedWith(compareBy({ it.zOrder }, { it.startMs }))
    }

    val staticUrl = remember(effect, serverUrl, reducedMotion) {
        val raw = if (reducedMotion) {
            effect.reducedMotionUrl?.takeIf(String::isNotBlank) ?: effect.staticUrl
        } else {
            effect.staticUrl?.takeIf(String::isNotBlank) ?: effect.reducedMotionUrl
        }
        raw?.let { resolveProfileEffectAssetUrl(it, serverUrl) }
    }

    val useStaticOnly = reducedMotion ||
        !active ||
        (!alwaysAnimate && cosmeticsSettings.animateCosmeticsOnHoverOnly) ||
        resolvedLayers.isEmpty()

    var activeLayers by remember(effect.id, replayKey, useStaticOnly) {
        mutableStateOf<List<ActiveEffectLayer>>(emptyList())
    }

    LaunchedEffect(effect.id, replayKey, useStaticOnly, resolvedLayers) {
        if (useStaticOnly) {
            activeLayers = emptyList()
            return@LaunchedEffect
        }
        val imageLoader = SingletonImageLoader.get(context)
        coroutineScope {
            // Preload all layers before starting the timeline so short intro animations never skip
            resolvedLayers.map { layer ->
                async {
                    runCatching {
                        imageLoader.execute(
                            ImageRequest.Builder(context).data(layer.url).build(),
                        )
                    }
                }
            }.awaitAll()

            resolvedLayers.forEachIndexed { idx, layer ->
                launch {
                    val startMs = layer.startMs.coerceAtLeast(0).toLong()
                    val durationMs = layer.durationMs.coerceAtLeast(250).toLong()
                    val loopDelayMs = layer.loopDelayMs.coerceAtLeast(0).toLong()
                    val slotKey = "${effect.id}-$idx"
                    if (startMs > 0) delay(startMs)

                    var cycle = 0
                    while (true) {
                        val instance = ActiveEffectLayer(
                            slotKey = slotKey,
                            url = layer.url,
                            zOrder = layer.zOrder,
                            cycle = cycle,
                        )
                        activeLayers = activeLayers.filterNot { it.slotKey == slotKey } + instance

                        if (!layer.loop) {
                            if (resolvedLayers.size > 1) {
                                delay(durationMs)
                                activeLayers = activeLayers.filterNot { it.slotKey == slotKey }
                            }
                            break
                        }

                        if (loopDelayMs == 0L) {
                            // Continuous animated WebP/APNG/GIF stays mounted looping natively
                            break
                        }

                        delay(durationMs)
                        activeLayers = activeLayers.filterNot { it.slotKey == slotKey }
                        delay(loopDelayMs)
                        cycle += 1
                    }
                }
            }
        }
    }

    Box(modifier = modifier.fillMaxSize()) {
        if (useStaticOnly) {
            if (staticUrl != null) {
                val req = remember(staticUrl, context) {
                    ImageRequest.Builder(context).data(staticUrl).build()
                }
                AsyncImage(
                    model = req,
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    alignment = Alignment.TopCenter,
                    modifier = Modifier.fillMaxSize(),
                )
            }
        } else {
            activeLayers.forEach { layer ->
                key("${layer.slotKey}-${layer.cycle}") {
                    val req = remember(layer.url, layer.cycle, context) {
                        ImageRequest.Builder(context).data(layer.url).build()
                    }
                    AsyncImage(
                        model = req,
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        alignment = Alignment.TopCenter,
                        modifier = Modifier
                            .fillMaxSize()
                            .zIndex(layer.zOrder.toFloat()),
                    )
                }
            }
        }
    }
}

private fun resolveProfileEffectAssetUrl(raw: String, serverUrl: String): String? {
    val clean = raw.trim()
    if (clean.isBlank()) return null
    if (clean.startsWith("http://", ignoreCase = true) || clean.startsWith("https://", ignoreCase = true)) {
        return clean
    }
    if (serverUrl.isBlank()) return null
    val normalized = if (clean.startsWith('/')) clean else "/$clean"
    val path = if (normalized == "/api" || normalized.startsWith("/api/")) normalized else "/api$normalized"
    return serverUrl.trimEnd('/') + path
}
