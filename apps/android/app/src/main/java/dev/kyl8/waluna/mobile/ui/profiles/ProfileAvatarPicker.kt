package dev.kyl8.waluna.mobile.ui.profiles

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.ProfileAvatarGroup
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaSecondaryPill

internal data class ProfileAvatarSelection(val avatar: String?, val accentColor: String?)

@Composable
internal fun ProfileAvatarPicker(
    groups: List<ProfileAvatarGroup>,
    profileName: String,
    selected: ProfileAvatarSelection,
    syncingPack: Boolean = false,
    onSyncPack: (() -> Unit)? = null,
    onSelect: (ProfileAvatarSelection) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    val totalAvatars = remember(groups) { groups.sumOf { it.avatars.size } }
    Column(Modifier.fillMaxWidth().padding(top = 12.dp)) {
        Text("Avatar", color = WalunaColors.TextMuted, style = WalunaTypography.Meta)
        Row(
            Modifier.fillMaxWidth().padding(top = 8.dp)
                .background(WalunaColors.Surface, RoundedCornerShape(16.dp))
                .clickable { open = true }.padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            ProfileAvatarView(profileName.ifBlank { "Novo perfil" }, selected.avatar, selected.accentColor, 58.dp)
            Column(Modifier.weight(1f).padding(horizontal = 14.dp)) {
                Text("Escolher avatar", color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                Text(
                    if (totalAvatars > 0) "$totalAvatars opções disponíveis" else "Instale CR Avatars no Marketplace ou sincronize",
                    color = WalunaColors.TextFaint,
                    style = WalunaTypography.Micro,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
            WalunaGlyph(WalunaIcon.CHEVRON_RIGHT, Modifier.size(17.dp), WalunaColors.TextMuted)
        }
    }
    if (open) AvatarPickerDialog(groups, profileName, selected, syncingPack, onSyncPack, { open = false }) {
        onSelect(it)
        open = false
    }
}

@Composable
private fun AvatarPickerDialog(
    groups: List<ProfileAvatarGroup>,
    profileName: String,
    current: ProfileAvatarSelection,
    syncingPack: Boolean,
    onSyncPack: (() -> Unit)?,
    onDismiss: () -> Unit,
    onApply: (ProfileAvatarSelection) -> Unit,
) {
    var selection by remember(current) { mutableStateOf(current) }
    var search by remember { mutableStateOf("") }
    val filtered = remember(groups, search) {
        val term = search.trim().lowercase()
        if (term.isBlank()) groups else groups.mapNotNull { group ->
            val matchesTitle = group.title.lowercase().contains(term)
            val avatars = if (matchesTitle) group.avatars else group.avatars.filter { it.name.lowercase().contains(term) }
            group.copy(avatars = avatars).takeIf { avatars.isNotEmpty() }
        }
    }
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        Column(
            Modifier.fillMaxSize().background(WalunaColors.Background)
                .statusBarsPadding().navigationBarsPadding(),
        ) {
            Row(
                Modifier.fillMaxWidth().height(72.dp).padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                ProfileAvatarView(profileName.ifBlank { "Novo perfil" }, selection.avatar, selection.accentColor, 42.dp, selected = true)
                Text(profileName.ifBlank { "Novo perfil" }, color = WalunaColors.Text, style = WalunaTypography.CardTitle, modifier = Modifier.padding(start = 11.dp))
                Spacer(Modifier.weight(1f))
                Text("Cancelar", color = WalunaColors.TextMuted, style = WalunaTypography.CardTitle, modifier = Modifier.clickable(onClick = onDismiss).padding(12.dp))
                Text("Selecionar", color = WalunaColors.Background, style = WalunaTypography.CardTitle, modifier = Modifier.background(WalunaColors.Text, RoundedCornerShape(12.dp)).clickable { onApply(selection) }.padding(horizontal = 16.dp, vertical = 11.dp))
            }
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                BasicTextField(
                    value = search,
                    onValueChange = { search = it },
                    singleLine = true,
                    cursorBrush = SolidColor(WalunaColors.Text),
                    textStyle = androidx.compose.ui.text.TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 14.sp),
                    modifier = Modifier.weight(1f)
                        .background(WalunaColors.SurfaceRaised, RoundedCornerShape(14.dp)).padding(horizontal = 14.dp, vertical = 12.dp),
                    decorationBox = { field -> Box { if (search.isBlank()) Text("Buscar anime ou avatar...", color = WalunaColors.TextFaint, style = WalunaTypography.Body); field() } },
                )
                if (onSyncPack != null) {
                    WalunaSecondaryPill(
                        label = if (syncingPack) "Baixando..." else "Sincronizar",
                        enabled = !syncingPack,
                        onClick = onSyncPack,
                    )
                }
            }
            LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(top = 16.dp, bottom = 36.dp),
                verticalArrangement = Arrangement.spacedBy(24.dp),
            ) {
                if (filtered.isEmpty()) item { Text("Nenhum avatar encontrado.", color = WalunaColors.TextMuted, style = WalunaTypography.Body, modifier = Modifier.padding(24.dp)) }
                items(filtered, key = { "${it.sourcePlugin}:${it.title}" }) { group ->
                    Column {
                        Text(group.title, color = WalunaColors.Text, style = WalunaTypography.Section, modifier = Modifier.padding(horizontal = 18.dp, vertical = 4.dp))
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 18.dp, vertical = 10.dp),
                            horizontalArrangement = Arrangement.spacedBy(18.dp),
                        ) {
                            items(group.avatars, key = { it.id }) { avatar ->
                                val resolvedId = if (avatar.id.startsWith("/") || avatar.id.startsWith("http")) {
                                    avatar.id
                                } else {
                                    "/plugins/${group.sourcePlugin ?: "cr_avatars"}/${avatar.id.trimStart('/')}"
                                }
                                val isSelected = selection.avatar == resolvedId || selection.avatar == avatar.id
                                AnimatedVisibility(
                                    visible = true,
                                    enter = fadeIn() + scaleIn(initialScale = .94f),
                                    exit = fadeOut() + scaleOut(targetScale = .94f),
                                ) {
                                    Box(Modifier.clickable { selection = ProfileAvatarSelection(resolvedId, avatar.accent) }.padding(3.dp)) {
                                        ProfileAvatarView(avatar.name, resolvedId, avatar.accent, 86.dp, selected = isSelected)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
