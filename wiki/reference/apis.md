# Referência Completa de APIs

Assinaturas verificadas diretamente em `core/src/plugins/lua_runtime.rs`, `core/src/plugins/lua_runtime/data_api.rs` e `core/src/infra/sources/quickjs_runtime.rs`.

## Plugins — APIs Lua (`waluna.*`)

### Metadados, Log, Tempo e Storage

```lua
-- Sempre disponível (sem permissão)
waluna.plugin -- { id = string, name = string, version = string }

-- log:write
waluna.log.debug(value)
waluna.log.info(value)
waluna.log.warn(value)
waluna.log.error(value)

-- time:read
local unix_secs = waluna.time.now()

-- storage:read / storage:write
local data = waluna.storage.get("chave") -- tabela/valor JSON ou nil
waluna.storage.set("chave", { count = 1 })
```

### Interface (`ui:*`)

```lua
-- ui:toast
waluna.ui.toast({ message = "Salvo", title = "Plugin", kind = "success", durationMs = 4000 })

-- ui:event
waluna.ui.emit("meu-plugin:atualizado", { ok = true })

-- ui:slot
waluna.ui.add_sidebar_item({ id = "item-1", label = "Atalho", icon = "sparkles", route = "/library", badge = "3" })
waluna.ui.add_player_button({ id = "btn-1", label = "Ação", icon = "bolt", event = "meu-plugin:click" })
waluna.ui.add_anime_action({ id = "act-1", label = "Abrir", event = "meu-plugin:anime" })
waluna.ui.set_badge("item-1", "4") -- ou nil para remover

-- ui:modal
waluna.ui.open_modal({ id = "m1", title = "Detalhes", body = "Conteúdo" })
waluna.ui.close_modal("m1")

-- ui:style (ou ui:theme)
waluna.ui.set_style("tema", ":root { --accent: #ffffff; }")
waluna.ui.clear_style("tema")

-- ui:settings
waluna.ui.register_settings({
  title = "Opções",
  description = "Configurações do plugin",
  livePreview = true,
  fields = {
    { id = "enabled", type = "boolean", label = "Ativar", default = true },
    { id = "size", type = "range", label = "Tamanho", default = 32, min = 16, max = 64, step = 4 },
    { id = "mode", type = "select", label = "Modo", default = "a", options = { { value = "a", label = "A" } } }
  }
})
local cfg = waluna.ui.get_settings()

-- ui:cursor (Windows Desktop; apenas .cur / .ani / .ico dentro da pasta do plugin)
waluna.ui.set_native_cursors({ size = 32, cursors = { default = "pack/normal.cur", pointer = "pack/link.ani" } })
waluna.ui.clear_native_cursors()
```

### Player, Contexto e Navegação

```lua
-- player:read
local st = waluna.player.get_state()    -- { available, player, anime, episode, stream, page }
local tr = waluna.player.get_tracks()   -- { subtitles, audio, qualities }

-- player:control
waluna.player.play()
waluna.player.pause()
waluna.player.next_episode()
waluna.player.previous_episode()
waluna.player.seek(120.5)
waluna.player.set_volume(0.8)
waluna.player.set_speed(1.25)
waluna.player.set_subtitle_track(1)
waluna.player.set_audio_track(2)

-- anime:read / episode:read / stream:read / page:read / context:read
waluna.anime.get_current()
waluna.episode.get_current()
waluna.stream.get_current()
waluna.page.get_current()
waluna.context.snapshot()

-- navigation:control
waluna.navigation.go("/library")
waluna.navigation.open_anime(154587)
waluna.navigation.open_watch({ animeId = 154587, episode = 1 })
waluna.navigation.open_external("https://github.com/kyl8/waluna")
```

### Assets, Scheduler, HTTP e Discord RPC

```lua
-- assets:read / assets:write (confinado ao diretório do plugin; bloqueia plugin.json e *.lua)
waluna.assets.url("icon.png")          -- "/plugins/<id>/assets/icon.png"
waluna.assets.list("packs")            -- [{ name, path, isDirectory }]
waluna.assets.exists("packs/inf.json")
waluna.assets.list_files("packs")
waluna.assets.read_file("packs/Install.inf")
waluna.assets.read_bytes("packs/normal.cur")
waluna.assets.read_json("config.json")
waluna.assets.read_json_file("packs/inf.json")
waluna.assets.write("cache/out.txt", "ok")
waluna.assets.write_json("cache/data.json", { ok = true })
waluna.assets.write_base64("cache/img.png", "iVBOR...")
waluna.assets.write_bytes("cache/raw.bin", raw_bytes)

-- schedule:read / schedule:write (60s..366d; persiste em __schedules.json)
waluna.schedule.every({ id = "sync", hook = "on_sync_tick", every = "2h", runOnRegister = false })
waluna.schedule.status("sync") -- ou sem argumentos para listar todos
waluna.schedule.clear("sync")

-- http:request (apenas http/https; 16 MiB máx)
local r = waluna.http.request({ url = "https://api.exemplo.invalid", method = "GET", headers = {}, timeoutMs = 15000 })
-- r = { ok, status, headers, body, json }
local d = waluna.http.download({ url = "https://exemplo.invalid/file.png", timeoutMs = 30000 })
-- d = { ok, status, headers, bytes, bodyBase64 }

-- discord:rpc
waluna.discord.set_activity({
  activityType = "watching",
  details = "Frieren",
  state = "Episódio 1",
  largeImageKey = "https://...",
  smallImageKey = "https://...",
  startTimestamp = waluna.time.now(),
  buttons = { { label = "Waluna", url = "https://github.com/kyl8/waluna" } }
})
waluna.discord.clear_activity()
```

### Dados Internos (`library`, `sources`, `downloads`, `settings`, `profiles`)

| Módulo | Permissão | Métodos |
| --- | --- | --- |
| `waluna.library` | `library:read` | `snapshot()`, `list()`, `continue_watching()`, `history()`, `favorites()`, `planned()`, `get(anilist_id)` |
| `waluna.library` | `library:write` | `upsert(req)`, `patch(id, req)`, `set_status(id, status)`, `set_favorite(id, bool)`, `toggle_favorite(id)`, `save_progress(req)`, `delete(id)` |
| `waluna.sources` | `sources:read` / `write` | `list()`, `list_enabled()`, `get(id)`, `search(id, q, opts?)`, `get_anime(...)`, `get_episodes(...)`, `get_streams(...)`, `reload()` |
| `waluna.downloads` | `downloads:read` / `control` | `list()`, `status(id)`, `start({ magnet \| url, selectFiles? })`, `pause(id)`, `resume(id)`, `remove(id, trash?)` |
| `waluna.settings` | `settings:read` / `write` | `get(dotted_path?)`, `all()`, `patch(obj)`, `set(dotted_path, val)` |
| `waluna.profiles` | `profiles:read` / `write` / `avatars` | `list()`, `get_active()`, `list_avatar_groups()`, `create(...)`, `update(id, req)`, `activate(id)`, `delete(id)`, `register_avatar_manifest(file?)`, `register_avatar_pack(file?)`, `register_avatar_groups(groups)` |

---

## Sources — Globals e `ctx` (QuickJS)

### Globals disponíveis
- `fetch(url, { method?, headers?, body?, auth?, timeoutMs? })` → `{ ok, status, statusText, url, headers: { get, entries }, text(), json(), body }`
- `URL`, `btoa`, `atob`, `setTimeout`/`clearTimeout` (máx `8000ms`), `console.{log,info,warn,error,debug}`.

### Objeto `ctx` (congelado)

| Campo / Método | Descrição |
| --- | --- |
| `ctx.sourceId`, `ctx.profileId` | Identificadores da source e do perfil ativo |
| `ctx.anilistId`, `ctx.malId`, `ctx.titles`, `ctx.aliases`, `ctx.year`, `ctx.format`, `ctx.season`, `ctx.episode`, `ctx.audioPreference`, `ctx.extra` | Metadados enviados pela busca/player |
| `ctx.http.{request,get,post}(url, opts)` | HTTP gerenciado pelo core com suporte a `{ auth: true }` |
| `ctx.auth.{hasAuth,getSession,getCookieHeader,getBearerToken,refreshSession}` | Leitura e renovação de sessão da source |
| `ctx.browser.inspect(url, { referer?, timeoutMs? })` | Extrator WebView2 oculto (Desktop) → `{ available, blocked, adInterstitial, urls, error? }` |
| `ctx.log(...items)` | Log estruturado no `waluna.log` |
