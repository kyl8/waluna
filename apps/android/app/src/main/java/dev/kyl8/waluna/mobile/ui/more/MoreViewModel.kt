package dev.kyl8.waluna.mobile.ui.more

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.domain.model.UserProfile
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

class MoreViewModel(private val api: WalunaApiClient) : ViewModel() {
    private val mutableProfile = MutableStateFlow<UserProfile?>(null)
    val profile: StateFlow<UserProfile?> = mutableProfile.asStateFlow()

    init {
        viewModelScope.launch { runCatching { api.activeProfile() }.onSuccess { mutableProfile.value = it } }
    }
}
