package dev.kyl8.waluna.mobile.domain.model

import kotlinx.serialization.Serializable

@Serializable
data class WalunaPlugin(
    val id: String,
    val name: String,
    val version: String = "",
    val description: String = "",
    val author: String = "",
    val enabled: Boolean = false,
    val runtimeStatus: String = "",
    val lastError: String? = null,
    val permissions: List<String> = emptyList(),
    val hooks: List<String> = emptyList(),
)

@Serializable
data class PluginsResponse(
    val ok: Boolean = false,
    val data: List<WalunaPlugin> = emptyList(),
)
