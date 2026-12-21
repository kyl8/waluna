---
aside: false
pageClass: wide-page
---

# Arquitetura do Waluna

O Waluna junta biblioteca, downloads torrent, proxy de mídia e extensões em um núcleo Rust só. O desktop conversa com esse núcleo por IPC e o Android usa HTTP na rede local. Assim, a mesma lógica de catálogo, progresso e reprodução atende os dois aplicativos.

## Visão geral e fluxos

<ArchitectureMap />

## Núcleo Rust (`core/src/`)

`core/src/core.rs` inicia o router Axum em `0.0.0.0:8080`. O mesmo router é exposto em memória ao desktop pelo `NativeApiRouter`, então o app Tauri não precisa de uma porta aberta para falar com o core. O Android encontra a máquina na rede local pela descoberta UDP na porta `45889` (`core/src/network.rs`) e faz chamadas HTTP normais.

A persistência fica em `core/src/db/`, com SQLite via `sqlx` em modo `WAL` e `foreign_keys = ON` em cada conexão. Ali entram a biblioteca (`library_entries`), o histórico (`watch_history`), os perfis, o cache de metadados e as sessões de autenticação das sources. As regras ficam nos managers em `core/src/infra/library/`, `core/src/infra/profiles/` e `core/src/infra/sources/`.

O WebSocket `/ws` (`core/src/api/handlers/ws.rs`) leva eventos em tempo real para a interface. Os arquivos de mídia passam pelo proxy em `core/src/api/handlers/sources/registry/media_proxy.rs`, que reescreve playlists HLS, injeta headers privados e atende requisições Range com `SparseRangeCache`.

Os torrents usam `librqbit` em `core/src/infra/torrent/client.rs`, com pré-buffer de cabeçalho e prioridade de faixas pelo `StreamPriorityManager` em `core/src/infra/torrent/stream_priority.rs`. O streaming por range fica em `core/src/api/handlers/stream.rs`.

## Clientes e players

O desktop mora em `apps/desktop/`: a interface React 19 fica em `apps/desktop/ui/` e a camada nativa Tauri v2 em `apps/desktop/native/src/`. O `libmpv` é carregado dinamicamente via `libloading` em `apps/desktop/native/src/mpv.rs`. No Windows, a imagem sai numa janela Win32 nativa (`apps/desktop/native/src/mpv/win_surface.rs`, `vo=gpu`, `gpu-api=d3d11`, `hwdec=auto-safe`) atrás da WebView2 transparente. Se isso falhar, o app cai para `vo=libmpv` (`sw` + `SharedFrame`). As miniaturas rodam em um worker `libmpv` separado em `apps/desktop/native/src/mpv/thumbs.rs`.

O Android fica em `apps/android/app/src/main/`, em Kotlin com Jetpack Compose. O player alterna entre `libmpv` e `libVLC`, protege gestos com dead zones e encontra o servidor local pela descoberta UDP.

## Onde cada arquivo mora

| Camada | No repositório | Em runtime |
| --- | --- | --- |
| Clientes | `apps/desktop/` e `apps/android/` | instalados no dispositivo |
| Núcleo Rust | `core/src/` | processo do core em `0.0.0.0:8080` |
| Plugins embutidos | `core/bundled/plugins/` | desktop `<data_dir>/data/plugins/`; modo web `<cache_dir>/plugins/` |
| Sources embutidas | `core/bundled/sources/` | desktop `<data_dir>/sources/`, copiado no primeiro start; modo web resolve `core/bundled/sources/` ou `sources/` na raiz do projeto |
| Banco SQLite | `core/src/db/` | desktop `<data_dir>/data/waluna.db`; modo web `<cache_dir>/waluna.db` |
| Storage de plugins | `core/src/plugins/manager.rs` | desktop `<data_dir>/data/plugin-storage/`; modo web `<cache_dir>/plugin-storage/` |
| Logs de plugins | `core/src/plugins/manager.rs` | desktop `<data_dir>/logs/plugins/`; modo web `<cache_dir>/logs/plugins/` |
| Logs do core | `core/src/logging.rs` | `<data_dir>/logs/waluna.log.YYYY-MM-DD` |

No desktop, `<data_dir>` é a pasta de dados do app e `<cache_dir>` é a pasta de cache. No modo web ou standalone, os caminhos seguem `cache.base_dir` de `core/src/config.rs`.

## Extensibilidade

| Camada | Runtime | Papel | Diretório padrão |
| --- | --- | --- | --- |
| Plugins | Lua 5.4 (`mlua`, sandbox) | Estendem o app com hooks, slots de UI, temas, cursores nativos, Rich Presence, automações agendadas e acesso à biblioteca, sources e downloads. | `core/bundled/plugins/` para `<data_dir>/data/plugins/` no desktop |
| Sources | QuickJS (`rquickjs`, sandbox) | Fornecem catálogo, episódios e streams de provedores externos com suporte a login e proxy de mídia. | `core/bundled/sources/` para `<data_dir>/sources/` no desktop |

Para entender as APIs de cada runtime, use a [Referência de APIs](/reference/apis). Para colocar a mão no código, comece pelo [Sistema de Plugins](/plugins/overview) ou pelo guia de [Sources](/sources/guide).
