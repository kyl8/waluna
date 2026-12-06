# Instalação

## Desktop (Windows)

**Requisitos:** Node 20+, Rust estável, [libmpv](https://mpv.io/installation/) (`libmpv-2.dll`).

```powershell
git clone https://github.com/kyl8/waluna
cd waluna\front
npm install
npm run desktop:dev      # desenvolvimento
npm run desktop:build    # instalador
```

Coloque o `libmpv-2.dll` ao lado do executável ou em `%LOCALAPPDATA%\app.waluna.desktop\mpv`
(ou defina `WALUNA_LIBMPV` com o caminho completo).

Na primeira abertura você escolhe um perfil e pode colar suas chaves de API (opcional).

## Servidor sem janela

O `Cargo.toml` da raiz define o desktop e o servidor. Para iniciar apenas o
servidor, execute na pasta `server` (assim ele lê o `config.toml` local):

```powershell
cd server
cargo run --features server-cli --bin waluna-back
```

## Chaves de API (opcional)

Sem chaves o app funciona; com elas ficam melhores títulos em PT-BR e artes limpas.

| Chave | Para quê | Onde pegar |
| --- | --- | --- |
| TMDB | Títulos e sinopses PT-BR | themoviedb.org/settings/api |
| Fanart.tv | Logos e fundos sem texto | fanart.tv/get-an-api-key |

Cole em **Configurar integrações** na primeira execução, ou crie `userkeys.json` na raiz
(já ignorado pelo git) / use `front/.env` (veja `.env.example`).

## Android

1. Instale o Waluna no PC e deixe aberto.
2. Conecte o celular **na mesma rede Wi-Fi**.
3. Instale o APK e abra o app — ele procura o servidor sozinho (portas 8080/3001).
4. Se não achar, toque em **Outro endereço ou VPN** e digite `IP-DO-PC:8080`.

Para compilar:

```powershell
cd WalunaMobile
.\gradlew.bat assembleRelease
adb install -r app\build\outputs\apk\release\app-release.apk
```

## Discord RPC

O plugin vem ativado. Basta ter o Discord Desktop aberto. Para usar seu próprio app,
defina `WALUNA_DISCORD_APP_ID` ou `[discord] app_id` em `server/config.toml`.

## Sources privadas

Fontes pessoais ficam em `sources/index.local.json` (ignorado pelo git) e são somadas ao `index.json`.
