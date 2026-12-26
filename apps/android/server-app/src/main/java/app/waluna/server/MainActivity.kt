package app.waluna.server

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Color as AndroidColor
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.Crossfade
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel

private val BgObsidian = Color(0xFF09090B)
private val SurfaceCard = Color(0xFF111115)
private val SurfacePill = Color(0xFF19191F)
private val TextPrimary = Color(0xFFF4F4F5)
private val TextMuted = Color(0xFFA1A1AA)
private val TextFaint = Color(0xFF71717A)
private val OnlineGreen = Color(0xFF34D399)

private val WalunaFont = FontFamily(
    Font(R.font.publica_sans_round_rg, FontWeight.Normal),
    Font(R.font.publica_sans_round_md, FontWeight.Medium),
    Font(R.font.publica_sans_round_bd, FontWeight.SemiBold),
    Font(R.font.publica_sans_round_bd, FontWeight.Bold),
)

class MainActivity : ComponentActivity() {
    private val notifPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT),
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        setContent {
            WalunaServerScreen()
        }
    }
}

@Composable
private fun WalunaServerScreen(viewModel: ServerViewModel = viewModel()) {
    val ui by viewModel.uiState.collectAsStateWithLifecycle()
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var showSettings by remember { mutableStateOf(false) }

    val filteredLogs = remember(ui.logs, ui.selectedTag) {
        if (ui.selectedTag == "TODOS") ui.logs
        else ui.logs.filter { it.tag.equals(ui.selectedTag, ignoreCase = true) }
    }
    val listState = rememberLazyListState()

    LaunchedEffect(filteredLogs.size) {
        if (filteredLogs.isNotEmpty()) {
            listState.animateScrollToItem(filteredLogs.lastIndex)
        }
    }

    val statusDotColor by animateColorAsState(
        targetValue = if (ui.running) OnlineGreen else Color(0xFF52525B),
        animationSpec = tween(220),
        label = "statusDot",
    )
    val ctaBgColor by animateColorAsState(
        targetValue = if (ui.running) SurfacePill else TextPrimary,
        animationSpec = tween(220),
        label = "ctaBg",
    )
    val ctaTextColor by animateColorAsState(
        targetValue = if (ui.running) TextPrimary else BgObsidian,
        animationSpec = tween(220),
        label = "ctaText",
    )

    Box(
        Modifier
            .fillMaxSize()
            .background(BgObsidian)
            .statusBarsPadding()
            .navigationBarsPadding(),
        contentAlignment = Alignment.TopCenter,
    ) {
        Column(
            Modifier
                .fillMaxHeight()
                .widthIn(max = 460.dp)
                .fillMaxWidth()
                .padding(horizontal = 20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            // Minimal centered top bar with discrete settings icon on the right
            Box(
                Modifier
                    .fillMaxWidth()
                    .padding(top = 12.dp, bottom = 6.dp),
            ) {
                Text(
                    "Waluna Server",
                    color = TextPrimary,
                    fontFamily = WalunaFont,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                    letterSpacing = (-0.2).sp,
                    modifier = Modifier.align(Alignment.Center),
                )
                Box(
                    Modifier
                        .align(Alignment.CenterEnd)
                        .size(36.dp)
                        .clip(CircleShape)
                        .background(SurfaceCard)
                        .clickable { showSettings = true },
                    contentAlignment = Alignment.Center,
                ) {
                    SettingsGlyph(color = TextMuted, modifier = Modifier.size(16.dp))
                }
            }

            Spacer(Modifier.height(10.dp))

            // Centered Mascot (awake when online, sleepy when offline)
            Crossfade(
                targetState = ui.running,
                animationSpec = tween(260),
                label = "mascotState",
            ) { running ->
                Image(
                    painter = painterResource(
                        id = if (running) R.drawable.waluna_splash_poster else R.drawable.waluna_mascot_sleepy,
                    ),
                    contentDescription = "Waluna Mascot",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier.size(96.dp),
                )
            }

            Spacer(Modifier.height(10.dp))

            // Subtle centered live status pill
            Row(
                Modifier
                    .clip(RoundedCornerShape(999.dp))
                    .background(SurfaceCard)
                    .padding(horizontal = 12.dp, vertical = 5.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(7.dp),
            ) {
                Box(
                    Modifier
                        .size(7.dp)
                        .clip(CircleShape)
                        .background(statusDotColor),
                )
                Text(
                    if (ui.running) "Online · ${ui.uptimeText}" else "Offline",
                    color = if (ui.running) TextPrimary else TextMuted,
                    fontFamily = WalunaFont,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium,
                )
            }

            Spacer(Modifier.height(16.dp))

            // Single clean centered Start / Stop button
            Box(
                Modifier
                    .widthIn(min = 196.dp, max = 236.dp)
                    .fillMaxWidth(0.62f)
                    .height(46.dp)
                    .clip(RoundedCornerShape(999.dp))
                    .background(ctaBgColor)
                    .clickable(enabled = !ui.busy) { viewModel.toggleServer() },
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    when {
                        ui.busy -> "Aguarde..."
                        ui.running -> "Parar"
                        else -> "Iniciar"
                    },
                    color = ctaTextColor,
                    fontFamily = WalunaFont,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = (-0.1).sp,
                )
            }

            Spacer(Modifier.height(16.dp))

            // Centered essential connection pills
            Row(
                Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
            ) {
                InfoPill("Porta", ":${ui.port}")
                InfoPill("Local", "127.0.0.1:${ui.port}") {
                    copyToClipboard(context, "http://127.0.0.1:${ui.port}")
                }
                val lanAddr = ui.lanIp?.let { "$it:${ui.port}" } ?: "Sem Wi-Fi"
                InfoPill("LAN", lanAddr) {
                    ui.lanIp?.let { ip -> copyToClipboard(context, "http://$ip:${ui.port}") }
                }
            }

            ui.lastError?.let { err ->
                Spacer(Modifier.height(10.dp))
                Text(
                    err,
                    color = Color(0xFFF87171),
                    fontFamily = WalunaFont,
                    fontSize = 12.sp,
                    textAlign = TextAlign.Center,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(Color(0x1FEF4444))
                        .padding(horizontal = 12.dp, vertical = 9.dp),
                )
            }

            Spacer(Modifier.height(20.dp))

            // Logs Header + Tag Filters (clean and compact)
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    "Logs",
                    color = TextPrimary,
                    fontFamily = WalunaFont,
                    fontSize = 13.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.weight(1f),
                )
                Text(
                    "Limpar",
                    color = TextFaint,
                    fontFamily = WalunaFont,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Medium,
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .clickable { viewModel.clearLogs() }
                        .padding(horizontal = 8.dp, vertical = 4.dp),
                )
            }

            Row(
                Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                listOf(
                    "TODOS" to "Todos",
                    "OK" to "OK",
                    "SRC" to "SRC",
                    "NET" to "NET",
                    "ERR" to "ERR",
                ).forEach { (key, label) ->
                    val active = ui.selectedTag == key
                    Text(
                        label,
                        color = if (active) BgObsidian else TextMuted,
                        fontFamily = WalunaFont,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .background(if (active) TextPrimary else SurfaceCard)
                            .clickable { viewModel.selectTag(key) }
                            .padding(horizontal = 12.dp, vertical = 5.dp),
                    )
                }
            }

            // Clean Log Feed
            Box(
                Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .padding(bottom = 14.dp)
                    .clip(RoundedCornerShape(18.dp))
                    .background(SurfaceCard),
            ) {
                if (filteredLogs.isEmpty()) {
                    Text(
                        if (ui.running) "Aguardando eventos..." else "Toque em Iniciar para subir o servidor.",
                        color = TextFaint,
                        fontFamily = WalunaFont,
                        fontSize = 12.5.sp,
                        textAlign = TextAlign.Center,
                        modifier = Modifier
                            .align(Alignment.Center)
                            .padding(20.dp),
                    )
                } else {
                    LazyColumn(
                        state = listState,
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(14.dp),
                        verticalArrangement = Arrangement.spacedBy(7.dp),
                    ) {
                        items(filteredLogs, key = { it.id }) { entry ->
                            LogRow(entry)
                        }
                    }
                }
            }
        }
    }

    if (showSettings) {
        ServerSettingsDialog(
            current = settings,
            onDismiss = { showSettings = false },
            onSave = { port, allowLan, autoStart ->
                viewModel.saveSettings(port, allowLan, autoStart)
                showSettings = false
            },
        )
    }
}

@Composable
private fun SettingsGlyph(color: Color, modifier: Modifier = Modifier) {
    Canvas(modifier = modifier) {
        val stroke = Stroke(width = size.minDimension * 0.12f, cap = StrokeCap.Round)
        val y1 = size.height * 0.30f
        val y2 = size.height * 0.70f
        drawLine(color, Offset(size.width * 0.12f, y1), Offset(size.width * 0.88f, y1), stroke.width, StrokeCap.Round)
        drawLine(color, Offset(size.width * 0.12f, y2), Offset(size.width * 0.88f, y2), stroke.width, StrokeCap.Round)
        drawCircle(BgObsidian, radius = size.minDimension * 0.15f, center = Offset(size.width * 0.36f, y1))
        drawCircle(color, radius = size.minDimension * 0.15f, center = Offset(size.width * 0.36f, y1), style = stroke)
        drawCircle(BgObsidian, radius = size.minDimension * 0.15f, center = Offset(size.width * 0.66f, y2))
        drawCircle(color, radius = size.minDimension * 0.15f, center = Offset(size.width * 0.66f, y2), style = stroke)
    }
}

@Composable
private fun InfoPill(label: String, value: String, onClick: (() -> Unit)? = null) {
    Row(
        Modifier
            .clip(RoundedCornerShape(999.dp))
            .background(SurfaceCard)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 11.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        Text(label, color = TextFaint, fontFamily = WalunaFont, fontSize = 11.sp)
        Text(
            value,
            color = TextPrimary,
            fontSize = 11.sp,
            fontFamily = FontFamily.Monospace,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

@Composable
private fun LogRow(entry: ServerLogEntry) {
    val tagColor = when (entry.tag.uppercase()) {
        "OK" -> Color(0xFF34D399)
        "INFO" -> Color(0xFF38BDF8)
        "NET" -> Color(0xFFA78BFA)
        "SRC" -> Color(0xFFFBBF24)
        "WARN" -> Color(0xFFFDE047)
        "ERR" -> Color(0xFFF87171)
        else -> TextMuted
    }
    Text(
        text = buildAnnotatedString {
            withStyle(SpanStyle(color = tagColor, fontWeight = FontWeight.Bold)) {
                append("[${entry.tag}] ")
            }
            withStyle(SpanStyle(color = TextFaint)) {
                append("${entry.formattedTime} - ")
            }
            withStyle(SpanStyle(color = TextPrimary)) {
                append(entry.message)
            }
        },
        fontFamily = FontFamily.Monospace,
        fontSize = 11.5.sp,
        lineHeight = 16.5.sp,
    )
}

@Composable
private fun ServerSettingsDialog(
    current: ServerSettings,
    onDismiss: () -> Unit,
    onSave: (port: Int, allowLan: Boolean, autoStart: Boolean) -> Unit,
) {
    var portText by remember(current.port) { mutableStateOf(current.port.toString()) }
    var allowLan by remember(current.allowLan) { mutableStateOf(current.allowLan) }
    var autoStart by remember(current.autoStart) { mutableStateOf(current.autoStart) }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = SurfaceCard,
        shape = RoundedCornerShape(20.dp),
        title = {
            Text(
                "Configurações",
                color = TextPrimary,
                fontFamily = WalunaFont,
                fontWeight = FontWeight.Bold,
                fontSize = 16.sp,
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Porta HTTP", color = TextMuted, fontFamily = WalunaFont, fontSize = 12.sp)
                    BasicTextField(
                        value = portText,
                        onValueChange = { portText = it.filter(Char::isDigit).take(5) },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        cursorBrush = SolidColor(TextPrimary),
                        textStyle = TextStyle(color = TextPrimary, fontFamily = FontFamily.Monospace, fontSize = 14.sp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(SurfacePill)
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                    )
                }
                SettingSwitchRow("Permitir acesso na LAN", allowLan) { allowLan = it }
                SettingSwitchRow("Iniciar ao abrir o app", autoStart) { autoStart = it }
            }
        },
        confirmButton = {
            TextButton(onClick = {
                val parsed = portText.toIntOrNull()?.coerceIn(1024, 65535) ?: current.port
                onSave(parsed, allowLan, autoStart)
            }) {
                Text("Salvar", color = TextPrimary, fontFamily = WalunaFont, fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancelar", color = TextMuted, fontFamily = WalunaFont)
            }
        },
    )
}

@Composable
private fun SettingSwitchRow(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(label, color = TextPrimary, fontFamily = WalunaFont, fontSize = 13.sp, modifier = Modifier.weight(1f))
        Spacer(Modifier.width(10.dp))
        Switch(
            checked = checked,
            onCheckedChange = onChange,
            colors = SwitchDefaults.colors(
                checkedThumbColor = BgObsidian,
                checkedTrackColor = TextPrimary,
                uncheckedThumbColor = TextMuted,
                uncheckedTrackColor = SurfacePill,
            ),
        )
    }
}

private fun copyToClipboard(context: Context, text: String) {
    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
    cm.setPrimaryClip(ClipData.newPlainText("Waluna Server", text))
    Toast.makeText(context, "Copiado: $text", Toast.LENGTH_SHORT).show()
}
