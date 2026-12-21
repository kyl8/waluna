<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { apiEntries, apiRuntimeLabels } from "../data/api-reference";
import type { ApiEntry } from "../data/api-types";
import { highlightCodeLines } from "./highlight";

type RuntimeFilter = "all" | ApiEntry["runtime"];
type CopyTarget = "example" | "signature";

function normalize(value: string) {
	return value
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase();
}

const SEARCH_INDEX = apiEntries.map((entry) => ({
	entry,
	blob: normalize(
		[
			entry.slug,
			entry.kind,
			entry.module,
			entry.category,
			entry.name,
			entry.title,
			entry.signature,
			entry.permission,
			entry.summary,
			entry.behavior,
			entry.usage,
			entry.integration,
			entry.notes ?? "",
			...(entry.aliases ?? []),
			entry.example,
			...entry.params.flatMap((field) => [
				field.name,
				field.type,
				field.description,
			]),
			...entry.returns.flatMap((field) => [
				field.name,
				field.type,
				field.description,
			]),
		].join(" "),
	),
}));

const MODULES = Array.from(new Set(apiEntries.map((entry) => entry.module)));
const CATEGORIES = Array.from(
	new Set(apiEntries.map((entry) => entry.category)),
);
const RUNTIME_COUNTS = {
	all: apiEntries.length,
	lua: apiEntries.filter((entry) => entry.runtime === "lua").length,
	quickjs: apiEntries.filter((entry) => entry.runtime === "quickjs").length,
};

const query = ref("");
const runtimeFilter = ref<RuntimeFilter>("all");
const moduleFilter = ref("all");
const categoryFilter = ref("all");
const selectedSlug = ref(apiEntries[0]?.slug ?? "");
const copied = ref<{ slug: string; target: CopyTarget } | null>(null);
const detailRef = ref<HTMLElement | null>(null);
let copyTimer: number | undefined;

const normalizedQuery = computed(() => normalize(query.value.trim()));

const filteredEntries = computed(() => {
	const tokens = normalizedQuery.value
		? normalizedQuery.value.split(/\s+/).filter(Boolean)
		: [];
	return SEARCH_INDEX.filter(({ entry, blob }) => {
		if (runtimeFilter.value !== "all" && entry.runtime !== runtimeFilter.value) {
			return false;
		}
		if (moduleFilter.value !== "all" && entry.module !== moduleFilter.value) {
			return false;
		}
		if (
			categoryFilter.value !== "all" &&
			entry.category !== categoryFilter.value
		) {
			return false;
		}
		return tokens.every((token) => blob.includes(token));
	}).map((item) => item.entry);
});

const groupedEntries = computed(() => {
	const groups: Array<{
		module: string;
		runtime: ApiEntry["runtime"];
		items: ApiEntry[];
	}> = [];
	for (const entry of filteredEntries.value) {
		let group = groups.find(
			(item) => item.module === entry.module && item.runtime === entry.runtime,
		);
		if (!group) {
			group = { module: entry.module, runtime: entry.runtime, items: [] };
			groups.push(group);
		}
		group.items.push(entry);
	}
	return groups;
});

const activeEntry = computed<ApiEntry | null>(() => {
	return (
		filteredEntries.value.find((entry) => entry.slug === selectedSlug.value) ??
		filteredEntries.value[0] ??
		null
	);
});

const hasActiveFilters = computed(
	() =>
		query.value.trim().length > 0 ||
		runtimeFilter.value !== "all" ||
		moduleFilter.value !== "all" ||
		categoryFilter.value !== "all",
);

const resultLabel = computed(() => {
	const total = apiEntries.length;
	const shown = filteredEntries.value.length;
	return shown === total ? `${total} APIs` : `${shown} de ${total} APIs`;
});

const exampleLines = computed(() => {
	const entry = activeEntry.value;
	if (!entry) return [];
	return highlightCodeLines(
		entry.example,
		entry.runtime === "lua" ? "lua" : "javascript",
	);
});

const exampleLanguage = computed(() =>
	activeEntry.value?.runtime === "lua" ? "Lua" : "JavaScript",
);

watch(filteredEntries, (entries) => {
	if (!entries.some((entry) => entry.slug === selectedSlug.value)) {
		const nextSlug = entries[0]?.slug ?? "";
		selectedSlug.value = nextSlug;
		updateLocationHash(nextSlug || null);
	}
});

watch(selectedSlug, () => {
	copied.value = null;
});

function updateLocationHash(slug: string | null) {
	if (typeof window === "undefined") return;
	const base = `${window.location.pathname}${window.location.search}`;
	window.history.replaceState(null, "", slug ? `${base}#${slug}` : base);
}

function selectEntry(slug: string, scrollOnMobile = false) {
	selectedSlug.value = slug;
	updateLocationHash(slug);
	if (
		scrollOnMobile &&
		typeof window !== "undefined" &&
		window.matchMedia("(max-width: 1180px)").matches
	) {
		nextTick(() => {
			detailRef.value?.scrollIntoView({ behavior: "auto", block: "start" });
		});
	}
}

function setRuntime(value: RuntimeFilter) {
	runtimeFilter.value = value;
}

function clearFilters() {
	query.value = "";
	runtimeFilter.value = "all";
	moduleFilter.value = "all";
	categoryFilter.value = "all";
}

function isCopied(slug: string, target: CopyTarget) {
	return copied.value?.slug === slug && copied.value?.target === target;
}

async function copyText(value: string, slug: string, target: CopyTarget) {
	try {
		await navigator.clipboard.writeText(value);
	} catch {
		const textarea = document.createElement("textarea");
		textarea.value = value;
		textarea.style.position = "fixed";
		textarea.style.opacity = "0";
		document.body.appendChild(textarea);
		textarea.select();
		document.execCommand("copy");
		textarea.remove();
	}
	copied.value = { slug, target };
	window.clearTimeout(copyTimer);
	copyTimer = window.setTimeout(() => {
		copied.value = null;
	}, 1800);
}

function syncFromHash() {
	if (typeof window === "undefined") return;
	const hash = decodeURIComponent(window.location.hash.replace(/^#/, ""));
	if (hash && apiEntries.some((entry) => entry.slug === hash)) {
		query.value = "";
		runtimeFilter.value = "all";
		moduleFilter.value = "all";
		categoryFilter.value = "all";
		selectedSlug.value = hash;
	}
}

onMounted(() => {
	syncFromHash();
	window.addEventListener("hashchange", syncFromHash);
});

onBeforeUnmount(() => {
	window.removeEventListener("hashchange", syncFromHash);
	window.clearTimeout(copyTimer);
});
</script>

<template>
	<div class="ar-shell">
		<div class="ar-toolbar">
			<label class="ar-search">
				<svg viewBox="0 0 20 20" aria-hidden="true">
					<circle cx="8.5" cy="8.5" r="5.5" />
					<path d="m13 13 4 4" />
				</svg>
				<span class="ar-sr-only">Buscar na referência de APIs</span>
				<input
					v-model="query"
					type="search"
					placeholder="Buscar por nome, módulo, permissão ou comportamento"
					autocomplete="off"
					spellcheck="false"
				/>
			</label>

			<div
				class="ar-runtimes"
				role="group"
				aria-label="Filtrar por runtime"
			>
				<button
					type="button"
					class="ar-runtime-btn"
					:class="{ 'is-active': runtimeFilter === 'all' }"
					:aria-pressed="runtimeFilter === 'all'"
					@click="setRuntime('all')"
				>
					Todos
					<span>{{ RUNTIME_COUNTS.all }}</span>
				</button>
				<button
					type="button"
					class="ar-runtime-btn"
					:class="{ 'is-active': runtimeFilter === 'lua' }"
					:aria-pressed="runtimeFilter === 'lua'"
					@click="setRuntime('lua')"
				>
					Lua 5.4
					<span>{{ RUNTIME_COUNTS.lua }}</span>
				</button>
				<button
					type="button"
					class="ar-runtime-btn"
					:class="{ 'is-active': runtimeFilter === 'quickjs' }"
					:aria-pressed="runtimeFilter === 'quickjs'"
					@click="setRuntime('quickjs')"
				>
					QuickJS
					<span>{{ RUNTIME_COUNTS.quickjs }}</span>
				</button>
			</div>

			<label class="ar-select">
				<span>Módulo</span>
				<select v-model="moduleFilter">
					<option value="all">Todos os módulos</option>
					<option v-for="module in MODULES" :key="module" :value="module">
						{{ module }}
					</option>
				</select>
			</label>

			<label class="ar-select">
				<span>Categoria</span>
				<select v-model="categoryFilter">
					<option value="all">Todas as categorias</option>
					<option
						v-for="category in CATEGORIES"
						:key="category"
						:value="category"
					>
						{{ category }}
					</option>
				</select>
			</label>
		</div>

		<div class="ar-meta">
			<span>{{ resultLabel }}</span>
			<button
				v-if="hasActiveFilters"
				type="button"
				class="ar-clear"
				@click="clearFilters"
			>
				Limpar filtros
			</button>
		</div>

		<div class="ar-layout">
			<aside class="ar-sidebar" aria-label="Índice de APIs">
				<div v-if="groupedEntries.length" class="ar-list">
					<div
						v-for="group in groupedEntries"
						:key="`${group.runtime}:${group.module}`"
						class="ar-group"
					>
						<div class="ar-group-head">
							<span class="ar-group-module">{{ group.module }}</span>
							<span class="ar-group-runtime" :data-runtime="group.runtime">
								{{ apiRuntimeLabels[group.runtime] }}
							</span>
						</div>
						<button
							v-for="entry in group.items"
							:key="entry.slug"
							type="button"
							class="ar-item"
							:class="{ 'is-active': activeEntry?.slug === entry.slug }"
							:aria-pressed="activeEntry?.slug === entry.slug"
							@click="selectEntry(entry.slug, true)"
						>
							<span class="ar-item-name">{{ entry.name }}</span>
							<span class="ar-item-title">{{ entry.title }}</span>
						</button>
					</div>
				</div>
				<div v-else class="ar-empty-list">
					Nenhuma API corresponde aos filtros atuais.
				</div>
			</aside>

			<section
				v-if="activeEntry"
				ref="detailRef"
				class="ar-detail"
				aria-live="polite"
			>
				<header class="ar-detail-head">
					<div class="ar-badges">
						<span
							class="ar-badge ar-badge-runtime"
							:data-runtime="activeEntry.runtime"
						>
							{{ apiRuntimeLabels[activeEntry.runtime] }}
						</span>
						<span class="ar-badge">{{ activeEntry.kind }}</span>
						<span class="ar-category">{{ activeEntry.category }}</span>
					</div>

					<h2>{{ activeEntry.title }}</h2>

					<div class="ar-name-row">
						<code class="ar-name">{{ activeEntry.name }}</code>
						<a
							class="ar-anchor"
							:href="`#${activeEntry.slug}`"
							:title="`Link direto para ${activeEntry.name}`"
							@click.prevent="selectEntry(activeEntry.slug)"
						>
							#{{ activeEntry.slug }}
						</a>
					</div>

					<p v-if="activeEntry.aliases?.length" class="ar-aliases">
						Aliases:
						<code
							v-for="alias in activeEntry.aliases"
							:key="alias"
							class="ar-alias"
						>
							{{ alias }}
						</code>
					</p>

					<p class="ar-summary">{{ activeEntry.summary }}</p>

					<div class="ar-permission">
						<span>Permissão</span>
						<code>{{ activeEntry.permission }}</code>
					</div>

					<div class="ar-signature">
						<div class="ar-signature-bar">
							<span>Assinatura</span>
							<button
								type="button"
								class="ar-copy"
								@click="
									copyText(activeEntry.signature, activeEntry.slug, 'signature')
								"
							>
								{{
									isCopied(activeEntry.slug, "signature")
										? "Copiado"
										: "Copiar"
								}}
							</button>
						</div>
						<pre><code>{{ activeEntry.signature }}</code></pre>
					</div>
				</header>

				<div class="ar-section">
					<h3>Comportamento</h3>
					<p>{{ activeEntry.behavior }}</p>
				</div>

				<div class="ar-section">
					<h3>Parâmetros</h3>
					<div v-if="activeEntry.params.length" class="ar-table-wrap">
						<table class="ar-table">
							<thead>
								<tr>
									<th>Parâmetro</th>
									<th>Tipo</th>
									<th>Obrigatório</th>
									<th>Descrição</th>
								</tr>
							</thead>
							<tbody>
								<tr v-for="field in activeEntry.params" :key="field.name">
									<td>
										<code>{{ field.name }}</code>
									</td>
									<td>
										<code class="ar-type">{{ field.type }}</code>
									</td>
									<td>
										<span
											class="ar-required"
											:class="{ 'is-required': field.required }"
										>
											{{ field.required ? "Sim" : "Não" }}
										</span>
									</td>
									<td>{{ field.description }}</td>
								</tr>
							</tbody>
						</table>
					</div>
					<p v-else class="ar-muted">Esta API não recebe parâmetros.</p>
				</div>

				<div class="ar-section">
					<h3>Retorno</h3>
					<div v-if="activeEntry.returns.length" class="ar-table-wrap">
						<table class="ar-table">
							<thead>
								<tr>
									<th>Nome</th>
									<th>Tipo</th>
									<th>Descrição</th>
								</tr>
							</thead>
							<tbody>
								<tr v-for="field in activeEntry.returns" :key="field.name">
									<td>
										<code>{{ field.name }}</code>
									</td>
									<td>
										<code class="ar-type">{{ field.type }}</code>
									</td>
									<td>{{ field.description }}</td>
								</tr>
							</tbody>
						</table>
					</div>
					<p v-else class="ar-muted">Sem retorno documentado.</p>
				</div>

				<div class="ar-section">
					<div class="ar-section-head">
						<h3>Exemplo</h3>
						<div class="ar-example-actions">
							<span class="ar-lang">{{ exampleLanguage }}</span>
							<button
								type="button"
								class="ar-copy"
								@click="copyText(activeEntry.example, activeEntry.slug, 'example')"
							>
								{{
									isCopied(activeEntry.slug, "example")
										? "Copiado"
										: "Copiar exemplo"
								}}
							</button>
						</div>
					</div>
					<div
						class="ar-code"
						role="region"
						:aria-label="`Exemplo de ${activeEntry.name}`"
					>
						<div
							v-for="(line, index) in exampleLines"
							:key="index"
							class="ar-code-line"
						>
							<span class="ar-line-number" aria-hidden="true">
								{{ index + 1 }}
							</span>
							<span class="ar-line-text" v-html="line" />
						</div>
					</div>
				</div>

				<div class="ar-section">
					<h3>Uso prático</h3>
					<p>{{ activeEntry.usage }}</p>
				</div>

				<div class="ar-section">
					<h3>Integração</h3>
					<p>{{ activeEntry.integration }}</p>
				</div>

				<div v-if="activeEntry.notes" class="ar-section">
					<h3>Observações</h3>
					<p>{{ activeEntry.notes }}</p>
				</div>
			</section>

			<div v-else class="ar-empty-detail">
				<h2>Nenhuma API encontrada</h2>
				<p>
					Tente outro termo ou remova os filtros de runtime, módulo e categoria.
				</p>
				<button type="button" class="ar-clear" @click="clearFilters">
					Limpar filtros
				</button>
			</div>
		</div>
	</div>
</template>

<style scoped>
.ar-shell {
	margin: 22px 0 30px;
}

.ar-sr-only {
	position: absolute;
	width: 1px;
	height: 1px;
	padding: 0;
	margin: -1px;
	overflow: hidden;
	clip: rect(0, 0, 0, 0);
	white-space: nowrap;
	border: 0;
}

.ar-toolbar {
	display: grid;
	grid-template-columns: minmax(260px, 1fr) auto auto auto;
	align-items: end;
	gap: 10px;
	padding: 14px;
	border: 1px solid var(--vp-c-divider);
	border-radius: 14px;
	background: #0f0f12;
}

.ar-search {
	position: relative;
	display: flex;
	align-items: center;
}

.ar-search svg {
	position: absolute;
	left: 12px;
	width: 16px;
	height: 16px;
	fill: none;
	stroke: #71717a;
	stroke-width: 1.6;
	stroke-linecap: round;
	stroke-linejoin: round;
	pointer-events: none;
}

.ar-search input {
	width: 100%;
	height: 38px;
	padding: 0 12px 0 36px;
	border: 1px solid #27272a;
	border-radius: 9px;
	background: #09090b;
	color: #fafafa;
	font-size: 13px;
	transition:
		border-color 140ms ease,
		box-shadow 140ms ease;
}

.ar-search input::placeholder {
	color: #5f5f69;
}

.ar-search input:focus {
	outline: none;
	border-color: #52525b;
	box-shadow: 0 0 0 3px rgba(161, 161, 170, 0.12);
}

.ar-runtimes {
	display: inline-flex;
	gap: 2px;
	padding: 3px;
	border: 1px solid #27272a;
	border-radius: 9px;
	background: #09090b;
}

.ar-runtime-btn {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	height: 30px;
	padding: 0 10px;
	border: 0;
	border-radius: 6px;
	background: transparent;
	color: #8f8f9a;
	font-size: 12px;
	font-weight: 500;
	white-space: nowrap;
	cursor: pointer;
	transition:
		background-color 140ms ease,
		color 140ms ease;
}

.ar-runtime-btn span {
	font-family: var(--vp-font-family-mono);
	font-size: 10.5px;
	color: #5f5f69;
}

.ar-runtime-btn:hover {
	color: #e4e4e7;
}

.ar-runtime-btn.is-active {
	background: #1b1b20;
	color: #fafafa;
}

.ar-runtime-btn.is-active span {
	color: #a1a1aa;
}

.ar-select {
	display: flex;
	flex-direction: column;
	gap: 5px;
	font-size: 10.5px;
	font-weight: 600;
	letter-spacing: 0.04em;
	text-transform: uppercase;
	color: #71717a;
}

.ar-select select {
	height: 38px;
	min-width: 170px;
	max-width: 220px;
	padding: 0 30px 0 10px;
	border: 1px solid #27272a;
	border-radius: 9px;
	background: #09090b;
	color: #e4e4e7;
	font-size: 12.5px;
	cursor: pointer;
}

.ar-select select:focus {
	outline: none;
	border-color: #52525b;
}

.ar-runtime-btn:focus-visible,
.ar-clear:focus-visible,
.ar-item:focus-visible,
.ar-copy:focus-visible,
.ar-anchor:focus-visible {
	outline: 2px solid #a1a1aa;
	outline-offset: 2px;
}

.ar-meta {
	display: flex;
	align-items: center;
	justify-content: space-between;
	min-height: 32px;
	padding: 8px 4px 6px;
	font-size: 12px;
	color: #71717a;
}

.ar-clear {
	padding: 4px 10px;
	border: 1px solid #2c2c31;
	border-radius: 6px;
	background: #151519;
	color: #d4d4d8;
	font-size: 11.5px;
	cursor: pointer;
	transition:
		border-color 140ms ease,
		background-color 140ms ease;
}

.ar-clear:hover {
	border-color: #45454d;
	background: #1b1b20;
}

.ar-layout {
	display: grid;
	grid-template-columns: 330px minmax(0, 1fr);
	gap: 16px;
	align-items: start;
}

.ar-sidebar {
	position: sticky;
	top: 120px;
	display: flex;
	flex-direction: column;
	max-height: calc(100vh - 144px);
	border: 1px solid var(--vp-c-divider);
	border-radius: 14px;
	background: #0d0d10;
	overflow: hidden;
}

@media (min-width: 1280px) {
	.ar-sidebar {
		top: 84px;
		max-height: calc(100vh - 108px);
	}
}

.ar-list {
	overflow-y: auto;
	padding: 8px;
}

.ar-group + .ar-group {
	margin-top: 8px;
	padding-top: 8px;
	border-top: 1px solid #18181b;
}

.ar-group-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 6px 8px 7px;
}

.ar-group-module {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-family: var(--vp-font-family-mono);
	font-size: 11.5px;
	font-weight: 600;
	color: #a1a1aa;
}

.ar-group-runtime {
	flex: 0 0 auto;
	font-size: 9.5px;
	font-weight: 600;
	letter-spacing: 0.04em;
	text-transform: uppercase;
	color: #71717a;
}

.ar-group-runtime[data-runtime="lua"] {
	color: #7dd3fc;
}

.ar-group-runtime[data-runtime="quickjs"] {
	color: #fbbf24;
}

.ar-item {
	display: flex;
	flex-direction: column;
	gap: 2px;
	width: 100%;
	padding: 8px 10px;
	border: 0;
	border-radius: 8px;
	background: transparent;
	text-align: left;
	cursor: pointer;
	transition:
		background-color 130ms ease,
		color 130ms ease;
}

.ar-item:hover {
	background: rgba(255, 255, 255, 0.045);
}

.ar-item.is-active {
	background: rgba(255, 255, 255, 0.09);
}

.ar-item-name {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-family: var(--vp-font-family-mono);
	font-size: 12px;
	color: #d4d4d8;
}

.ar-item.is-active .ar-item-name {
	color: #fafafa;
}

.ar-item-title {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: 11.5px;
	color: #71717a;
}

.ar-empty-list {
	padding: 24px 16px;
	text-align: center;
	font-size: 12.5px;
	color: #71717a;
}

.ar-detail {
	min-width: 0;
	scroll-margin-top: 124px;
	border: 1px solid var(--vp-c-divider);
	border-radius: 14px;
	background: #101013;
	overflow: hidden;
}

.ar-detail-head {
	padding: 20px 22px 22px;
	border-bottom: 1px solid var(--vp-c-divider);
}

.ar-badges {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 7px;
	margin-bottom: 12px;
}

.ar-badge {
	display: inline-flex;
	align-items: center;
	height: 22px;
	padding: 0 8px;
	border: 1px solid #27272a;
	border-radius: 6px;
	background: #151519;
	font-size: 10.5px;
	font-weight: 600;
	letter-spacing: 0.03em;
	text-transform: uppercase;
	color: #a1a1aa;
}

.ar-badge-runtime[data-runtime="lua"] {
	border-color: rgba(56, 189, 248, 0.25);
	background: rgba(56, 189, 248, 0.09);
	color: #7dd3fc;
}

.ar-badge-runtime[data-runtime="quickjs"] {
	border-color: rgba(251, 191, 36, 0.25);
	background: rgba(251, 191, 36, 0.09);
	color: #fbbf24;
}

.ar-category {
	font-size: 11.5px;
	color: #71717a;
}

.ar-detail-head h2 {
	margin: 0;
	padding: 0;
	border: 0;
	font-size: 22px;
	line-height: 1.25;
	letter-spacing: -0.02em;
	color: #fafafa;
}

.ar-name-row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px 12px;
	margin-top: 8px;
}

.ar-name {
	padding: 2px 7px;
	border-radius: 5px;
	background: #18181b;
	font-family: var(--vp-font-family-mono);
	font-size: 12.5px;
	color: #e4e4e7;
}

.ar-anchor {
	font-family: var(--vp-font-family-mono);
	font-size: 11px;
	color: #52525b;
	text-decoration: none;
	transition: color 130ms ease;
}

.ar-anchor:hover {
	color: #a1a1aa;
}

.ar-aliases {
	margin: 10px 0 0;
	font-size: 12px;
	color: #8a8a94;
}

.ar-alias {
	margin-left: 4px;
	padding: 1px 6px;
	border-radius: 4px;
	background: #18181b;
	font-family: var(--vp-font-family-mono);
	font-size: 11px;
	color: #c4c4cc;
}

.ar-summary {
	margin: 12px 0 0;
	font-size: 14px;
	line-height: 1.6;
	color: #d4d4d8;
}

.ar-permission {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	gap: 8px;
	margin-top: 14px;
	font-size: 12px;
	color: #8a8a94;
}

.ar-permission code {
	font-family: var(--vp-font-family-mono);
	font-size: 12px;
	color: #fbbf24;
}

.ar-signature {
	margin-top: 16px;
	border: 1px solid #202024;
	border-radius: 10px;
	background: #0b0b0e;
	overflow: hidden;
}

.ar-signature-bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	padding: 7px 10px 7px 12px;
	border-bottom: 1px solid #1c1c20;
	font-size: 10.5px;
	font-weight: 600;
	letter-spacing: 0.04em;
	text-transform: uppercase;
	color: #71717a;
}

.ar-signature pre {
	margin: 0;
	padding: 12px 14px;
	overflow-x: auto;
	background: transparent;
	font-family: var(--vp-font-family-mono);
	font-size: 12.5px;
	line-height: 1.6;
	color: #e4e4e7;
}

.ar-signature code {
	font: inherit;
	background: transparent;
	color: inherit;
}

.ar-copy {
	padding: 4px 10px;
	border: 1px solid #2c2c31;
	border-radius: 6px;
	background: #151519;
	color: #e4e4e7;
	font-size: 11px;
	font-weight: 500;
	text-transform: none;
	letter-spacing: 0;
	cursor: pointer;
	transition:
		border-color 140ms ease,
		background-color 140ms ease;
}

.ar-copy:hover {
	border-color: #45454d;
	background: #1b1b20;
}

.ar-section {
	padding: 18px 22px;
	border-bottom: 1px solid var(--vp-c-divider);
}

.ar-section:last-child {
	border-bottom: 0;
}

.ar-section h3 {
	margin: 0 0 10px;
	padding: 0;
	border: 0;
	font-size: 13px;
	font-weight: 600;
	letter-spacing: 0.03em;
	text-transform: uppercase;
	color: #a1a1aa;
}

.ar-section p {
	margin: 0;
	font-size: 13.5px;
	line-height: 1.7;
	color: #c4c4cc;
}

.ar-section p.ar-muted {
	font-size: 13px;
	color: #71717a;
}

.ar-section-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	margin-bottom: 10px;
}

.ar-section-head h3 {
	margin: 0;
}

.ar-example-actions {
	display: inline-flex;
	align-items: center;
	gap: 8px;
}

.ar-lang {
	font-family: var(--vp-font-family-mono);
	font-size: 10.5px;
	color: #71717a;
}

.ar-table-wrap {
	overflow-x: auto;
	border: 1px solid #202024;
	border-radius: 10px;
}

.ar-table {
	width: 100%;
	min-width: 560px;
	border-collapse: collapse;
	font-size: 12.5px;
}

.ar-table th {
	padding: 9px 12px;
	border-bottom: 1px solid #202024;
	background: #0d0d10;
	font-size: 10.5px;
	font-weight: 600;
	letter-spacing: 0.04em;
	text-transform: uppercase;
	text-align: left;
	color: #8a8a94;
}

.ar-table td {
	padding: 10px 12px;
	border-bottom: 1px solid #1a1a1e;
	line-height: 1.55;
	vertical-align: top;
	color: #c4c4cc;
}

.ar-table tr:last-child td {
	border-bottom: 0;
}

.ar-table code {
	font-family: var(--vp-font-family-mono);
	font-size: 12px;
	color: #e4e4e7;
	white-space: nowrap;
}

.ar-table code.ar-type {
	color: #7dd3fc;
	white-space: normal;
}

.ar-required {
	display: inline-flex;
	align-items: center;
	height: 20px;
	padding: 0 7px;
	border-radius: 5px;
	background: #18181b;
	font-size: 10.5px;
	color: #8f8f9a;
}

.ar-required.is-required {
	background: rgba(251, 191, 36, 0.1);
	color: #fbbf24;
}

.ar-code {
	overflow-x: auto;
	padding: 13px 0;
	border: 1px solid #202024;
	border-radius: 10px;
	background: #0b0b0e;
	font-family: var(--vp-font-family-mono);
	font-size: 12.5px;
	line-height: 1.62;
}

.ar-code-line {
	display: flex;
	min-width: max-content;
	padding-right: 16px;
}

.ar-line-number {
	flex: 0 0 46px;
	padding-right: 14px;
	text-align: right;
	color: #4b4b55;
	font-variant-numeric: tabular-nums;
	user-select: none;
}

.ar-line-text {
	white-space: pre;
	color: #d4d4d8;
}

.ar-empty-detail {
	grid-column: 2;
	padding: 46px 24px;
	border: 1px dashed #27272a;
	border-radius: 14px;
	text-align: center;
}

.ar-empty-detail h2 {
	margin: 0 0 8px;
	padding: 0;
	border: 0;
	font-size: 18px;
	color: #e4e4e7;
}

.ar-empty-detail p {
	margin: 0 auto 14px;
	max-width: 380px;
	font-size: 13px;
	color: #8a8a94;
}

@media (max-width: 1260px) {
	.ar-toolbar {
		grid-template-columns: auto minmax(0, 1fr) minmax(0, 1fr);
	}

	.ar-search {
		grid-column: 1 / -1;
	}

	.ar-select select {
		width: 100%;
		min-width: 0;
		max-width: none;
	}
}

@media (max-width: 1180px) {
	.ar-layout {
		grid-template-columns: 1fr;
	}

	.ar-sidebar {
		position: static;
		max-height: 300px;
	}

	.ar-empty-detail {
		grid-column: 1;
	}
}

@media (max-width: 640px) {
	.ar-toolbar {
		grid-template-columns: 1fr;
	}

	.ar-runtimes {
		justify-content: space-between;
	}

	.ar-runtime-btn {
		flex: 1;
		justify-content: center;
	}

	.ar-select select {
		width: 100%;
		max-width: none;
	}
}
</style>
