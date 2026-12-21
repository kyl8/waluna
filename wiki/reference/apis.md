---
aside: false
pageClass: wide-page
---

# Referência de APIs

Esta página reúne as APIs que um plugin Lua ou uma source QuickJS pode chamar. Cada entrada traz assinatura, permissão, parâmetros, tipos de retorno, comportamento, exemplo copiável, uso prático e integração com o core.

## Índice pesquisável

Use a busca para filtrar por nome, módulo, permissão ou texto do comportamento. Os filtros de runtime, módulo e categoria isolam Lua 5.4 e QuickJS. Ao escolher uma API, o endereço ganha um hash estável, como `#waluna-log-debug`, que pode ser salvo ou compartilhado.

<ApiReference />

## Onde ficam os arquivos

- APIs de plugins Lua: `core/src/plugins/lua_runtime/data_api.rs`, com permissões declaradas em `plugin.json` e verificadas por `core/src/plugins/permissions.rs`.
- Runtime QuickJS: `core/src/infra/sources/quickjs_runtime.rs`, com tipos e normalização em `core/src/infra/sources/types.rs` e `core/src/infra/sources/manager.rs`.
- Dados desta página: `wiki/.vitepress/theme/data/api-lua-runtime.ts`, `api-lua-app.ts` e `api-quickjs.ts`.

Quer testar os endpoints de plugins e sources sem sair do navegador? A página [Debug, Testes e Publicação](/guides/debug-publish) tem exemplos interativos com cURL, PowerShell e JavaScript.
