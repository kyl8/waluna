---
title: "Lua Plugins: waluna.* Guide & Reference"
description: "Complete Lua 5.4 plugin reference for Waluna: manifest, permissions, on_* vs filter_* hooks, and the full waluna.* API."
---

# Lua Plugins (`waluna.*`): Complete Guide & Reference

Waluna plugins run in **Lua 5.4** inside an isolated sandbox in the Rust core. Unsafe libraries (`io`, `os`, `package`, `debug`, `dofile`, `loadfile`, `load`) are removed; only `coroutine`, `table`, `string`, `utf8`, `math`, and the `waluna.*` table are exposed according to user-approved permissions.

## Sandbox limits

| Limit | Default value |
| --- | --- |
| Lua memory per execution | `4 MiB` |
| Instructions per hook | `50,000,000` (5,000 ticks of 10,000 instructions) |
| Max `on_*` hook duration | `300 s` |
| Max `filter_*` interceptor duration | `400 ms` per plugin |
| Max body size in `waluna.http` | `16 MiB` |

---

## Manifest (`plugin.json`)

```json
{
  "id": "my-plugin",
  "name": "My Plugin",
  "version": "1.0.0",
  "entry": "plugin.lua",
  "description": "Clear description of what this plugin adds to Waluna.",
  "author": "your-handle",
  "enabled": true,
  "priority": 50,
  "platforms": ["desktop"],
  "permissions": [
    "log:write",
    "storage:read",
    "storage:write",
    "http:request",
    "ui:toast",
    "ui:slot",
    "ui:settings"
  ],
  "allow": {
    "domains": ["api.example.com", "*.cdn-example.com"],
    "readPaths": ["$PLUGIN_DIR/data", "$STORAGE_DIR"],
    "writePaths": ["$STORAGE_DIR/exports"]
  },
  "unsafeFlags": [],
  "hooks": [
    "on_app_start",
    "on_stream_started",
    "on_settings_change",
    "on_plugin_disabled",
    "filter_episodes"
  ]
}
```

### Manifest security

- **`permissions`**: calling any `waluna.*` API without its required permission fails with `missing plugin permission '<perm>'`.
- **`allow.domains`**: required for `waluna.http.*`. Accepts exact domains (`"api.aniskip.com"`) or subdomain wildcards (`"*.anilist.co"`). Without declared domains, HTTP requests are blocked unless the plugin declares `"unsafeFlags": ["http:unrestricted"]` (which requires explicit user approval).
- **`allow.readPaths` / `allow.writePaths`**: required for `waluna.fs.*`. Accepts `$PLUGIN_DIR`, `$STORAGE_DIR`, or approved subfolders. Path traversal (`..`) outside allowed roots is blocked.
- **`platforms`**: defines where the plugin can run (`["desktop"]`). Lua plugins are automatically disabled in standalone Mobile builds.
- **`priority`**: integer (default `50`). Lower numbers run first in `filter_*` chains.

---

## Hooks & interceptors

This is the key architectural distinction when building a plugin:

| Kind | Execution | Return value | Best for |
| --- | --- | --- | --- |
| **`on_*` (passive)** | Asynchronous (never blocks the UI). Every plugin receives the event. | Ignored for app control flow (logged/returned in tests). | Discord RPC, saving history, showing toasts, updating badges, registering slots on startup. |
| **`filter_*` (interceptors)** | **Synchronous and chained** in ascending `priority` order (`400 ms` timeout per plugin). | `nil` (keep current payload), **modified table** (replace payload for downstream plugins and app), or **`{ __cancel = true }`** (cancel the operation). | Filtering/reordering episodes, injecting skip segments, enriching metadata, suppressing or editing Discord RPC activity. |

### `on_*` events

- **Lifecycle:** `on_app_start`, `on_settings_change`, `on_plugin_disabled` (always clean up styles, cursors, schedules, and Rich Presence here).
- **Player:** `on_stream_started`, `on_player_pause`, `on_player_resume`, `on_player_ended`, `on_player_seek`, `on_player_timeupdate`, `on_episode_change`, `on_player_track_changed`, `on_player_speed_changed`.
- **App:** `on_page_changed`, `on_profile_changed`, `on_library_updated`, `on_download_started`, `on_download_progress`, `on_download_finished`, `on_source_enabled`, `on_settings_changed`, plus custom hooks from `waluna.schedule.*` and `waluna.ui.*` clicks.

### `filter_*` interceptors

- **`filter_metadata(ctx, payload)`**: intercepts anime metadata before it reaches the details page.
- **`filter_episodes(ctx, payload)`**: intercepts the episode list (e.g. flag fillers, rename titles, filter specials).
- **`filter_streams(ctx, payload)`**: intercepts resolved streams before player selection (e.g. prioritize hosts/resolutions).
- **`filter_playback(ctx, payload)`**: intercepts playback start/updates; if the returned payload includes `skipSegments`, the core registers them automatically.
- **`filter_presence(ctx, payload)`**: intercepts `waluna.discord.set_activity`; returning `{ __cancel = true }` suppresses the Discord update.

```lua
-- Practical filter_* example (chained by priority)
function filter_presence(ctx, payload)
  -- Returning nil keeps the payload untouched
  if not payload or not payload.details then
    return nil
  end

  -- Suppress Discord updates completely in private mode
  if waluna.storage.get("private_mode") == true then
    return { __cancel = true }
  end

  -- Mutate and forward downstream
  payload.state = (payload.state or "") .. " • via Waluna"
  return payload
end
```

---

## `waluna.*` Reference

Every plugin also has access to `waluna.plugin` (`{ id, name, version }`) with no extra permission.

### `waluna.log`

**Permission:** `log:write`

- **Signatures:** `waluna.log.debug(msg)`, `waluna.log.info(msg)`, `waluna.log.warn(msg)`, `waluna.log.error(msg)` (accepts string or serializable table).

```lua
waluna.log.info({ event = "started", plugin = waluna.plugin.id })
```
**Returns:** `nil` (writes to plugin log and appears in the Marketplace/Playground Logs panel).

---

### `waluna.time`

**Permission:** `time:read`

- **Signature:** `waluna.time.now()`

```lua
local ts = waluna.time.now()
```
**Returns:** integer Unix timestamp in seconds (e.g. `1766642400`).

---

### `waluna.storage`

**Permissions:** `storage:read` / `storage:write`

Persistent JSON key-value store isolated in the plugin's data folder.

- **Signatures:**
  - `waluna.storage.get(key)` (`storage:read`)
  - `waluna.storage.set(key, value)` (`storage:write`)

```lua
waluna.storage.set("stats", { episodesWatched = 14, lastAnime = "Frieren" })
local stats = waluna.storage.get("stats")
```
**Returns (`stats`):** `{ episodesWatched = 14, lastAnime = "Frieren" }` (or `nil` if missing).

---

### `waluna.http`

**Permission:** `http:request` (+ `allow.domains`)

- **Signatures:**
  - `waluna.http.request({ url, method?, headers?, body?, timeoutMs? })` (timeout `500` to `30,000 ms`, default `15,000 ms`)
  - `waluna.http.download({ url, headers?, timeoutMs? })` (timeout `500` to `120,000 ms`, default `30,000 ms`)

```lua
local res = waluna.http.request({
  url = "https://api.example.com/v1/status",
  method = "GET",
  headers = { ["accept"] = "application/json" },
  timeoutMs = 8000,
})
```
**Returns (`waluna.http.request`):**
```lua
{
  ok = true,
  status = 200,
  headers = { ["content-type"] = "application/json" },
  body = '{"online":true}',
  json = { online = true }, -- nil if body is not valid JSON
}
```
**Returns (`waluna.http.download`):**
```lua
{
  ok = true,
  status = 200,
  headers = { ["content-type"] = "image/png" },
  bytes = 24810,
  bodyBase64 = "iVBORw0KGgo...",
}
```

---

### `waluna.player`

**Permissions:** `player:read` / `player:control`

- **Read (`player:read`):**
  - `waluna.player.get_state()`
  - `waluna.player.get_tracks()`
- **Control (`player:control`):**
  - `waluna.player.play()`, `waluna.player.pause()`
  - `waluna.player.seek(seconds)`
  - `waluna.player.set_volume(volume)` (`0` to `100`)
  - `waluna.player.set_speed(speed)` (e.g. `1.25`)
  - `waluna.player.next_episode()`, `waluna.player.previous_episode()`
  - `waluna.player.set_subtitle_track(track)`, `waluna.player.set_audio_track(track)`

```lua
local state = waluna.player.get_state()
local tracks = waluna.player.get_tracks()
if state.available then
  waluna.player.seek(90)
end
```
**Returns (`get_state`):**
```lua
{
  available = true,
  snapshot = { ... },
  player = { paused = false, currentTime = 42.5, duration = 1440.0, volume = 80, speed = 1.0 },
  anime = { id = 154587, title = "Sousou no Frieren" },
  episode = { number = 1, title = "The Journey's End" },
  stream = { url = "...", streamType = "hls" },
}
```
**Returns (`get_tracks`):** `{ subtitles = { ... }, audio = { ... }, qualities = { ... } }`.

---

### `waluna.skip`

**Permissions:** `skip:read` / `skip:write` or `player:control`

Registers intro, outro, or recap skip segments in the native player.

- **Signatures:**
  - `waluna.skip.set_segments(segments)` (`skip:write`)
  - `waluna.skip.get_segments()` (`skip:read`)
  - `waluna.skip.clear()` (`skip:write`)

```lua
waluna.skip.set_segments({
  { kind = "op", start = 85.0, ["end"] = 175.0, label = "Skip intro" },
  { kind = "ed", start = 1320.0, ["end"] = 1410.0, label = "Skip outro" },
})
local current = waluna.skip.get_segments()
```
**Returns:** `set_segments` and `clear` return `true`; `get_segments` returns the active segments list.

---

### `waluna.db`

**Permissions:** `db:read` / `db:write`

Private **per-plugin SQLite database** (isolated from Waluna's main database).

- **Signatures:**
  - `waluna.db.exec(sql, params?)` (`db:write`)
  - `waluna.db.query(sql, params?)` (`db:read`)

```lua
waluna.db.exec("CREATE TABLE IF NOT EXISTS notes (anime_id INTEGER PRIMARY KEY, text TEXT)")
waluna.db.exec("INSERT OR REPLACE INTO notes (anime_id, text) VALUES (?, ?)", { 154587, "Masterpiece" })
local rows = waluna.db.query("SELECT anime_id, text FROM notes WHERE anime_id = ?", { 154587 })
```
**Returns (`rows`):**
```lua
{
  { anime_id = 154587, text = "Masterpiece" }
}
```

---

### `waluna.fs`

**Permissions:** `fs:read` / `fs:write` (+ `allow.readPaths` / `allow.writePaths`)

Filesystem access confined to paths declared in the manifest (`$PLUGIN_DIR`, `$STORAGE_DIR`, or approved paths).

- **Signatures:**
  - `waluna.fs.exists(path)` (`fs:read`) -> `boolean`
  - `waluna.fs.read_text(path)` (`fs:read`) -> `string`
  - `waluna.fs.list_dir(path)` (`fs:read`) -> `{ { name = "file.txt", isDir = false }, ... }`
  - `waluna.fs.write_text(path, content)` (`fs:write`) -> `true`

```lua
waluna.fs.write_text("exports/summary.txt", "Watched today: Frieren Ep 1")
local entries = waluna.fs.list_dir("exports")
local content = waluna.fs.read_text("exports/summary.txt")
```

---

### `waluna.ids`

**Permission:** `ids:resolve`

Cross-resolves IDs (AniList, MAL, TMDB, AniDB, TVDB, Kitsu, IMDb) via the core local cache.

- **Signature:** `waluna.ids.resolve({ anilistId?, malId?, tmdbId?, anidbId? })`

```lua
local mapped = waluna.ids.resolve({ anilistId = 154587 })
```
**Returns:**
```lua
{
  anilistId = 154587,
  malId = 52991,
  tmdbId = 209867,
  tvdbId = 424536,
  imdbId = "tt22248376",
  source = "ani.zip",
}
```

---

### `waluna.schedule`

**Permissions:** `schedule:read` / `schedule:write`

Schedules recurring hooks by interval or cron expression.

- **Signatures:**
  - `waluna.schedule.every({ id, intervalSeconds | cron, hook, payload? })` (aliases: `cron`, `register`) (`schedule:write`)
  - `waluna.schedule.status(scheduleId?)` (`schedule:read`)
  - `waluna.schedule.clear(scheduleId)` (`schedule:write`)

```lua
local job = waluna.schedule.every({
  id = "sync-check",
  intervalSeconds = 900,
  hook = "on_periodic_check",
})
```
**Returns (`job`):** `{ id = "sync-check", hook = "on_periodic_check", intervalSeconds = 900, nextRunAt = ... }`.

---

### `waluna.discord`

**Permission:** `discord:rpc`

Controls Discord Rich Presence (Desktop; safe no-op on Mobile). Automatically passes through `filter_presence`.

- **Signatures:**
  - `waluna.discord.set_activity({ details, state?, largeImage?, largeText?, smallImage?, smallText?, startTimestamp?, endTimestamp?, buttons? })`
  - `waluna.discord.clear_activity()`

```lua
waluna.discord.set_activity({
  details = "Sousou no Frieren",
  state = "Episode 12 of 28",
  largeImage = "https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx154587.jpg",
  largeText = "Waluna",
})
```

---

### `waluna.profiles`

**Permissions:** `profiles:read` / `profiles:write` / `profiles:avatars` / `profiles:banners`

- **Read (`profiles:read`):** `list()`, `get_active()`, `list_avatar_groups()`, `list_banner_groups()`
- **Write (`profiles:write`):** `create({ name, avatar?, accentColor? })`, `update(id, patch)`, `activate(id)`, `delete(id)`
- **Packs (`profiles:avatars` / `profiles:banners`):** `register_avatar_manifest(file?)`, `register_avatar_groups(groups)`, `register_banner_manifest(file?)`, `register_banner_groups(groups)`

```lua
local active = waluna.profiles.get_active()
```
**Returns (`active`):** `{ id = "default", name = "kyl", accentColor = "#fafafa", ... }`.

---

### `waluna.library`

**Permissions:** `library:read` / `library:write`

- **Read (`library:read`):** `snapshot()` (alias `list()`), `continue_watching()`, `history()`, `favorites()`, `planned()`, `get(anilistId)`
- **Write (`library:write`):** `upsert(entry)`, `patch(anilistId, patch)`, `set_status(anilistId, status)`, `set_favorite(anilistId, bool)`, `toggle_favorite(anilistId)`, `save_progress(payload)`, `delete(anilistId)`

Values for `status`: `"watching"`, `"planned"`, `"completed"`, `"paused"`, `"dropped"`, `"favorite"`.

```lua
local cw = waluna.library.continue_watching()
local updated = waluna.library.set_status(154587, "watching")
```
**Returns (`updated`):** library entry table with `{ anilistId, title, status, progress, favorite, updatedAt, ... }`.

---

### `waluna.ui`

**Permissions:** `ui:toast`, `ui:event`, `ui:slot`, `ui:modal`, `ui:view`, `ui:settings`, `ui:style`, `ui:cursor`, `navigation:control`

Extends the Waluna interface with buttons, tabs, context menus, commands, modals, custom views, settings, and themes.

- **Notifications (`ui:toast`):**
  - `waluna.ui.toast({ title?, message, kind?, priority?, durationMs?, route?, actionLabel?, persist?, dedupeKey? })`
  - `waluna.ui.notify(opts)` (same contract with `persist = true` by default)
  - `waluna.ui.clear_notifications()`
- **Events & Navigation:**
  - `waluna.ui.emit(eventName, payload?)` (`ui:event`)
  - `waluna.ui.navigate("/library")` or `waluna.ui.navigate({ route = "/info/154587" })` (`navigation:control`)
- **Slots, Menus, Tabs & Commands (`ui:slot`):**
  - `waluna.ui.add_button(opts)`
  - `waluna.ui.add_sidebar_item(opts)`
  - `waluna.ui.add_player_button(opts)`
  - `waluna.ui.add_anime_action(opts)`
  - `waluna.ui.add_anime_tab(opts)` / `waluna.ui.add_episode_tab(opts)`
  - `waluna.ui.add_anime_context_item(opts)` / `waluna.ui.add_episode_context_item(opts)`
  - `waluna.ui.add_command(opts)` (command palette shortcut)
  - `waluna.ui.update_slot(slotId, patch)`: dynamically updates label, icon, visibility, or badge
  - `waluna.ui.remove_slot(slotId)`: removes the slot
  - `waluna.ui.set_badge(slotId, badgeTextOrNil)`
  - `waluna.ui.set_state(key, value)` / `waluna.ui.get_state(key)`: reactive state shared with the UI
- **Modals (`ui:modal`):**
  - `waluna.ui.open_modal({ id, title, body, actions? })`
  - `waluna.ui.close_modal(id?)`
- **Custom views (`ui:view`):**
  - `waluna.ui.mount_view({ id, slot, title?, components })`
  - `waluna.ui.unmount_view(id)`
- **Plugin settings (`ui:settings`):**
  - `waluna.ui.register_settings({ title, fields = { ... } })`
  - `waluna.ui.get_settings()` -> merged table (defaults + saved values)
- **Styles & Cursors (`ui:style` / `ui:cursor`):**
  - `waluna.ui.set_style(id, css)` / `waluna.ui.clear_style(id?)`
  - `waluna.ui.set_native_cursors({ size = 32, cursors = { default = "assets/arrow.cur", pointer = "assets/hand.cur" } })`
  - `waluna.ui.clear_native_cursors()`

```lua
function on_app_start(ctx, payload)
  -- Button on anime page + global command
  local slot = waluna.ui.add_anime_action({
    id = "quick-note",
    label = "Quick note",
    icon = "bookmark",
    hook = "on_quick_note_click",
  })

  waluna.ui.add_command({
    id = "open-quick-note",
    label = "Open quick note",
    hook = "on_quick_note_click",
  })

  waluna.ui.set_state("notesCount", 3)
  waluna.ui.update_slot(slot.id, { badge = "3" })
end

function on_quick_note_click(ctx, payload)
  waluna.ui.open_modal({
    id = "note-modal",
    title = "Anime note",
    body = "Saved locally in your profile.",
  })
end
```
**Returns (`add_*` / `update_slot`):** `{ id = "quick-note", pluginId = "my-plugin", kind = "anime.action", label = "Quick note", badge = "3" }`.

---

### Helper modules

- **`waluna.sources`** (`sources:read` / `sources:write`): `list()`, `list_enabled()`, `get(sourceId)`, `search(sourceId, query, opts?)`, `get_anime(sourceId, anime, opts?)`, `get_episodes(sourceId, anime, opts?)`, `get_streams(sourceId, episode, opts?)`, `reload()`.
- **`waluna.downloads`** (`downloads:read` / `downloads:control`): `list()`, `status(id)`, `start({ magnet, selectFiles? })`, `pause(id)`, `resume(id)`, `remove(id, trash?)`.
- **`waluna.settings`** (`settings:read` / `settings:write`): `get(dottedPath?)`, `all()`, `patch(obj)`, `set(dottedPath, value)`.
- **`waluna.navigation`** (`navigation:control`): `go(payload)`, `open_external(url)`, `open_anime(anilistId)`, `open_watch(payload)`.
- **`waluna.assets`** (`assets:read` / `assets:write`): `url(path)`, `list(path?)`, `read_json(path)`, `exists(path)`, `list_files(path?)`, `read_file(path)`, `read_bytes(path)`, `read_json_file(path)`, `write(path, text)`, `write_base64(path, b64)`, `write_bytes(path, bytes)`, `write_json(path, val)`. Always confined to the plugin folder and blocked from overwriting `plugin.json` or `.lua`.
- **`waluna.context.snapshot()`** (`context:read`), **`waluna.anime.get_current()`** (`anime:read`), **`waluna.episode.get_current()`** (`episode:read`), **`waluna.stream.get_current()`** (`stream:read`), **`waluna.page.get_current()`** (`page:read`).
