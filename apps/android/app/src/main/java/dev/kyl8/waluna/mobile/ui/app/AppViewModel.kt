package dev.kyl8.waluna.mobile.ui.app

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.network.ServerAddress
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.core.network.WalunaServerDiscovery
import dev.kyl8.waluna.mobile.data.external.ExternalContentStore
import dev.kyl8.waluna.mobile.data.local.WalunaPreferences
import dev.kyl8.waluna.mobile.data.settings.WalunaSettingsStore
import dev.kyl8.waluna.mobile.domain.model.ProfileAvatarGroup
import dev.kyl8.waluna.mobile.domain.model.ProfilesResponse
import dev.kyl8.waluna.mobile.domain.model.UserProfile
import dev.kyl8.waluna.mobile.domain.repository.WalunaRepository
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

sealed interface AppState {
    data object Discovering : AppState
    data class ServerOffline(
        val retrying: Boolean = false,
        val lastAddress: String = "",
        val error: String? = null,
    ) : AppState
    data class ChooseProfile(
        val profiles: ProfilesResponse,
        val avatarGroups: List<ProfileAvatarGroup> = emptyList(),
    ) : AppState
    data class Welcome(val profile: UserProfile) : AppState
    data object Ready : AppState
}

class AppViewModel(
    private val preferences: WalunaPreferences,
    private val api: WalunaApiClient,
    private val discovery: WalunaServerDiscovery,
    private val repository: WalunaRepository,
    private val settingsStore: WalunaSettingsStore,
    private val externalStore: ExternalContentStore,
) : ViewModel() {
    private val _state = MutableStateFlow<AppState>(AppState.Discovering)
    val state: StateFlow<AppState> = _state.asStateFlow()

    private val _activeProfile = MutableStateFlow<UserProfile?>(null)
    val activeProfile: StateFlow<UserProfile?> = _activeProfile.asStateFlow()

    private var discoveryJob: Job? = null

    init {
        discoveryJob = viewModelScope.launch {
            preferences.migrateLegacyServerIfNeeded()
            discoverAndConnect(initial = true)
        }
    }

    fun retryDiscovery(silent: Boolean = false) {
        if (discoveryJob?.isActive == true) return
        discoveryJob = viewModelScope.launch {
            discoverAndConnect(initial = false, silent = silent)
        }
    }

    fun connectManual(raw: String) {
        discoveryJob?.cancel()
        discoveryJob = viewModelScope.launch {
            bootstrap(raw, allowHostProbe = true)
        }
    }

    fun refreshActiveProfile() {
        viewModelScope.launch {
            runCatching { repository.profiles() }
                .onSuccess { response ->
                    _activeProfile.value = response.data.firstOrNull { it.id == response.activeProfileId }
                        ?: response.data.firstOrNull()
                }
        }
    }

    fun selectProfile(id: String) {
        viewModelScope.launch {
            runCatching { repository.activateProfile(id) }
                .onSuccess { profile ->
                    _activeProfile.value = profile
                    _state.value = AppState.Ready
                }
                .onFailure { error ->
                    val current = _state.value as? AppState.ChooseProfile
                    _state.value = current ?: AppState.ServerOffline(error = error.message)
                }
        }
    }

    fun createProfile(name: String, avatar: String?, accentColor: String?) {
        if (name.isBlank()) return
        viewModelScope.launch {
            runCatching { repository.createProfile(name.trim(), avatar, accentColor).let { repository.activateProfile(it.id) } }
                .onSuccess { profile ->
                    _activeProfile.value = profile
                    _state.value = AppState.Welcome(profile)
                }
                .onFailure {
                    val current = _state.value as? AppState.ChooseProfile ?: return@onFailure
                    _state.value = current
                }
        }
    }

    fun disconnect() {
        discoveryJob?.cancel()
        discoveryJob = viewModelScope.launch {
            preferences.disconnect()
            repository.clearSessionCache()
            settingsStore.clearSession()
            externalStore.clear()
            _activeProfile.value = null
            discoverAndConnect(initial = true)
        }
    }

    fun completeWelcome() {
        if (_state.value is AppState.Welcome) _state.value = AppState.Ready
    }

    private suspend fun discoverAndConnect(initial: Boolean, silent: Boolean = false) {
        val prefs = preferences.state.first()
        val saved = prefs.serverUrl
        if (initial) {
            _state.value = AppState.Discovering
        } else if (!silent) {
            _state.value = AppState.ServerOffline(retrying = true, lastAddress = saved)
        }

        val allSaved = buildSet {
            addAll(prefs.savedServerUrls)
            if (saved.isNotBlank()) add(saved)
        }
        val discovered = discovery.discoverAll(savedUrls = allSaved)
        val best = dev.kyl8.waluna.mobile.core.network.ServerSelectionPolicy.chooseBest(
            candidates = discovered,
            mode = prefs.serverSelectionMode,
            preferredUrl = saved,
        )
        val foundUrl = best?.url ?: discovery.discover(saved, mode = prefs.serverSelectionMode, savedUrls = allSaved)
        if (foundUrl == null) {
            if (_state.value is AppState.Discovering || _state.value is AppState.ServerOffline) {
                _state.value = AppState.ServerOffline(retrying = false, lastAddress = saved)
            }
            return
        }
        if (best != null) {
            preferences.setActiveServerMeta(
                url = best.url,
                name = best.name,
                origin = best.origin.shortLabel,
                pingMs = best.pingMs?.toInt(),
            )
        }
        bootstrap(foundUrl)
    }

    private suspend fun bootstrap(raw: String, allowHostProbe: Boolean = false) {
        val current = _state.value
        if (current is AppState.ServerOffline) {
            _state.value = current.copy(retrying = true, error = null, lastAddress = raw)
        }
        runCatching {
            val parsed = ServerAddress.parse(raw)
            repository.clearSessionCache()
            settingsStore.clearSession()
            externalStore.clear()
            val target = validateOrProbeManual(parsed, allowHostProbe)
            val health = discovery.probeHealth(target, saved = true)
            preferences.setActiveServerMeta(
                url = target,
                name = health.name,
                origin = health.origin.shortLabel,
                pingMs = health.pingMs?.toInt(),
            )
            coroutineScope {
                val profiles = async { repository.profiles() }
                val avatars = async { runCatching { repository.profileAvatars().data }.getOrDefault(emptyList()) }
                profiles.await() to avatars.await()
            }
        }.onSuccess { (profiles, avatars) ->
            // Fast-path: jump straight into Home when a profile is already active or only one exists.
            val autoProfile = profiles.data.firstOrNull { it.id == profiles.activeProfileId }
                ?: profiles.data.singleOrNull()
            if (autoProfile != null && !profiles.isFirstEntry) {
                if (autoProfile.id != profiles.activeProfileId) {
                    runCatching { repository.activateProfile(autoProfile.id) }
                }
                _activeProfile.value = autoProfile
                _state.value = AppState.Ready
            } else {
                _state.value = AppState.ChooseProfile(profiles, avatars)
            }
        }.onFailure { error ->
            if (error is CancellationException) throw error
            _state.value = AppState.ServerOffline(
                retrying = false,
                lastAddress = raw,
                error = error.message,
            )
        }
    }

    private suspend fun validateOrProbeManual(parsed: String, allowHostProbe: Boolean): String {
        return try {
            api.validate(parsed)
            parsed
        } catch (error: Throwable) {
            if (!allowHostProbe) throw error
            val uri = runCatching { java.net.URI(parsed) }.getOrNull() ?: throw error
            val host = uri.host?.takeIf(String::isNotBlank) ?: throw error
            val preferredPort = uri.port.takeIf { it > 0 }
            val probed = discovery.probeHost(host, preferredPort) ?: throw error
            api.validate(probed)
            probed
        }
    }
}
