package dev.kyl8.waluna.mobile.ui.profiles

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.ProfileAvatarGroup
import dev.kyl8.waluna.mobile.domain.model.ProfilesResponse
import dev.kyl8.waluna.mobile.domain.model.UserProfile
import dev.kyl8.waluna.mobile.ui.components.WalunaBottomSheet
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaPrimaryPill
import dev.kyl8.waluna.mobile.ui.components.WalunaSecondaryPill
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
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
    val screenProgress = remember { Animatable(0f) }
    LaunchedEffect(Unit) {
        screenProgress.animateTo(1f, tween(380, easing = ProfileEase))
    }
    val needsScroll = response.data.size > 4
    Column(
        Modifier
            .fillMaxSize()
            .background(WalunaColors.Background)
            .statusBarsPadding()
            .navigationBarsPadding()
            .then(if (needsScroll) Modifier.verticalScroll(rememberScrollState()) else Modifier)
            .padding(horizontal = 20.dp, vertical = 32.dp)
            .graphicsLayer {
                alpha = screenProgress.value
                val scale = .988f + .012f * screenProgress.value
                scaleX = scale
                scaleY = scale
            },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(
            if (response.isFirstEntry) "Crie seu perfil" else "Quem está assistindo?",
            color = WalunaColors.Text,
            style = WalunaTypography.Display,
        )
        Text(
            if (response.isFirstEntry) "Escolha um nome e avatar para começar" else "Selecione seu perfil para continuar",
            color = WalunaColors.TextFaint,
            style = WalunaTypography.Body,
            modifier = Modifier.padding(top = 8.dp),
        )
        FlowRow(
            Modifier.fillMaxWidth().padding(top = 34.dp),
            horizontalArrangement = Arrangement.spacedBy(26.dp, Alignment.CenterHorizontally),
            verticalArrangement = Arrangement.spacedBy(26.dp),
        ) {
            response.data.forEachIndexed { index, profile ->
                AnimatedProfileChoice(profile, index, profile.id == response.activeProfileId) { onSelect(profile.id) }
            }
            AnimatedAddChoice(response.data.size) { creating = true }
        }
    }
    if (creating) CreateProfileSheet(
        canCancel = response.data.isNotEmpty(),
        avatarGroups = avatarGroups,
        onCancel = { creating = false },
        onCreate = { name, avatar, accent -> creating = false; onCreate(name, avatar, accent) },
    )
}

@Composable
private fun AnimatedProfileChoice(profile: UserProfile, index: Int, active: Boolean, onClick: () -> Unit) {
    val visuals = rememberProfileThemeVisuals(profile.profileTheme)
    if (visuals.isThemed) {
        ThemedProfileCard(
            theme = profile.profileTheme,
            cornerRadius = 20.dp,
            modifier = Modifier
                .width(148.dp)
                .walunaPressable(pressedScale = .95f, onClick = onClick),
        ) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 14.dp, vertical = 16.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                ProfileAvatarView(
                    profile.name,
                    profile.avatar,
                    profile.accentColor,
                    96.dp,
                    selected = active,
                    cosmetics = profile.cosmetics,
                    decoration = profile.avatarDecoration,
                )
                StyledUsername(
                    name = profile.name,
                    nameStyle = profile.nameStyle,
                    style = WalunaTypography.Section,
                    modifier = Modifier.padding(top = 12.dp),
                    maxLines = 1,
                )
            }
            if (profile.profileEffect != null) {
                ProfileEffectOverlay(
                    effect = profile.profileEffect,
                    active = true,
                    modifier = Modifier.matchParentSize(),
                )
            }
        }
    } else {
        Column(
            Modifier
                .width(132.dp)
                .walunaPressable(pressedScale = .95f, onClick = onClick),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            ProfileAvatarView(
                profile.name,
                profile.avatar,
                profile.accentColor,
                118.dp,
                selected = active,
                cosmetics = profile.cosmetics,
                decoration = profile.avatarDecoration,
            )
            StyledUsername(
                name = profile.name,
                nameStyle = profile.nameStyle,
                style = WalunaTypography.Section,
                modifier = Modifier.padding(top = 12.dp),
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun AnimatedAddChoice(index: Int, onClick: () -> Unit) {
    Column(
        Modifier
            .width(132.dp)
            .walunaPressable(pressedScale = .95f, onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            Modifier.size(118.dp).clip(CircleShape).background(WalunaColors.Surface),
            contentAlignment = Alignment.Center,
        ) {
            WalunaGlyph(WalunaIcon.PLUS, Modifier.size(28.dp), WalunaColors.TextMuted)
        }
        Text("Novo perfil", color = WalunaColors.TextMuted, style = WalunaTypography.Section, modifier = Modifier.padding(top = 12.dp))
    }
}

@Composable
fun ProfileWelcomeScreen(profile: UserProfile, onComplete: () -> Unit) {
    val content = remember { Animatable(0f) }
    val avatar = remember { Animatable(.92f) }
    LaunchedEffect(profile.id) {
        launch { content.animateTo(1f, tween(380, easing = ProfileEase)) }
        delay(60)
        avatar.animateTo(1f, tween(460, easing = ProfileEase))
        delay(850)
        onComplete()
    }
    Column(
        Modifier
            .fillMaxSize()
            .background(WalunaColors.Background)
            .graphicsLayer {
                alpha = content.value
                translationY = (1f - content.value) * 10.dp.toPx()
            },
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        ProfileAvatarView(
            profile.name,
            profile.avatar,
            profile.accentColor,
            112.dp,
            Modifier
                .graphicsLayer {
                    scaleX = avatar.value
                    scaleY = avatar.value
                }
                .shadow(28.dp, CircleShape),
            selected = false,
            cosmetics = profile.cosmetics,
            decoration = profile.avatarDecoration,
        )
        Text("Bem-vindo(a), ${profile.name}", color = WalunaColors.Text, style = WalunaTypography.Title, modifier = Modifier.padding(top = 26.dp))
        CircularProgressIndicator(Modifier.padding(top = 22.dp).size(18.dp), color = WalunaColors.TextMuted, strokeWidth = 2.dp)
    }
}

@Composable
private fun CreateProfileSheet(
    canCancel: Boolean,
    avatarGroups: List<ProfileAvatarGroup>,
    onCancel: () -> Unit,
    onCreate: (String, String?, String?) -> Unit,
) {
    var name by remember { mutableStateOf("") }
    var selection by remember { mutableStateOf(ProfileAvatarSelection(null, null)) }
    WalunaBottomSheet(onDismiss = { if (canCancel) onCancel() }) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text("Criar perfil", color = WalunaColors.Text, style = WalunaTypography.Title)
            Text("Escolha um nome, cor e avatar", color = WalunaColors.TextMuted, style = WalunaTypography.Body)
            ProfileNameField(name) { if (it.length <= 32) name = it }
            WalunaColorPicker(
                value = selection.accentColor,
                onChange = { hex -> selection = selection.copy(accentColor = hex) },
            )
            ProfileAvatarPicker(avatarGroups, name, selection) { selection = it }
            Row(Modifier.fillMaxWidth().padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Spacer(Modifier.weight(1f))
                if (canCancel) WalunaSecondaryPill("Cancelar", onClick = onCancel)
                WalunaPrimaryPill(
                    label = "Criar",
                    enabled = name.isNotBlank(),
                    onClick = { onCreate(name.trim(), selection.avatar, selection.accentColor) },
                )
            }
        }
    }
}

@Composable
internal fun ProfileNameField(value: String, onChange: (String) -> Unit) {
    Column {
        Text("Nome", color = WalunaColors.TextMuted, style = WalunaTypography.Meta)
        BasicTextField(
            value = value,
            onValueChange = onChange,
            singleLine = true,
            cursorBrush = SolidColor(WalunaColors.Text),
            textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 15.sp),
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 6.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(Color.White.copy(alpha = 0.05f))
                .padding(horizontal = 14.dp, vertical = 13.dp),
            decorationBox = { field -> Box { if (value.isBlank()) Text("Nome do perfil", color = WalunaColors.TextFaint, style = WalunaTypography.Body); field() } },
        )
    }
}
