# Sistema de Plugins (Lua 5.4)

Os plugins do Waluna rodam em uma sandbox **Lua 5.4** embutida (`mlua` em `core/src/plugins/lua_runtime.rs`), sem acesso direto ao sistema de arquivos do host nem a bibliotecas inseguras.

## Sandbox e Limites

- **Bibliotecas habilitadas**: `coroutine`, `table`, `string`, `utf8`, `math`.
- **Bloqueadas**: `io`, `os`, `package`, `debug`, `dofile`, `loadfile`, `load`.
- **Isolamento por chamada**: cada disparo de hook cria uma VM limpa, carrega o bytecode compilado em cache (até 64 entradas por `(len, mtime)`) e chama a função global `hook(ctx, payload)`.
- **Limites padrão**:
  - Memória Lua: `4 MiB` (ajustável via `WALUNA_PLUGIN_LUA_MEM_LIMIT_BYTES`).
  - Instruções por hook: `50.000.000` (`5.000` ticks × `10.000` instruções).
  - Tempo máximo por hook: `300s`.
  - Resposta HTTP (`waluna.http`): até `16 MiB`.

## Manifesto (`plugin.json`)

Cada plugin vive em uma subpasta dentro do diretório de plugins contendo `plugin.json` e seu arquivo de entrada (`entry`, geralmente `plugin.lua`):

```json
{
  "id": "meu-plugin",
  "name": "Meu Plugin",
  "version": "1.0.0",
  "entry": "plugin.lua",
  "description": "Descrição objetiva do plugin.",
  "author": "seu-nome",
  "enabled": true,
  "permissions": [
    "log:write",
    "storage:read",
    "storage:write",
    "ui:toast",
    "ui:settings"
  ],
  "hooks": [
    "on_app_start",
    "on_stream_started",
    "on_settings_change",
    "on_plugin_disabled"
  ]
}
```

- `id`: apenas ASCII `[a-zA-Z0-9-_.]`.
- Qualquer chamada a uma API sem a permissão correspondente em `permissions` lança `missing plugin permission '<perm>'`.

## Permissões Reais

| Permissão | Módulo liberado |
| --- | --- |
| `log:write` | `waluna.log.{debug,info,warn,error}` |
| `time:read` | `waluna.time.now()` |
| `storage:read` / `storage:write` | `waluna.storage.{get,set}` |
| `ui:toast` / `ui:event` / `ui:slot` / `ui:modal` | Toasts, eventos, botões/itens de menu e modais |
| `ui:style` (ou `ui:theme`) | `waluna.ui.{set_style,clear_style}` |
| `ui:settings` | `waluna.ui.{register_settings,get_settings}` |
| `ui:cursor` | `waluna.ui.{set_native_cursors,clear_native_cursors}` |
| `player:read` / `player:control` | Estado/faixas e controle de reprodução |
| `anime:read` / `episode:read` / `stream:read` / `page:read` / `context:read` | Leitura do contexto atual |
| `navigation:control` | Navegação no app e URLs externas |
| `assets:read` / `assets:write` | Leitura/escrita confinada ao diretório do plugin |
| `schedule:read` / `schedule:write` | Tarefas recorrentes (`waluna.schedule.*`) |
| `http:request` | `waluna.http.{request,download}` |
| `discord:rpc` | `waluna.discord.{set_activity,clear_activity}` |
| `library:read` / `library:write` | Leitura e mutação da biblioteca do perfil ativo |
| `sources:read` / `sources:write` | Consulta e reload de sources |
| `downloads:read` / `downloads:control` | Status e controle de downloads torrent |
| `settings:read` / `settings:write` | Configurações globais do Waluna |
| `profiles:read` / `profiles:write` / `profiles:avatars` | Perfis e packs de avatar |

## Ciclo de Vida e Hooks

### Hooks de ciclo de vida
- `on_app_start(ctx, payload)`: inicialização do app (registre settings, slots, estilos ou schedules aqui).
- `on_settings_change(ctx, payload)`: disparado ao salvar configurações do próprio plugin (`payload = { pluginId, values, settings }`).
- `on_plugin_disabled(ctx, payload)`: limpeza obrigatória (limpe estilos, cursores nativos, Rich Presence ou schedules).

### Hooks de reprodução e app
Disparados via `POST /plugins/context/update`:
- Player: `on_stream_started`, `on_player_pause`, `on_player_resume`, `on_player_ended`, `on_player_seek`, `on_player_timeupdate`, `on_episode_change`, `on_player_track_changed`, `on_player_speed_changed`.
- App: `on_page_changed`, `on_profile_changed`, `on_library_updated`, `on_download_started`, `on_download_progress`, `on_download_finished`, `on_source_enabled`, `on_settings_changed`.

Estrutura recebida em toda função de hook:
- `ctx`: `{ app = { version, desktop }, profile, anime, episode, player, stream, extra }`.
- `payload`: `{ type, playback, anime, episode, stream, page }` (ou objeto específico do hook).
