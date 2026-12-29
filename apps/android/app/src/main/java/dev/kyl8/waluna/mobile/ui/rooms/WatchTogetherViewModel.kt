package dev.kyl8.waluna.mobile.ui.rooms

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.domain.model.AnimeDto
import dev.kyl8.waluna.mobile.domain.model.CatalogItemDto
import dev.kyl8.waluna.mobile.domain.model.InstallMarketplaceItemRequest
import dev.kyl8.waluna.mobile.domain.model.RoomChatRequestDto
import dev.kyl8.waluna.mobile.domain.model.RoomFloatingReactionRequestDto
import dev.kyl8.waluna.mobile.domain.model.RoomGifCategoryDto
import dev.kyl8.waluna.mobile.domain.model.RoomGifItemDto
import dev.kyl8.waluna.mobile.domain.model.RoomMediaStateDto
import dev.kyl8.waluna.mobile.domain.model.RoomModerationRequestDto
import dev.kyl8.waluna.mobile.domain.model.RoomPlaybackRequestDto
import dev.kyl8.waluna.mobile.domain.model.RoomPollRequestDto
import dev.kyl8.waluna.mobile.domain.model.RoomProtocolSupport
import dev.kyl8.waluna.mobile.domain.model.RoomQueueRequestDto
import dev.kyl8.waluna.mobile.domain.model.RoomRichTextParser
import dev.kyl8.waluna.mobile.domain.model.RoomSnapshotDto
import dev.kyl8.waluna.mobile.domain.model.StreamingSource
import dev.kyl8.waluna.mobile.ui.sources.parseAuthenticatedSourceIds
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

enum class MobileSourceSetupReason {
    MISSING,
    DISABLED,
    AUTH_REQUIRED,
}

data class MobilePendingSourceSetup(
    val media: RoomMediaStateDto,
    val reason: MobileSourceSetupReason,
    val sourceId: String,
    val sourceName: String,
    val localSource: StreamingSource? = null,
    val allSources: List<StreamingSource> = emptyList(),
    val catalogItem: CatalogItemDto? = null,
    val fallbackSourceName: String? = null,
    val busy: Boolean = false,
    val error: String? = null,
)

data class WatchTogetherUiState(
    val loading: Boolean = true,
    val busy: Boolean = false,
    val room: RoomSnapshotDto? = null,
    val pendingSourceSetup: MobilePendingSourceSetup? = null,
    val queueSearchResults: List<AnimeDto> = emptyList(),
    val queueSearching: Boolean = false,
    val enabledSources: List<StreamingSource> = emptyList(),
    val gifResults: List<RoomGifItemDto> = emptyList(),
    val gifCategories: List<RoomGifCategoryDto> = emptyList(),
    val gifSearching: Boolean = false,
    val notice: String? = null,
    val error: String? = null,
)

class WatchTogetherViewModel(
    private val api: WalunaApiClient,
) : ViewModel() {
    private val mutableState = MutableStateFlow(WatchTogetherUiState())
    val state: StateFlow<WatchTogetherUiState> = mutableState.asStateFlow()

    private var pollJob: Job? = null
    private var queueSearchJob: Job? = null
    private var gifSearchJob: Job? = null
    private var lastInspectedMediaKey: String? = null

    init {
        refresh(initial = true)
        loadEnabledSources()
        startPolling()
    }

    fun loadEnabledSources() {
        viewModelScope.launch {
            val list = runCatching {
                api.enabledStreamingSources().data.sortedBy(StreamingSource::priority)
            }.getOrDefault(emptyList())
            mutableState.update { it.copy(enabledSources = list) }
        }
    }

    private fun startPolling() {
        pollJob?.cancel()
        pollJob = viewModelScope.launch {
            while (isActive) {
                delay(POLL_INTERVAL_MS)
                val snapshot = runCatching { api.currentRoom() }.getOrNull()
                if (snapshot != null || mutableState.value.room != null) {
                    applySnapshot(snapshot)
                }
            }
        }
    }

    fun refresh(initial: Boolean = false) {
        viewModelScope.launch {
            if (initial) {
                mutableState.update { it.copy(loading = true, error = null) }
            }
            runCatching { api.currentRoom() }
                .onSuccess { snapshot ->
                    mutableState.update { it.copy(loading = false, error = null) }
                    applySnapshot(snapshot)
                }
                .onFailure { err ->
                    if (err is CancellationException) throw err
                    mutableState.update {
                        it.copy(
                            loading = false,
                            error = err.message ?: "Não foi possível consultar a sala.",
                        )
                    }
                }
        }
    }

    fun clearFeedback() {
        mutableState.update { it.copy(error = null, notice = null) }
    }

    fun createRoom() = mutate {
        val res = api.createRoom()
        if (!res.ok || res.data == null) error(res.error ?: "Não foi possível criar a sala.")
        applySnapshot(res.data)
        "Sala criada."
    }

    fun joinRoom(rawInput: String) {
        val valid = RoomProtocolSupport.extractValidRoomTicket(rawInput)
        if (valid == null) {
            mutableState.update { it.copy(error = "Convite ou código inválido.") }
            return
        }
        mutate {
            val res = api.joinRoom(valid)
            if (!res.ok || res.data == null) error(res.error ?: "Não foi possível entrar na sala.")
            applySnapshot(res.data)
            "Conectado à sala."
        }
    }

    fun leaveRoom() = mutate {
        api.leaveRoom()
        lastInspectedMediaKey = null
        mutableState.update {
            it.copy(room = null, pendingSourceSetup = null, notice = "Você saiu da sala.")
        }
        null
    }

    fun sendChat(rawText: String, replyToId: String? = null) {
        val trimmed = rawText.trim()
        if (trimmed.isEmpty()) return
        if (trimmed.startsWith('/')) {
            handleSlashCommand(trimmed)
            return
        }
        viewModelScope.launch {
            runCatching {
                val res = api.sendRoomChat(
                    RoomChatRequestDto(
                        text = trimmed.take(400),
                        replyToId = replyToId,
                    ),
                )
                if (!res.ok) error(res.error ?: "Não foi possível enviar a mensagem.")
                res.data?.let(::applySnapshot)
            }.onFailure { err ->
                if (err is CancellationException) throw err
                mutableState.update { it.copy(error = err.message) }
            }
        }
    }

    fun sendEmote(emoteId: String) {
        if (RoomProtocolSupport.findMascotEmote(emoteId) == null) return
        viewModelScope.launch {
            runCatching {
                val res = api.sendRoomChat(RoomChatRequestDto(emote = emoteId))
                if (!res.ok) error(res.error ?: "Não foi possível enviar o sticker.")
                res.data?.let(::applySnapshot)
            }.onFailure { err ->
                if (err is CancellationException) throw err
                mutableState.update { it.copy(error = err.message) }
            }
        }
    }

    fun sendMedia(rawUrl: String, caption: String = "", replyToId: String? = null) {
        val safeUrl = RoomProtocolSupport.validateSafeRoomMediaUrl(rawUrl)
        if (safeUrl == null) {
            mutableState.update {
                it.copy(error = "Link bloqueado: use HTTPS direto (.gif, .webp, .png, .jpg) de uma CDN confiável.")
            }
            return
        }
        viewModelScope.launch {
            runCatching {
                val res = api.sendRoomChat(
                    RoomChatRequestDto(
                        text = caption.trim().takeIf(String::isNotBlank)?.take(400),
                        mediaUrl = safeUrl,
                        replyToId = replyToId,
                    ),
                )
                if (!res.ok) error(res.error ?: "Não foi possível enviar a mídia.")
                res.data?.let(::applySnapshot)
            }.onFailure { err ->
                if (err is CancellationException) throw err
                mutableState.update { it.copy(error = err.message) }
            }
        }
    }

    fun sendInlineMedia(base64: String, caption: String = "", replyToId: String? = null) {
        val trimmed = base64.trim()
        if (trimmed.isEmpty()) return
        viewModelScope.launch {
            runCatching {
                val res = api.sendRoomChat(
                    RoomChatRequestDto(
                        text = caption.trim().takeIf(String::isNotBlank)?.take(400),
                        inlineMediaB64 = trimmed,
                        replyToId = replyToId,
                    ),
                )
                if (!res.ok) error(res.error ?: "Não foi possível enviar a imagem.")
                res.data?.let(::applySnapshot)
            }.onFailure { err ->
                if (err is CancellationException) throw err
                mutableState.update { it.copy(error = err.message) }
            }
        }
    }

    fun searchGifs(query: String) {
        gifSearchJob?.cancel()
        gifSearchJob = viewModelScope.launch {
            mutableState.update { it.copy(gifSearching = true) }
            if (query.isNotBlank()) delay(260L)
            val resp = runCatching { api.searchRoomGifs(query, limit = 12) }.getOrNull()
            mutableState.update {
                it.copy(
                    gifSearching = false,
                    gifResults = resp?.items.orEmpty(),
                    gifCategories = resp?.categories?.takeIf(List<RoomGifCategoryDto>::isNotEmpty) ?: it.gifCategories,
                )
            }
        }
    }

    fun sendFloatingReaction(kind: String, value: String) {
        viewModelScope.launch {
            runCatching {
                api.sendRoomFloatingReaction(RoomFloatingReactionRequestDto(kind = kind, value = value))
            }
        }
    }

    fun toggleReaction(messageId: String, emoji: String) {
        val room = mutableState.value.room ?: return
        val existing = room.messages.firstOrNull { it.id == messageId }
            ?.reactions?.get(emoji).orEmpty()
        val action = if (room.localPeerId in existing) "remove" else "add"
        viewModelScope.launch {
            runCatching {
                val res = api.sendRoomChat(
                    RoomChatRequestDto(
                        reactionMessageId = messageId,
                        reactionEmoji = emoji,
                        reactionAction = action,
                    ),
                )
                if (res.ok) res.data?.let(::applySnapshot)
            }
        }
    }

    fun setGuestControl(allow: Boolean) = mutate {
        val res = api.sendRoomModeration(
            RoomModerationRequestDto(action = "set_guest_control", allowGuestControl = allow),
        )
        if (!res.ok) error(res.error ?: "Não foi possível alterar o controle.")
        res.data?.let(::applySnapshot)
        if (allow) "Convidados podem controlar o player." else "Apenas o Host controla o player."
    }

    fun setLocked(locked: Boolean) = mutate {
        val res = api.sendRoomModeration(
            RoomModerationRequestDto(action = "set_locked", locked = locked),
        )
        if (!res.ok) error(res.error ?: "Não foi possível atualizar a trava.")
        res.data?.let(::applySnapshot)
        if (locked) "Sala trancada para novos convidados." else "Sala aberta novamente."
    }

    fun kickPeer(peerId: String) = mutate {
        val res = api.sendRoomModeration(
            RoomModerationRequestDto(action = "kick", targetPeerId = peerId),
        )
        if (!res.ok) error(res.error ?: "Não foi possível expulsar.")
        res.data?.let(::applySnapshot)
        "Participante expulso."
    }

    fun transferHost(peerId: String) = mutate {
        val res = api.sendRoomModeration(
            RoomModerationRequestDto(action = "transfer_host", targetPeerId = peerId),
        )
        if (!res.ok) error(res.error ?: "Não foi possível transferir o Host.")
        res.data?.let(::applySnapshot)
        "Host transferido."
    }

    fun addNextEpisodeToQueue() {
        val room = mutableState.value.room ?: return
        val media = room.media ?: return
        val highestSameAnime = room.queue
            .filter { it.anilistId == media.anilistId }
            .maxOfOrNull { it.episodeNumber }
            ?: media.episodeNumber
        val nextEp = kotlin.math.floor(highestSameAnime) + 1.0
        addCustomToQueue(
            anilistId = media.anilistId,
            episodeNumber = nextEp,
            animeTitle = media.animeTitle,
            animePoster = media.animePoster,
        )
    }

    fun addCustomToQueue(
        anilistId: Int,
        episodeNumber: Double,
        animeTitle: String,
        animePoster: String? = null,
        preferredSourceId: String? = null,
        preferredSourceName: String? = null,
    ) {
        if (anilistId <= 0 || !episodeNumber.isFinite() || episodeNumber <= 0.0) return
        mutate {
            val res = api.sendRoomQueue(
                RoomQueueRequestDto(
                    action = "add",
                    anilistId = anilistId,
                    episodeNumber = episodeNumber,
                    animeTitle = animeTitle,
                    animePoster = animePoster,
                    preferredSourceId = preferredSourceId,
                    preferredSourceName = preferredSourceName,
                ),
            )
            if (!res.ok) error(res.error ?: "Não foi possível adicionar à fila.")
            res.data?.let(::applySnapshot)
            "$animeTitle · Ep. ${episodeNumber.toInt()} adicionado à fila."
        }
    }

    fun searchAnimeForQueue(query: String) {
        queueSearchJob?.cancel()
        val trimmed = query.trim()
        if (trimmed.length < 2) {
            mutableState.update { it.copy(queueSearchResults = emptyList(), queueSearching = false) }
            return
        }
        queueSearchJob = viewModelScope.launch {
            mutableState.update { it.copy(queueSearching = true) }
            delay(260L)
            val list = runCatching {
                api.searchAnime(query = trimmed, perPage = 10).data
                    .filter { it.anilistId > 0 }
            }.getOrDefault(emptyList())
            mutableState.update { it.copy(queueSearchResults = list, queueSearching = false) }
        }
    }

    fun clearQueueSearch() {
        queueSearchJob?.cancel()
        mutableState.update { it.copy(queueSearchResults = emptyList(), queueSearching = false) }
    }

    fun removeFromQueue(itemId: String) = mutate {
        val res = api.sendRoomQueue(RoomQueueRequestDto(action = "remove", itemId = itemId))
        if (!res.ok) error(res.error ?: "Não foi possível remover da fila.")
        res.data?.let(::applySnapshot)
        null
    }

    fun playNextInQueue() = mutate {
        val res = api.sendRoomQueue(RoomQueueRequestDto(action = "play_next"))
        if (!res.ok) error(res.error ?: "A fila está vazia.")
        res.data?.let(::applySnapshot)
        "Avançando para o próximo episódio."
    }

    fun createPoll(question: String, options: List<String>) {
        val cleanQ = question.trim()
        val cleanOpts = options.map(String::trim).filter(String::isNotBlank).take(4)
        if (cleanQ.isBlank() || cleanOpts.size < 2) {
            mutableState.update { it.copy(error = "Informe a pergunta e pelo menos 2 opções.") }
            return
        }
        mutate {
            val res = api.sendRoomPoll(
                RoomPollRequestDto(action = "create", question = cleanQ, options = cleanOpts),
            )
            if (!res.ok) error(res.error ?: "Não foi possível criar a enquete.")
            res.data?.let(::applySnapshot)
            "Enquete criada."
        }
    }

    fun votePoll(optionIndex: Int) {
        val poll = mutableState.value.room?.activePoll ?: return
        viewModelScope.launch {
            runCatching {
                val res = api.sendRoomPoll(
                    RoomPollRequestDto(action = "vote", pollId = poll.id, optionIndex = optionIndex),
                )
                if (res.ok) res.data?.let(::applySnapshot)
            }
        }
    }

    fun closePoll() {
        val poll = mutableState.value.room?.activePoll ?: return
        mutate {
            val res = api.sendRoomPoll(RoomPollRequestDto(action = "close", pollId = poll.id))
            if (!res.ok) error(res.error ?: "Não foi possível encerrar a enquete.")
            res.data?.let(::applySnapshot)
            "Enquete encerrada."
        }
    }

    fun seekPlayback(seconds: Int) {
        val room = mutableState.value.room ?: return
        if (!room.isHost && !room.allowGuestControl) return
        viewModelScope.launch {
            runCatching {
                val res = api.sendRoomPlayback(
                    RoomPlaybackRequestDto(action = "seek", positionSec = seconds.toDouble()),
                )
                if (res.ok) res.data?.let(::applySnapshot)
            }
        }
    }

    fun installOrEnablePendingSource() {
        val pending = mutableState.value.pendingSourceSetup ?: return
        if (pending.busy) return
        viewModelScope.launch {
            mutableState.update {
                it.copy(pendingSourceSetup = pending.copy(busy = true, error = null))
            }
            runCatching {
                when (pending.reason) {
                    MobileSourceSetupReason.MISSING -> {
                        val item = pending.catalogItem
                            ?: error("Source não encontrada no Marketplace confiável.")
                        api.installMarketplaceItem(
                            InstallMarketplaceItemRequest(
                                repoId = item.repoId,
                                kind = item.kind,
                                id = item.id,
                                autoUpdate = true,
                                manifestUrl = item.manifestUrl.takeIf(String::isNotBlank),
                                payloadUrl = item.payloadUrl.takeIf(String::isNotBlank),
                                sha256 = item.sha256,
                            ),
                        )
                        runCatching { api.setSourceEnabled(pending.sourceId, true) }
                    }
                    MobileSourceSetupReason.DISABLED -> {
                        api.setSourceEnabled(pending.sourceId, true)
                    }
                    MobileSourceSetupReason.AUTH_REQUIRED -> Unit
                }
            }.onSuccess {
                // Re-inspect: if the installed source needs auth (e.g. Anitsu), transition cleanly to AUTH_REQUIRED
                inspectPreferredSource(pending.media, force = true)
            }.onFailure { err ->
                if (err is CancellationException) throw err
                mutableState.update {
                    it.copy(
                        pendingSourceSetup = it.pendingSourceSetup?.copy(
                            busy = false,
                            error = err.message ?: "Falha ao preparar a source.",
                        ),
                    )
                }
            }
        }
    }

    fun refreshPendingSourceCheck() {
        val media = mutableState.value.pendingSourceSetup?.media
            ?: mutableState.value.room?.media
            ?: return
        inspectPreferredSource(media, force = true)
    }

    fun dismissPendingSourceSetup() {
        mutableState.update { it.copy(pendingSourceSetup = null) }
    }

    private fun handleSlashCommand(raw: String) {
        val room = mutableState.value.room ?: return
        val stripped = raw.removePrefix("/").trim()
        val firstSpace = stripped.indexOf(' ')
        val cmd = (if (firstSpace < 0) stripped else stripped.substring(0, firstSpace)).lowercase()
        val args = if (firstSpace < 0) "" else stripped.substring(firstSpace + 1).trim()

        when (cmd) {
            "trancar", "lock" -> {
                if (!room.isHost) {
                    mutableState.update { it.copy(error = "Apenas o Host pode trancar a sala.") }
                } else setLocked(true)
            }
            "destrancar", "unlock" -> {
                if (!room.isHost) {
                    mutableState.update { it.copy(error = "Apenas o Host pode destrancar a sala.") }
                } else setLocked(false)
            }
            "prox", "next" -> {
                if (!room.isHost && !room.allowGuestControl) {
                    mutableState.update { it.copy(error = "Apenas quem controla o player pode avançar a fila.") }
                } else playNextInQueue()
            }
            "enquete", "poll" -> {
                val parts = args.split('|').map(String::trim).filter(String::isNotBlank)
                if (parts.size < 3) {
                    mutableState.update { it.copy(error = "Uso: /enquete Pergunta | Opção 1 | Opção 2") }
                } else {
                    createPoll(parts.first(), parts.drop(1).take(4))
                }
            }
            "play", "retomar" -> {
                if (!room.isHost && !room.allowGuestControl) {
                    mutableState.update { it.copy(error = "Sem permissão para controlar o player.") }
                } else {
                    viewModelScope.launch {
                        runCatching {
                            api.sendRoomPlayback(RoomPlaybackRequestDto(action = "play"))
                                .data?.let(::applySnapshot)
                        }
                    }
                }
            }
            "pause", "pausar" -> {
                if (!room.isHost && !room.allowGuestControl) {
                    mutableState.update { it.copy(error = "Sem permissão para controlar o player.") }
                } else {
                    viewModelScope.launch {
                        runCatching {
                            api.sendRoomPlayback(RoomPlaybackRequestDto(action = "pause"))
                                .data?.let(::applySnapshot)
                        }
                    }
                }
            }
            "pular", "seek" -> {
                val secs = RoomRichTextParser.parseTimestampSeconds(args) ?: args.toIntOrNull()
                if (secs == null || secs < 0) {
                    mutableState.update { it.copy(error = "Uso: /pular 04:30") }
                } else seekPlayback(secs)
            }
            "controle", "control" -> {
                if (!room.isHost) {
                    mutableState.update { it.copy(error = "Apenas o Host pode alterar o controle.") }
                } else {
                    val enable = args.lowercase() in setOf("on", "sim", "todos", "true", "1")
                    setGuestControl(enable)
                }
            }
            "ban", "kick", "expulsar" -> {
                if (!room.isHost) {
                    mutableState.update { it.copy(error = "Apenas o Host pode expulsar.") }
                } else {
                    val needle = args.removePrefix("@").trim().lowercase()
                    val peer = room.peers.firstOrNull {
                        it.peerId != room.localPeerId &&
                            (it.displayName.lowercase() == needle || it.displayName.lowercase().startsWith(needle))
                    }
                    if (peer == null) mutableState.update { it.copy(error = "Participante não encontrado.") }
                    else kickPeer(peer.peerId)
                }
            }
            "host", "transferir" -> {
                if (!room.isHost) {
                    mutableState.update { it.copy(error = "Apenas o Host pode transferir o Host.") }
                } else {
                    val needle = args.removePrefix("@").trim().lowercase()
                    val peer = room.peers.firstOrNull {
                        it.peerId != room.localPeerId &&
                            (it.displayName.lowercase() == needle || it.displayName.lowercase().startsWith(needle))
                    }
                    if (peer == null) mutableState.update { it.copy(error = "Participante não encontrado.") }
                    else transferHost(peer.peerId)
                }
            }
            "sair", "leave" -> leaveRoom()
            else -> mutableState.update { it.copy(error = "Comando desconhecido: /$cmd") }
        }
    }

    private fun applySnapshot(snapshot: RoomSnapshotDto?) {
        mutableState.update { current ->
            current.copy(
                room = snapshot,
                pendingSourceSetup = if (snapshot == null) null else current.pendingSourceSetup,
            )
        }
        val media = snapshot?.media
        if (snapshot != null && !snapshot.isHost && media != null) {
            val mediaKey = "${media.anilistId}:${media.episodeNumber}:${media.preferredSourceId.orEmpty()}"
            if (mediaKey != lastInspectedMediaKey) {
                lastInspectedMediaKey = mediaKey
                inspectPreferredSource(media, force = false)
            }
        }
    }

    private fun inspectPreferredSource(media: RoomMediaStateDto, force: Boolean) {
        val preferredSlug = RoomProtocolSupport.sanitizeSourceSlug(media.preferredSourceId)
        if (preferredSlug == null) {
            mutableState.update { it.copy(pendingSourceSetup = null) }
            return
        }
        if (!force && mutableState.value.pendingSourceSetup?.sourceId == preferredSlug) return

        viewModelScope.launch {
            runCatching {
                coroutineScope {
                    val sourcesDeferred = async { runCatching { api.allSources().data }.getOrDefault(emptyList()) }
                    val authDeferred = async {
                        runCatching { parseAuthenticatedSourceIds(api.sourceAuthStatuses()) }
                            .getOrDefault(emptySet())
                    }
                    sourcesDeferred.await() to authDeferred.await()
                }
            }.onSuccess { (allSources, authedIds) ->
                val localSource = allSources.firstOrNull { it.id.equals(preferredSlug, ignoreCase = true) }
                val fallback = allSources
                    .filter { it.enabled && !it.id.equals(preferredSlug, ignoreCase = true) }
                    .minByOrNull { it.priority }

                if (localSource == null) {
                    // Anti-RCE: lookup strictly by slug inside the user's trusted Marketplace catalog
                    val catalogItem = runCatching {
                        api.marketplaceCatalog(nsfw = true, kind = "source").data
                            .firstOrNull { it.id.equals(preferredSlug, ignoreCase = true) }
                    }.getOrNull()
                    reportLoadingStatus()
                    mutableState.update {
                        it.copy(
                            pendingSourceSetup = MobilePendingSourceSetup(
                                media = media,
                                reason = MobileSourceSetupReason.MISSING,
                                sourceId = preferredSlug,
                                sourceName = catalogItem?.name ?: media.preferredSourceName ?: preferredSlug,
                                allSources = allSources,
                                catalogItem = catalogItem,
                                fallbackSourceName = fallback?.name,
                            ),
                        )
                    }
                    return@onSuccess
                }

                if (!localSource.enabled) {
                    reportLoadingStatus()
                    mutableState.update {
                        it.copy(
                            pendingSourceSetup = MobilePendingSourceSetup(
                                media = media,
                                reason = MobileSourceSetupReason.DISABLED,
                                sourceId = localSource.id,
                                sourceName = localSource.name,
                                localSource = localSource,
                                allSources = allSources,
                                fallbackSourceName = fallback?.name,
                            ),
                        )
                    }
                    return@onSuccess
                }

                val sessionKey = localSource.authSessionSource?.takeIf(String::isNotBlank) ?: localSource.id
                val needsAuth = (localSource.hasAuth || media.preferredSourceRequiresAuth) &&
                    sessionKey !in authedIds &&
                    localSource.id !in authedIds

                if (needsAuth) {
                    reportLoadingStatus()
                    mutableState.update {
                        it.copy(
                            pendingSourceSetup = MobilePendingSourceSetup(
                                media = media,
                                reason = MobileSourceSetupReason.AUTH_REQUIRED,
                                sourceId = localSource.id,
                                sourceName = localSource.name,
                                localSource = localSource,
                                allSources = allSources,
                                fallbackSourceName = fallback?.name,
                            ),
                        )
                    }
                    return@onSuccess
                }

                // Ready to play!
                mutableState.update { it.copy(pendingSourceSetup = null) }
            }
        }
    }

    private fun reportLoadingStatus() {
        viewModelScope.launch {
            runCatching {
                api.sendRoomPlayback(
                    RoomPlaybackRequestDto(action = "player_status", playerStatus = "loading"),
                )
            }
        }
    }

    private fun mutate(block: suspend () -> String?) {
        if (mutableState.value.busy) return
        viewModelScope.launch {
            mutableState.update { it.copy(busy = true, error = null, notice = null) }
            runCatching { block() }
                .onSuccess { msg ->
                    mutableState.update { it.copy(busy = false, notice = msg) }
                }
                .onFailure { err ->
                    if (err is CancellationException) throw err
                    mutableState.update {
                        it.copy(busy = false, error = err.message ?: "Erro ao executar ação.")
                    }
                }
        }
    }

    override fun onCleared() {
        pollJob?.cancel()
        queueSearchJob?.cancel()
        gifSearchJob?.cancel()
        super.onCleared()
    }

    companion object {
        private const val POLL_INTERVAL_MS = 1_800L
    }
}
