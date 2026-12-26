<script setup lang="ts">
import { computed, ref } from "vue";
import { useRoute } from "vitepress";

interface MapNode {
	id: string;
	title: string;
	subtitle: string;
	paths: string[];
}

interface MapLayer {
	id: "clients" | "core" | "external";
	step: string;
	label: string;
	hint: string;
	nodes: MapNode[];
}

interface FlowStep {
	title: string;
	desc: string;
	paths: string[];
}

interface Flow {
	id: string;
	label: string;
	description: string;
	nodes: string[];
	steps: FlowStep[];
}

const route = useRoute();
const isEn = computed(() => route.path.startsWith("/en/"));

const LAYERS_PT: MapLayer[] = [
	{
		id: "clients",
		step: "01",
		label: "Clientes",
		hint: "apps/",
		nodes: [
			{
				id: "desktop",
				title: "Desktop",
				subtitle: "Tauri v2, React 19 e IPC direto sem overhead de rede.",
				paths: ["apps/desktop/ui/", "apps/desktop/native/src/"],
			},
			{
				id: "android",
				title: "Android e Waluna Server",
				subtitle: "App Compose com descoberta automática e núcleo embarcado via JNI.",
				paths: ["apps/android/app/", "apps/android/server-app/"],
			},
			{
				id: "player",
				title: "Player nativo",
				subtitle: "Superfície Win32 libmpv no desktop e libmpv / libVLC no mobile.",
				paths: ["apps/desktop/native/src/mpv.rs"],
			},
		],
	},
	{
		id: "core",
		step: "02",
		label: "Núcleo Rust",
		hint: "core/src/",
		nodes: [
			{
				id: "entry",
				title: "Router HTTP, IPC e LAN",
				subtitle: "Axum :8080, NativeApiRouter, UDP 45889 e eventos em /ws.",
				paths: ["core/src/core.rs", "core/src/network.rs", "core/src/api/handlers/ws.rs"],
			},
			{
				id: "sources",
				title: "Sources QuickJS",
				subtitle: "Sandbox rquickjs com cache, cookies por perfil e auth isolada.",
				paths: ["core/src/infra/sources/manager.rs", "core/src/infra/sources/quickjs_runtime.rs"],
			},
			{
				id: "proxy",
				title: "Proxy de mídia",
				subtitle: "Reescreve playlists HLS, injeta headers e atende Range.",
				paths: ["core/src/api/handlers/sources/registry/media_proxy.rs"],
			},
			{
				id: "torrent",
				title: "Torrents librqbit",
				subtitle: "Pré-buffer de cabeçalho e prioridade sequencial de faixas.",
				paths: ["core/src/infra/torrent/client.rs", "core/src/infra/torrent/stream_priority.rs"],
			},
			{
				id: "plugins",
				title: "Plugins Lua 5.4",
				subtitle: "HookBus, permissões declarativas, sandbox mlua e slots de UI.",
				paths: ["core/src/plugins/manager.rs", "core/src/plugins/lua_runtime.rs"],
			},
			{
				id: "storage",
				title: "SQLite WAL e perfis",
				subtitle: "Biblioteca, progresso, backup, perfis isolados e sync AniList.",
				paths: ["core/src/db/", "core/src/infra/library/manager.rs"],
			},
		],
	},
	{
		id: "external",
		step: "03",
		label: "Rede externa",
		hint: "saída",
		nodes: [
			{
				id: "providers",
				title: "Provedores de sources",
				subtitle: "Requisições HTTP e browser auxiliar sob demanda.",
				paths: ["core/src/infra/sources/quickjs_runtime.rs"],
			},
			{
				id: "metadata",
				title: "AniList, TMDB e AniZip",
				subtitle: "Metadados, capas, sinopses e miniaturas com cache local.",
				paths: ["core/src/infra/external/"],
			},
			{
				id: "torrent_providers",
				title: "Indexadores torrent",
				subtitle: "Busca de releases em Nyaa e NekoBT.",
				paths: ["core/src/infra/torrent/providers/"],
			},
			{
				id: "discord",
				title: "Discord RPC",
				subtitle: "Rich Presence controlado por plugins autorizados.",
				paths: ["core/src/plugins/services/discord.rs"],
			},
		],
	},
];

const LAYERS_EN: MapLayer[] = [
	{
		id: "clients",
		step: "01",
		label: "Clients",
		hint: "apps/",
		nodes: [
			{
				id: "desktop",
				title: "Desktop",
				subtitle: "Tauri v2, React 19 and direct IPC with zero network overhead.",
				paths: ["apps/desktop/ui/", "apps/desktop/native/src/"],
			},
			{
				id: "android",
				title: "Android and Waluna Server",
				subtitle: "Compose app with automatic discovery and embedded JNI core.",
				paths: ["apps/android/app/", "apps/android/server-app/"],
			},
			{
				id: "player",
				title: "Native player",
				subtitle: "Win32 libmpv surface on desktop and libmpv / libVLC on mobile.",
				paths: ["apps/desktop/native/src/mpv.rs"],
			},
		],
	},
	{
		id: "core",
		step: "02",
		label: "Rust Core",
		hint: "core/src/",
		nodes: [
			{
				id: "entry",
				title: "HTTP Router, IPC and LAN",
				subtitle: "Axum :8080, NativeApiRouter, UDP 45889 and live events on /ws.",
				paths: ["core/src/core.rs", "core/src/network.rs", "core/src/api/handlers/ws.rs"],
			},
			{
				id: "sources",
				title: "QuickJS Sources",
				subtitle: "rquickjs sandbox with cache, per-profile cookies and isolated auth.",
				paths: ["core/src/infra/sources/manager.rs", "core/src/infra/sources/quickjs_runtime.rs"],
			},
			{
				id: "proxy",
				title: "Media proxy",
				subtitle: "Rewrites HLS playlists, injects headers and serves Range requests.",
				paths: ["core/src/api/handlers/sources/registry/media_proxy.rs"],
			},
			{
				id: "torrent",
				title: "librqbit Torrents",
				subtitle: "Header pre-buffer and sequential piece prioritization.",
				paths: ["core/src/infra/torrent/client.rs", "core/src/infra/torrent/stream_priority.rs"],
			},
			{
				id: "plugins",
				title: "Lua 5.4 Plugins",
				subtitle: "HookBus, declarative permissions, mlua sandbox and UI slots.",
				paths: ["core/src/plugins/manager.rs", "core/src/plugins/lua_runtime.rs"],
			},
			{
				id: "storage",
				title: "SQLite WAL and profiles",
				subtitle: "Library, progress, backup, isolated profiles and AniList sync.",
				paths: ["core/src/db/", "core/src/infra/library/manager.rs"],
			},
		],
	},
	{
		id: "external",
		step: "03",
		label: "External network",
		hint: "outbound",
		nodes: [
			{
				id: "providers",
				title: "Source providers",
				subtitle: "HTTP requests and on-demand helper browser.",
				paths: ["core/src/infra/sources/quickjs_runtime.rs"],
			},
			{
				id: "metadata",
				title: "AniList, TMDB and AniZip",
				subtitle: "Metadata, posters, synopses and thumbnails with local cache.",
				paths: ["core/src/infra/external/"],
			},
			{
				id: "torrent_providers",
				title: "Torrent indexers",
				subtitle: "Release search across Nyaa and NekoBT.",
				paths: ["core/src/infra/torrent/providers/"],
			},
			{
				id: "discord",
				title: "Discord RPC",
				subtitle: "Rich Presence controlled by authorized plugins.",
				paths: ["core/src/plugins/services/discord.rs"],
			},
		],
	},
];

const FLOWS_PT: Flow[] = [
	{
		id: "streams",
		label: "Busca e reprodução",
		description: "Do clique no episódio até o vídeo iniciar, passando por QuickJS e proxy de mídia.",
		nodes: ["desktop", "android", "player", "entry", "sources", "proxy", "providers", "metadata"],
		steps: [
			{
				title: "Cliente envia a requisição",
				desc: "O desktop usa IPC direto pelo NativeApiRouter. O Android escolhe o servidor com menor latência entre LAN e Waluna Server local.",
				paths: ["apps/desktop/native/src/main.rs", "core/src/network.rs"],
			},
			{
				title: "SourceManager prepara o contexto",
				desc: "Resolve perfil ativo, sessão autenticada, configurações da source e timeout do manifesto.",
				paths: ["core/src/api/handlers/sources/registry.rs", "core/src/infra/sources/manager.rs"],
			},
			{
				title: "Sandbox QuickJS extrai os streams",
				desc: "Executa search, getEpisodes e getStreams com limite de 64 MiB e cache em memória.",
				paths: ["core/src/infra/sources/quickjs_runtime.rs"],
			},
			{
				title: "Proxy protege headers e HLS",
				desc: "Reescreve manifestos HLS, injeta Referer/Cookies privados e atende seeks com SparseRangeCache.",
				paths: ["core/src/api/handlers/sources/registry/media_proxy.rs"],
			},
			{
				title: "Player reproduz",
				desc: "libmpv ou libVLC abre a URL proxied enquanto AniList, TMDB e AniZip enriquecem metadados.",
				paths: ["apps/desktop/native/src/mpv.rs", "core/src/infra/external/"],
			},
		],
	},
	{
		id: "torrent",
		label: "Torrent sob demanda",
		description: "Prioridade sequencial e streaming por Range para assistir durante o download.",
		nodes: ["desktop", "android", "player", "entry", "torrent", "torrent_providers"],
		steps: [
			{
				title: "Busca nos indexadores",
				desc: "Consulta Nyaa e NekoBT retornando releases com seeders, resolução e tamanho.",
				paths: ["core/src/api/handlers/torrent_provider.rs", "core/src/infra/torrent/providers/"],
			},
			{
				title: "Sessão no librqbit",
				desc: "Adiciona magnet ou .torrent e seleciona apenas o arquivo escolhido pelo usuário.",
				paths: ["core/src/api/handlers/torrent.rs", "core/src/infra/torrent/client.rs"],
			},
			{
				title: "Prioridade de streaming",
				desc: "StreamPriorityManager garante cabeçalho e blocos próximos ao tempo atual primeiro.",
				paths: ["core/src/infra/torrent/stream_priority.rs"],
			},
			{
				title: "Entrega por Range HTTP",
				desc: "GET /torrents/:id/stream/:file_id serve bytes parciais permitindo seek imediato.",
				paths: ["core/src/api/handlers/stream.rs"],
			},
		],
	},
	{
		id: "plugins",
		label: "Plugins Lua 5.4",
		description: "Hooks isolados, permissões explícitas, slots de UI e integrações via WebSocket.",
		nodes: ["desktop", "entry", "plugins", "storage", "discord"],
		steps: [
			{
				title: "Eventos chegam ao HookBus",
				desc: "Mudanças de rota, reprodução e biblioteca entram em POST /plugins/context/update.",
				paths: ["core/src/api/handlers/plugins.rs", "core/src/plugins/hook_bus.rs"],
			},
			{
				title: "Validação de manifesto e permissões",
				desc: "PluginManager confere plugin.json, checa capabilities e reutiliza cache de bytecode.",
				paths: ["core/src/plugins/manager.rs", "core/src/plugins/permissions.rs"],
			},
			{
				title: "Execução em VM limpa",
				desc: "Cada hook roda em sandbox Lua 5.4 com teto de 4 MiB e limite de instruções.",
				paths: ["core/src/plugins/lua_runtime.rs"],
			},
			{
				title: "UI, eventos e Discord RPC",
				desc: "Slots e toasts são enviados por /ws; Rich Presence passa pelo serviço dedicado.",
				paths: ["core/src/plugins/services/ui.rs", "core/src/plugins/services/discord.rs"],
			},
		],
	},
	{
		id: "library",
		label: "Biblioteca e perfis",
		description: "Progresso, perfis isolados, sessões compartilhadas e sincronização AniList.",
		nodes: ["desktop", "android", "entry", "storage", "sources", "metadata"],
		steps: [
			{
				title: "Rotas de biblioteca e perfis",
				desc: "/library e /profiles gerenciam progresso, listas, backups e troca instantânea de perfil.",
				paths: ["core/src/api/handlers/library.rs", "core/src/api/handlers/profiles.rs"],
			},
			{
				title: "Regras nos managers",
				desc: "LibraryManager e ProfileManager mantêm entradas, favoritos e configurações isolados por perfil.",
				paths: ["core/src/infra/library/manager.rs", "core/src/infra/profiles/manager.rs"],
			},
			{
				title: "Persistência SQLite WAL",
				desc: "sqlx grava em waluna.db com integridade referencial ativa e resolução de conflitos.",
				paths: ["core/src/db/mod.rs", "core/src/db/repositories/"],
			},
			{
				title: "Sessões e sync bidirecional",
				desc: "Sessões de sources ficam vinculadas ao perfil ativo enquanto o sync mantém o AniList alinhado.",
				paths: ["core/src/infra/sources/manager.rs"],
			},
		],
	},
];

const FLOWS_EN: Flow[] = [
	{
		id: "streams",
		label: "Search and playback",
		description: "From clicking an episode to video playback, through QuickJS and the media proxy.",
		nodes: ["desktop", "android", "player", "entry", "sources", "proxy", "providers", "metadata"],
		steps: [
			{
				title: "Client sends the request",
				desc: "Desktop uses direct IPC through NativeApiRouter. Android picks the lowest latency server across LAN and local Waluna Server.",
				paths: ["apps/desktop/native/src/main.rs", "core/src/network.rs"],
			},
			{
				title: "SourceManager builds context",
				desc: "Resolves active profile, authenticated session, source settings and manifest timeout.",
				paths: ["core/src/api/handlers/sources/registry.rs", "core/src/infra/sources/manager.rs"],
			},
			{
				title: "QuickJS sandbox extracts streams",
				desc: "Runs search, getEpisodes and getStreams with a 64 MiB limit and in-memory cache.",
				paths: ["core/src/infra/sources/quickjs_runtime.rs"],
			},
			{
				title: "Proxy handles headers and HLS",
				desc: "Rewrites HLS manifests, injects private Referer/Cookies and serves seeks via SparseRangeCache.",
				paths: ["core/src/api/handlers/sources/registry/media_proxy.rs"],
			},
			{
				title: "Player starts video",
				desc: "libmpv or libVLC opens the proxied URL while AniList, TMDB and AniZip enrich metadata.",
				paths: ["apps/desktop/native/src/mpv.rs", "core/src/infra/external/"],
			},
		],
	},
	{
		id: "torrent",
		label: "On-demand torrent",
		description: "Sequential piece priority and HTTP Range streaming to watch while downloading.",
		nodes: ["desktop", "android", "player", "entry", "torrent", "torrent_providers"],
		steps: [
			{
				title: "Search indexers",
				desc: "Queries Nyaa and NekoBT returning releases with seeders, resolution and size.",
				paths: ["core/src/api/handlers/torrent_provider.rs", "core/src/infra/torrent/providers/"],
			},
			{
				title: "librqbit session",
				desc: "Adds magnet or .torrent and selects only the file chosen by the user.",
				paths: ["core/src/api/handlers/torrent.rs", "core/src/infra/torrent/client.rs"],
			},
			{
				title: "Streaming priority",
				desc: "StreamPriorityManager prioritizes container headers and pieces closest to playback time.",
				paths: ["core/src/infra/torrent/stream_priority.rs"],
			},
			{
				title: "HTTP Range delivery",
				desc: "GET /torrents/:id/stream/:file_id serves partial bytes enabling instant seeking.",
				paths: ["core/src/api/handlers/stream.rs"],
			},
		],
	},
	{
		id: "plugins",
		label: "Lua 5.4 plugins",
		description: "Isolated hooks, explicit permissions, UI slots and WebSocket integrations.",
		nodes: ["desktop", "entry", "plugins", "storage", "discord"],
		steps: [
			{
				title: "Events enter HookBus",
				desc: "Route, playback and library updates arrive at POST /plugins/context/update.",
				paths: ["core/src/api/handlers/plugins.rs", "core/src/plugins/hook_bus.rs"],
			},
			{
				title: "Manifest and permission check",
				desc: "PluginManager validates plugin.json, checks capabilities and reuses bytecode cache.",
				paths: ["core/src/plugins/manager.rs", "core/src/plugins/permissions.rs"],
			},
			{
				title: "Clean VM execution",
				desc: "Each hook runs in a Lua 5.4 sandbox with a 4 MiB ceiling and instruction limit.",
				paths: ["core/src/plugins/lua_runtime.rs"],
			},
			{
				title: "UI, events and Discord RPC",
				desc: "Slots and toasts stream over /ws; Rich Presence routes through its dedicated service.",
				paths: ["core/src/plugins/services/ui.rs", "core/src/plugins/services/discord.rs"],
			},
		],
	},
	{
		id: "library",
		label: "Library and profiles",
		description: "Progress, isolated profiles, shared sessions and AniList synchronization.",
		nodes: ["desktop", "android", "entry", "storage", "sources", "metadata"],
		steps: [
			{
				title: "Library and profile routes",
				desc: "/library and /profiles manage progress, lists, backups and instant profile switching.",
				paths: ["core/src/api/handlers/library.rs", "core/src/api/handlers/profiles.rs"],
			},
			{
				title: "Manager rules",
				desc: "LibraryManager and ProfileManager keep entries, favorites and settings isolated per profile.",
				paths: ["core/src/infra/library/manager.rs", "core/src/infra/profiles/manager.rs"],
			},
			{
				title: "SQLite WAL persistence",
				desc: "sqlx writes to waluna.db with foreign key enforcement and conflict resolution.",
				paths: ["core/src/db/mod.rs", "core/src/db/repositories/"],
			},
			{
				title: "Sessions and two-way sync",
				desc: "Source sessions stay bound to the active profile while sync keeps AniList aligned.",
				paths: ["core/src/infra/sources/manager.rs"],
			},
		],
	},
];

const layers = computed(() => (isEn.value ? LAYERS_EN : LAYERS_PT));
const flows = computed(() => (isEn.value ? FLOWS_EN : FLOWS_PT));
const activeFlowId = ref("streams");

const activeFlow = computed(
	() => flows.value.find((flow) => flow.id === activeFlowId.value) ?? flows.value[0],
);

function selectFlow(id: string) {
	activeFlowId.value = id;
}

function selectFlowForNode(nodeId: string) {
	const matching = flows.value.find(
		(f) => f.id !== activeFlowId.value && f.nodes.includes(nodeId),
	) ?? flows.value.find((f) => f.nodes.includes(nodeId));
	if (matching) {
		activeFlowId.value = matching.id;
	}
}

function isActive(nodeId: string) {
	return activeFlow.value.nodes.includes(nodeId);
}
</script>

<template>
	<div class="am-shell">
		<div class="am-top">
			<div class="am-tabs" role="tablist" :aria-label="isEn ? 'Architecture flows' : 'Fluxos da arquitetura'">
				<button
					v-for="flow in flows"
					:key="flow.id"
					type="button"
					class="am-tab"
					:class="{ 'is-active': flow.id === activeFlowId }"
					role="tab"
					:aria-selected="flow.id === activeFlowId"
					@click="selectFlow(flow.id)"
				>
					{{ flow.label }}
				</button>
			</div>
			<p class="am-desc">{{ activeFlow.description }}</p>
		</div>

		<div class="am-layers">
			<section
				v-for="layer in layers"
				:key="layer.id"
				class="am-layer"
				:aria-label="layer.label"
			>
				<header class="am-layer-head">
					<span class="am-layer-step">{{ layer.step }}</span>
					<span class="am-layer-title">{{ layer.label }}</span>
					<code class="am-layer-path">{{ layer.hint }}</code>
				</header>

				<div class="am-grid" :data-layer="layer.id">
					<article
						v-for="node in layer.nodes"
						:key="node.id"
						class="am-node"
						:class="{ 'is-active': isActive(node.id), 'is-dim': !isActive(node.id) }"
						role="button"
						tabindex="0"
						@click="selectFlowForNode(node.id)"
						@keydown.enter.prevent="selectFlowForNode(node.id)"
					>
						<div class="am-node-head">
							<h3>{{ node.title }}</h3>
							<span v-if="isActive(node.id)" class="am-dot" aria-hidden="true" />
						</div>
						<p>{{ node.subtitle }}</p>
						<div class="am-paths">
							<code v-for="p in node.paths" :key="p">{{ p }}</code>
						</div>
					</article>
				</div>
			</section>
		</div>

		<Transition name="w-panel" mode="out-in">
			<section
				:key="activeFlow.id"
				class="am-sequence"
				:aria-label="isEn ? `Steps for ${activeFlow.label}` : `Etapas de ${activeFlow.label}`"
			>
				<header class="am-sequence-head">
					<h3>{{ isEn ? "Flow sequence" : "Sequência do fluxo" }}</h3>
					<span>{{ activeFlow.steps.length }} {{ isEn ? "steps" : "etapas" }}</span>
				</header>
				<ol class="am-steps">
					<li v-for="(step, idx) in activeFlow.steps" :key="step.title" class="am-step">
						<span class="am-step-num" aria-hidden="true">0{{ idx + 1 }}</span>
						<div class="am-step-body">
							<h4>{{ step.title }}</h4>
							<p>{{ step.desc }}</p>
							<div class="am-paths">
								<code v-for="p in step.paths" :key="p">{{ p }}</code>
							</div>
						</div>
					</li>
				</ol>
			</section>
		</Transition>
	</div>
</template>

<style scoped>
.am-shell {
	margin: 28px 0 36px;
	display: flex;
	flex-direction: column;
	gap: 20px;
}

.am-top {
	display: flex;
	flex-direction: column;
	gap: 12px;
}

.am-tabs {
	display: inline-flex;
	flex-wrap: wrap;
	gap: 4px;
	padding: 4px;
	border-radius: 12px;
	background: var(--w-surface);
	width: fit-content;
	max-width: 100%;
}

.am-tab {
	min-height: 36px;
	padding: 6px 16px;
	border: 0;
	border-radius: 9px;
	background: transparent;
	color: var(--w-ink-muted);
	font-family: var(--w-font-display);
	font-size: 13px;
	font-weight: 500;
	cursor: pointer;
	transition: background-color 140ms ease, color 140ms ease;
}

.am-tab:hover {
	color: var(--w-ink);
}

.am-tab.is-active {
	background: var(--w-surface-active);
	color: var(--w-ink);
}

.am-desc {
	margin: 0;
	font-size: 14px;
	color: var(--w-ink-muted);
	line-height: 1.6;
}

.am-layers {
	display: flex;
	flex-direction: column;
	gap: 14px;
}

.am-layer {
	padding: 18px 20px 20px;
	border-radius: 16px;
	background: #0d0d11;
}

.am-layer-head {
	display: flex;
	align-items: center;
	gap: 10px;
	margin-bottom: 14px;
}

.am-layer-step {
	font-family: var(--w-font-mono);
	font-size: 11px;
	font-weight: 600;
	color: var(--w-ink-subtle);
	font-variant-numeric: tabular-nums;
}

.am-layer-title {
	font-family: var(--w-font-display);
	font-size: 13.5px;
	font-weight: 600;
	color: var(--w-ink);
}

.am-layer-path {
	margin-left: auto;
	padding: 2px 8px;
	border-radius: 6px;
	background: var(--w-surface);
	font-family: var(--w-font-mono);
	font-size: 11px;
	color: var(--w-ink-subtle);
}

.am-grid {
	display: grid;
	grid-template-columns: repeat(3, minmax(0, 1fr));
	gap: 10px;
}

.am-grid[data-layer="external"] {
	grid-template-columns: repeat(4, minmax(0, 1fr));
}

.am-node {
	padding: 14px 16px;
	border-radius: 12px;
	background: var(--w-surface);
	cursor: pointer;
	transition: background-color 180ms ease, opacity 180ms ease, transform 180ms ease;
}

.am-node:hover {
	opacity: 1;
	background: #1a1a22;
	transform: translateY(-2px);
}

.am-node.is-active {
	background: #17171d;
}

.am-node.is-dim {
	opacity: 0.34;
}

.am-node-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}

.am-node h3 {
	margin: 0;
	padding: 0;
	border: 0;
	font-family: var(--w-font-display);
	font-size: 13.5px;
	font-weight: 600;
	line-height: 1.3;
	color: var(--w-ink);
}

.am-dot {
	flex: 0 0 auto;
	width: 6px;
	height: 6px;
	border-radius: 999px;
	background: var(--w-ink);
}

.am-node p {
	margin: 6px 0 0;
	font-size: 12.5px;
	line-height: 1.55;
	color: var(--w-ink-muted);
}

.am-paths {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
	margin-top: 10px;
}

.am-paths code {
	padding: 2px 7px;
	border-radius: 6px;
	background: #0b0b0e;
	font-family: var(--w-font-mono);
	font-size: 10.5px;
	color: #9e9ea8;
	overflow-wrap: anywhere;
}

.am-sequence {
	border-radius: 16px;
	background: var(--w-surface);
	padding: 20px 22px;
}

.am-sequence-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	margin-bottom: 16px;
}

.am-sequence-head h3 {
	margin: 0;
	padding: 0;
	border: 0;
	font-family: var(--w-font-display);
	font-size: 14.5px;
	font-weight: 600;
	color: var(--w-ink);
}

.am-sequence-head span {
	font-family: var(--w-font-mono);
	font-size: 11.5px;
	color: var(--w-ink-subtle);
}

.am-steps {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
	gap: 10px;
	margin: 0;
	padding: 0;
	list-style: none;
}

.am-step {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 14px 16px;
	border-radius: 12px;
	background: #0c0c10;
}

.am-step-num {
	font-family: var(--w-font-mono);
	font-size: 11px;
	font-weight: 600;
	color: var(--w-ink-subtle);
	font-variant-numeric: tabular-nums;
}

.am-step-body h4 {
	margin: 0;
	font-family: var(--w-font-display);
	font-size: 13.5px;
	font-weight: 600;
	color: var(--w-ink);
}

.am-step-body p {
	margin: 5px 0 0;
	font-size: 12.5px;
	line-height: 1.55;
	color: var(--w-ink-muted);
}

@media (max-width: 960px) {
	.am-grid,
	.am-grid[data-layer="external"] {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
}

@media (max-width: 640px) {
	.am-tabs {
		width: 100%;
		display: grid;
		grid-template-columns: 1fr 1fr;
	}

	.am-grid,
	.am-grid[data-layer="external"] {
		grid-template-columns: 1fr;
	}

	.am-layer,
	.am-sequence {
		padding: 14px;
	}
}

@media (prefers-reduced-motion: reduce) {
	.am-tab,
	.am-node {
		transition: none;
	}
}
</style>
