package dev.kyl8.waluna.mobile.ui.profiles

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.ProfileAvatarGroup
import dev.kyl8.waluna.mobile.domain.model.ProfilesResponse
import dev.kyl8.waluna.mobile.domain.model.UserProfile
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private val ProfileEase = CubicBezierEasing(.16f, 1f, .3f, 1f)

@Composable
@OptIn(ExperimentalLayoutApi::class)
fun ProfilesScreen(
    response: ProfilesResponse,
    avatarGroups: List<ProfileAvatarGroup>,
    onSelect: (String) -> Unit,
    onCreate: (String, String?, String?) -> Unit,
) {
    var creating by remember { mutableStateOf(response.data.isEmpty()) }
    val screenAlpha = remember { Animatable(0f) }
    val screenScale = remember { Animatable(.992f) }
    LaunchedEffect(Unit) {
        launch { screenAlpha.animateTo(1f, tween(420, easing = ProfileEase)) }
        launch { screenScale.animateTo(1f, tween(420, easing = ProfileEase)) }
    }
    Column(
        Modifier.fillMaxSize().background(Color(0xFF111114)).statusBarsPadding().navigationBarsPadding()
            .verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 32.dp)
            .alpha(screenAlpha.value).scale(screenScale.value),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(if (response.isFirstEntry) "Crie seu perfil" else "Quem está assistindo?", color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 30.sp)
        Text(
            if (response.isFirstEntry) "Escolha um nome e avatar para começar" else "Selecione seu perfil para continuar",
            color = WalunaColors.TextFaint,
            style = WalunaTypography.Body,
            modifier = Modifier.padding(top = 8.dp),
        )
        FlowRow(
            Modifier.fillMaxWidth().padding(top = 34.dp),
            horizontalArrangement = Arrangement.spacedBy(30.dp, Alignment.CenterHorizontally),
            verticalArrangement = Arrangement.spacedBy(28.dp),
        ) {
            response.data.forEachIndexed { index, profile ->
                AnimatedProfileChoice(profile, index, profile.id == response.activeProfileId) { onSelect(profile.id) }
            }
            AnimatedAddChoice(response.data.size) { creating = true }
        }
    }
    if (creating) CreateProfileDialog(
        canCancel = response.data.isNotEmpty(),
        avatarGroups = avatarGroups,
        onCancel = { creating = false },
        onCreate = { name, avatar, accent -> creating = false; onCreate(name, avatar, accent) },
    )
}

@Composable
private fun AnimatedProfileChoice(profile: UserProfile, index: Int, active: Boolean, onClick: () -> Unit) {
    val progress = remember { Animatable(0f) }
    LaunchedEffect(Unit) { delay(index * 58L + 60L); progress.animateTo(1f, tween(480, easing = ProfileEase)) }
    Column(
        Modifier.width(140.dp).graphicsLayer {
            alpha = progress.value
            translationY = (1f - progress.value) * 18.dp.toPx()
            scaleX = .965f + progress.value * .035f
            scaleY = scaleX
        }.clickable(onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        ProfileAvatarView(profile.name, profile.avatar, profile.accentColor, 132.dp, selected = active)
        Text(profile.name, color = WalunaColors.Text, style = WalunaTypography.Section, modifier = Modifier.padding(top = 14.dp), maxLines = 1)
    }
}

@Composable
private fun AnimatedAddChoice(index: Int, onClick: () -> Unit) {
    val progress = remember { Animatable(0f) }
    LaunchedEffect(Unit) { delay(index * 58L + 60L); progress.animateTo(1f, tween(480, easing = ProfileEase)) }
    Column(
        Modifier.width(140.dp).graphicsLayer {
            alpha = progress.value
            translationY = (1f - progress.value) * 18.dp.toPx()
            scaleX = .965f + progress.value * .035f
            scaleY = scaleX
        }.clickable(onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            Modifier.size(132.dp).background(Color(0xCC09090B), CircleShape)
                .border(1.dp, WalunaColors.TextFaint, CircleShape),
            contentAlignment = Alignment.Center,
        ) { WalunaGlyph(WalunaIcon.PLUS, Modifier.size(30.dp), WalunaColors.TextMuted) }
        Text("Novo perfil", color = WalunaColors.TextMuted, style = WalunaTypography.Section, modifier = Modifier.padding(top = 14.dp))
        Text("Adicionar", color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 6.dp))
    }
}

@Composable
fun ProfileWelcomeScreen(profile: UserProfile, onComplete: () -> Unit) {
    val content = remember { Animatable(0f) }
    val avatar = remember { Animatable(.92f) }
    LaunchedEffect(profile.id) {
        launch { content.animateTo(1f, tween(420, easing = ProfileEase)) }
        delay(80)
        avatar.animateTo(1f, tween(520, easing = ProfileEase))
        delay(950)
        onComplete()
    }
    Column(
        Modifier.fillMaxSize().background(Color(0xFF08080A)).alpha(content.value)
            .graphicsLayer { translationY = (1f - content.value) * 10.dp.toPx() },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        ProfileAvatarView(
            profile.name,
            profile.avatar,
            profile.accentColor,
            112.dp,
            Modifier.scale(avatar.value).shadow(32.dp, CircleShape),
            selected = false,
        )
        Text("Bem-vindo(a), ${profile.name}", color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 25.sp, modifier = Modifier.padding(top = 30.dp))
        CircularProgressIndicator(Modifier.padding(top = 26.dp).size(20.dp), color = WalunaColors.TextMuted, strokeWidth = 2.dp)
    }
}

@Composable
private fun CreateProfileDialog(
    canCancel: Boolean,
    avatarGroups: List<ProfileAvatarGroup>,
    onCancel: () -> Unit,
    onCreate: (String, String?, String?) -> Unit,
) {
    var name by remember { mutableStateOf("") }
    var selection by remember { mutableStateOf(ProfileAvatarSelection(null, null)) }
    Dialog(onDismissRequest = { if (canCancel) onCancel() }, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(
            Modifier.fillMaxWidth(.86f).background(WalunaColors.SurfaceRaised, RoundedCornerShape(22.dp))
                .verticalScroll(rememberScrollState()).padding(22.dp),
        ) {
            Text("Criar perfil", color = WalunaColors.Text, style = WalunaTypography.Title)
            Text("Escolha um nome e um avatar", color = WalunaColors.TextMuted, style = WalunaTypography.Body, modifier = Modifier.padding(top = 7.dp))
            ProfileNameField(name) { if (it.length <= 32) name = it }
            ProfileAvatarPicker(avatarGroups, name, selection) { selection = it }
            Row(Modifier.fillMaxWidth().padding(top = 20.dp), horizontalArrangement = Arrangement.End) {
                if (canCancel) Text("Cancelar", color = WalunaColors.TextMuted, style = WalunaTypography.CardTitle, modifier = Modifier.clickable(onClick = onCancel).padding(12.dp))
                Text("Criar", color = if (name.isBlank()) WalunaColors.TextFaint else WalunaColors.Background, style = WalunaTypography.CardTitle, modifier = Modifier.padding(start = 6.dp).background(if (name.isBlank()) WalunaColors.SurfacePressed else WalunaColors.Text, RoundedCornerShape(12.dp)).clickable(enabled = name.isNotBlank()) { onCreate(name.trim(), selection.avatar, selection.accentColor) }.padding(horizontal = 20.dp, vertical = 12.dp))
            }
        }
    }
}

@Composable
internal fun ProfileNameField(value: String, onChange: (String) -> Unit) {
    Column(Modifier.padding(top = 18.dp)) {
        Text("Nome", color = WalunaColors.TextMuted, style = WalunaTypography.Meta)
        BasicTextField(
            value = value,
            onValueChange = onChange,
            singleLine = true,
            cursorBrush = SolidColor(WalunaColors.Text),
            textStyle = androidx.compose.ui.text.TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 15.sp),
            modifier = Modifier.fillMaxWidth().padding(top = 7.dp).background(WalunaColors.Background, RoundedCornerShape(14.dp)).padding(horizontal = 15.dp, vertical = 14.dp),
            decorationBox = { field -> Box { if (value.isBlank()) Text("Nome do perfil", color = WalunaColors.TextFaint, style = WalunaTypography.Body); field() } },
        )
    }
}
