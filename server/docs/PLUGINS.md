# Waluna Plugins (Lua)

Sistema de plugins do Waluna baseado em mlua, com manifesto JSON, permissoes
explicitas e bridge para servicos do core (eventos para frontend, Discord RPC,
estado do player).

## Variaveis de ambiente

Toda configuracao numerica do subsistema vive em `plugins/config.rs` e pode
ser sobrescrita em runtime sem recompilar:

| Env var                                | Default          | Descricao                                  |
| -------------------------------------- | ---------------- | ------------------------------------------ |
| `WALUNA_DISCORD_APP_ID`                | (none)           | App ID do Discord para Rich Presence       |
| `WALUNA_BUNDLED_PLUGINS_DIR`           | `./plugins`      | Override do diretorio "bundled"            |
| `WALUNA_DESKTOP`                       | `false`          | Marca o ctx default do test-hook           |
| `WALUNA_PLUGIN_EVENT_BUFFER`           | 256              | Capacidade do ring buffer de eventos       |
| `WALUNA_PLUGIN_EVENT_PAYLOAD_BYTES`    | 16384            | Tamanho maximo de payload por evento       |
| `WALUNA_PLUGIN_TOAST_DURATION_MS`      | 4000             | Duracao default de `ui.toast`              |
| `WALUNA_PLUGIN_EVENT_NAME_MAX_LEN`     | 96               | Tamanho maximo do nome em `ui.emit`        |
| `WALUNA_PLUGIN_LOG_DEFAULT_LINES`      | 200              | Linhas default em `GET /plugins/:id/logs`  |
| `WALUNA_PLUGIN_LOG_MAX_LINES`          | 1000             | Limite maximo do mesmo endpoint            |
| `WALUNA_PLUGIN_EVENT_DEFAULT_LIMIT`    | 100              | Limite default de `GET /plugins/events`    |
| `WALUNA_PLUGIN_EVENT_MAX_LIMIT`        | 500              | Limite maximo do mesmo endpoint            |

Frontend tem seus proprios overrides via Vite (`VITE_WALUNA_PLUGIN_*`):

| Env var                                  | Default | Descricao                            |
| ---------------------------------------- | ------- | ------------------------------------ |
| `VITE_WALUNA_PLUGIN_EVENT_POLL_MS`       | 2000    | Intervalo de polling de eventos      |
| `VITE_WALUNA_PLUGIN_EVENT_LIMIT`         | 100     | Limit por chamada                    |
| `VITE_WALUNA_PLUGIN_LIST_STALE_MS`       | 30000   | Stale time da listagem               |
| `VITE_WALUNA_PLUGIN_LIST_REFETCH_MS`     | 60000   | Refetch periodico                    |
| `VITE_WALUNA_PLUGIN_DETAIL_STALE_MS`     | 15000   | Stale time do detalhe                |
| `VITE_WALUNA_PLUGIN_INSPECT_STALE_MS`    | 5000    | Stale time dos modais logs/storage   |
| `VITE_WALUNA_PLUGIN_INSPECT_REFETCH_MS`  | 5000    | Refetch dos modais                   |
| `VITE_WALUNA_PLUGIN_LOG_LINES`           | 200     | Linhas pedidas no modal de logs      |

## Diretorios

```
plugins/                       # plugins "bundled" (read-only, copiados na 1a execucao)
  api-showcase/
    plugin.json
    plugin.lua

cache/plugins/                 # plugins do usuario em runtime (web)
cache/plugin-storage/          # storage isolado por plugin
cache/logs/plugins/            # logs isolados por plugin
```

No modo desktop (Tauri), os mesmos paths ficam relativos ao `app_data_dir()`:

```
<app_data_dir>/data/plugins/
<app_data_dir>/data/plugin-storage/
<app_data_dir>/logs/plugins/
```

`./plugins/` no projeto e usado apenas como **bundled source**: na primeira
execucao seus subdirectorios sao copiados para o `plugins_dir` runtime se
ainda nao existirem. Atualizacoes do bundled nao sobrescrevem o que ja foi
copiado, para preservar customizacoes do usuario.

## plugin.json

```json
{
  "id": "api-showcase",
  "name": "API Showcase",
  "version": "1.0.0",
  "entry": "plugin.lua",
  "description": "Demonstra as APIs Lua do Waluna.",
  "author": "Waluna",
  "enabled": true,
  "permissions": ["log:write", "time:read", "ui:toast", "discord:rpc"],
  "hooks": ["on_app_start", "on_stream_started"]
}
```

Validacoes:

- `id`: somente `[A-Za-z0-9._-]`
- `entry`: caminho relativo dentro do diretorio do plugin, sem `..`
- todos os campos `name`/`version`/`entry` obrigatorios

## Permissoes

| Permissao         | API Lua                                  |
| ----------------- | ---------------------------------------- |
| `log:write`       | `waluna.log.{debug,info,warn,error}`     |
| `time:read`       | `waluna.time.now`                        |
| `storage:read`    | `waluna.storage.get`                     |
| `storage:write`   | `waluna.storage.set`                     |
| `context:read`    | `waluna.context.snapshot`                |
| `ui:toast`        | `waluna.ui.toast`                        |
| `ui:event`        | `waluna.ui.emit`                         |
| `ui:slot`         | `waluna.ui.{add_sidebar_item,add_player_button,add_anime_action,set_badge}` |
| `ui:modal`        | `waluna.ui.{open_modal,close_modal}`     |
| `player:read`     | `waluna.player.get_state`                |
| `player:control`  | `waluna.player.{play,pause,seek,set_volume,set_speed,next_episode,...}` |
| `anime:read`      | `waluna.anime.get_current`               |
| `episode:read`    | `waluna.episode.get_current`             |
| `stream:read`     | `waluna.stream.get_current`              |
| `page:read`       | `waluna.page.get_current`                |
| `profiles:read`   | `waluna.profiles.{list,get_active,list_avatar_groups}` |
| `profiles:write`  | `waluna.profiles.{create,update,activate,delete}` |
| `profiles:avatars` | `waluna.profiles.register_avatar_manifest` |
| `library:read`    | `waluna.library.{snapshot,list,continue_watching,...}` |
| `library:write`   | `waluna.library.{upsert,patch,set_status,set_favorite,...}` |
| `sources:read`    | `waluna.sources.{list,list_enabled,get,search,get_episodes,get_streams}` |
| `sources:write`   | `waluna.sources.reload`                  |
| `downloads:read`  | `waluna.downloads.{list,status}`         |
| `downloads:control` | `waluna.downloads.{start,pause,resume,remove}` |
| `settings:read`   | `waluna.settings.{get,all}`              |
| `settings:write`  | `waluna.settings.{set,patch}`            |
| `navigation:control` | `waluna.navigation.{go,open_anime,open_watch,open_external}` |
| `assets:read`     | `waluna.assets.{url,list,read_json,exists,list_files,read_file,read_json_file}` |
| `assets:write`    | `waluna.assets.{write,write_base64,write_json}` |
| `schedule:read`   | `waluna.schedule.status`                 |
| `schedule:write`  | `waluna.schedule.{every,register,clear}` |
| `http:request`    | `waluna.http.{request,download}`         |
| `discord:rpc`     | `waluna.discord.{set_activity,clear_activity}` |

Permissoes nao listadas no manifest geram erro Lua claro:
`missing plugin permission '<perm>'`. O core continua rodando.

Permissoes consideradas sensiveis (mostradas com destaque na UI): `discord:rpc`,
`downloads:control`, `http:request`, `library:write`, `navigation:control`,
`player:control`, `profiles:write`, `assets:write`, `schedule:write`,
`settings:write`, `sources:write`, `ui:modal` e `ui:slot`.

## APIs Lua

### `waluna.plugin`
- `waluna.plugin.id`, `waluna.plugin.name`, `waluna.plugin.version`

### `waluna.log`
- `waluna.log.debug(value)` ate `waluna.log.error(value)`
- `value` pode ser string ou table; escrito em `cache/logs/plugins/<id>.log`

### `waluna.time`
- `waluna.time.now() -> integer` (epoch seconds)

### `waluna.storage`
- `waluna.storage.set(key, value)` e `waluna.storage.get(key)`
- `key` aceita `[A-Za-z0-9._-]`; outros chars viram `_`
- Valores serializados como JSON em `cache/plugin-storage/<id>/<key>.json`

### `waluna.ui.toast`
```lua
waluna.ui.toast({
  title = "Optional",   -- opcional
  message = "Required", -- string obrigatoria
  kind = "info",        -- info|success|warning|error (invalidos viram "info")
  durationMs = 4000     -- default 4000
})
```
Publica evento `ui.toast` no `PluginEventBus`. Frontend recebe via long-poll
em `GET /plugins/events` e mostra toast via `sonner`.

### `waluna.ui.emit`
```lua
waluna.ui.emit("custom-event-name", { value = 1 })
```
Publica evento `ui.event` com nome custom. Frontend dispara como
`CustomEvent("waluna:plugin-event")` na window. Limite de payload: 16 KB.

### `waluna.ui` slots e modal
```lua
waluna.ui.add_sidebar_item({
  id = "my-button",
  label = "Minha pagina",
  icon = "puzzle",
  route = "/plugins",
  badge = "1"
})

waluna.ui.add_player_button({
  id = "skip-custom",
  label = "Pular cena",
  icon = "play",
  event = "skip-custom"
})

waluna.ui.add_anime_action({
  id = "open-site",
  label = "Site oficial",
  event = "open-site"
})

waluna.ui.open_modal({ id = "hello", title = "Plugin", body = "Oi" })
waluna.ui.close_modal("hello")
```
Slots ficam registrados no backend em `GET /plugins/ui`. A sidebar ja renderiza
`sidebar.item`; outros slots ficam disponiveis para telas escutarem por
`waluna:plugin-event` ou por futuras superficies do app.

### `waluna.context.snapshot`
```lua
local ctx = waluna.context.snapshot()
-- ctx.app, ctx.plugin, ctx.profile, ctx.page, ctx.playback,
-- ctx.anime, ctx.episode, ctx.stream, ctx.settings
```
Use quando o plugin precisa de um retrato completo do Waluna sem chamar varias
APIs separadas.

### `waluna.player.get_state`
```lua
local snapshot = waluna.player.get_state()
-- {
--   available = true,
--   player = { currentTime, duration, paused, ... },
--   anime = { title, anilistId, ... },
--   episode = { number, title, source, ... },
--   stream = { type, quality, ... },
--   page = { route, ... },
-- }
```

### `waluna.player.play` / `pause` / `seek` / `set_volume`
```lua
waluna.player.play()           -- requer player:control
waluna.player.pause()          -- requer player:control
waluna.player.seek(120.5)      -- requer player:control (seconds)
waluna.player.set_volume(0.8)  -- requer player:control (0.0 a 1.0)
waluna.player.set_speed(1.25)
waluna.player.next_episode()
waluna.player.previous_episode()
waluna.player.set_subtitle_track("pt-BR")
waluna.player.set_audio_track("ja-JP")
local tracks = waluna.player.get_tracks()
```
Enfileira comandos que o frontend consome via `GET /plugins/commands/poll`.

### `waluna.anime.get_current`
```lua
local anime = waluna.anime.get_current()
-- { title = "...", anilistId = 123, coverImage = "...", ... }
```
Retorna dados do anime sendo assistido. Requer `anime:read`.

### `waluna.episode.get_current`
```lua
local ep = waluna.episode.get_current()
-- { number = 12, title = "...", source = "animefire" }
```
Retorna dados do episodio atual. Requer `episode:read`.

### `waluna.stream.get_current`
```lua
local stream = waluna.stream.get_current()
-- { type = "hls", quality = "1080p", ... }
```
Retorna dados do stream ativo. Requer `stream:read`.

### `waluna.page.get_current`
```lua
local page = waluna.page.get_current()
-- { route = "/watch/...", ... }
```
Retorna dados da pagina atual. Requer `page:read`.

### `waluna.profiles`
```lua
local profiles = waluna.profiles.list()
local active = waluna.profiles.get_active()
waluna.profiles.activate(active.id)
waluna.profiles.register_avatar_manifest("avatars.json")
```
Tambem aceita `create`, `update`, `delete`, `register_avatar_groups` e
`list_avatar_groups`.

### `waluna.library`
```lua
local library = waluna.library.snapshot()
local item = waluna.library.get(21)
waluna.library.set_status(21, "planned")
waluna.library.toggle_favorite(21)
waluna.library.save_progress({
  anilistId = 21,
  title = "One Piece",
  poster = "...",
  episodeNumber = 100,
  currentTime = 120,
  duration = 1440
})
```
Leitura exige `library:read`; escrita exige `library:write`.

### `waluna.sources`
```lua
local enabled = waluna.sources.list_enabled()
local found = waluna.sources.search("animefire", "Witch Hat Atelier", { limit = 5 })
local episodes = waluna.sources.get_episodes("animefire", found.data[1])
local streams = waluna.sources.get_streams("animefire", episodes[1])
```
`search`, `get_anime`, `get_episodes` e `get_streams` aceitam `{ context = { ... } }`
como terceiro argumento.

### `waluna.downloads`
```lua
local downloads = waluna.downloads.list()
local started = waluna.downloads.start({ magnet = "magnet:?xt=..." })
waluna.downloads.pause(started.downloadId)
waluna.downloads.resume(started.downloadId)
waluna.downloads.remove(started.downloadId, false)
```

### `waluna.settings`
```lua
local all = waluna.settings.all()
local quality = waluna.settings.get("playback.defaultQuality")
waluna.settings.set("playback.defaultQuality", "1080")
waluna.settings.patch({ content = { preferredAudio = "sub" } })
```

### `waluna.navigation`
```lua
waluna.navigation.go("/library")
waluna.navigation.open_anime(21)
waluna.navigation.open_watch({ id = "download-id", search = { type = "torrent" } })
waluna.navigation.open_external({ url = "https://anilist.co/anime/21" })
```

### `waluna.assets`
```lua
local icon = waluna.assets.url("icon.png") -- /plugins/<id>/assets/icon.png
local files = waluna.assets.list()
local data = waluna.assets.read_json("manifest.json")

local has_avatar = waluna.assets.exists("avatars/a.png")
local root_files = waluna.assets.list_files("avatars")
local raw = waluna.assets.read_file("original-avatar.json")
local manifest = waluna.assets.read_json_file("avatars.json")

waluna.assets.write("notes.txt", "ok")
waluna.assets.write_base64("avatars/a.png", png_body_base64)
waluna.assets.write_json("avatars.json", { groups = {} })
```
`url`, `list` e `read_json` usam `plugin/assets` e sao servidos via
`/plugins/:id/assets/*`. As APIs `*_file` e `write*` usam caminhos relativos ao
diretorio do plugin para casos como `avatars.json` e `avatars/*.png`.
Escrita bloqueia `plugin.json`, arquivos Lua, arquivos ocultos e qualquer path
com `..`.

### `waluna.schedule`
```lua
waluna.schedule.every({
  id = "refresh_cr_avatars",
  hook = "on_cr_avatars_refresh",
  every = "1mo",          -- s, min, h, d, w, mo; "1mo" = 30 dias
  runOnRegister = false   -- true roda assim que registrar pela primeira vez
})

local jobs = waluna.schedule.status()
local job = waluna.schedule.status("refresh_cr_avatars")
waluna.schedule.clear("refresh_cr_avatars")
```
Schedules sao persistidos em `cache/plugin-storage/<id>/__schedules.json`.
O manager executa apenas plugins habilitados e hooks declarados em
`plugin.json`. Schedules tambem podem ser executados manualmente pela UI de
plugins ou via `POST /plugins/:id/schedules/:schedule_id/run`; esse Force
Update nao altera o proximo horario automatico. O payload do hook agendado
inclui:

```lua
function on_cr_avatars_refresh(ctx, payload)
  -- payload.trigger == "schedule" ou "schedule:manual"
  -- payload.manual == true quando veio do Force Update
  -- payload.schedule.id, nextRunAt, lastSuccessAt, lastError, ...
end
```

O card de plugins mostra proximo run, ultimo sucesso/falha e erro resumido.

Exemplo usado pelo `cr_avatars`: o plugin pode manter um JSON local como cache
e, opcionalmente, baixar um manifest remoto publico antes de reconstruir assets.
No `plugins/cr_avatars/source-config.json`:

```json
{
  "manifestUrl": "https://seu-dominio.example/crunchyroll-avatar.json",
  "timeoutMs": 30000,
  "headers": {
    "user-agent": "Mozilla/5.0",
    "accept": "application/json"
  }
}
```

Se o manifest remoto falhar, o plugin usa o `original-avatar.json` local. Isso
evita token da Crunchyroll no Waluna; apenas o CDN publico dos arquivos e
baixado durante o refresh.

### `waluna.http.request`
```lua
local res = waluna.http.request({
  method = "GET",
  url = "https://example.com/api",
  headers = { ["accept"] = "application/json" },
  timeoutMs = 5000
})
```
Retorna `{ ok, status, headers, body, json }`. Apenas `http://` e `https://`
sao aceitos.

Para binarios, use `download`, que retorna o corpo em base64:

```lua
local res = waluna.http.download({
  url = "https://static.example/avatar.png",
  headers = { ["user-agent"] = "Mozilla/5.0" },
  timeoutMs = 30000
})
if res.ok then
  waluna.assets.write_base64("avatars/avatar.png", res.bodyBase64)
end
```

### `waluna.discord.set_activity` / `clear_activity`
```lua
waluna.discord.set_activity({
  name = "Waluna",
  activityType = "watching", -- playing | listening | watching | competing
  statusDisplayType = "details",
  details = "Assistindo HxH",
  detailsUrl = "https://anilist.co/anime/11061",
  state = "Episodio 1",
  stateUrl = "https://anilist.co/anime/11061",
  largeImageKey = "waluna",
  largeImageText = "Waluna",
  largeImageUrl = "https://anilist.co/anime/11061",
  smallImageKey = "playing",
  smallImageText = "Assistindo",
  startTimestamp = waluna.time.now() * 1000,
  endTimestamp = (waluna.time.now() + 24 * 60) * 1000,
  partyId = "waluna-room-123",          -- opcional, para party/join
  partyCurrentSize = 1,                 -- opcional
  partyMaxSize = 4,                     -- opcional
  joinSecret = "room-secret",           -- opcional, para party/join
  spectateSecret = "spectate-secret",   -- opcional
  matchSecret = "match-secret",         -- opcional
  buttons = {
    { label = "Ver no AniList", url = "https://anilist.co/anime/11061" },
    { label = "Baixar Waluna", url = "https://kyl8.dev" },
  },
})

waluna.discord.clear_activity()
```

Implementacao: crate `discord-rich-presence` (IPC local com Discord Desktop).
`startTimestamp` e `endTimestamp` usam Unix timestamp em milissegundos; quando
os dois sao enviados em atividade `watching` ou `listening`, o Discord mostra a
barra de progresso nativa. A cor/layout do card pertence ao cliente Discord e
nao e controlavel pelo IPC.
**NAO usar serenity** — serenity e framework de Discord BOTS (gateway/HTTP API
com bot token). Para Rich Presence personalizado no perfil do usuario o
protocolo correto e o IPC local.

## Configurando o Discord Rich Presence

O Waluna ja vem com um app id default no `config.toml` bundled (incluindo o
build desktop), entao o **usuario final nao precisa fazer nada**: basta abrir
o Discord Desktop e instalar/rodar o Waluna. Plugins com permissao
`discord:rpc` conseguem atualizar a atividade automaticamente.

Para devs que querem usar uma aplicacao Discord propria:

**Opcao 1 - editar `server/config.toml` (persistente, recomendado):**

```toml
[discord]
app_id = "1234567890123456789"
```

**Opcao 2 - variavel de ambiente (override temporario):**

```powershell
$env:WALUNA_DISCORD_APP_ID = "1234567890123456789"
```

A env var sempre tem prioridade sobre o `config.toml`.

Para criar a aplicacao Discord:

1. https://discord.com/developers/applications -> "New Application"
2. Pegue o "Application ID" na pagina geral
3. Em "Rich Presence > Art Assets", suba imagens com keys que batam com o
   que seu plugin usa em `largeImageKey`/`smallImageKey` (ex: `waluna`,
   `playing`, `paused`)

Erros transitorios (Discord fechado, IPC indisponivel) marcam o servico como
desconectado e sao reportados como erro para o plugin. A proxima chamada
tenta reconectar automaticamente.

## Hooks

Plugins inscrevem-se em hooks via `manifest.hooks` e implementam funcoes Lua
de mesmo nome:

```lua
function on_app_start(ctx, payload)
  return { ok = true }
end
```

Hooks atualmente emitidos pelo core:

- `on_plugin_loaded` — antes do `on_app_start`
- `on_app_start` — apos inicializacao do core
- `on_stream_started` — frontend envia `playback:start`
- `on_player_pause` — frontend envia `playback:pause`
- `on_player_resume` — frontend envia `playback:resume`
- `on_player_seek` — frontend envia `playback:seek`
- `on_player_timeupdate` — frontend envia `playback:timeupdate` (throttled 2s)
- `on_player_ended` — frontend envia `playback:ended`
- `on_episode_change` — frontend envia `playback:episode_changed`
- `on_player_track_changed` — frontend envia `playback:track_changed`
- `on_player_speed_changed` — frontend envia `playback:speed_changed`
- `on_page_changed` — frontend envia `page:changed`
- `on_profile_changed` — frontend envia `profile:changed`
- `on_library_updated` — frontend envia `library:updated`
- `on_download_started` — frontend envia `download:started`
- `on_download_progress` — frontend envia `download:progress`
- `on_download_finished` — frontend envia `download:finished`
- `on_source_enabled` — frontend envia `source:enabled`
- `on_settings_changed` — frontend envia `settings:changed`

Todos os hooks de player sao disparados automaticamente pelo frontend via
`POST /plugins/context/update`. O payload inclui `playback`, `anime`,
`episode`, `stream` e `page` conforme disponivel.

### `ctx`

```ts
interface PluginContext {
  app: { version: string; desktop: boolean };
  profile?: any;
  anime?: any;
  episode?: any;
  player?: any;
  stream?: any;
  extra?: any;
}
```

### Execucao

Cada chamada de hook e executada em uma VM Lua isolada (`mlua::Lua::new()`)
dentro de `tokio::task::spawn_blocking`, para nao bloquear o runtime async
durante scripts longos. Excecoes Lua sao capturadas, gravadas no log do
plugin e atualizam `runtime_status` para `error` com `last_error`.

## Endpoints REST

Base: `/plugins`.

| Method | Path                            | Descricao                                  |
| ------ | ------------------------------- | ------------------------------------------ |
| GET    | `/plugins`                      | Lista plugins                              |
| GET    | `/plugins/:id`                  | Detalhe                                    |
| POST   | `/plugins/reload`               | Re-le manifestos                           |
| POST   | `/plugins/:id/enable`           | Seta `enabled=true` no plugin.json         |
| POST   | `/plugins/:id/disable`          | Seta `enabled=false`                       |
| GET    | `/plugins/:id/logs?lines=N`     | Ultimas N linhas de `<id>.log` (max 1000)  |
| GET    | `/plugins/:id/storage`          | Lista todos os arquivos JSON do storage    |
| GET    | `/plugins/:id/assets/*path`     | Serve arquivos publicos de `plugin/assets` |
| GET    | `/plugins/:id/avatars/*path`    | Serve avatares registrados por plugins     |
| POST   | `/plugins/:id/test-hook`        | Roda hook arbitrario com ctx/payload       |
| GET    | `/plugins/events?since=N&limit=M` | Long-poll de eventos `ui.toast`/`ui.event` |
| POST   | `/plugins/context/update`       | Recebe estado do player/pagina do frontend |
| GET    | `/plugins/commands/poll?since=N`| Consome comandos emitidos por plugins      |
| GET    | `/plugins/ui`                   | Lista slots de UI registrados por plugins  |

### Body de `test-hook`

```json
{
  "hook": "on_app_start",
  "ctx": { "app": { "version": "2.0.0", "desktop": true } },
  "payload": {}
}
```

### Resposta de `events`

```json
{
  "ok": true,
  "since": 0,
  "cursor": 42,
  "count": 2,
  "data": [
    {
      "id": 41,
      "createdAt": 1779517172,
      "type": "ui.toast",
      "pluginId": "api-showcase",
      "payload": { "title": "...", "message": "...", "kind": "success", "durationMs": 3500 }
    }
  ]
}
```

Ring buffer com capacidade default de 256 eventos. `since` no proximo poll
deve ser o `cursor` retornado.

## UI

A pagina `/plugins` (sidebar > Plugins) mostra todos os plugins instalados:

- Switch enable/disable (persistido em `plugin.json`).
- Status badge: Manifest Loaded / Loaded / Disabled / Error.
- Permissoes em chips, sensiveis com destaque ambar.
- Hooks em chips.
- Botoes:
  - Logs — abre modal com auto-refresh de 5s
  - Storage — lista chaves e valores JSON
  - Test Hook — selector de hook + dois textareas (ctx, payload) + botao Run

`Reload Plugins` no header re-le todos os manifestos sem reiniciar o backend.

`usePluginEvents()` no `__root.tsx` faz long-poll continuo e:

- Mostra toasts (`waluna.ui.toast`) via `sonner`.
- Despacha `CustomEvent('waluna:plugin-event')` para `waluna.ui.emit`,
  para outras partes do frontend escutarem (`window.addEventListener(...)`).

`usePluginCommandBridge()` consome `GET /plugins/commands/poll` e aplica
comandos de navegacao/player no frontend. `usePluginUiSlots()` consome
`GET /plugins/ui`; a sidebar ja renderiza slots `sidebar.item`.

## Bugs/observacoes do runtime atual

Auditoria feita durante esta refatoracao:

1. ~~`execute_hook` rodava em sync no contexto async, bloqueando o runtime~~ —
   resolvido com `tokio::task::spawn_blocking` em `manager.emit_hook`.
2. Lua VM e criada por hook (sem cache). E intencional para isolar estado
   entre execucoes; pode ser otimizado no futuro com VM persistente +
   reset/recriacao em caso de erro.
3. Discord IPC e blocking IO; o servico e `Mutex` interno e cada chamada
   curta. Em caso de IPC quebrado, o servico marca-se desconectado e tenta
   reconectar na proxima chamada.
4. Eventos `ui.event`/`ui.toast` tem limite de 16 KB de payload para evitar
   abuso e estouro de memoria do ring buffer.

## Como escrever um novo plugin

1. Crie `plugins/<seu-plugin>/plugin.json` com permissoes minimas.
2. Crie `plugins/<seu-plugin>/plugin.lua`.
3. (Opcional) Reinicie o backend ou chame `POST /plugins/reload`.
4. Plugin aparece em `/plugins` na UI. Use o botao "Test Hook" para validar.
5. Para envio para outros usuarios: zipe o diretorio do plugin. Eles colocam
   em `cache/plugins/` e recarregam.

Veja `plugins/api-showcase/` como template completo.
