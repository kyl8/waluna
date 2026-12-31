package dev.kyl8.waluna.mobile.ui.profiles

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.AvatarDecorationDto
import dev.kyl8.waluna.mobile.domain.model.CosmeticPackItemDto
import dev.kyl8.waluna.mobile.domain.model.NameStyleDto
import dev.kyl8.waluna.mobile.domain.model.NameplateDto
import dev.kyl8.waluna.mobile.domain.model.ProfileEffectDto
import dev.kyl8.waluna.mobile.domain.model.ProfileThemeDto
import dev.kyl8.waluna.mobile.domain.model.UserProfile
import dev.kyl8.waluna.mobile.ui.components.LocalProfileCosmeticsSettings
import dev.kyl8.waluna.mobile.ui.components.WalunaBottomSheet
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaSecondaryPill
import dev.kyl8.waluna.mobile.ui.components.walunaPressable

private const val MAX_CUSTOM_COSMETIC_BYTES = 8 * 1024 * 1024
private const val MAX_CUSTOM_EFFECT_BYTES = 12 * 1024 * 1024

@Composable
@OptIn(ExperimentalLayoutApi::class)
internal fun ProfileDecorationsSheet(
    profile: UserProfile,
    items: List<CosmeticPackItemDto>,
    busy: Boolean,
    feedback: String?,
    onEquipDecoration: (packId: String, itemId: String) -> Unit,
    onUploadCustomDecoration: (bytes: ByteArray, mimeType: String) -> Unit,
    onUnequipDecoration: () -> Unit,
    onEquipNameplate: (packId: String, itemId: String) -> Unit,
    onUploadCustomNameplate: (bytes: ByteArray, mimeType: String) -> Unit,
    onUnequipNameplate: () -> Unit,
    onEquipProfileEffect: (packId: String, itemId: String) -> Unit,
    onUploadCustomProfileEffect: (bytes: ByteArray, mimeType: String) -> Unit,
    onUnequipProfileEffect: () -> Unit,
    onUpdateProfileTheme: (ProfileThemeDto?) -> Unit = {},
    onUpdateNameStyle: (NameStyleDto?) -> Unit = {},
    onDismiss: () -> Unit,
) {
    val cosmeticsEnabled = LocalProfileCosmeticsSettings.current.enableProfileCosmetics
    if (!cosmeticsEnabled) return

    val context = LocalContext.current
    var activeTab by remember { mutableStateOf("decoration") }
    var nameSubTab by remember { mutableStateOf("style") }
    var search by remember { mutableStateOf("") }
    var selectedCategory by remember { mutableStateOf("all") }
    var localError by remember { mutableStateOf<String?>(null) }
    var effectReplayKey by remember { mutableStateOf(0) }
    var draftTheme by remember(profile.id) { mutableStateOf(profile.profileTheme) }
    var draftNameStyle by remember(profile.id) { mutableStateOf(profile.nameStyle) }
    var draftIntensity by remember(profile.id) {
        mutableFloatStateOf((profile.profileTheme?.intensity ?: 0.85f).coerceIn(0.2f, 1.0f))
    }
    LaunchedEffect(profile.profileTheme) {
        draftTheme = profile.profileTheme
        draftIntensity = (profile.profileTheme?.intensity ?: 0.85f).coerceIn(0.2f, 1.0f)
    }
    LaunchedEffect(profile.nameStyle) {
        draftNameStyle = profile.nameStyle
    }

    val customPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        localError = null
        val mime = context.contentResolver.getType(uri) ?: "image/png"
        val bytes = runCatching { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull()
        if (bytes == null || bytes.isEmpty()) {
            localError = "Não foi possível ler o arquivo selecionado."
            return@rememberLauncherForActivityResult
        }
        val maxBytes = if (activeTab == "profile_effect") MAX_CUSTOM_EFFECT_BYTES else MAX_CUSTOM_COSMETIC_BYTES
        if (bytes.size > maxBytes) {
            localError = "Arquivo excede o limite de ${maxBytes / (1024 * 1024)} MB."
            return@rememberLauncherForActivityResult
        }
        when (activeTab) {
            "nameplate" -> onUploadCustomNameplate(bytes, mime)
            "profile_effect" -> onUploadCustomProfileEffect(bytes, mime)
            else -> onUploadCustomDecoration(bytes, mime)
        }
    }

    val tabItems = remember(items, activeTab) {
        items.filter { item ->
            val t = when (item.type.trim().lowercase()) {
                "nameplate" -> "nameplate"
                "profile_effect", "profile-effect", "effect" -> "profile_effect"
                else -> "decoration"
            }
            t == activeTab
        }
    }
    val categories = remember(tabItems) {
        listOf("all") + tabItems.mapNotNull { it.category.trim().takeIf(String::isNotBlank) }.distinct().sorted()
    }
    val filtered = remember(tabItems, search, selectedCategory) {
        val q = search.trim().lowercase()
        tabItems.filter { item ->
            (selectedCategory == "all" || item.category == selectedCategory) &&
                (q.isBlank() ||
                    item.name.lowercase().contains(q) ||
                    item.category.lowercase().contains(q))
        }
    }
    val currentDec = profile.avatarDecoration
    val currentNp = profile.nameplate
    val currentEffect = profile.profileEffect

    WalunaBottomSheet(onDismiss = onDismiss) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 6.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "Cosméticos do perfil",
                    color = WalunaColors.Text,
                    style = WalunaTypography.Title,
                    modifier = Modifier.weight(1f),
                )
                if (activeTab != "theme") {
                    WalunaSecondaryPill(
                        label = "Enviar",
                        icon = WalunaIcon.UPLOAD,
                        enabled = !busy,
                        onClick = { customPicker.launch(if (activeTab == "nameplate") "*/*" else "image/*") },
                    )
                }
            }

            // Segmented tabs: Moldura | Nome | Efeito | Tema
            Row(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(Color.White.copy(alpha = 0.04f))
                    .padding(4.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                listOf(
                    "decoration" to "Moldura",
                    "nameplate" to "Nome",
                    "profile_effect" to "Efeito",
                    "theme" to "Tema",
                ).forEach { (id, label) ->
                    val selected = activeTab == id
                    Box(
                        Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(9.dp))
                            .background(if (selected) WalunaColors.Text else Color.Transparent)
                            .walunaPressable(pressedScale = .97f) {
                                activeTab = id
                                selectedCategory = "all"
                                search = ""
                            }
                            .padding(vertical = 8.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            label,
                            color = if (selected) WalunaColors.Background else WalunaColors.TextSecondary,
                            style = WalunaTypography.Meta,
                        )
                    }
                }
            }

            // Live combined preview (Profile Theme + Profile Effect + Nameplate + Avatar Decoration)
            ThemedProfileCard(
                theme = draftTheme,
                cornerRadius = 16.dp,
                modifier = Modifier.fillMaxWidth(),
            ) { themeVisuals ->
                ProfileNameplateSurface(
                    nameplate = currentNp,
                    shape = RoundedCornerShape(14.dp),
                    fallbackBackground = if (themeVisuals.isThemed) Color.Transparent else Color.White.copy(alpha = 0.03f),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        ProfileAvatarView(
                            name = profile.name,
                            avatar = profile.avatar,
                            accentColor = profile.accentColor,
                            size = 56.dp,
                            cosmetics = profile.cosmetics,
                            decoration = currentDec,
                        )
                        Column(Modifier.weight(1f)) {
                            StyledUsername(
                                name = profile.name,
                                nameStyle = draftNameStyle,
                                style = WalunaTypography.Title,
                                maxLines = 1,
                                alwaysAnimate = true,
                            )
                            Text(
                                when (activeTab) {
                                    "nameplate" -> currentNp?.name ?: "Sem efeito de nome"
                                    "profile_effect" -> currentEffect?.name ?: "Sem efeito de perfil"
                                    "theme" -> {
                                        val activeTheme = draftTheme
                                        if (activeTheme?.enabled == true) {
                                            ANDROID_PROFILE_THEME_PRESETS.firstOrNull { it.id == activeTheme.presetId }?.label
                                                ?: "${activeTheme.primaryColor} · ${activeTheme.accentColor}"
                                        } else {
                                            "Padrão Escuro"
                                        }
                                    }
                                    else -> currentDec?.name ?: "Sem moldura"
                                },
                                color = WalunaColors.TextSecondary,
                                style = WalunaTypography.Micro,
                            )
                        }
                        if (activeTab == "profile_effect" && currentEffect != null) {
                            WalunaSecondaryPill(
                                label = "Rever",
                                icon = WalunaIcon.REFRESH,
                                onClick = { effectReplayKey += 1 },
                            )
                        }
                    }
                }
                if (currentEffect != null) {
                    ProfileEffectOverlay(
                        effect = currentEffect,
                        active = true,
                        alwaysAnimate = true,
                        replayKey = effectReplayKey,
                        modifier = Modifier.matchParentSize(),
                    )
                }
            }

            localError?.let { Text(it, color = WalunaColors.Red, style = WalunaTypography.Micro) }
            feedback?.let { Text(it, color = WalunaColors.TextSecondary, style = WalunaTypography.Micro) }

            // Search bar & categories (hidden on Theme tab and Name Style sub-tab)
            if (activeTab != "theme" && !(activeTab == "nameplate" && nameSubTab == "style")) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(Color.White.copy(alpha = 0.05f))
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    WalunaGlyph(WalunaIcon.SEARCH, Modifier.size(15.dp), WalunaColors.TextFaint)
                    BasicTextField(
                        value = search,
                        onValueChange = { search = it },
                        singleLine = true,
                        cursorBrush = SolidColor(WalunaColors.Text),
                        textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 13.sp),
                        decorationBox = { inner ->
                            if (search.isEmpty()) {
                                Text(
                                    when (activeTab) {
                                        "nameplate" -> "Buscar efeitos de nome..."
                                        "profile_effect" -> "Buscar efeitos..."
                                        else -> "Buscar molduras..."
                                    },
                                    color = WalunaColors.TextFaint,
                                    style = WalunaTypography.Meta,
                                )
                            }
                            inner()
                        },
                        modifier = Modifier.weight(1f),
                    )
                }

                if (categories.size > 2) {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp), contentPadding = PaddingValues(vertical = 2.dp)) {
                        items(categories) { cat ->
                            val active = selectedCategory == cat
                            Box(
                                Modifier
                                    .clip(RoundedCornerShape(WalunaShapes.Pill))
                                    .background(if (active) WalunaColors.Text else Color.White.copy(alpha = 0.05f))
                                    .walunaPressable(pressedScale = .96f) { selectedCategory = cat }
                                    .padding(horizontal = 12.dp, vertical = 6.dp),
                            ) {
                                Text(
                                    if (cat == "all") "Todos" else cat.replaceFirstChar { it.uppercase() },
                                    color = if (active) WalunaColors.Background else WalunaColors.TextSecondary,
                                    style = WalunaTypography.Micro,
                                )
                            }
                        }
                    }
                }
            }

            if (activeTab == "theme") {
                val activeTheme = draftTheme
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        WalunaSecondaryPill(
                            label = "Inverter cores",
                            icon = WalunaIcon.SHUFFLE,
                            enabled = !busy && activeTheme?.enabled == true,
                            onClick = {
                                val current = draftTheme ?: return@WalunaSecondaryPill
                                val swapped = current.copy(
                                    primaryColor = current.accentColor,
                                    accentColor = current.primaryColor,
                                    presetId = null,
                                )
                                draftTheme = swapped
                                onUpdateProfileTheme(swapped)
                            },
                        )
                        WalunaSecondaryPill(
                            label = "Redefinir",
                            icon = WalunaIcon.REFRESH,
                            enabled = !busy && activeTheme?.enabled == true,
                            onClick = {
                                draftTheme = null
                                onUpdateProfileTheme(null)
                            },
                        )
                    }

                    if (activeTheme?.enabled == true) {
                        Column(
                            Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .background(Color.White.copy(alpha = 0.04f))
                                .padding(horizontal = 14.dp, vertical = 10.dp),
                        ) {
                            Row(
                                Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text("Intensidade", color = WalunaColors.TextSecondary, style = WalunaTypography.Micro)
                                Text("${(draftIntensity * 100).toInt()}%", color = WalunaColors.Text, style = WalunaTypography.Micro)
                            }
                            Slider(
                                value = draftIntensity,
                                onValueChange = { next ->
                                    draftIntensity = next
                                    draftTheme = activeTheme.copy(intensity = next)
                                },
                                onValueChangeFinished = {
                                    val committed = (draftTheme ?: activeTheme).copy(intensity = draftIntensity)
                                    draftTheme = committed
                                    onUpdateProfileTheme(committed)
                                },
                                valueRange = 0.2f..1.0f,
                                colors = SliderDefaults.colors(
                                    thumbColor = WalunaColors.Text,
                                    activeTrackColor = WalunaColors.Text,
                                    inactiveTrackColor = Color.White.copy(alpha = 0.14f),
                                ),
                            )
                        }
                    }

                    FlowRow(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        ANDROID_PROFILE_THEME_PRESETS.forEach { preset ->
                            val isSelected = if (!preset.enabled) {
                                activeTheme == null || !activeTheme.enabled
                            } else {
                                activeTheme?.enabled == true &&
                                    (activeTheme.presetId == preset.id ||
                                        (activeTheme.primaryColor.equals(preset.primaryColor, ignoreCase = true) &&
                                            activeTheme.accentColor.equals(preset.accentColor, ignoreCase = true)))
                            }
                            val pCol = Color(android.graphics.Color.parseColor(preset.primaryColor))
                            val aCol = Color(android.graphics.Color.parseColor(preset.accentColor))
                            Box(
                                Modifier
                                    .width(156.dp)
                                    .clip(RoundedCornerShape(14.dp))
                                    .background(if (isSelected) Color.White.copy(alpha = 0.09f) else Color.White.copy(alpha = 0.03f))
                                    .then(
                                        if (isSelected) Modifier.border(1.dp, Color.White.copy(alpha = 0.30f), RoundedCornerShape(14.dp))
                                        else Modifier,
                                    )
                                    .walunaPressable(enabled = !busy, pressedScale = .97f) {
                                        if (!preset.enabled) {
                                            draftTheme = null
                                            onUpdateProfileTheme(null)
                                        } else {
                                            val next = ProfileThemeDto(
                                                enabled = true,
                                                primaryColor = preset.primaryColor,
                                                accentColor = preset.accentColor,
                                                intensity = draftIntensity.coerceIn(0.2f, 1.0f),
                                                presetId = preset.id,
                                            )
                                            draftTheme = next
                                            onUpdateProfileTheme(next)
                                        }
                                    }
                                    .padding(10.dp),
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                ) {
                                    Box(
                                        Modifier
                                            .size(28.dp)
                                            .clip(CircleShape)
                                            .background(Brush.verticalGradient(listOf(pCol, aCol)))
                                            .border(1.dp, Color.White.copy(alpha = 0.2f), CircleShape),
                                    )
                                    Text(
                                        preset.label,
                                        color = WalunaColors.Text,
                                        style = WalunaTypography.Micro,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f),
                                    )
                                    if (isSelected) {
                                        WalunaGlyph(WalunaIcon.CHECK, Modifier.size(13.dp), WalunaColors.Text)
                                    }
                                }
                            }
                        }
                    }
                }
            } else if (activeTab == "decoration") {
                FlowRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    DecorationOptionTile(
                        label = "Nenhuma",
                        selected = currentDec == null,
                        enabled = !busy,
                        onClick = onUnequipDecoration,
                    ) {
                        Box(
                            Modifier
                                .size(52.dp)
                                .clip(CircleShape)
                                .background(Color.White.copy(alpha = 0.05f)),
                            contentAlignment = Alignment.Center,
                        ) {
                            WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(18.dp), WalunaColors.TextFaint)
                        }
                    }

                    filtered.forEach { item ->
                        val isSelected = currentDec?.isCustom != true &&
                            currentDec?.packId == item.packId &&
                            currentDec.id == item.id
                        val preview = remember(item) {
                            AvatarDecorationDto(
                                id = item.id,
                                name = item.name,
                                packId = item.packId,
                                url = item.url,
                                staticUrl = item.staticUrl,
                                scale = item.scale,
                                animated = item.animated,
                                isCustom = false,
                            )
                        }
                        DecorationOptionTile(
                            label = item.name,
                            selected = isSelected,
                            enabled = !busy,
                            onClick = { onEquipDecoration(item.packId, item.id) },
                        ) {
                            ProfileAvatarView(
                                name = profile.name,
                                avatar = profile.avatar,
                                accentColor = profile.accentColor,
                                size = 52.dp,
                                decoration = preview,
                            )
                        }
                    }
                }
            } else if (activeTab == "profile_effect") {
                FlowRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    DecorationOptionTile(
                        label = "Nenhum",
                        selected = currentEffect == null,
                        enabled = !busy,
                        onClick = onUnequipProfileEffect,
                    ) {
                        Box(
                            Modifier
                                .size(56.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(Color.White.copy(alpha = 0.05f)),
                            contentAlignment = Alignment.Center,
                        ) {
                            WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(18.dp), WalunaColors.TextFaint)
                        }
                    }

                    filtered.forEach { item ->
                        val isSelected = currentEffect?.isCustom != true &&
                            currentEffect?.packId == item.packId &&
                            currentEffect.id == item.id
                        val previewEffect = remember(item) {
                            ProfileEffectDto(
                                id = item.id,
                                name = item.name,
                                packId = item.packId,
                                staticUrl = item.staticUrl ?: item.url,
                                reducedMotionUrl = item.reducedMotionUrl ?: item.staticUrl ?: item.url,
                                layers = item.layers,
                                animated = item.animated,
                                isCustom = false,
                            )
                        }
                        DecorationOptionTile(
                            label = item.name,
                            selected = isSelected,
                            enabled = !busy,
                            onClick = { onEquipProfileEffect(item.packId, item.id) },
                        ) {
                            Box(
                                Modifier
                                    .size(width = 64.dp, height = 76.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(Color(0xFF141418)),
                            ) {
                                ProfileEffectOverlay(
                                    effect = previewEffect,
                                    active = false,
                                    modifier = Modifier.matchParentSize(),
                                )
                            }
                        }
                    }
                }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    // Sub-selector inside Nome: Estilo do nick | Fundo (Nameplate)
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(Color.White.copy(alpha = 0.04f))
                            .padding(3.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        listOf("style" to "Estilo do nick", "plate" to "Fundo").forEach { (id, label) ->
                            val selected = nameSubTab == id
                            Box(
                                Modifier
                                    .weight(1f)
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(if (selected) Color.White.copy(alpha = 0.14f) else Color.Transparent)
                                    .walunaPressable(pressedScale = .97f) { nameSubTab = id }
                                    .padding(vertical = 7.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    label,
                                    color = if (selected) WalunaColors.Text else WalunaColors.TextSecondary,
                                    style = WalunaTypography.Micro,
                                )
                            }
                        }
                    }

                    if (nameSubTab == "style") {
                        Row(
                            Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            WalunaSecondaryPill(
                                label = "Surpreenda-me",
                                icon = WalunaIcon.SHUFFLE,
                                enabled = !busy,
                                modifier = Modifier.weight(1f),
                                onClick = {
                                    val next = generateSurpriseAndroidNameStyle()
                                    draftNameStyle = next
                                    onUpdateNameStyle(next)
                                },
                            )
                            WalunaSecondaryPill(
                                label = "Redefinir",
                                icon = WalunaIcon.REFRESH,
                                enabled = !busy && draftNameStyle != null,
                                onClick = {
                                    draftNameStyle = null
                                    onUpdateNameStyle(null)
                                },
                            )
                        }

                        FlowRow(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            ANDROID_NAME_STYLE_PRESETS.forEach { preset ->
                                val isSelected = if (preset.dto == null) {
                                    draftNameStyle == null
                                } else {
                                    draftNameStyle?.presetId == preset.id
                                }
                                Column(
                                    Modifier
                                        .width(156.dp)
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(if (isSelected) Color.White.copy(alpha = 0.12f) else Color.White.copy(alpha = 0.035f))
                                        .then(
                                            if (isSelected) Modifier.border(1.dp, Color.White.copy(alpha = 0.28f), RoundedCornerShape(12.dp))
                                            else Modifier,
                                        )
                                        .walunaPressable(enabled = !busy, pressedScale = .97f) {
                                            draftNameStyle = preset.dto
                                            onUpdateNameStyle(preset.dto)
                                        }
                                        .padding(horizontal = 10.dp, vertical = 9.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(3.dp),
                                ) {
                                    StyledUsername(
                                        name = profile.name.take(12),
                                        nameStyle = preset.dto,
                                        style = WalunaTypography.CardTitle,
                                        maxLines = 1,
                                        alwaysAnimate = false,
                                    )
                                    Text(
                                        preset.label,
                                        color = WalunaColors.TextFaint,
                                        style = WalunaTypography.Micro,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                        }

                        Text("Fontes (Discord & Lain)", color = WalunaColors.TextSecondary, style = WalunaTypography.Micro)
                        FlowRow(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            ANDROID_NAME_FONTS.forEach { fontOpt ->
                                val isSelected = (draftNameStyle?.font ?: "default") == fontOpt.id
                                val fontFamily = rememberNameFontFamily(fontOpt.id)
                                Column(
                                    Modifier
                                        .width(102.dp)
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(if (isSelected) Color.White.copy(alpha = 0.12f) else Color.White.copy(alpha = 0.035f))
                                        .walunaPressable(enabled = !busy, pressedScale = .97f) {
                                            val base = draftNameStyle ?: NameStyleDto(
                                                effect = "solid",
                                                colors = listOf("#ffffff"),
                                                font = fontOpt.id,
                                            )
                                            val next = base.copy(font = fontOpt.id, presetId = null)
                                            draftNameStyle = next
                                            onUpdateNameStyle(next)
                                        }
                                        .padding(horizontal = 8.dp, vertical = 8.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                ) {
                                    Text(
                                        profile.name.take(10),
                                        color = WalunaColors.Text,
                                        style = WalunaTypography.CardTitle.copy(fontFamily = fontFamily),
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                    Text(
                                        fontOpt.label,
                                        color = WalunaColors.TextFaint,
                                        style = WalunaTypography.Micro,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                        }
                    } else {
                    // None nameplate row
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(if (currentNp == null) Color.White.copy(alpha = 0.09f) else Color.White.copy(alpha = 0.03f))
                            .walunaPressable(enabled = !busy, pressedScale = .98f, onClick = onUnequipNameplate)
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(16.dp), WalunaColors.TextFaint)
                        Text("Nenhum", color = WalunaColors.Text, style = WalunaTypography.Meta, modifier = Modifier.weight(1f))
                        if (currentNp == null) {
                            WalunaGlyph(WalunaIcon.CHECK, Modifier.size(14.dp), WalunaColors.Text)
                        }
                    }

                    filtered.forEach { item ->
                        val isSelected = currentNp?.isCustom != true &&
                            currentNp?.packId == item.packId &&
                            currentNp.id == item.id
                        val previewNp = remember(item) {
                            NameplateDto(
                                id = item.id,
                                name = item.name,
                                packId = item.packId,
                                url = item.url,
                                staticUrl = item.staticUrl,
                                paletteColor = item.paletteColor,
                                animated = item.animated,
                                isCustom = false,
                                isVideo = item.isVideo || item.url.lowercase().endsWith(".webm"),
                            )
                        }
                        ProfileNameplateSurface(
                            nameplate = previewNp,
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .then(
                                    if (isSelected) Modifier.border(1.dp, Color.White.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
                                    else Modifier,
                                )
                                .walunaPressable(enabled = !busy, pressedScale = .98f) {
                                    onEquipNameplate(item.packId, item.id)
                                },
                        ) {
                            Row(
                                Modifier
                                    .fillMaxWidth()
                                    .padding(horizontal = 12.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                ProfileAvatarView(
                                    name = profile.name,
                                    avatar = profile.avatar,
                                    accentColor = profile.accentColor,
                                    size = 34.dp,
                                    decoration = currentDec,
                                )
                                Text(
                                    item.name,
                                    color = WalunaColors.Text,
                                    style = WalunaTypography.CardTitle,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f),
                                )
                                if (isSelected) {
                                    Box(
                                        Modifier
                                            .size(20.dp)
                                            .clip(CircleShape)
                                            .background(WalunaColors.Text),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        WalunaGlyph(WalunaIcon.CHECK, Modifier.size(11.dp), WalunaColors.Background)
                                    }
                                }
                            }
                        }
                    }
                    }
                }
            }

            if (activeTab != "theme" && !(activeTab == "nameplate" && nameSubTab == "style") && tabItems.isEmpty()) {
                Text(
                    "Instale o plugin Avatar Decorations no Marketplace ou toque em Enviar para usar um arquivo próprio.",
                    color = WalunaColors.TextFaint,
                    style = WalunaTypography.Micro,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                )
            }

            Spacer(Modifier.height(10.dp))
        }
    }
}

@Composable
private fun DecorationOptionTile(
    label: String,
    selected: Boolean,
    enabled: Boolean,
    onClick: () -> Unit,
    preview: @Composable () -> Unit,
) {
    Box(
        Modifier
            .width(102.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(if (selected) Color.White.copy(alpha = 0.09f) else Color.White.copy(alpha = 0.03f))
            .then(
                if (selected) Modifier.border(1.dp, Color.White.copy(alpha = 0.25f), RoundedCornerShape(14.dp))
                else Modifier,
            )
            .walunaPressable(enabled = enabled, pressedScale = .96f, onClick = onClick)
            .padding(horizontal = 8.dp, vertical = 12.dp),
    ) {
        Column(
            Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(Modifier.padding(top = 4.dp), contentAlignment = Alignment.Center) {
                preview()
            }
            Text(
                label,
                color = WalunaColors.Text,
                style = WalunaTypography.Micro,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center,
            )
        }
        if (selected) {
            Box(
                Modifier
                    .align(Alignment.TopEnd)
                    .size(18.dp)
                    .clip(CircleShape)
                    .background(WalunaColors.Text),
                contentAlignment = Alignment.Center,
            ) {
                WalunaGlyph(WalunaIcon.CHECK, Modifier.size(10.dp), WalunaColors.Background)
            }
        }
    }
}
