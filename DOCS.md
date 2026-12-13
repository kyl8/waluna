# Docs

## Sources (JavaScript)

Uma source é um arquivo `.js` em `core/bundled/sources/` registrado no
`index.json` (ou em `index.local.json` para extensões privadas no checkout).
Roda em sandbox QuickJS com limite de tempo e memória.

**index.json**

```json
{
  "id": "minha-source",
  "name": "Minha Source",
  "version": "1.0.0",
  "file": "./minha-source.js",
  "sourceType": "anime",
  "contentType": "direct_streaming",
  "enabled": true,
  "priority": 50,
  "hasAuth": false,
  "auth": { "type": "none" },
  "matching": { "requiresManualSelection": true, "candidateIdFields": ["url", "id"] },
  "language": ["pt-BR"],
  "timeoutMs": 20000
}
```

**minha-source.js**

```js
export default {
  id: "minha-source",
  async search(query) { return [{ id: "x", title: query, url: "https://..." }]; },
  async getAnime(item) { return item; },
  async getEpisodes(anime) { return [{ id: "1", number: 1, title: "Episódio 1", url: "https://..." }]; },
  async getStreams(episode) {
    return [{ url: "https://.../video.m3u8", quality: "Auto", streamType: "hls" }];
  },
};
```

O transporte de mídia repassa os headers declarados pela source e reescreve
playlists que precisam passar pelo Waluna. Não converte vídeo nem extrai faixas;
o player nativo lê áudio e legendas.

No desktop, a janela de conexão usa o nome e `iconUrl` do manifesto.
Para login via página, declare `auth.loginUrl`: o fluxo comum captura
cookies da source ou tokens no retorno do navegador. Para um provedor
Supabase com PKCE, configure `auth.desktop.supabasePkce`: `authorizationUrl`
(com o provedor na query, se necessário), `tokenUrl` na mesma origem e
`redirectUrl` cadastrado no provedor. A chave pública vem do header `apikey`
em `auth.renewHeaders`. Opcionalmente, `auth.desktop.accountUrl` indica quais cookies
do provedor limpar ao trocar de conta. Sem login por página, a tela de
Sources aceita cookie manual ou um token de acesso quando `auth.type` é
`"jwt"`. O Android continua usando `auth.mobile`.

## Plugins (Lua)

Cada plugin é uma pasta com `plugin.json` + `plugin.lua`. Os exemplos
distribuídos ficam em `core/bundled/plugins/` no checkout.

```json
{
  "id": "meu-plugin",
  "name": "Meu Plugin",
  "version": "1.0.0",
  "entry": "plugin.lua",
  "enabled": true,
  "permissions": ["log:write", "player:read"],
  "hooks": ["on_app_start", "on_stream_started"]
}
```

```lua
function on_app_start(ctx, payload)
  waluna.log.info({ message = "olá" })
  return { ok = true }
end
```

**Hooks:** `on_app_start`, `on_plugin_disabled`, `on_stream_started`, `on_player_pause`,
`on_player_resume`, `on_player_seek`, `on_player_ended`, `on_episode_change`, `on_page_changed`,
`on_profile_changed`, `on_library_updated`, `on_download_*`, `on_settings_changed`.

**Permissões → API `waluna.*`**

| Permissão | API |
| --- | --- |
| `log:write` | `waluna.log.info/warn/error` |
| `storage:read/write` | `waluna.storage.get/set` |
| `time:read` | `waluna.time.now()` |
| `anime:read`, `episode:read`, `stream:read`, `page:read` | `waluna.anime/episode/stream/page.get_current()` |
| `player:read` | `waluna.player.get_state/get_tracks` |
| `http:request` | `waluna.http.request/download` |
| `discord:rpc` | `waluna.discord.set_activity/clear_activity` |
| `profiles:avatars` | registrar avatares extras |
| `schedule:read/write` | tarefas agendadas |
| `assets:read/write` | arquivos dentro da pasta do plugin |

Sem a permissão declarada, a chamada falha. Execução tem limite de tempo/memória e sem acesso a disco fora do plugin.

### Plugins incluídos

- **discord-rpc** — mostra o que você assiste/navega.
- **cr_avatars** — avatares extras para perfis.

## API HTTP do servidor

Base: `http://127.0.0.1:8080` (no Android/Vite também via `/api`).

| Rota | Descrição |
| --- | --- |
| `GET /health` | status |
| `GET /anime/trending`, `/anime/season`, `/anime/search` | catálogo |
| `GET /anime/:id`, `/anime/:id/episodes` | detalhes e episódios |
| `GET /profiles`, `/library` | perfis e biblioteca |
| `GET /sources`, `/sources/:id/episodes` | sources |
| `GET /sources/:id/proxy/:token/playlist.m3u8` | proxy HLS |
| `POST /plugins/context/update` | contexto do player para plugins |
| `GET /images/proxy?url=` | proxy de imagens |
| `GET /ws` | Eventos locais do desktop: downloads, plugins e diagnóstico |

## Configuração

`core/config.toml` — porta, cache, Discord. Variáveis: `WALUNA_DISCORD_APP_ID`, `TMDB_API_KEY`,
`TMDB_READ_ACCESS_TOKEN`, `FANART_TV_API_KEY`.
