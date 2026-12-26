package dev.kyl8.waluna.mobile.ui.components

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathBuilder
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.unit.dp

/**
 * Pure Jetpack Compose vector icons (24dp viewport) cached as singletons.
 * Replaces AndroidView(ImageView) + IconicsDrawable to eliminate view-interop
 * inflation and per-recomposition drawable allocations across the app.
 */
internal object WalunaVectors {
    private val stroke = SolidColor(Color.White)

    private fun stroked(name: String, block: PathBuilder.() -> Unit): ImageVector =
        ImageVector.Builder(
            name = name,
            defaultWidth = 24.dp,
            defaultHeight = 24.dp,
            viewportWidth = 24f,
            viewportHeight = 24f,
        ).apply {
            path(
                fill = null,
                stroke = stroke,
                strokeLineWidth = 2f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
                pathBuilder = block,
            )
        }.build()

    private fun filled(name: String, block: PathBuilder.() -> Unit): ImageVector =
        ImageVector.Builder(
            name = name,
            defaultWidth = 24.dp,
            defaultHeight = 24.dp,
            viewportWidth = 24f,
            viewportHeight = 24f,
        ).apply {
            path(
                fill = stroke,
                pathFillType = PathFillType.NonZero,
                pathBuilder = block,
            )
        }.build()

    val Home: ImageVector by lazy {
        stroked("home") {
            moveTo(3f, 10.5f)
            lineTo(12f, 3f)
            lineTo(21f, 10.5f)
            moveTo(5f, 9.5f)
            verticalLineTo(20f)
            arcTo(1f, 1f, 0f, false, false, 6f, 21f)
            horizontalLineTo(10f)
            verticalLineTo(15f)
            horizontalLineTo(14f)
            verticalLineTo(21f)
            horizontalLineTo(18f)
            arcTo(1f, 1f, 0f, false, false, 19f, 20f)
            verticalLineTo(9.5f)
        }
    }

    val Search: ImageVector by lazy {
        stroked("search") {
            moveTo(11f, 4f)
            arcTo(7f, 7f, 0f, true, false, 11f, 18f)
            arcTo(7f, 7f, 0f, true, false, 11f, 4f)
            moveTo(20f, 20f)
            lineTo(16.2f, 16.2f)
        }
    }

    val Filter: ImageVector by lazy {
        stroked("filter") {
            moveTo(4f, 6f); horizontalLineTo(20f)
            moveTo(7f, 12f); horizontalLineTo(17f)
            moveTo(10f, 18f); horizontalLineTo(14f)
        }
    }

    val Library: ImageVector by lazy {
        stroked("library") {
            moveTo(2f, 6f)
            curveTo(4.5f, 4.5f, 9f, 4.5f, 12f, 7f)
            curveTo(15f, 4.5f, 19.5f, 4.5f, 22f, 6f)
            verticalLineTo(19f)
            curveTo(19.5f, 17.5f, 15f, 17.5f, 12f, 20f)
            curveTo(9f, 17.5f, 4.5f, 17.5f, 2f, 19f)
            close()
            moveTo(12f, 7f)
            verticalLineTo(20f)
        }
    }

    val Folder: ImageVector by lazy {
        stroked("folder") {
            moveTo(3f, 7f)
            arcTo(2f, 2f, 0f, false, true, 5f, 5f)
            horizontalLineTo(9.5f)
            lineTo(11.5f, 7.5f)
            horizontalLineTo(19f)
            arcTo(2f, 2f, 0f, false, true, 21f, 9.5f)
            verticalLineTo(18f)
            arcTo(2f, 2f, 0f, false, true, 19f, 20f)
            horizontalLineTo(5f)
            arcTo(2f, 2f, 0f, false, true, 3f, 18f)
            close()
        }
    }

    val More: ImageVector by lazy {
        filled("more") {
            moveTo(5f, 10f); arcTo(2f, 2f, 0f, true, false, 5f, 14f); arcTo(2f, 2f, 0f, true, false, 5f, 10f)
            moveTo(12f, 10f); arcTo(2f, 2f, 0f, true, false, 12f, 14f); arcTo(2f, 2f, 0f, true, false, 12f, 10f)
            moveTo(19f, 10f); arcTo(2f, 2f, 0f, true, false, 19f, 14f); arcTo(2f, 2f, 0f, true, false, 19f, 10f)
        }
    }

    val Back: ImageVector by lazy {
        stroked("back") {
            moveTo(19f, 12f); horizontalLineTo(5f)
            moveTo(11f, 6f); lineTo(5f, 12f); lineTo(11f, 18f)
        }
    }

    val Profile: ImageVector by lazy {
        stroked("profile") {
            moveTo(12f, 4f)
            arcTo(4f, 4f, 0f, true, false, 12f, 12f)
            arcTo(4f, 4f, 0f, true, false, 12f, 4f)
            moveTo(4.5f, 20f)
            curveTo(4.5f, 16.5f, 7.8f, 14.5f, 12f, 14.5f)
            curveTo(16.2f, 14.5f, 19.5f, 16.5f, 19.5f, 20f)
        }
    }

    val Calendar: ImageVector by lazy {
        stroked("calendar") {
            moveTo(4f, 6f); horizontalLineTo(20f); verticalLineTo(20f); horizontalLineTo(4f); close()
            moveTo(4f, 10f); horizontalLineTo(20f)
            moveTo(8f, 3f); verticalLineTo(7f)
            moveTo(16f, 3f); verticalLineTo(7f)
        }
    }

    val Download: ImageVector by lazy {
        stroked("download") {
            moveTo(12f, 4f); verticalLineTo(15f)
            moveTo(7.5f, 11f); lineTo(12f, 15.5f); lineTo(16.5f, 11f)
            moveTo(4f, 19f); horizontalLineTo(20f)
        }
    }

    val Settings: ImageVector by lazy {
        ImageVector.Builder(
            name = "settings",
            defaultWidth = 24.dp,
            defaultHeight = 24.dp,
            viewportWidth = 24f,
            viewportHeight = 24f,
        ).apply {
            path(
                fill = null,
                stroke = stroke,
                strokeLineWidth = 1.9f,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            ) {
                // Crisp 6-tooth gear silhouette centered at (12, 12)
                moveTo(12.22f, 1.5f)
                horizontalLineTo(11.78f)
                arcTo(2f, 2f, 0f, false, false, 9.8f, 3.18f)
                lineTo(9.46f, 4.64f)
                arcTo(2f, 2f, 0f, false, true, 8.3f, 6.03f)
                lineTo(6.9f, 5.58f)
                arcTo(2f, 2f, 0f, false, false, 4.58f, 6.45f)
                lineTo(3.58f, 8.18f)
                arcTo(2f, 2f, 0f, false, false, 4.05f, 10.7f)
                lineTo(5.16f, 11.66f)
                arcTo(2f, 2f, 0f, false, true, 5.16f, 12.34f)
                lineTo(4.05f, 13.3f)
                arcTo(2f, 2f, 0f, false, false, 3.58f, 15.82f)
                lineTo(4.58f, 17.55f)
                arcTo(2f, 2f, 0f, false, false, 6.9f, 18.42f)
                lineTo(8.3f, 17.97f)
                arcTo(2f, 2f, 0f, false, true, 9.46f, 19.36f)
                lineTo(9.8f, 20.82f)
                arcTo(2f, 2f, 0f, false, false, 11.78f, 22.5f)
                horizontalLineTo(12.22f)
                arcTo(2f, 2f, 0f, false, false, 14.2f, 20.82f)
                lineTo(14.54f, 19.36f)
                arcTo(2f, 2f, 0f, false, true, 15.7f, 17.97f)
                lineTo(17.1f, 18.42f)
                arcTo(2f, 2f, 0f, false, false, 19.42f, 17.55f)
                lineTo(20.42f, 15.82f)
                arcTo(2f, 2f, 0f, false, false, 19.95f, 13.3f)
                lineTo(18.84f, 12.34f)
                arcTo(2f, 2f, 0f, false, true, 18.84f, 11.66f)
                lineTo(19.95f, 10.7f)
                arcTo(2f, 2f, 0f, false, false, 20.42f, 8.18f)
                lineTo(19.42f, 6.45f)
                arcTo(2f, 2f, 0f, false, false, 17.1f, 5.58f)
                lineTo(15.7f, 6.03f)
                arcTo(2f, 2f, 0f, false, true, 14.54f, 4.64f)
                lineTo(14.2f, 3.18f)
                arcTo(2f, 2f, 0f, false, false, 12.22f, 1.5f)
                close()
                // Center gear hole
                moveTo(12f, 8.5f)
                arcTo(3.5f, 3.5f, 0f, true, false, 12f, 15.5f)
                arcTo(3.5f, 3.5f, 0f, true, false, 12f, 8.5f)
            }
        }.build()
    }

    val Play: ImageVector by lazy {
        filled("play") {
            moveTo(7f, 4.8f)
            lineTo(19.5f, 12f)
            lineTo(7f, 19.2f)
            close()
        }
    }

    val Pause: ImageVector by lazy {
        filled("pause") {
            moveTo(6f, 5f); horizontalLineTo(10f); verticalLineTo(19f); horizontalLineTo(6f); close()
            moveTo(14f, 5f); horizontalLineTo(18f); verticalLineTo(19f); horizontalLineTo(14f); close()
        }
    }

    val Rewind: ImageVector by lazy {
        filled("rewind") {
            moveTo(11.5f, 6f); lineTo(3.5f, 12f); lineTo(11.5f, 18f); close()
            moveTo(20.5f, 6f); lineTo(12.5f, 12f); lineTo(20.5f, 18f); close()
        }
    }

    val Forward: ImageVector by lazy {
        filled("forward") {
            moveTo(3.5f, 6f); lineTo(11.5f, 12f); lineTo(3.5f, 18f); close()
            moveTo(12.5f, 6f); lineTo(20.5f, 12f); lineTo(12.5f, 18f); close()
        }
    }

    val Rotate: ImageVector by lazy {
        stroked("rotate") {
            moveTo(20f, 12f)
            arcTo(8f, 8f, 0f, true, true, 17.6f, 6.3f)
            moveTo(20f, 4f); verticalLineTo(8.5f); horizontalLineTo(15.5f)
        }
    }

    val Fit: ImageVector by lazy {
        stroked("fit") {
            moveTo(4f, 9f); verticalLineTo(4f); horizontalLineTo(9f)
            moveTo(15f, 4f); horizontalLineTo(20f); verticalLineTo(9f)
            moveTo(20f, 15f); verticalLineTo(20f); horizontalLineTo(15f)
            moveTo(9f, 20f); horizontalLineTo(4f); verticalLineTo(15f)
        }
    }

    val Pip: ImageVector by lazy {
        stroked("pip") {
            moveTo(3f, 5f); horizontalLineTo(21f); verticalLineTo(19f); horizontalLineTo(3f); close()
            moveTo(12f, 12f); horizontalLineTo(18.5f); verticalLineTo(16.5f); horizontalLineTo(12f); close()
        }
    }

    val Lock: ImageVector by lazy {
        stroked("lock") {
            moveTo(5f, 11f); horizontalLineTo(19f); verticalLineTo(20f); horizontalLineTo(5f); close()
            moveTo(8f, 11f); verticalLineTo(7.5f)
            arcTo(4f, 4f, 0f, false, true, 16f, 7.5f)
            verticalLineTo(11f)
        }
    }

    val Unlock: ImageVector by lazy {
        stroked("unlock") {
            moveTo(5f, 11f); horizontalLineTo(19f); verticalLineTo(20f); horizontalLineTo(5f); close()
            moveTo(8f, 11f); verticalLineTo(7.5f)
            arcTo(4f, 4f, 0f, false, true, 15.6f, 5.8f)
        }
    }

    val Plus: ImageVector by lazy {
        stroked("plus") {
            moveTo(12f, 5f); verticalLineTo(19f)
            moveTo(5f, 12f); horizontalLineTo(19f)
        }
    }

    val Share: ImageVector by lazy {
        stroked("share") {
            moveTo(17f, 4f); arcTo(2.5f, 2.5f, 0f, true, false, 17f, 9f); arcTo(2.5f, 2.5f, 0f, true, false, 17f, 4f)
            moveTo(6.5f, 9.5f); arcTo(2.5f, 2.5f, 0f, true, false, 6.5f, 14.5f); arcTo(2.5f, 2.5f, 0f, true, false, 6.5f, 9.5f)
            moveTo(17f, 15f); arcTo(2.5f, 2.5f, 0f, true, false, 17f, 20f); arcTo(2.5f, 2.5f, 0f, true, false, 17f, 15f)
            moveTo(8.8f, 10.8f); lineTo(14.7f, 7.7f)
            moveTo(8.8f, 13.2f); lineTo(14.7f, 16.3f)
        }
    }

    val Close: ImageVector by lazy {
        stroked("close") {
            moveTo(6f, 6f); lineTo(18f, 18f)
            moveTo(18f, 6f); lineTo(6f, 18f)
        }
    }

    val Refresh: ImageVector by lazy {
        stroked("refresh") {
            moveTo(20f, 11f); arcTo(8f, 8f, 0f, false, false, 6.4f, 6.4f); lineTo(4f, 8.8f)
            moveTo(4f, 4f); verticalLineTo(8.8f); horizontalLineTo(8.8f)
            moveTo(4f, 13f); arcTo(8f, 8f, 0f, false, false, 17.6f, 17.6f); lineTo(20f, 15.2f)
            moveTo(20f, 20f); verticalLineTo(15.2f); horizontalLineTo(15.2f)
        }
    }

    val ChevronLeft: ImageVector by lazy {
        stroked("chevron-left") {
            moveTo(15f, 5f); lineTo(8f, 12f); lineTo(15f, 19f)
        }
    }

    val ChevronRight: ImageVector by lazy {
        stroked("chevron-right") {
            moveTo(9f, 5f); lineTo(16f, 12f); lineTo(9f, 19f)
        }
    }

    val ArrowUp: ImageVector by lazy {
        stroked("arrow-up") {
            moveTo(12f, 19f); verticalLineTo(5f)
            moveTo(6f, 11f); lineTo(12f, 5f); lineTo(18f, 11f)
        }
    }

    val ArrowDown: ImageVector by lazy {
        stroked("arrow-down") {
            moveTo(12f, 5f); verticalLineTo(19f)
            moveTo(6f, 13f); lineTo(12f, 19f); lineTo(18f, 13f)
        }
    }

    val Heart: ImageVector by lazy {
        filled("heart") {
            moveTo(12f, 20.5f)
            curveTo(12f, 20.5f, 4f, 15.2f, 4f, 9.4f)
            curveTo(4f, 6.4f, 6.3f, 4.2f, 9f, 4.2f)
            curveTo(10.6f, 4.2f, 11.6f, 5f, 12f, 6f)
            curveTo(12.4f, 5f, 13.4f, 4.2f, 15f, 4.2f)
            curveTo(17.7f, 4.2f, 20f, 6.4f, 20f, 9.4f)
            curveTo(20f, 15.2f, 12f, 20.5f, 12f, 20.5f)
            close()
        }
    }

    val ListIcon: ImageVector by lazy {
        stroked("list") {
            moveTo(8f, 6f); horizontalLineTo(20f)
            moveTo(8f, 12f); horizontalLineTo(20f)
            moveTo(8f, 18f); horizontalLineTo(20f)
            moveTo(4f, 6f); horizontalLineTo(4.2f)
            moveTo(4f, 12f); horizontalLineTo(4.2f)
            moveTo(4f, 18f); horizontalLineTo(4.2f)
        }
    }

    val Check: ImageVector by lazy {
        stroked("check") {
            moveTo(5f, 12.5f); lineTo(9.8f, 17.3f); lineTo(19.5f, 7f)
        }
    }

    val Desktop: ImageVector by lazy {
        stroked("desktop") {
            moveTo(3f, 4.5f); horizontalLineTo(21f); verticalLineTo(16f); horizontalLineTo(3f); close()
            moveTo(8f, 20f); horizontalLineTo(16f)
            moveTo(12f, 16f); verticalLineTo(20f)
        }
    }

    val QrCode: ImageVector by lazy {
        stroked("qr-code") {
            moveTo(4f, 4f); horizontalLineTo(10f); verticalLineTo(10f); horizontalLineTo(4f); close()
            moveTo(14f, 4f); horizontalLineTo(20f); verticalLineTo(10f); horizontalLineTo(14f); close()
            moveTo(4f, 14f); horizontalLineTo(10f); verticalLineTo(20f); horizontalLineTo(4f); close()
            moveTo(14f, 14f); horizontalLineTo(17f); verticalLineTo(17f)
            moveTo(20f, 14f); verticalLineTo(20f); horizontalLineTo(14f)
        }
    }

    val Edit: ImageVector by lazy {
        stroked("edit") {
            moveTo(12f, 20f); horizontalLineTo(21f)
            moveTo(16.5f, 3.5f); lineTo(20.5f, 7.5f); lineTo(7.5f, 20.5f); lineTo(3.5f, 20.5f); lineTo(3.5f, 16.5f); close()
        }
    }

    val Trash: ImageVector by lazy {
        stroked("trash") {
            moveTo(3f, 6f); horizontalLineTo(21f)
            moveTo(8f, 6f); verticalLineTo(4f); horizontalLineTo(16f); verticalLineTo(6f)
            moveTo(19f, 6f); lineTo(18f, 20f); horizontalLineTo(6f); lineTo(5f, 6f)
            moveTo(10f, 11f); verticalLineTo(16f)
            moveTo(14f, 11f); verticalLineTo(16f)
        }
    }

    val Sync: ImageVector by lazy {
        stroked("sync") {
            moveTo(7f, 7f); horizontalLineTo(20f)
            moveTo(16f, 3f); lineTo(20f, 7f); lineTo(16f, 11f)
            moveTo(17f, 17f); horizontalLineTo(4f)
            moveTo(8f, 13f); lineTo(4f, 17f); lineTo(8f, 21f)
        }
    }

    val Key: ImageVector by lazy {
        stroked("key") {
            moveTo(7.5f, 15.5f)
            arcTo(4.5f, 4.5f, 0f, true, false, 7.5f, 6.5f)
            arcTo(4.5f, 4.5f, 0f, true, false, 7.5f, 15.5f)
            moveTo(12f, 11f); horizontalLineTo(21f)
            moveTo(18f, 11f); verticalLineTo(15f)
            moveTo(15f, 11f); verticalLineTo(14f)
        }
    }

    val Upload: ImageVector by lazy {
        stroked("upload") {
            moveTo(12f, 20f); verticalLineTo(9f)
            moveTo(7.5f, 13f); lineTo(12f, 8.5f); lineTo(16.5f, 13f)
            moveTo(4f, 5f); horizontalLineTo(20f)
        }
    }

    val Peers: ImageVector by lazy {
        stroked("peers") {
            moveTo(9f, 7f); arcTo(3f, 3f, 0f, true, false, 9f, 13f); arcTo(3f, 3f, 0f, true, false, 9f, 7f)
            moveTo(3f, 20f); curveTo(3f, 17f, 5.7f, 15.5f, 9f, 15.5f); curveTo(12.3f, 15.5f, 15f, 17f, 15f, 20f)
            moveTo(16.5f, 8f); arcTo(2.5f, 2.5f, 0f, true, false, 16.5f, 13f)
            moveTo(16.5f, 15.8f); curveTo(19f, 16.2f, 21f, 17.6f, 21f, 20f)
        }
    }

    val Star: ImageVector by lazy {
        filled("star") {
            moveTo(12f, 2.6f)
            lineTo(14.9f, 8.5f)
            lineTo(21.4f, 9.4f)
            lineTo(16.7f, 14f)
            lineTo(17.8f, 20.4f)
            lineTo(12f, 17.3f)
            lineTo(6.2f, 20.4f)
            lineTo(7.3f, 14f)
            lineTo(2.6f, 9.4f)
            lineTo(9.1f, 8.5f)
            close()
        }
    }

    val Sparkles: ImageVector by lazy {
        stroked("sparkles") {
            moveTo(12f, 3f); lineTo(13.8f, 8.6f); lineTo(19.5f, 10.5f); lineTo(13.8f, 12.4f); lineTo(12f, 18f); lineTo(10.2f, 12.4f); lineTo(4.5f, 10.5f); lineTo(10.2f, 8.6f); close()
            moveTo(19f, 16f); verticalLineTo(20f); moveTo(17f, 18f); horizontalLineTo(21f)
        }
    }

    val Store: ImageVector by lazy {
        stroked("store") {
            moveTo(3f, 9f); lineTo(5f, 4f); horizontalLineTo(19f); lineTo(21f, 9f)
            moveTo(3f, 9f); curveTo(3f, 10.7f, 4.3f, 12f, 6f, 12f); curveTo(7.7f, 12f, 9f, 10.7f, 9f, 9f)
            curveTo(9f, 10.7f, 10.3f, 12f, 12f, 12f); curveTo(13.7f, 12f, 15f, 10.7f, 15f, 9f)
            curveTo(15f, 10.7f, 16.3f, 12f, 18f, 12f); curveTo(19.7f, 12f, 21f, 10.7f, 21f, 9f)
            moveTo(5f, 12f); verticalLineTo(20f); horizontalLineTo(19f); verticalLineTo(12f)
        }
    }

    val ExternalLink: ImageVector by lazy {
        stroked("external-link") {
            moveTo(14f, 4f); horizontalLineTo(20f); verticalLineTo(10f)
            moveTo(10f, 14f); lineTo(20f, 4f)
            moveTo(18f, 14f); verticalLineTo(19f); horizontalLineTo(5f); verticalLineTo(6f); horizontalLineTo(10f)
        }
    }

    val ChevronDown: ImageVector by lazy {
        stroked("chevron-down") {
            moveTo(6f, 9f); lineTo(12f, 15f); lineTo(18f, 9f)
        }
    }

    val Male: ImageVector by lazy {
        stroked("male") {
            moveTo(10f, 19f); arcTo(5f, 5f, 0f, true, false, 10f, 9f); arcTo(5f, 5f, 0f, true, false, 10f, 19f)
            moveTo(13.6f, 10.4f); lineTo(19.5f, 4.5f)
            moveTo(14.5f, 4.5f); horizontalLineTo(19.5f); verticalLineTo(9.5f)
        }
    }

    val Female: ImageVector by lazy {
        stroked("female") {
            moveTo(12f, 14f); arcTo(5f, 5f, 0f, true, false, 12f, 4f); arcTo(5f, 5f, 0f, true, false, 12f, 14f)
            moveTo(12f, 14f); verticalLineTo(21f)
            moveTo(9f, 18f); horizontalLineTo(15f)
        }
    }

    val Cake: ImageVector by lazy {
        stroked("cake") {
            moveTo(4f, 13f); horizontalLineTo(20f); verticalLineTo(20f); horizontalLineTo(4f); close()
            moveTo(6f, 13f); verticalLineTo(9f); horizontalLineTo(18f); verticalLineTo(13f)
            moveTo(12f, 5f); verticalLineTo(9f)
        }
    }

    val Palette: ImageVector by lazy {
        stroked("palette") {
            moveTo(12f, 3f)
            arcTo(9f, 9f, 0f, true, false, 15.5f, 20.3f)
            curveTo(16.6f, 19.8f, 16.5f, 18f, 15.5f, 17f)
            curveTo(14.7f, 16.2f, 15.2f, 14.5f, 16.6f, 14.5f)
            horizontalLineTo(18.5f)
            arcTo(2.5f, 2.5f, 0f, false, false, 21f, 12f)
            arcTo(9f, 9f, 0f, false, false, 12f, 3f)
        }
    }

    val Warning: ImageVector by lazy {
        stroked("warning") {
            moveTo(12f, 3.5f); lineTo(21f, 19.5f); horizontalLineTo(3f); close()
            moveTo(12f, 9.5f); verticalLineTo(14f)
            moveTo(12f, 17f); verticalLineTo(17.2f)
        }
    }

    val Shuffle: ImageVector by lazy {
        stroked("shuffle") {
            moveTo(16f, 4f); horizontalLineTo(20f); verticalLineTo(8f)
            moveTo(4f, 20f); lineTo(20f, 4f)
            moveTo(16f, 20f); horizontalLineTo(20f); verticalLineTo(16f)
            moveTo(14f, 14f); lineTo(20f, 20f)
            moveTo(4f, 4f); lineTo(9.5f, 9.5f)
        }
    }

    val Globe: ImageVector by lazy {
        stroked("globe") {
            moveTo(12f, 3f); arcTo(9f, 9f, 0f, true, false, 12f, 21f); arcTo(9f, 9f, 0f, true, false, 12f, 3f)
            moveTo(3f, 12f); horizontalLineTo(21f)
            moveTo(12f, 3f); curveTo(14.5f, 6f, 15.5f, 9f, 15.5f, 12f); curveTo(15.5f, 15f, 14.5f, 18f, 12f, 21f)
            moveTo(12f, 3f); curveTo(9.5f, 6f, 8.5f, 9f, 8.5f, 12f); curveTo(8.5f, 15f, 9.5f, 18f, 12f, 21f)
        }
    }

    val Info: ImageVector by lazy {
        stroked("info") {
            moveTo(12f, 3f); arcTo(9f, 9f, 0f, true, false, 12f, 21f); arcTo(9f, 9f, 0f, true, false, 12f, 3f)
            moveTo(12f, 11f); verticalLineTo(16f)
            moveTo(12f, 8f); verticalLineTo(8.2f)
        }
    }

    /** Official geometric AniList 'AL' monogram on a 24x24 canvas. */
    val Anilist: ImageVector by lazy {
        filled("anilist") {
            // Slanted 'A' bar
            moveTo(7.1f, 4.5f)
            horizontalLineTo(10.3f)
            lineTo(15.2f, 19.5f)
            horizontalLineTo(11.9f)
            lineTo(10.9f, 16.2f)
            horizontalLineTo(6.3f)
            lineTo(5.3f, 19.5f)
            horizontalLineTo(2.0f)
            close()
            moveTo(7.1f, 13.5f)
            horizontalLineTo(10.1f)
            lineTo(8.6f, 8.3f)
            close()
            // Angular 'L' mark
            moveTo(14.5f, 4.5f)
            horizontalLineTo(17.7f)
            verticalLineTo(16.6f)
            horizontalLineTo(22.0f)
            verticalLineTo(19.5f)
            horizontalLineTo(14.5f)
            close()
        }
    }

    val Scrobble: ImageVector by lazy {
        stroked("scrobble") {
            moveTo(6f, 4f); horizontalLineTo(18f); verticalLineTo(20f); lineTo(12f, 16f); lineTo(6f, 20f); close()
            moveTo(9.2f, 10.2f); lineTo(11.2f, 12.2f); lineTo(15f, 8.2f)
        }
    }

    val Bell: ImageVector by lazy {
        stroked("bell") {
            moveTo(6f, 8f)
            curveTo(6f, 4.7f, 8.7f, 2f, 12f, 2f)
            curveTo(15.3f, 2f, 18f, 4.7f, 18f, 8f)
            curveTo(18f, 13.5f, 20f, 15.5f, 20f, 17f)
            horizontalLineTo(4f)
            curveTo(4f, 15.5f, 6f, 13.5f, 6f, 8f)
            moveTo(10.3f, 20f)
            curveTo(10.8f, 20.9f, 11.4f, 21.3f, 12f, 21.3f)
            curveTo(12.6f, 21.3f, 13.2f, 20.9f, 13.7f, 20f)
        }
    }
}

internal fun WalunaIcon.toImageVector(): ImageVector = when (this) {
    WalunaIcon.HOME -> WalunaVectors.Home
    WalunaIcon.SEARCH -> WalunaVectors.Search
    WalunaIcon.FILTER -> WalunaVectors.Filter
    WalunaIcon.LIBRARY -> WalunaVectors.Library
    WalunaIcon.FOLDER -> WalunaVectors.Folder
    WalunaIcon.MORE -> WalunaVectors.More
    WalunaIcon.BACK -> WalunaVectors.Back
    WalunaIcon.PROFILE -> WalunaVectors.Profile
    WalunaIcon.CALENDAR -> WalunaVectors.Calendar
    WalunaIcon.DOWNLOAD -> WalunaVectors.Download
    WalunaIcon.SETTINGS -> WalunaVectors.Settings
    WalunaIcon.PLAY -> WalunaVectors.Play
    WalunaIcon.PAUSE -> WalunaVectors.Pause
    WalunaIcon.REWIND -> WalunaVectors.Rewind
    WalunaIcon.FORWARD -> WalunaVectors.Forward
    WalunaIcon.ROTATE -> WalunaVectors.Rotate
    WalunaIcon.FIT -> WalunaVectors.Fit
    WalunaIcon.PIP -> WalunaVectors.Pip
    WalunaIcon.LOCK -> WalunaVectors.Lock
    WalunaIcon.UNLOCK -> WalunaVectors.Unlock
    WalunaIcon.PLUS -> WalunaVectors.Plus
    WalunaIcon.SHARE -> WalunaVectors.Share
    WalunaIcon.CLOSE -> WalunaVectors.Close
    WalunaIcon.REFRESH -> WalunaVectors.Refresh
    WalunaIcon.CHEVRON_LEFT -> WalunaVectors.ChevronLeft
    WalunaIcon.CHEVRON_RIGHT -> WalunaVectors.ChevronRight
    WalunaIcon.ARROW_UP -> WalunaVectors.ArrowUp
    WalunaIcon.ARROW_DOWN -> WalunaVectors.ArrowDown
    WalunaIcon.HEART -> WalunaVectors.Heart
    WalunaIcon.LIST -> WalunaVectors.ListIcon
    WalunaIcon.CHECK -> WalunaVectors.Check
    WalunaIcon.DESKTOP -> WalunaVectors.Desktop
    WalunaIcon.QR_CODE -> WalunaVectors.QrCode
    WalunaIcon.EDIT -> WalunaVectors.Edit
    WalunaIcon.TRASH -> WalunaVectors.Trash
    WalunaIcon.SYNC -> WalunaVectors.Sync
    WalunaIcon.KEY -> WalunaVectors.Key
    WalunaIcon.UPLOAD -> WalunaVectors.Upload
    WalunaIcon.PEERS -> WalunaVectors.Peers
    WalunaIcon.STAR -> WalunaVectors.Star
    WalunaIcon.SPARKLES -> WalunaVectors.Sparkles
    WalunaIcon.STORE -> WalunaVectors.Store
    WalunaIcon.EXTERNAL_LINK -> WalunaVectors.ExternalLink
    WalunaIcon.CHEVRON_DOWN -> WalunaVectors.ChevronDown
    WalunaIcon.MALE -> WalunaVectors.Male
    WalunaIcon.FEMALE -> WalunaVectors.Female
    WalunaIcon.CAKE -> WalunaVectors.Cake
    WalunaIcon.PALETTE -> WalunaVectors.Palette
    WalunaIcon.WARNING -> WalunaVectors.Warning
    WalunaIcon.SHUFFLE -> WalunaVectors.Shuffle
    WalunaIcon.GLOBE -> WalunaVectors.Globe
    WalunaIcon.INFO -> WalunaVectors.Info
    WalunaIcon.ANILIST -> WalunaVectors.Anilist
    WalunaIcon.SCROBBLE -> WalunaVectors.Scrobble
    WalunaIcon.BELL -> WalunaVectors.Bell
}
