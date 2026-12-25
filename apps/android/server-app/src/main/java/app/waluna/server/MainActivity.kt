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
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel

private val BgObsidian = Color(0xFF08080A)
private val SurfaceCard = Color(0xFF101014)
private val SurfacePill = Color(0xFF1A1A20)
private val TextPrimary = Color(0xFFF4F4F5)
private val TextMuted = Color(0xFFA1A1AA)
private val TextFaint = Color(0xFF71717A)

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

    Column(
        Modifier
            .fillMaxSize()
            .background(BgObsidian)
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(horizontal = 16.dp),
    ) {
        // Header
        Row(
            Modifier
                .fillMaxWidth()
                .padding(top = 14.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text(
                    "Waluna Server",
                    color = TextPrimary,
                    fontSize = 22.sp,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    "Modo Standalone Mobile · v${BuildConfig.VERSION_NAME}",
                    color = TextFaint,
                    fontSize = 12.sp,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
            Box(
                Modifier
                    .clip(RoundedCornerShape(12.dp))
                    .background(SurfaceCard)
                    .clickable { showSettings = true }
                    .padding(horizontal = 12.dp, vertical = 9.dp),
            ) {
                Text("Configurar", color = TextMuted, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold)
            }
        }

        // Top Status Card
        Column(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(18.dp))
                .background(SurfaceCard)
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(9.dp),
                ) {
                    Box(
                        Modifier
                            .size(10.dp)
                            .clip(CircleShape)
                            .background(if (ui.running) Color(0xFF34D399) else Color(0xFF52525B)),
                    )
                    Text(
                        if (ui.running) "Online" else "Offline",
                        color = TextPrimary,
                        fontSize = 16.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }
                Text(
                    if (ui.running) "Uptime ${ui.uptimeText}" else "Parado",
                    color = TextFaint,
                    fontSize = 12.sp,
                    fontFamily = FontFamily.Monospace,
                )
            }

            // Primary Start/Stop CTA
            Box(
                Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(if (ui.running) SurfacePill else TextPrimary)
                    .clickable(enabled = !ui.busy) { viewModel.toggleServer() },
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    when {
                        ui.busy -> "Aguarde..."
                        ui.running -> "Parar Servidor"
                        else -> "Iniciar Servidor"
                    },
                    color = if (ui.running) TextPrimary else BgObsidian,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold,
                )
            }

            // Essential Address Pills
            Row(
                Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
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
                Text(
                    err,
                    color = Color(0xFFF87171),
                    fontSize = 12.sp,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(Color(0x1FEF4444))
                        .padding(10.dp),
                )
            }
        }

        Spacer(Modifier.height(16.dp))

        // Logs Header + Tag Filters
        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                "Logs",
                color = TextPrimary,
                fontSize = 15.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.weight(1f),
            )
            Text(
                "Limpar",
                color = TextFaint,
                fontSize = 12.sp,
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
            listOf("TODOS" to "Todos", "OK" to "OK", "SRC" to "SRC", "NET" to "NET", "ERR" to "ERR").forEach { (key, label) ->
                val active = ui.selectedTag == key
                Text(
                    label,
                    color = if (active) BgObsidian else TextMuted,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .background(if (active) TextPrimary else SurfaceCard)
                        .clickable { viewModel.selectTag(key) }
                        .padding(horizontal = 12.dp, vertical = 6.dp),
                )
            }
        }

        // Clean Log Feed
        Box(
            Modifier
                .weight(1f)
                .fillMaxWidth()
                .padding(bottom = 12.dp)
                .clip(RoundedCornerShape(16.dp))
                .background(SurfaceCard),
        ) {
            if (filteredLogs.isEmpty()) {
                Text(
                    if (ui.running) "Aguardando eventos do servidor..." else "Inicie o servidor para acompanhar os eventos.",
                    color = TextFaint,
                    fontSize = 12.5.sp,
                    modifier = Modifier.align(Alignment.Center).padding(20.dp),
                )
            } else {
                LazyColumn(
                    state = listState,
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(12.dp),
                    verticalArrangement = Arrangement.spacedBy(7.dp),
                ) {
                    items(filteredLogs, key = { it.id }) { entry ->
                        LogRow(entry)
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
private fun InfoPill(label: String, value: String, onClick: (() -> Unit)? = null) {
    Row(
        Modifier
            .clip(RoundedCornerShape(10.dp))
            .background(SurfacePill)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 10.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(label, color = TextFaint, fontSize = 11.sp)
        Text(value, color = TextPrimary, fontSize = 11.5.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold)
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
        lineHeight = 16.sp,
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
        title = { Text("Configurações do Servidor", color = TextPrimary, fontWeight = FontWeight.Bold, fontSize = 17.sp) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Porta HTTP", color = TextMuted, fontSize = 12.sp)
                    BasicTextField(
                        value = portText,
                        onValueChange = { portText = it.filter(Char::isDigit).take(5) },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        cursorBrush = SolidColor(TextPrimary),
                        textStyle = TextStyle(color = TextPrimary, fontFamily = FontFamily.Monospace, fontSize = 14.sp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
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
                Text("Salvar", color = TextPrimary, fontWeight = FontWeight.Bold)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text("Cancelar", color = TextMuted)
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
        Text(label, color = TextPrimary, fontSize = 13.sp, modifier = Modifier.weight(1f))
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
