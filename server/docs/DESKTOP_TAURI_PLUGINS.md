# Waluna Desktop: Tauri + Core Integrado + Base de Plugins

Este documento descreve a migracao inicial do Waluna para desktop usando Tauri com o core Rust no mesmo processo. A decisao arquitetural aplicada aqui e a Opcao B: o processo Tauri inicia o frontend na webview e sobe o core HTTP/Axum internamente, sem sidecar.

## Arquitetura Atual Observada

- Backend Rust em `server/`, com Axum, SQLite, torrent via `librqbit`, HLS/direct stream, AniList/AniZip, sources JS e managers de perfil/biblioteca.
- O bin antigo `waluna-back` concentrava inicializacao, migrations, rotas e bind HTTP em `server/src/main.rs`.
- O frontend TanStack em `front/` ja consome o backend por HTTP usando `front/src/server/utils.ts`.
- O fluxo de player, biblioteca, More Like This, torrent, HLS e direct stream depende dos endpoints atuais. Por isso a migracao preserva HTTP local como camada de compatibilidade.

## Arquitetura Implementada

```txt
Waluna Desktop
  |-- Tauri shell: front/src-tauri
  |-- Webview: frontend TanStack atual
  |-- Core Rust integrado: waluna_back::core
      |-- Axum router atual
      |-- torrent/librqbit
      |-- HLS/direct stream
      |-- AniList/AniZip
      |-- perfis e biblioteca SQLite
      |-- SourceManager JS atual
      |-- PluginManager manifest-first
      `-- HookBus base
```

O core foi extraido para `server/src/core.rs`. O bin antigo agora chama o mesmo core:

```rust
core::serve_integrated_http(CoreOptions::web(AppConfig::load())).await
```

O app Tauri chama o core no mesmo processo:

```rust
core::spawn_integrated_http(CoreOptions::desktop(config, paths)).await
```

Isso evita backend paralelo, sidecar e duplicacao de regra de negocio.

## HTTP/Axum Interno

A primeira fase mantem o servidor Axum porque o frontend ja usa fetch HTTP. O servidor:

- escuta somente em loopback;
- tenta usar `127.0.0.1:8080`;
- no desktop, se a porta estiver ocupada, testa `8081..8090` antes de cair para uma porta livre do SO;
- expoe `/desktop/ports` para ver URLs locais livres/ocupadas;
- injeta `window.__WALUNA_DESKTOP_API_URL__` antes do frontend carregar;
- preserva `/health` e endpoints atuais;
- adiciona `/desktop/info` para introspeccao do modo desktop.

Esta escolha reduz risco: TanStack Query, hooks, stores, player, HLS, torrent e biblioteca continuam usando as mesmas rotas.

## Frontend

A mudanca frontend ficou limitada a `front/src/server/utils.ts`.

Deteccao:

```ts
window.__WALUNA_DESKTOP
window.__WALUNA_DESKTOP_API_URL__
window.__TAURI__
window.__TAURI_INTERNALS__
```

No modo web/dev, o fallback continua sendo `http://127.0.0.1:8080`. No modo desktop, o frontend usa a URL injetada pelo Tauri. Nao foram criados stores, hooks ou clients paralelos.

## Diretorios Desktop

O Tauri resolve os diretorios via `app.path().app_data_dir()` e `app.path().app_cache_dir()`.

Layout usado:

```txt
app_data_dir/
  data/
    waluna.db
    plugins/
    plugin-storage/
  logs/
    plugins/

app_cache_dir/
  downloads/
  hls/
  subtitles/
  tmp/
  logs/
```

No modo web/CLI, o comportamento antigo continua baseado em `server/config.toml` e `./cache`.

## Build Desktop

Arquivos adicionados:

```txt
Cargo.toml
build.rs
tauri.conf.json
capabilities/default.json
front/src-tauri/icons/icon.ico
front/src-tauri/src/main.rs
```

Scripts adicionados em `front/package.json`:

```json
{
  "desktop:dev": "node scripts/desktop.mjs dev",
  "desktop:build": "node scripts/desktop.mjs build",
  "desktop:ports": "node scripts/check-ports.mjs"
}
```

O bundle inclui recursos atuais:

```txt
sources/
server/ffmpeg/
```

## Seguranca Tauri

- Capabilities minimas em `front/src-tauri/capabilities/default.json`.
- Sem permissao global de filesystem.
- Sem comandos nativos perigosos expostos.
- Backend interno limitado a loopback.
- CSP permite o minimo pratico para app de streaming: API local, media local, imagens/remotos HTTPS e assets Tauri.

## Pitfalls de Torrent/HLS/Player no Tauri

- Porta local: se `8080` estiver ocupada, o desktop usa porta livre e injeta a URL no frontend.
- CORS/origin: a webview nao roda em `http://localhost`, entao o CORS permissivo continua necessario nesta fase.
- Paths relativos: FFmpeg e sources sao resolvidos via resources do Tauri ou fallback do projeto em dev.
- Cache lock: o `CacheManager` ainda protege sessao torrent; evitar duas instancias apontando para o mesmo cache.
- HLS/media: manter HTTP local evita problemas de range requests, playlists, segmentos e subtitles em custom protocol.
- WebView2: Windows depende do runtime do WebView2, como qualquer app Tauri.

## Base de Plugins Implementada

Arquivos:

```txt
server/src/plugins/
  context.rs
  hook_bus.rs
  manager.rs
  permissions.rs
  types.rs
```

O que ja existe:

- `PluginManifest` para `plugin.json`;
- validacao de `id` e `entry`;
- `PluginManager` com scan de `plugins/*/plugin.json`;
- storage isolado por plugin;
- log isolado por plugin;
- `HookBus` broadcast;
- `PluginContext` serializavel;
- `PermissionSet` e mapa inicial de permissoes para API `waluna.*`;
- emissao base de `on_app_start`.

O que fica para a proxima fase:

- runtime Lua real com `mlua`;
- execucao de hooks Lua;
- binding Rust -> Lua para `waluna.*`;
- eventos reais do player/torrent/HLS chamando `PluginManager::emit_hook`.

## Desenho do Runtime Lua

Runtime recomendado: `mlua`.

Modelo:

- uma VM Lua por plugin;
- carregar somente o entrypoint do plugin;
- injetar tabela global `waluna`;
- converter `PluginContext` via serde;
- bloquear APIs por `PermissionSet`;
- usar storage/logs sempre por `plugin_id`;
- capturar erro por hook sem derrubar o core;
- aplicar timeout via hook/interrupt;
- aplicar limite de memoria quando habilitado no runtime;
- nao expor `io`, `os`, FFI, filesystem ou rede direta por padrao.

Fluxo futuro:

```txt
HookBus event
  -> PluginManager
  -> plugins inscritos no hook
  -> LuaRuntime(plugin_id).call(hook, ctx, payload)
  -> waluna.* valida permissao
  -> resposta/erro vai para log isolado
```

## Permissoes

Exemplos:

```txt
player:read
player:control
anime:read
episode:read
storage:read
storage:write
ui:toast
ui:theme
ui:button
discord:rpc
rooms:sync
http:request
torrent:read
hls:read
```

Regra: API sem permissao retorna erro para o plugin e registra log. O core continua rodando.

## API waluna.* Planejada

v1:

```txt
waluna.log
waluna.time
waluna.storage
waluna.player.get_state
waluna.anime.get_current
waluna.episode.get_current
waluna.ui.toast
waluna.ui.register_theme
waluna.discord.set_activity
waluna.discord.clear_activity
```

v2:

```txt
waluna.player.play/pause/seek
waluna.rooms
waluna.downloads
waluna.subtitles
waluna.ui.add_button
```

v3:

```txt
waluna.torrent
waluna.hls
waluna.http limitado
waluna.sources
automações avançadas
```

## plugin.json

```json
{
  "id": "discord_rpc",
  "name": "Discord RPC",
  "version": "1.0.0",
  "entry": "plugin.lua",
  "permissions": [
    "log:write",
    "time:read",
    "player:read",
    "anime:read",
    "episode:read",
    "discord:rpc"
  ],
  "hooks": [
    "on_plugin_loaded",
    "on_stream_started",
    "on_player_pause",
    "on_player_ended"
  ]
}
```

## Exemplo Lua: Discord RPC

```lua
function on_plugin_loaded(ctx)
  waluna.log.info("Discord RPC plugin carregado")
end

function on_stream_started(ctx)
  waluna.discord.set_activity({
    name = "anime",
    activityType = "watching",
    statusDisplayType = "details",
    details = ctx.anime.title,
    state = "Episodio " .. ctx.episode.number,
    largeImageKey = ctx.anime.poster,
    largeImageText = ctx.anime.title,
    smallImageKey = "playing",
    smallImageText = "Assistindo",
    startTimestamp = waluna.time.now() * 1000
  })
end

function on_player_pause(ctx)
  waluna.discord.set_activity({
    details = "Pausado: " .. ctx.anime.title,
    state = "Episodio " .. ctx.episode.number
  })
end

function on_player_ended(ctx)
  waluna.discord.clear_activity()
end
```

## Exemplo Lua: Theme

```json
{
  "id": "lain_terminal",
  "name": "Lain Terminal",
  "version": "1.0.0",
  "entry": "plugin.lua",
  "permissions": ["log:write", "ui:theme"],
  "hooks": ["on_plugin_loaded"]
}
```

```lua
function on_plugin_loaded(ctx)
  waluna.ui.register_theme({
    id = "lain_terminal",
    name = "Lain Terminal",
    css = "./theme.css",
    preview = "./preview.png"
  })
end
```

## Exemplo Lua: Sync Playback

```lua
room = nil
is_host = false

function create_room(ctx)
  is_host = true
  room = waluna.rooms.create({
    title = ctx.anime.title,
    episode = ctx.episode.number,
    mode = "host_only"
  })
  return room
end

function join_room(ctx, room_id)
  is_host = false
  room = waluna.rooms.join(room_id)
  waluna.player.pause()
end

function on_player_play(ctx)
  if not is_host or room == nil then return end
  waluna.rooms.broadcast(room.id, {
    type = "play",
    position = ctx.player.position,
    server_time = waluna.time.now()
  })
end

function on_player_pause(ctx)
  if not is_host or room == nil then return end
  waluna.rooms.broadcast(room.id, {
    type = "pause",
    position = ctx.player.position,
    server_time = waluna.time.now()
  })
end

function on_room_message(ctx, msg)
  if is_host then return end
  if msg.type == "play" then
    local target = msg.position + ((waluna.time.now() - msg.server_time) / 1000)
    waluna.player.seek(target)
    waluna.player.play()
  end
  if msg.type == "pause" then
    waluna.player.seek(msg.position)
    waluna.player.pause()
  end
end
```

## Estrategia Futura

- Auto updater: usar plugin oficial de updater do Tauri, assinado, depois que o bundle estiver estavel.
- Tray: comando Tauri nativo, sem passar pelo Axum.
- Discord RPC: modulo nativo no core, exposto a Lua somente via `discord:rpc`.
- Magnet links: registrar protocolo no Tauri e encaminhar para endpoint atual de torrent.
- Plugins Lua: adicionar `mlua` com VM isolada por plugin e tabela `waluna`.
- Sources JS: runtime QuickJS embutido; mover sources instalaveis para `data/sources`.
- Biblioteca SQLite: desktop ja separa DB em data dir; proximo passo e migracao controlada do DB antigo.
- Watch party: comecar via plugin/rooms, depois promover para feature nativa se estabilizar.
- Themes: registrar CSS via plugin, aplicar no frontend por endpoint/evento interno.
- Painel de logs: expor logs do PluginManager por endpoint somente local.
- Remocao futura da TUI: agora o core esta separado do bin, entao a TUI fica opcional.
