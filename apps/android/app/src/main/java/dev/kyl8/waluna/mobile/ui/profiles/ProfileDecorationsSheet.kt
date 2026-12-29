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
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
import dev.kyl8.waluna.mobile.domain.model.NameplateDto
import dev.kyl8.waluna.mobile.domain.model.UserProfile
import dev.kyl8.waluna.mobile.ui.components.LocalProfileCosmeticsSettings
import dev.kyl8.waluna.mobile.ui.components.WalunaBottomSheet
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaSecondaryPill
import dev.kyl8.waluna.mobile.ui.components.walunaPressable

private const val MAX_CUSTOM_COSMETIC_BYTES = 8 * 1024 * 1024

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
    onDismiss: () -> Unit,
) {
    val cosmeticsEnabled = LocalProfileCosmeticsSettings.current.enableProfileCosmetics
    if (!cosmeticsEnabled) return

    val context = LocalContext.current
    var activeTab by remember { mutableStateOf("decoration") }
    var search by remember { mutableStateOf("") }
    var selectedCategory by remember { mutableStateOf("all") }
    var localError by remember { mutableStateOf<String?>(null) }

    val customPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        localError = null
        val mime = context.contentResolver.getType(uri) ?: "image/png"
        val bytes = runCatching { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull()
        if (bytes == null || bytes.isEmpty()) {
            localError = "Não foi possível ler o arquivo selecionado."
            return@rememberLauncherForActivityResult
        }
        if (bytes.size > MAX_CUSTOM_COSMETIC_BYTES) {
            localError = "Arquivo excede o limite de 8 MB."
            return@rememberLauncherForActivityResult
        }
        if (activeTab == "nameplate") {
            onUploadCustomNameplate(bytes, mime)
        } else {
            onUploadCustomDecoration(bytes, mime)
        }
    }

    val tabItems = remember(items, activeTab) {
        items.filter { item ->
            val t = if (item.type.equals("nameplate", ignoreCase = true)) "nameplate" else "decoration"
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
                WalunaSecondaryPill(
                    label = "Enviar",
                    icon = WalunaIcon.UPLOAD,
                    enabled = !busy,
                    onClick = { customPicker.launch(if (activeTab == "nameplate") "*/*" else "image/*") },
                )
            }

            // Segmented tabs: Decoração | Nameplate
            Row(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(Color.White.copy(alpha = 0.04f))
                    .padding(4.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                listOf("decoration" to "Decoração", "nameplate" to "Nameplate").forEach { (id, label) ->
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

            // Live combined preview (Nameplate + Avatar Decoration)
            ProfileNameplateSurface(
                nameplate = currentNp,
                shape = RoundedCornerShape(16.dp),
                fallbackBackground = Color.White.copy(alpha = 0.03f),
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
                        Text(profile.name, color = WalunaColors.Text, style = WalunaTypography.Title, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(
                            if (activeTab == "nameplate") currentNp?.name ?: "Sem nameplate"
                            else currentDec?.name ?: "Sem decoração",
                            color = WalunaColors.TextSecondary,
                            style = WalunaTypography.Micro,
                        )
                    }
                }
            }

            localError?.let { Text(it, color = WalunaColors.Red, style = WalunaTypography.Micro) }
            feedback?.let { Text(it, color = WalunaColors.TextSecondary, style = WalunaTypography.Micro) }

            // Search bar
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
                                if (activeTab == "nameplate") "Buscar nameplates..." else "Buscar decorações...",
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

            if (activeTab == "decoration") {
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
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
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

            if (tabItems.isEmpty()) {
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
