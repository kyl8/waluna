package dev.kyl8.waluna.mobile.ui.watch

internal fun sourceFailureMessage(message: String?, sourceName: String): String {
    val raw = message.orEmpty().trim()
    return when {
        raw.contains("401", ignoreCase = true) ||
            raw.contains("unauthorized", ignoreCase = true) ||
            raw.contains("sessão", ignoreCase = true) ||
            raw.contains("session", ignoreCase = true) && raw.contains("expir", ignoreCase = true) ->
            "A sessão do $sourceName expirou. Entre novamente nessa source e tente de novo."

        raw.contains("HTTP 5", ignoreCase = true) ||
            raw.contains("Internal Server Error", ignoreCase = true) ->
            "$sourceName está temporariamente indisponível. Tente novamente ou escolha outra source."

        raw.contains("timeout", ignoreCase = true) ||
            raw.contains("timed out", ignoreCase = true) ||
            raw.contains("demorou", ignoreCase = true) ->
            "$sourceName demorou demais para responder. Tente novamente ou escolha outra source."

        raw.isBlank() -> "Não foi possível carregar o conteúdo do $sourceName."

        raw.contains("QuickJS", ignoreCase = true) ||
            raw.contains("eval_script", ignoreCase = true) ||
            raw.contains("converting from js", ignoreCase = true) ||
            raw.contains("error sending request", ignoreCase = true) ||
            raw.contains("StandaloneCoroutine", ignoreCase = true) ||
            raw.lineSequence().any { it.trimStart().startsWith("at ") } ->
            "$sourceName não conseguiu abrir este conteúdo. Tente novamente ou escolha outro release."

        else -> raw
    }
}
