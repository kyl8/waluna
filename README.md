# Waluna

Streaming de anime **local-first**. Desktop (Tauri + React) e Android (Kotlin) usando o mesmo servidor em Rust.

> **Beta 0.1** — primeira versão pública. Catálogo e algumas páginas ainda vão mudar bastante nas próximas atualizações.

![Home](docs/screenshots/home.png)

| Detalhes | Player |
| --- | --- |
| ![Info](docs/screenshots/info.png) | ![Player](docs/screenshots/player.png) |

## O que tem

- Desktop (Windows) com player **libmpv**
- App Android que acha o servidor na rede sozinho
- Sources em **JavaScript** (incluída: AnimeFire)
- Plugins em **Lua** (incluídos: Discord RPC, CR Avatars)
- Metadados AniList + TMDB + Fanart.tv (chaves opcionais)
- Biblioteca, histórico, perfis e torrents

## Começar

Veja o [INSTALLATION.md](INSTALLATION.md). Para criar sources e plugins, veja o [DOCS.md](DOCS.md).

```powershell
cd apps/desktop/ui
npm install
npm run desktop:dev
```

## Estrutura

| Pasta | O que é |
| --- | --- |
| `core/` | Núcleo Rust: API, catálogo, dados, streaming e extensões |
| `apps/desktop/ui/` | Interface React do desktop |
| `apps/desktop/native/` | Aplicativo Tauri e integração libmpv |
| `apps/android/` | Aplicativo Android em Kotlin |
| `core/bundled/` | Sources JS e plugins Lua distribuídos com o Waluna |

O `Cargo.toml` da raiz configura o núcleo, o servidor sem interface e o desktop.

## Aviso

O Waluna não hospeda nem distribui conteúdo. Use apenas fontes que você tem direito de acessar.

