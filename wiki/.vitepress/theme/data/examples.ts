export interface FileNode {
	id: string;
	name: string;
	type: "file" | "folder";
	path: string;
	lang?: "json" | "lua" | "javascript";
	code?: string;
	children?: FileNode[];
}

export interface ExampleTree {
	rootLabel: string;
	defaultFileId: string;
	tree: FileNode[];
}

const pluginJson = `{
  "id": "session-tracker",
  "name": "Session Tracker",
  "version": "1.0.0",
  "entry": "plugin.lua",
  "description": "Conta episódios assistidos na sessão e avisa ao bater a meta.",
  "author": "Waluna Dev",
  "enabled": true,
  "permissions": [
    "log:write",
    "time:read",
    "storage:read",
    "storage:write",
    "ui:settings",
    "ui:slot",
    "ui:toast"
  ],
  "hooks": [
    "on_app_start",
    "on_stream_started",
    "on_settings_change",
    "on_plugin_disabled"
  ]
}`;

const pluginLua = `local SLOT_ID = "session-tracker-badge"

local function register_ui()
  waluna.ui.register_settings({
    title = "Session Tracker",
    description = "Configure o alerta discreto de maratona.",
    fields = {
      {
        id = "goal",
        type = "number",
        label = "Meta de episódios por sessão",
        default = 3,
        min = 1,
        max = 24,
        step = 1
      },
      {
        id = "notify",
        type = "boolean",
        label = "Exibir toast ao atingir a meta",
        default = true
      }
    }
  })

  local state = waluna.storage.get("session") or { count = 0 }
  waluna.ui.add_sidebar_item({
    id = SLOT_ID,
    label = "Sessão",
    icon = "clock",
    route = "/library",
    badge = tostring(state.count or 0)
  })
end

function on_app_start(ctx, payload)
  register_ui()
  waluna.log.info("Session Tracker ativo no Waluna " .. tostring(ctx.app.version))
end

function on_settings_change(ctx, payload)
  waluna.log.info("Configurações atualizadas: goal=" .. tostring(payload.settings.goal))
end

function on_stream_started(ctx, payload)
  local settings = waluna.ui.get_settings()
  local state = waluna.storage.get("session") or { count = 0, lastKey = "" }

  local anime = payload.anime or ctx.anime or {}
  local ep = payload.episode or ctx.episode or {}
  local key = tostring(anime.id or anime.title or "unknown") .. ":" .. tostring(ep.number or 0)

  if state.lastKey == key then
    return
  end

  state.count = (state.count or 0) + 1
  state.lastKey = key
  state.updatedAt = waluna.time.now()
  waluna.storage.set("session", state)
  waluna.ui.set_badge(SLOT_ID, tostring(state.count))

  local goal = tonumber(settings.goal) or 3
  if settings.notify and state.count == goal then
    waluna.ui.toast({
      title = "Meta atingida",
      message = tostring(state.count) .. " episódios nesta sessão.",
      kind = "info",
      durationMs = 4000
    })
  end
end

function on_plugin_disabled(ctx, payload)
  waluna.ui.set_badge(SLOT_ID, nil)
  waluna.log.info("Session Tracker desativado")
end`;

const sourceIndex = `[
  {
    "id": "minha-source",
    "name": "Minha Source",
    "version": "1.0.0",
    "file": "./minha-source.js",
    "description": "Provedor de streaming de exemplo",
    "sourceType": "anime",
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
]`;

const sourceJs = `const BASE_URL = "https://api.exemplo.invalid";
const HEADERS = {
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
  referer: \`\${BASE_URL}/\`,
};

async function search(query, ctx) {
  const url = \`\${BASE_URL}/search?q=\${encodeURIComponent(query)}\`;
  const res = await fetch(url, { headers: HEADERS, timeoutMs: 10000 });
  if (res.status === 401 || res.status === 403) {
    throw new Error("AUTH_REQUIRED: Faça login para pesquisar nesta source.");
  }
  if (!res.ok) throw new Error(\`HTTP \${res.status} ao buscar '\${query}'\`);

  const data = await res.json();
  return (data.items || []).map((item) => ({
    id: String(item.id),
    title: item.title,
    url: \`\${BASE_URL}/anime/\${item.slug}\`,
    poster: item.poster || undefined,
    year: item.year ? Number(item.year) : undefined,
    raw: item,
  }));
}

async function getAnime(anime, ctx) {
  const id = typeof anime === "string" ? anime : anime.id || anime.url;
  const res = await ctx.http.get(\`\${BASE_URL}/anime/\${encodeURIComponent(id)}\`, {
    headers: HEADERS,
  });
  if (!res.ok) throw new Error(\`Falha ao carregar anime (\${res.status})\`);
  return res.json();
}

async function getEpisodes(anime, ctx) {
  const id = typeof anime === "string" ? anime : anime.id || anime.url;
  const res = await fetch(\`\${BASE_URL}/anime/\${encodeURIComponent(id)}/episodes\`, {
    headers: HEADERS,
  });
  if (!res.ok) throw new Error(\`Falha ao listar episódios (\${res.status})\`);

  const list = await res.json();
  return list.map((ep) => ({
    id: String(ep.id),
    number: Number(ep.number),
    title: ep.title || \`Episódio \${ep.number}\`,
    url: ep.url,
    season: ep.season ? Number(ep.season) : undefined,
    poster: ep.thumbnail || undefined,
    raw: ep,
  }));
}

async function getStreams(episode, ctx) {
  const targetUrl = typeof episode === "string" ? episode : episode.url || episode.id;
  const res = await fetch(targetUrl, { headers: HEADERS });
  if (!res.ok) throw new Error(\`Falha ao resolver stream (\${res.status})\`);

  const payload = await res.json();
  const streams = (payload.sources || []).map((s) => ({
    id: \`\${targetUrl}:\${s.label || "auto"}\`,
    url: s.file,
    streamType: s.file.includes(".m3u8") ? "hls" : "direct",
    quality: s.label || "1080p",
    resolution: s.label || "1080p",
    title: ctx.audioPreference === "dub" ? "Dublado" : "Legendado",
    headers: { referer: \`\${BASE_URL}/\` },
    raw: {
      subtitles: s.tracks || [],
    },
  }));

  if (streams.length === 0 && payload.embedUrl && ctx.browser) {
    const inspected = ctx.browser.inspect(payload.embedUrl, {
      referer: \`\${BASE_URL}/\`,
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
  const res = await ctx.http.get(\`\${BASE_URL}/me\`, { auth: true });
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
};`;

export const exampleTrees: Record<"plugin" | "source", ExampleTree> = {
	plugin: {
		rootLabel: "<data_dir>/data",
		defaultFileId: "plugin-json",
		tree: [
			{
				id: "plugins",
				name: "plugins",
				type: "folder",
				path: "plugins",
				children: [
					{
						id: "session-tracker",
						name: "session-tracker",
						type: "folder",
						path: "plugins/session-tracker",
						children: [
							{
								id: "plugin-json",
								name: "plugin.json",
								type: "file",
								path: "plugins/session-tracker/plugin.json",
								lang: "json",
								code: pluginJson,
							},
							{
								id: "plugin-lua",
								name: "plugin.lua",
								type: "file",
								path: "plugins/session-tracker/plugin.lua",
								lang: "lua",
								code: pluginLua,
							},
						],
					},
				],
			},
		],
	},
	source: {
		rootLabel: "core/bundled/sources",
		defaultFileId: "source-index",
		tree: [
			{
				id: "source-index",
				name: "index.local.json",
				type: "file",
				path: "index.local.json",
				lang: "json",
				code: sourceIndex,
			},
			{
				id: "source-js",
				name: "minha-source.js",
				type: "file",
				path: "minha-source.js",
				lang: "javascript",
				code: sourceJs,
			},
		],
	},
};
