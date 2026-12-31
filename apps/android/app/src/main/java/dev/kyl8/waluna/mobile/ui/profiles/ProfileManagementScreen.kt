package dev.kyl8.waluna.mobile.ui.profiles

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.Animatable
import androidx.compose.ui.platform.LocalContext
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.AnilistSyncStatusDto
import dev.kyl8.waluna.mobile.domain.model.ApiKeyStatusDto
import dev.kyl8.waluna.mobile.domain.model.ProfileAvatarGroup
import dev.kyl8.waluna.mobile.domain.model.ProfileBannerGroupDto
import dev.kyl8.waluna.mobile.domain.model.ProfileBannerSearchItemDto
import dev.kyl8.waluna.mobile.domain.model.ProfileStatsDto
import dev.kyl8.waluna.mobile.domain.model.UserProfile
import dev.kyl8.waluna.mobile.ui.components.LocalDisablePersonalization
import dev.kyl8.waluna.mobile.ui.components.LocalProfileCosmeticsSettings
import dev.kyl8.waluna.mobile.ui.components.WalunaBottomSheet
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import dev.kyl8.waluna.mobile.ui.components.WalunaPrimaryPill
import dev.kyl8.waluna.mobile.ui.components.WalunaSecondaryPill
import dev.kyl8.waluna.mobile.ui.components.WalunaSkeleton
import dev.kyl8.waluna.mobile.ui.components.WalunaSubHeader
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import kotlinx.coroutines.delay
import org.koin.androidx.compose.koinViewModel
import java.util.Locale

private val ManageProfileEase = CubicBezierEasing(.16f, 1f, .3f, 1f)

@Composable
@OptIn(ExperimentalLayoutApi::class)
fun ProfileManagementScreen(onBack: () -> Unit, viewModel: ProfileManagementViewModel = koinViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val cosmeticsEnabled = LocalProfileCosmeticsSettings.current.enableProfileCosmetics
    var editing by remember { mutableStateOf<UserProfile?>(null) }
    var creating by remember { mutableStateOf(false) }
    var showSyncSheet by remember { mutableStateOf(false) }
    var showDecorationsSheet by remember { mutableStateOf(false) }

    LaunchedEffect(cosmeticsEnabled) {
        if (!cosmeticsEnabled) {
            showDecorationsSheet = false
        }
        viewModel.loadCosmeticPacks(cosmeticsEnabled)
    }

    Column(Modifier.fillMaxSize().background(WalunaColors.Background)) {
        WalunaSubHeader(
            title = "Perfil",
            onBack = onBack,
            trailing = {
                state.activeProfile?.let { profile ->
                    Row(
                        Modifier
                            .clip(RoundedCornerShape(WalunaShapes.Pill))
                            .background(Color.White.copy(alpha = 0.06f))
                            .walunaPressable(pressedScale = .95f) { showSyncSheet = true }
                            .padding(horizontal = 12.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        WalunaGlyph(WalunaIcon.SYNC, Modifier.size(13.dp), WalunaColors.TextSecondary)
                        Text("Sincronização", color = WalunaColors.TextSecondary, style = WalunaTypography.Meta)
                        if ((state.anilistSync?.pendingConflictCount ?: 0) > 0 || state.anilistSync?.lastStatus == "auth_expired") {
                            Box(Modifier.size(6.dp).clip(CircleShape).background(WalunaColors.Amber))
                        }
                    }
                    Spacer(Modifier.width(4.dp))
                    Box(
                        Modifier
                            .size(36.dp)
                            .clip(CircleShape)
                            .background(Color.White.copy(alpha = 0.06f))
                            .walunaPressable(pressedScale = .92f) { editing = profile },
                        contentAlignment = Alignment.Center,
                    ) {
                        WalunaGlyph(WalunaIcon.EDIT, Modifier.size(15.dp), WalunaColors.TextSecondary)
                    }
                }
            },
        )

        state.error?.let {
            Text(
                it,
                color = WalunaColors.Red,
                style = WalunaTypography.Meta,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
            )
        }

        when {
            state.loading -> ProfileGridSkeleton()
            state.response != null -> {
                val activeProfile = state.activeProfile
                LazyColumn(
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                    contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(18.dp),
                ) {
                    if (activeProfile != null) {
                        item(key = "active-hero") {
                            ActiveProfileBannerCard(
                                profile = activeProfile,
                                stats = state.activeStats,
                                sync = state.anilistSync,
                                onEdit = { editing = activeProfile },
                                onOpenSync = { showSyncSheet = true },
                                onOpenDecorations = if (cosmeticsEnabled) {
                                    { showDecorationsSheet = true }
                                } else null,
                            )
                        }
                        state.activeStats?.let { stats ->
                            item(key = "stats") {
                                ProfileStatsSection(stats)
                            }
                            if (stats.badges.isNotEmpty()) {
                                item(key = "badges") {
                                    ProfileBadgesSection(stats.badges)
                                }
                            }
                        }
                    }

                    item(key = "switch-profiles") {
                        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                            Text("Perfis", color = WalunaColors.Text, style = WalunaTypography.Section)
                            FlowRow(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterHorizontally),
                                verticalArrangement = Arrangement.spacedBy(18.dp),
                            ) {
                                state.response!!.data.forEachIndexed { index, profile ->
                                    ManagedProfileChoice(
                                        profile = profile,
                                        active = profile.id == state.response!!.activeProfileId,
                                        index = index,
                                        enabled = !state.busy,
                                        onActivate = { viewModel.activate(profile.id) },
                                        onEdit = { editing = profile },
                                    )
                                }
                                AddManagedProfile(state.response!!.data.size) { creating = true }
                            }
                        }
                    }

                    item { Spacer(Modifier.height(24.dp)) }
                }
            }
            else -> Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                WalunaSecondaryPill("Tentar novamente", onClick = viewModel::load)
            }
        }
    }

    if (creating) {
        ProfileEditorSheet(
            profile = null,
            avatarGroups = state.avatarGroups,
            bannerGroups = state.bannerGroups,
            syncingPacks = state.syncingPacks,
            uploadingMedia = state.uploadingMedia,
            onSyncPack = viewModel::syncProfilePack,
            onSearchBanners = viewModel::searchBannersOnline,
            onUploadMedia = null,
            onDismiss = { creating = false },
            onSave = { name, avatar, accent, _, _, pendingAvatar, pendingBanner, pendingAvatarFraming, pendingBannerFraming ->
                creating = false
                viewModel.create(
                    name = name,
                    avatar = avatar,
                    accentColor = accent,
                    pendingAvatarBytes = pendingAvatar,
                    pendingBannerBytes = pendingBanner,
                    pendingAvatarFraming = pendingAvatarFraming,
                    pendingBannerFraming = pendingBannerFraming,
                )
            },
            onDelete = null,
        )
    }

    editing?.let { profile ->
        ProfileEditorSheet(
            profile = profile,
            avatarGroups = state.avatarGroups,
            bannerGroups = state.bannerGroups,
            syncingPacks = state.syncingPacks,
            uploadingMedia = state.uploadingMedia,
            onSyncPack = viewModel::syncProfilePack,
            onSearchBanners = viewModel::searchBannersOnline,
            onUploadMedia = { kind, bytes, mime, onDone ->
                viewModel.uploadProfileMedia(profile.id, kind, bytes, mime) { updated ->
                    editing = updated
                    onDone(updated)
                }
            },
            onDismiss = { editing = null },
            onSave = { name, avatar, accent, bio, banner, _, _, _, _ ->
                editing = null
                viewModel.update(profile, name, avatar, accent, bio, banner)
            },
            onDelete = if ((state.response?.data?.size ?: 0) > 1) {
                { editing = null; viewModel.delete(profile) }
            } else null,
        )
    }

    if (showDecorationsSheet && cosmeticsEnabled) {
        state.activeProfile?.let { activeProfile ->
            ProfileDecorationsSheet(
                profile = activeProfile,
                items = state.cosmeticItems,
                busy = state.cosmeticsBusy,
                feedback = state.cosmeticsFeedback,
                onEquipDecoration = { packId, itemId ->
                    viewModel.equipPackDecoration(activeProfile.id, packId, itemId)
                },
                onUploadCustomDecoration = { bytes, mime ->
                    viewModel.uploadCustomDecoration(activeProfile.id, bytes, mime)
                },
                onUnequipDecoration = { viewModel.unequipDecoration(activeProfile.id) },
                onEquipNameplate = { packId, itemId ->
                    viewModel.equipPackNameplate(activeProfile.id, packId, itemId)
                },
                onUploadCustomNameplate = { bytes, mime ->
                    viewModel.uploadCustomNameplate(activeProfile.id, bytes, mime)
                },
                onUnequipNameplate = { viewModel.unequipNameplate(activeProfile.id) },
                onEquipProfileEffect = { packId, itemId ->
                    viewModel.equipPackProfileEffect(activeProfile.id, packId, itemId)
                },
                onUploadCustomProfileEffect = { bytes, mime ->
                    viewModel.uploadCustomProfileEffect(activeProfile.id, bytes, mime)
                },
                onUnequipProfileEffect = { viewModel.unequipProfileEffect(activeProfile.id) },
                onUpdateProfileTheme = { theme ->
                    viewModel.updateProfileTheme(activeProfile.id, theme)
                },
                onUpdateNameStyle = { style ->
                    viewModel.updateProfileNameStyle(activeProfile.id, style)
                },
                onDismiss = { showDecorationsSheet = false },
            )
        }
    }

    if (showSyncSheet) {
        AnilistSyncSheet(
            status = state.anilistSync,
            conflicts = state.anilistConflicts,
            busy = state.syncBusy,
            error = state.syncError,
            onDismiss = { showSyncSheet = false },
            onSaveConfig = viewModel::saveAnilistSync,
            onRunNow = viewModel::runAnilistSyncNow,
            onConnectToken = viewModel::connectAnilistToken,
            onDisconnectToken = viewModel::disconnectAnilistToken,
            onUnlink = viewModel::unlinkAnilistSync,
            onResolveConflicts = viewModel::resolveAnilistConflicts,
        )
    }
}

@Composable
private fun ActiveProfileBannerCard(
    profile: UserProfile,
    stats: ProfileStatsDto?,
    sync: AnilistSyncStatusDto?,
    onEdit: () -> Unit,
    onOpenSync: () -> Unit,
    onOpenDecorations: (() -> Unit)? = null,
) {
    ThemedProfileCard(
        theme = profile.profileTheme,
        cornerRadius = 20.dp,
        modifier = Modifier.fillMaxWidth(),
    ) { themeVisuals ->
        Column(Modifier.fillMaxWidth()) {
            Box(
                Modifier
                    .fillMaxWidth()
                    .height(112.dp)
                    .background(
                        if (themeVisuals.isThemed) {
                            Brush.verticalGradient(listOf(themeVisuals.primary, themeVisuals.surfaceTop))
                        } else {
                            Brush.linearGradient(
                                listOf(
                                    parseProfileAccent(profile.accentColor).copy(alpha = 0.25f),
                                    WalunaColors.SurfaceRaised,
                                    WalunaColors.Surface,
                                ),
                            )
                        },
                    ),
            ) {
                profile.banner?.takeIf(String::isNotBlank)?.let { bannerUrl ->
                    ProfileFramedImage(
                        rawUrl = bannerUrl,
                        contentDescription = null,
                        modifier = Modifier.fillMaxSize(),
                        proxyRemote = true,
                    )
                }
                Box(
                    Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                listOf(
                                    Color.Transparent,
                                    themeVisuals.surfaceTop.copy(alpha = 0.72f),
                                    themeVisuals.surfaceTop,
                                ),
                            ),
                        ),
                )
            }

            Column(Modifier.padding(start = 16.dp, end = 16.dp, bottom = 16.dp)) {
            ProfileNameplateSurface(
                nameplate = profile.nameplate,
                shape = RoundedCornerShape(14.dp),
                fallbackBackground = Color.Transparent,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(
                            horizontal = if (profile.nameplate != null) 10.dp else 0.dp,
                            vertical = if (profile.nameplate != null) 8.dp else 0.dp,
                        ),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    ProfileAvatarView(
                        name = profile.name,
                        avatar = profile.avatar,
                        accentColor = profile.accentColor,
                        size = 66.dp,
                        cosmetics = profile.cosmetics,
                        decoration = profile.avatarDecoration,
                    )
                    Column(Modifier.weight(1f)) {
                        StyledUsername(
                            name = profile.name,
                            nameStyle = profile.nameStyle,
                            style = WalunaTypography.Title,
                            maxLines = 1,
                        )
                        sync?.takeIf { it.linked && !it.anilistUsername.isNullOrBlank() }?.let { linked ->
                            Row(
                                Modifier
                                    .padding(top = 6.dp)
                                    .clip(RoundedCornerShape(WalunaShapes.Pill))
                                    .background(Color.White.copy(alpha = 0.06f))
                                    .walunaPressable(pressedScale = .96f, onClick = onOpenSync)
                                    .padding(horizontal = 10.dp, vertical = 5.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                WalunaGlyph(WalunaIcon.ANILIST, Modifier.size(13.dp), WalunaColors.Text)
                                Text(
                                    linked.anilistUsername.orEmpty(),
                                    color = WalunaColors.Text,
                                    style = WalunaTypography.Micro,
                                )
                                val dir = directionSymbol(linked.syncDirection)
                                if (dir.isNotBlank()) {
                                    Text(
                                        dir,
                                        color = WalunaColors.TextFaint,
                                        style = WalunaTypography.Micro,
                                    )
                                }
                                if (linked.pendingConflictCount > 0) {
                                    Text("· ${linked.pendingConflictCount} conflitos", color = WalunaColors.Amber, style = WalunaTypography.Micro)
                                }
                            }
                        }
                    }
                }
            }

            profile.bio?.takeIf(String::isNotBlank)?.let { bio ->
                Text(bio, color = WalunaColors.TextMuted, style = WalunaTypography.Body, modifier = Modifier.padding(top = 12.dp))
            }

            Row(
                Modifier.fillMaxWidth().padding(top = 14.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                WalunaSecondaryPill("Editar perfil", icon = WalunaIcon.EDIT, modifier = Modifier.weight(1f), onClick = onEdit)
                if (onOpenDecorations != null) {
                    WalunaSecondaryPill("Cosméticos", icon = WalunaIcon.SPARKLES, modifier = Modifier.weight(1f), onClick = onOpenDecorations)
                } else {
                    WalunaSecondaryPill("Sincronização", icon = WalunaIcon.SYNC, modifier = Modifier.weight(1f), onClick = onOpenSync)
                }
            }
            }
        }
        ProfileEffectOverlay(
            effect = profile.profileEffect,
            active = true,
            alwaysAnimate = true,
            modifier = Modifier.matchParentSize(),
        )
    }
}

@Composable
private fun ProfileStatsSection(stats: ProfileStatsDto) {
    val hours = stats.totalWatchMinutes / 60
    val topGenres = remember(stats.topGenres) {
        stats.topGenres
            .filterNot { it.genre.equals("Animation", true) || it.genre.equals("Animação", true) }
            .take(5)
    }
    val maxGenreCount = topGenres.maxOfOrNull { it.count }?.coerceAtLeast(1) ?: 1

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            StatCard("Animes", stats.totalAnimeCount.toString(), Modifier.weight(1f))
            StatCard("Episódios", stats.episodesWatched.toString(), Modifier.weight(1f))
            StatCard("Horas", "${hours}h", Modifier.weight(1f))
            StatCard("Sequência", "${stats.currentStreakDays}d", Modifier.weight(1f))
        }
        ProfileActivityHeatmapCard(stats)
        if (topGenres.isNotEmpty()) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(18.dp))
                    .background(WalunaColors.Surface)
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text("Gêneros mais assistidos", color = WalunaColors.Text, style = WalunaTypography.Section)
                topGenres.forEach { item ->
                    val fraction = (item.count.toFloat() / maxGenreCount.toFloat()).coerceIn(0.06f, 1f)
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                translateProfileGenre(item.genre),
                                color = WalunaColors.TextSecondary,
                                style = WalunaTypography.Meta,
                                modifier = Modifier.weight(1f),
                            )
                            Text(
                                item.count.toString(),
                                color = WalunaColors.TextFaint,
                                style = WalunaTypography.Micro,
                            )
                        }
                        Box(
                            Modifier
                                .fillMaxWidth()
                                .height(5.dp)
                                .clip(RoundedCornerShape(WalunaShapes.Pill))
                                .background(Color.White.copy(alpha = 0.06f)),
                        ) {
                            Box(
                                Modifier
                                    .fillMaxWidth(fraction)
                                    .height(5.dp)
                                    .clip(RoundedCornerShape(WalunaShapes.Pill))
                                    .background(WalunaColors.Accent.copy(alpha = 0.85f)),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ProfileActivityHeatmapCard(stats: ProfileStatsDto) {
    val recentDays = remember(stats.heatmap) {
        stats.heatmap.takeLast(112) // 16 weeks (7 x 16)
    }
    val weeks = remember(recentDays) { recentDays.chunked(7) }
    val activeDays = remember(recentDays) { recentDays.count { it.count > 0 } }
    val totalRecentEps = remember(recentDays) { recentDays.sumOf { it.count } }
    val maxCount = remember(recentDays) { (recentDays.maxOfOrNull { it.count } ?: 1).coerceAtLeast(1) }

    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(WalunaColors.Surface)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Atividade", color = WalunaColors.Text, style = WalunaTypography.Section)
                Text(
                    "$totalRecentEps episódios · $activeDays dias ativos",
                    color = WalunaColors.TextFaint,
                    style = WalunaTypography.Micro,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
            Column(horizontalAlignment = Alignment.End) {
                Text(
                    if (stats.longestStreakDays > 0) "Recorde ${stats.longestStreakDays}d" else "Sem sequência",
                    color = WalunaColors.TextSecondary,
                    style = WalunaTypography.Micro,
                )
                if (stats.meanScore > 0.0) {
                    Text(
                        "Nota ${String.format(Locale.ROOT, "%.1f", stats.meanScore)}",
                        color = WalunaColors.TextFaint,
                        style = WalunaTypography.Micro,
                        modifier = Modifier.padding(top = 2.dp),
                    )
                }
            }
        }

        if (weeks.isNotEmpty()) {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterHorizontally),
            ) {
                weeks.forEach { week ->
                    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        week.forEach { day ->
                            val alpha = when {
                                day.count <= 0 -> 0.06f
                                day.count.toFloat() / maxCount.toFloat() <= 0.25f -> 0.28f
                                day.count.toFloat() / maxCount.toFloat() <= 0.5f -> 0.52f
                                day.count.toFloat() / maxCount.toFloat() <= 0.75f -> 0.76f
                                else -> 1f
                            }
                            Box(
                                Modifier
                                    .size(13.dp)
                                    .clip(RoundedCornerShape(3.dp))
                                    .background(
                                        if (day.count > 0) {
                                            WalunaColors.Accent.copy(alpha = alpha)
                                        } else {
                                            Color.White.copy(alpha = 0.06f)
                                        },
                                    ),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StatCard(label: String, value: String, modifier: Modifier = Modifier) {
    Column(
        modifier
            .clip(RoundedCornerShape(14.dp))
            .background(WalunaColors.Surface)
            .padding(vertical = 12.dp, horizontal = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(value, color = WalunaColors.Text, style = WalunaTypography.Section)
        Text(label, color = WalunaColors.TextFaint, style = WalunaTypography.Micro, modifier = Modifier.padding(top = 3.dp))
    }
}

@Composable
private fun ProfileBadgesSection(badges: List<dev.kyl8.waluna.mobile.domain.model.ProfileBadgeDto>) {
    var showAll by remember(badges.size) { mutableStateOf(false) }
    val unlocked = remember(badges) { badges.filter { it.unlocked } }
    val ordered = remember(badges) { badges.sortedWith(compareByDescending<dev.kyl8.waluna.mobile.domain.model.ProfileBadgeDto> { it.unlocked }.thenByDescending { it.progress }) }
    val visible = if (showAll) ordered else ordered.take(4)
    val totalRatio = if (badges.isNotEmpty()) (unlocked.size.toFloat() / badges.size.toFloat()).coerceIn(0f, 1f) else 0f

    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(WalunaColors.Surface)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Conquistas", color = WalunaColors.Text, style = WalunaTypography.Section, modifier = Modifier.weight(1f))
            Text("${unlocked.size} / ${badges.size}", color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
        }
        Box(
            Modifier
                .fillMaxWidth()
                .height(4.dp)
                .clip(RoundedCornerShape(WalunaShapes.Pill))
                .background(Color.White.copy(alpha = 0.06f)),
        ) {
            Box(
                Modifier
                    .fillMaxWidth(totalRatio)
                    .height(4.dp)
                    .clip(RoundedCornerShape(WalunaShapes.Pill))
                    .background(WalunaColors.Accent),
            )
        }
        visible.forEach { badge ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(Color.White.copy(alpha = if (badge.unlocked) 0.045f else 0.02f))
                    .padding(12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Box(
                    Modifier
                        .size(36.dp)
                        .clip(CircleShape)
                        .background(if (badge.unlocked) Color.White.copy(alpha = 0.12f) else Color.White.copy(alpha = 0.04f)),
                    contentAlignment = Alignment.Center,
                ) {
                    WalunaGlyph(
                        if (badge.unlocked) WalunaIcon.CHECK else WalunaIcon.SPARKLES,
                        Modifier.size(15.dp),
                        if (badge.unlocked) WalunaColors.Text else WalunaColors.TextFaint,
                    )
                }
                Column(Modifier.weight(1f)) {
                    Text(
                        badge.name,
                        color = if (badge.unlocked) WalunaColors.Text else WalunaColors.TextMuted,
                        style = WalunaTypography.CardTitle,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        badge.description,
                        color = WalunaColors.TextFaint,
                        style = WalunaTypography.Micro,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(top = 2.dp),
                    )
                }
                if (!badge.unlocked && badge.target > 0) {
                    Text(
                        "${badge.progress}/${badge.target}",
                        color = WalunaColors.TextFaint,
                        style = WalunaTypography.Micro,
                    )
                }
            }
        }
        if (ordered.size > 4) {
            Box(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(Color.White.copy(alpha = 0.04f))
                    .walunaPressable(pressedScale = .98f) { showAll = !showAll }
                    .padding(vertical = 9.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    if (showAll) "Mostrar menos" else "Ver todas (${ordered.size})",
                    color = WalunaColors.TextSecondary,
                    style = WalunaTypography.Meta,
                )
            }
        }
    }
}

private fun translateProfileGenre(raw: String): String = when (raw.trim().lowercase()) {
    "action" -> "Ação"
    "adventure" -> "Aventura"
    "comedy" -> "Comédia"
    "drama" -> "Drama"
    "fantasy" -> "Fantasia"
    "horror" -> "Terror"
    "mystery" -> "Mistério"
    "psychological" -> "Psicológico"
    "romance" -> "Romance"
    "sci-fi", "science fiction" -> "Ficção científica"
    "slice of life" -> "Cotidiano"
    "sports" -> "Esportes"
    "supernatural" -> "Sobrenatural"
    "thriller" -> "Suspense"
    else -> raw.trim()
}

@Composable
private fun ProfileGridSkeleton() {
    Column(Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        WalunaSkeleton(Modifier.fillMaxWidth().height(210.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            repeat(4) { WalunaSkeleton(Modifier.weight(1f).height(64.dp)) }
        }
    }
}

@Composable
private fun ManagedProfileChoice(
    profile: UserProfile,
    active: Boolean,
    index: Int,
    enabled: Boolean,
    onActivate: () -> Unit,
    onEdit: () -> Unit,
) {
    Column(
        Modifier.width(104.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(contentAlignment = Alignment.BottomEnd) {
            Box(Modifier.walunaPressable(enabled = enabled, pressedScale = .95f, onClick = onActivate)) {
                ProfileAvatarView(
                    profile.name,
                    profile.avatar,
                    profile.accentColor,
                    84.dp,
                    selected = active,
                    cosmetics = profile.cosmetics,
                    decoration = profile.avatarDecoration,
                )
            }
            Box(
                Modifier
                    .size(28.dp)
                    .clip(CircleShape)
                    .background(WalunaColors.SurfaceRaised)
                    .walunaPressable(pressedScale = .9f, onClick = onEdit),
                contentAlignment = Alignment.Center,
            ) {
                WalunaGlyph(WalunaIcon.EDIT, Modifier.size(12.dp), WalunaColors.Text)
            }
        }
        Text(profile.name, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 8.dp))
        Text(
            if (active) "Ativo" else "Trocar",
            color = if (active) WalunaColors.Green else WalunaColors.TextFaint,
            style = WalunaTypography.Micro,
            modifier = Modifier.padding(top = 2.dp),
        )
    }
}

@Composable
private fun AddManagedProfile(index: Int, onClick: () -> Unit) {
    Column(
        Modifier
            .width(104.dp)
            .walunaPressable(pressedScale = .95f, onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            Modifier.size(84.dp).clip(CircleShape).background(WalunaColors.Surface),
            contentAlignment = Alignment.Center,
        ) {
            WalunaGlyph(WalunaIcon.PLUS, Modifier.size(24.dp), WalunaColors.TextMuted)
        }
        Text("Novo perfil", color = WalunaColors.TextMuted, style = WalunaTypography.CardTitle, modifier = Modifier.padding(top = 8.dp))
        Text("Adicionar", color = WalunaColors.TextFaint, style = WalunaTypography.Micro, modifier = Modifier.padding(top = 2.dp))
    }
}

private const val MAX_LOCAL_MEDIA_BYTES = 15 * 1024 * 1024

@Composable
private fun ProfileEditorSheet(
    profile: UserProfile?,
    avatarGroups: List<ProfileAvatarGroup>,
    bannerGroups: List<ProfileBannerGroupDto>,
    syncingPacks: Boolean,
    uploadingMedia: Boolean,
    onSyncPack: (String?) -> Unit,
    onSearchBanners: suspend (String) -> Pair<ApiKeyStatusDto, List<ProfileBannerSearchItemDto>>,
    onUploadMedia: ((kind: String, bytes: ByteArray, mimeType: String, onDone: (UserProfile) -> Unit) -> Unit)?,
    onDismiss: () -> Unit,
    onSave: (
        name: String,
        avatar: String?,
        accent: String?,
        bio: String?,
        banner: String?,
        pendingAvatar: Pair<ByteArray, String>?,
        pendingBanner: Pair<ByteArray, String>?,
        pendingAvatarFraming: ProfileMediaFraming?,
        pendingBannerFraming: ProfileMediaFraming?,
    ) -> Unit,
    onDelete: (() -> Unit)?,
) {
    val context = LocalContext.current
    var name by remember(profile?.id) { mutableStateOf(profile?.name.orEmpty()) }
    var bio by remember(profile?.id) { mutableStateOf(profile?.bio.orEmpty()) }
    var selection by remember(profile?.id) { mutableStateOf(ProfileAvatarSelection(profile?.avatar, profile?.accentColor)) }
    var customAvatar by remember(profile?.id) { mutableStateOf(profile?.avatar.orEmpty()) }
    var selectedBanner by remember(profile?.id) { mutableStateOf(profile?.banner) }
    var pendingAvatar by remember(profile?.id) { mutableStateOf<Pair<ByteArray, String>?>(null) }
    var pendingBanner by remember(profile?.id) { mutableStateOf<Pair<ByteArray, String>?>(null) }
    var pendingAvatarFraming by remember(profile?.id) { mutableStateOf<ProfileMediaFraming?>(null) }
    var pendingBannerFraming by remember(profile?.id) { mutableStateOf<ProfileMediaFraming?>(null) }
    var editorKind by remember(profile?.id) { mutableStateOf<ProfileImageEditorKind?>(null) }
    var mediaHint by remember(profile?.id) { mutableStateOf<String?>(null) }
    var mediaError by remember(profile?.id) { mutableStateOf<String?>(null) }

    fun handlePickedUri(kind: String, uri: android.net.Uri?) {
        if (uri == null) return
        mediaError = null
        mediaHint = null
        val mime = context.contentResolver.getType(uri)?.takeIf { it.startsWith("image/") } ?: "image/png"
        val bytes = runCatching {
            context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
        }.getOrNull()
        if (bytes == null || bytes.isEmpty()) {
            mediaError = "Não foi possível ler o arquivo selecionado."
            return
        }
        if (bytes.size > MAX_LOCAL_MEDIA_BYTES) {
            mediaError = "Imagem ou GIF muito grande (limite de 15 MB)."
            return
        }
        if (onUploadMedia != null) {
            onUploadMedia(kind, bytes, mime) { updated ->
                if (kind == "banner") {
                    selectedBanner = updated.banner
                    mediaHint = "Banner enviado! Ajuste o enquadramento abaixo."
                    editorKind = ProfileImageEditorKind.BANNER
                } else {
                    selection = selection.copy(avatar = updated.avatar)
                    customAvatar = updated.avatar.orEmpty()
                    mediaHint = "Foto enviada! Ajuste o enquadramento abaixo."
                    editorKind = ProfileImageEditorKind.AVATAR
                }
            }
        } else {
            if (kind == "banner") {
                pendingBanner = bytes to mime
                pendingBannerFraming = ProfileMediaFraming.Default
                mediaHint = "Banner selecionado da galeria (ajuste e toque em Salvar)."
                editorKind = ProfileImageEditorKind.BANNER
            } else {
                pendingAvatar = bytes to mime
                pendingAvatarFraming = ProfileMediaFraming.Default
                mediaHint = "Foto selecionada da galeria (ajuste e toque em Salvar)."
                editorKind = ProfileImageEditorKind.AVATAR
            }
        }
    }

    val avatarGalleryLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.GetContent(),
    ) { uri -> handlePickedUri("avatar", uri) }

    val bannerGalleryLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.GetContent(),
    ) { uri -> handlePickedUri("banner", uri) }

    val canEditAvatar = pendingAvatar != null ||
        (!selection.avatar.isNullOrBlank() && !selection.avatar!!.startsWith("waluna://avatar/"))
    val canEditBanner = pendingBanner != null || !selectedBanner.isNullOrBlank()

    WalunaBottomSheet(onDismiss = onDismiss) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text(if (profile == null) "Novo perfil" else "Editar perfil", color = WalunaColors.Text, style = WalunaTypography.Title)
            mediaError?.let { err ->
                Text(err, color = WalunaColors.Red, style = WalunaTypography.Micro)
            }
            mediaHint?.let { hint ->
                Text(hint, color = WalunaColors.Green, style = WalunaTypography.Micro)
            }
            ProfileNameField(name) { if (it.length <= 32) name = it }
            EditorField("Bio", bio) { if (it.length <= 140) bio = it }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Cor de destaque", color = WalunaColors.TextMuted, style = WalunaTypography.Meta)
                WalunaColorPicker(
                    value = selection.accentColor,
                    onChange = { hex -> selection = selection.copy(accentColor = hex) },
                )
            }
            ProfileAvatarPicker(
                groups = avatarGroups,
                profileName = name,
                selected = selection,
                syncingPack = syncingPacks,
                onSyncPack = { onSyncPack("cr_avatars") },
            ) { selection = it; customAvatar = it.avatar.orEmpty(); pendingAvatar = null; pendingAvatarFraming = null }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                WalunaSecondaryPill(
                    label = if (uploadingMedia) "Enviando..." else "Galeria / GIF",
                    enabled = !uploadingMedia,
                    modifier = Modifier.weight(1f),
                    onClick = { avatarGalleryLauncher.launch("image/*") },
                )
                WalunaSecondaryPill(
                    label = "Ajustar foto",
                    icon = WalunaIcon.EDIT,
                    enabled = canEditAvatar && !uploadingMedia,
                    modifier = Modifier.weight(1f),
                    onClick = { editorKind = ProfileImageEditorKind.AVATAR },
                )
            }
            ProfileBannerPicker(
                groups = bannerGroups,
                selectedBanner = selectedBanner,
                syncingPack = syncingPacks,
                onSyncPack = { onSyncPack("cr_banners") },
                onSearchOnline = onSearchBanners,
                onSelect = { selectedBanner = it; pendingBanner = null; pendingBannerFraming = null },
            )
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                WalunaSecondaryPill(
                    label = if (uploadingMedia) "Enviando..." else "Galeria / GIF",
                    enabled = !uploadingMedia,
                    modifier = Modifier.weight(1f),
                    onClick = { bannerGalleryLauncher.launch("image/*") },
                )
                WalunaSecondaryPill(
                    label = "Ajustar banner",
                    icon = WalunaIcon.EDIT,
                    enabled = canEditBanner && !uploadingMedia,
                    modifier = Modifier.weight(1f),
                    onClick = { editorKind = ProfileImageEditorKind.BANNER },
                )
            }
            EditorField("URL do avatar", customAvatar) {
                customAvatar = it
                selection = selection.copy(avatar = it.trim().ifBlank { null })
            }
            Row(Modifier.fillMaxWidth().padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                onDelete?.let { WalunaSecondaryPill("Excluir", tint = WalunaColors.Red, onClick = it) }
                Spacer(Modifier.weight(1f))
                WalunaSecondaryPill("Cancelar", onClick = onDismiss)
                WalunaPrimaryPill(
                    label = "Salvar",
                    enabled = name.isNotBlank() && !uploadingMedia,
                    onClick = {
                        onSave(
                            name.trim(),
                            selection.avatar?.trim()?.ifBlank { null },
                            selection.accentColor,
                            bio.trim().ifBlank { null },
                            selectedBanner?.trim()?.ifBlank { null },
                            pendingAvatar,
                            pendingBanner,
                            pendingAvatarFraming,
                            pendingBannerFraming,
                        )
                    },
                )
            }
        }
    }

    editorKind?.let { kind ->
        val isAvatar = kind == ProfileImageEditorKind.AVATAR
        ProfileImageEditorDialog(
            kind = kind,
            rawUrl = if (isAvatar) selection.avatar else selectedBanner,
            localBytes = if (isAvatar) pendingAvatar?.first else pendingBanner?.first,
            initialFraming = if (isAvatar) pendingAvatarFraming else pendingBannerFraming,
            onDismiss = { editorKind = null },
            onApply = { nextFraming ->
                if (isAvatar) {
                    if (pendingAvatar != null) {
                        pendingAvatarFraming = nextFraming
                    } else {
                        val currentUrl = selection.avatar.orEmpty()
                        val updated = serializeProfileMediaFraming(currentUrl, nextFraming)
                        selection = selection.copy(avatar = updated.ifBlank { null })
                        customAvatar = updated
                    }
                    mediaHint = "Enquadramento da foto aplicado! Toque em Salvar."
                } else {
                    if (pendingBanner != null) {
                        pendingBannerFraming = nextFraming
                    } else {
                        val currentUrl = selectedBanner.orEmpty()
                        val updated = serializeProfileMediaFraming(currentUrl, nextFraming)
                        selectedBanner = updated.ifBlank { null }
                    }
                    mediaHint = "Enquadramento do banner aplicado! Toque em Salvar."
                }
                editorKind = null
            },
        )
    }
}

@Composable
private fun EditorField(label: String, value: String, onChange: (String) -> Unit) {
    Column {
        Text(label, color = WalunaColors.TextMuted, style = WalunaTypography.Meta)
        BasicTextField(
            value = value,
            onValueChange = onChange,
            singleLine = true,
            cursorBrush = SolidColor(WalunaColors.Text),
            textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 14.sp),
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 6.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(Color.White.copy(alpha = 0.05f))
                .padding(horizontal = 14.dp, vertical = 12.dp),
        )
    }
}
