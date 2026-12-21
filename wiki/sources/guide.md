# Desenvolvendo uma Source (QuickJS)

As sources do Waluna rodam em QuickJS (`rquickjs` em `core/src/infra/sources/quickjs_runtime.rs`). O script não tem Node.js nem DOM. O core entrega `fetch`, `URL`, `btoa`/`atob`, `ctx.http`, `ctx.auth` e `ctx.browser.inspect`. A referência completa de cada global e método fica na [Referência de APIs](/reference/apis).

## Limites da sandbox

A memória fica limitada a `64 MiB`, a stack a `1 MiB` e o timeout padrão é de `20.000ms`, configurável pelo campo `timeoutMs` do manifesto (aceito entre `500` e `90.000ms`).

As requisições HTTP usam timeout padrão de `10.000ms` (aceitam de `500` a `45.000ms`), corpo máximo de `16 MiB` e até 10 redirects. Não existe `require`, `process`, `fs`, `Buffer` nem `DOMParser`. Para extrair dados de HTML, analise a string com JavaScript puro.

## 1. Estrutura de pastas

Durante o desenvolvimento no repositório, crie `core/bundled/sources/index.local.json` (ignorado pelo git) e coloque o script da source no mesmo diretório. No desktop instalado, as sources do usuário ficam em `<data_dir>/sources/`, copiadas de `core/bundled/sources/` no primeiro start. No modo web ou standalone, a pasta é resolvida a partir de `core/bundled/sources/` ou `sources/` na raiz do projeto.

O explorador abaixo é interativo: clique em cada arquivo para ver ou copiar o código.

<InteractiveFiles variant="source" />

O `index.local.json` guarda um array de manifestos e sobrescreve entradas de mesmo `id` em `index.json`. O campo `file` aponta para o script relativo ao diretório de sources e o `id` precisa ser o mesmo exportado no fim do arquivo JS.

## 2. Contrato da source

O objeto exportado precisa implementar `search`, `getEpisodes` e `getStreams`. `getAnime`, `getInfo` e `testAuth` são opcionais; `testAuth` passa a ser obrigatório quando o manifesto declara `hasAuth: true`.

O runtime aceita tanto `export default { ... }` quanto `globalThis.source = { ... }`. As rotas HTTP do core chamam esses métodos pelos endpoints `POST /sources/:id/search`, `/episodes`, `/info`, `/streams` e `/auth/test`.

## 3. Erros, autenticação e proxy

Quando a sessão expira, lance `new Error("AUTH_REQUIRED: ...")`. O core detecta o marcador, converte para o código `auth_required`, limpa a sessão salva e abre o fluxo de login na interface.

Com `{ auth: true }` em `ctx.http.*` ou `fetch`, o core injeta cookies e Bearer JWT, renova tokens via `renewUrl` quando faltam menos de 20 minutos ou quando chega `401`/`403`, e ainda junta os `Set-Cookie` da resposta.

Sempre que um stream HTTP volta com `headers` ou com `streamType` igual a `"hls"`, `"proxy"` ou `"direct"`, o `media_proxy.rs` troca a URL por `/sources/:id/proxy/:token` (ou `/playlist.m3u8` no caso de HLS). O proxy aplica os headers privados, reescreve playlists e guarda pedaços do arquivo em RAM para seeks e miniaturas. Streams `embed`, `magnet` e `torrent` não passam pelo proxy.

Para testar depois de salvar, use a página [Debug, Testes e Publicação](/guides/debug-publish). Lá dá para recarregar as sources e simular uma busca sem reiniciar o app.
