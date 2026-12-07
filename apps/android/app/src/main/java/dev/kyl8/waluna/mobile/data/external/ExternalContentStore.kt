package dev.kyl8.waluna.mobile.data.external

import dev.kyl8.waluna.mobile.domain.model.ExternalSearchItem
import dev.kyl8.waluna.mobile.domain.model.SourceEpisode
import kotlinx.serialization.json.JsonObject
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

data class ExternalContentSelection(
    val item: ExternalSearchItem,
    val info: JsonObject? = null,
    val episodes: List<SourceEpisode> = emptyList(),
)

/** Ephemeral hand-off matching the former Web navigation map; no duplicate persistent cache. */
class ExternalContentStore {
    private val selections = ConcurrentHashMap<String, ExternalContentSelection>()

    fun save(item: ExternalSearchItem): String = UUID.randomUUID().toString().also {
        selections[it] = ExternalContentSelection(item)
    }

    fun get(key: String): ExternalContentSelection? = selections[key]

    fun update(key: String, info: JsonObject, episodes: List<SourceEpisode>) {
        selections.computeIfPresent(key) { _, current -> current.copy(info = info, episodes = episodes) }
    }

    fun remove(key: String) {
        selections.remove(key)
    }

    fun clear() {
        selections.clear()
    }
}
