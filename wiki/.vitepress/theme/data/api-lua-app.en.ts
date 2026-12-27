import { lua, p, r, type ApiEntry } from "./api-types";

export const luaAppEntriesEn: ApiEntry[] = [
	lua({
		slug: "waluna-library-snapshot",
		kind: "function",
		module: "waluna.library",
		category: "Library",
		name: "waluna.library.snapshot",
		title: "Full library snapshot",
		signature: "waluna.library.snapshot(): LibrarySnapshot",
		permission: "library:read",
		summary: "Returns all anime entries and recent watch history for the active profile.",
		behavior:
			"Queries the active profile's SQLite database and builds a LibrarySnapshot containing anime (all library items) and history (up to 200 most recent entries). Read failures return empty arrays instead of throwing an error, so treat an empty snapshot as either no data or temporary unavailability.",
		params: [],
		returns: [
			r("array<LibraryAnime>", "Library items for the active profile.", "anime"),
			r("array<LibraryHistoryEntry>", "Up to 200 history records ordered from newest to oldest.", "history"),
		],
		example: `local snapshot = waluna.library.snapshot()
local total = #snapshot.anime
local latest = snapshot.history[1]
if latest then
  waluna.log.info({ title = latest.title, episode = latest.episodeNumber })
end`,
		usage:
			"Use in dashboards, session reports, or export routines that need to cross-reference the full library with watch history in a single call.",
		integration:
			"Mirrors GET /library, which responds with { ok: true, data: LibrarySnapshot }. Queries use the active profile from ProfileManager and the database at <data_dir>/data/waluna.db. Implementation lives in core/src/infra/library/manager.rs and the Lua binding in core/src/plugins/lua_runtime/data_api.rs.",
	}),
	lua({
		slug: "waluna-library-list",
		kind: "function",
		module: "waluna.library",
		category: "Library",
		name: "waluna.library.list",
		title: "List library and history",
		signature: "waluna.library.list(): LibrarySnapshot",
		permission: "library:read",
		summary: "Alias for waluna.library.snapshot with the exact same return value.",
		behavior:
			"Points to the same function as snapshot: returns { anime, history } for the active profile, with up to 200 history entries and empty arrays when reading fails.",
		params: [],
		returns: [
			r("array<LibraryAnime>", "Library items for the active profile.", "anime"),
			r("array<LibraryHistoryEntry>", "Up to 200 history records.", "history"),
		],
		example: `local library = waluna.library.list()
waluna.log.info({ total = #library.anime, history = #library.history })`,
		usage:
			"Use when you prefer a name closer to HTTP GET /library or to preserve compatibility with plugins that already call list.",
		integration:
			"Literally the same closure registered under snapshot in the Lua runtime. There is no difference in permissions, caching, or return format.",
		notes: "Registered as an alias for snapshot in core/src/plugins/lua_runtime/data_api.rs.",
		aliases: ["waluna.library.snapshot"],
	}),
	lua({
		slug: "waluna-library-continue-watching",
		kind: "function",
		module: "waluna.library",
		category: "Library",
		name: "waluna.library.continue_watching",
		title: "List continue watching anime",
		signature: "waluna.library.continue_watching(): array<LibraryAnime>",
		permission: "library:read",
		summary: "Returns items currently in the continue watching list for the active profile.",
		behavior:
			"Selects active-profile records from SQLite that qualify for continue watching and converts each row to LibraryAnime with progress, last episode, and saved position. Returns an empty list on query error.",
		params: [],
		returns: [
			r("array<LibraryAnime>", "In-progress anime entries, including progress, currentEpisode, and lastPositionMs.", "return"),
		],
		example: `local queue = waluna.library.continue_watching()
for _, anime in ipairs(queue) do
  waluna.log.info({ id = anime.anilistId, title = anime.title, ep = anime.currentEpisode })
end`,
		usage:
			"Use in resume widgets, next-episode notifications, or player button actions that need to know what is currently in progress.",
		integration:
			"Equivalent to GET /library/continue-watching, which returns the same records under data. Respects the active profile; after switching profiles with profiles.activate, the next call reads the new profile.",
	}),
	lua({
		slug: "waluna-library-history",
		kind: "function",
		module: "waluna.library",
		category: "Library",
		name: "waluna.library.history",
		title: "Read playback history",
		signature: "waluna.library.history(): array<LibraryHistoryEntry>",
		permission: "library:read",
		summary: "Returns recent playback history entries for the active profile.",
		behavior:
			"Fetches up to 200 records from watch_history for the active profile, ordered from newest to oldest, and converts them to LibraryHistoryEntry with episodeNumber, currentTime, duration, positionMs, durationMs, progressPercent, completed, and watchedAt.",
		params: [],
		returns: [
			r("array<LibraryHistoryEntry>", "Recent history entries with episode and progress data.", "return"),
		],
		example: `local history = waluna.library.history()
local latest = history[1]
if latest and latest.completed then
  waluna.log.info({ title = latest.title, ep = latest.episodeNumber })
end`,
		usage:
			"Use for recent activity feeds, Discord RPC integration, or period-based statistics without loading full library objects.",
		integration:
			"Mirrors GET /library/history. Each record combines anime metadata with episode number, episode title, source, and millisecond timestamps.",
	}),
	lua({
		slug: "waluna-library-favorites",
		kind: "function",
		module: "waluna.library",
		category: "Library",
		name: "waluna.library.favorites",
		title: "List favorites",
		signature: "waluna.library.favorites(): array<LibraryAnime>",
		permission: "library:read",
		summary: "Returns anime marked as favorites in the active profile.",
		behavior:
			"Filters active-profile records with the favorite flag enabled and converts them to LibraryAnime. Returns an empty list on query failure.",
		params: [],
		returns: [
			r("array<LibraryAnime>", "Favorited items, all with favorite set to true.", "return"),
		],
		example: `local favorites = waluna.library.favorites()
waluna.log.info({ total = #favorites })
if favorites[1] then
  waluna.log.info({ first = favorites[1].title })
end`,
		usage:
			"Use in showcases, random rewatch pickers, or UI shortcuts that display only favorited titles.",
		integration:
			"Equivalent to GET /library/favorites. The favorite flag can also be modified via set_favorite, toggle_favorite, patch, or upsert.",
	}),
	lua({
		slug: "waluna-library-planned",
		kind: "function",
		module: "waluna.library",
		category: "Library",
		name: "waluna.library.planned",
		title: "List planned anime",
		signature: "waluna.library.planned(): array<LibraryAnime>",
		permission: "library:read",
		summary: "Returns anime with planned status in the active profile.",
		behavior:
			"Filters active-profile records whose database status is PLANNING and converts them to LibraryAnime. Items that are only favorited without planned status are excluded.",
		params: [],
		returns: [
			r("array<LibraryAnime>", "Items with status planned (PLANNING in SQLite).", "return"),
		],
		example: `local planned = waluna.library.planned()
for _, anime in ipairs(planned) do
  waluna.log.info({ title = anime.title, total = anime.totalEpisodes })
end`,
		usage:
			"Use in watchlists, marathon suggestions, or to pick the next title to display in a plugin command.",
		integration:
			"Mirrors GET /library/planned. New items created via upsert without a status default to planned; set_status and patch can move them to other lists.",
	}),
	lua({
		slug: "waluna-library-get",
		kind: "function",
		module: "waluna.library",
		category: "Library",
		name: "waluna.library.get",
		title: "Get anime from library",
		signature: "waluna.library.get(anilistId: integer): LibraryAnime | nil",
		permission: "library:read",
		summary: "Looks up a library record by AniList ID or internal entry ID.",
		behavior:
			"Searches the active profile using the provided identifier, accepting either anilistId or the internal row ID in library_entries. Returns the matching LibraryAnime or nil if no record exists.",
		params: [
			p("anilistId", "integer", "AniList ID or internal library entry ID.", true),
		],
		returns: [
			r("LibraryAnime | nil", "Full library record, or nil when no item matches the ID.", "return"),
		],
		example: `local anime = waluna.library.get(154587)
if anime then
  waluna.log.info({ progress = anime.episodesWatched, status = anime.status })
else
  waluna.log.warn({ reason = "anime not in library", id = 154587 })
end`,
		usage:
			"Use before updating fields to avoid duplicates, or to display current status in a player button, sidebar, or notification.",
		integration:
			"Matches GET /library/anime/:id. Database read errors also return nil, so cross-check with a list call when verifying absence is critical.",
	}),
	lua({
		slug: "waluna-library-upsert",
		kind: "function",
		module: "waluna.library",
		category: "Library",
		name: "waluna.library.upsert",
		title: "Create or update library anime",
		signature: "waluna.library.upsert(anime: UpsertLibraryAnimeRequest): LibraryAnime",
		permission: "library:write",
		summary: "Inserts a new record or updates an existing one by AniList ID or MAL ID.",
		behavior:
			"Looks up an existing record in the active profile by anilistId or malId. If found, omitted fields are preserved and provided fields are applied; if not found, creates a new record with status planned by default. status accepts canonical names and aliases; the value favorite enables the favorite flag without changing status. score is clamped to 0..10 and rounded to one decimal place. startedAt is set to the current time when status is watching or episodes have been watched; completedAt is set to the current time when status is completed. Returns the saved LibraryAnime.",
		params: [
			p("anilistId", "integer", "AniList ID used as the primary key.", true),
			p("title", "string", "Anime title.", true),
			p("malId", "integer", "MyAnimeList ID used as an alternate key."),
			p("poster", "string", "Cover image URL. Also exposed as coverUrl in the return value."),
			p("banner", "string", "Banner image URL."),
			p("totalEpisodes", "integer", "Total episode count."),
			p("sourceId", "string", "ID of the source associated with the anime."),
			p("status", "watching | planned | completed | paused | dropped | favorite", "Initial or updated status."),
			p("favorite", "boolean", "Marks or unmarks the anime as a favorite."),
			p("score", "number", "Score from 0 to 10, rounded to one decimal place."),
			p("episodesWatched", "integer", "Number of episodes watched."),
			p("rewatchCount", "integer", "Number of rewatches."),
			p("notes", "string", "Personal notes. An empty string preserves existing notes."),
			p("startedAt", "integer", "Start timestamp in milliseconds."),
			p("completedAt", "integer", "Completion timestamp in milliseconds."),
		],
		returns: [
			r("LibraryAnime", "Created or updated record with normalized timestamps and progress.", "return"),
		],
		example: `local anime = waluna.library.upsert({
  anilistId = 154587,
  malId = 52991,
  title = "Sousou no Frieren",
  poster = "https://example.invalid/frieren.jpg",
  totalEpisodes = 28,
  status = "watching",
  episodesWatched = 1,
  score = 9.5
})
waluna.log.info({ saved = anime.anilistId, status = anime.status })`,
		usage:
			"Use to add an anime to the library from a source search result or to sync metadata and status from a plugin command.",
		integration:
			"Corresponds to POST /library/anime. The payload must use the camelCase keys of UpsertLibraryAnimeRequest; unknown keys are ignored by serde. The record is stored under the active profile in <data_dir>/data/waluna.db.",
	}),
	lua({
		slug: "waluna-library-patch",
		kind: "function",
		module: "waluna.library",
		category: "Library",
		name: "waluna.library.patch",
		title: "Update anime fields",
		signature: "waluna.library.patch(anilistId: integer, payload: PatchLibraryAnimeRequest): LibraryAnime",
		permission: "library:write",
		summary: "Applies partial updates to an existing library record.",
		behavior:
			"Finds the anime by AniList ID or internal ID in the active profile and throws the runtime error anime not found in library if missing. The Lua runtime accepts exactly title, poster, banner, totalEpisodes, sourceId, progress, status, and favorite. Inside progress, watchedEpisodes sets progress to the highest watched episode, currentEpisode and episodeTitle update the current episode, sourceEpisode stores the source episode ID, and currentTime and duration are converted from seconds to milliseconds. Setting status to completed advances progress to totalEpisodes when lower. Returns the updated LibraryAnime.",
		params: [
			p("anilistId", "integer", "AniList ID or internal entry ID.", true),
			p("payload", "PatchLibraryAnimeRequest", "Object containing the fields to update.", true),
			p("payload.title", "string", "New title."),
			p("payload.poster", "string", "New cover image URL, stored in coverUrl."),
			p("payload.banner", "string", "New banner image URL."),
			p("payload.totalEpisodes", "integer", "New total episode count."),
			p("payload.sourceId", "string", "New associated source ID."),
			p("payload.progress", "LibraryProgress", "Progress object with watchedEpisodes, currentEpisode, episodeTitle, sourceEpisode, currentTime, duration, completed, and started."),
			p("payload.status", "watching | planned | completed | paused | dropped | favorite", "New status."),
			p("payload.favorite", "boolean", "Marks or unmarks as favorite."),
		],
		returns: [
			r("LibraryAnime", "Updated record after the transaction commits.", "return"),
		],
		example: `local anime = waluna.library.patch(154587, {
  progress = {
    currentEpisode = 2,
    episodeTitle = "The Dawn",
    currentTime = 420,
    duration = 1440
  },
  status = "watching",
  favorite = true
})
waluna.log.info({ episode = anime.currentEpisode, favorite = anime.favorite })`,
		usage:
			"Use for targeted edits, such as saving exact episode playback time or updating status and favorite without resending the full object.",
		integration:
			"Mirrors PATCH /library/anime/:id, though the Lua binding keeps the reduced PatchLibraryAnimeRequest contract for compatibility. Extra HTTP patch fields such as score and notes are not applied here; use upsert to update them.",
		notes: "The payload is validated by serde; type errors throw invalid library patch payload: <detail>.",
	}),
	lua({
		slug: "waluna-library-set-status",
		kind: "function",
		module: "waluna.library",
		category: "Library",
		name: "waluna.library.set_status",
		title: "Change anime status",
		signature: "waluna.library.set_status(anilistId: integer, status: string): LibraryAnime",
		permission: "library:write",
		summary: "Updates only the status of an existing library record.",
		behavior:
			"Normalizes status by trimming and lowercasing: watching, planned or planning, completed or complete, paused or pause, dropped or drop, favorite or favourite. The value favorite enables the favorite flag without changing the current status. Throws invalid library status '<value>' if unrecognized, and anime not found in library if the record does not exist. Returns the updated LibraryAnime.",
		params: [
			p("anilistId", "integer", "AniList ID or internal entry ID.", true),
			p("status", "string", "Target status or accepted parser alias.", true),
		],
		returns: [
			r("LibraryAnime", "Record with the updated status.", "return"),
		],
		example: `local anime = waluna.library.set_status(154587, "completed")
waluna.log.info({ title = anime.title, status = anime.status })`,
		usage:
			"Use in quick UI actions, voice commands, or automations that only need to move an anime between lists.",
		integration:
			"Internally builds a PatchLibraryAnimeRequest containing only status. Corresponds to PATCH /library/anime/:id with { status } and applies the same startedAt, completedAt, and progress rules as patch.",
		notes: "Accepts planned/planning, completed/complete, paused/pause, dropped/drop, and favorite/favourite.",
	}),
	lua({
		slug: "waluna-library-set-favorite",
		kind: "function",
		module: "waluna.library",
		category: "Library",
		name: "waluna.library.set_favorite",
		title: "Set favorite flag",
		signature: "waluna.library.set_favorite(anilistId: integer, favorite: boolean): LibraryAnime",
		permission: "library:write",
		summary: "Explicitly marks or unmarks an anime as a favorite.",
		behavior:
			"Sends a patch containing only favorite and returns the saved record. Throws anime not found in library if the ID does not exist in the active profile.",
		params: [
			p("anilistId", "integer", "AniList ID or internal entry ID.", true),
			p("favorite", "boolean", "true marks as favorite, false clears the flag.", true),
		],
		returns: [
			r("LibraryAnime", "Record with the updated favorite flag.", "return"),
		],
		example: `local anime = waluna.library.set_favorite(154587, true)
waluna.log.info({ title = anime.title, favorite = anime.favorite })`,
		usage:
			"Use when the final state must be idempotent, such as syncing with an external service or reapplying user preferences.",
		integration:
			"Equivalent to PATCH /library/anime/:id with { favorite }. To flip the flag without reading the current state, use toggle_favorite.",
	}),
	lua({
		slug: "waluna-library-toggle-favorite",
		kind: "function",
		module: "waluna.library",
		category: "Library",
		name: "waluna.library.toggle_favorite",
		title: "Toggle favorite flag",
		signature: "waluna.library.toggle_favorite(anilistId: integer): LibraryAnime",
		permission: "library:write",
		summary: "Inverts the favorite flag on an anime record.",
		behavior:
			"Reads the current record, computes the opposite of favorite, and saves it via patch. If the anime does not exist, throws anime not found in library. Returns the LibraryAnime with the updated flag.",
		params: [
			p("anilistId", "integer", "AniList ID or internal entry ID.", true),
		],
		returns: [
			r("LibraryAnime", "Record with favorite inverted.", "return"),
		],
		example: `local anime = waluna.library.toggle_favorite(154587)
waluna.log.info({ title = anime.title, favorite = anime.favorite })`,
		usage:
			"Use in heart buttons or player shortcuts that toggle the state on each click.",
		integration:
			"Performs two database operations: a read followed by a patch. For batch favoriting or avoiding race conditions across concurrent actions, prefer set_favorite with the explicit value.",
	}),
	lua({
		slug: "waluna-library-save-progress",
		kind: "function",
		module: "waluna.library",
		category: "Library",
		name: "waluna.library.save_progress",
		title: "Save playback progress",
		signature: "waluna.library.save_progress(progress: LibraryProgressRequest): LibraryAnime",
		permission: "library:write",
		summary: "Atomically records playback position, episode progress, and watch history.",
		behavior:
			"Runs the scrobbler inside a SQLite transaction. episodeNumber is rounded to an integer and defaults to 1 if invalid or less than 1. positionMs takes precedence over currentTime (seconds); durationMs takes precedence over duration (seconds). An episode is considered completed when completed is true, when position reaches 85% of duration, or when duration exceeds 180 seconds and 120 seconds or fewer remain; in that case progress advances to the max of current progress and episodeNumber, saved position resets to 0, and a history entry is appended only if one does not already exist. Without the completion trigger, only position is updated. Status transitions from planned to watching, and to completed upon reaching totalEpisodes. Returns the updated LibraryAnime.",
		params: [
			p("anilistId", "integer", "AniList ID of the anime.", true),
			p("title", "string", "Anime title.", true),
			p("episodeNumber", "number", "Current episode number.", true),
			p("malId", "integer", "MyAnimeList ID."),
			p("poster", "string", "Cover image URL. Empty string preserves the existing cover."),
			p("banner", "string", "Banner image URL."),
			p("totalEpisodes", "integer", "Total episode count."),
			p("sourceId", "string", "ID of the source providing the episode."),
			p("sourceEpisode", "string", "Episode ID in the source."),
			p("episodeTitle", "string", "Episode title."),
			p("currentTime", "number", "Playback position in seconds."),
			p("duration", "number", "Episode duration in seconds."),
			p("positionMs", "integer", "Playback position in milliseconds, taking precedence over currentTime."),
			p("durationMs", "integer", "Episode duration in milliseconds, taking precedence over duration."),
			p("completed", "boolean", "Forces the episode to be marked as completed."),
		],
		returns: [
			r("LibraryAnime", "Updated record with resulting progress, status, and position.", "return"),
		],
		example: `local anime = waluna.library.save_progress({
  anilistId = 154587,
  title = "Sousou no Frieren",
  poster = "https://example.invalid/frieren.jpg",
  totalEpisodes = 28,
  sourceId = "animefire",
  sourceEpisode = "154587:1",
  episodeNumber = 1,
  episodeTitle = "The Journey's End",
  currentTime = 1320,
  duration = 1440
})
waluna.log.info({ episode = anime.currentEpisode, status = anime.status })`,
		usage:
			"Use inside the on_stream_progress hook or periodic player events to record playback position without duplicating history entries on every tick.",
		integration:
			"Corresponds to POST /library/progress and returns only entry, without the internal ScrobbleResult envelope. History feeds GET /library/history, and the next episode appears in continue_watching.",
		notes: "The completion rule is implemented in should_scrobble inside core/src/infra/library/manager.rs.",
	}),
	lua({
		slug: "waluna-library-delete",
		kind: "function",
		module: "waluna.library",
		category: "Library",
		name: "waluna.library.delete",
		title: "Remove anime from library",
		signature: "waluna.library.delete(anilistId: integer): boolean",
		permission: "library:write",
		summary: "Deletes a library record from the active profile.",
		behavior:
			"Removes the row matching the AniList ID or internal ID in the active profile and returns true if a row was deleted or false if the ID did not exist. Database errors raise a runtime error.",
		params: [
			p("anilistId", "integer", "AniList ID or internal entry ID.", true),
		],
		returns: [
			r("boolean", "true if the record was deleted, false if it did not exist.", "return"),
		],
		example: `local removed = waluna.library.delete(154587)
if removed then
  waluna.log.info({ event = "removed", id = 154587 })
end`,
		usage:
			"Use in cleanup commands, when undoing an incorrect sync, or to let users remove items from the plugin UI.",
		integration:
			"Equivalent to DELETE /library/anime/:id. Deletion removes the row from library_entries; to clear watch history as well, use the library maintenance endpoints.",
	}),
	lua({
		slug: "waluna-sources-list",
		kind: "function",
		module: "waluna.sources",
		category: "Sources",
		name: "waluna.sources.list",
		title: "List all sources",
		signature: "waluna.sources.list(): array<SourceInfo>",
		permission: "sources:read",
		summary: "Returns metadata for all registered sources, enabled or disabled.",
		behavior:
			"Returns all in-memory SourceInfo records sorted by ascending priority and then by name. Each object includes id, name, description, source_type, content_type, status, enabled, priority, media and auth flags, endpoints, icon_url, country, language, version, runtime, and file.",
		params: [],
		returns: [
			r("array<SourceInfo>", "All sources registered in the manager.", "return"),
		],
		example: `local sources = waluna.sources.list()
for _, source in ipairs(sources) do
  waluna.log.info({ id = source.id, enabled = source.enabled, runtime = source.runtime })
end`,
		usage:
			"Use to build source selectors, check which scripts exist before calling search, or detect disabled sources.",
		integration:
			"Mirrors GET /sources. Data comes from the index at sources/index.json and loaded manifests; call reload after editing files.",
	}),
	lua({
		slug: "waluna-sources-list-enabled",
		kind: "function",
		module: "waluna.sources",
		category: "Sources",
		name: "waluna.sources.list_enabled",
		title: "List enabled sources",
		signature: "waluna.sources.list_enabled(): array<SourceInfo>",
		permission: "sources:read",
		summary: "Returns only sources with enabled set to true.",
		behavior:
			"Fetches the priority-and-name-sorted list and keeps only enabled items. Matches the collection used by the app for unified search.",
		params: [],
		returns: [
			r("array<SourceInfo>", "Enabled sources ordered by priority.", "return"),
		],
		example: `local active = waluna.sources.list_enabled()
waluna.log.info({ count = #active })
if active[1] then
  waluna.log.info({ priority = active[1].priority, id = active[1].id })
end`,
		usage:
			"Use in unified search, picker lists, or to verify that at least one source is ready before starting a sync.",
		integration:
			"Equivalent to GET /sources/enabled. The same priority-and-name ordering is used by list and aggregated search.",
	}),
	lua({
		slug: "waluna-sources-get",
		kind: "function",
		module: "waluna.sources",
		category: "Sources",
		name: "waluna.sources.get",
		title: "Get source metadata",
		signature: "waluna.sources.get(sourceId: string): SourceInfo | nil",
		permission: "sources:read",
		summary: "Looks up metadata for a single source by ID.",
		behavior:
			"Queries the in-memory source map and returns the matching SourceInfo or nil if the ID is not registered. Lookup is exact and case-sensitive.",
		params: [
			p("sourceId", "string", "Source ID as declared in its manifest.", true),
		],
		returns: [
			r("SourceInfo | nil", "Source metadata, or nil when the ID does not exist.", "return"),
		],
		example: `local source = waluna.sources.get("animefire")
if source then
  waluna.log.info({ name = source.name, has_auth = source.has_auth })
end`,
		usage:
			"Use to inspect capabilities such as has_auth, content_type, and matching before choosing a search flow or rendering source details in UI.",
		integration:
			"Corresponds to GET /sources/:id. Returns nil instead of 404 for missing IDs. Fields follow the snake_case layout of SourceInfo when converted to Lua.",
	}),
	lua({
		slug: "waluna-sources-search",
		kind: "function",
		module: "waluna.sources",
		category: "Sources",
		name: "waluna.sources.search",
		title: "Search anime in a source",
		signature: "waluna.sources.search(sourceId: string, query: string, options?: { context?, limit? }): { source, query, count, data }",
		permission: "sources:read",
		summary: "Runs the QuickJS script's search method and returns normalized results.",
		behavior:
			"Loads the source, prepares the active profile's auth context, invokes the QuickJS runtime, and normalizes items to SearchResult with id, title, url, poster, year, aliases, sourceId, and raw. Wraps the result in { source, query, count, data }. When options.limit is set, truncates the list after normalization. Runtime errors surface as Lua errors containing only the message.",
		params: [
			p("sourceId", "string", "ID of a registered source.", true),
			p("query", "string", "Search query passed to the source's search method.", true),
			p("options.context", "SourceContext", "Optional context with profileId, anilistId, malId, titles, aliases, year, format, episode, and season."),
			p("options.limit", "integer", "Maximum number of items returned in data."),
		],
		returns: [
			r("string", "ID of the queried source.", "source"),
			r("string", "Search query used.", "query"),
			r("integer", "Number of items in data after applying limit.", "count"),
			r("array<SearchResult>", "Normalized search results from the source.", "data"),
		],
		example: `local res = waluna.sources.search("animefire", "frieren", { limit = 5 })
for _, item in ipairs(res.data) do
  waluna.log.info({ title = item.title, url = item.url, year = item.year })
end`,
		usage:
			"Use in search commands, manual anime-to-source linking screens, or test workflows for a specific source.",
		integration:
			"Equivalent to POST /sources/:id/search with { query, context }. SourceManager caches results by source, version, query, and context; authentication errors detected in QuickJS turn into auth_required and clear the saved session.",
		notes: "limit is optional and applied in memory after the runtime call.",
	}),
	lua({
		slug: "waluna-sources-get-anime",
		kind: "function",
		module: "waluna.sources",
		category: "Sources",
		name: "waluna.sources.get_anime",
		title: "Get anime details from source",
		signature: "waluna.sources.get_anime(sourceId: string, anime: any, options?: { context? }): any",
		permission: "sources:read",
		summary: "Calls the QuickJS getAnime method with the selected anime object.",
		behavior:
			"Serializes the anime object to JSON, prepares context with the active profile's session and auth data, and invokes getAnime in the source runtime. Returns the raw JSON produced by the script without extra normalization, which may be a details object or null.",
		params: [
			p("sourceId", "string", "ID of a registered source.", true),
			p("anime", "any", "Anime object, typically the raw field of a SearchResult or a plugin-built payload.", true),
			p("options.context", "SourceContext", "Optional matching and profile context."),
		],
		returns: [
			r("any", "Raw JSON returned by the source's getAnime method.", "return"),
		],
		example: `local search = waluna.sources.search("animefire", "frieren", { limit = 1 })
local item = search.data[1]
if item then
  local details = waluna.sources.get_anime("animefire", item.raw)
  if details then
    waluna.log.info({ synopsis = details.synopsis })
  end
end`,
		usage:
			"Use when a source exposes extra metadata that does not fit into SearchResult, such as synopsis, genres, or an embedded episode list.",
		integration:
			"Part of the same flow as POST /sources/:id/info, which invokes getInfo. Because getAnime returns the script's raw output, inspect the format expected by the target source before consuming its fields.",
	}),
	lua({
		slug: "waluna-sources-get-episodes",
		kind: "function",
		module: "waluna.sources",
		category: "Sources",
		name: "waluna.sources.get_episodes",
		title: "List anime episodes from source",
		signature: "waluna.sources.get_episodes(sourceId: string, anime: any, options?: { context? }): array<EpisodeResult>",
		permission: "sources:read",
		summary: "Invokes getEpisodes and normalizes the episode list.",
		behavior:
			"Prepares context with the active profile's session and calls getEpisodes in the runtime. Accepts an array of objects, an object with data, episodes, or results, or a map of episode numbers to URLs. Normalizes each item into EpisodeResult with id, number, title, url, season, poster, airDate, and raw, sorts by ascending number, and drops entries without a number. Uses an in-memory cache and can serve stale cached data if the source fails after a prior success. On auth_required, clears the session and propagates the error.",
		params: [
			p("sourceId", "string", "ID of a registered source.", true),
			p("anime", "any", "Anime object accepted by the source's getEpisodes method.", true),
			p("options.context", "SourceContext", "Optional profile and matching context."),
		],
		returns: [
			r("array<EpisodeResult>", "Normalized episodes sorted by episode number.", "return"),
		],
		example: `local search = waluna.sources.search("animefire", "frieren", { limit = 1 })
local item = search.data[1]
if item then
  local episodes = waluna.sources.get_episodes("animefire", item.raw)
  waluna.log.info({ total = #episodes, first = episodes[1].title })
end`,
		usage:
			"Use to build episode pickers, save episode mappings, or verify a source before requesting streams.",
		integration:
			"Equivalent to POST /sources/:id/episodes. Caching is keyed by source, version, anime payload, and context, so repeated calls for the same anime skip QuickJS while the cache entry is valid.",
	}),
	lua({
		slug: "waluna-sources-get-streams",
		kind: "function",
		module: "waluna.sources",
		category: "Sources",
		name: "waluna.sources.get_streams",
		title: "Resolve episode streams",
		signature: "waluna.sources.get_streams(sourceId: string, episode: any, options?: { context? }): array<StreamResult>",
		permission: "sources:read",
		summary: "Invokes getStreams and returns normalized playback options.",
		behavior:
			"Calls getStreams in the runtime with the serialized episode and prepared context. Accepts an object with qualities, a map of quality to URL, or a list of URLs and objects. Normalizes results into StreamResult with id, url, streamType, quality, resolution, title, headers, subtitles, and raw; classifies valid URLs and filters out known unplayable URLs. On auth_required, clears the saved session and propagates the error.",
		params: [
			p("sourceId", "string", "ID of a registered source.", true),
			p("episode", "any", "Episode object, typically the raw field of an EpisodeResult or a plugin-built payload.", true),
			p("options.context", "SourceContext", "Optional profile and matching context."),
		],
		returns: [
			r("array<StreamResult>", "Normalized streams with url, quality, headers, and subtitles when available.", "return"),
		],
		example: `local episodes = waluna.sources.get_episodes("animefire", { id = "154587" })
local first = episodes[1]
if first then
  local streams = waluna.sources.get_streams("animefire", first.raw)
  for _, stream in ipairs(streams) do
    waluna.log.info({ quality = stream.quality, url = stream.url })
  end
end`,
		usage:
			"Use in alternative playback flows, quality diagnostics, or when a plugin needs to pick a stream URL before opening the player.",
		integration:
			"Mirrors POST /sources/:id/streams. Returned URLs may be direct or routed through the core media proxy; normalized headers are used for authenticated playback requests.",
	}),
	lua({
		slug: "waluna-sources-reload",
		kind: "function",
		module: "waluna.sources",
		category: "Sources",
		name: "waluna.sources.reload",
		title: "Reload sources index",
		signature: "waluna.sources.reload(): array<SourceInfo>",
		permission: "sources:write",
		summary: "Re-reads manifests and scripts from the index and returns the updated list.",
		behavior:
			"Reloads the sources index file, validates each manifest, and rebuilds the in-memory source map. Invalidated scripts pick up their new versions, and IDs can be added or removed. Returns the reloaded SourceInfo collection or throws an error if a manifest is invalid. Requires sources:write, unlike read-only source queries.",
		params: [],
		returns: [
			r("array<SourceInfo>", "Sources available after reload, sorted by priority and name.", "return"),
		],
		example: `waluna.sources.reload()
local active = waluna.sources.list_enabled()
waluna.log.info({ active_sources = #active })`,
		usage:
			"Use after editing index.json or scripts during development, or in an admin plugin that refreshes sources without restarting the core.",
		integration:
			"Corresponds to POST /sources/reload. The index resides at sources/index.json inside the data directory, or core/bundled/sources/index.json on first desktop startup.",
		notes: "Requires write permission because it mutates global in-memory source state.",
	}),
	lua({
		slug: "waluna-downloads-list",
		kind: "function",
		module: "waluna.downloads",
		category: "Downloads",
		name: "waluna.downloads.list",
		title: "List active downloads",
		signature: "waluna.downloads.list(): { count, data }",
		permission: "downloads:read",
		summary: "Returns an envelope containing all downloads tracked by the torrent client.",
		behavior:
			"Queries the in-memory librqbit client and wraps the result as { count, data }. Each DownloadInfo includes download_id, magnet_url, progress, status, downloaded, total, name, download_speed, upload_speed, uploaded_total, peers, peers_seen, peers_queued, peers_dead, estimated_seeders, estimated_leechers, age_secs, and eta.",
		params: [],
		returns: [
			r("integer", "Number of downloads in the list.", "count"),
			r("array<DownloadInfo>", "Active and seeding items with transfer metrics.", "data"),
		],
		example: `local res = waluna.downloads.list()
for _, download in ipairs(res.data) do
  waluna.log.info({ id = download.download_id, status = download.status, progress = download.progress })
end`,
		usage:
			"Use in activity panels, speed widgets, or to find a download_id before pausing or removing a torrent.",
		integration:
			"Mirrors GET /torrent/list, whose JSON includes downloads and count alongside ok. State comes from the client in core/src/infra/torrent/client.rs and is restored from the persisted session on startup.",
	}),
	lua({
		slug: "waluna-downloads-status",
		kind: "function",
		module: "waluna.downloads",
		category: "Downloads",
		name: "waluna.downloads.status",
		title: "Check download progress",
		signature: "waluna.downloads.status(id: string): DownloadInfo",
		permission: "downloads:read",
		summary: "Returns the current state of a single download by ID.",
		behavior:
			"Normalizes the ID to lowercase when needed and looks it up in the active downloads map. Refreshes torrent stats before responding and persists the cache when state changes. Throws an error if the ID is inactive or does not exist.",
		params: [
			p("id", "string", "Download ID, typically the info hash or the value returned by downloads.start.", true),
		],
		returns: [
			r("DownloadInfo", "Progress, transfer speeds, peer counts, byte sizes, and ETA for the download.", "return"),
		],
		example: `local state = waluna.downloads.status("0123456789abcdef0123456789abcdef01234567")
if state.progress >= 1 then
  waluna.log.info({ ready = state.name, speed = state.download_speed })
end`,
		usage:
			"Use for UI polling or to announce download completion without fetching the entire download list.",
		integration:
			"Corresponds to GET /torrent/status?id=<id>. downloads.start returns downloadId in the exact format accepted here.",
	}),
	lua({
		slug: "waluna-downloads-start",
		kind: "function",
		module: "waluna.downloads",
		category: "Downloads",
		name: "waluna.downloads.start",
		title: "Start magnet download",
		signature: "waluna.downloads.start(payload: { magnet | url, selectFiles? }): { ok, downloadId, magnet }",
		permission: "downloads:control",
		summary: "Adds a magnet link to the torrent client and returns the created ID.",
		behavior:
			"Reads magnet or falls back to url, trims whitespace, and requires a non-empty string. Setting selectFiles or select_files to true starts the download with an empty file selection so the UI can choose files later; the default false downloads all files. Derives downloadId from the magnet info hash, registers the torrent, and starts progress tracking. Returns { ok: true, downloadId, magnet }.",
		params: [
			p("payload.magnet", "string", "magnet:? link to download.", true),
			p("payload.url", "string", "Fallback for magnet when the link is passed under url."),
			p("payload.selectFiles", "boolean", "When true, starts paused for file selection. Also accepts select_files."),
		],
		returns: [
			r("boolean", "Always true when the torrent is accepted.", "ok"),
			r("string", "Created download ID derived from the info hash.", "downloadId"),
			r("string", "Trimmed magnet string.", "magnet"),
		],
		example: `local started = waluna.downloads.start({
  magnet = "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567",
  selectFiles = false
})
waluna.log.info({ download = started.downloadId })`,
		usage:
			"Use when a source returns a torrent stream or in a manual download command from the plugin UI.",
		integration:
			"Equivalent to POST /torrent/start. The librqbit client adds public trackers and UPnP, starts DHT, and attempts to create a Windows firewall rule. For torrent libraries, the HTTP endpoint also accepts only_files to download specific files.",
		notes: "Throws download magnet is required when neither magnet nor url contains text.",
	}),
	lua({
		slug: "waluna-downloads-pause",
		kind: "function",
		module: "waluna.downloads",
		category: "Downloads",
		name: "waluna.downloads.pause",
		title: "Pause download",
		signature: "waluna.downloads.pause(id: string): boolean",
		permission: "downloads:control",
		summary: "Pauses an active torrent by ID.",
		behavior:
			"Resolves the torrent by download_id, info hash, or numeric ID and calls pause on the librqbit session. Returns true on success; lookup or session failures raise a runtime error.",
		params: [
			p("id", "string", "Download ID or identifier accepted by the session.", true),
		],
		returns: [
			r("boolean", "true when the torrent has been paused.", "return"),
		],
		example: `local paused = waluna.downloads.pause("0123456789abcdef0123456789abcdef01234567")
waluna.log.info({ paused = paused })`,
		usage:
			"Use in download queue pause buttons or when bandwidth is congested and the plugin needs to prioritize streaming.",
		integration:
			"Corresponds to POST /torrents/:id/pause, which responds with { ok: true, downloadId }. While paused, peer counts and speeds remain zero until resume.",
	}),
	lua({
		slug: "waluna-downloads-resume",
		kind: "function",
		module: "waluna.downloads",
		category: "Downloads",
		name: "waluna.downloads.resume",
		title: "Resume download",
		signature: "waluna.downloads.resume(id: string): boolean",
		permission: "downloads:control",
		summary: "Resumes a paused torrent by ID.",
		behavior:
			"Resolves the torrent and unpauses it in the librqbit session. Returns true on success and throws an error when the ID does not exist or the session rejects the operation.",
		params: [
			p("id", "string", "Download ID or identifier accepted by the session.", true),
		],
		returns: [
			r("boolean", "true when the torrent has been resumed.", "return"),
		],
		example: `local resumed = waluna.downloads.resume("0123456789abcdef0123456789abcdef01234567")
waluna.log.info({ resumed = resumed })`,
		usage:
			"Use after temporary pauses or to resume downloads restored from a previous session.",
		integration:
			"Corresponds to POST /torrents/:id/start. If the torrent was restored from the persisted session, the ID can be the info hash shown in downloads.list.",
	}),
	lua({
		slug: "waluna-downloads-remove",
		kind: "function",
		module: "waluna.downloads",
		category: "Downloads",
		name: "waluna.downloads.remove",
		title: "Remove download",
		signature: "waluna.downloads.remove(id: string, trash?: boolean): boolean",
		permission: "downloads:control",
		summary: "Stops and removes a torrent, optionally deleting downloaded files.",
		behavior:
			"Calls stop_download on the client. The client attempts to resolve the identifier as a numeric ID, then as a hash or direct identifier, and finally by torrent name in the session, clearing active state and pending cleanups. Setting trash to true deletes downloaded media files; false keeps them on disk. Returns true on success and throws an error when nothing matches.",
		params: [
			p("id", "string", "Download ID, info hash, or torrent name.", true),
			p("trash", "boolean", "When true, deletes downloaded files. Defaults to false."),
		],
		returns: [
			r("boolean", "true when the download was stopped and removed.", "return"),
		],
		example: `local removed = waluna.downloads.remove("0123456789abcdef0123456789abcdef01234567", true)
waluna.log.info({ removed = removed })`,
		usage:
			"Use in queue removal buttons or to clean up completed downloads the user no longer wants on disk.",
		integration:
			"Corresponds to POST /torrent/stop with { id, trash }. Also clears the streaming pre-buffer cache and notifies the WebSocket hub of the removal while the client is active.",
		notes: "trash is optional and defaults to false when omitted.",
	}),
	lua({
		slug: "waluna-settings-get",
		kind: "function",
		module: "waluna.settings",
		category: "Settings",
		name: "waluna.settings.get",
		title: "Read setting by path",
		signature: "waluna.settings.get(path?: string): any",
		permission: "settings:read",
		summary: "Reads a setting value using a dot-separated path, or the entire settings object.",
		behavior:
			"Loads settings by merging app defaults with the value persisted under waluna_settings_v2. Without an argument, returns the full object. With path, traverses dot-separated segments and returns the matching value or null if any segment is missing.",
		params: [
			p("path", "string", "Dot-separated path, such as content.preferredAudio or playback.autoplay."),
		],
		returns: [
			r("any", "Value at the given path, the full settings object, or null when missing.", "return"),
		],
		example: `local audio = waluna.settings.get("content.preferredAudio")
local autoplay = waluna.settings.get("playback.autoplay")
waluna.log.info({ audio = audio, autoplay = autoplay })`,
		usage:
			"Use to honor user preferences before building URLs, selecting an audio track, or deciding whether playback should start automatically.",
		integration:
			"Reads the same settings table row used by GET /app/settings. Defaults include content.hideAdultContent, content.preferredAudio, content.enableStreaming, playback.autoplay, playback.trailerPreviews, and torrent.provider.",
	}),
	lua({
		slug: "waluna-settings-all",
		kind: "function",
		module: "waluna.settings",
		category: "Settings",
		name: "waluna.settings.all",
		title: "Read all settings",
		signature: "waluna.settings.all(): object",
		permission: "settings:read",
		summary: "Returns the complete effective settings object.",
		behavior:
			"Loads defaults and applies the JSON persisted under waluna_settings_v2. Returns a Lua table containing all content, playback, and torrent sections.",
		params: [],
		returns: [
			r("object", "Complete effective settings object.", "return"),
		],
		example: `local config = waluna.settings.all()
waluna.log.info({ audio = config.content.preferredAudio, autoplay = config.playback.autoplay })`,
		usage:
			"Use when a plugin needs to inspect multiple sections at once, such as in a diagnostics screen or a config export command.",
		integration:
			"Equivalent to calling get without a path. Matches the shape returned by GET /app/settings and the keys consumed by the frontend.",
	}),
	lua({
		slug: "waluna-settings-patch",
		kind: "function",
		module: "waluna.settings",
		category: "Settings",
		name: "waluna.settings.patch",
		title: "Merge settings",
		signature: "waluna.settings.patch(payload: object): object",
		permission: "settings:write",
		summary: "Deep-merges a patch into settings and persists the result.",
		behavior:
			"Loads current settings, applies a recursive deep_merge on objects while replacing primitives and arrays, saves the JSON to waluna_settings_v2, and returns the resulting full object. Unlike HTTP PATCH /app/settings, the Lua binding does not restrict keys to content and playback.",
		params: [
			p("payload", "object", "Partial object to merge into current settings.", true),
		],
		returns: [
			r("object", "Full settings object after merging and persisting.", "return"),
		],
		example: `local config = waluna.settings.patch({
  playback = { autoplay = false },
  content = { preferredAudio = "dub" }
})
waluna.log.info({ autoplay = config.playback.autoplay })`,
		usage:
			"Use in plugin preference screens or for batch updates when several settings change together.",
		integration:
			"Changes are visible to GET /app/settings and other plugins on the next read. Because the Lua runtime applies no key whitelist, validate types and values before calling patch.",
		notes: "Serialization or SQLite write failures raise a runtime error.",
	}),
	lua({
		slug: "waluna-settings-set",
		kind: "function",
		module: "waluna.settings",
		category: "Settings",
		name: "waluna.settings.set",
		title: "Set value at path",
		signature: "waluna.settings.set(path: string, value: any): object",
		permission: "settings:write",
		summary: "Writes a single value at a dot-separated path.",
		behavior:
			"Splits path by dots, ignores empty segments, and requires at least one valid segment. Creates intermediate objects when missing and replaces the final segment with value. If an intermediate level is not an object, it is replaced with an empty object. Persists and returns the updated full settings object.",
		params: [
			p("path", "string", "Dot-separated key path to set.", true),
			p("value", "any", "New JSON-serializable value.", true),
		],
		returns: [
			r("object", "Full settings object after writing.", "return"),
		],
		example: `local config = waluna.settings.set("playback.trailerPreviews", false)
waluna.log.info({ trailers = config.playback.trailerPreviews })`,
		usage:
			"Use to toggle a single preference without constructing the full nested object.",
		integration:
			"Equivalent to patching a single path. An empty path throws settings path is required; any non-object intermediate segment is recreated as an object.",
		notes: "Persists the full JSON under waluna_settings_v2 in the SQLite settings table.",
	}),
	lua({
		slug: "waluna-profiles-list",
		kind: "function",
		module: "waluna.profiles",
		category: "Profiles",
		name: "waluna.profiles.list",
		title: "List profiles",
		signature: "waluna.profiles.list(): array<UserProfile>",
		permission: "profiles:read",
		summary: "Returns all registered profiles in creation order.",
		behavior:
			"Queries the profiles table ordered by ascending created_at and converts each row to UserProfile with id, name, avatar, accentColor, createdAt, updatedAt, preferences, and playback. Returns an empty list on query error.",
		params: [],
		returns: [
			r("array<UserProfile>", "Registered profiles, including the default profile.", "return"),
		],
		example: `local profiles = waluna.profiles.list()
for _, profile in ipairs(profiles) do
  waluna.log.info({ id = profile.id, name = profile.name, avatar = profile.avatar })
end`,
		usage:
			"Use to build profile switchers, display who is active, or pick an ID before calling activate.",
		integration:
			"Mirrors GET /profiles, which also returns activeProfileId and isFirstEntry. Data is stored in the profiles table of <data_dir>/data/waluna.db.",
	}),
	lua({
		slug: "waluna-profiles-get-active",
		kind: "function",
		module: "waluna.profiles",
		category: "Profiles",
		name: "waluna.profiles.get_active",
		title: "Get active profile",
		signature: "waluna.profiles.get_active(): UserProfile | nil",
		permission: "profiles:read",
		summary: "Returns the currently selected profile, or nil if missing.",
		behavior:
			"Reads the in-memory active_profile_id, fetches the matching row, and returns UserProfile. Returns nil if the active profile no longer exists in the database.",
		params: [],
		returns: [
			r("UserProfile | nil", "Active profile, or nil when the record is not found.", "return"),
		],
		example: `local active = waluna.profiles.get_active()
if active then
  waluna.log.info({ profile = active.name, language = active.preferences.language })
end`,
		usage:
			"Use to identify the current profile before querying library or playback preferences, or to render the profile avatar in your UI.",
		integration:
			"Corresponds to GET /profiles/active, which returns 404 when no active profile exists. Switching profiles with activate takes effect immediately on the next call.",
	}),
	lua({
		slug: "waluna-profiles-create",
		kind: "function",
		module: "waluna.profiles",
		category: "Profiles",
		name: "waluna.profiles.create",
		title: "Create profile",
		signature: "waluna.profiles.create(payload: CreateProfileRequest): UserProfile",
		permission: "profiles:write",
		summary: "Creates a new profile with a name, avatar, and optional preferences.",
		behavior:
			"Validates the trimmed name (1 to 32 characters), generates a unique lowercase ID containing letters, digits, hyphens, and underscores up to 16 characters, and appends a numeric suffix on collision. If accentColor is omitted, picks the first unused palette color. Missing preferences and playback fields fall back to app defaults. Returns the saved UserProfile.",
		params: [
			p("payload.name", "string", "Profile name, 1 to 32 characters.", true),
			p("payload.avatar", "string", "Avatar ID or URL."),
			p("payload.accentColor", "string", "Accent color in oklch or CSS format."),
			p("payload.preferences", "ProfilePreferences", "Language, subtitles, audio, autoplay, skipIntro, and matureContent."),
			p("payload.playback", "ProfilePlayback", "Preferred quality, player, and subtitle style."),
		],
		returns: [
			r("UserProfile", "Created profile with id, timestamps, and applied defaults.", "return"),
		],
		example: `local profile = waluna.profiles.create({
  name = "Marathon",
  avatar = "waluna://avatar/default",
  preferences = { language = "en-US", autoplay = true, skipIntro = true }
})
waluna.log.info({ created = profile.id, color = profile.accentColor })`,
		usage:
			"Use in onboarding flows or when a shared-profile plugin needs to provision a guest profile.",
		integration:
			"Equivalent to POST /profiles. The new profile is not activated automatically; call activate with the returned id. Empty names or names longer than 32 characters throw an error.",
		notes: "The request is deserialized with lua.from_value and accepts the camelCase keys of CreateProfileRequest.",
	}),
	lua({
		slug: "waluna-profiles-update",
		kind: "function",
		module: "waluna.profiles",
		category: "Profiles",
		name: "waluna.profiles.update",
		title: "Update profile",
		signature: "waluna.profiles.update(id: string, payload: UpdateProfileRequest): UserProfile",
		permission: "profiles:write",
		summary: "Applies partial updates to an existing profile.",
		behavior:
			"Finds the profile by ID and updates only the fields present in payload. name follows the same 1 to 32 character validation rule. To clear avatar or accentColor, pass null explicitly for that key. When provided, preferences and playback replace the entire subobject. Updates updatedAt and persists. Throws an error if the profile does not exist.",
		params: [
			p("id", "string", "ID of the profile to update.", true),
			p("payload.name", "string", "New profile name."),
			p("payload.avatar", "string | null", "New avatar, or null to clear."),
			p("payload.accentColor", "string | null", "New accent color, or null to clear."),
			p("payload.preferences", "ProfilePreferences", "Complete replacement preferences object."),
			p("payload.playback", "ProfilePlayback", "Complete replacement playback object."),
		],
		returns: [
			r("UserProfile", "Updated profile with refreshed updatedAt.", "return"),
		],
		example: `local profile = waluna.profiles.update("marathon", {
  name = "Sunday Session",
  accentColor = "oklch(0.72 0.14 252)"
})
waluna.log.info({ id = profile.id, name = profile.name })`,
		usage:
			"Use in profile edit screens or to sync language and playback preferences from external settings.",
		integration:
			"Corresponds to PATCH /profiles/:id. Send the full preferences or playback object when updating them, since those subobjects are replaced rather than merged.",
		notes: "Throws invalid profile update payload: <detail> when payload does not match UpdateProfileRequest.",
	}),
	lua({
		slug: "waluna-profiles-activate",
		kind: "function",
		module: "waluna.profiles",
		category: "Profiles",
		name: "waluna.profiles.activate",
		title: "Activate profile",
		signature: "waluna.profiles.activate(id: string): UserProfile",
		permission: "profiles:write",
		summary: "Sets the given profile as active and persists the selection.",
		behavior:
			"Verifies that the profile exists, switches the active ID in memory, and writes active_profile_id to the settings table. Returns the activated UserProfile. Subsequent library calls, source sessions, and profile queries use this ID.",
		params: [
			p("id", "string", "ID of the profile to activate.", true),
		],
		returns: [
			r("UserProfile", "Profile that is now active.", "return"),
		],
		example: `local profile = waluna.profiles.activate("marathon")
waluna.log.info({ active = profile.name, id = profile.id })`,
		usage:
			"Use for quick profile switching, kid profiles, or separate testing and daily-use profiles.",
		integration:
			"Equivalent to POST /profiles/:id/activate. The selection persists across restarts via active_profile_id and also scopes source sessions and library queries.",
	}),
	lua({
		slug: "waluna-profiles-delete",
		kind: "function",
		module: "waluna.profiles",
		category: "Profiles",
		name: "waluna.profiles.delete",
		title: "Delete profile",
		signature: "waluna.profiles.delete(id: string): boolean",
		permission: "profiles:write",
		summary: "Removes a profile while preventing deletion of the default profile.",
		behavior:
			"Rejects id equal to default with the error Cannot delete default profile. Removes the profile row and returns true if it existed or false otherwise. If the deleted profile was active, activates the oldest remaining profile and updates active_profile_id; if none remain, falls back to default.",
		params: [
			p("id", "string", "ID of the profile to delete.", true),
		],
		returns: [
			r("boolean", "true if the profile existed and was removed, false if it did not exist.", "return"),
		],
		example: `local removed = waluna.profiles.delete("guest")
if removed then
  local active = waluna.profiles.get_active()
  waluna.log.info({ active = active and active.id or "default" })
end`,
		usage:
			"Use in profile management screens or cleanup routines for temporary profiles created by plugins.",
		integration:
			"Corresponds to DELETE /profiles/:id. Profiles are removed from the profiles table, while library and history rows tied to that ID remain in the database and reappear if a profile with the same ID is recreated.",
		notes: "Attempting to delete default throws a runtime error instead of returning false.",
	}),
	lua({
		slug: "waluna-profiles-register-avatar-manifest",
		kind: "function",
		module: "waluna.profiles",
		category: "Profiles",
		name: "waluna.profiles.register_avatar_manifest",
		title: "Register avatar manifest",
		signature: "waluna.profiles.register_avatar_manifest(file?: string): integer",
		permission: "profiles:avatars",
		summary: "Reads an avatar JSON file inside the plugin directory and registers its groups.",
		behavior:
			"Uses file or defaults to avatars.json, validates that the path is relative and stays within the plugin directory, reads and parses the JSON. Accepts a list of groups, an object { groups: [...] }, or a single group object. Normalizes titles and avatars, populates sourcePlugin with the plugin ID, drops groups without a title or avatars, and replaces the plugin's previously registered groups in the registry. Returns the total number of registered avatars.",
		params: [
			p("file", "string", "Relative manifest path inside the plugin directory. Defaults to avatars.json."),
		],
		returns: [
			r("integer", "Total number of valid avatars registered by the plugin.", "return"),
		],
		example: `local total = waluna.profiles.register_avatar_manifest("avatars.json")
waluna.log.info({ avatars = total })`,
		usage:
			"Use inside on_app_start in theme or avatar-pack plugins to expose custom options in the profile picker.",
		integration:
			"Registered groups appear in GET /profiles/avatars and list_avatar_groups. The registry lives in memory and is cleared when the plugin unloads; avatar assets referenced as avatars/file.png are rewritten to /plugins/<id>/avatars/file.png.",
		notes: "Absolute paths or paths containing .. are rejected with avatar manifest must be a file inside the plugin directory.",
	}),
	lua({
		slug: "waluna-profiles-register-avatar-pack",
		kind: "function",
		module: "waluna.profiles",
		category: "Profiles",
		name: "waluna.profiles.register_avatar_pack",
		title: "Register avatar pack",
		signature: "waluna.profiles.register_avatar_pack(file?: string): integer",
		permission: "profiles:avatars",
		summary: "Alias for register_avatar_manifest for avatar packs.",
		behavior:
			"Points to the same function as register_avatar_manifest: reads file or avatars.json inside the plugin directory, validates the manifest, normalizes groups, and returns the registered avatar count.",
		params: [
			p("file", "string", "Relative manifest path inside the plugin directory. Defaults to avatars.json."),
		],
		returns: [
			r("integer", "Total number of valid avatars registered by the plugin.", "return"),
		],
		example: `local total = waluna.profiles.register_avatar_pack("avatars/pack.json")
waluna.log.info({ registered = total })`,
		usage:
			"Use when a plugin organizes assets as an avatar pack and register_avatar_pack reads more clearly in code.",
		integration:
			"Same closure as register_avatar_manifest, exposed under an alternate name on waluna.profiles. No difference in permissions, validation, or storage.",
		notes: "Alias registered in core/src/plugins/lua_runtime/data_api.rs.",
		aliases: ["waluna.profiles.register_avatar_manifest"],
	}),
	lua({
		slug: "waluna-profiles-register-avatar-groups",
		kind: "function",
		module: "waluna.profiles",
		category: "Profiles",
		name: "waluna.profiles.register_avatar_groups",
		title: "Register in-memory avatar groups",
		signature: "waluna.profiles.register_avatar_groups(payload: object | array): integer",
		permission: "profiles:avatars",
		summary: "Registers avatar groups from an already-constructed Lua table.",
		behavior:
			"Converts payload to JSON and accepts an array of groups, an object with a groups key, or a single group. Each group requires title and avatars; each avatar requires id, name, and accent, with sourcePlugin populated automatically. Replaces any groups previously registered by this plugin. Returns the total count of valid avatars.",
		params: [
			p("payload", "object | array", "Single group, list of groups, or { groups = { ... } } object.", true),
			p("payload.title", "string", "Group title.", true),
			p("payload.avatars", "array<{ id, name, accent }>", "Avatars in the group; id and name are required, accent defaults to oklch(0.74 0.13 32).", true),
		],
		returns: [
			r("integer", "Total number of valid avatars registered.", "return"),
		],
		example: `local total = waluna.profiles.register_avatar_groups({
  title = "Classics",
  avatars = {
    { id = "avatars/star.svg", name = "Star", accent = "oklch(0.74 0.13 32)" },
    { id = "avatars/moon.svg", name = "Moon", accent = "oklch(0.72 0.14 252)" }
  }
})
waluna.log.info({ avatars = total })`,
		usage:
			"Use when avatar groups are generated dynamically by the plugin instead of loaded from a static JSON file.",
		integration:
			"Feeds the same registry as register_avatar_manifest and appears in list_avatar_groups and GET /profiles/avatars. IDs prefixed with avatars/ are rewritten to /plugins/<id>/avatars/<file>; absolute URLs and waluna:// URLs are preserved.",
		notes: "Invalid payloads throw invalid avatar groups: <detail> or invalid avatar group: <detail>.",
	}),
	lua({
		slug: "waluna-profiles-list-avatar-groups",
		kind: "function",
		module: "waluna.profiles",
		category: "Profiles",
		name: "waluna.profiles.list_avatar_groups",
		title: "List registered avatar groups",
		signature: "waluna.profiles.list_avatar_groups(): array<ProfileAvatarGroup>",
		permission: "profiles:read or profiles:avatars",
		summary: "Returns all avatar groups provided by plugins.",
		behavior:
			"Iterates the in-memory registry sorted by plugin ID and concatenates each plugin's groups. Each group includes title, avatars, and sourcePlugin. Requires profiles:read or profiles:avatars; without either permission, throws missing plugin permission 'profiles:read'.",
		params: [],
		returns: [
			r("array<ProfileAvatarGroup>", "Avatar groups from all loaded plugins.", "return"),
		],
		example: `local groups = waluna.profiles.list_avatar_groups()
for _, group in ipairs(groups) do
  waluna.log.info({ title = group.title, source = group.sourcePlugin, total = #group.avatars })
end`,
		usage:
			"Use to verify that your avatar pack registered properly, build a custom gallery, or pick an avatar before creating a profile.",
		integration:
			"Mirrors GET /profiles/avatars. The registry only holds groups from plugins loaded in the current session; avatars are served via /plugins/:id/avatars/*path.",
		notes: "The permission check accepts either profiles:read or profiles:avatars, but reports profiles:read in the error message.",
	}),
];
