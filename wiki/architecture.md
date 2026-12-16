# Arquitetura do Waluna

O Waluna centraliza metadados, biblioteca offline, downloads torrent, proxy de mídia e extensibilidade em um único núcleo Rust, consumido pelo app Desktop (IPC em processo) e pelo app Android (HTTP + descoberta automática na LAN).

```mermaid
flowchart LR
  subgraph Core["Core Rust (core/src)"]
    API["Axum HTTP (:8080) + NativeApiRouter IPC"]
    DB["SQLite WAL (library_entries, watch_history, profiles, settings)"]
    TOR["librqbit (Torrents + StreamPriority)"]
    PROXY["Media Proxy (HLS + SparseRangeCache)"]
    PLUG["PluginManager (Lua 5.4 / mlua)"]
    SRC["SourceManager (QuickJS / rquickjs)"]
    WS["WebSocket Hub (/ws)"]
  end

  subgraph Clients["Clientes"]
    DESK["Desktop (Tauri v2 + React 19 + libmpv GPU wid)"]
    AND["Android (Kotlin + Compose + libmpv/libVLC)"]
  end

  DESK <-->|IPC + /ws| API
  AND <-->|HTTP LAN + UDP :45889| API
  API --> DB
  API --> TOR
  API --> PROXY
  API --> PLUG
  API --> SRC
  PLUG --> WS
```

## 1. Core (`core/src/`)

- **Servidor único**: `core/src/core.rs` sobe o router Axum (`0.0.0.0:8080`) com descoberta LAN via UDP (`45889`) e expõe o mesmo router em memória (`NativeApiRouter`) para o Tauri Desktop sem custo de rede.
- **Persistência (`core/src/db/`)**: SQLite via `sqlx` em modo `WAL` com `foreign_keys = ON` por conexão. Mantém fonte única de verdade da biblioteca (`library_entries`), histórico cronológico (`watch_history`), perfis, cache de metadados (AniList/TMDB/Fanart.tv) e sessões de auth de sources.
- **Torrents (`core/src/infra/torrent/`)**: `librqbit` com pré-buffer automático de cabeçalho/Cues (`StreamPriorityManager`) e streaming HTTP por range (`/api/torrents/:id/stream/:file_id`).
- **Proxy de mídia (`core/src/api/handlers/sources/registry/media_proxy.rs`)**: reescreve playlists HLS com headers privados e mantém cache esparso em RAM (`SparseRangeCache`) para seeks rápidos e miniaturas.

## 2. Camada de Player

- **Desktop (`apps/desktop/native/src/mpv.rs`)**: `libmpv` carregado dinamicamente (`libloading`). No Windows, renderiza em janela Win32 nativa (`win_surface.rs`, `vo=gpu`, `gpu-api=d3d11`, `hwdec=auto-safe`) atrás do WebView2 transparente, com fallback automático para `vo=libmpv` (`sw` + `SharedFrame`). Miniaturas usam um worker `libmpv` dedicado (`mpv/thumbs.rs`).
- **Android (`apps/android/`)**: app nativo em Kotlin + Jetpack Compose com alternância entre `libmpv` e `libVLC`, gestos protegidos por dead zones e descoberta automática do servidor local.

## 3. Camada de Extensibilidade

| Camada | Runtime | Papel | Diretório padrão |
| --- | --- | --- | --- |
| **Plugins** | Lua 5.4 (`mlua`, sandbox) | Estendem comportamento, integrações (Discord RPC), tema/CSS, cursores nativos, slots de UI e automações agendadas. | `core/bundled/plugins/` → `<data_dir>/plugins/` |
| **Sources** | QuickJS (`rquickjs`, sandbox) | Fornecem catálogo, episódios e streams (direto, HLS, embed ou magnet) de provedores externos. | `core/bundled/sources/` → `<data_dir>/sources/` |
