---
title: Publicando no Marketplace
description: Estrutura do marketplace.json, envio para o repositório oficial waluna-extensions ou criação do seu próprio repositório.
---

# Publicando no Marketplace

O Marketplace do Waluna lê um índice <DocChip type="json" label="marketplace" href="#estrutura-do-indice" /> hospedado em qualquer repositório GitHub ou servidor HTTPS.

O repositório oficial já vem configurado no app:

<div style="display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 6px;">
  <DocChip type="github" label="kyl8/waluna-extensions" href="https://github.com/kyl8/waluna-extensions" />
  <DocChip type="json" label="marketplace" href="https://github.com/kyl8/waluna-extensions/blob/main/marketplace.json" />
  <DocChip type="copy" label="gh:kyl8/waluna-extensions" />
</div>

## Estrutura do índice {#estrutura-do-indice}

```json
{
  "schemaVersion": 1,
  "name": "Waluna Extensions",
  "updatedAt": "2026-04-20T00:00:00Z",
  "items": [
    {
      "id": "anibunker",
      "kind": "source",
      "name": "AniBunker",
      "version": "1.0.0",
      "minWalunaVersion": "0.1.13",
      "platforms": ["desktop", "mobile"],
      "media": "both",
      "languages": ["pt-BR"],
      "nsfw": false,
      "sourceType": "anime",
      "description": "Streaming de animes legendados e dublados em HD.",
      "author": "kyl8",
      "iconUrl": "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/sources/anibunker/icon.png",
      "manifestUrl": "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/sources/anibunker/source.json",
      "payloadUrl": "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/sources/anibunker/anibunker.js",
      "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    },
    {
      "id": "discord-rpc",
      "kind": "plugin",
      "name": "Discord Rich Presence",
      "version": "1.0.0",
      "minWalunaVersion": "0.1.13",
      "platforms": ["desktop"],
      "description": "Mostra no Discord o anime e episódio que você está assistindo.",
      "author": "kyl8",
      "manifestUrl": "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/plugins/discord-rpc/plugin.json",
      "payloadUrl": "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/plugins/discord-rpc/plugin.lua",
      "permissions": ["discord:rpc", "player:read", "log:write"],
      "allow": {
        "domains": [],
        "readPaths": [],
        "writePaths": []
      },
      "unsafeFlags": [],
      "files": [
        {
          "path": "assets/badge.png",
          "url": "https://raw.githubusercontent.com/kyl8/waluna-extensions/main/plugins/discord-rpc/assets/badge.png"
        }
      ]
    }
  ]
}
```

## Campos importantes

| Campo | Obrigatório | Descrição |
| --- | --- | --- |
| `id` | Sim | Identificador estável (`[a-z0-9-_.]`), idêntico ao manifesto. |
| `kind` | Sim | `"source"` ou `"plugin"`. |
| `version` | Sim | Versão semântica (`"1.0.0"`). Incrementar dispara atualização no Marketplace. |
| `manifestUrl` | Sim | URL direta para o `source.json` ou `plugin.json`. |
| `payloadUrl` | Sim | URL direta para o arquivo principal (`.js` ou `.lua`). |
| `sha256` | Recomendado | Hash SHA-256 em hex do arquivo de `payloadUrl` para verificação de integridade. |
| `files` | Opcional | Arquivos extras (módulos auxiliares, ícones, assets) baixados dentro da pasta da extensão. |
| `platforms` | Recomendado | `["desktop", "mobile"]` para Sources; `["desktop"]` para Plugins Lua. |
| `permissions` / `allow` | Plugins | Espelha as permissões do `plugin.json` para revisão antes da instalação. |

## Como publicar sua extensão

Você tem **duas formas** de distribuir sua Source ou Plugin: enviar para o catálogo oficial ou manter o seu próprio repositório independente.

### Repositório oficial

Ideal para que sua extensão apareça automaticamente para todo mundo que usa o Waluna.

1. Faça um fork de <DocChip type="github" label="kyl8/waluna-extensions" href="https://github.com/kyl8/waluna-extensions" />.
2. Crie a pasta `sources/<seu-id>/` ou `plugins/<seu-id>/` com o manifesto, o script principal e o ícone.
3. Teste localmente no **Playground** do Waluna Desktop (verificando busca, episódios, streams ou hooks sem erros).
4. Adicione a entrada correspondente em <DocChip type="json" label="marketplace" href="https://github.com/kyl8/waluna-extensions/blob/main/marketplace.json" /> com o `sha256` atualizado.
5. Abra um Pull Request descrevendo o que a extensão faz e quais domínios ou permissões utiliza.

### Seu próprio repositório

Ideal para extensões privadas, testes rápidos ou catálogos próprios da comunidade.

1. Crie um repositório público no GitHub (ex: `seu-usuario/minhas-extensoes`) ou qualquer hospedagem HTTPS estática.
2. Coloque o arquivo <DocChip type="json" label="marketplace" href="#estrutura-do-indice" /> na raiz (`main/marketplace.json`) apontando `manifestUrl`, `payloadUrl` e `iconUrl` para as URLs `raw.githubusercontent.com` do seu repositório.
3. No Waluna, abra **Marketplace -> Repositórios -> Adicionar** e cole o atalho `gh:seu-usuario/minhas-extensoes` (ou a URL direta HTTPS do seu `marketplace.json`).
4. Sempre que você aumentar o campo `version` no seu repositório, quem adicionou seu catálogo recebe a atualização automaticamente pelo botão **Atualizar**.
