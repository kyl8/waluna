---
title: "JS Sources: waluna.* Guide & Reference"
description: Complete reference for building QuickJS Sources in Waluna with all real contracts, manifest fields, and waluna.* APIs.
---

# JS Sources (`waluna.*`): Complete Guide & Reference

Waluna Sources run inside a sandboxed **QuickJS** runtime embedded directly in the Rust core. It is lightweight, deterministic, and runs identically on Desktop and Mobile (**Waluna Server**).

There is no Node.js (`require`, `fs`, `process`, `Buffer`) and no DOM (`window`, `document`). Instead, the runtime injects the native `waluna.*` SDK (implemented in Rust), alongside `fetch`, `URL`, `btoa`, `atob`, `console`, and the `ctx` context.

## Sandbox limits

| Resource | Default limit |
| --- | --- |
| QuickJS memory | `64 MiB` |
| JS stack | `1 MiB` |
| Total timeout per call | `20,000 ms` (configurable via `timeoutMs`: `500` to `90,000 ms`) |
| HTTP request timeout | `10,000 ms` (configurable per call: `500` to `45,000 ms`) |
| Max HTTP response size | `16 MiB` (up to 10 redirects) |

---

## Manifest (`source.json`)

Each source declares a manifest with metadata, content type, supported platforms, custom settings, and optional authentication.

```json
{
  "id": "example-anime",
  "name": "Example Anime",
  "version": "1.0.0",
  "file": "./example-anime.js",
  "description": "Streaming source with HD support.",
  "sourceType": "anime",
  "contentType": "direct_streaming",
  "enabled": true,
  "priority": 50,
  "hasDubbedFiltering": true,
  "hasImages": true,
  "hasAuth": false,
  "nsfw": false,
  "timeoutMs": 20000,
  "country": "US",
  "language": ["en-US"],
  "platforms": ["desktop", "mobile"],
  "iconUrl": "https://example.invalid/favicon.png",
  "matching": {
    "requiresManualSelection": true,
    "candidateIdFields": ["url", "href", "id", "path"]
  },
  "settings": [
    {
      "key": "mirrorUrl",
      "label": "Mirror domain",
      "type": "text",
      "default": "https://example.invalid",
      "description": "Change if the main domain moves."
    },
    {
      "key": "preferDub",
      "label": "Prefer dubbed",
      "type": "boolean",
      "default": false
    },
    {
      "key": "apiKey",
      "label": "API Key",
      "type": "text",
      "secret": true
    }
  ]
}
```

### Authentication (`auth`)

When `hasAuth: true`, the `auth` object controls how Desktop and Mobile sign the user in:

```json
{
  "hasAuth": true,
  "auth": {
    "type": "oauth",
    "loginUrl": "https://example.invalid/login",
    "renewUrl": "https://example.invalid/api/auth/refresh",
    "testUrl": "https://example.invalid/api/me",
    "desktop": {
      "accountUrl": "https://example.invalid/account",
      "supabasePkce": {
        "authorizationUrl": "https://auth.example.invalid/authorize?provider=discord",
        "tokenUrl": "https://auth.example.invalid/token?grant_type=pkce",
        "redirectUrl": "http://127.0.0.1:8080/sources/example-anime/auth/callback"
      }
    },
    "mobile": {
      "startUrl": "https://auth.example.invalid/authorize?provider=discord",
      "mode": "external_callback",
      "captureHosts": ["example.invalid"],
      "cookieNamePrefixes": ["sb-", "session"],
      "accessTokenParam": "access_token",
      "refreshTokenParam": "refresh_token"
    }
  }
}
```

Accepted values for `auth.type`: `"none"`, `"cookie"`, `"oauth"`, `"browser"`, `"jwt"`, `"custom"`.  
Accepted values for `auth.mobile.mode`: `"external_callback"` (Chrome Custom Tabs + `waluna://auth/callback` deep link) or `"embedded_cookie"` (authenticated WebView capturing cookies via `CookieManager`).

---

## Lifecycle & contracts

Your script can use `export default { ... }` (rewritten automatically) or `globalThis.source = { ... }`. Every method receives `ctx` as its last argument.

| `sourceType` | Purpose | Core methods |
| --- | --- | --- |
| `"anime"` / `"streaming"` | Direct, HLS, or embed streaming | `search(query, ctx)`, `getEpisodes(anime, ctx)`, `getStreams(episode, ctx)`, `getAnime(anime, ctx)` (optional), `testAuth(ctx)` (if `hasAuth: true`) |
| `"torrent"` | RSS/HTML torrent & magnet indexers | `search(query, ctx)`, `getEpisodes(anime, ctx)` or `getStreams(episode, ctx)` returning `streamType: "magnet"` or `"torrent"` |
| `"catalog"` | Extra catalogs and metadata | `search(query, ctx)`, `getAnime(anime, ctx)`, `getInfo(anime, ctx)` |
| `"subtitles"` | External subtitle providers (`.srt`, `.ass`, `.vtt`) | `search(query, ctx)` / `getSubtitles(query, ctx)` returning `{ url, language, label, format }` |
| `"debrid"` | Magnet/hash resolution via a debrid service | `getStreams(episode, ctx)` using `auth` or `waluna.config.get("apiKey")` returning direct links (`streamType: "direct"`) |

### Expected return shape

```js
export default {
  id: "example-anime",

  async search(query, ctx) {
    return [
      {
        id: "frieren-2023",
        title: "Sousou no Frieren",
        url: "https://example.invalid/anime/frieren",
        image: "https://example.invalid/posters/frieren.jpg",
        isDubbed: false,
      },
    ];
  },

  async getEpisodes(anime, ctx) {
    return [
      {
        id: "frieren-ep-1",
        number: 1,
        title: "The Journey's End",
        url: "https://example.invalid/watch/frieren-1",
      },
    ];
  },

  async getStreams(episode, ctx) {
    return [
      {
        url: "https://cdn.example.invalid/ep1/master.m3u8",
        quality: "1080p",
        label: "Primary HD",
        streamType: "hls", // "hls" | "direct" | "proxy" | "embed" | "magnet" | "torrent"
        headers: {
          referer: "https://example.invalid/",
        },
        subtitles: [
          {
            url: "https://cdn.example.invalid/ep1/en.vtt",
            lang: "en-US",
            label: "English",
          },
        ],
      },
    ];
  },

  async testAuth(ctx) {
    if (!ctx.auth.hasAuth) throw new Error("AUTH_REQUIRED: Sign in to continue.");
    return { ok: true, username: "kyl" };
  },
};
```

> Whenever an HTTP stream includes `headers` or uses `streamType` set to `"hls"`, `"proxy"`, or `"direct"`, Waluna's media proxy automatically rewrites the URL to inject private headers and rewrite HLS playlists.

---

## `waluna.*` Reference

Every function below executes in native Rust code inside the core.

### `waluna.html.parse`

Full HTML5 parser powered by `scraper` (supports full documents and fragments).

- **Signature:** `waluna.html.parse(rawHtml: string): HtmlDocument`
- **Document / node methods:**
  - `.select(css: string): HtmlNode[]`: returns all nodes matching the CSS selector.
  - `.first(css: string): HtmlNode | null`: returns the first matching node or `null`.
  - `.text(): string`: concatenated text content of the node and its children.
  - `.html(): string`: inner HTML (`innerHtml`).
  - `.outerHtml(): string`: full HTML including the tag itself (available on nodes).
  - `.attr(name: string): string | null`: attribute value or `null`.
  - `.tag: string`: lowercase tag name (available on nodes).

```js
const doc = waluna.html.parse(`
  <div class="list">
    <a class="ep" href="/watch/ep-1" data-num="1"><span>Episode 1</span></a>
    <a class="ep" href="/watch/ep-2" data-num="2"><span>Episode 2</span></a>
  </div>
`);

const episodes = doc.select("a.ep").map((el) => ({
  tag: el.tag,
  number: Number(el.attr("data-num")),
  title: el.text().trim(),
  href: el.attr("href"),
}));
```

**Returns (`episodes`):**
```json
[
  { "tag": "a", "number": 1, "title": "Episode 1", "href": "/watch/ep-1" },
  { "tag": "a", "number": 2, "title": "Episode 2", "href": "/watch/ep-2" }
]
```

---

### `waluna.crypto`

Native cryptographic helpers for signing requests or decrypting player payloads.

- **Signatures:**
  - `waluna.crypto.md5(input: string): string`
  - `waluna.crypto.sha256(input: string): string`
  - `waluna.crypto.hmacSha256(key: string, data: string): string`
  - `waluna.crypto.aesEncrypt(data: string, key: string, iv: string, mode?: "cbc" | "cbc-pkcs7" | "cbc-nopadding"): string`
  - `waluna.crypto.aesDecrypt(dataBase64OrHex: string, key: string, iv: string, mode?: "cbc" | "cbc-pkcs7" | "cbc-nopadding"): string`

> `key` accepts 16 or 32 bytes (raw UTF-8 or hex string). `iv` must be 16 bytes (UTF-8 or hex). `aesEncrypt` returns Base64; `aesDecrypt` accepts standard Base64, URL-safe Base64, or Hex and returns UTF-8.

```js
const hash = waluna.crypto.sha256("waluna");
const sig = waluna.crypto.hmacSha256("secret-key", "ep=1");

const key = "0123456789abcdef"; // 16 bytes -> AES-128-CBC
const iv = "abcdef0123456789";  // 16 bytes
const cipher = waluna.crypto.aesEncrypt("https://cdn.example/ep1.m3u8", key, iv, "cbc");
const plain = waluna.crypto.aesDecrypt(cipher, key, iv, "cbc");
```

**Returns:**
```json
{
  "hash": "4a9387... (64 hex chars)",
  "sig": "8b7d4e... (64 hex chars)",
  "cipher": "9y7xK2...==",
  "plain": "https://cdn.example/ep1.m3u8"
}
```

---

### `waluna.bytes`

Safe conversions between `Uint8Array`, Base64 (standard and URL-safe), Hex, and UTF-8.

- **Signatures:**
  - `waluna.bytes.fromBase64(input: string): Uint8Array`
  - `waluna.bytes.toBase64(bytes: Uint8Array | number[] | string): string`
  - `waluna.bytes.fromHex(input: string): Uint8Array`
  - `waluna.bytes.toHex(bytes: Uint8Array | number[] | string): string`
  - `waluna.bytes.fromUtf8(input: string): Uint8Array`
  - `waluna.bytes.toUtf8(bytes: Uint8Array | number[]): string`

```js
const raw = waluna.bytes.fromUtf8("Episode 01");
const b64 = waluna.bytes.toBase64(raw);
const hex = waluna.bytes.toHex(raw);
const decoded = waluna.bytes.toUtf8(waluna.bytes.fromBase64(b64));
```

**Returns:**
```json
{
  "b64": "RXBpc29kZSAwMQ==",
  "hex": "457069736f6465203031",
  "decoded": "Episode 01"
}
```

---

### `waluna.text.unpack`

Unpacks Dean Edwards obfuscated scripts (`eval(function(p,a,c,k,e,d){...})`) **without executing `eval`**, capped safely at 2 MiB.

- **Signature:** `waluna.text.unpack(packedJs: string): string`

```js
const packed = `eval(function(p,a,c,k,e,d){while(c--)if(k[c])p=p.replace(new RegExp('\\\\b'+c.toString(a)+'\\\\b','g'),k[c]);return p}('0({1:"2://3/4.5"});',10,6,'setup|file|https|cdn|ep1|m3u8'.split('|')))`;
const unpacked = waluna.text.unpack(packed);
```

**Returns:**
```json
"setup({file:\"https://cdn/ep1.m3u8\"});"
```

---

### `waluna.media.parseTitle`

Anime release filename parser (Anitomy), ideal for torrent sources and indexers.

- **Signature:** `waluna.media.parseTitle(filename: string): ParsedMediaTitle`

```js
const info = waluna.media.parseTitle("[SubsPlease] Sousou no Frieren - 12 (1080p) [9A3F1B2C].mkv");
```

**Returns:**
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

### `waluna.ids.resolve`

Cross-resolves IDs between AniList, MyAnimeList, TMDB, AniDB, TVDB, Kitsu, and IMDb with a 14-day local SQLite cache.

- **Signature:** `waluna.ids.resolve(query: { anilistId?: number, malId?: number, tmdbId?: number, anidbId?: number }): ResolvedIds`

```js
const ids = waluna.ids.resolve({ anilistId: 154587 });
```

**Returns:**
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

### `waluna.feed.parse`

Native RSS and Atom feed parser (`feed-rs`).

- **Signature:** `waluna.feed.parse(xml: string): FeedItem[]`

```js
const res = ctx.http.get("https://nyaa.si/?page=rss&q=Frieren");
const items = waluna.feed.parse(res.text);
```

**Returns:**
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

### `waluna.torrent.toMagnet`

Extracts `info_hash`, name, and trackers from a `.torrent` file (Base64 or `Uint8Array`) and returns a ready `magnet:` URI.

- **Signature:** `waluna.torrent.toMagnet(base64OrBytes: string | Uint8Array): string`

```js
const magnet = waluna.torrent.toMagnet(torrentBase64);
```

**Returns:**
```json
"magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Frieren%2001&tr=http%3A%2F%2Ftracker.example%2Fannounce"
```

---

### `waluna.browser`

Fetches Cloudflare-protected or JS-rendered pages via the auxiliary browser configured on Desktop (returns `available() === false` on Android).

- **Signatures:**
  - `waluna.browser.available(): boolean`
  - `waluna.browser.fetch(url: string, options?: { waitForSelector?: string, timeoutMs?: number, headers?: Record<string, string>, returnCookies?: boolean }): BrowserFetchResult`

```js
if (waluna.browser.available()) {
  const page = waluna.browser.fetch("https://protected-site.invalid/anime/frieren", {
    waitForSelector: ".episodes-list",
    timeoutMs: 15000,
    returnCookies: true,
  });
  const doc = waluna.html.parse(page.html);
}
```

**Returns (`page`):**
```json
{
  "status": 200,
  "url": "https://protected-site.invalid/anime/frieren",
  "html": "<!doctype html>...",
  "cookies": [
    { "name": "cf_clearance", "value": "abc123...", "domain": ".protected-site.invalid", "path": "/" }
  ],
  "userAgent": "Mozilla/5.0 ..."
}
```

---

### `waluna.config`

Reads settings declared in the manifest's `settings` array (merging defaults with user-saved values). Fields marked `secret: true` are masked automatically in logs.

- **Signatures:**
  - `waluna.config.all(): Record<string, any>`
  - `waluna.config.get(key: string): any`

```js
const baseUrl = waluna.config.get("mirrorUrl") || "https://example.invalid";
const allSettings = waluna.config.all();
```

**Returns (`allSettings`):**
```json
{
  "mirrorUrl": "https://example.invalid",
  "preferDub": false,
  "apiKey": "sk_live_..."
}
```

---

### `waluna.store`

Persistent SQLite key-value store isolated per `sourceId` (ideal for short-lived tokens, slug caches, or lightweight state).

- **Signatures:**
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

**Returns:**
- `get`: deserialized JSON value or `null`.
- `del`: `true` if the key existed and was removed, `false` otherwise.

---

## `ctx` helpers & globals

- **`ctx.http.get(url, opts)` / `ctx.http.post(url, opts)` / `ctx.http.request(url, opts)`:** Rust HTTP client supporting `{ auth: true, headers, body, timeoutMs }`. Returns `{ ok, status, statusText, url, headers, text, body, json() }`.
- **`fetch(url, opts)`:** Web Fetch-compatible alternative (`res.text()`, `res.json()`, `res.headers.get(k)`).
- **`ctx.auth`:** `{ hasAuth, getSession(), getCookieHeader(), getBearerToken(), refreshSession() }`.
- **`ctx.browser.inspect(url, opts)`:** opens network inspection in the auxiliary browser to capture dynamically loaded `.m3u8`/`.mp4` stream URLs.
- **`ctx` metadata:** `{ sourceId, profileId, anilistId, malId, titles, aliases, year, format, episode, season, audioPreference }`.

> To signal an expired session and trigger the sign-in flow in the UI, use `throw new Error("AUTH_REQUIRED: Session expired.")`.
