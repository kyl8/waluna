package dev.kyl8.waluna.mobile.ui.profiles

import androidx.compose.foundation.background
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.UserProfile
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import kotlinx.coroutines.delay
import org.koin.androidx.compose.koinViewModel

@Composable
fun ProfileManagementScreen(onBack: () -> Unit, viewModel: ProfileManagementViewModel = koinViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    var editing by remember { mutableStateOf<UserProfile?>(null) }
    var creating by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        Row(Modifier.fillMaxWidth().height(68.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(44.dp).walunaPressable(onClick = onBack), contentAlignment = Alignment.Center) { WalunaGlyph(WalunaIcon.BACK, Modifier.size(18.dp), WalunaColors.Text) }
            Text("Perfis", color = WalunaColors.Text, style = WalunaTypography.Title)
        }
        state.error?.let { Text(it, color = WalunaColors.Red, style = WalunaTypography.Meta, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp)) }
        when {
            state.loading -> ProfileGridSkeleton()
            state.response != null -> LazyVerticalGrid(
                columns = GridCells.Adaptive(138.dp),
                modifier = Modifier.weight(1f).fillMaxWidth(),
                contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 24.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(22.dp),
                verticalArrangement = Arrangement.spacedBy(24.dp),
            ) {
                item(span = { GridItemSpan(maxLineSpan) }) {
                    Column(Modifier.fillMaxWidth().padding(bottom = 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("Quem está assistindo?", color = WalunaColors.Text, style = WalunaTypography.Title)
                        Text("Escolha, edite ou crie um perfil", color = WalunaColors.TextFaint, style = WalunaTypography.Body, modifier = Modifier.padding(top = 6.dp))
                    }
                }
                itemsIndexed(state.response!!.data, key = { _, profile -> profile.id }) { index, profile ->
                    ManagedProfileChoice(
                        profile = profile,
                        active = profile.id == state.response!!.activeProfileId,
                        index = index,
                        enabled = !state.busy,
                        onActivate = { viewModel.activate(profile.id) },
                        onEdit = { editing = profile },
                    )
                }
                item {
                    AddManagedProfile(state.response!!.data.size) { creating = true }
                }
            }
            else -> Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                Text(
                    "Tentar novamente",
                    color = WalunaColors.Text,
                    style = WalunaTypography.CardTitle,
                    modifier = Modifier.walunaPressable(onClick = viewModel::load).padding(16.dp),
                )
            }
        }
    }
    if (creating) ProfileEditor(null, state.avatarGroups, { creating = false }, { name, avatar, accent -> creating = false; viewModel.create(name, avatar, accent) }, null)
    editing?.let { profile ->
        ProfileEditor(profile, state.avatarGroups, { editing = null }, { name, avatar, accent -> editing = null; viewModel.update(profile, name, avatar, accent) }, { editing = null; viewModel.delete(profile) })
    }
}

@Composable
private fun ProfileGridSkeleton() {
    Column(Modifier.fillMaxSize().padding(horizontal = 24.dp, vertical = 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        WalunaSkeleton(Modifier.width(190.dp).height(24.dp))
        Row(Modifier.fillMaxWidth().padding(top = 36.dp), horizontalArrangement = Arrangement.SpaceEvenly) {
            repeat(2) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    WalunaSkeleton(Modifier.size(108.dp).clip(CircleShape))
                    WalunaSkeleton(Modifier.padding(top = 14.dp).width(88.dp).height(16.dp))
                }
            }
        }
    }
}

private val ManageProfileEase = CubicBezierEasing(.16f, 1f, .3f, 1f)

@Composable
private fun ManagedProfileChoice(
    profile: UserProfile,
    active: Boolean,
    index: Int,
    enabled: Boolean,
    onActivate: () -> Unit,
    onEdit: () -> Unit,
) {
    val progress = remember { Animatable(0f) }
    LaunchedEffect(profile.id) {
        delay(index * 55L)
        progress.animateTo(1f, tween(430, easing = ManageProfileEase))
    }
    Column(
        Modifier.fillMaxWidth().alpha(progress.value).scale(.97f + .03f * progress.value),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(contentAlignment = Alignment.BottomEnd) {
            Box(Modifier.walunaPressable(enabled = enabled, pressedScale = .96f, onClick = onActivate)) {
                ProfileAvatarView(profile.name, profile.avatar, profile.accentColor, 108.dp, selected = active)
            }
            Box(
                Modifier.size(34.dp).background(WalunaColors.Background.copy(alpha = .96f), CircleShape)
                    .border(1.dp, WalunaColors.Border, CircleShape)
                    .walunaPressable(pressedScale = .92f, onClick = onEdit),
                contentAlignment = Alignment.Center,
            ) {
                Text("✎", color = WalunaColors.Text, fontSize = 17.sp)
            }
        }
        Text(profile.name, color = WalunaColors.Text, style = WalunaTypography.Section, maxLines = 1, modifier = Modifier.padding(top = 12.dp))
        Text(if (active) "Perfil ativo" else "Usar perfil", color = if (active) WalunaColors.Green else WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 5.dp))
    }
}

@Composable
private fun AddManagedProfile(index: Int, onClick: () -> Unit) {
    val progress = remember { Animatable(0f) }
    LaunchedEffect(Unit) {
        delay(index * 55L)
        progress.animateTo(1f, tween(430, easing = ManageProfileEase))
    }
    Column(
        Modifier.fillMaxWidth().alpha(progress.value).scale(.97f + .03f * progress.value)
            .walunaPressable(pressedScale = .96f, onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            Modifier.size(108.dp).background(WalunaColors.Surface, CircleShape)
                .border(1.dp, WalunaColors.Border, CircleShape),
            contentAlignment = Alignment.Center,
        ) { WalunaGlyph(WalunaIcon.PLUS, Modifier.size(26.dp), WalunaColors.TextMuted) }
        Text("Novo perfil", color = WalunaColors.TextMuted, style = WalunaTypography.Section, modifier = Modifier.padding(top = 12.dp))
        Text("Adicionar", color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 5.dp))
    }
}

@Composable
private fun ProfileEditor(profile: UserProfile?, avatarGroups: List<dev.kyl8.waluna.mobile.domain.model.ProfileAvatarGroup>, onDismiss: () -> Unit, onSave: (String, String?, String?) -> Unit, onDelete: (() -> Unit)?) {
    var name by remember(profile?.id) { mutableStateOf(profile?.name.orEmpty()) }
    var selection by remember(profile?.id) { mutableStateOf(ProfileAvatarSelection(profile?.avatar, profile?.accentColor)) }
    var customAvatar by remember(profile?.id) { mutableStateOf(profile?.avatar.orEmpty()) }
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(Modifier.fillMaxWidth(.86f).widthIn(max = 620.dp).heightIn(max = 500.dp).background(WalunaColors.SurfaceRaised, RoundedCornerShape(22.dp)).verticalScroll(rememberScrollState()).padding(22.dp)) {
            Text(if (profile == null) "Adicionar perfil" else "Editar perfil", color = WalunaColors.Text, style = WalunaTypography.Title)
            ProfileNameField(name) { if (it.length <= 32) name = it }
            ProfileAvatarPicker(avatarGroups, name, selection) { selection = it; customAvatar = it.avatar.orEmpty() }
            EditorField("Avatar personalizado", customAvatar) {
                customAvatar = it
                selection = selection.copy(avatar = it.trim().ifBlank { null })
            }
            Row(Modifier.fillMaxWidth().padding(top = 18.dp), horizontalArrangement = Arrangement.End) {
                onDelete?.let { Text("Excluir", color = WalunaColors.Red, style = WalunaTypography.CardTitle, modifier = Modifier.clickable(onClick = it).padding(12.dp)) }
                Text("Cancelar", color = WalunaColors.TextMuted, style = WalunaTypography.CardTitle, modifier = Modifier.clickable(onClick = onDismiss).padding(12.dp))
                Text("Salvar", color = WalunaColors.Background, style = WalunaTypography.CardTitle, modifier = Modifier.padding(start = 6.dp).background(WalunaColors.Text, RoundedCornerShape(12.dp)).clickable(enabled = name.isNotBlank()) { onSave(name.trim(), selection.avatar?.trim()?.ifBlank { null }, selection.accentColor) }.padding(horizontal = 18.dp, vertical = 12.dp))
            }
        }
    }
}

@Composable
private fun EditorField(label: String, value: String, onChange: (String) -> Unit) {
    Column(Modifier.padding(top = 14.dp)) {
        Text(label, color = WalunaColors.TextMuted, style = WalunaTypography.Meta)
        BasicTextField(value, onChange, singleLine = true, cursorBrush = SolidColor(WalunaColors.Text), textStyle = androidx.compose.ui.text.TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 14.sp), modifier = Modifier.fillMaxWidth().padding(top = 6.dp).background(WalunaColors.Background, RoundedCornerShape(13.dp)).padding(horizontal = 14.dp, vertical = 13.dp))
    }
}
