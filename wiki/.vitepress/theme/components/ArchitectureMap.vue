<script setup lang="ts">
import { computed, ref } from "vue";

interface MapNode {
	id: string;
	title: string;
	subtitle: string;
	paths: string[];
	wide?: boolean;
}

interface MapBand {
	id: "clients" | "core" | "external";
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

const bands: MapBand[] = [
	{
		id: "clients",
		label: "Clientes",
		hint: "apps/",
		nodes: [
			{
				id: "desktop",
				title: "Desktop",
				subtitle: "Tauri v2, React 19 e WebView2 com IPC nativo.",
				paths: ["apps/desktop/ui/", "apps/desktop/native/src/"],
			},
			{
				id: "android",
				title: "Android",
				subtitle: "Kotlin, Jetpack Compose e descoberta do core na LAN.",
				paths: ["apps/android/app/src/main/"],
			},
			{
				id: "player",
				title: "Player libmpv",
				subtitle: "GPU Win32 no desktop e libmpv ou libVLC no Android.",
				paths: [
					"apps/desktop/native/src/mpv.rs",
					"apps/android/app/src/main/",
				],
			},
		],
	},
	{
		id: "core",
		label: "Núcleo Rust",
		hint: "core/src/",
		nodes: [
			{
				id: "entry",
				title: "Entrada HTTP, IPC e LAN",
				subtitle:
					"Axum em 0.0.0.0:8080, NativeApiRouter por IPC, UDP 45889 e WebSocket /ws.",
				paths: [
					"core/src/core.rs",
					"core/src/api/handlers/",
					"core/src/network.rs",
				],
				wide: true,
			},
			{
				id: "sources",
				title: "Sources QuickJS",
				subtitle:
					"SourceManager com cache, sessões por perfil e sandbox rquickjs.",
				paths: [
					"core/src/infra/sources/manager.rs",
					"core/src/infra/sources/quickjs_runtime.rs",
				],
			},
			{
				id: "proxy",
				title: "Proxy de mídia",
				subtitle:
					"Reescreve HLS, injeta headers privados e atende Range com cache esparso.",
				paths: [
					"core/src/api/handlers/sources/registry/media_proxy.rs",
				],
			},
			{
				id: "torrent",
				title: "Torrents librqbit",
				subtitle:
					"Sessão torrent, pré-buffer de cabeçalho e prioridade de streaming.",
				paths: [
					"core/src/infra/torrent/client.rs",
					"core/src/infra/torrent/stream_priority.rs",
				],
			},
			{
				id: "plugins",
				title: "Plugins Lua 5.4",
				subtitle:
					"PluginManager, HookBus, permissões, runtime mlua e serviços do app.",
				paths: [
					"core/src/plugins/manager.rs",
					"core/src/plugins/lua_runtime.rs",
					"core/src/plugins/lua_runtime/data_api.rs",
				],
			},
			{
				id: "storage",
				title: "Biblioteca, perfis e SQLite",
				subtitle:
					"sqlx em modo WAL, managers de biblioteca e perfis e sessões de sources.",
				paths: [
					"core/src/db/",
					"core/src/infra/library/manager.rs",
					"core/src/infra/profiles/manager.rs",
				],
			},
			{
				id: "ws",
				title: "WebSocket /ws",
				subtitle: "Hub de eventos em tempo real para a interface.",
				paths: ["core/src/api/handlers/ws.rs"],
				wide: true,
			},
		],
	},
	{
		id: "external",
		label: "Serviços externos",
		hint: "saída de rede",
		nodes: [
			{
				id: "providers",
				title: "Sites e APIs de sources",
				subtitle: "HTTP de ctx.http, fetch e ctx.browser.inspect.",
				paths: ["core/src/infra/sources/quickjs_runtime.rs"],
			},
			{
				id: "metadata",
				title: "AniList, TMDB, Fanart.tv e AniZip",
				subtitle: "Busca, enriquecimento e cache de metadados.",
				paths: ["core/src/infra/external/"],
			},
			{
				id: "torrent_providers",
				title: "Nyaa e NekoBT",
				subtitle: "Busca de torrents, releases e detalhes.",
				paths: ["core/src/infra/torrent/providers/"],
			},
			{
				id: "discord",
				title: "Discord RPC",
				subtitle: "Rich Presence atualizada por plugins autorizados.",
				paths: ["core/src/plugins/services/discord.rs"],
			},
		],
	},
];

const flows: Flow[] = [
	{
		id: "streams",
		label: "Busca e reprodução",
		description:
			"Do toque no cliente até o stream tocar no player, passando por QuickJS, proxy de mídia e metadados.",
		nodes: [
			"desktop",
			"android",
			"player",
			"entry",
			"sources",
			"proxy",
			"providers",
			"metadata",
		],
		steps: [
			{
				title: "O cliente chama a API local",
				desc: "O desktop usa o NativeApiRouter por IPC, sem abrir porta de rede. O Android encontra o core por UDP na porta 45889 e conversa por HTTP na LAN.",
				paths: [
					"apps/desktop/native/src/main.rs",
					"apps/android/app/src/main/",
					"core/src/network.rs",
				],
			},
			{
				title: "SourceManager resolve a source",
				desc: "As rotas /sources/:id/search, /episodes, /info e /streams preparam o perfil ativo, a sessão da source, o SourceContext e o timeout do manifesto.",
				paths: [
					"core/src/api/handlers/sources/registry.rs",
					"core/src/infra/sources/manager.rs",
				],
			},
			{
				title: "QuickJS executa o contrato",
				desc: "search, getEpisodes, getInfo e getStreams rodam em sandbox de 64 MiB com ctx.http, ctx.auth e ctx.browser.inspect. O resultado é normalizado e cacheado em memória.",
				paths: [
					"core/src/infra/sources/quickjs_runtime.rs",
					"core/src/infra/sources/types.rs",
				],
			},
			{
				title: "Proxy reescreve e protege o stream",
				desc: "Streams com headers privados ou HLS passam pelo proxy, que reescreve playlists, atende Range e usa SparseRangeCache para seeks e miniaturas.",
				paths: [
					"core/src/api/handlers/sources/registry/media_proxy.rs",
				],
			},
			{
				title: "Player e metadados",
				desc: "O libmpv recebe a URL final e reproduz. Busca, detalhes e imagens podem consultar AniList, TMDB, Fanart.tv e AniZip com cache local.",
				paths: [
					"apps/desktop/native/src/mpv.rs",
					"core/src/infra/external/",
				],
			},
		],
	},
	{
		id: "torrent",
		label: "Torrent sob demanda",
		description:
			"Busca de releases, prioridade de faixas e leitura por Range para assistir enquanto o torrent baixa.",
		nodes: [
			"desktop",
			"android",
			"player",
			"entry",
			"torrent",
			"torrent_providers",
		],
		steps: [
			{
				title: "Buscar releases nos providers",
				desc: "As rotas /torrent/search, /torrent/releases e /torrent/details/:provider/:id consultam Nyaa e NekoBT e devolvem candidatos com seeders e tamanho.",
				paths: [
					"core/src/api/handlers/torrent_provider.rs",
					"core/src/infra/torrent/providers/nyaa.rs",
					"core/src/infra/torrent/providers/nekobt.rs",
				],
			},
			{
				title: "Controlar o torrent no librqbit",
				desc: "POST /torrent/start adiciona o magnet ou arquivo, e as rotas /torrents/:id/pause, /start e /update_only_files controlam a sessão.",
				paths: [
					"core/src/api/handlers/torrent.rs",
					"core/src/infra/torrent/client.rs",
				],
			},
			{
				title: "Priorizar o arquivo em reprodução",
				desc: "O StreamPriorityManager mantém cabeçalho e faixas necessárias na frente e pede pré-buffer para o player iniciar antes do download completo.",
				paths: [
					"core/src/infra/torrent/stream_priority.rs",
					"core/src/infra/torrent/client.rs",
				],
			},
			{
				title: "Entregar bytes por Range",
				desc: "GET /torrents/:id/stream/:file_id responde requisições parciais, permitindo que libmpv e libVLC façam seek sem esperar o torrent terminar.",
				paths: [
					"core/src/api/handlers/stream.rs",
					"apps/desktop/native/src/mpv.rs",
				],
			},
		],
	},
	{
		id: "plugins",
		label: "Plugins Lua",
		description:
			"Hooks em Lua 5.4, APIs waluna.* com permissão explícita, UI declarativa e integrações externas.",
		nodes: [
			"desktop",
			"entry",
			"plugins",
			"storage",
			"ws",
			"discord",
		],
		steps: [
			{
				title: "O app publica o contexto",
				desc: "Mudanças de página, player, biblioteca e downloads chegam por POST /plugins/context/update e entram no HookBus.",
				paths: [
					"core/src/api/handlers/plugins.rs",
					"core/src/plugins/hook_bus.rs",
				],
			},
			{
				title: "PluginManager valida e carrega",
				desc: "Os manifestos plugin.json vêm de <data_dir>/data/plugins no desktop ou <cache_dir>/plugins no modo web. O manager confere permissões e usa cache de bytecode por tamanho e mtime.",
				paths: [
					"core/src/plugins/manager.rs",
					"core/src/plugins/permissions.rs",
					"core/bundled/plugins/",
				],
			},
			{
				title: "Lua 5.4 roda em sandbox",
				desc: "Cada hook cria uma VM limpa com limite de 4 MiB, 50 milhões de instruções e 300s. As APIs waluna.* cruzam o runtime para biblioteca, sources, storage, UI e serviços.",
				paths: [
					"core/src/plugins/lua_runtime.rs",
					"core/src/plugins/lua_runtime/data_api.rs",
					"core/src/plugins/services/",
				],
			},
			{
				title: "UI, eventos e Discord RPC",
				desc: "Slots, modais, estilos e cursores saem por /plugins/ui. Eventos do plugin são emitidos no WebSocket /ws e o Rich Presence usa o serviço dedicado de Discord.",
				paths: [
					"core/src/plugins/services/ui.rs",
					"core/src/api/handlers/ws.rs",
					"core/src/plugins/services/discord.rs",
				],
			},
		],
	},
	{
		id: "library",
		label: "Biblioteca e perfis",
		description:
			"Progresso, favoritos, perfis, backup e sessões de autenticação persistidos em SQLite WAL.",
		nodes: ["desktop", "android", "entry", "storage", "sources"],
		steps: [
			{
				title: "Rotas de biblioteca e perfis",
				desc: "GET/POST em /library atende catálogo, progresso, histórico, favoritos e importação AniList. /profiles cuida de perfis ativos, avatares e packs.",
				paths: [
					"core/src/api/handlers/library.rs",
					"core/src/api/handlers/profiles.rs",
				],
			},
			{
				title: "Managers aplicam as regras",
				desc: "LibraryManager e ProfileManager normalizam progresso, backup e troca de perfil. Cada perfil mantém suas próprias entradas, sessões e configurações.",
				paths: [
					"core/src/infra/library/manager.rs",
					"core/src/infra/profiles/manager.rs",
					"core/src/infra/library/backup.rs",
				],
			},
			{
				title: "Persistência em SQLite",
				desc: "sqlx grava com WAL e foreign_keys = ON. No desktop o banco fica em <data_dir>/data/waluna.db; no modo web fica em <cache_dir>/waluna.db.",
				paths: ["core/src/db/mod.rs", "core/src/db/repositories/"],
			},
			{
				title: "Sessões compartilhadas com sources",
				desc: "O SourceManager lê a sessão do perfil ativo. Com authSessionSource no manifesto, uma source pode reutilizar o login salvo por outra source.",
				paths: [
					"core/src/infra/sources/manager.rs",
					"core/src/infra/profiles/types.rs",
				],
			},
		],
	},
];

const activeFlowId = ref(flows[0].id);

const activeFlow = computed(
	() => flows.find((flow) => flow.id === activeFlowId.value) ?? flows[0],
);

function selectFlow(id: string) {
	activeFlowId.value = id;
}

function isActive(nodeId: string) {
	return activeFlow.value.nodes.includes(nodeId);
}
</script>

<template>
	<div class="am-shell">
		<div
			class="am-tabs"
			role="tablist"
			aria-label="Fluxos da arquitetura"
		>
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

		<p class="am-hint">
			Escolha um fluxo para acender os componentes envolvidos. Cada card mostra
			o caminho real no repositório.
		</p>

		<div class="am-map">
			<section
				v-for="band in bands"
				:key="band.id"
				class="am-band"
				:data-band="band.id"
				:aria-label="band.label"
			>
				<header class="am-band-head">
					<span class="am-band-label">{{ band.label }}</span>
					<span class="am-band-hint">{{ band.hint }}</span>
				</header>
				<div class="am-nodes">
					<article
						v-for="node in band.nodes"
						:key="node.id"
						class="am-node"
						:class="{
							'is-active': isActive(node.id),
							'is-dim': !isActive(node.id),
							'is-wide': node.wide,
						}"
					>
						<div class="am-node-top">
							<h3>{{ node.title }}</h3>
							<span
								v-if="isActive(node.id)"
								class="am-node-dot"
								aria-hidden="true"
							/>
						</div>
						<p class="am-node-subtitle">{{ node.subtitle }}</p>
						<div class="am-paths">
							<code v-for="path in node.paths" :key="path">{{ path }}</code>
						</div>
					</article>
				</div>
			</section>
		</div>

		<div class="am-flow">
			<div class="am-flow-head">
				<h3>{{ activeFlow.label }}</h3>
				<p>{{ activeFlow.description }}</p>
			</div>
			<ol class="am-steps">
				<li
					v-for="(step, index) in activeFlow.steps"
					:key="step.title"
					class="am-step"
				>
					<span class="am-step-num" aria-hidden="true">{{ index + 1 }}</span>
					<div class="am-step-body">
						<h4>{{ step.title }}</h4>
						<p>{{ step.desc }}</p>
						<div class="am-paths">
							<code v-for="path in step.paths" :key="path">{{ path }}</code>
						</div>
					</div>
				</li>
			</ol>
		</div>
	</div>
</template>

<style scoped>
.am-shell {
	margin: 24px 0 12px;
}

.am-tabs {
	display: flex;
	flex-wrap: wrap;
	gap: 4px;
	padding: 4px;
	border: 1px solid var(--vp-c-divider);
	border-radius: 11px;
	background: #0d0d10;
}

.am-tab {
	flex: 1 1 auto;
	min-height: 34px;
	padding: 6px 14px;
	border: 0;
	border-radius: 8px;
	background: transparent;
	color: #8f8f9a;
	font-size: 12.5px;
	font-weight: 500;
	cursor: pointer;
	transition:
		background-color 140ms ease,
		color 140ms ease;
}

.am-tab:hover {
	color: #e4e4e7;
}

.am-tab.is-active {
	background: #1b1b20;
	color: #fafafa;
}

.am-tab:focus-visible {
	outline: 2px solid #a1a1aa;
	outline-offset: 2px;
}

.am-hint {
	margin: 10px 2px 16px;
	font-size: 12px;
	color: #71717a;
}

.am-map {
	display: grid;
	grid-template-columns: minmax(0, 0.88fr) minmax(0, 1.55fr) minmax(0, 0.88fr);
	gap: 20px;
	align-items: stretch;
}

.am-band {
	position: relative;
	display: flex;
	flex-direction: column;
	min-width: 0;
	padding: 12px;
	border: 1px solid #202024;
	border-radius: 14px;
	background: #0c0c0f;
}

.am-band + .am-band::before {
	position: absolute;
	top: 50%;
	left: -16px;
	width: 12px;
	height: 1px;
	background: #2c2c31;
	content: "";
}

.am-band-head {
	display: flex;
	align-items: baseline;
	justify-content: space-between;
	gap: 10px;
	padding: 4px 4px 12px;
}

.am-band-label {
	font-size: 11px;
	font-weight: 600;
	letter-spacing: 0.08em;
	text-transform: uppercase;
	color: #a1a1aa;
}

.am-band-hint {
	font-family: var(--vp-font-family-mono);
	font-size: 10.5px;
	color: #52525b;
}

.am-nodes {
	display: flex;
	flex-direction: column;
	gap: 8px;
	flex: 1;
}

.am-band[data-band="core"] .am-nodes {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	align-content: start;
}

.am-node {
	padding: 11px 12px;
	border: 1px solid #232327;
	border-radius: 10px;
	background: #111114;
	transition:
		border-color 180ms ease,
		background-color 180ms ease,
		opacity 180ms ease,
		box-shadow 180ms ease;
}

.am-node.is-wide {
	grid-column: 1 / -1;
}

.am-node.is-active {
	border-color: #52525b;
	background: #151519;
	box-shadow: 0 8px 20px -16px rgba(0, 0, 0, 0.8);
}

.am-node.is-dim {
	opacity: 0.34;
}

.am-node-top {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
}

.am-node h3 {
	margin: 0;
	padding: 0;
	border: 0;
	font-size: 12.5px;
	font-weight: 600;
	line-height: 1.35;
	letter-spacing: -0.01em;
	color: #f4f4f5;
}

.am-node-dot {
	flex: 0 0 auto;
	width: 6px;
	height: 6px;
	border-radius: 50%;
	background: #fafafa;
	box-shadow: 0 0 0 3px rgba(250, 250, 250, 0.09);
}

.am-node-subtitle {
	margin: 5px 0 0;
	font-size: 11.5px;
	line-height: 1.5;
	color: #9b9ba5;
}

.am-paths {
	display: flex;
	flex-wrap: wrap;
	gap: 5px;
	margin-top: 8px;
}

.am-paths code {
	padding: 2px 6px;
	border: 1px solid #232327;
	border-radius: 5px;
	background: #0b0b0e;
	font-family: var(--vp-font-family-mono);
	font-size: 10px;
	line-height: 1.45;
	color: #a1a1aa;
	overflow-wrap: anywhere;
}

.am-node.is-dim .am-paths code {
	color: #71717a;
}

.am-flow {
	margin-top: 18px;
	border: 1px solid var(--vp-c-divider);
	border-radius: 14px;
	background: #0f0f12;
	overflow: hidden;
}

.am-flow-head {
	padding: 16px 20px 15px;
	border-bottom: 1px solid var(--vp-c-divider);
}

.am-flow-head h3 {
	margin: 0;
	padding: 0;
	border: 0;
	font-size: 14px;
	font-weight: 600;
	color: #f4f4f5;
}

.am-flow-head p {
	margin: 5px 0 0;
	font-size: 13px;
	line-height: 1.6;
	color: #9b9ba5;
}

.am-steps {
	display: grid;
	gap: 0;
	margin: 0;
	padding: 4px 0;
	list-style: none;
}

.am-step {
	display: grid;
	grid-template-columns: 34px minmax(0, 1fr);
	gap: 12px;
	padding: 14px 20px;
	border-bottom: 1px solid #18181b;
}

.am-step:last-child {
	border-bottom: 0;
}

.am-step-num {
	display: grid;
	place-items: center;
	width: 26px;
	height: 26px;
	border: 1px solid #2a2a30;
	border-radius: 7px;
	background: #141418;
	font-family: var(--vp-font-family-mono);
	font-size: 11px;
	font-weight: 600;
	color: #d4d4d8;
}

.am-step-body h4 {
	margin: 2px 0 0;
	font-size: 13.5px;
	font-weight: 600;
	color: #f4f4f5;
}

.am-step-body p {
	margin: 5px 0 0;
	font-size: 13px;
	line-height: 1.65;
	color: #a1a1aa;
}

@media (max-width: 1080px) {
	.am-map {
		grid-template-columns: 1fr;
		gap: 14px;
	}

	.am-band + .am-band::before {
		top: -10px;
		left: 50%;
		width: 1px;
		height: 6px;
	}
}

@media (max-width: 680px) {
	.am-band[data-band="core"] .am-nodes {
		grid-template-columns: 1fr;
	}

	.am-node.is-wide {
		grid-column: auto;
	}

	.am-tabs {
		display: grid;
		grid-template-columns: 1fr 1fr;
	}

	.am-flow-head,
	.am-step {
		padding-left: 14px;
		padding-right: 14px;
	}
}

@media (prefers-reduced-motion: reduce) {
	.am-tab,
	.am-node {
		transition: none;
	}
}
</style>
