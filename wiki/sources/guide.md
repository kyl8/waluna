# Desenvolvendo uma Source (QuickJS)

As sources do Waluna rodam em **QuickJS** (`rquickjs` em `core/src/infra/sources/quickjs_runtime.rs`), isoladas de Node.js/DOM, com `fetch`, `URL`, `btoa`/`atob`, `ctx.http`, `ctx.auth` e `ctx.browser.inspect` fornecidos pelo core Rust.

## Limites da Sandbox

- Memória: `64 MiB` · Stack: `1 MiB` · Timeout padrão: `20.000ms` (configurável em `timeoutMs`).
- HTTP: timeout padrão `10.000ms` (500–45.000ms), corpo máximo `16 MiB`, até 10 redirects.
- Sem `require`, `process`, `fs`, `Buffer` ou `DOMParser` (parseie JSON ou HTML em JS puro).

## 1. Registro no `index.json`

Adicione o manifesto em `core/bundled/sources/index.json` (ou `index.local.json` para fontes locais ignoradas pelo git):

```json
{
  "id": "minha-source",
  "name": "Minha Source",
  "version": "1.0.0",
  "file": "./minha-source.js",
  "description": "Provedor de streaming de exemplo",
  "sourceType": "streaming",
  "contentType": "direct_streaming",
  "enabled": true,
  "priority": 50,
  "hasDubbedFiltering": true,
  "hasImages": true,
  "hasAuth": false,
  "iconUrl": "https://exemplo.invalid/favicon.ico",
  "country": "BR",
  "language": ["pt-BR"],
  "timeoutMs": 20000
}
```

## 2. Implementação completa (`minha-source.js`)

O runtime aceita tanto `export default { ... }` quanto `globalThis.source = { ... }`.

```js
const BASE_URL = "https://api.exemplo.invalid";
const HEADERS = {
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
  referer: `${BASE_URL}/`,
};

async function search(query, ctx) {
  const url = `${BASE_URL}/search?q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { headers: HEADERS, timeoutMs: 10000 });
  if (res.status === 401 || res.status === 403) {
    throw new Error("AUTH_REQUIRED: Faça login para pesquisar nesta source.");
  }
  if (!res.ok) throw new Error(`HTTP ${res.status} ao buscar '${query}'`);

  const data = await res.json();
  return (data.items || []).map((item) => ({
    id: String(item.id),
    title: item.title,
    url: `${BASE_URL}/anime/${item.slug}`,
    poster: item.poster || undefined,
    year: item.year ? Number(item.year) : undefined,
    raw: item,
  }));
}

async function getAnime(anime, ctx) {
  const id = typeof anime === "string" ? anime : anime.id || anime.url;
  const res = await ctx.http.get(`${BASE_URL}/anime/${encodeURIComponent(id)}`, {
    headers: HEADERS,
  });
  if (!res.ok) throw new Error(`Falha ao carregar anime (${res.status})`);
  return res.json();
}

async function getEpisodes(anime, ctx) {
  const id = typeof anime === "string" ? anime : anime.id || anime.url;
  const res = await fetch(`${BASE_URL}/anime/${encodeURIComponent(id)}/episodes`, {
    headers: HEADERS,
  });
  if (!res.ok) throw new Error(`Falha ao listar episódios (${res.status})`);

  const list = await res.json();
  return list.map((ep) => ({
    id: String(ep.id),
    number: Number(ep.number),
    title: ep.title || `Episódio ${ep.number}`,
    url: ep.url,
    season: ep.season ? Number(ep.season) : undefined,
    poster: ep.thumbnail || undefined,
    raw: ep,
  }));
}

async function getStreams(episode, ctx) {
  const targetUrl = typeof episode === "string" ? episode : episode.url || episode.id;
  const res = await fetch(targetUrl, { headers: HEADERS });
  if (!res.ok) throw new Error(`Falha ao resolver stream (${res.status})`);

  const payload = await res.json();
  const streams = (payload.sources || []).map((s) => ({
    id: `${targetUrl}:${s.label || "auto"}`,
    url: s.file, // HLS (.m3u8), MP4/MKV direto ou magnet:?
    streamType: s.file.includes(".m3u8") ? "hls" : "direct",
    quality: s.label || "1080p",
    resolution: s.label || "1080p",
    title: ctx.audioPreference === "dub" ? "Dublado" : "Legendado",
    headers: { referer: `${BASE_URL}/` },
    raw: {
      subtitles: s.tracks || [], // preservado em StreamResult.raw
    },
  }));

  // Fallback opcional no Desktop via WebView2 oculto quando o player usa JS ofuscado
  if (streams.length === 0 && payload.embedUrl && ctx.browser) {
    const inspected = ctx.browser.inspect(payload.embedUrl, {
      referer: `${BASE_URL}/`,
      timeoutMs: 10000,
    });
    for (const found of inspected.urls || []) {
      streams.push({
        url: found.url,
        streamType: found.url.includes(".m3u8") ? "hls" : "direct",
        quality: "Auto",
        headers: { referer: payload.embedUrl },
      });
    }
  }

  return streams;
}

async function testAuth(ctx) {
  const res = await ctx.http.get(`${BASE_URL}/me`, { auth: true });
  return { ok: res.ok };
}

export default {
  id: "minha-source",
  name: "Minha Source",
  version: "1.0.0",
  search,
  getAnime,
  getEpisodes,
  getStreams,
  testAuth,
};
```

## 3. Tratamento de Erros e Proxy Automático

- **Autenticação expirada**: lance `new Error("AUTH_REQUIRED: ...")` — o core converte automaticamente para o código `auth_required` e exibe o fluxo de login na UI.
- **Headers privados e HLS**: sempre que um stream retorna `headers` ou `streamType` igual a `"hls"`, `"proxy"` ou `"direct"`, o `media_proxy.rs` reescreve a URL para `/sources/:id/proxy/:token` aplicando seus headers e habilitando cache de range em RAM.
- **Autenticação gerenciada**: com `{ auth: true }` em `ctx.http.*` ou `fetch`, o core injeta cookies/Bearer JWT, renova tokens via `renewUrl` quando faltam <20 min ou em `401`/`403`, e mescla `Set-Cookie`.
