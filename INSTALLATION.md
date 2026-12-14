# Instalação

## Desktop (Windows)

Para usar a versão portable, baixe e extraia `Waluna-*-Windows-x64-Portable.zip` em [Releases](https://github.com/kyl8/waluna/releases) e execute `Waluna.exe`. Não há instalador NSIS. Windows precisa do [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) instalado.

### Desenvolvimento e build portable

**Requisitos:** Node 20+, Rust estável e runtime [libmpv](https://mpv.io/installation/) (`libmpv-2.dll`).

```powershell
cd apps/desktop/ui
npm install
npm run desktop:dev       # desenvolvimento
npm run desktop:portable  # gera ZIP portable em target/release/bundle
```

Antes de gerar o portable, extraia `libmpv-2.dll` e `LICENSE.LGPL` do build LGPL indicado em [THIRD_PARTY.md](THIRD_PARTY.md) para `target/bundle-runtime/` na raiz do repositório. O ZIP inclui esses arquivos e os recursos do app. O build não gera instalador.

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

Não encaminhe a porta do core para a internet. A API é destinada à rede privada.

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
