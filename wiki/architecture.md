---
aside: false
pageClass: wide-page
title: Arquitetura
description: Como clientes Desktop e Android se conectam ao núcleo Rust do Waluna.
---

# Arquitetura

O Waluna concentra biblioteca, downloads torrent, proxy de mídia e runtimes de extensão em um único núcleo Rust (`core/`). O desktop fala com o núcleo por IPC em memória; o Android conecta por HTTP na rede local ou roda o próprio núcleo via **Waluna Server**.

<ArchitectureMap />

## Camadas principais

### Núcleo Rust (`core/src/`)

- **Entrada unificada (`core/src/core.rs`)**: sobe o router Axum em `0.0.0.0:8080`, expõe o mesmo router via `NativeApiRouter` (IPC sem abrir porta) e anuncia a instância na LAN por UDP (`45889`) e `/health`.
- **Persistência (`core/src/db/`)**: SQLite via `sqlx` em modo `WAL` com `foreign_keys = ON`, guardando biblioteca, histórico, perfis isolados, cache de metadados e sessões autenticadas.
- **Tempo real e mídia**: WebSocket `/ws` transmite eventos ao vivo; o proxy de mídia reescreve playlists HLS, injeta headers privados e atende `Range` com `SparseRangeCache`.
- **Torrents (`core/src/infra/torrent/`)**: sessão `librqbit` com pré-buffer de cabeçalho e prioridade dinâmica de faixas para reprodução imediata via `Range`.

### Clientes (`apps/`)

- **Desktop (`apps/desktop/`)**: interface React 19 sobre Tauri v2 e `libmpv` em superfície Win32 D3D11 dedicada com fallback automático para `vo=libmpv`.
- **Android (`apps/android/`)**: app cliente em Kotlin + Jetpack Compose com escolha automática entre o PC na rede local e o APK standalone **Waluna Server** (`:server-app`, que embute `libwaluna_mobile.so` via JNI).

## Onde cada dado vive

| Camada | Código | Runtime (Desktop) |
| --- | --- | --- |
| Clientes | `apps/desktop/`, `apps/android/` | Aplicativo instalado |
| Núcleo Rust | `core/src/` | Processo local (`0.0.0.0:8080`) |
| Banco SQLite | `core/src/db/` | `<data_dir>/data/waluna.db` |
| Sources QuickJS | `core/bundled/sources/` | `<data_dir>/sources/` |
| Plugins Lua 5.4 | `core/bundled/plugins/` | `<data_dir>/data/plugins/` |
| Storage de plugins | `core/src/plugins/manager.rs` | `<data_dir>/data/plugin-storage/` |
| Logs | `core/src/logging.rs` | `<data_dir>/logs/` |

Para consultar cada método exposto pelos runtimes, abra o [Índice de APIs](/reference/apis), o guia de [Sources JS](/sources/guide) ou o guia de [Plugins Lua](/plugins/overview).
