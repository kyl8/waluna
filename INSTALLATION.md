# Instalação

## Desktop (Windows)

Para instalar a beta, baixe o `.exe` em [Releases](https://github.com/kyl8/waluna/releases).
O instalador inclui o core, o libmpv e o instalador offline do WebView2.

### Desenvolvimento

**Requisitos:** Node 20+, Rust estável, [libmpv](https://mpv.io/installation/) (`libmpv-2.dll`).

```powershell
git clone https://github.com/kyl8/waluna
cd waluna\apps\desktop\ui
npm install
npm run desktop:dev      # desenvolvimento
npm run desktop:build    # instalador de desenvolvimento
```

Coloque o `libmpv-2.dll` ao lado do executável ou em `%LOCALAPPDATA%\app.waluna.desktop\mpv`
(ou defina `WALUNA_LIBMPV` com o caminho completo).

Para reproduzir o instalador público, extraia `libmpv-2.dll` e `LICENSE.LGPL`
do build LGPL indicado em [THIRD_PARTY.md](THIRD_PARTY.md) para
`target/bundle-runtime/` na raiz. A partir de `apps/desktop/ui`, execute:

```powershell
npm run desktop:build -- --config ../../../tauri.release.conf.json
```

O player nativo não exige os executáveis FFmpeg/FFprobe. As faixas de
áudio e legendas são lidas diretamente pelo player.

Na primeira abertura você escolhe um perfil e pode colar suas chaves de API (opcional).

## Servidor sem janela

O `Cargo.toml` da raiz define o desktop e o servidor. Para iniciar apenas o
servidor, execute na pasta `core` (assim ele lê o `config.toml` local):

```powershell
cd core
cargo run --features server-cli --bin waluna-back
```

## Chaves de API (opcional)

Sem chaves o app funciona; com elas ficam melhores títulos em PT-BR e artes limpas.

| Chave | Para quê | Onde pegar |
| --- | --- | --- |
| TMDB | Títulos e sinopses PT-BR | themoviedb.org/settings/api |
| Fanart.tv | Logos e fundos sem texto | fanart.tv/get-an-api-key |

Cole em **Configurar integrações** na primeira execução, ou crie `userkeys.json` na raiz
(já ignorado pelo git) / use `apps/desktop/ui/.env` (veja `.env.example`).

## Android

1. Use um core já acessível ao celular pela sua rede privada. O desktop padrão
   escuta apenas em `127.0.0.1`; instalar o APK não habilita acesso LAN.
2. Conecte o celular à mesma rede e abra o app. Ele procura o servidor nas
   portas 8080/3001. Se não achar, use **Outro endereço ou VPN**.

Não encaminhe a porta do core para a internet. O pareamento atual não
autentica todas as rotas HTTP de um core exposto à rede.

Para compilar:

```powershell
cd apps/android
.\gradlew.bat assembleRelease
adb install -r app\build\outputs\apk\release\app-release.apk
```

## Discord RPC

O plugin vem ativado. Basta ter o Discord Desktop aberto. Para usar seu próprio app,
defina `WALUNA_DISCORD_APP_ID` ou `[discord] app_id` em `core/config.toml`.

## Sources privadas

No checkout, fontes pessoais ficam em `core/bundled/sources/index.local.json`
(ignorado pelo Git) e são somadas ao `index.json`. A pasta de dados de uma
instalação existente continua usando `sources/` e não precisa ser movida.
