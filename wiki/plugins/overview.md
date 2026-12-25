---
title: "Plugins Lua — Guia e Referência waluna.*"
description: "Referência completa de plugins Lua 5.4 no Waluna: manifesto, permissões, hooks on_* vs filter_* e toda a API waluna.*."
---

# Plugins Lua (`waluna.*`) — Guia e Referência Completa

Os plugins do Waluna rodam em **Lua 5.4** dentro de uma sandbox isolada no core Rust. Bibliotecas perigosas (`io`, `os`, `package`, `debug`, `dofile`, `loadfile`, `load`) são removidas; apenas `coroutine`, `table`, `string`, `utf8`, `math` e a tabela `waluna.*` ficam disponíveis conforme as permissões aprovadas pelo usuário.

## Limites da sandbox

| Limite | Valor padrão |
| --- | --- |
| Memória Lua por execução | `4 MiB` |
| Instruções por hook | `50.000.000` (5.000 ticks de 10.000 instruções) |
| Tempo máximo de hook `on_*` | `300 s` |
| Tempo máximo de interceptor `filter_*` | `400 ms` por plugin |
| Corpo máximo em `waluna.http` | `16 MiB` |

---

## 1. Manifesto completo (`plugin.json`)

```json
{
  "id": "meu-plugin",
  "name": "Meu Plugin",
  "version": "1.0.0",
  "entry": "plugin.lua",
  "description": "Descrição clara do que o plugin adiciona ao Waluna.",
  "author": "seu-usuario",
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
    "domains": ["api.exemplo.com", "*.cdn-exemplo.com"],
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

### Regras de segurança no manifesto

- **`permissions`**: toda chamada a `waluna.*` sem a permissão correspondente falha com `missing plugin permission '<perm>'`.
- **`allow.domains`**: obrigatório para `waluna.http.*`. Aceita domínio exato (`"api.aniskip.com"`) ou wildcard de subdomínio (`"*.anilist.co"`). Sem domínios declarados, requisições HTTP são bloqueadas (a menos que o plugin declare `"unsafeFlags": ["http:unrestricted"]`, que exige aprovação explícita do usuário).
- **`allow.readPaths` / `allow.writePaths`**: obrigatório para `waluna.fs.*`. Aceita `$PLUGIN_DIR`, `$STORAGE_DIR` ou subpastas autorizadas. Tentativas de sair das raízes permitidas (`..`) são bloqueadas.
- **`platforms`**: define onde o plugin pode rodar (`["desktop"]`). Plugins Lua são desativados automaticamente em builds Mobile standalone.
- **`priority`**: número inteiro (padrão `50`). Menor número executa primeiro em cadeias de interceptadores `filter_*`.

---

## 2. Hooks `on_*` vs. Interceptadores `filter_*`

Esta é a distinção mais importante ao projetar um plugin:

| Tipo | Execução | Retorno | Uso ideal |
| --- | --- | --- | --- |
| **`on_*` (passivos)** | Assíncronos (não travam a UI). Todos os plugins recebem o evento. | Ignorado para o fluxo do app (apenas logado/retornado em testes). | Discord RPC, salvar histórico, disparar toasts, atualizar badges, registrar slots na inicialização. |
| **`filter_*` (interceptadores)** | **Síncronos e encadeados** por `priority` crescente (timeout de `400 ms` por plugin). | `nil` (mantém payload atual), **tabela modificada** (substitui o payload para o próximo plugin e para o app) ou **`{ __cancel = true }`** (cancela a operação). | Filtrar/reordenar episódios, injetar skip segments na reprodução, enriquecer metadados, bloquear ou alterar atividade do Discord RPC. |

### Hooks `on_*` disponíveis

- **Ciclo de vida:** `on_app_start`, `on_settings_change`, `on_plugin_disabled` (sempre limpe estilos, cursores, schedules e Rich Presence aqui).
- **Player:** `on_stream_started`, `on_player_pause`, `on_player_resume`, `on_player_ended`, `on_player_seek`, `on_player_timeupdate`, `on_episode_change`, `on_player_track_changed`, `on_player_speed_changed`.
- **App:** `on_page_changed`, `on_profile_changed`, `on_library_updated`, `on_download_started`, `on_download_progress`, `on_download_finished`, `on_source_enabled`, `on_settings_changed`, além de eventos customizados de `waluna.schedule.*` e cliques em `waluna.ui.*`.

### Interceptadores `filter_*`

- **`filter_metadata(ctx, payload)`** — intercepta os metadados carregados do anime antes de entregar à tela de detalhes.
- **`filter_episodes(ctx, payload)`** — intercepta a lista de episódios (ex: marcar fillers, renomear títulos, remover extras).
- **`filter_streams(ctx, payload)`** — intercepta a lista de streams resolvidos antes da escolha do player (ex: priorizar servidores/qualidades).
- **`filter_playback(ctx, payload)`** — intercepta a inicialização/atualização da reprodução; se o payload retornado trouxer `skipSegments`, o core registra automaticamente os segmentos de pulo.
- **`filter_presence(ctx, payload)`** — intercepta a atividade enviada ao `waluna.discord.set_activity`; retornar `{ __cancel = true }` suprime a atualização no Discord.

```lua
-- Exemplo prático de filter_* (encadeado por priority)
function filter_presence(ctx, payload)
  -- Retornar nil mantém o payload exatamente como veio
  if not payload or not payload.details then
    return nil
  end

  -- Cancelar completamente o envio ao Discord em modo privado
  if waluna.storage.get("private_mode") == true then
    return { __cancel = true }
  end

  -- Modificar e repassar adiante
  payload.state = (payload.state or "") .. " • via Waluna"
  return payload
end
```

---

## 3. Referência Completa da API `waluna.*` (Lua 5.4)

Todos os plugins também têm acesso a `waluna.plugin` (`{ id, name, version }`) sem permissão extra.

### `waluna.log` — Permissão: `log:write`

- **Assinaturas:** `waluna.log.debug(msg)`, `waluna.log.info(msg)`, `waluna.log.warn(msg)`, `waluna.log.error(msg)` (aceita string ou tabela serializável).

```lua
waluna.log.info({ event = "started", plugin = waluna.plugin.id })
```
**Retorno:** `nil` (grava no log do plugin e aparece no painel de Logs do Marketplace/Playground).

---

### `waluna.time` — Permissão: `time:read`

- **Assinatura:** `waluna.time.now()`

```lua
local ts = waluna.time.now()
```
**Retorno:** inteiro Unix em segundos (ex: `1766642400`).

---

### `waluna.storage` — Permissões: `storage:read` / `storage:write`

Armazenamento JSON persistente isolado na pasta de dados do plugin.

- **Assinaturas:**
  - `waluna.storage.get(key)` (`storage:read`)
  - `waluna.storage.set(key, value)` (`storage:write`)

```lua
waluna.storage.set("stats", { episodesWatched = 14, lastAnime = "Frieren" })
local stats = waluna.storage.get("stats")
```
**Retorno (`stats`):** `{ episodesWatched = 14, lastAnime = "Frieren" }` (ou `nil` se a chave não existir).

---

### `waluna.http` — Permissão: `http:request` (+ `allow.domains`)

- **Assinaturas:**
  - `waluna.http.request({ url, method?, headers?, body?, timeoutMs? })` (timeout `500`–`30.000 ms`, padrão `15.000 ms`)
  - `waluna.http.download({ url, headers?, timeoutMs? })` (timeout `500`–`120.000 ms`, padrão `30.000 ms`)

```lua
local res = waluna.http.request({
  url = "https://api.exemplo.com/v1/status",
  method = "GET",
  headers = { ["accept"] = "application/json" },
  timeoutMs = 8000,
})
```
**Retorno (`waluna.http.request`):**
```lua
{
  ok = true,
  status = 200,
  headers = { ["content-type"] = "application/json" },
  body = '{"online":true}',
  json = { online = true }, -- nil se o corpo não for JSON válido
}
```
**Retorno (`waluna.http.download`):**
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

### `waluna.player` — Permissões: `player:read` / `player:control`

- **Leitura (`player:read`):**
  - `waluna.player.get_state()`
  - `waluna.player.get_tracks()`
- **Controle (`player:control`):**
  - `waluna.player.play()`, `waluna.player.pause()`
  - `waluna.player.seek(seconds)`
  - `waluna.player.set_volume(volume)` (`0`–`100`)
  - `waluna.player.set_speed(speed)` (ex: `1.25`)
  - `waluna.player.next_episode()`, `waluna.player.previous_episode()`
  - `waluna.player.set_subtitle_track(track)`, `waluna.player.set_audio_track(track)`

```lua
local state = waluna.player.get_state()
local tracks = waluna.player.get_tracks()
if state.available then
  waluna.player.seek(90)
end
```
**Retorno (`get_state`):**
```lua
{
  available = true,
  snapshot = { ... },
  player = { paused = false, currentTime = 42.5, duration = 1440.0, volume = 80, speed = 1.0 },
  anime = { id = 154587, title = "Sousou no Frieren" },
  episode = { number = 1, title = "O Fim da Aventura" },
  stream = { url = "...", streamType = "hls" },
}
```
**Retorno (`get_tracks`):** `{ subtitles = { ... }, audio = { ... }, qualities = { ... } }`.

---

### `waluna.skip` — Permissões: `skip:read` / `skip:write` (ou `player:control`)

Registra marcações de abertura, encerramento ou recap no player nativo.

- **Assinaturas:**
  - `waluna.skip.set_segments(segments)` (`skip:write`)
  - `waluna.skip.get_segments()` (`skip:read`)
  - `waluna.skip.clear()` (`skip:write`)

```lua
waluna.skip.set_segments({
  { kind = "op", start = 85.0, ["end"] = 175.0, label = "Pular abertura" },
  { kind = "ed", start = 1320.0, ["end"] = 1410.0, label = "Pular encerramento" },
})
local current = waluna.skip.get_segments()
```
**Retorno:** `set_segments` e `clear` retornam `true`; `get_segments` retorna a lista de segmentos ativos.

---

### `waluna.db` — Permissões: `db:read` / `db:write`

Banco **SQLite privado por plugin** (isolado do banco principal do Waluna).

- **Assinaturas:**
  - `waluna.db.exec(sql, params?)` (`db:write`)
  - `waluna.db.query(sql, params?)` (`db:read`)

```lua
waluna.db.exec("CREATE TABLE IF NOT EXISTS notes (anime_id INTEGER PRIMARY KEY, text TEXT)")
waluna.db.exec("INSERT OR REPLACE INTO notes (anime_id, text) VALUES (?, ?)", { 154587, "Obra-prima" })
local rows = waluna.db.query("SELECT anime_id, text FROM notes WHERE anime_id = ?", { 154587 })
```
**Retorno (`rows`):**
```lua
{
  { anime_id = 154587, text = "Obra-prima" }
}
```

---

### `waluna.fs` — Permissões: `fs:read` / `fs:write` (+ `allow.readPaths` / `allow.writePaths`)

Acesso confinado às pastas declaradas no manifesto (`$PLUGIN_DIR`, `$STORAGE_DIR` ou caminhos autorizados).

- **Assinaturas:**
  - `waluna.fs.exists(path)` (`fs:read`) → `boolean`
  - `waluna.fs.read_text(path)` (`fs:read`) → `string`
  - `waluna.fs.list_dir(path)` (`fs:read`) → `{ { name = "arquivo.txt", isDir = false }, ... }`
  - `waluna.fs.write_text(path, content)` (`fs:write`) → `true`

```lua
waluna.fs.write_text("exports/resumo.txt", "Assistido hoje: Frieren Ep 1")
local entries = waluna.fs.list_dir("exports")
local content = waluna.fs.read_text("exports/resumo.txt")
```

---

### `waluna.ids` — Permissão: `ids:resolve`

Resolve IDs cruzados (AniList, MAL, TMDB, AniDB, TVDB, Kitsu, IMDb) usando o cache local do core.

- **Assinatura:** `waluna.ids.resolve({ anilistId?, malId?, tmdbId?, anidbId? })`

```lua
local mapped = waluna.ids.resolve({ anilistId = 154587 })
```
**Retorno:**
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

### `waluna.schedule` — Permissões: `schedule:read` / `schedule:write`

Agenda hooks recorrentes por intervalo ou expressão cron.

- **Assinaturas:**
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
**Retorno (`job`):** `{ id = "sync-check", hook = "on_periodic_check", intervalSeconds = 900, nextRunAt = ... }`.

---

### `waluna.discord` — Permissão: `discord:rpc`

Controla o Discord Rich Presence (Desktop; no-op seguro em Mobile). Passa automaticamente por `filter_presence`.

- **Assinaturas:**
  - `waluna.discord.set_activity({ details, state?, largeImage?, largeText?, smallImage?, smallText?, startTimestamp?, endTimestamp?, buttons? })`
  - `waluna.discord.clear_activity()`

```lua
waluna.discord.set_activity({
  details = "Sousou no Frieren",
  state = "Episódio 12 de 28",
  largeImage = "https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx154587.jpg",
  largeText = "Waluna",
})
```

---

### `waluna.profiles` — Permissões: `profiles:read` / `profiles:write` / `profiles:avatars` / `profiles:banners`

- **Leitura (`profiles:read`):** `list()`, `get_active()`, `list_avatar_groups()`, `list_banner_groups()`
- **Escrita (`profiles:write`):** `create({ name, avatar?, accentColor? })`, `update(id, patch)`, `activate(id)`, `delete(id)`
- **Packs (`profiles:avatars` / `profiles:banners`):** `register_avatar_manifest(file?)`, `register_avatar_groups(groups)`, `register_banner_manifest(file?)`, `register_banner_groups(groups)`

```lua
local active = waluna.profiles.get_active()
```
**Retorno (`active`):** `{ id = "default", name = "T3nshi", accentColor = "#fafafa", ... }`.

---

### `waluna.library` — Permissões: `library:read` / `library:write`

- **Leitura (`library:read`):** `snapshot()` (alias `list()`), `continue_watching()`, `history()`, `favorites()`, `planned()`, `get(anilistId)`
- **Escrita (`library:write`):** `upsert(entry)`, `patch(anilistId, patch)`, `set_status(anilistId, status)`, `set_favorite(anilistId, bool)`, `toggle_favorite(anilistId)`, `save_progress(payload)`, `delete(anilistId)`

Valores de `status`: `"watching"`, `"planned"`, `"completed"`, `"paused"`, `"dropped"`, `"favorite"`.

```lua
local cw = waluna.library.continue_watching()
local updated = waluna.library.set_status(154587, "watching")
```
**Retorno (`updated`):** tabela do anime na biblioteca com `{ anilistId, title, status, progress, favorite, updatedAt, ... }`.

---

### `waluna.ui` — Permissões: `ui:toast`, `ui:event`, `ui:slot`, `ui:modal`, `ui:view`, `ui:settings`, `ui:style`, `ui:cursor`, `navigation:control`

O módulo de UI permite estender a interface do Waluna com botões, abas, menus de contexto, comandos, modais, views customizadas, configurações e temas.

- **Notificações (`ui:toast`):**
  - `waluna.ui.toast({ title?, message, kind?, priority?, durationMs?, route?, actionLabel?, persist?, dedupeKey? })`
  - `waluna.ui.notify(opts)` (mesmo contrato com `persist = true` por padrão)
  - `waluna.ui.clear_notifications()`
- **Eventos & Navegação:**
  - `waluna.ui.emit(eventName, payload?)` (`ui:event`)
  - `waluna.ui.navigate("/library")` ou `waluna.ui.navigate({ route = "/info/154587" })` (`navigation:control`)
- **Slots, Menus, Abas & Comandos (`ui:slot`):**
  - `waluna.ui.add_button(opts)`
  - `waluna.ui.add_sidebar_item(opts)`
  - `waluna.ui.add_player_button(opts)`
  - `waluna.ui.add_anime_action(opts)`
  - `waluna.ui.add_anime_tab(opts)` / `waluna.ui.add_episode_tab(opts)`
  - `waluna.ui.add_anime_context_item(opts)` / `waluna.ui.add_episode_context_item(opts)`
  - `waluna.ui.add_command(opts)` (atalho na paleta de comandos)
  - `waluna.ui.update_slot(slotId, patch)` — atualiza texto, ícone, visibilidade ou badge dinamicamente
  - `waluna.ui.remove_slot(slotId)` — remove o slot
  - `waluna.ui.set_badge(slotId, badgeTextOrNil)`
  - `waluna.ui.set_state(key, value)` / `waluna.ui.get_state(key)` — estado reativo compartilhado com a UI
- **Modais (`ui:modal`):**
  - `waluna.ui.open_modal({ id, title, body, actions? })`
  - `waluna.ui.close_modal(id?)`
- **Views customizadas (`ui:view`):**
  - `waluna.ui.mount_view({ id, slot, title?, components })`
  - `waluna.ui.unmount_view(id)`
- **Configurações do plugin (`ui:settings`):**
  - `waluna.ui.register_settings({ title, fields = { ... } })`
  - `waluna.ui.get_settings()` → tabela mesclada (defaults + valores salvos)
- **Estilos & Cursores (`ui:style` / `ui:cursor`):**
  - `waluna.ui.set_style(id, css)` / `waluna.ui.clear_style(id?)`
  - `waluna.ui.set_native_cursors({ size = 32, cursors = { default = "assets/arrow.cur", pointer = "assets/hand.cur" } })`
  - `waluna.ui.clear_native_cursors()`

```lua
function on_app_start(ctx, payload)
  -- Botão na página do anime + comando global
  local slot = waluna.ui.add_anime_action({
    id = "quick-note",
    label = "Anotação rápida",
    icon = "bookmark",
    hook = "on_quick_note_click",
  })

  waluna.ui.add_command({
    id = "open-quick-note",
    label = "Abrir anotação rápida",
    hook = "on_quick_note_click",
  })

  waluna.ui.set_state("notesCount", 3)
  waluna.ui.update_slot(slot.id, { badge = "3" })
end

function on_quick_note_click(ctx, payload)
  waluna.ui.open_modal({
    id = "note-modal",
    title = "Anotação do anime",
    body = "Salvo localmente no seu perfil.",
  })
end
```
**Retorno (`add_*` / `update_slot`):** `{ id = "quick-note", pluginId = "meu-plugin", kind = "anime.action", label = "Anotação rápida", badge = "3" }`.

---

### Módulos auxiliares adicionais

- **`waluna.sources`** (`sources:read` / `sources:write`): `list()`, `list_enabled()`, `get(sourceId)`, `search(sourceId, query, opts?)`, `get_anime(sourceId, anime, opts?)`, `get_episodes(sourceId, anime, opts?)`, `get_streams(sourceId, episode, opts?)`, `reload()`.
- **`waluna.downloads`** (`downloads:read` / `downloads:control`): `list()`, `status(id)`, `start({ magnet, selectFiles? })`, `pause(id)`, `resume(id)`, `remove(id, trash?)`.
- **`waluna.settings`** (`settings:read` / `settings:write`): `get(dottedPath?)`, `all()`, `patch(obj)`, `set(dottedPath, value)`.
- **`waluna.navigation`** (`navigation:control`): `go(payload)`, `open_external(url)`, `open_anime(anilistId)`, `open_watch(payload)`.
- **`waluna.assets`** (`assets:read` / `assets:write`): `url(path)`, `list(path?)`, `read_json(path)`, `exists(path)`, `list_files(path?)`, `read_file(path)`, `read_bytes(path)`, `read_json_file(path)`, `write(path, text)`, `write_base64(path, b64)`, `write_bytes(path, bytes)`, `write_json(path, val)` — sempre confinado à pasta do plugin e bloqueado de sobrescrever `plugin.json` ou `.lua`.
- **`waluna.context.snapshot()`** (`context:read`), **`waluna.anime.get_current()`** (`anime:read`), **`waluna.episode.get_current()`** (`episode:read`), **`waluna.stream.get_current()`** (`stream:read`), **`waluna.page.get_current()`** (`page:read`).
