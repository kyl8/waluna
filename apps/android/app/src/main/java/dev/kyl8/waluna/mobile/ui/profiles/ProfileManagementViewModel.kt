package dev.kyl8.waluna.mobile.ui.profiles

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.domain.model.ProfilesResponse
import dev.kyl8.waluna.mobile.domain.model.UserProfile
import dev.kyl8.waluna.mobile.domain.model.ProfileAvatarGroup
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope

data class ProfileManagementState(
    val loading: Boolean = true,
    val busy: Boolean = false,
    val response: ProfilesResponse? = null,
    val avatarGroups: List<ProfileAvatarGroup> = emptyList(),
    val error: String? = null,
)

class ProfileManagementViewModel(private val repository: WalunaRepository) : ViewModel() {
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
                    profiles.await() to avatars.await()
                }
            }.onSuccess { (profiles, avatars) -> mutableState.value = ProfileManagementState(response = profiles, avatarGroups = avatars, loading = false) }
                .onFailure { mutableState.value = mutableState.value.copy(loading = false, error = it.message ?: "Falha ao carregar perfis.") }
        }
    }

    fun activate(id: String) = mutate { repository.activateProfile(id); repository.profiles() }
    fun create(name: String, avatar: String?, accentColor: String?) = mutate { repository.createProfile(name, avatar, accentColor); repository.profiles() }
    fun update(profile: UserProfile, name: String, avatar: String?, accentColor: String?) = mutate {
        val updated = repository.updateProfile(profile.id, name, avatar, accentColor)
        val current = mutableState.value.response ?: return@mutate repository.profiles()
        current.copy(data = current.data.map { if (it.id == updated.id) updated else it })
    }
    fun delete(profile: UserProfile) = mutate { repository.deleteProfile(profile.id); repository.profiles() }

    private fun mutate(initialLoading: Boolean = false, action: suspend () -> ProfilesResponse) {
        if (mutableState.value.busy) return
        viewModelScope.launch {
            mutableState.value = mutableState.value.copy(loading = initialLoading, busy = !initialLoading, error = null)
            runCatching { action() }
                .onSuccess {
                    mutableState.value = ProfileManagementState(
                        loading = false,
                        busy = false,
                        response = it,
                        avatarGroups = mutableState.value.avatarGroups,
                    )
                }
                .onFailure { mutableState.value = mutableState.value.copy(loading = false, busy = false, error = it.message ?: "Falha ao atualizar perfis.") }
        }
    }
}
