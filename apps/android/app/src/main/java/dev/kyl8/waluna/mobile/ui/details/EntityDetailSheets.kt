package dev.kyl8.waluna.mobile.ui.details

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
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
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.kyl8.waluna.mobile.core.design.PublicaSansRound
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaMotion
import dev.kyl8.waluna.mobile.core.design.WalunaShapes
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.domain.model.AnimeDto
import dev.kyl8.waluna.mobile.domain.model.CharacterDetailDto
import dev.kyl8.waluna.mobile.domain.model.FullLibraryPatchRequest
import dev.kyl8.waluna.mobile.domain.model.LibraryAnime
import dev.kyl8.waluna.mobile.domain.model.StaffDetailDto
import dev.kyl8.waluna.mobile.domain.model.StudioDetailDto
import dev.kyl8.waluna.mobile.ui.components.WalunaBottomSheet
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import dev.kyl8.waluna.mobile.ui.components.WalunaImage
import dev.kyl8.waluna.mobile.ui.components.WalunaPrimaryPill
import dev.kyl8.waluna.mobile.ui.components.WalunaSecondaryPill
import dev.kyl8.waluna.mobile.ui.components.walunaPressable
import dev.kyl8.waluna.mobile.ui.library.WalunaDatePickerField
import java.text.NumberFormat
import java.util.Locale

sealed interface EntitySheetTarget {
    data class Character(val id: Int, val mediaId: Int) : EntitySheetTarget
    data class Staff(val id: Int) : EntitySheetTarget
    data class Studio(val id: Int) : EntitySheetTarget
}

enum class MentionKind(val label: String) {
    CHARACTER("Personagem"),
    STAFF("Criador / Dublador"),
    ANIME("Anime"),
    STUDIO("Estúdio"),
}

data class InlineMention(
    val kind: MentionKind,
    val id: Int,
    val name: String,
    val image: String? = null,
    val subtitle: String? = null,
)

data class MentionPreviewState(
    val mention: InlineMention,
    val loading: Boolean = false,
)

data class EntitySheetState(
    val stack: List<EntitySheetTarget> = emptyList(),
    val loading: Boolean = false,
    val error: String? = null,
    val character: CharacterDetailDto? = null,
    val staff: StaffDetailDto? = null,
    val studio: StudioDetailDto? = null,
    val mentionPreview: MentionPreviewState? = null,
) {
    val current: EntitySheetTarget? get() = stack.lastOrNull()
    val canGoBack: Boolean get() = stack.size > 1
}

@Composable
fun EntityDetailSheet(
    state: EntitySheetState,
    onDismiss: () -> Unit,
    onBack: () -> Unit,
    onOpenCharacter: (Int) -> Unit,
    onOpenStaff: (Int) -> Unit,
    onOpenStudio: (Int) -> Unit,
    onOpenAnime: (Int) -> Unit,
    onPreviewMention: (InlineMention) -> Unit,
    onDismissMentionPreview: () -> Unit,
) {
    if (state.current == null) return
    val uriHandler = LocalUriHandler.current

    WalunaBottomSheet(onDismiss = onDismiss) {
        Box(Modifier.fillMaxWidth()) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 240.dp, max = 640.dp)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 20.dp, vertical = 6.dp),
            ) {
                if (state.canGoBack) {
                    Row(
                        Modifier
                            .padding(bottom = 12.dp)
                            .clip(RoundedCornerShape(WalunaShapes.Pill))
                            .background(Color.White.copy(alpha = 0.06f))
                            .walunaPressable(pressedScale = .95f, onClick = onBack)
                            .padding(horizontal = 12.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        WalunaGlyph(WalunaIcon.BACK, Modifier.size(13.dp), WalunaColors.TextSecondary)
                        Text("Voltar", color = WalunaColors.TextSecondary, style = WalunaTypography.Meta)
                    }
                }

                when {
                    state.loading -> Box(
                        Modifier.fillMaxWidth().height(220.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        CircularProgressIndicator(Modifier.size(26.dp), color = WalunaColors.TextMuted, strokeWidth = 2.dp)
                    }

                    state.error != null -> Text(
                        state.error,
                        color = WalunaColors.Red,
                        style = WalunaTypography.Body,
                        modifier = Modifier.padding(vertical = 24.dp),
                    )

                    state.current is EntitySheetTarget.Character && state.character != null ->
                        CharacterSheetBody(
                            detail = state.character,
                            onPreviewMention = onPreviewMention,
                            onOpenCharacter = onOpenCharacter,
                            onOpenStaff = onOpenStaff,
                            onOpenAnime = onOpenAnime,
                            onOpenUrl = { runCatching { uriHandler.openUri(it) } },
                        )

                    state.current is EntitySheetTarget.Staff && state.staff != null ->
                        StaffSheetBody(
                            detail = state.staff,
                            onPreviewMention = onPreviewMention,
                            onOpenCharacter = onOpenCharacter,
                            onOpenAnime = onOpenAnime,
                            onOpenUrl = { runCatching { uriHandler.openUri(it) } },
                        )

                    state.current is EntitySheetTarget.Studio && state.studio != null ->
                        StudioSheetBody(
                            detail = state.studio,
                            onOpenAnime = onOpenAnime,
                            onOpenUrl = { runCatching { uriHandler.openUri(it) } },
                        )
                }

                if (state.mentionPreview != null) {
                    Spacer(Modifier.height(86.dp))
                }
            }

            // Floating hover-equivalent preview card for tapped inline mentions
            state.mentionPreview?.let { preview ->
                MentionPreviewCard(
                    preview = preview,
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .padding(horizontal = 16.dp, vertical = 6.dp),
                    onDismiss = onDismissMentionPreview,
                    onOpen = {
                        val m = preview.mention
                        onDismissMentionPreview()
                        when (m.kind) {
                            MentionKind.CHARACTER -> onOpenCharacter(m.id)
                            MentionKind.STAFF -> onOpenStaff(m.id)
                            MentionKind.STUDIO -> onOpenStudio(m.id)
                            MentionKind.ANIME -> onOpenAnime(m.id)
                        }
                    },
                )
            }
        }
    }
}

@Composable
private fun MentionPreviewCard(
    preview: MentionPreviewState,
    modifier: Modifier = Modifier,
    onDismiss: () -> Unit,
    onOpen: () -> Unit,
) {
    val m = preview.mention
    Row(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(WalunaColors.SurfaceRaised)
            .walunaPressable(pressedScale = .98f, onClick = onOpen)
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (!m.image.isNullOrBlank()) {
            WalunaImage(
                url = m.image,
                contentDescription = m.name,
                modifier = if (m.kind == MentionKind.ANIME) {
                    Modifier.size(width = 38.dp, height = 52.dp).clip(RoundedCornerShape(7.dp))
                } else {
                    Modifier.size(44.dp).clip(CircleShape)
                },
                contentScale = ContentScale.Crop,
            )
        } else {
            Box(
                Modifier.size(44.dp).clip(CircleShape).background(Color.White.copy(alpha = 0.06f)),
                contentAlignment = Alignment.Center,
            ) {
                if (preview.loading) {
                    CircularProgressIndicator(Modifier.size(16.dp), color = WalunaColors.TextMuted, strokeWidth = 1.8.dp)
                } else {
                    WalunaGlyph(WalunaIcon.PROFILE, Modifier.size(18.dp), WalunaColors.TextFaint)
                }
            }
        }
        Column(Modifier.weight(1f)) {
            Text(m.kind.label.uppercase(), color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
            Text(m.name, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp))
            m.subtitle?.takeIf(String::isNotBlank)?.let { sub ->
                Text(sub, color = WalunaColors.TextMuted, style = WalunaTypography.Micro, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp))
            }
        }
        Text("Abrir", color = WalunaColors.Background, style = WalunaTypography.Micro, modifier = Modifier.clip(RoundedCornerShape(WalunaShapes.Pill)).background(WalunaColors.Accent).padding(horizontal = 10.dp, vertical = 6.dp))
        Box(
            Modifier.size(28.dp).clip(CircleShape).walunaPressable(pressedScale = .9f, onClick = onDismiss),
            contentAlignment = Alignment.Center,
        ) {
            WalunaGlyph(WalunaIcon.CLOSE, Modifier.size(12.dp), WalunaColors.TextFaint)
        }
    }
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
private fun CharacterSheetBody(
    detail: CharacterDetailDto,
    onPreviewMention: (InlineMention) -> Unit,
    onOpenCharacter: (Int) -> Unit,
    onOpenStaff: (Int) -> Unit,
    onOpenAnime: (Int) -> Unit,
    onOpenUrl: (String) -> Unit,
) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        WalunaImage(
            url = detail.image,
            contentDescription = detail.name,
            modifier = Modifier.size(72.dp).clip(CircleShape),
            contentScale = ContentScale.Crop,
        )
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    detail.name,
                    color = WalunaColors.Text,
                    style = WalunaTypography.Title,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                detail.siteUrl?.takeIf(String::isNotBlank)?.let { url ->
                    Box(
                        Modifier.size(28.dp).clip(CircleShape).walunaPressable(pressedScale = .9f) { onOpenUrl(url) },
                        contentAlignment = Alignment.Center,
                    ) {
                        WalunaGlyph(WalunaIcon.EXTERNAL_LINK, Modifier.size(13.dp), WalunaColors.TextFaint)
                    }
                }
            }
            detail.nativeName?.takeIf(String::isNotBlank)?.let {
                Text(it, color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 2.dp))
            }
            FlowRow(
                modifier = Modifier.padding(top = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                normalizeGender(detail.gender)?.let { (icon, label) ->
                    MetaIconPill(icon = icon, label = label)
                }
                detail.age?.takeIf(String::isNotBlank)?.let { age ->
                    MetaIconPill(icon = WalunaIcon.CAKE, label = age)
                }
                detail.favourites?.takeIf { it > 0 }?.let { favs ->
                    MetaIconPill(icon = WalunaIcon.HEART, label = formatCompactCount(favs))
                }
            }
        }
    }

    val knownMentions = remember(detail.id, detail.relatedCharacters, detail.appearances) {
        buildList {
            detail.relatedCharacters
                .filter { it.id > 0 && it.id != detail.id && it.name.isNotBlank() }
                .forEach { ref ->
                    add(InlineMention(MentionKind.CHARACTER, ref.id, ref.name, ref.image, ref.nativeName))
                }
            detail.appearances
                .filter { it.id > 0 && it.title.isNotBlank() }
                .forEach { app ->
                    add(InlineMention(MentionKind.ANIME, app.id, app.title, app.cover, app.year?.toString()))
                }
        }
    }

    if (!detail.description.isNullOrBlank()) {
        AniListRichBio(
            raw = detail.description,
            knownMentions = knownMentions,
            onMentionTap = onPreviewMention,
            onExternalUrl = onOpenUrl,
            modifier = Modifier.padding(top = 16.dp),
        )
    }

    detail.voiceActor?.takeIf { it.id > 0 && it.name.isNotBlank() }?.let { va ->
        Row(
            Modifier
                .padding(top = 16.dp)
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .background(Color.White.copy(alpha = 0.045f))
                .walunaPressable(pressedScale = .98f) { onOpenStaff(va.id) }
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            WalunaImage(va.image, va.name, Modifier.size(40.dp).clip(CircleShape))
            Column(Modifier.weight(1f)) {
                Text(va.name, color = WalunaColors.Text, style = WalunaTypography.CardTitle, maxLines = 1, overflow = TextOverflow.Ellipsis)
                va.nativeName?.takeIf(String::isNotBlank)?.let {
                    Text(it, color = WalunaColors.TextFaint, style = WalunaTypography.Meta, maxLines = 1)
                }
            }
            Text("Voz original", color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
            WalunaGlyph(WalunaIcon.CHEVRON_RIGHT, Modifier.size(13.dp), WalunaColors.TextFaint)
        }
    }

    if (detail.appearances.isNotEmpty()) {
        val items = remember(detail.appearances) {
            detail.appearances.map { app ->
                FilmographyCardItem(
                    id = app.id,
                    title = app.title,
                    subtitle = app.role,
                    image = app.cover,
                    year = app.year,
                    onClick = { onOpenAnime(app.id) },
                )
            }
        }
        FilmographyAccordion(
            title = "Aparições",
            items = items,
            modifier = Modifier.padding(top = 16.dp),
        )
    }
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
private fun StaffSheetBody(
    detail: StaffDetailDto,
    onPreviewMention: (InlineMention) -> Unit,
    onOpenCharacter: (Int) -> Unit,
    onOpenAnime: (Int) -> Unit,
    onOpenUrl: (String) -> Unit,
) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        WalunaImage(detail.image, detail.name, Modifier.size(72.dp).clip(CircleShape))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    detail.name,
                    color = WalunaColors.Text,
                    style = WalunaTypography.Title,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                detail.siteUrl?.takeIf(String::isNotBlank)?.let { url ->
                    Box(
                        Modifier.size(28.dp).clip(CircleShape).walunaPressable(pressedScale = .9f) { onOpenUrl(url) },
                        contentAlignment = Alignment.Center,
                    ) {
                        WalunaGlyph(WalunaIcon.EXTERNAL_LINK, Modifier.size(13.dp), WalunaColors.TextFaint)
                    }
                }
            }
            detail.nativeName?.takeIf(String::isNotBlank)?.let {
                Text(it, color = WalunaColors.TextFaint, style = WalunaTypography.Meta, modifier = Modifier.padding(top = 2.dp))
            }
            FlowRow(
                modifier = Modifier.padding(top = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                normalizeGender(detail.gender)?.let { (icon, label) -> MetaIconPill(icon, label) }
                detail.age?.takeIf { it > 0 }?.let { MetaIconPill(WalunaIcon.CAKE, "$it anos") }
                detail.favourites?.takeIf { it > 0 }?.let { MetaIconPill(WalunaIcon.HEART, formatCompactCount(it)) }
            }
        }
    }

    val links = remember(detail.description) { extractSocialLinks(detail.description) }
    if (links.isNotEmpty()) {
        FlowRow(
            modifier = Modifier.padding(top = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            links.forEach { (label, url) ->
                Row(
                    Modifier
                        .clip(RoundedCornerShape(WalunaShapes.Pill))
                        .background(Color.White.copy(alpha = 0.06f))
                        .walunaPressable(pressedScale = .95f) { onOpenUrl(url) }
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    WalunaGlyph(WalunaIcon.GLOBE, Modifier.size(12.dp), WalunaColors.TextMuted)
                    Text(label, color = WalunaColors.TextSecondary, style = WalunaTypography.Meta)
                }
            }
        }
    }

    val knownMentions = remember(detail.id, detail.voicedCharacters, detail.works) {
        buildList {
            detail.voicedCharacters
                .filter { it.id > 0 && it.name.isNotBlank() }
                .forEach { ch ->
                    add(InlineMention(MentionKind.CHARACTER, ch.id, ch.name, ch.image, ch.animeTitle))
                }
            detail.works
                .filter { it.id > 0 && it.title.isNotBlank() }
                .forEach { work ->
                    add(InlineMention(MentionKind.ANIME, work.id, work.title, work.cover, work.year?.toString()))
                }
        }
    }

    if (!detail.description.isNullOrBlank()) {
        AniListRichBio(
            raw = detail.description,
            knownMentions = knownMentions,
            onMentionTap = onPreviewMention,
            onExternalUrl = onOpenUrl,
            modifier = Modifier.padding(top = 14.dp),
        )
    }

    if (detail.voicedCharacters.isNotEmpty()) {
        val voiced = remember(detail.voicedCharacters) {
            detail.voicedCharacters.map { ch ->
                FilmographyCardItem(
                    id = ch.id,
                    title = ch.name,
                    subtitle = ch.animeTitle,
                    image = ch.image,
                    year = ch.year,
                    onClick = { onOpenCharacter(ch.id) },
                )
            }
        }
        FilmographyAccordion(
            title = "Personagens dublados",
            items = voiced,
            modifier = Modifier.padding(top = 16.dp),
        )
    }

    if (detail.works.isNotEmpty()) {
        val works = remember(detail.works) {
            detail.works.map { work ->
                FilmographyCardItem(
                    id = work.id,
                    title = work.title,
                    subtitle = work.role,
                    image = work.cover,
                    year = work.year,
                    onClick = { onOpenAnime(work.id) },
                )
            }
        }
        FilmographyAccordion(
            title = "Obras",
            items = works,
            modifier = Modifier.padding(top = 10.dp),
        )
    }
}

@Composable
private fun StudioSheetBody(
    detail: StudioDetailDto,
    onOpenAnime: (Int) -> Unit,
    onOpenUrl: (String) -> Unit,
) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(detail.name, color = WalunaColors.Text, style = WalunaTypography.Title)
                detail.siteUrl?.takeIf(String::isNotBlank)?.let { url ->
                    Box(
                        Modifier.size(28.dp).clip(CircleShape).walunaPressable(pressedScale = .9f) { onOpenUrl(url) },
                        contentAlignment = Alignment.Center,
                    ) {
                        WalunaGlyph(WalunaIcon.EXTERNAL_LINK, Modifier.size(13.dp), WalunaColors.TextFaint)
                    }
                }
            }
            Row(
                Modifier.padding(top = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (detail.isAnimationStudio) {
                    Text("Estúdio de animação", color = WalunaColors.TextMuted, style = WalunaTypography.Meta)
                }
                detail.favourites?.takeIf { it > 0 }?.let {
                    MetaIconPill(WalunaIcon.HEART, formatCompactCount(it))
                }
            }
        }
    }

    if (detail.works.isNotEmpty()) {
        val works = remember(detail.works) {
            detail.works.map { work ->
                FilmographyCardItem(
                    id = work.id,
                    title = work.title,
                    subtitle = work.format,
                    image = work.cover,
                    year = work.year,
                    onClick = { onOpenAnime(work.id) },
                )
            }
        }
        FilmographyAccordion(
            title = "Catálogo",
            items = works,
            modifier = Modifier.padding(top = 16.dp),
        )
    }
}

/**
 * Full AniList Markdown + HTML rich bio renderer with:
 * - Real italic (`_Sousou no Frieren_`, `*text*`, `<i>`) and bold (`__text__`, `**text**`, `<b>`)
 * - Tap-to-reveal `~!spoiler!~` blocks
 * - Inline highlighted & clickable mentions for AniList links (character/staff/anime/studio)
 *   and known character/work names in the text
 */
@Composable
private fun AniListRichBio(
    raw: String,
    knownMentions: List<InlineMention>,
    onMentionTap: (InlineMention) -> Unit,
    onExternalUrl: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val segments = remember(raw) { splitSpoilers(normalizeRawAniListText(raw)) }
    var revealedSpoilers by remember(raw) { mutableStateOf(setOf<Int>()) }

    Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        segments.forEachIndexed { idx, segment ->
            if (segment.isSpoiler && idx !in revealedSpoilers) {
                Row(
                    Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .background(Color.White.copy(alpha = 0.06f))
                        .walunaPressable(pressedScale = .97f) { revealedSpoilers = revealedSpoilers + idx }
                        .padding(horizontal = 11.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    WalunaGlyph(WalunaIcon.INFO, Modifier.size(12.dp), WalunaColors.TextMuted)
                    Text("Spoiler · tocar para revelar", color = WalunaColors.TextMuted, style = WalunaTypography.Meta)
                }
            } else {
                val styled = remember(segment.text, knownMentions) {
                    buildRichAnnotatedBio(
                        text = segment.text,
                        knownMentions = knownMentions,
                        onMentionTap = onMentionTap,
                        onExternalUrl = onExternalUrl,
                    )
                }
                if (styled.text.isNotBlank()) {
                    Text(
                        text = styled,
                        color = WalunaColors.TextSecondary,
                        style = WalunaTypography.Body,
                    )
                }
            }
        }
    }
}

private data class BioSegment(val text: String, val isSpoiler: Boolean)

private fun normalizeRawAniListText(raw: String): String = raw
    .replace("\r\n", "\n")
    .replace(Regex("<br\\s*/?>", RegexOption.IGNORE_CASE), "\n")
    .replace(Regex("</p>\\s*<p[^>]*>", RegexOption.IGNORE_CASE), "\n\n")
    .replace(Regex("<(b|strong)[^>]*>", RegexOption.IGNORE_CASE), "**")
    .replace(Regex("</(b|strong)>", RegexOption.IGNORE_CASE), "**")
    .replace(Regex("<(i|em)[^>]*>", RegexOption.IGNORE_CASE), "_")
    .replace(Regex("</(i|em)>", RegexOption.IGNORE_CASE), "_")
    .replace(Regex("<a[^>]+href=[\"']([^\"']+)[\"'][^>]*>([^<]+)</a>", RegexOption.IGNORE_CASE)) { m ->
        "[${m.groupValues[2]}](${m.groupValues[1]})"
    }
    .replace(Regex("<[^>]+>"), "")
    .replace("&amp;", "&")
    .replace("&quot;", "\"")
    .replace("&#39;", "'")
    .replace("&#039;", "'")
    .replace("&lt;", "<")
    .replace("&gt;", ">")
    .replace(Regex("\n{3,}"), "\n\n")
    .trim()

private fun splitSpoilers(text: String): List<BioSegment> {
    val spoilerRegex = Regex("~!([\\s\\S]*?)!~")
    val result = mutableListOf<BioSegment>()
    var cursor = 0
    for (match in spoilerRegex.findAll(text)) {
        if (match.range.first > cursor) {
            val before = text.substring(cursor, match.range.first).trim()
            if (before.isNotEmpty()) result += BioSegment(before, isSpoiler = false)
        }
        val inside = match.groupValues[1].trim()
        if (inside.isNotEmpty()) result += BioSegment(inside, isSpoiler = true)
        cursor = match.range.last + 1
    }
    if (cursor < text.length) {
        val tail = text.substring(cursor).trim()
        if (tail.isNotEmpty()) result += BioSegment(tail, isSpoiler = false)
    }
    return result
}

private val MentionLinkStyle = TextLinkStyles(
    style = SpanStyle(
        color = WalunaColors.Text,
        fontWeight = FontWeight.SemiBold,
        textDecoration = TextDecoration.Underline,
    ),
)

private val ExternalLinkStyle = TextLinkStyles(
    style = SpanStyle(
        color = WalunaColors.TextSecondary,
        textDecoration = TextDecoration.Underline,
    ),
)

private val MarkdownTokenRegex = Regex(
    """\[([^\]]+)]\((https?://[^)\s]+)\)|\*\*([^*]+)\*\*|__([^_]+)__|(?<!\w)_([^_\n]+)_(?!\w)|(?<!\*)\*([^*\n]+)\*(?!\*)""",
)

private fun parseAniListUrlToMention(label: String, url: String): InlineMention? {
    val match = Regex("anilist\\.co/(character|staff|anime|studio)/(\\d+)", RegexOption.IGNORE_CASE).find(url)
        ?: return null
    val id = match.groupValues[2].toIntOrNull() ?: return null
    val kind = when (match.groupValues[1].lowercase()) {
        "character" -> MentionKind.CHARACTER
        "staff" -> MentionKind.STAFF
        "anime" -> MentionKind.ANIME
        "studio" -> MentionKind.STUDIO
        else -> return null
    }
    return InlineMention(kind = kind, id = id, name = label.trim())
}

private fun buildRichAnnotatedBio(
    text: String,
    knownMentions: List<InlineMention>,
    onMentionTap: (InlineMention) -> Unit,
    onExternalUrl: (String) -> Unit,
): AnnotatedString {
    // Build name -> mention lookup sorted by longest match first (includes full name and first name >= 3 chars)
    val lookup = linkedMapOf<String, InlineMention>()
    val candidates = mutableListOf<Pair<String, InlineMention>>()
    for (m in knownMentions) {
        val full = m.name.trim()
        if (full.length >= 3) candidates += full to m
        if (m.kind == MentionKind.CHARACTER) {
            val first = full.split(Regex("\\s+")).firstOrNull().orEmpty()
            if (first.length >= 3 && first != full) candidates += first to m
        }
    }
    candidates.sortedByDescending { it.first.length }.forEach { (key, m) ->
        lookup.putIfAbsent(key.lowercase(Locale.ROOT), m)
    }
    val mentionRegex = if (lookup.isEmpty()) null else {
        val pattern = lookup.keys.joinToString("|") { Regex.escape(it) }
        Regex("(?<![\\p{L}\\p{N}_])($pattern)(?![\\p{L}\\p{N}_])", RegexOption.IGNORE_CASE)
    }

    fun AnnotatedString.Builder.appendWithAutoMentions(chunk: String, extraStyle: SpanStyle? = null) {
        if (mentionRegex == null) {
            if (extraStyle != null) withStyle(extraStyle) { append(chunk) } else append(chunk)
            return
        }
        var pos = 0
        for (match in mentionRegex.findAll(chunk)) {
            if (match.range.first > pos) {
                val plain = chunk.substring(pos, match.range.first)
                if (extraStyle != null) withStyle(extraStyle) { append(plain) } else append(plain)
            }
            val matchedText = match.value
            val target = lookup[matchedText.lowercase(Locale.ROOT)]
            if (target != null) {
                val linkStyle = if (extraStyle != null) {
                    TextLinkStyles(MentionLinkStyle.style!!.merge(extraStyle))
                } else MentionLinkStyle
                withLink(
                    LinkAnnotation.Clickable(
                        tag = "mention:${target.kind}:${target.id}",
                        styles = linkStyle,
                        linkInteractionListener = { onMentionTap(target) },
                    ),
                ) {
                    append(matchedText)
                }
            } else {
                if (extraStyle != null) withStyle(extraStyle) { append(matchedText) } else append(matchedText)
            }
            pos = match.range.last + 1
        }
        if (pos < chunk.length) {
            val tail = chunk.substring(pos)
            if (extraStyle != null) withStyle(extraStyle) { append(tail) } else append(tail)
        }
    }

    return buildAnnotatedString {
        var cursor = 0
        for (match in MarkdownTokenRegex.findAll(text)) {
            if (match.range.first > cursor) {
                appendWithAutoMentions(text.substring(cursor, match.range.first))
            }
            val linkLabel = match.groupValues[1]
            val linkUrl = match.groupValues[2]
            val boldStar = match.groupValues[3]
            val boldUnder = match.groupValues[4]
            val italicUnder = match.groupValues[5]
            val italicStar = match.groupValues[6]

            when {
                linkUrl.isNotEmpty() -> {
                    val cleanLabel = linkLabel.replace(Regex("^[_*]+|[_*]+$"), "").trim().ifBlank { linkLabel }
                    val anilistMention = parseAniListUrlToMention(cleanLabel, linkUrl)
                    if (anilistMention != null) {
                        val enriched = knownMentions.firstOrNull { it.kind == anilistMention.kind && it.id == anilistMention.id }
                            ?: anilistMention
                        withLink(
                            LinkAnnotation.Clickable(
                                tag = "anilist:${enriched.kind}:${enriched.id}",
                                styles = MentionLinkStyle,
                                linkInteractionListener = { onMentionTap(enriched) },
                            ),
                        ) {
                            append(cleanLabel)
                        }
                    } else {
                        withLink(
                            LinkAnnotation.Clickable(
                                tag = "url:$linkUrl",
                                styles = ExternalLinkStyle,
                                linkInteractionListener = { onExternalUrl(linkUrl) },
                            ),
                        ) {
                            append(cleanLabel)
                        }
                    }
                }
                boldStar.isNotEmpty() || boldUnder.isNotEmpty() -> {
                    appendWithAutoMentions(
                        boldStar.ifEmpty { boldUnder },
                        SpanStyle(fontWeight = FontWeight.Bold, color = WalunaColors.Text),
                    )
                }
                italicUnder.isNotEmpty() || italicStar.isNotEmpty() -> {
                    appendWithAutoMentions(
                        italicUnder.ifEmpty { italicStar },
                        SpanStyle(fontStyle = FontStyle.Italic, color = WalunaColors.Text),
                    )
                }
            }
            cursor = match.range.last + 1
        }
        if (cursor < text.length) {
            appendWithAutoMentions(text.substring(cursor))
        }
    }
}

private data class FilmographyCardItem(
    val id: Int,
    val title: String,
    val subtitle: String?,
    val image: String?,
    val year: Int?,
    val onClick: () -> Unit,
)

@Composable
private fun FilmographyAccordion(
    title: String,
    items: List<FilmographyCardItem>,
    modifier: Modifier = Modifier,
) {
    var expanded by remember(title, items.size) { mutableStateOf(false) }
    var selectedYear by remember(title, items.size) { mutableStateOf<Int?>(null) }
    val years = remember(items) { items.mapNotNull { it.year }.distinct().sortedDescending() }
    val filtered = remember(items, selectedYear) {
        if (selectedYear == null) items else items.filter { it.year == selectedYear }
    }
    val rotation by animateFloatAsState(
        targetValue = if (expanded) 180f else 0f,
        animationSpec = WalunaMotion.enterTween(180),
        label = "filmography-chevron",
    )

    Column(modifier.fillMaxWidth()) {
        Row(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(Color.White.copy(alpha = 0.04f))
                .walunaPressable(pressedScale = .985f) { expanded = !expanded }
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                Modifier.weight(1f),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(title, color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                Text(items.size.toString(), color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
            }
            WalunaGlyph(
                WalunaIcon.CHEVRON_DOWN,
                Modifier.size(15.dp).graphicsLayer { rotationZ = rotation },
                WalunaColors.TextMuted,
            )
        }

        // Render directly without expandVertically so Coil 3 never receives 0px height constraints on frame 1.
        if (expanded) {
            Column(Modifier.fillMaxWidth().padding(top = 10.dp)) {
                if (years.isNotEmpty()) {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState())
                            .padding(bottom = 10.dp),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        YearPill("Todos", selectedYear == null) { selectedYear = null }
                        years.forEach { year ->
                            YearPill(year.toString(), selectedYear == year) { selectedYear = year }
                        }
                    }
                }
                LazyRow(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    contentPadding = PaddingValues(bottom = 4.dp),
                ) {
                    items(filtered, key = { "${it.id}:${it.title}:${it.year}" }) { card ->
                        Column(
                            Modifier.width(92.dp).walunaPressable(onClick = card.onClick),
                        ) {
                            WalunaImage(
                                url = card.image,
                                contentDescription = card.title,
                                modifier = Modifier.width(92.dp).height(138.dp).clip(RoundedCornerShape(10.dp)),
                            )
                            Text(
                                card.title,
                                color = WalunaColors.Text,
                                style = WalunaTypography.Meta,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.padding(top = 6.dp),
                            )
                            card.subtitle?.takeIf(String::isNotBlank)?.let { sub ->
                                Text(
                                    sub,
                                    color = WalunaColors.TextFaint,
                                    style = WalunaTypography.Micro,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.padding(top = 2.dp),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun YearPill(label: String, selected: Boolean, onClick: () -> Unit) {
    Text(
        label,
        color = if (selected) WalunaColors.Background else WalunaColors.TextMuted,
        style = WalunaTypography.Meta,
        modifier = Modifier
            .clip(RoundedCornerShape(WalunaShapes.Pill))
            .background(if (selected) WalunaColors.Accent else Color.White.copy(alpha = 0.05f))
            .walunaPressable(pressedScale = .95f, onClick = onClick)
            .padding(horizontal = 11.dp, vertical = 6.dp),
    )
}

@Composable
private fun MetaIconPill(icon: WalunaIcon, label: String) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        WalunaGlyph(icon, Modifier.size(13.dp), WalunaColors.TextMuted)
        Text(label, color = WalunaColors.TextMuted, style = WalunaTypography.Meta)
    }
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
fun LibraryEntryEditorSheet(
    anime: AnimeDto,
    entry: LibraryAnime?,
    saving: Boolean,
    logoUrl: String? = anime.logoUrl,
    onDismiss: () -> Unit,
    onSave: (FullLibraryPatchRequest) -> Unit,
    onRemove: (() -> Unit)?,
) {
    var status by remember(anime.anilistId, entry?.status) { mutableStateOf(entry?.status?.takeIf { it != "favorite" } ?: "watching") }
    var favorite by remember(anime.anilistId, entry?.favorite) { mutableStateOf(entry?.favorite ?: false) }
    var episodesWatched by remember(anime.anilistId, entry?.episodesWatched, entry?.progress) {
        val initial = entry?.episodesWatched
            ?: entry?.progress?.watchedEpisodes?.size
            ?: entry?.progress?.currentEpisode?.toInt()
            ?: 0
        mutableIntStateOf(initial.coerceAtLeast(0))
    }
    var score by remember(anime.anilistId, entry?.score) { mutableDoubleStateOf(entry?.score ?: 0.0) }
    var rewatchCount by remember(anime.anilistId, entry?.rewatchCount) { mutableIntStateOf(entry?.rewatchCount ?: 0) }
    var notes by remember(anime.anilistId, entry?.notes) { mutableStateOf(entry?.notes.orEmpty()) }
    var startedAt by remember(anime.anilistId, entry?.startedAt) { mutableStateOf(entry?.startedAt) }
    var completedAt by remember(anime.anilistId, entry?.completedAt) { mutableStateOf(entry?.completedAt) }

    val statusOptions = listOf(
        "watching" to "Assistindo",
        "completed" to "Completo",
        "planned" to "Planejado",
        "paused" to "Pausado",
        "dropped" to "Dropado",
    )

    WalunaBottomSheet(onDismiss = onDismiss) {
        Column(
            Modifier
                .fillMaxWidth()
                .heightIn(max = 650.dp)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            // Centered anime clearlogo header (fallback to centered title) + favorite toggle, matching Desktop
            Box(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 56.dp),
                contentAlignment = Alignment.Center,
            ) {
                Box(
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 44.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    if (!logoUrl.isNullOrBlank()) {
                        WalunaImage(
                            url = logoUrl,
                            contentDescription = anime.displayTitle,
                            contentScale = ContentScale.Fit,
                            alignment = Alignment.Center,
                            proxyRemote = true,
                            backgroundColor = Color.Transparent,
                            modifier = Modifier
                                .heightIn(max = 60.dp)
                                .fillMaxWidth(),
                        )
                    } else {
                        Text(
                            anime.displayTitle,
                            color = WalunaColors.Text,
                            style = WalunaTypography.Title,
                            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                Box(
                    Modifier
                        .align(Alignment.CenterEnd)
                        .size(36.dp)
                        .clip(CircleShape)
                        .background(if (favorite) Color.White.copy(alpha = 0.12f) else Color.White.copy(alpha = 0.05f))
                        .walunaPressable { favorite = !favorite },
                    contentAlignment = Alignment.Center,
                ) {
                    WalunaGlyph(
                        WalunaIcon.HEART,
                        Modifier.size(16.dp),
                        if (favorite) Color(0xFFFF6B7A) else WalunaColors.TextFaint,
                    )
                }
            }

            // Status pills
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Status", color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    statusOptions.forEach { (key, label) ->
                        val active = status == key
                        Text(
                            label,
                            color = if (active) WalunaColors.Background else WalunaColors.TextMuted,
                            style = WalunaTypography.Meta,
                            modifier = Modifier
                                .clip(RoundedCornerShape(WalunaShapes.Pill))
                                .background(if (active) WalunaColors.Accent else Color.White.copy(alpha = 0.06f))
                                .walunaPressable {
                                    status = key
                                    if (key == "completed" && anime.episodes != null && episodesWatched < anime.episodes) {
                                        episodesWatched = anime.episodes
                                    }
                                }
                                .padding(horizontal = 13.dp, vertical = 8.dp),
                        )
                    }
                }
            }

            // Progress & Score steppers
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Column(
                    Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = 0.04f)).padding(12.dp),
                ) {
                    Text("Episódios", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
                    Row(
                        Modifier.fillMaxWidth().padding(top = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        StepperButton("-") { episodesWatched = (episodesWatched - 1).coerceAtLeast(0) }
                        Text(
                            anime.episodes?.let { "$episodesWatched/$it" } ?: episodesWatched.toString(),
                            color = WalunaColors.Text,
                            style = WalunaTypography.Section,
                        )
                        StepperButton("+") {
                            val cap = anime.episodes ?: 9999
                            episodesWatched = (episodesWatched + 1).coerceAtMost(cap)
                        }
                    }
                }

                Column(
                    Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = 0.04f)).padding(12.dp),
                ) {
                    Text("Nota (0–10)", color = WalunaColors.TextFaint, style = WalunaTypography.Micro)
                    Row(
                        Modifier.fillMaxWidth().padding(top = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        StepperButton("-") { score = ((score - 0.5).coerceAtLeast(0.0)) }
                        Text(
                            if (score <= 0.0) "—" else String.format(Locale.ROOT, "%.1f", score),
                            color = WalunaColors.Text,
                            style = WalunaTypography.Section,
                        )
                        StepperButton("+") { score = ((score + 0.5).coerceAtMost(10.0)) }
                    }
                }
            }

            // Custom Waluna Calendar date pickers (matching Desktop's LibraryDatePicker)
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                WalunaDatePickerField(
                    label = "Data de início",
                    epochMs = startedAt,
                    onChange = { startedAt = it },
                    modifier = Modifier.weight(1f),
                )
                WalunaDatePickerField(
                    label = "Data de conclusão",
                    epochMs = completedAt,
                    onChange = { completedAt = it },
                    modifier = Modifier.weight(1f),
                )
            }

            // Rewatch counter
            Row(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(Color.White.copy(alpha = 0.04f))
                    .padding(horizontal = 14.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Reassistidas", color = WalunaColors.TextSecondary, style = WalunaTypography.Meta, modifier = Modifier.weight(1f))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    StepperButton("-") { rewatchCount = (rewatchCount - 1).coerceAtLeast(0) }
                    Text(rewatchCount.toString(), color = WalunaColors.Text, style = WalunaTypography.Section)
                    StepperButton("+") { rewatchCount += 1 }
                }
            }

            SheetInputField("Anotações", notes, { notes = it }, Modifier.fillMaxWidth(), singleLine = false)

            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                if (entry != null && onRemove != null) {
                    WalunaSecondaryPill(
                        label = "Remover",
                        enabled = !saving,
                        tint = WalunaColors.Red,
                        onClick = onRemove,
                    )
                }
                Spacer(Modifier.weight(1f))
                WalunaSecondaryPill(label = "Cancelar", enabled = !saving, onClick = onDismiss)
                WalunaPrimaryPill(
                    label = if (saving) "Salvando..." else "Salvar",
                    enabled = !saving,
                    onClick = {
                        onSave(
                            FullLibraryPatchRequest(
                                status = status,
                                favorite = favorite,
                                score = score.takeIf { it > 0.0 },
                                episodesWatched = episodesWatched,
                                rewatchCount = rewatchCount,
                                notes = notes.trim(),
                                startedAt = startedAt,
                                completedAt = completedAt,
                            ),
                        )
                    },
                )
            }
        }
    }
}

@Composable
private fun StepperButton(label: String, onClick: () -> Unit) {
    Box(
        Modifier
            .size(32.dp)
            .clip(CircleShape)
            .background(Color.White.copy(alpha = 0.08f))
            .walunaPressable(pressedScale = .9f, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, color = WalunaColors.Text, style = WalunaTypography.Section)
    }
}

@Composable
private fun SheetInputField(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    singleLine: Boolean = true,
) {
    Column(modifier) {
        Text(label, color = WalunaColors.TextFaint, style = WalunaTypography.Meta)
        BasicTextField(
            value = value,
            onValueChange = onChange,
            singleLine = singleLine,
            cursorBrush = SolidColor(WalunaColors.Text),
            textStyle = TextStyle(color = WalunaColors.Text, fontFamily = PublicaSansRound, fontSize = 13.sp),
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 6.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(Color.White.copy(alpha = 0.05f))
                .padding(horizontal = 12.dp, vertical = 11.dp),
            decorationBox = { inner ->
                Box {
                    if (value.isBlank()) {
                        Text(if (singleLine) "—" else "Escreva uma nota...", color = WalunaColors.TextFaint, style = WalunaTypography.Body)
                    }
                    inner()
                }
            },
        )
    }
}

private fun normalizeGender(raw: String?): Pair<WalunaIcon, String>? = when (raw?.trim()?.lowercase()) {
    "male" -> WalunaIcon.MALE to "Homem"
    "female" -> WalunaIcon.FEMALE to "Mulher"
    "non-binary", "nonbinary" -> WalunaIcon.PROFILE to "Não-binário"
    null, "" -> null
    else -> WalunaIcon.PROFILE to raw.trim()
}

private fun formatCompactCount(count: Int): String =
    NumberFormat.getIntegerInstance(Locale.forLanguageTag("pt-BR")).format(count)

private fun extractSocialLinks(raw: String?): List<Pair<String, String>> {
    if (raw.isNullOrBlank()) return emptyList()
    val matches = Regex("https?://[^\\s)\"<>]+").findAll(raw).map { it.value.trimEnd('.', ',', ';') }.distinct().toList()
    return matches.mapNotNull { url ->
        val lower = url.lowercase()
        val label = when {
            "twitter.com" in lower || "x.com" in lower -> "X / Twitter"
            "instagram.com" in lower -> "Instagram"
            "youtube.com" in lower || "youtu.be" in lower -> "YouTube"
            "tiktok.com" in lower -> "TikTok"
            "pixiv.net" in lower -> "Pixiv"
            "anilist.co" in lower -> return@mapNotNull null
            else -> "Site"
        }
        label to url
    }.distinctBy { it.second }.take(5)
}
