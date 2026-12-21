# Sistema de Plugins (Lua 5.4)

Um plugin do Waluna roda em Lua 5.4 numa sandbox embutida (`mlua` em `core/src/plugins/lua_runtime.rs`). O script não acessa o sistema de arquivos do host e também não importa bibliotecas inseguras.

Plugins do repositório ficam em `core/bundled/plugins/`. No desktop, o core copia os embutidos para `<data_dir>/data/plugins/` e carrega cada plugin de uma subpasta própria, como `<data_dir>/data/plugins/meu-plugin/`. No modo web ou standalone, a pasta base é `<cache_dir>/plugins/`.

## Sandbox e limites

Só estas bibliotecas ficam disponíveis: `coroutine`, `table`, `string`, `utf8` e `math`. Já `io`, `os`, `package`, `debug`, `dofile`, `loadfile` e `load` ficam bloqueadas.

Cada disparo de hook cria uma VM limpa, carrega o bytecode compilado em cache (até 64 entradas por `(len, mtime)`) e chama a função global `hook(ctx, payload)`.

| Limite | Valor padrão |
| --- | --- |
| Memória Lua | `4 MiB` (ajustável por `WALUNA_PLUGIN_LUA_MEM_LIMIT_BYTES`) |
| Instruções por hook | `50.000.000` (5.000 ticks de 10.000 instruções) |
| Tempo máximo por hook | `300s` |
| Resposta HTTP (`waluna.http`) | até `16 MiB` |

## Manifesto (plugin.json)

Cada plugin mora numa subpasta do diretório de plugins. Essa pasta precisa de um `plugin.json` e do arquivo de entrada apontado por `entry`, quase sempre `plugin.lua`.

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

O `id` aceita apenas ASCII em `[a-zA-Z0-9-_.]`. Se o script chamar uma API sem a permissão correspondente em `permissions`, o runtime lança `missing plugin permission '<perm>'`.

## Permissões

Cada permissão libera um conjunto fechado de funções. A referência completa de assinaturas, tipos, exemplos e notas de integração fica na página [Referência de APIs](/reference/apis).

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

## Ciclo de vida e hooks

Os hooks de ciclo de vida são disparados pelo próprio gerenciador de plugins:

- `on_app_start(ctx, payload)`: inicialização do app. Use aqui para registrar settings, slots, estilos ou schedules.
- `on_settings_change(ctx, payload)`: disparado quando as configurações do plugin são salvas (`payload = { pluginId, values, settings }`).
- `on_plugin_disabled(ctx, payload)`: limpeza obrigatória. Remova estilos, cursores nativos, Rich Presence e schedules registrados.

Os hooks de reprodução e de app chegam por `POST /plugins/context/update`:

- Player: `on_stream_started`, `on_player_pause`, `on_player_resume`, `on_player_ended`, `on_player_seek`, `on_player_timeupdate`, `on_episode_change`, `on_player_track_changed`, `on_player_speed_changed`.
- App: `on_page_changed`, `on_profile_changed`, `on_library_updated`, `on_download_started`, `on_download_progress`, `on_download_finished`, `on_source_enabled`, `on_settings_changed`.

Toda função de hook recebe dois argumentos:

- `ctx`: `{ app = { version, desktop }, profile, anime, episode, player, stream, extra }`.
- `payload`: `{ type, playback, anime, episode, stream, page }`, ou um objeto específico do hook.
