---
title: Sources JS — Guia e Referência waluna.*
description: Referência completa para criar Sources QuickJS no Waluna com todos os contratos, manifesto e APIs waluna.* reais.
---

# Sources JS (`waluna.*`) — Guia e Referência Completa

As Sources do Waluna executam em uma sandbox **QuickJS** embutida diretamente no core Rust — leve, determinística e compatível com Desktop e Mobile (**Waluna Server**).

Não existe Node.js (`require`, `fs`, `process`, `Buffer`) nem DOM (`window`, `document`). Em troca, o runtime injeta o SDK nativo `waluna.*` (implementado em Rust), além de `fetch`, `URL`, `btoa`, `atob`, `console` e o contexto `ctx`.

## Limites da sandbox

| Recurso | Limite padrão |
| --- | --- |
| Memória QuickJS | `64 MiB` |
| Stack JS | `1 MiB` |
| Timeout total por chamada | `20.000 ms` (configurável em `timeoutMs`: `500`–`90.000 ms`) |
| Timeout por requisição HTTP | `10.000 ms` (configurável por chamada: `500`–`45.000 ms`) |
| Tamanho máximo de resposta HTTP | `16 MiB` (até 10 redirects) |

---

## 1. Manifesto da Source (`source.json` / `index.json`)

Cada source declara seu manifesto com metadados, tipo de conteúdo, plataformas suportadas, configurações customizáveis e autenticação opcional.

```json
{
  "id": "exemplo-anime",
  "name": "Exemplo Anime",
  "version": "1.0.0",
  "file": "./exemplo-anime.js",
  "description": "Source de streaming em português com suporte a HD.",
  "sourceType": "anime",
  "contentType": "direct_streaming",
  "enabled": true,
  "priority": 50,
  "hasDubbedFiltering": true,
  "hasImages": true,
  "hasAuth": false,
  "nsfw": false,
  "timeoutMs": 20000,
  "country": "BR",
  "language": ["pt-BR"],
  "platforms": ["desktop", "mobile"],
  "iconUrl": "https://exemplo.invalid/favicon.png",
  "matching": {
    "requiresManualSelection": true,
    "candidateIdFields": ["url", "href", "id", "path"]
  },
  "settings": [
    {
      "key": "mirrorUrl",
      "label": "Domínio do espelho",
      "type": "text",
      "default": "https://exemplo.invalid",
      "description": "Altere caso o domínio principal mude."
    },
    {
      "key": "preferDub",
      "label": "Preferir dublado",
      "type": "boolean",
      "default": false
    },
    {
      "key": "apiKey",
      "label": "Chave de API",
      "type": "text",
      "secret": true
    }
  ]
}
```

### Autenticação no manifesto (`auth`)

Quando `hasAuth: true`, o campo `auth` controla como Desktop e Mobile autenticam a conta do usuário:

```json
{
  "hasAuth": true,
  "auth": {
    "type": "oauth",
    "loginUrl": "https://exemplo.invalid/login",
    "renewUrl": "https://exemplo.invalid/api/auth/refresh",
    "testUrl": "https://exemplo.invalid/api/me",
    "desktop": {
      "accountUrl": "https://exemplo.invalid/account",
      "supabasePkce": {
        "authorizationUrl": "https://auth.exemplo.invalid/authorize?provider=discord",
        "tokenUrl": "https://auth.exemplo.invalid/token?grant_type=pkce",
        "redirectUrl": "http://127.0.0.1:8080/sources/exemplo-anime/auth/callback"
      }
    },
    "mobile": {
      "startUrl": "https://auth.exemplo.invalid/authorize?provider=discord",
      "mode": "external_callback",
      "captureHosts": ["exemplo.invalid"],
      "cookieNamePrefixes": ["sb-", "session"],
      "accessTokenParam": "access_token",
      "refreshTokenParam": "refresh_token"
    }
  }
}
```

Valores aceitos em `auth.type`: `"none"`, `"cookie"`, `"oauth"`, `"browser"`, `"jwt"`, `"custom"`.  
Modos em `auth.mobile.mode`: `"external_callback"` (Chrome Custom Tabs + deep link `waluna://auth/callback`) ou `"embedded_cookie"` (WebView autenticada capturando cookies via `CookieManager`).

---

## 2. Ciclo de vida e contratos por `sourceType`

O script pode usar `export default { ... }` (reescrito automaticamente) ou `globalThis.source = { ... }`. Todo método recebe `ctx` como último argumento.

| `sourceType` | Propósito | Métodos principais |
| --- | --- | --- |
| `"anime"` / `"streaming"` | Streaming direto, HLS ou embed | `search(query, ctx)`, `getEpisodes(anime, ctx)`, `getStreams(episode, ctx)`, `getAnime(anime, ctx)` (opcional), `testAuth(ctx)` (se `hasAuth: true`) |
| `"torrent"` | Indexadores RSS/HTML de torrents e magnets | `search(query, ctx)`, `getEpisodes(anime, ctx)` ou `getStreams(episode, ctx)` retornando `streamType: "magnet"` ou `"torrent"` |
| `"catalog"` | Catálogos e metadados extras | `search(query, ctx)`, `getAnime(anime, ctx)`, `getInfo(anime, ctx)` |
| `"subtitles"` | Provedores de legendas externas (`.srt`, `.ass`, `.vtt`) | `search(query, ctx)` / `getSubtitles(query, ctx)` retornando `{ url, language, label, format }` |
| `"debrid"` | Resolução de magnets/hashes via serviço debrid | `getStreams(episode, ctx)` com `auth` ou `waluna.config.get("apiKey")` retornando links diretos (`streamType: "direct"`) |

### Contrato de retorno esperado

```js
export default {
  id: "exemplo-anime",

  async search(query, ctx) {
    return [
      {
        id: "frieren-2023",
        title: "Sousou no Frieren",
        url: "https://exemplo.invalid/anime/frieren",
        image: "https://exemplo.invalid/posters/frieren.jpg",
        isDubbed: false,
      },
    ];
  },

  async getEpisodes(anime, ctx) {
    return [
      {
        id: "frieren-ep-1",
        number: 1,
        title: "O Fim da Aventura",
        url: "https://exemplo.invalid/watch/frieren-1",
      },
    ];
  },

  async getStreams(episode, ctx) {
    return [
      {
        url: "https://cdn.exemplo.invalid/ep1/master.m3u8",
        quality: "1080p",
        label: "HD Principal",
        streamType: "hls", // "hls" | "direct" | "proxy" | "embed" | "magnet" | "torrent"
        headers: {
          referer: "https://exemplo.invalid/",
        },
        subtitles: [
          {
            url: "https://cdn.exemplo.invalid/ep1/pt-br.vtt",
            lang: "pt-BR",
            label: "Português",
          },
        ],
      },
    ];
  },

  async testAuth(ctx) {
    if (!ctx.auth.hasAuth) throw new Error("AUTH_REQUIRED: Faça login para continuar.");
    return { ok: true, username: "T3nshi" };
  },
};
```

> Sempre que um stream HTTP inclui `headers` ou usa `streamType` igual a `"hls"`, `"proxy"` ou `"direct"`, o proxy de mídia do Waluna reescreve a URL automaticamente para aplicar os headers privados e reescrever playlists HLS.

---

## 3. Referência da API `waluna.*` (QuickJS)

Todas as funções abaixo rodam em código nativo Rust dentro do core.

### `waluna.html.parse(rawHtml)`

Parser HTML5 completo baseado em `scraper` (suporta documentos completos e fragmentos).

- **Assinatura:** `waluna.html.parse(rawHtml: string): HtmlDocument`
- **Métodos do documento / nó:**
  - `.select(css: string): HtmlNode[]` — retorna todos os nós que combinam com o seletor CSS.
  - `.first(css: string): HtmlNode | null` — retorna o primeiro nó encontrado ou `null`.
  - `.text(): string` — texto concatenado do nó e seus filhos.
  - `.html(): string` — HTML interno (`innerHtml`).
  - `.outerHtml(): string` — HTML completo incluindo a própria tag (disponível em nós).
  - `.attr(name: string): string | null` — valor do atributo ou `null`.
  - `.tag: string` — nome da tag em minúsculas (disponível em nós).

```js
const doc = waluna.html.parse(`
  <div class="list">
    <a class="ep" href="/watch/ep-1" data-num="1"><span>Episódio 1</span></a>
    <a class="ep" href="/watch/ep-2" data-num="2"><span>Episódio 2</span></a>
  </div>
`);

const episodes = doc.select("a.ep").map((el) => ({
  tag: el.tag,
  number: Number(el.attr("data-num")),
  title: el.text().trim(),
  href: el.attr("href"),
}));
```

**Retorno (`episodes`):**
```json
[
  { "tag": "a", "number": 1, "title": "Episódio 1", "href": "/watch/ep-1" },
  { "tag": "a", "number": 2, "title": "Episódio 2", "href": "/watch/ep-2" }
]
```

---

### `waluna.crypto`

Funções criptográficas nativas para assinar requisições ou decifrar payloads de players.

- **Assinaturas:**
  - `waluna.crypto.md5(input: string): string`
  - `waluna.crypto.sha256(input: string): string`
  - `waluna.crypto.hmacSha256(key: string, data: string): string`
  - `waluna.crypto.aesEncrypt(data: string, key: string, iv: string, mode?: "cbc" | "cbc-pkcs7" | "cbc-nopadding"): string`
  - `waluna.crypto.aesDecrypt(dataBase64OrHex: string, key: string, iv: string, mode?: "cbc" | "cbc-pkcs7" | "cbc-nopadding"): string`

> `key` aceita 16 ou 32 bytes (UTF-8 direto ou string hexadecimal). `iv` deve ter 16 bytes (UTF-8 ou hex). `aesEncrypt` devolve Base64; `aesDecrypt` aceita Base64 padrão, URL-safe ou Hex e devolve UTF-8.

```js
const hash = waluna.crypto.sha256("waluna");
const sig = waluna.crypto.hmacSha256("chave-secreta", "ep=1");

const key = "0123456789abcdef"; // 16 bytes -> AES-128-CBC
const iv = "abcdef0123456789";  // 16 bytes
const cipher = waluna.crypto.aesEncrypt("https://cdn.exemplo/ep1.m3u8", key, iv, "cbc");
const plain = waluna.crypto.aesDecrypt(cipher, key, iv, "cbc");
```

**Retorno:**
```json
{
  "hash": "4a9387... (64 hex chars)",
  "sig": "8b7d4e... (64 hex chars)",
  "cipher": "9y7xK2...==",
  "plain": "https://cdn.exemplo/ep1.m3u8"
}
```

---

### `waluna.bytes`

Conversões seguras entre `Uint8Array`, Base64 (padrão e URL-safe), Hex e UTF-8.

- **Assinaturas:**
  - `waluna.bytes.fromBase64(input: string): Uint8Array`
  - `waluna.bytes.toBase64(bytes: Uint8Array | number[] | string): string`
  - `waluna.bytes.fromHex(input: string): Uint8Array`
  - `waluna.bytes.toHex(bytes: Uint8Array | number[] | string): string`
  - `waluna.bytes.fromUtf8(input: string): Uint8Array`
  - `waluna.bytes.toUtf8(bytes: Uint8Array | number[]): string`

```js
const raw = waluna.bytes.fromUtf8("Episódio 01");
const b64 = waluna.bytes.toBase64(raw);
const hex = waluna.bytes.toHex(raw);
const decoded = waluna.bytes.toUtf8(waluna.bytes.fromBase64(b64));
```

**Retorno:**
```json
{
  "b64": "RXBpc8OzZGlvIDAx",
  "hex": "45706973c3b364696f203031",
  "decoded": "Episódio 01"
}
```

---

### `waluna.text.unpack(packedJs)`

Desempacota scripts ofuscados no formato Dean Edwards (`eval(function(p,a,c,k,e,d){...})`) **sem executar `eval`**, com limite seguro de 2 MiB.

- **Assinatura:** `waluna.text.unpack(packedJs: string): string`

```js
const packed = `eval(function(p,a,c,k,e,d){while(c--)if(k[c])p=p.replace(new RegExp('\\\\b'+c.toString(a)+'\\\\b','g'),k[c]);return p}('0({1:"2://3/4.5"});',10,6,'setup|file|https|cdn|ep1|m3u8'.split('|')))`;
const unpacked = waluna.text.unpack(packed);
```

**Retorno:**
```json
"setup({file:\"https://cdn/ep1.m3u8\"});"
```

---

### `waluna.media.parseTitle(filename)`

Parser de nomes de releases de anime (Anitomy), ideal para sources de torrent e indexadores.

- **Assinatura:** `waluna.media.parseTitle(filename: string): ParsedMediaTitle`

```js
const info = waluna.media.parseTitle("[SubsPlease] Sousou no Frieren - 12 (1080p) [9A3F1B2C].mkv");
```

**Retorno:**
```json
{
  "title": "Sousou no Frieren",
  "episode": 12,
  "season": null,
  "resolution": "1080p",
  "group": "SubsPlease",
  "subs": null,
  "audio": null,
  "year": null
}
```

---

### `waluna.ids.resolve(query)`

Converte IDs entre AniList, MyAnimeList, TMDB, AniDB, TVDB, Kitsu e IMDb com cache local de 14 dias no SQLite.

- **Assinatura:** `waluna.ids.resolve(query: { anilistId?: number, malId?: number, tmdbId?: number, anidbId?: number }): ResolvedIds`

```js
const ids = waluna.ids.resolve({ anilistId: 154587 });
```

**Retorno:**
```json
{
  "anilistId": 154587,
  "malId": 52991,
  "tmdbId": 209867,
  "anidbId": 17617,
  "tvdbId": 424536,
  "kitsuId": 46474,
  "imdbId": "tt22248376",
  "mediaType": "TV",
  "source": "ani.zip"
}
```

---

### `waluna.feed.parse(xml)`

Parser nativo de feeds RSS e Atom (`feed-rs`).

- **Assinatura:** `waluna.feed.parse(xml: string): FeedItem[]`

```js
const res = ctx.http.get("https://nyaa.si/?page=rss&q=Frieren");
const items = waluna.feed.parse(res.text);
```

**Retorno:**
```json
[
  {
    "title": "[SubsPlease] Sousou no Frieren - 01 (1080p).mkv",
    "link": "https://nyaa.si/download/123456.torrent",
    "published": "2024-03-22T15:00:00+00:00",
    "summary": "1.4 GiB | Hash: ...",
    "enclosures": []
  }
]
```

---

### `waluna.torrent.toMagnet(base64OrBytes)`

Extrai `info_hash`, nome e trackers de um arquivo `.torrent` (Base64 ou `Uint8Array`) e devolve o `magnet:` pronto.

- **Assinatura:** `waluna.torrent.toMagnet(base64OrBytes: string | Uint8Array): string`

```js
const magnet = waluna.torrent.toMagnet(torrentBase64);
```

**Retorno:**
```json
"magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Frieren%2001&tr=http%3A%2F%2Ftracker.exemplo%2Fannounce"
```

---

### `waluna.browser`

Acessa páginas protegidas por Cloudflare ou renderizadas via JS usando o navegador auxiliar configurado no Desktop (retorna `available() === false` no Android).

- **Assinaturas:**
  - `waluna.browser.available(): boolean`
  - `waluna.browser.fetch(url: string, options?: { waitForSelector?: string, timeoutMs?: number, headers?: Record<string, string>, returnCookies?: boolean }): BrowserFetchResult`

```js
if (waluna.browser.available()) {
  const page = waluna.browser.fetch("https://site-protegido.invalid/anime/frieren", {
    waitForSelector: ".episodes-list",
    timeoutMs: 15000,
    returnCookies: true,
  });
  const doc = waluna.html.parse(page.html);
}
```

**Retorno (`page`):**
```json
{
  "status": 200,
  "url": "https://site-protegido.invalid/anime/frieren",
  "html": "<!doctype html>...",
  "cookies": [
    { "name": "cf_clearance", "value": "abc123...", "domain": ".site-protegido.invalid", "path": "/" }
  ],
  "userAgent": "Mozilla/5.0 ..."
}
```

---

### `waluna.config`

Lê as configurações declaradas no array `settings` do manifesto (mesclando defaults com os valores salvos pelo usuário). Campos marcados com `secret: true` são mascarados automaticamente nos logs.

- **Assinaturas:**
  - `waluna.config.all(): Record<string, any>`
  - `waluna.config.get(key: string): any`

```js
const baseUrl = waluna.config.get("mirrorUrl") || "https://exemplo.invalid";
const allSettings = waluna.config.all();
```

**Retorno (`allSettings`):**
```json
{
  "mirrorUrl": "https://exemplo.invalid",
  "preferDub": false,
  "apiKey": "sk_live_..."
}
```

---

### `waluna.store`

Armazenamento chave-valor persistente em SQLite isolado por `sourceId` (ideal para tokens temporários, cache de slugs ou estado leve).

- **Assinaturas:**
  - `waluna.store.get(key: string): any | null`
  - `waluna.store.set(key: string, value: any): void`
  - `waluna.store.del(key: string): boolean`

```js
const cached = waluna.store.get("lastToken");
if (!cached) {
  waluna.store.set("lastToken", { value: "tok_99", savedAt: Date.now() });
}
const removed = waluna.store.del("obsoleteKey");
```

**Retorno:**
- `get`: valor JSON desserializado ou `null`.
- `del`: `true` se a chave existia e foi removida, `false` caso contrário.

---

## 4. Helpers de `ctx` e Globais

- **`ctx.http.get(url, opts)` / `ctx.http.post(url, opts)` / `ctx.http.request(url, opts)`:** cliente HTTP em Rust com suporte a `{ auth: true, headers, body, timeoutMs }`. Retorna `{ ok, status, statusText, url, headers, text, body, json() }`.
- **`fetch(url, opts)`:** alternativa compatível com Web Fetch (`res.text()`, `res.json()`, `res.headers.get(k)`).
- **`ctx.auth`:** `{ hasAuth, getSession(), getCookieHeader(), getBearerToken(), refreshSession() }`.
- **`ctx.browser.inspect(url, opts)`:** abre inspeção de rede no navegador auxiliar para capturar URLs de vídeo `.m3u8`/`.mp4` carregadas dinamicamente.
- **`ctx` metadados:** `{ sourceId, profileId, anilistId, malId, titles, aliases, year, format, episode, season, audioPreference }`.

> Para lançar erro de sessão expirada e acionar o login automático na UI, use `throw new Error("AUTH_REQUIRED: Sessão expirada.")`.
