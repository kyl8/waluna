package dev.kyl8.waluna.mobile.ui.common

sealed interface UiState<out T> {
    data object Loading : UiState<Nothing>
    data class Content<T>(val value: T, val refreshing: Boolean = false) : UiState<T>
    data object Empty : UiState<Nothing>
    data class Error(val message: String, val offline: Boolean = false) : UiState<Nothing>
}

fun Throwable.userMessage(): String = message?.takeIf(String::isNotBlank) ?: "Não foi possível carregar agora."
