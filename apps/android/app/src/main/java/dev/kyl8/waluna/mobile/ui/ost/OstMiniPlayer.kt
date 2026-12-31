package dev.kyl8.waluna.mobile.ui.ost

import android.view.SurfaceHolder
import android.view.SurfaceView
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaMotion
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.OstAnimeDataDto
import dev.kyl8.waluna.mobile.domain.model.OstTrackDto
import dev.kyl8.waluna.mobile.player.OstPlayerController
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import dev.kyl8.waluna.mobile.ui.components.walunaPressable

internal fun formatOstDuration(sec: Int): String {
    if (sec <= 0) return "--:--"
    val m = sec / 60
    val s = sec % 60
    return "$m:${s.toString().padStart(2, '0')}"
}

@Composable
fun OstTracklistContent(
    data: OstAnimeDataDto,
    animeId: Int,
    animeTitle: String,
    fallbackImage: String? = null,
    controller: OstPlayerController,
) {
    val playerState by controller.state.collectAsStateWithLifecycle()
    val queue = data.allTracks
    val sections = listOf(
        "ABERTURAS" to data.openings,
        "ENCERRAMENTOS" to data.endings,
        "INSERTS / OUTROS" to data.inserts,
    ).filter { it.second.isNotEmpty() }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        sections.forEach { (heading, tracks) ->
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 6.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        heading,
                        color = WalunaColors.TextFaint,
                        style = WalunaTypography.Micro.copy(letterSpacing = 1.6.sp),
                    )
                }

                tracks.forEach { track ->
                    val isCurrent = playerState.currentTrack?.kid == track.kid
                    val isPlaying = isCurrent && playerState.isPlaying
                    val isLoading = isCurrent && playerState.isLoading
                    OstTrackRow(
                        track = track,
                        fallbackImage = fallbackImage,
                        isCurrent = isCurrent,
                        isPlaying = isPlaying,
                        isLoading = isLoading,
                        onClick = {
                            controller.playTrack(
                                track = track,
                                queue = queue,
                                animeId = animeId,
                                animeTitle = animeTitle,
                            )
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun OstTrackRow(
    track: OstTrackDto,
    fallbackImage: String?,
    isCurrent: Boolean,
    isPlaying: Boolean,
    isLoading: Boolean,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(if (isCurrent) Color.White.copy(alpha = 0.06f) else Color.Transparent)
            .walunaPressable(onClick = onClick)
            .padding(horizontal = 8.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(
            modifier = Modifier
                .width(68.dp)
                .height(40.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(Color.White.copy(alpha = 0.05f)),
            contentAlignment = Alignment.Center,
        ) {
            val thumbUrl = track.previewUrl?.takeIf(String::isNotBlank) ?: fallbackImage
            if (!thumbUrl.isNullOrBlank()) {
                WalunaImage(
                    url = thumbUrl,
                    contentDescription = track.title,
                    modifier = Modifier.matchParentSize(),
                    contentScale = ContentScale.Crop,
                    proxyRemote = true,
                )
            }
            Box(
                modifier = Modifier
                    .matchParentSize()
                    .background(Color.Black.copy(alpha = if (isCurrent) 0.42f else 0.28f)),
                contentAlignment = Alignment.Center,
            ) {
                when {
                    isLoading -> CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        color = Color.White,
                        strokeWidth = 1.8.dp,
                    )
                    isPlaying -> WalunaGlyph(
                        WalunaIcon.PAUSE,
                        Modifier.size(15.dp),
                        Color.White,
                    )
                    else -> WalunaGlyph(
                        WalunaIcon.PLAY,
                        Modifier.size(14.dp),
                        Color.White.copy(alpha = 0.92f),
                    )
                }
            }
        }

        Column(Modifier.weight(1f)) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    track.title,
                    color = if (isCurrent) Color.White else WalunaColors.Text,
                    style = WalunaTypography.CardTitle,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                if ((track.songOrder ?: 0) > 0) {
                    Text(
                        track.badge,
                        color = WalunaColors.TextFaint,
                        style = WalunaTypography.Micro,
                        maxLines = 1,
                    )
                }
            }
            Text(
                listOfNotNull(
                    track.artistDisplay.ifBlank { "Artista desconhecido" },
                    track.version?.takeIf(String::isNotBlank),
                ).joinToString(" · "),
                color = WalunaColors.TextMuted,
                style = WalunaTypography.Meta,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }

        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (track.cached) {
                WalunaGlyph(
                    WalunaIcon.DOWNLOAD,
                    Modifier.size(13.dp),
                    WalunaColors.TextFaint,
                )
            }
            Text(
                formatOstDuration(track.durationSec),
                color = WalunaColors.TextFaint,
                style = WalunaTypography.Micro,
            )
        }
    }
}

@Composable
fun OstFloatingMiniPlayer(
    controller: OstPlayerController,
    hidden: Boolean,
    modifier: Modifier = Modifier,
) {
    val state by controller.state.collectAsStateWithLifecycle()
    val track = state.currentTrack
    val visible = !hidden && track != null

    AnimatedVisibility(
        visible = visible,
        modifier = modifier,
        enter = slideInVertically(WalunaMotion.enterTween(220)) { it / 2 } + fadeIn(WalunaMotion.enterTween(180)),
        exit = slideOutVertically(WalunaMotion.exitTween(180)) { it / 2 } + fadeOut(WalunaMotion.exitTween(140)),
    ) {
        if (track != null) {
            val ratio = if (state.durationMs > 0L) {
                (state.positionMs.toFloat() / state.durationMs.toFloat()).coerceIn(0f, 1f)
            } else {
                0f
            }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (state.videoOpen && track.hasVideo) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(16.dp))
                            .background(Color(0xF509090B))
                            .border(1.dp, Color.White.copy(alpha = 0.1f), RoundedCornerShape(16.dp)),
                    ) {
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 12.dp, vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text(
                                track.title,
                                color = WalunaColors.Text,
                                style = WalunaTypography.Meta,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f),
                            )
                            Box(
                                Modifier
                                    .size(28.dp)
                                    .clip(CircleShape)
                                    .walunaPressable { controller.setVideoOpen(false) },
                                contentAlignment = Alignment.Center,
                            ) {
                                WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(14.dp), WalunaColors.TextMuted)
                            }
                        }

                        DisposableEffect(track.kid, state.videoOpen) {
                            onDispose { controller.attachSurface(null) }
                        }

                        AndroidView(
                            factory = { ctx ->
                                SurfaceView(ctx).apply {
                                    holder.addCallback(object : SurfaceHolder.Callback {
                                        override fun surfaceCreated(holder: SurfaceHolder) {
                                            controller.attachSurface(holder)
                                        }

                                        override fun surfaceChanged(
                                            holder: SurfaceHolder,
                                            format: Int,
                                            width: Int,
                                            height: Int,
                                        ) = Unit

                                        override fun surfaceDestroyed(holder: SurfaceHolder) {
                                            controller.attachSurface(null)
                                        }
                                    })
                                }
                            },
                            modifier = Modifier
                                .fillMaxWidth()
                                .aspectRatio(16f / 9f)
                                .background(Color.Black),
                        )
                    }
                }

                // Floating monochromatic pill
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(18.dp))
                        .background(Color(0xEB09090B))
                        .border(1.dp, Color.White.copy(alpha = 0.1f), RoundedCornerShape(18.dp)),
                ) {
                    // 2dp thin white interactive progress bar along top edge
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(6.dp)
                            .pointerInput(state.durationMs) {
                                detectTapGestures { offset ->
                                    if (state.durationMs > 0L && size.width > 0) {
                                        val frac = (offset.x / size.width.toFloat()).coerceIn(0f, 1f)
                                        controller.seekTo((state.durationMs * frac).toLong())
                                    }
                                }
                            },
                        contentAlignment = Alignment.TopStart,
                    ) {
                        Box(
                            Modifier
                                .fillMaxWidth()
                                .height(2.dp)
                                .background(Color.White.copy(alpha = 0.14f)),
                        )
                        Box(
                            Modifier
                                .fillMaxWidth(ratio)
                                .height(2.dp)
                                .background(Color.White),
                        )
                    }

                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 10.dp, end = 8.dp, top = 6.dp, bottom = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        val pillThumb = track.previewUrl?.takeIf(String::isNotBlank)
                        if (pillThumb != null) {
                            Box(
                                modifier = Modifier
                                    .width(46.dp)
                                    .height(30.dp)
                                    .clip(RoundedCornerShape(7.dp))
                                    .background(Color.White.copy(alpha = 0.06f))
                                    .walunaPressable {
                                        if (track.hasVideo) controller.toggleVideo()
                                    },
                            ) {
                                WalunaImage(
                                    url = pillThumb,
                                    contentDescription = track.title,
                                    modifier = Modifier.matchParentSize(),
                                    contentScale = ContentScale.Crop,
                                    proxyRemote = true,
                                )
                            }
                        }

                        Column(Modifier.weight(1f)) {
                            Text(
                                track.title,
                                color = WalunaColors.Text,
                                style = WalunaTypography.Meta.copy(fontWeight = FontWeight.Medium),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                listOf(track.artistDisplay, state.animeTitle)
                                    .filter(String::isNotBlank)
                                    .joinToString(" · "),
                                color = WalunaColors.TextMuted,
                                style = WalunaTypography.Micro,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }

                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            if (state.queue.size > 1) {
                                Box(
                                    Modifier
                                        .size(30.dp)
                                        .clip(CircleShape)
                                        .walunaPressable { controller.prev() },
                                    contentAlignment = Alignment.Center,
                                ) {
                                    WalunaGlyph(WalunaIcon.REWIND, Modifier.size(14.dp), WalunaColors.TextMuted)
                                }
                            }

                            Box(
                                Modifier
                                    .size(32.dp)
                                    .clip(CircleShape)
                                    .background(Color.White)
                                    .walunaPressable { controller.togglePlay() },
                                contentAlignment = Alignment.Center,
                            ) {
                                if (state.isLoading) {
                                    CircularProgressIndicator(
                                        modifier = Modifier.size(14.dp),
                                        color = Color(0xFF09090B),
                                        strokeWidth = 2.dp,
                                    )
                                } else {
                                    WalunaGlyph(
                                        if (state.isPlaying) WalunaIcon.PAUSE else WalunaIcon.PLAY,
                                        Modifier.size(14.dp),
                                        Color(0xFF09090B),
                                    )
                                }
                            }

                            if (state.queue.size > 1) {
                                Box(
                                    Modifier
                                        .size(30.dp)
                                        .clip(CircleShape)
                                        .walunaPressable { controller.next() },
                                    contentAlignment = Alignment.Center,
                                ) {
                                    WalunaGlyph(WalunaIcon.FORWARD, Modifier.size(14.dp), WalunaColors.TextMuted)
                                }
                            }

                            if (track.hasVideo) {
                                Box(
                                    Modifier
                                        .size(30.dp)
                                        .clip(CircleShape)
                                        .background(
                                            if (state.videoOpen) Color.White.copy(alpha = 0.14f) else Color.Transparent,
                                        )
                                        .walunaPressable { controller.toggleVideo() },
                                    contentAlignment = Alignment.Center,
                                ) {
                                    WalunaGlyph(
                                        WalunaIcon.PIP,
                                        Modifier.size(14.dp),
                                        if (state.videoOpen) Color.White else WalunaColors.TextMuted,
                                    )
                                }
                            }

                            Box(
                                Modifier
                                    .size(30.dp)
                                    .clip(CircleShape)
                                    .walunaPressable { controller.close() },
                                contentAlignment = Alignment.Center,
                            ) {
                                WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(14.dp), WalunaColors.TextFaint)
                            }
                        }
                    }
                }
            }
        }
    }
}
