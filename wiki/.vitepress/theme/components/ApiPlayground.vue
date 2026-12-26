<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRoute } from "vitepress";
import { highlightCodeLines } from "./highlight";

const route = useRoute();
const isEn = computed(() => route.path.startsWith("/en/"));

type Method = "GET" | "POST";
type ShellId = "curl" | "powershell" | "javascript";

interface PlaygroundOperation {
	id: string;
	group: "Plugins" | "Sources";
	label: string;
	method: Method;
	path: string;
	summary: string;
	body?: Record<string, unknown>;
	response: unknown;
	latency: string;
}

const BASE_URL = "http://127.0.0.1:8080";

const shells: Array<{ id: ShellId; label: string }> = [
	{ id: "curl", label: "cURL" },
	{ id: "powershell", label: "PowerShell" },
	{ id: "javascript", label: "JavaScript" },
];

const operations: PlaygroundOperation[] = [
	{
		id: "list-plugins",
		group: "Plugins",
		label: "Listar plugins",
		method: "GET",
		path: "/plugins",
		summary: "Lista os plugins instalados com status, permissões, hooks e caminhos.",
		latency: "6 ms",
		response: {
			ok: true,
			data: [
				{
					id: "session-tracker",
					name: "Session Tracker",
					version: "1.0.0",
					enabled: true,
					runtimeStatus: "active",
					lastError: null,
					permissions: [
						"log:write",
						"time:read",
						"storage:read",
						"storage:write",
						"ui:settings",
						"ui:slot",
						"ui:toast",
					],
					hooks: [
						"on_app_start",
						"on_stream_started",
						"on_settings_change",
						"on_plugin_disabled",
					],
				},
				{
					id: "discord-rpc",
					name: "Discord RPC",
					version: "1.0.0",
					enabled: true,
					runtimeStatus: "active",
					lastError: null,
					permissions: ["discord:rpc", "player:read"],
					hooks: ["on_stream_started", "on_player_pause"],
				},
			],
		},
	},
	{
		id: "reload-plugins",
		group: "Plugins",
		label: "Recarregar plugins",
		method: "POST",
		path: "/plugins/reload",
		summary: "Relê manifestos e scripts Lua do disco sem reiniciar o app.",
		latency: "18 ms",
		response: {
			ok: true,
			loaded: 2,
			disabled: 0,
			failed: 0,
			errors: [],
		},
	},
	{
		id: "test-hook",
		group: "Plugins",
		label: "Disparar hook",
		method: "POST",
		path: "/plugins/session-tracker/test-hook",
		summary: "Executa um hook do plugin com payload de teste.",
		latency: "11 ms",
		body: {
			hook: "on_app_start",
			payload: {},
		},
		response: {
			ok: true,
			pluginId: "session-tracker",
			hook: "on_app_start",
			result: null,
		},
	},
	{
		id: "plugin-logs",
		group: "Plugins",
		label: "Ler logs",
		method: "GET",
		path: "/plugins/session-tracker/logs",
		summary: "Devolve as últimas linhas do log do plugin, já convertidas de JSON lines.",
		latency: "4 ms",
		response: {
			ok: true,
			pluginId: "session-tracker",
			count: 2,
			data: [
				{
					ts: "2026-12-16T18:42:01Z",
					level: "INFO",
					message: "Session Tracker ativo no Waluna 0.1.7",
				},
				{
					ts: "2026-12-16T18:44:13Z",
					level: "INFO",
					message: "Configurações atualizadas: goal=3",
				},
			],
		},
	},
	{
		id: "plugin-storage",
		group: "Plugins",
		label: "Inspecionar storage",
		method: "GET",
		path: "/plugins/session-tracker/storage",
		summary: "Mostra os arquivos JSON guardados por waluna.storage.set.",
		latency: "3 ms",
		response: {
			ok: true,
			pluginId: "session-tracker",
			count: 1,
			data: [
				{
					key: "session",
					value: {
						count: 2,
						lastKey: "154587:1",
						updatedAt: 1797446653,
					},
				},
			],
		},
	},
	{
		id: "run-schedule",
		group: "Plugins",
		label: "Rodar schedule agora",
		method: "POST",
		path: "/plugins/session-tracker/schedules/sync/run",
		summary: "Força a execução de um schedule registrado por waluna.schedule.every.",
		latency: "9 ms",
		response: {
			ok: true,
			pluginId: "session-tracker",
			scheduleId: "sync",
			result: null,
		},
	},
	{
		id: "reload-sources",
		group: "Sources",
		label: "Recarregar sources",
		method: "POST",
		path: "/sources/reload",
		summary: "Relê index.json, index.local.json e os scripts QuickJS do disco.",
		latency: "22 ms",
		response: {
			ok: true,
			count: 2,
			data: [
				{
					id: "animefire",
					name: "AnimeFire",
					version: "2.0.0",
					enabled: true,
				},
				{
					id: "minha-source",
					name: "Minha Source",
					version: "1.0.0",
					enabled: true,
				},
			],
		},
	},
	{
		id: "search-source",
		group: "Sources",
		label: "Testar busca",
		method: "POST",
		path: "/sources/minha-source/search",
		summary: "Chama a função search da source com uma consulta de teste.",
		latency: "27 ms",
		body: {
			query: "frieren",
		},
		response: {
			ok: true,
			source: "minha-source",
			query: "frieren",
			count: 1,
			data: [
				{
					id: "frieren-1",
					title: "Sousou no Frieren",
					url: "https://api.exemplo.invalid/anime/frieren",
					year: 2023,
				},
			],
		},
	},
];

function buildSnippets(op: PlaygroundOperation) {
	const url = `${BASE_URL}${op.path}`;
	const compactBody = op.body ? JSON.stringify(op.body) : "";
	const prettyBody = op.body ? JSON.stringify(op.body, null, 2) : "";

	const curlLines = [
		`curl -sS${op.method === "POST" ? " -X POST" : ""} ${url}`,
	];
	if (op.body) {
		curlLines[0] += " \\";
		curlLines.push('  -H "Content-Type: application/json" \\');
		curlLines.push(`  -d '${compactBody}'`);
	}

	let powershell: string;
	if (op.method === "GET") {
		powershell = `Invoke-RestMethod ${url}`;
	} else if (!op.body) {
		powershell = `Invoke-RestMethod -Method Post ${url}`;
	} else {
		powershell = [
			"Invoke-RestMethod -Method Post " + url + " `",
			'  -ContentType "application/json" `',
			`  -Body '${compactBody}'`,
		].join("\n");
	}

	let javascript: string;
	if (op.method === "GET") {
		javascript = [
			`const res = await fetch("${url}");`,
			"const data = await res.json();",
			"console.log(data);",
		].join("\n");
	} else if (!op.body) {
		javascript = [
			`const res = await fetch("${url}", {`,
			'  method: "POST",',
			"});",
			"const data = await res.json();",
			"console.log(data);",
		].join("\n");
	} else {
		const bodyLines = prettyBody
			.split("\n")
			.map((line, index) => (index === 0 ? line : `  ${line}`))
			.join("\n");
		javascript = [
			`const res = await fetch("${url}", {`,
			'  method: "POST",',
			'  headers: { "Content-Type": "application/json" },',
			`  body: JSON.stringify(${bodyLines}),`,
			"});",
			"const data = await res.json();",
			"console.log(data);",
		].join("\n");
	}

	return {
		curl: curlLines.join("\n"),
		powershell,
		javascript,
	} satisfies Record<ShellId, string>;
}

const selectedId = ref(operations[0].id);
const activeShell = ref<ShellId>("curl");
const copied = ref(false);
const running = ref(false);
const hasRun = ref(false);
let runTimer: number | undefined;
let copyTimer: number | undefined;

const activeOperation = computed(
	() =>
		operations.find((operation) => operation.id === selectedId.value) ??
		operations[0],
);

const groupedOperations = computed(() => {
	const groups: Array<{ name: string; items: PlaygroundOperation[] }> = [];
	for (const operation of operations) {
		let group = groups.find((item) => item.name === operation.group);
		if (!group) {
			group = { name: operation.group, items: [] };
			groups.push(group);
		}
		group.items.push(operation);
	}
	return groups;
});

const snippets = computed(() => buildSnippets(activeOperation.value));
const currentSnippet = computed(() => snippets.value[activeShell.value]);

const snippetLines = computed(() =>
	highlightCodeLines(
		currentSnippet.value,
		activeShell.value === "curl"
			? "bash"
			: activeShell.value === "powershell"
				? "powershell"
				: "javascript",
	),
);

const responseText = computed(() =>
	JSON.stringify(activeOperation.value.response, null, 2),
);

const responseLines = computed(() =>
	highlightCodeLines(responseText.value, "json"),
);

function runExample() {
	window.clearTimeout(runTimer);
	running.value = true;
	hasRun.value = false;
	runTimer = window.setTimeout(() => {
		running.value = false;
		hasRun.value = true;
	}, 420);
}

function selectOperation(id: string) {
	if (selectedId.value === id) {
		runExample();
		return;
	}
	selectedId.value = id;
	copied.value = false;
	runExample();
}

function selectShell(id: ShellId) {
	activeShell.value = id;
	copied.value = false;
}

async function copySnippet() {
	const code = currentSnippet.value;
	try {
		await navigator.clipboard.writeText(code);
	} catch {
		const textarea = document.createElement("textarea");
		textarea.value = code;
		textarea.style.position = "fixed";
		textarea.style.opacity = "0";
		document.body.appendChild(textarea);
		textarea.select();
		document.execCommand("copy");
		textarea.remove();
	}
	copied.value = true;
	window.clearTimeout(copyTimer);
	copyTimer = window.setTimeout(() => {
		copied.value = false;
	}, 1800);
}

onMounted(() => {
	runExample();
});

onBeforeUnmount(() => {
	window.clearTimeout(runTimer);
	window.clearTimeout(copyTimer);
});
</script>

<template>
	<div class="pg-shell">
		<aside class="pg-sidebar" aria-label="Operações de desenvolvimento">
			<div class="pg-sidebar-head">
				<span>Operações</span>
				<span class="pg-count">{{ operations.length }}</span>
			</div>
			<div
				v-for="group in groupedOperations"
				:key="group.name"
				class="pg-group"
			>
				<div class="pg-group-label">{{ group.name }}</div>
				<button
					v-for="operation in group.items"
					:key="operation.id"
					type="button"
					class="pg-op"
					:class="{ 'is-active': operation.id === selectedId }"
					:aria-pressed="operation.id === selectedId"
					@click="selectOperation(operation.id)"
				>
					<span class="pg-method" :data-method="operation.method">
						{{ operation.method }}
					</span>
					<span class="pg-op-label">{{ operation.label }}</span>
				</button>
			</div>
		</aside>

		<div class="pg-panel">
			<div class="pg-head">
				<div class="pg-endpoint">
					<span
						class="pg-method pg-method-large"
						:data-method="activeOperation.method"
					>
						{{ activeOperation.method }}
					</span>
					<code>{{ activeOperation.path }}</code>
				</div>
				<p class="pg-summary">{{ activeOperation.summary }}</p>
			</div>

			<div class="pg-code-section">
				<div class="pg-code-bar">
					<div
						class="pg-tabs"
						role="tablist"
						aria-label="Linguagem do exemplo"
					>
						<button
							v-for="shell in shells"
							:key="shell.id"
							type="button"
							class="pg-tab"
							:class="{ 'is-active': shell.id === activeShell }"
							role="tab"
							:aria-selected="shell.id === activeShell"
							@click="selectShell(shell.id)"
						>
							{{ shell.label }}
						</button>
					</div>
					<button type="button" class="pg-copy" @click="copySnippet">
						{{ copied ? (isEn ? "Copied" : "Copiado") : (isEn ? "Copy" : "Copiar") }}
					</button>
				</div>

				<div class="pg-code" role="tabpanel">
					<div
						v-for="(line, index) in snippetLines"
						:key="index"
						class="pg-code-line"
					>
						<span class="pg-line-number" aria-hidden="true">{{ index + 1 }}</span>
						<span class="pg-line-text" v-html="line" />
					</div>
				</div>
			</div>

			<div class="pg-response">
				<div class="pg-response-bar">
					<div class="pg-response-status">
						<span class="pg-status">200 OK</span>
						<span class="pg-sim">{{ isEn ? "simulated response" : "resposta simulada" }}</span>
					</div>
					<div class="pg-response-actions">
						<span class="pg-latency">{{ activeOperation.latency }}</span>
						<button
							type="button"
							class="pg-run"
							:disabled="running"
							@click="runExample"
						>
							{{ running ? (isEn ? "Running..." : "Executando...") : (isEn ? "Run" : "Executar") }}
						</button>
					</div>
				</div>

				<Transition name="w-panel" mode="out-in">
					<div v-if="running" key="running" class="pg-running" role="status">
						{{ isEn ? "Running" : "Executando" }} {{ activeOperation.method }} {{ activeOperation.path }}...
					</div>
					<div v-else-if="hasRun" :key="activeOperation.id" class="pg-response-code">
						<div
							v-for="(line, index) in responseLines"
							:key="index"
							class="pg-code-line"
						>
							<span class="pg-line-number" aria-hidden="true">{{ index + 1 }}</span>
							<span class="pg-line-text" v-html="line" />
						</div>
					</div>
					<div v-else key="idle" class="pg-running">
						{{ isEn ? "Click Run to inspect the response." : "Clique em Executar para ver a resposta." }}
					</div>
				</Transition>
			</div>
		</div>
	</div>
</template>

<style scoped>
.pg-shell {
	display: grid;
	grid-template-columns: 260px minmax(0, 1fr);
	margin: 22px 0 30px;
	border: 0;
	border-radius: 14px;
	background: #101014;
	overflow: hidden;
}

.pg-sidebar {
	padding: 14px 10px 16px;
	border-right: 0;
	background: #0d0d11;
}

.pg-sidebar-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 4px 10px 10px;
	font-family: var(--w-font-display);
	font-size: 12px;
	font-weight: 600;
	color: #8a8a94;
}

.pg-count {
	font-family: var(--vp-font-family-mono);
	font-weight: 500;
	color: #5f5f69;
}

.pg-group + .pg-group {
	margin-top: 10px;
}

.pg-group-label {
	padding: 6px 10px;
	font-size: 11px;
	font-weight: 600;
	color: #6c6c77;
}

.pg-op {
	display: flex;
	align-items: center;
	gap: 8px;
	width: 100%;
	min-height: 34px;
	padding: 6px 10px;
	border: 0;
	border-radius: 7px;
	background: transparent;
	color: #c4c4cc;
	font-size: 12.5px;
	text-align: left;
	cursor: pointer;
	transition:
		background-color 140ms ease,
		color 140ms ease;
}

.pg-op:hover {
	background: rgba(255, 255, 255, 0.045);
	color: #f4f4f5;
}

.pg-op:focus-visible {
	outline: 2px solid #a1a1aa;
	outline-offset: -2px;
}

.pg-op.is-active {
	background: rgba(255, 255, 255, 0.09);
	color: #fafafa;
}

.pg-method {
	flex: 0 0 auto;
	min-width: 32px;
	font-family: var(--vp-font-family-mono);
	font-size: 9.5px;
	font-weight: 700;
	letter-spacing: 0.03em;
	text-align: left;
}

.pg-method[data-method="GET"] {
	color: #7dd3fc;
}

.pg-method[data-method="POST"] {
	color: #fbbf24;
}

.pg-method-large {
	min-width: 0;
	font-size: 11px;
}

.pg-op-label {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.pg-panel {
	min-width: 0;
}

.pg-head {
	padding: 18px 20px 16px;
	border-bottom: 0;
}

.pg-endpoint {
	display: flex;
	align-items: center;
	gap: 9px;
	min-width: 0;
}

.pg-endpoint code {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-family: var(--vp-font-family-mono);
	font-size: 12.5px;
	color: #f4f4f5;
}

.pg-summary {
	margin: 7px 0 0;
	font-size: 13px;
	line-height: 1.5;
	color: #a1a1aa;
}

.pg-code-section {
	border-bottom: 0;
}

.pg-code-bar,
.pg-response-bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	padding: 9px 16px;
	border-bottom: 0;
	background: #131318;
}

.pg-tabs {
	display: inline-flex;
	gap: 2px;
}

.pg-tab {
	padding: 5px 11px;
	border: 0;
	border-radius: 7px;
	background: transparent;
	color: #8f8f9a;
	font-family: var(--w-font-display);
	font-size: 12px;
	font-weight: 500;
	cursor: pointer;
	transition:
		background-color 140ms ease,
		color 140ms ease;
}

.pg-tab:hover {
	color: #e4e4e7;
}

.pg-tab:focus-visible {
	outline: 2px solid #a1a1aa;
	outline-offset: 2px;
}

.pg-tab.is-active {
	background: var(--w-surface-active);
	color: #fafafa;
}

.pg-copy,
.pg-run {
	padding: 5px 12px;
	border: 0;
	border-radius: 7px;
	background: var(--w-surface-hover);
	color: #e4e4e7;
	font-family: var(--w-font-display);
	font-size: 11.5px;
	font-weight: 500;
	cursor: pointer;
	transition: background-color 140ms ease;
}

.pg-copy {
	min-width: 68px;
}

.pg-copy:hover,
.pg-run:hover:not(:disabled) {
	background: var(--w-surface-active);
}

.pg-copy:focus-visible,
.pg-run:focus-visible {
	outline: 2px solid #a1a1aa;
	outline-offset: 2px;
}

.pg-run:disabled {
	opacity: 0.55;
	cursor: default;
}

.pg-code {
	overflow-x: auto;
	padding: 13px 0;
	background: #0b0b0e;
	font-family: var(--vp-font-family-mono);
	font-size: 12.5px;
	line-height: 1.62;
}

.pg-code-line {
	display: flex;
	min-width: max-content;
	padding-right: 16px;
}

.pg-line-number {
	flex: 0 0 46px;
	padding-right: 14px;
	text-align: right;
	color: #4b4b55;
	user-select: none;
	font-variant-numeric: tabular-nums;
}

.pg-line-text {
	white-space: pre;
	color: #d4d4d8;
}

.pg-response-bar {
	border-bottom: 0;
}

.pg-response-status,
.pg-response-actions {
	display: inline-flex;
	align-items: center;
	gap: 9px;
}

.pg-status {
	padding: 2px 7px;
	border-radius: 5px;
	background: rgba(52, 211, 153, 0.11);
	color: #6ee7b7;
	font-family: var(--vp-font-family-mono);
	font-size: 11px;
	font-weight: 600;
}

.pg-sim {
	font-size: 11.5px;
	color: #71717a;
}

.pg-latency {
	font-family: var(--vp-font-family-mono);
	font-size: 11px;
	color: #71717a;
}

.pg-response-code {
	max-height: 360px;
	overflow: auto;
	padding: 13px 0;
	background: #0b0b0e;
	font-family: var(--vp-font-family-mono);
	font-size: 12.5px;
	line-height: 1.62;
}

.pg-running {
	padding: 24px 16px;
	background: #0b0b0e;
	font-family: var(--vp-font-family-mono);
	font-size: 12.5px;
	color: #8f8f9a;
}

@media (max-width: 760px) {
	.pg-shell {
		grid-template-columns: 1fr;
	}

	.pg-sidebar {
		border-right: 0;
		border-bottom: 1px solid var(--vp-c-divider);
	}

	.pg-head {
		padding: 14px;
	}

	.pg-code-bar,
	.pg-response-bar {
		align-items: flex-start;
		flex-wrap: wrap;
	}
}

@media (prefers-reduced-motion: reduce) {
	.pg-op,
	.pg-tab,
	.pg-copy,
	.pg-run {
		transition: none;
	}
}
</style>
