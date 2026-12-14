package dev.kyl8.waluna.mobile.ui.watch

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.data.external.ExternalContentStore
import dev.kyl8.waluna.mobile.data.external.aliases
import dev.kyl8.waluna.mobile.data.external.sourceInfoFallback
import dev.kyl8.waluna.mobile.data.external.toAnimeBundle
import dev.kyl8.waluna.mobile.data.settings.WalunaSettingsStore
import dev.kyl8.waluna.mobile.domain.model.SourceEpisode
import dev.kyl8.waluna.mobile.player.NativeEpisode
import dev.kyl8.waluna.mobile.player.NativePlayerOpenPayload
import dev.kyl8.waluna.mobile.player.NativeSubtitle
import dev.kyl8.waluna.mobile.player.buildNativeQualityOptions
import dev.kyl8.waluna.mobile.player.extractSourceSkips
import dev.kyl8.waluna.mobile.player.resolveEpisodeTitle
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

class ExternalWatchViewModel(
    private val selectionKey: String,
    initialEpisode: Double,
    private val api: WalunaApiClient,
    private val store: ExternalContentStore,
    private val settingsStore: WalunaSettingsStore,
) : ViewModel(), WatchController {
    private val mutableState = MutableStateFlow(WatchSourceState(targetEpisode = initialEpisode))
    override val state: StateFlow<WatchSourceState> = mutableState.asStateFlow()

    init { load() }

    override fun load() {
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(loading = true, message = null)
            runCatching {
                val settings = settingsStore.get()
                if (!settings.content.enableStreaming) error("O streaming está desativado. Ative-o em Configurações para assistir.")
                var selection = store.get(selectionKey) ?: error("Resultado externo expirou. Pesquise novamente.")
                if (selection.info == null) {
                    val response = runCatching { api.externalInfo(selection.item) }.getOrNull()
                    val info = response?.data?.takeIf { response.ok } ?: selection.item.sourceInfoFallback()
                    val episodes = api.externalEpisodes(selection.item.sourceId, info)
                    if (!episodes.ok) error(episodes.error ?: "A source não retornou episódios.")
                    store.update(selectionKey, info, episodes.episodes)
                    selection = store.get(selectionKey) ?: error("O resultado externo não está mais disponível.")
                }
                selection
            }.onSuccess { selection ->
                val source = runCatching { api.enabledStreamingSources().data.firstOrNull { it.id == selection.item.sourceId } }.getOrNull()
                mutableState.value = mutableState.value.copy(
                    loading = false,
                    bundle = selection.toAnimeBundle(),
                    sources = listOfNotNull(source),
                    selectedSourceId = selection.item.sourceId,
                    sourceEpisodes = selection.episodes.sortedBy(SourceEpisode::number),
                    sourceDirectoryStack = emptyList(),
                    message = if (selection.episodes.isEmpty()) "Nenhum episódio encontrado nesta source." else null,
                )
            }.onFailure {
                val sourceName = mutableState.value.sources.firstOrNull()?.name ?: "source"
                mutableState.value = mutableState.value.copy(loading = false, message = sourceFailureMessage(it.message, sourceName))
            }
        }
    }

    override fun selectSource(sourceId: String) = load()

    override fun openDirectory(directory: SourceEpisode) {
        if (!directory.isDirectoryEntry) {
            play(directory)
            return
        }
        val current = mutableState.value
        val selection = store.get(selectionKey) ?: return
        viewModelScope.launch {
            mutableState.value = current.copy(loading = true, message = null)
            runCatching {
                api.sourceDirectoryEpisodes(selection.item.sourceId, directory, current.targetEpisode).also {
                    if (!it.ok) error(it.error ?: "Não foi possível abrir esta pasta.")
                }
            }.onSuccess { response ->
                val entries = response.episodes.sortedWith(
                    compareByDescending<SourceEpisode>(SourceEpisode::isDirectoryEntry).thenBy(SourceEpisode::number),
                )
                mutableState.value = current.copy(
                    loading = false,
                    sourceEpisodes = entries,
                    sourceDirectoryStack = current.sourceDirectoryStack + SourceDirectoryFrame(directory.title, current.sourceEpisodes),
                    message = if (entries.isEmpty()) "Esta pasta não contém episódios reproduzíveis." else null,
                )
            }.onFailure {
                val sourceName = current.sources.firstOrNull()?.name ?: selection.item.sourceId
                mutableState.value = current.copy(loading = false, message = sourceFailureMessage(it.message, sourceName))
            }
        }
    }

    override fun closeDirectory() {
        val current = mutableState.value
        val previous = current.sourceDirectoryStack.lastOrNull() ?: return
        mutableState.value = current.copy(
            sourceEpisodes = previous.entries,
            sourceDirectoryStack = current.sourceDirectoryStack.dropLast(1),
            message = null,
        )
    }

    override fun play(episode: SourceEpisode?) {
        val current = mutableState.value
        if (current.resolving) return
        val selection = store.get(selectionKey) ?: return
        val info = selection.info ?: return
        val files = current.sourceEpisodes.filterNot(SourceEpisode::isDirectoryEntry)
        val selected = episode ?: files.minByOrNull { kotlin.math.abs(it.number - current.targetEpisode) }
            ?: current.sourceEpisodes.firstOrNull(SourceEpisode::isDirectoryEntry)
            ?: return
        val bundle = current.bundle ?: return
        viewModelScope.launch {
            mutableState.value = current.copy(resolving = true, message = null)
            runCatching {
                val settings = settingsStore.get()
                val aliases = info.aliases().ifEmpty { selection.item.result.aliases }
                val effectiveEpisode = if (selected.isDirectoryEntry) current.targetEpisode else selected.number
                val resolved = api.resolveSourceStream(
                    selection.item.sourceId,
                    bundle.anime.displayTitle,
                    aliases,
                    0,
                    selected,
                    settings.content.preferredAudio,
                    targetEpisodeNumber = effectiveEpisode,
                )
                if (!resolved.ok || resolved.url.isNullOrBlank()) error(resolved.error ?: "A source não retornou um stream reproduzível.")
                val stream = resolved.streams.firstOrNull { it.url == resolved.url } ?: resolved.streams.firstOrNull()
                val (qualityOptions, selectedQualityId) = buildNativeQualityOptions(resolved) { url ->
                    api.relativeServerPath(url)
                }
                val sourceSkips = extractSourceSkips(resolved.streams)
                val path = api.relativeServerPath(resolved.url)
                val nativeEpisodes = if (selected.isDirectoryEntry) {
                    val count = (bundle.anime.episodes ?: 0).coerceAtLeast(effectiveEpisode.toInt())
                    (1..count).map { number ->
                        NativeEpisode(
                            id = "external-episode-$number",
                            number = number.toDouble(),
                            numberDisplay = number.toString(),
                            title = "Episódio $number",
                        )
                    }
                } else files.map { value ->
                    val resolvedTitle = resolveEpisodeTitle(null, value.number, value.title)
                        ?: "Episódio ${formatExternalEpisode(value.number)}"
                    NativeEpisode(
                        id = value.id,
                        number = value.number,
                        numberDisplay = formatExternalEpisode(value.number),
                        title = resolvedTitle,
                        image = value.poster,
                    )
                }
                NativePlayerOpenPayload(
                    playbackId = NativePlayerOpenPayload.buildPlaybackId("external", selection.item.sourceId, selected.id, System.currentTimeMillis()),
                    anilistId = bundle.anime.anilistId,
                    malId = bundle.anime.malId,
                    searchTitle = bundle.anime.titles?.romaji?.takeIf(String::isNotBlank) ?: bundle.anime.displayTitle,
                    sourceId = selection.item.sourceId,
                    poster = bundle.anime.posterUrl,
                    banner = bundle.anime.backdropUrl,
                    totalEpisodes = nativeEpisodes.size,
                    streamPath = path,
                    modeHint = if (stream?.streamType.equals("hls", ignoreCase = true) || path.contains(".m3u8")) "hls" else "auto",
                    title = bundle.anime.displayTitle,
                    episodeTitle = if (selected.isDirectoryEntry) {
                        "Episódio ${formatExternalEpisode(effectiveEpisode)}"
                    } else {
                        resolveEpisodeTitle(null, selected.number, selected.title)
                            ?: "Episódio ${formatExternalEpisode(selected.number)}"
                    },
                    autoplay = settings.playback.autoplay,
                    episodes = nativeEpisodes,
                    currentEpisodeIndex = nativeEpisodes.indexOfFirst { it.number == effectiveEpisode }.coerceAtLeast(0),
                    subtitles = stream?.subtitles.orEmpty().mapIndexedNotNull { index, subtitle ->
                        runCatching { api.relativeServerPath(subtitle.url) }.getOrNull()?.let { subtitlePath ->
                            NativeSubtitle(
                                id = "external-sub-$index",
                                label = subtitle.label ?: subtitle.lang ?: "Legenda ${index + 1}",
                                language = subtitle.lang,
                                src = subtitlePath,
                                kind = subtitle.format,
                            )
                        }
                    },
                    selectedQualityId = selectedQualityId,
                    qualities = qualityOptions,
                    sourceSkips = sourceSkips,
                )
            }.onSuccess { mutableState.value = mutableState.value.copy(resolving = false, playerRequest = it) }
                .onFailure {
                    val sourceName = current.sources.firstOrNull()?.name ?: selection.item.sourceId
                    mutableState.value = mutableState.value.copy(resolving = false, message = sourceFailureMessage(it.message, sourceName))
                }
        }
    }

    override fun playerOpened() {
        mutableState.value = mutableState.value.copy(playerRequest = null)
    }

    override fun playIndex(index: Int) {
        val current = mutableState.value
        val playable = current.sourceEpisodes.filterNot(SourceEpisode::isDirectoryEntry)
        val directories = current.sourceEpisodes.filter(SourceEpisode::isDirectoryEntry)
        if (playable.isNotEmpty()) {
            playable.getOrNull(index)?.let(::play)
        } else if (directories.isNotEmpty()) {
            mutableState.value = current.copy(targetEpisode = (index + 1).toDouble())
            play(directories.first())
        }
    }
}

private fun formatExternalEpisode(value: Double): String = if (value % 1.0 == 0.0) value.toInt().toString() else value.toString()
