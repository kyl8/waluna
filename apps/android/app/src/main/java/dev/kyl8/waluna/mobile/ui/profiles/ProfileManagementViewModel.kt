package dev.kyl8.waluna.mobile.ui.profiles

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.domain.model.AnilistConflictItemDto
import dev.kyl8.waluna.mobile.domain.model.AnilistSyncStatusDto
import dev.kyl8.waluna.mobile.domain.model.ApiKeyStatusDto
import dev.kyl8.waluna.mobile.domain.model.ConnectAnilistAuthRequest
import dev.kyl8.waluna.mobile.domain.model.CosmeticPackItemDto
import dev.kyl8.waluna.mobile.domain.model.CosmeticPackSummaryDto
import dev.kyl8.waluna.mobile.domain.model.ProfileAvatarGroup
import dev.kyl8.waluna.mobile.domain.model.ProfileBannerGroupDto
import dev.kyl8.waluna.mobile.domain.model.ProfileBannerSearchItemDto
import dev.kyl8.waluna.mobile.domain.model.ProfileMutationRequest
import dev.kyl8.waluna.mobile.domain.model.ProfileStatsDto
import dev.kyl8.waluna.mobile.domain.model.ProfilesResponse
import dev.kyl8.waluna.mobile.domain.model.ResolveConflictsRequest
import dev.kyl8.waluna.mobile.domain.model.UpsertAnilistSyncRequest
import dev.kyl8.waluna.mobile.domain.model.UserProfile
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepository
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class ProfileManagementState(
    val loading: Boolean = true,
    val busy: Boolean = false,
    val uploadingMedia: Boolean = false,
    val response: ProfilesResponse? = null,
    val avatarGroups: List<ProfileAvatarGroup> = emptyList(),
    val bannerGroups: List<ProfileBannerGroupDto> = emptyList(),
    val syncingPacks: Boolean = false,
    val activeStats: ProfileStatsDto? = null,
    val anilistSync: AnilistSyncStatusDto? = null,
    val anilistConflicts: List<AnilistConflictItemDto> = emptyList(),
    val syncBusy: Boolean = false,
    val syncError: String? = null,
    val cosmeticPacks: List<CosmeticPackSummaryDto> = emptyList(),
    val cosmeticItems: List<CosmeticPackItemDto> = emptyList(),
    val cosmeticsBusy: Boolean = false,
    val cosmeticsFeedback: String? = null,
    val error: String? = null,
) {
    val activeProfile: UserProfile?
        get() = response?.data?.firstOrNull { it.id == response.activeProfileId } ?: response?.data?.firstOrNull()
}

class ProfileManagementViewModel(
    private val repository: WalunaRepository,
    private val api: WalunaApiClient,
) : ViewModel() {
    private val mutableState = MutableStateFlow(ProfileManagementState())
    val state: StateFlow<ProfileManagementState> = mutableState.asStateFlow()

    init { load() }

    fun load() {
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(loading = true, error = null)
            runCatching {
                coroutineScope {
                    val profiles = async { repository.profiles() }
                    val avatars = async { runCatching { repository.profileAvatars().data }.getOrDefault(emptyList()) }
                    val banners = async { runCatching { api.profileBanners().data }.getOrDefault(emptyList()) }
                    val profileRes = profiles.await()
                    val activeId = profileRes.activeProfileId.ifBlank { profileRes.data.firstOrNull()?.id.orEmpty() }
                    val stats = async { if (activeId.isNotBlank()) runCatching { api.profileStats(activeId) }.getOrNull() else null }
                    val sync = async { if (activeId.isNotBlank()) runCatching { api.anilistSyncStatus(activeId) }.getOrNull() else null }
                    val conflicts = async { if (activeId.isNotBlank()) runCatching { api.anilistConflicts(activeId) }.getOrDefault(emptyList()) else emptyList() }
                    ProfileManagementState(
                        loading = false,
                        response = profileRes,
                        avatarGroups = avatars.await(),
                        bannerGroups = banners.await(),
                        activeStats = stats.await(),
                        anilistSync = sync.await(),
                        anilistConflicts = conflicts.await(),
                        cosmeticPacks = mutableState.value.cosmeticPacks,
                        cosmeticItems = mutableState.value.cosmeticItems,
                    )
                }
            }.onSuccess { mutableState.value = it }
                .onFailure { mutableState.value = mutableState.value.copy(loading = false, error = it.message ?: "Falha ao carregar perfis.") }
        }
    }

    fun activate(id: String) = mutateAndReload {
        repository.activateProfile(id)
    }

    fun create(
        name: String,
        avatar: String?,
        accentColor: String?,
        pendingAvatarBytes: Pair<ByteArray, String>? = null,
        pendingBannerBytes: Pair<ByteArray, String>? = null,
        pendingAvatarFraming: ProfileMediaFraming? = null,
        pendingBannerFraming: ProfileMediaFraming? = null,
    ) = mutateAndReload {
        var created = repository.createProfile(name, avatar, accentColor)
        var framedAvatar: String? = null
        var framedBanner: String? = null
        if (pendingAvatarBytes != null) {
            created = api.uploadProfileMedia(created.id, "avatar", pendingAvatarBytes.first, pendingAvatarBytes.second)
            val uploadedAvatar = created.avatar
            if (!uploadedAvatar.isNullOrBlank() && pendingAvatarFraming != null && !pendingAvatarFraming.isDefault) {
                framedAvatar = serializeProfileMediaFraming(uploadedAvatar, pendingAvatarFraming)
            }
        }
        if (pendingBannerBytes != null) {
            created = api.uploadProfileMedia(created.id, "banner", pendingBannerBytes.first, pendingBannerBytes.second)
            val uploadedBanner = created.banner
            if (!uploadedBanner.isNullOrBlank() && pendingBannerFraming != null && !pendingBannerFraming.isDefault) {
                framedBanner = serializeProfileMediaFraming(uploadedBanner, pendingBannerFraming)
            }
        }
        if (framedAvatar != null || framedBanner != null) {
            repository.updateProfileFull(
                created.id,
                ProfileMutationRequest(
                    avatar = framedAvatar,
                    banner = framedBanner,
                ),
            )
        }
    }

    fun uploadProfileMedia(
        profileId: String,
        kind: String,
        bytes: ByteArray,
        mimeType: String,
        onUploaded: (UserProfile) -> Unit = {},
    ) {
        if (mutableState.value.uploadingMedia) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(uploadingMedia = true, error = null)
            runCatching { api.uploadProfileMedia(profileId, kind, bytes, mimeType) }
                .onSuccess { updated ->
                    mutableState.value = mutableState.value.copy(uploadingMedia = false)
                    onUploaded(updated)
                    load()
                }
                .onFailure {
                    mutableState.value = mutableState.value.copy(
                        uploadingMedia = false,
                        error = it.message ?: "Não foi possível enviar a imagem.",
                    )
                }
        }
    }

    fun update(
        profile: UserProfile,
        name: String,
        avatar: String?,
        accentColor: String?,
        bio: String? = null,
        banner: String? = null,
    ) = mutateAndReload {
        repository.updateProfileFull(
            profile.id,
            ProfileMutationRequest(
                name = name.trim(),
                avatar = avatar?.trim()?.ifBlank { null },
                accentColor = accentColor?.trim()?.ifBlank { null },
                bio = bio?.trim()?.ifBlank { null },
                banner = banner?.trim()?.ifBlank { null },
            ),
        )
    }

    fun syncProfilePack(pluginId: String? = null) {
        if (mutableState.value.syncingPacks) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(syncingPacks = true, error = null)
            runCatching {
                api.triggerProfilePacksSync(pluginId = pluginId, retryFailed = true)
                kotlinx.coroutines.delay(1500)
                val avatars = runCatching { repository.profileAvatars().data }.getOrDefault(mutableState.value.avatarGroups)
                val banners = runCatching { api.profileBanners().data }.getOrDefault(mutableState.value.bannerGroups)
                avatars to banners
            }
                .onSuccess { (avatars, banners) ->
                    mutableState.value = mutableState.value.copy(
                        syncingPacks = false,
                        avatarGroups = avatars,
                        bannerGroups = banners,
                    )
                }
                .onFailure {
                    mutableState.value = mutableState.value.copy(
                        syncingPacks = false,
                        error = it.message ?: "Não foi possível sincronizar o pacote.",
                    )
                }
        }
    }

    suspend fun searchBannersOnline(query: String): Pair<ApiKeyStatusDto, List<ProfileBannerSearchItemDto>> {
        val res = api.searchProfileBanners(query)
        return res.providers to res.data
    }

    fun delete(profile: UserProfile) = mutateAndReload {
        repository.deleteProfile(profile.id)
    }

    fun saveAnilistSync(req: UpsertAnilistSyncRequest) = runSyncAction { profileId ->
        val updated = api.upsertAnilistSync(profileId, req)
        val conflicts = runCatching { api.anilistConflicts(profileId) }.getOrDefault(emptyList())
        mutableState.value = mutableState.value.copy(anilistSync = updated, anilistConflicts = conflicts)
    }

    fun runAnilistSyncNow() = runSyncAction { profileId ->
        val res = api.runAnilistSync(profileId)
        val conflicts = runCatching { api.anilistConflicts(profileId) }.getOrDefault(emptyList())
        val stats = runCatching { api.profileStats(profileId) }.getOrNull()
        mutableState.value = mutableState.value.copy(
            anilistSync = res.status,
            anilistConflicts = conflicts,
            activeStats = stats ?: mutableState.value.activeStats,
        )
    }

    fun connectAnilistToken(token: String, direction: String, policy: String) = runSyncAction { profileId ->
        val updated = api.connectAnilistAuth(
            profileId,
            ConnectAnilistAuthRequest(
                accessToken = token,
                syncDirection = direction,
                conflictPolicy = policy,
            ),
        )
        mutableState.value = mutableState.value.copy(anilistSync = updated)
    }

    fun disconnectAnilistToken() = runSyncAction { profileId ->
        val updated = api.disconnectAnilistAuth(profileId)
        mutableState.value = mutableState.value.copy(anilistSync = updated)
    }

    fun unlinkAnilistSync() = runSyncAction { profileId ->
        api.deleteAnilistSync(profileId)
        val fresh = runCatching { api.anilistSyncStatus(profileId) }.getOrNull()
        mutableState.value = mutableState.value.copy(anilistSync = fresh, anilistConflicts = emptyList())
    }

    fun resolveAnilistConflicts(ids: List<Long>, resolution: String) = runSyncAction { profileId ->
        val res = api.resolveAnilistConflicts(profileId, ResolveConflictsRequest(ids, resolution))
        val remaining = runCatching { api.anilistConflicts(profileId) }.getOrDefault(emptyList())
        mutableState.value = mutableState.value.copy(anilistSync = res.status, anilistConflicts = remaining)
    }

    fun loadCosmeticPacks(enabled: Boolean) {
        if (!enabled) {
            mutableState.value = mutableState.value.copy(
                cosmeticPacks = emptyList(),
                cosmeticItems = emptyList(),
                cosmeticsFeedback = null,
            )
            return
        }
        viewModelScope.launch {
            runCatching { api.cosmeticPacks(includeDisabled = false) }
                .onSuccess { res ->
                    mutableState.value = mutableState.value.copy(
                        cosmeticPacks = if (res.enabled) res.packs else emptyList(),
                        cosmeticItems = if (res.enabled) res.items else emptyList(),
                    )
                }
        }
    }

    fun equipPackDecoration(profileId: String, packId: String, itemId: String) = runCosmeticAction(null) {
        api.equipPackDecoration(profileId, packId, itemId)
        reloadCosmeticsAndProfiles()
    }

    fun uploadCustomDecoration(profileId: String, bytes: ByteArray, mimeType: String) =
        runCosmeticAction("Decoração personalizada aplicada.") {
            api.uploadCustomDecoration(profileId, bytes, mimeType)
            reloadCosmeticsAndProfiles()
        }

    fun unequipDecoration(profileId: String) = runCosmeticAction(null) {
        api.unequipDecoration(profileId)
        reloadCosmeticsAndProfiles()
    }

    fun equipPackNameplate(profileId: String, packId: String, itemId: String) = runCosmeticAction(null) {
        api.equipPackNameplate(profileId, packId, itemId)
        reloadCosmeticsAndProfiles()
    }

    fun uploadCustomNameplate(profileId: String, bytes: ByteArray, mimeType: String) =
        runCosmeticAction("Nameplate personalizado aplicado.") {
            api.uploadCustomNameplate(profileId, bytes, mimeType)
            reloadCosmeticsAndProfiles()
        }

    fun unequipNameplate(profileId: String) = runCosmeticAction(null) {
        api.unequipNameplate(profileId)
        reloadCosmeticsAndProfiles()
    }

    fun equipPackProfileEffect(profileId: String, packId: String, itemId: String) = runCosmeticAction(null) {
        api.equipPackProfileEffect(profileId, packId, itemId)
        reloadCosmeticsAndProfiles()
    }

    fun uploadCustomProfileEffect(profileId: String, bytes: ByteArray, mimeType: String) =
        runCosmeticAction("Efeito de perfil personalizado aplicado.") {
            api.uploadCustomProfileEffect(profileId, bytes, mimeType)
            reloadCosmeticsAndProfiles()
        }

    fun unequipProfileEffect(profileId: String) = runCosmeticAction(null) {
        api.unequipProfileEffect(profileId)
        reloadCosmeticsAndProfiles()
    }

    fun updateProfileTheme(profileId: String, theme: dev.kyl8.waluna.mobile.domain.model.ProfileThemeDto?) =
        runCosmeticAction(null) {
            api.updateProfileTheme(profileId, theme)
            reloadCosmeticsAndProfiles()
        }

    fun updateProfileNameStyle(profileId: String, style: dev.kyl8.waluna.mobile.domain.model.NameStyleDto?) =
        runCosmeticAction(null) {
            api.updateProfileNameStyle(profileId, style)
            reloadCosmeticsAndProfiles()
        }

    private suspend fun reloadCosmeticsAndProfiles(): String? {
        val packsRes = runCatching { api.cosmeticPacks(includeDisabled = false) }.getOrNull()
        val profilesRes = runCatching { repository.profiles() }.getOrNull()
        mutableState.value = mutableState.value.copy(
            response = profilesRes ?: mutableState.value.response,
            cosmeticPacks = if (packsRes?.enabled == true) packsRes.packs else emptyList(),
            cosmeticItems = if (packsRes?.enabled == true) packsRes.items else emptyList(),
        )
        return null
    }

    private fun runCosmeticAction(defaultMessage: String?, block: suspend () -> String?) {
        if (mutableState.value.cosmeticsBusy) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(cosmeticsBusy = true, cosmeticsFeedback = null)
            runCatching { block() }
                .onSuccess { overrideMsg ->
                    mutableState.value = mutableState.value.copy(
                        cosmeticsBusy = false,
                        cosmeticsFeedback = overrideMsg ?: defaultMessage,
                    )
                }
                .onFailure {
                    mutableState.value = mutableState.value.copy(
                        cosmeticsBusy = false,
                        cosmeticsFeedback = it.message ?: "Falha ao atualizar cosméticos.",
                    )
                }
        }
    }

    private fun runSyncAction(block: suspend (profileId: String) -> Unit) {
        val profileId = mutableState.value.activeProfile?.id ?: return
        if (mutableState.value.syncBusy) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(syncBusy = true, syncError = null)
            runCatching { block(profileId) }
                .onFailure { mutableState.value = mutableState.value.copy(syncError = it.message ?: "Falha na sincronização.") }
            mutableState.value = mutableState.value.copy(syncBusy = false)
        }
    }

    private fun mutateAndReload(action: suspend () -> Unit) {
        if (mutableState.value.busy) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(busy = true, error = null)
            runCatching { action() }
                .onSuccess {
                    mutableState.value = mutableState.value.copy(busy = false)
                    load()
                }
                .onFailure {
                    mutableState.value = mutableState.value.copy(busy = false, error = it.message ?: "Falha ao atualizar perfil.")
                }
        }
    }
}
