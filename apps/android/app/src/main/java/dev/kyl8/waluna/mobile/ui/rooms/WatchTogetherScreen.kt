package dev.kyl8.waluna.mobile.ui.rooms

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.util.Base64
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.kyl8.waluna.mobile.R
import dev.kyl8.waluna.mobile.SourceAuthActivity
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.AnimeDto
import dev.kyl8.waluna.mobile.domain.model.RoomChatMessageDto
import dev.kyl8.waluna.mobile.domain.model.RoomGifCategoryDto
import dev.kyl8.waluna.mobile.domain.model.RoomGifItemDto
import dev.kyl8.waluna.mobile.domain.model.RoomMediaStateDto
import dev.kyl8.waluna.mobile.domain.model.RoomPeerDto
import dev.kyl8.waluna.mobile.domain.model.RoomPollStateDto
import dev.kyl8.waluna.mobile.domain.model.RoomProtocolSupport
import dev.kyl8.waluna.mobile.domain.model.RoomQueueItemDto
import dev.kyl8.waluna.mobile.domain.model.RoomRichTextParser
import dev.kyl8.waluna.mobile.domain.model.RoomSnapshotDto
import dev.kyl8.waluna.mobile.domain.model.RoomTextToken
import dev.kyl8.waluna.mobile.domain.model.StreamingSource
import dev.kyl8.waluna.mobile.ui.components.WalunaBottomSheet
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaIconButton
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import dev.kyl8.waluna.mobile.ui.components.WalunaPrimaryPill
import dev.kyl8.waluna.mobile.ui.components.WalunaSecondaryPill
import dev.kyl8.waluna.mobile.ui.components.WalunaSubHeader
import dev.kyl8.waluna.mobile.ui.components.WalunaSwitch
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import dev.kyl8.waluna.mobile.ui.profiles.ProfileAvatarView
import dev.kyl8.waluna.mobile.ui.profiles.ProfileNameplateSurface
import dev.kyl8.waluna.mobile.ui.sources.mobileAuthLaunch
import org.koin.androidx.compose.koinViewModel
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun WatchTogetherScreen(
    onBack: () -> Unit,
    onOpenAnime: (animeId: Int, episode: Double) -> Unit,
    viewModel: WatchTogetherViewModel = koinViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var showOptionsSheet by remember { mutableStateOf(false) }
    var showPollCreator by remember { mutableStateOf(false) }
    var showStickerSheet by remember { mutableStateOf(false) }
    var showQueueAddSheet by remember { mutableStateOf(false) }
    var activePeerForMod by remember { mutableStateOf<RoomPeerDto?>(null) }

    val authLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) {
        viewModel.refreshPendingSourceCheck()
    }

    LaunchedEffect(state.notice) {
        state.notice?.let { msg ->
            Toast.makeText(context, msg, Toast.LENGTH_SHORT).show()
            viewModel.clearFeedback()
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(WalunaColors.Background)
            .imePadding(),
    ) {
        val room = state.room
        WalunaSubHeader(
            title = "WatchTogether",
            onBack = onBack,
            subtitle = room?.let {
                val count = "${it.peers.size} online"
                if (it.locked) "$count · Trancada" else count
            },
            trailing = {
                if (room != null) {
                    WalunaIconButton(
                        icon = WalunaIcon.SHARE,
                        description = "Copiar convite",
                        onClick = { copyInviteUri(context, room.inviteUri) },
                        size = 40.dp,
                    )
                    WalunaIconButton(
                        icon = WalunaIcon.SETTINGS,
                        description = "Opções da sala",
                        onClick = { showOptionsSheet = true },
                        size = 40.dp,
                    )
                }
            },
        )

        state.error?.let { err ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(WalunaColors.Red.copy(alpha = 0.14f))
                    .clickable { viewModel.clearFeedback() }
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(err, color = WalunaColors.Red, style = WalunaTypography.Meta, modifier = Modifier.weight(1f))
                WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(13.dp), WalunaColors.Red)
            }
        }

        when {
            state.loading -> {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator(
                        color = WalunaColors.Accent,
                        strokeWidth = 2.dp,
                        modifier = Modifier.size(26.dp),
                    )
                }
            }
            room == null -> {
                IdleRoomLanding(
                    busy = state.busy,
                    onCreate = viewModel::createRoom,
                    onJoin = viewModel::joinRoom,
                )
            }
            else -> {
                ActiveRoomContent(
                    room = room,
                    pendingSource = state.pendingSourceSetup,
                    onOpenAnime = onOpenAnime,
                    onPeerClick = { peer ->
                        if (room.isHost && peer.peerId != room.localPeerId) {
                            activePeerForMod = peer
                        }
                    },
                    onAddNextQueue = viewModel::addNextEpisodeToQueue,
                    onOpenAddToQueue = { showQueueAddSheet = true },
                    onPlayNextQueue = viewModel::playNextInQueue,
                    onRemoveQueueItem = viewModel::removeFromQueue,
                    onVotePoll = viewModel::votePoll,
                    onClosePoll = viewModel::closePoll,
                    onInstallOrEnableSource = viewModel::installOrEnablePendingSource,
                    onLaunchSourceAuth = { pending ->
                        val src = pending.localSource ?: return@ActiveRoomContent
                        val launch = src.mobileAuthLaunch(pending.allSources) ?: return@ActiveRoomContent
                        authLauncher.launch(
                            SourceAuthActivity.createIntent(
                                context = context,
                                sourceId = src.id,
                                sessionSourceId = src.authSessionSource ?: src.id,
                                sourceName = src.name,
                                startUrl = launch.startUrl,
                                mode = launch.mode,
                                captureHosts = launch.captureHosts,
                                cookieNamePrefixes = launch.cookieNamePrefixes,
                                accessTokenParam = launch.accessTokenParam,
                                refreshTokenParam = launch.refreshTokenParam,
                                fallbackLoginUrl = launch.fallbackLoginUrl,
                                pkceAuthorizationUrl = launch.pkce?.authorizationUrl,
                                pkceTokenUrl = launch.pkce?.tokenUrl,
                                pkceRedirectUrl = launch.pkce?.redirectUrl,
                                pkceApiKey = launch.pkce?.apiKey,
                                switchAccount = false,
                            ),
                        )
                    },
                    onUseFallbackSource = { pending ->
                        viewModel.dismissPendingSourceSetup()
                        onOpenAnime(pending.media.anilistId, pending.media.episodeNumber)
                    },
                    onSendChat = viewModel::sendChat,
                    onToggleReaction = viewModel::toggleReaction,
                    onSeekTimestamp = viewModel::seekPlayback,
                    onOpenStickers = { showStickerSheet = true },
                )
            }
        }
    }

    val room = state.room
    if (showOptionsSheet && room != null) {
        RoomOptionsSheet(
            room = room,
            onDismiss = { showOptionsSheet = false },
            onCopyInvite = {
                copyInviteUri(context, room.inviteUri)
                showOptionsSheet = false
            },
            onToggleGuestControl = viewModel::setGuestControl,
            onToggleLocked = viewModel::setLocked,
            onOpenCreatePoll = {
                showOptionsSheet = false
                showPollCreator = true
            },
            onLeave = {
                showOptionsSheet = false
                viewModel.leaveRoom()
            },
        )
    }

    if (showPollCreator && room != null) {
        CreatePollSheet(
            onDismiss = { showPollCreator = false },
            onCreate = { q, opts ->
                viewModel.createPoll(q, opts)
                showPollCreator = false
            },
        )
    }

    if (showStickerSheet && room != null) {
        StickerPickerSheet(
            gifItems = state.gifResults,
            gifCategories = state.gifCategories,
            gifSearching = state.gifSearching,
            onSearchGifs = viewModel::searchGifs,
            onDismiss = { showStickerSheet = false },
            onSendSticker = { emoteId ->
                viewModel.sendEmote(emoteId)
                showStickerSheet = false
            },
            onSendFloating = { kind, value ->
                viewModel.sendFloatingReaction(kind, value)
                showStickerSheet = false
            },
            onSendMedia = { url, caption ->
                viewModel.sendMedia(url, caption)
                showStickerSheet = false
            },
            onSendInlineMedia = { b64, caption ->
                viewModel.sendInlineMedia(b64, caption)
                showStickerSheet = false
            },
        )
    }

    if (showQueueAddSheet && room != null) {
        AddToQueueBottomSheet(
            currentMedia = room.media,
            queue = room.queue,
            sources = state.enabledSources,
            searchResults = state.queueSearchResults,
            searching = state.queueSearching,
            onSearch = viewModel::searchAnimeForQueue,
            onAddNextCurrent = {
                viewModel.addNextEpisodeToQueue()
                showQueueAddSheet = false
            },
            onAddAnime = { anime, ep, src ->
                viewModel.addCustomToQueue(
                    anilistId = anime.anilistId,
                    episodeNumber = ep,
                    animeTitle = anime.displayTitle,
                    animePoster = anime.posterUrl,
                    preferredSourceId = src?.id,
                    preferredSourceName = src?.name,
                )
                viewModel.clearQueueSearch()
                showQueueAddSheet = false
            },
            onDismiss = {
                viewModel.clearQueueSearch()
                showQueueAddSheet = false
            },
        )
    }

    activePeerForMod?.let { target ->
        WalunaBottomSheet(onDismiss = { activePeerForMod = null }) {
            Column(Modifier.padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(target.displayName, color = WalunaColors.Text, style = WalunaTypography.Section)
                WalunaSecondaryPill(
                    label = "Transferir Host",
                    icon = WalunaIcon.STAR,
                    modifier = Modifier.fillMaxWidth(),
                    onClick = {
                        viewModel.transferHost(target.peerId)
                        activePeerForMod = null
                    },
                )
                WalunaSecondaryPill(
                    label = "Expulsar da sala",
                    icon = WalunaIcon.CLOSE,
                    tint = WalunaColors.Red,
                    modifier = Modifier.fillMaxWidth(),
                    onClick = {
                        viewModel.kickPeer(target.peerId)
                        activePeerForMod = null
                    },
                )
            }
        }
    }
}

@Composable
private fun IdleRoomLanding(
    busy: Boolean,
    onCreate: () -> Unit,
    onJoin: (String) -> Unit,
) {
    var mode by remember { mutableStateOf("create") }
    var ticketInput by remember { mutableStateOf("") }

    Column(
        Modifier
            .fillMaxSize()
            .padding(horizontal = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Image(
            painter = painterResource(R.drawable.waluna_mascot_sleepy),
            contentDescription = null,
            contentScale = ContentScale.Fit,
            modifier = Modifier.size(92.dp),
        )
        Spacer(Modifier.height(14.dp))
        Text(
            "Assistir juntos",
            color = WalunaColors.Text,
            style = WalunaTypography.Title,
        )
        Spacer(Modifier.height(18.dp))

        // Clean monochrome segmented toggle
        Row(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .background(WalunaColors.Surface)
                .padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            listOf("create" to "Criar sala", "join" to "Entrar").forEach { (key, label) ->
                val active = mode == key
                Box(
                    Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (active) WalunaColors.SurfacePressed else Color.Transparent)
                        .walunaPressable { mode = key }
                        .padding(vertical = 10.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        label,
                        color = if (active) WalunaColors.Text else WalunaColors.TextMuted,
                        style = WalunaTypography.CardTitle,
                    )
                }
            }
        }

        Spacer(Modifier.height(14.dp))

        if (mode == "create") {
            WalunaPrimaryPill(
                label = if (busy) "Criando..." else "Criar sala",
                enabled = !busy,
                icon = WalunaIcon.PEERS,
                modifier = Modifier.fillMaxWidth(),
                onClick = onCreate,
            )
        } else {
            Box(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(WalunaColors.Surface)
                    .padding(horizontal = 14.dp, vertical = 13.dp),
            ) {
                BasicTextField(
                    value = ticketInput,
                    onValueChange = { ticketInput = it },
                    singleLine = true,
                    cursorBrush = SolidColor(WalunaColors.Text),
                    textStyle = TextStyle(
                        color = WalunaColors.Text,
                        fontFamily = PublicaSansRound,
                        fontSize = 13.sp,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                    decorationBox = { inner ->
                        if (ticketInput.isBlank()) {
                            Text(
                                "Cole waluna://room/...",
                                color = WalunaColors.TextFaint,
                                style = WalunaTypography.Body,
                            )
                        }
                        inner()
                    },
                )
            }
            Spacer(Modifier.height(10.dp))
            WalunaPrimaryPill(
                label = if (busy) "Conectando..." else "Entrar na sala",
                enabled = !busy && ticketInput.isNotBlank(),
                icon = WalunaIcon.CHECK,
                modifier = Modifier.fillMaxWidth(),
                onClick = { onJoin(ticketInput) },
            )
        }
    }
}

@Composable
private fun ActiveRoomContent(
    room: RoomSnapshotDto,
    pendingSource: MobilePendingSourceSetup?,
    onOpenAnime: (Int, Double) -> Unit,
    onPeerClick: (RoomPeerDto) -> Unit,
    onAddNextQueue: () -> Unit,
    onOpenAddToQueue: () -> Unit,
    onPlayNextQueue: () -> Unit,
    onRemoveQueueItem: (String) -> Unit,
    onVotePoll: (Int) -> Unit,
    onClosePoll: () -> Unit,
    onInstallOrEnableSource: () -> Unit,
    onLaunchSourceAuth: (MobilePendingSourceSetup) -> Unit,
    onUseFallbackSource: (MobilePendingSourceSetup) -> Unit,
    onSendChat: (String, String?) -> Unit,
    onToggleReaction: (String, String) -> Unit,
    onSeekTimestamp: (Int) -> Unit,
    onOpenStickers: () -> Unit,
) {
    var queueExpanded by remember { mutableStateOf(false) }
    var draft by remember { mutableStateOf("") }
    var replyTo by remember { mutableStateOf<RoomChatMessageDto?>(null) }
    var reactingMessageId by remember { mutableStateOf<String?>(null) }
    val revealedSpoilers = remember { mutableStateMapOf<String, Boolean>() }
    val listState = rememberLazyListState()

    val canControl = room.isHost || room.allowGuestControl

    LaunchedEffect(room.messages.size) {
        if (room.messages.isNotEmpty()) {
            listState.animateScrollToItem(room.messages.lastIndex)
        }
    }

    Column(Modifier.fillMaxSize()) {
        // Compact Now Playing bar
        room.media?.let { media ->
            NowPlayingStrip(
                media = media,
                canControl = canControl,
                onWatch = { onOpenAnime(media.anilistId, media.episodeNumber) },
                onAddNext = onAddNextQueue,
            )
        }

        // Smart Source Prepare Card (missing / disabled / auth required)
        if (pendingSource != null) {
            MobileSourcePrepareCard(
                setup = pendingSource,
                onInstallOrEnable = onInstallOrEnableSource,
                onLogin = { onLaunchSourceAuth(pendingSource) },
                onFallback = { onUseFallbackSource(pendingSource) },
            )
        }

        // Compact Participants horizontal strip
        Row(
            Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            room.peers.forEach { peer ->
                PeerChip(
                    peer = peer,
                    isSelf = peer.peerId == room.localPeerId,
                    onClick = { onPeerClick(peer) },
                )
            }
        }

        // Shared Queue collapsible drawer (visible when queue has items or user can add any anime)
        if (room.queue.isNotEmpty() || canControl) {
            QueueCollapsibleCard(
                queue = room.queue,
                expanded = queueExpanded,
                canControl = canControl,
                onToggle = {
                    if (room.queue.isNotEmpty()) queueExpanded = !queueExpanded
                    else if (canControl) onOpenAddToQueue()
                },
                onOpenAdd = onOpenAddToQueue,
                onPlayNext = onPlayNextQueue,
                onRemove = onRemoveQueueItem,
            )
        }

        // Live Poll card
        room.activePoll?.let { poll ->
            RoomPollMobileCard(
                poll = poll,
                localPeerId = room.localPeerId,
                canClose = room.isHost || poll.createdByPeerId == room.localPeerId,
                onVote = onVotePoll,
                onClose = onClosePoll,
            )
        }

        // Chat Feed
        LazyColumn(
            state = listState,
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (room.messages.isEmpty()) {
                item(key = "empty-chat") {
                    Box(
                        Modifier.fillMaxWidth().padding(vertical = 36.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            "Nenhuma mensagem ainda.",
                            color = WalunaColors.TextFaint,
                            style = WalunaTypography.Meta,
                        )
                    }
                }
            }
            items(room.messages, key = { it.id }) { msg ->
                if (msg.system) {
                    SystemEventPill(msg)
                } else {
                    val replyTarget = msg.replyToId?.let { id ->
                        room.messages.firstOrNull { it.id == id }
                    }
                    ChatMessageBubble(
                        message = msg,
                        senderPeer = room.peers.firstOrNull { it.peerId == msg.senderPeerId },
                        localPeerId = room.localPeerId,
                        replyTarget = replyTarget,
                        showReactionBar = reactingMessageId == msg.id,
                        revealedSpoilers = revealedSpoilers,
                        onTap = {
                            reactingMessageId = if (reactingMessageId == msg.id) null else msg.id
                        },
                        onReply = {
                            replyTo = msg
                            reactingMessageId = null
                        },
                        onToggleReaction = { emoji ->
                            onToggleReaction(msg.id, emoji)
                            reactingMessageId = null
                        },
                        onSeekTimestamp = onSeekTimestamp,
                    )
                }
            }
        }

        // Reply preview bar
        AnimatedVisibility(visible = replyTo != null) {
            replyTo?.let { target ->
                Row(
                    Modifier
                        .fillMaxWidth()
                        .background(WalunaColors.Surface)
                        .padding(horizontal = 14.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        "Respondendo a ${target.senderName}: ${target.text.ifBlank { "[sticker]" }}",
                        color = WalunaColors.TextMuted,
                        style = WalunaTypography.Micro,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    WalunaIconButton(WalunaIcon.CLOSE, "Cancelar", { replyTo = null }, size = 26.dp)
                }
            }
        }

        // Chat composer
        Row(
            Modifier
                .fillMaxWidth()
                .background(WalunaColors.Sheet)
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(
                Modifier
                    .size(40.dp)
                    .clip(CircleShape)
                    .background(WalunaColors.Surface)
                    .walunaPressable(onClick = onOpenStickers),
                contentAlignment = Alignment.Center,
            ) {
                WalunaGlyph(WalunaIcon.SPARKLES, Modifier.size(17.dp), WalunaColors.TextSecondary)
            }
            Box(
                Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(14.dp))
                    .background(WalunaColors.Surface)
                    .padding(horizontal = 13.dp, vertical = 11.dp),
            ) {
                BasicTextField(
                    value = draft,
                    onValueChange = { if (it.length <= 400) draft = it },
                    singleLine = true,
                    cursorBrush = SolidColor(WalunaColors.Text),
                    textStyle = TextStyle(
                        color = WalunaColors.Text,
                        fontFamily = PublicaSansRound,
                        fontSize = 13.sp,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                    decorationBox = { inner ->
                        if (draft.isBlank()) {
                            Text(
                                "Mensagem ou /comando...",
                                color = WalunaColors.TextFaint,
                                style = WalunaTypography.Body,
                            )
                        }
                        inner()
                    },
                )
            }
            Box(
                Modifier
                    .size(40.dp)
                    .clip(CircleShape)
                    .background(if (draft.isNotBlank()) WalunaColors.Accent else WalunaColors.Surface)
                    .walunaPressable(enabled = draft.isNotBlank()) {
                        onSendChat(draft, replyTo?.id)
                        draft = ""
                        replyTo = null
                    },
                contentAlignment = Alignment.Center,
            ) {
                WalunaGlyph(
                    WalunaIcon.ARROW_UP,
                    Modifier.size(16.dp),
                    if (draft.isNotBlank()) WalunaColors.Background else WalunaColors.TextFaint,
                )
            }
        }
    }
}

@Composable
private fun NowPlayingStrip(
    media: RoomMediaStateDto,
    canControl: Boolean,
    onWatch: () -> Unit,
    onAddNext: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 4.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(WalunaColors.Surface)
            .padding(10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (!media.animePoster.isNullOrBlank()) {
            WalunaImage(
                url = media.animePoster,
                contentDescription = media.animeTitle,
                modifier = Modifier
                    .width(38.dp)
                    .aspectRatio(2f / 3f)
                    .clip(RoundedCornerShape(8.dp)),
            )
        }
        Column(Modifier.weight(1f)) {
            Text(
                media.animeTitle,
                color = WalunaColors.Text,
                style = WalunaTypography.CardTitle,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                "Ep. ${formatEpShort(media.episodeNumber)}",
                color = WalunaColors.TextFaint,
                style = WalunaTypography.Meta,
            )
        }
        if (canControl) {
            Box(
                Modifier
                    .size(34.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(Color.White.copy(alpha = 0.06f))
                    .walunaPressable(onClick = onAddNext),
                contentAlignment = Alignment.Center,
            ) {
                WalunaGlyph(WalunaIcon.PLUS, Modifier.size(14.dp), WalunaColors.TextSecondary)
            }
        }
        Row(
            Modifier
                .clip(RoundedCornerShape(10.dp))
                .background(WalunaColors.Accent)
                .walunaPressable(onClick = onWatch)
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            WalunaGlyph(WalunaIcon.PLAY, Modifier.size(11.dp), WalunaColors.Background)
            Text("Assistir", color = WalunaColors.Background, style = WalunaTypography.Meta, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun MobileSourcePrepareCard(
    setup: MobilePendingSourceSetup,
    onInstallOrEnable: () -> Unit,
    onLogin: () -> Unit,
    onFallback: () -> Unit,
) {
    val headline = when (setup.reason) {
        MobileSourceSetupReason.MISSING -> "Host assistindo via ${setup.sourceName}"
        MobileSourceSetupReason.DISABLED -> "${setup.sourceName} está desativada"
        MobileSourceSetupReason.AUTH_REQUIRED -> "Entre na ${setup.sourceName} para sincronizar"
    }
    val canMobileLogin = setup.reason == MobileSourceSetupReason.AUTH_REQUIRED &&
        setup.localSource?.mobileAuthLaunch(setup.allSources) != null

    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 4.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(WalunaColors.SurfaceRaised)
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(headline, color = WalunaColors.Text, style = WalunaTypography.CardTitle)
        setup.error?.let {
            Text(it, color = WalunaColors.Red, style = WalunaTypography.Micro)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            when (setup.reason) {
                MobileSourceSetupReason.MISSING -> {
                    if (setup.catalogItem != null) {
                        WalunaPrimaryPill(
                            label = if (setup.busy) "Instalando..." else "Instalar",
                            enabled = !setup.busy,
                            icon = WalunaIcon.DOWNLOAD,
                            onClick = onInstallOrEnable,
                        )
                    }
                }
                MobileSourceSetupReason.DISABLED -> {
                    WalunaPrimaryPill(
                        label = if (setup.busy) "Ativando..." else "Ativar",
                        enabled = !setup.busy,
                        icon = WalunaIcon.CHECK,
                        onClick = onInstallOrEnable,
                    )
                }
                MobileSourceSetupReason.AUTH_REQUIRED -> {
                    if (canMobileLogin) {
                        WalunaPrimaryPill(
                            label = "Entrar",
                            enabled = !setup.busy,
                            icon = WalunaIcon.KEY,
                            onClick = onLogin,
                        )
                    }
                }
            }
            WalunaSecondaryPill(
                label = setup.fallbackSourceName?.let { "Usar $it" } ?: "Outra source",
                enabled = !setup.busy,
                onClick = onFallback,
            )
        }
    }
}

@Composable
private fun PeerChip(
    peer: RoomPeerDto,
    isSelf: Boolean,
    onClick: () -> Unit,
) {
    val accent = remember(peer.accentColor) { parseHexColor(peer.accentColor) }
    var nowMs by remember(peer.peerId, peer.lastSeenMs) {
        mutableStateOf(System.currentTimeMillis())
    }
    LaunchedEffect(peer.playerStatus, peer.positionSec, peer.lastSeenMs) {
        if (peer.playerStatus != "playing") return@LaunchedEffect
        while (true) {
            nowMs = System.currentTimeMillis()
            kotlinx.coroutines.delay(1_000L)
        }
    }
    val livePosSec = if (peer.playerStatus == "playing" && peer.lastSeenMs > 0L) {
        peer.positionSec + ((nowMs - peer.lastSeenMs).coerceAtLeast(0L) / 1000.0)
    } else {
        peer.positionSec
    }
    val statusText = when (peer.playerStatus) {
        "loading" -> "Carregando"
        "playing" -> RoomProtocolSupport.formatDurationSec(livePosSec)
        "paused" -> if (livePosSec > 0.0) {
            "Pausado · ${RoomProtocolSupport.formatDurationSec(livePosSec)}"
        } else {
            "Pausado"
        }
        else -> "Pronto"
    }
    ProfileNameplateSurface(
        nameplateUrl = peer.nameplateUrl,
        paletteColor = peer.nameplatePaletteColor,
        shape = RoundedCornerShape(999.dp),
        fallbackBackground = WalunaColors.Surface,
        modifier = Modifier.walunaPressable(onClick = onClick),
    ) {
        Row(
            Modifier.padding(start = 5.dp, end = 10.dp, top = 4.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(7.dp),
        ) {
            ProfileAvatarView(
                name = peer.displayName,
                avatar = peer.avatarUrl,
                accentColor = peer.accentColor,
                size = 24.dp,
                decorationUrl = peer.avatarDecorationUrl,
                decorationScale = peer.avatarDecorationScale ?: 1.2f,
            )
            Text(
                if (isSelf) "${peer.displayName} (você)" else peer.displayName,
                color = accent,
                style = WalunaTypography.Meta,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
            )
            if (peer.isHost) {
                Text(
                    "Host",
                    color = WalunaColors.TextSecondary,
                    style = WalunaTypography.Micro,
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(Color.White.copy(alpha = 0.08f))
                        .padding(horizontal = 5.dp, vertical = 1.dp),
                )
            }
            Text(statusText, color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
        }
    }
}

@Composable
private fun QueueCollapsibleCard(
    queue: List<RoomQueueItemDto>,
    expanded: Boolean,
    canControl: Boolean,
    onToggle: () -> Unit,
    onOpenAdd: () -> Unit,
    onPlayNext: () -> Unit,
    onRemove: (String) -> Unit,
) {
    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 4.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(WalunaColors.Surface),
    ) {
        Row(
            Modifier
                .fillMaxWidth()
                .walunaPressable(onClick = onToggle)
                .padding(horizontal = 12.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                WalunaGlyph(WalunaIcon.LIST, Modifier.size(14.dp), WalunaColors.TextMuted)
                Text(
                    if (queue.isNotEmpty()) "Fila · ${queue.size}" else "Fila vazia",
                    color = WalunaColors.TextSecondary,
                    style = WalunaTypography.Meta,
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (canControl) {
                    Text(
                        "+ Adicionar",
                        color = WalunaColors.Text,
                        style = WalunaTypography.Micro,
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(Color.White.copy(alpha = 0.08f))
                            .walunaPressable(onClick = onOpenAdd)
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                }
                if (canControl && queue.isNotEmpty()) {
                    Text(
                        "Próximo",
                        color = WalunaColors.Text,
                        style = WalunaTypography.Micro,
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(Color.White.copy(alpha = 0.08f))
                            .walunaPressable(onClick = onPlayNext)
                            .padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                }
                if (queue.isNotEmpty()) {
                    WalunaGlyph(
                        if (expanded) WalunaIcon.CHEVRON_DOWN else WalunaIcon.CHEVRON_RIGHT,
                        Modifier.size(13.dp),
                        WalunaColors.TextFaint,
                    )
                }
            }
        }
        AnimatedVisibility(visible = expanded && queue.isNotEmpty()) {
            Column(
                Modifier.padding(start = 12.dp, end = 12.dp, bottom = 10.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                queue.forEachIndexed { idx, item ->
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(WalunaColors.SurfaceRaised)
                            .padding(horizontal = 10.dp, vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text("${idx + 1}", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
                        Text(
                            buildString {
                                append("${item.animeTitle} · Ep. ${formatEpShort(item.episodeNumber)}")
                                item.preferredSourceName?.takeIf(String::isNotBlank)?.let {
                                    append(" · $it")
                                }
                            },
                            color = WalunaColors.TextSecondary,
                            style = WalunaTypography.Meta,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        if (canControl) {
                            WalunaIconButton(WalunaIcon.CLOSE, "Remover", { onRemove(item.id) }, size = 26.dp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RoomPollMobileCard(
    poll: RoomPollStateDto,
    localPeerId: String,
    canClose: Boolean,
    onVote: (Int) -> Unit,
    onClose: () -> Unit,
) {
    val totalVotes = poll.votes.size
    val myVote = poll.votes[localPeerId]

    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 4.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(WalunaColors.Surface)
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                poll.question,
                color = WalunaColors.Text,
                style = WalunaTypography.CardTitle,
                modifier = Modifier.weight(1f),
            )
            if (canClose) {
                WalunaIconButton(WalunaIcon.CLOSE, "Encerrar", onClose, size = 28.dp)
            }
        }
        poll.options.forEachIndexed { idx, option ->
            val count = poll.votes.values.count { it == idx }
            val pct = if (totalVotes > 0) (count * 100) / totalVotes else 0
            val selected = myVote == idx
            Box(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(if (selected) Color.White.copy(alpha = 0.14f) else WalunaColors.SurfaceRaised)
                    .walunaPressable { onVote(idx) }
                    .padding(horizontal = 11.dp, vertical = 8.dp),
            ) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        option,
                        color = if (selected) WalunaColors.Text else WalunaColors.TextSecondary,
                        style = WalunaTypography.Meta,
                        modifier = Modifier.weight(1f),
                    )
                    Text("$pct%", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
                }
            }
        }
        Text(
            "$totalVotes ${if (totalVotes == 1) "voto" else "votos"} · por ${poll.createdByName}",
            color = WalunaColors.TextFaint,
            style = WalunaTypography.Micro,
        )
    }
}

@Composable
private fun SystemEventPill(message: RoomChatMessageDto) {
    val accent = remember(message.senderAccent) { parseHexColor(message.senderAccent) }
    val actor = message.senderName.trim()
    val hasActorPrefix = actor.isNotEmpty() && message.text.startsWith(actor)
    val rest = if (hasActorPrefix) message.text.removePrefix(actor) else message.text

    Box(Modifier.fillMaxWidth().padding(vertical = 2.dp), contentAlignment = Alignment.Center) {
        Row(
            Modifier
                .clip(RoundedCornerShape(999.dp))
                .background(Color.White.copy(alpha = 0.05f))
                .padding(horizontal = 12.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (hasActorPrefix) {
                Text(actor, color = accent, style = WalunaTypography.Micro, fontWeight = FontWeight.Bold)
            }
            Text(
                rest,
                color = WalunaColors.TextMuted,
                style = WalunaTypography.Micro,
                textAlign = TextAlign.Center,
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ChatMessageBubble(
    message: RoomChatMessageDto,
    senderPeer: RoomPeerDto?,
    localPeerId: String,
    replyTarget: RoomChatMessageDto?,
    showReactionBar: Boolean,
    revealedSpoilers: MutableMap<String, Boolean>,
    onTap: () -> Unit,
    onReply: () -> Unit,
    onToggleReaction: (String) -> Unit,
    onSeekTimestamp: (Int) -> Unit,
) {
    val accent = remember(message.senderAccent) { parseHexColor(message.senderAccent) }
    val timeLabel = remember(message.sentAtMs) {
        runCatching { SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(message.sentAtMs)) }
            .getOrDefault("")
    }
    val mascotEmote = remember(message.emote) { RoomProtocolSupport.findMascotEmote(message.emote) }
    val tokens = remember(message.text) { RoomRichTextParser.parse(message.text) }

    ProfileNameplateSurface(
        nameplateUrl = senderPeer?.nameplateUrl,
        paletteColor = senderPeer?.nameplatePaletteColor,
        shape = RoundedCornerShape(12.dp),
        fallbackBackground = WalunaColors.Surface,
        modifier = Modifier
            .fillMaxWidth()
            .walunaPressable(onClick = onTap),
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 11.dp, vertical = 9.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
        if (replyTarget != null) {
            Text(
                "↩ ${replyTarget.senderName}: ${replyTarget.text.ifBlank { "[sticker]" }}",
                color = WalunaColors.TextFaint,
                style = WalunaTypography.Micro,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            ProfileAvatarView(
                name = message.senderName,
                avatar = message.senderAvatar,
                accentColor = message.senderAccent,
                size = 20.dp,
                decorationUrl = senderPeer?.avatarDecorationUrl,
                decorationScale = senderPeer?.avatarDecorationScale ?: 1.2f,
            )
            Text(
                message.senderName,
                color = accent,
                style = WalunaTypography.Meta,
                fontWeight = FontWeight.Bold,
            )
            Text(timeLabel, color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
        }
        if (mascotEmote != null) {
            Image(
                painter = painterResource(mascotEmote.drawableRes),
                contentDescription = mascotEmote.label,
                contentScale = ContentScale.Fit,
                modifier = Modifier.size(72.dp).padding(top = 2.dp),
            )
        }
        val safeProxyMediaPath = remember(message.inlineMediaId, message.mediaUrl) {
            RoomProtocolSupport.inlineMediaPath(message.inlineMediaId)
                ?: RoomProtocolSupport.proxyMediaPath(message.mediaUrl)
        }
        if (safeProxyMediaPath != null) {
            Box(
                Modifier
                    .padding(top = 4.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(Color.Black.copy(alpha = 0.35f)),
            ) {
                WalunaImage(
                    url = safeProxyMediaPath,
                    contentDescription = if (message.mediaKind == "gif") "GIF" else "Imagem",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(176.dp),
                )
                if (message.mediaKind == "gif") {
                    Text(
                        "GIF",
                        color = WalunaColors.Text,
                        style = WalunaTypography.Micro,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier
                            .align(Alignment.BottomStart)
                            .padding(6.dp)
                            .clip(RoundedCornerShape(4.dp))
                            .background(Color.Black.copy(alpha = 0.72f))
                            .padding(horizontal = 5.dp, vertical = 2.dp),
                    )
                }
            }
        }
        if (tokens.isNotEmpty()) {
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                tokens.forEachIndexed { idx, token ->
                    when (token) {
                        is RoomTextToken.Plain -> {
                            Text(token.text, color = WalunaColors.TextSecondary, style = WalunaTypography.Body)
                        }
                        is RoomTextToken.Spoiler -> {
                            val key = "${message.id}:$idx"
                            val revealed = revealedSpoilers[key] == true
                            Text(
                                if (revealed) token.text else "spoiler",
                                color = if (revealed) WalunaColors.Text else WalunaColors.TextFaint,
                                style = WalunaTypography.Meta,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(Color.White.copy(alpha = if (revealed) 0.08f else 0.16f))
                                    .clickable { revealedSpoilers[key] = !revealed }
                                    .padding(horizontal = 6.dp, vertical = 2.dp),
                            )
                        }
                        is RoomTextToken.Timestamp -> {
                            Text(
                                token.label,
                                color = WalunaColors.Cyan,
                                style = WalunaTypography.Meta,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(WalunaColors.Cyan.copy(alpha = 0.12f))
                                    .clickable { onSeekTimestamp(token.seconds) }
                                    .padding(horizontal = 6.dp, vertical = 2.dp),
                            )
                        }
                        is RoomTextToken.Mention -> {
                            Text(
                                token.label,
                                color = WalunaColors.Text,
                                style = WalunaTypography.Meta,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(Color.White.copy(alpha = 0.1f))
                                    .padding(horizontal = 5.dp, vertical = 1.dp),
                            )
                        }
                    }
                }
            }
        }
        if (message.reactions.isNotEmpty()) {
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
                modifier = Modifier.padding(top = 2.dp),
            ) {
                message.reactions.forEach { (emoji, peers) ->
                    if (peers.isNotEmpty()) {
                        val mine = localPeerId in peers
                        Row(
                            Modifier
                                .clip(RoundedCornerShape(999.dp))
                                .background(if (mine) Color.White.copy(alpha = 0.16f) else Color.White.copy(alpha = 0.06f))
                                .clickable { onToggleReaction(emoji) }
                                .padding(horizontal = 8.dp, vertical = 3.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text(emoji, fontSize = 12.sp)
                            Text("${peers.size}", color = WalunaColors.TextSecondary, style = WalunaTypography.Micro)
                        }
                    }
                }
            }
        }
        AnimatedVisibility(visible = showReactionBar) {
            Row(
                Modifier.padding(top = 4.dp).horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RoomProtocolSupport.ALLOWED_REACTIONS.forEach { emoji ->
                    Box(
                        Modifier
                            .clip(CircleShape)
                            .background(Color.White.copy(alpha = 0.08f))
                            .clickable { onToggleReaction(emoji) }
                            .padding(horizontal = 8.dp, vertical = 5.dp),
                    ) {
                        Text(emoji, fontSize = 14.sp)
                    }
                }
                Text(
                    "Responder",
                    color = WalunaColors.TextSecondary,
                    style = WalunaTypography.Micro,
                    modifier = Modifier
                        .clip(RoundedCornerShape(999.dp))
                        .background(Color.White.copy(alpha = 0.08f))
                        .clickable(onClick = onReply)
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                )
            }
        }
        }
    }
}

@Composable
private fun RoomOptionsSheet(
    room: RoomSnapshotDto,
    onDismiss: () -> Unit,
    onCopyInvite: () -> Unit,
    onToggleGuestControl: (Boolean) -> Unit,
    onToggleLocked: (Boolean) -> Unit,
    onOpenCreatePoll: () -> Unit,
    onLeave: () -> Unit,
) {
    WalunaBottomSheet(onDismiss = onDismiss) {
        Column(Modifier.padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Sala", color = WalunaColors.Text, style = WalunaTypography.Section)
            WalunaSecondaryPill(
                label = "Copiar convite",
                icon = WalunaIcon.SHARE,
                modifier = Modifier.fillMaxWidth(),
                onClick = onCopyInvite,
            )
            if (room.isHost) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(WalunaColors.Surface)
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text("Trancar sala", color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                        Text("Bloqueia novos convidados", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
                    }
                    WalunaSwitch(checked = room.locked, onCheckedChange = onToggleLocked)
                }
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(WalunaColors.Surface)
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text("Controle liberado", color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                        Text("Convidados podem pausar e pular", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
                    }
                    WalunaSwitch(checked = room.allowGuestControl, onCheckedChange = onToggleGuestControl)
                }
            }
            WalunaSecondaryPill(
                label = "Nova enquete",
                icon = WalunaIcon.PLUS,
                modifier = Modifier.fillMaxWidth(),
                onClick = onOpenCreatePoll,
            )
            WalunaSecondaryPill(
                label = "Sair da sala",
                icon = WalunaIcon.CLOSE,
                tint = WalunaColors.Red,
                modifier = Modifier.fillMaxWidth(),
                onClick = onLeave,
            )
        }
    }
}

@Composable
private fun CreatePollSheet(
    onDismiss: () -> Unit,
    onCreate: (String, List<String>) -> Unit,
) {
    var question by remember { mutableStateOf("") }
    var opt1 by remember { mutableStateOf("") }
    var opt2 by remember { mutableStateOf("") }
    var opt3 by remember { mutableStateOf("") }

    WalunaBottomSheet(onDismiss = onDismiss) {
        Column(Modifier.padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Nova enquete", color = WalunaColors.Text, style = WalunaTypography.Section)
            MinimalInput(question, { question = it }, "Pergunta (ex: Qual próximo anime?)")
            MinimalInput(opt1, { opt1 = it }, "Opção 1")
            MinimalInput(opt2, { opt2 = it }, "Opção 2")
            MinimalInput(opt3, { opt3 = it }, "Opção 3 (opcional)")
            WalunaPrimaryPill(
                label = "Publicar enquete",
                enabled = question.isNotBlank() && opt1.isNotBlank() && opt2.isNotBlank(),
                modifier = Modifier.fillMaxWidth(),
                onClick = { onCreate(question, listOf(opt1, opt2, opt3).filter(String::isNotBlank)) },
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun StickerPickerSheet(
    gifItems: List<RoomGifItemDto>,
    gifCategories: List<RoomGifCategoryDto>,
    gifSearching: Boolean,
    onSearchGifs: (String) -> Unit,
    onDismiss: () -> Unit,
    onSendSticker: (String) -> Unit,
    onSendFloating: (String, String) -> Unit,
    onSendMedia: (String, String) -> Unit,
    onSendInlineMedia: (String, String) -> Unit,
) {
    val context = LocalContext.current
    var tab by remember { mutableStateOf("gifs") }
    var gifQuery by remember { mutableStateOf("") }
    var imageUrl by remember { mutableStateOf("") }
    var imageCaption by remember { mutableStateOf("") }
    var pickedB64 by remember { mutableStateOf<String?>(null) }
    var pickError by remember { mutableStateOf<String?>(null) }

    val galleryPicker = rememberLauncherForActivityResult(
        ActivityResultContracts.PickVisualMedia(),
    ) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        pickError = null
        val encoded = runCatching { encodeAndroidGalleryImageForRoom(context, uri) }
        encoded.onSuccess { b64 ->
            pickedB64 = b64
            imageUrl = ""
        }.onFailure { err ->
            pickedB64 = null
            pickError = err.message ?: "Não foi possível processar esta imagem."
        }
    }

    LaunchedEffect(tab) {
        if (tab == "gifs" && gifItems.isEmpty() && !gifSearching) {
            onSearchGifs(gifQuery)
        }
    }

    WalunaBottomSheet(onDismiss = onDismiss) {
        Column(Modifier.padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(WalunaColors.Surface)
                    .padding(4.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                listOf("gifs" to "GIFs", "stickers" to "Stickers", "image" to "Imagem").forEach { (id, label) ->
                    val active = tab == id
                    Box(
                        Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(9.dp))
                            .background(if (active) WalunaColors.SurfacePressed else Color.Transparent)
                            .walunaPressable { tab = id }
                            .padding(vertical = 8.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            label,
                            color = if (active) WalunaColors.Text else WalunaColors.TextMuted,
                            style = WalunaTypography.Meta,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }
            }

            when (tab) {
                "gifs" -> {
                    MinimalInput(
                        value = gifQuery,
                        onChange = {
                            gifQuery = it
                            onSearchGifs(it)
                        },
                        placeholder = "Pesquisar GIF (feliz, rindo, choro...)",
                    )
                    if (gifCategories.isNotEmpty()) {
                        Row(
                            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            gifCategories.take(10).forEach { cat ->
                                val active = gifQuery.equals(cat.label, ignoreCase = true)
                                Box(
                                    Modifier
                                        .clip(RoundedCornerShape(999.dp))
                                        .background(if (active) WalunaColors.Accent else WalunaColors.Surface)
                                        .walunaPressable {
                                            val next = if (active) "" else cat.label
                                            gifQuery = next
                                            onSearchGifs(next)
                                        }
                                        .padding(horizontal = 10.dp, vertical = 5.dp),
                                ) {
                                    Text(
                                        cat.label,
                                        color = if (active) WalunaColors.Background else WalunaColors.TextSecondary,
                                        style = WalunaTypography.Micro,
                                        fontWeight = FontWeight.Bold,
                                    )
                                }
                            }
                        }
                    }
                    when {
                        gifSearching -> Box(
                            Modifier.fillMaxWidth().height(180.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            CircularProgressIndicator(
                                color = WalunaColors.Accent,
                                strokeWidth = 2.dp,
                                modifier = Modifier.size(22.dp),
                            )
                        }
                        gifItems.isEmpty() -> Text(
                            "Nenhum GIF encontrado.",
                            color = WalunaColors.TextFaint,
                            style = WalunaTypography.Micro,
                            modifier = Modifier.padding(vertical = 24.dp),
                        )
                        else -> LazyColumn(
                            modifier = Modifier.fillMaxWidth().height(240.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            val pairs = gifItems.chunked(2)
                            items(pairs, key = { row -> row.joinToString("|") { it.id } }) { row ->
                                Row(
                                    Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    row.forEach { item ->
                                        val proxy = remember(item.previewUrl, item.url) {
                                            RoomProtocolSupport.proxyMediaPath(item.previewUrl.ifBlank { item.url })
                                        }
                                        if (proxy != null) {
                                            Box(
                                                Modifier
                                                    .weight(1f)
                                                    .height(104.dp)
                                                    .clip(RoundedCornerShape(10.dp))
                                                    .background(WalunaColors.Surface)
                                                    .walunaPressable { onSendMedia(item.url, "") },
                                            ) {
                                                WalunaImage(
                                                    url = proxy,
                                                    contentDescription = item.title,
                                                    contentScale = ContentScale.Crop,
                                                    modifier = Modifier.fillMaxSize(),
                                                )
                                            }
                                        }
                                    }
                                    if (row.size == 1) Spacer(Modifier.weight(1f))
                                }
                            }
                        }
                    }
                }
                "stickers" -> {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        RoomProtocolSupport.ALLOWED_MASCOT_EMOTES.forEach { emote ->
                            Column(
                                Modifier
                                    .width(96.dp)
                                    .clip(RoundedCornerShape(14.dp))
                                    .background(WalunaColors.Surface)
                                    .walunaPressable { onSendSticker(emote.id) }
                                    .padding(8.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                            ) {
                                Image(
                                    painter = painterResource(emote.drawableRes),
                                    contentDescription = emote.label,
                                    contentScale = ContentScale.Fit,
                                    modifier = Modifier.size(56.dp),
                                )
                                Text(
                                    emote.label,
                                    color = WalunaColors.TextMuted,
                                    style = WalunaTypography.Micro,
                                    modifier = Modifier.padding(top = 4.dp),
                                )
                            }
                        }
                    }
                    Text("Reação flutuante na tela", color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        RoomProtocolSupport.ALLOWED_REACTIONS.take(6).forEach { emoji ->
                            Box(
                                Modifier
                                    .clip(CircleShape)
                                    .background(WalunaColors.Surface)
                                    .walunaPressable { onSendFloating("emoji", emoji) }
                                    .padding(horizontal = 11.dp, vertical = 8.dp),
                            ) {
                                Text(emoji, fontSize = 16.sp)
                            }
                        }
                    }
                }
                else -> {
                    val safeUrl = remember(imageUrl) { RoomProtocolSupport.validateSafeRoomMediaUrl(imageUrl) }
                    val proxyPath = remember(safeUrl) { RoomProtocolSupport.proxyMediaPath(safeUrl) }
                    WalunaSecondaryPill(
                        label = if (pickedB64 != null) "Trocar foto da galeria" else "Escolher da galeria",
                        icon = WalunaIcon.UPLOAD,
                        modifier = Modifier.fillMaxWidth(),
                        onClick = {
                            galleryPicker.launch(
                                PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly),
                            )
                        },
                    )
                    pickError?.let {
                        Text(it, color = WalunaColors.Red, style = WalunaTypography.Micro)
                    }
                    if (pickedB64 != null) {
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(WalunaColors.Surface)
                                .padding(horizontal = 12.dp, vertical = 9.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text("Imagem pronta para envio P2P", color = WalunaColors.Green, style = WalunaTypography.Meta)
                            WalunaIconButton(WalunaIcon.CLOSE, "Remover", { pickedB64 = null }, size = 26.dp)
                        }
                    } else {
                        MinimalInput(
                            value = imageUrl,
                            onChange = { imageUrl = it },
                            placeholder = "Ou cole https://i.imgur.com/...",
                        )
                        if (imageUrl.isNotBlank() && safeUrl == null) {
                            Text(
                                "Link bloqueado por segurança. Use HTTPS direto (.gif, .webp, .png, .jpg) de Tenor, Giphy, Imgur, Discord CDN, AniList, TMDB ou Catbox.",
                                color = WalunaColors.Red,
                                style = WalunaTypography.Micro,
                            )
                        }
                        if (proxyPath != null) {
                            WalunaImage(
                                url = proxyPath,
                                contentDescription = "Prévia",
                                contentScale = ContentScale.Fit,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(120.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(WalunaColors.Surface),
                            )
                        }
                    }
                    MinimalInput(
                        value = imageCaption,
                        onChange = { imageCaption = it },
                        placeholder = "Legenda opcional...",
                    )
                    Text(
                        "Re-codificada em RAM · zero SVG · nada salvo no disco",
                        color = WalunaColors.TextFaint,
                        style = WalunaTypography.Micro,
                    )
                    WalunaPrimaryPill(
                        label = "Enviar imagem",
                        enabled = pickedB64 != null || safeUrl != null,
                        modifier = Modifier.fillMaxWidth(),
                        onClick = {
                            val local = pickedB64
                            if (local != null) {
                                onSendInlineMedia(local, imageCaption)
                            } else {
                                safeUrl?.let { onSendMedia(it, imageCaption) }
                            }
                        },
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AddToQueueBottomSheet(
    currentMedia: RoomMediaStateDto?,
    queue: List<RoomQueueItemDto>,
    sources: List<StreamingSource>,
    searchResults: List<AnimeDto>,
    searching: Boolean,
    onSearch: (String) -> Unit,
    onAddNextCurrent: () -> Unit,
    onAddAnime: (AnimeDto, Double, StreamingSource?) -> Unit,
    onDismiss: () -> Unit,
) {
    var query by remember { mutableStateOf("") }
    var selected by remember { mutableStateOf<AnimeDto?>(null) }
    var episodeText by remember { mutableStateOf("1") }
    var selectedSourceId by remember { mutableStateOf(currentMedia?.preferredSourceId.orEmpty()) }
    var sourceMenuExpanded by remember { mutableStateOf(false) }

    val nextCurrentEp = remember(currentMedia, queue) {
        currentMedia?.let { media ->
            val maxEp = queue.filter { it.anilistId == media.anilistId }
                .maxOfOrNull { it.episodeNumber }
                ?: media.episodeNumber
            kotlin.math.floor(maxEp).toInt() + 1
        }
    }

    WalunaBottomSheet(onDismiss = onDismiss) {
        Column(
            Modifier.padding(horizontal = 20.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            val activeAnime = selected
            if (activeAnime != null) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    WalunaIconButton(WalunaIcon.BACK, "Voltar", { selected = null }, size = 34.dp)
                    Text("Escolher episódio", color = WalunaColors.Text, style = WalunaTypography.Section)
                }
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(WalunaColors.Surface)
                        .padding(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (!activeAnime.posterUrl.isNullOrBlank()) {
                        WalunaImage(
                            url = activeAnime.posterUrl,
                            contentDescription = activeAnime.displayTitle,
                            modifier = Modifier
                                .width(38.dp)
                                .aspectRatio(2f / 3f)
                                .clip(RoundedCornerShape(8.dp)),
                        )
                    }
                    Column(Modifier.weight(1f)) {
                        Text(
                            activeAnime.displayTitle,
                            color = WalunaColors.Text,
                            style = WalunaTypography.CardTitle,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        activeAnime.episodes?.takeIf { it > 0 }?.let { total ->
                            Text("$total episódios", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
                        }
                    }
                }
                val parsedEp = episodeText.replace(',', '.').toDoubleOrNull()
                val epValid = parsedEp != null && parsedEp > 0.0 && parsedEp <= 9999.0
                val chosenSource = sources.firstOrNull { it.id == selectedSourceId }
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(WalunaColors.Surface)
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text("Episódio", color = WalunaColors.TextMuted, style = WalunaTypography.Meta)
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        WalunaSecondaryPill(
                            label = "-",
                            onClick = {
                                val next = ((parsedEp?.toInt() ?: 1) - 1).coerceAtLeast(1)
                                episodeText = next.toString()
                            },
                        )
                        Box(Modifier.width(56.dp)) {
                            MinimalInput(episodeText, { episodeText = it.filter { c -> c.isDigit() || c == '.' } }, "1")
                        }
                        WalunaSecondaryPill(
                            label = "+",
                            onClick = {
                                val maxEp = activeAnime.episodes?.takeIf { it > 0 } ?: 9999
                                val next = ((parsedEp?.toInt() ?: 0) + 1).coerceAtMost(maxEp)
                                episodeText = next.toString()
                            },
                        )
                    }
                }
                if (sources.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(
                            Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(WalunaColors.Surface)
                                .walunaPressable { sourceMenuExpanded = !sourceMenuExpanded }
                                .padding(horizontal = 12.dp, vertical = 11.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text("Source", color = WalunaColors.TextMuted, style = WalunaTypography.Meta)
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                            ) {
                                Text(
                                    chosenSource?.name ?: "Automática",
                                    color = WalunaColors.Text,
                                    style = WalunaTypography.Meta,
                                    fontWeight = FontWeight.Bold,
                                )
                                WalunaGlyph(
                                    if (sourceMenuExpanded) WalunaIcon.CHEVRON_DOWN else WalunaIcon.CHEVRON_RIGHT,
                                    Modifier.size(13.dp),
                                    WalunaColors.TextFaint,
                                )
                            }
                        }
                        AnimatedVisibility(visible = sourceMenuExpanded) {
                            Column(
                                Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(WalunaColors.SurfaceRaised)
                                    .padding(6.dp),
                                verticalArrangement = Arrangement.spacedBy(2.dp),
                            ) {
                                val entries = listOf<StreamingSource?>(null) + sources
                                entries.forEach { src ->
                                    val active = (src?.id ?: "") == selectedSourceId
                                    Row(
                                        Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(8.dp))
                                            .background(if (active) Color.White.copy(alpha = 0.1f) else Color.Transparent)
                                            .walunaPressable {
                                                selectedSourceId = src?.id.orEmpty()
                                                sourceMenuExpanded = false
                                            }
                                            .padding(horizontal = 10.dp, vertical = 8.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                    ) {
                                        Text(
                                            src?.name ?: "Automática",
                                            color = if (active) WalunaColors.Text else WalunaColors.TextSecondary,
                                            style = WalunaTypography.Meta,
                                            fontWeight = if (active) FontWeight.Bold else FontWeight.Normal,
                                        )
                                        if (active) {
                                            WalunaGlyph(WalunaIcon.CHECK, Modifier.size(13.dp), WalunaColors.Text)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                WalunaPrimaryPill(
                    label = if (epValid) "Adicionar Ep. $episodeText" else "Episódio inválido",
                    enabled = epValid,
                    icon = WalunaIcon.PLUS,
                    modifier = Modifier.fillMaxWidth(),
                    onClick = { parsedEp?.let { onAddAnime(activeAnime, it, chosenSource) } },
                )
            } else {
                Text("Adicionar à fila", color = WalunaColors.Text, style = WalunaTypography.Section)
                if (currentMedia != null && nextCurrentEp != null) {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(WalunaColors.SurfaceRaised)
                            .walunaPressable(onClick = onAddNextCurrent)
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            "Próximo: ${currentMedia.animeTitle}",
                            color = WalunaColors.Text,
                            style = WalunaTypography.Meta,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        Text(
                            "+ Ep. $nextCurrentEp",
                            color = WalunaColors.Accent,
                            style = WalunaTypography.Meta,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }
                MinimalInput(
                    value = query,
                    onChange = {
                        query = it
                        onSearch(it)
                    },
                    placeholder = "Buscar qualquer anime...",
                )
                when {
                    searching -> {
                        Box(Modifier.fillMaxWidth().padding(vertical = 18.dp), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(
                                color = WalunaColors.Accent,
                                strokeWidth = 2.dp,
                                modifier = Modifier.size(20.dp),
                            )
                        }
                    }
                    query.trim().length < 2 -> {
                        Text(
                            "Digite o nome de outro anime para escolher um episódio.",
                            color = WalunaColors.TextFaint,
                            style = WalunaTypography.Micro,
                            modifier = Modifier.padding(vertical = 8.dp),
                        )
                    }
                    searchResults.isEmpty() -> {
                        Text(
                            "Nenhum anime encontrado.",
                            color = WalunaColors.TextFaint,
                            style = WalunaTypography.Micro,
                            modifier = Modifier.padding(vertical = 8.dp),
                        )
                    }
                    else -> {
                        LazyColumn(
                            modifier = Modifier.fillMaxWidth().height(230.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            items(searchResults, key = { it.anilistId }) { anime ->
                                Row(
                                    Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(WalunaColors.Surface)
                                        .walunaPressable {
                                            selected = anime
                                            episodeText = "1"
                                        }
                                        .padding(8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                                ) {
                                    if (!anime.posterUrl.isNullOrBlank()) {
                                        WalunaImage(
                                            url = anime.posterUrl,
                                            contentDescription = anime.displayTitle,
                                            modifier = Modifier
                                                .width(34.dp)
                                                .aspectRatio(2f / 3f)
                                                .clip(RoundedCornerShape(6.dp)),
                                        )
                                    }
                                    Column(Modifier.weight(1f)) {
                                        Text(
                                            anime.displayTitle,
                                            color = WalunaColors.Text,
                                            style = WalunaTypography.Meta,
                                            fontWeight = FontWeight.Bold,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                        Text(
                                            anime.episodes?.takeIf { it > 0 }?.let { "$it episódios" }
                                                ?: "Escolher episódio",
                                            color = WalunaColors.TextFaint,
                                            style = WalunaTypography.Micro,
                                        )
                                    }
                                    WalunaGlyph(WalunaIcon.CHEVRON_RIGHT, Modifier.size(13.dp), WalunaColors.TextFaint)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun MinimalInput(
    value: String,
    onChange: (String) -> Unit,
    placeholder: String,
) {
    Box(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(WalunaColors.Surface)
            .padding(horizontal = 13.dp, vertical = 11.dp),
    ) {
        BasicTextField(
            value = value,
            onValueChange = onChange,
            singleLine = true,
            cursorBrush = SolidColor(WalunaColors.Text),
            textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 13.sp),
            modifier = Modifier.fillMaxWidth(),
            decorationBox = { inner ->
                if (value.isBlank()) {
                    Text(placeholder, color = WalunaColors.TextFaint, style = WalunaTypography.Body)
                }
                inner()
            },
        )
    }
}

private fun copyInviteUri(context: Context, inviteUri: String) {
    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
    cm.setPrimaryClip(ClipData.newPlainText("Waluna WatchTogether", inviteUri))
    Toast.makeText(context, "Convite copiado", Toast.LENGTH_SHORT).show()
}

private fun formatEpShort(ep: Double): String {
    val asInt = ep.toInt()
    return if (ep == asInt.toDouble()) asInt.toString() else ep.toString()
}

private fun parseHexColor(hex: String): Color = runCatching {
    Color(android.graphics.Color.parseColor(hex.trim()))
}.getOrDefault(WalunaColors.Accent)

private fun encodeAndroidGalleryImageForRoom(context: Context, uri: Uri): String {
    val mime = context.contentResolver.getType(uri)?.lowercase().orEmpty()
    if (mime.contains("svg")) error("SVG não é permitido por segurança.")
    val rawBytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
        ?: error("Não foi possível ler a imagem.")
    if (rawBytes.size > 15 * 1024 * 1024) error("Arquivo muito grande (máx. 15 MB).")

    // Preserve small animated GIFs after strict magic header check
    val maxBytes = 310 * 1024
    if (mime == "image/gif" && rawBytes.size <= maxBytes) {
        val isGif = rawBytes.size >= 6 &&
            rawBytes[0] == 0x47.toByte() && rawBytes[1] == 0x49.toByte() && rawBytes[2] == 0x46.toByte() &&
            rawBytes[3] == 0x38.toByte() && (rawBytes[4] == 0x37.toByte() || rawBytes[4] == 0x39.toByte()) &&
            rawBytes[5] == 0x61.toByte()
        if (!isGif) error("Assinatura GIF inválida.")
        return Base64.encodeToString(rawBytes, Base64.NO_WRAP)
    }

    // Re-encode through BitmapFactory -> WebP/JPEG (destroys EXIF/polyglots and shrinks <= 310 KB)
    val decoded = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size)
        ?: error("Formato de imagem inválido.")
    val maxDim = 720f
    val scale = minOf(1f, maxDim / maxOf(decoded.width, decoded.height).toFloat())
    val scaled = if (scale < 1f) {
        Bitmap.createScaledBitmap(
            decoded,
            (decoded.width * scale).toInt().coerceAtLeast(1),
            (decoded.height * scale).toInt().coerceAtLeast(1),
            true,
        ).also { decoded.recycle() }
    } else {
        decoded
    }
    try {
        val format = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Bitmap.CompressFormat.WEBP_LOSSY
        } else {
            Bitmap.CompressFormat.JPEG
        }
        val out = java.io.ByteArrayOutputStream()
        for (q in listOf(84, 72, 58, 44)) {
            out.reset()
            scaled.compress(format, q, out)
            if (out.size() <= maxBytes) {
                return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
            }
        }
        error("Imagem muito grande mesmo após compressão.")
    } finally {
        scaled.recycle()
    }
}
