<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vitepress";
import { apiEntries, apiEntriesEn, apiRuntimeLabels } from "../data/api-reference";
import type { ApiEntry } from "../data/api-types";
import { highlightCode, highlightCodeLines } from "./highlight";

const route = useRoute();
const isEn = computed(() => route.path.startsWith("/en/"));
const activeEntries = computed(() => (isEn.value ? apiEntriesEn : apiEntries));

type RuntimeFilter = "all" | ApiEntry["runtime"];
type CopyTarget = "example" | "signature" | "link";

function normalize(value: string) {
	return value
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase();
}

function buildSearchIndex(entries: ApiEntry[]) {
	return entries.map((entry) => ({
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
}

const SEARCH_INDEX_PT = buildSearchIndex(apiEntries);
const SEARCH_INDEX_EN = buildSearchIndex(apiEntriesEn);
const activeSearchIndex = computed(() =>
	isEn.value ? SEARCH_INDEX_EN : SEARCH_INDEX_PT,
);

const runtimeCounts = computed(() => {
	const list = activeEntries.value;
	return {
		all: list.length,
		lua: list.filter((entry) => entry.runtime === "lua").length,
		quickjs: list.filter((entry) => entry.runtime === "quickjs").length,
	};
});

const query = ref("");
const runtimeFilter = ref<RuntimeFilter>("all");
const moduleFilter = ref("all");
const categoryFilter = ref("all");
const selectedSlug = ref(apiEntries[0]?.slug ?? "");
const copied = ref<{ slug: string; target: CopyTarget } | null>(null);
const pinnedLines = ref<Set<number>>(new Set());
const detailRef = ref<HTMLElement | null>(null);
const searchInputRef = ref<HTMLInputElement | null>(null);
const filtersRef = ref<HTMLElement | null>(null);
const openMenu = ref<"module" | "category" | null>(null);
let copyTimer: number | undefined;

function toggleMenu(name: "module" | "category") {
	openMenu.value = openMenu.value === name ? null : name;
}

function chooseModule(value: string) {
	moduleFilter.value = value;
	openMenu.value = null;
}

function chooseCategory(value: string) {
	categoryFilter.value = value;
	openMenu.value = null;
}

function onDocumentPointerDown(ev: PointerEvent) {
	if (!openMenu.value) return;
	const target = ev.target as Node | null;
	if (target && filtersRef.value && !filtersRef.value.contains(target)) {
		openMenu.value = null;
	}
}

const normalizedQuery = computed(() => normalize(query.value.trim()));

// Runtime-scoped options so Module & Category dropdowns stay connected to active runtime
const runtimeScopedEntries = computed(() =>
	runtimeFilter.value === "all"
		? activeEntries.value
		: activeEntries.value.filter((e) => e.runtime === runtimeFilter.value),
);

const availableModules = computed(() => {
	const counts = new Map<string, number>();
	for (const e of runtimeScopedEntries.value) {
		counts.set(e.module, (counts.get(e.module) ?? 0) + 1);
	}
	return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
});

const availableCategories = computed(() => {
	const counts = new Map<string, number>();
	for (const e of runtimeScopedEntries.value) {
		counts.set(e.category, (counts.get(e.category) ?? 0) + 1);
	}
	return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
});

watch(runtimeFilter, () => {
	if (
		moduleFilter.value !== "all" &&
		!availableModules.value.some((m) => m.name === moduleFilter.value)
	) {
		moduleFilter.value = "all";
	}
	if (
		categoryFilter.value !== "all" &&
		!availableCategories.value.some((c) => c.name === categoryFilter.value)
	) {
		categoryFilter.value = "all";
	}
});

watch(isEn, () => {
	categoryFilter.value = "all";
});

const filteredEntries = computed(() => {
	const tokens = normalizedQuery.value
		? normalizedQuery.value.split(/\s+/).filter(Boolean)
		: [];
	return activeSearchIndex.value.filter(({ entry, blob }) => {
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
	const total = activeEntries.value.length;
	const shown = filteredEntries.value.length;
	return shown === total
		? `${total} APIs`
		: `${shown} ${isEn.value ? "of" : "de"} ${total}`;
});

const exampleLines = computed(() => {
	const entry = activeEntry.value;
	if (!entry) return [];
	return highlightCodeLines(
		entry.example,
		entry.runtime === "lua" ? "lua" : "javascript",
	);
});

const signatureHtml = computed(() => {
	const entry = activeEntry.value;
	if (!entry) return "";
	return highlightCode(
		entry.signature,
		entry.runtime === "lua" ? "lua" : "javascript",
	);
});

const exampleLanguage = computed(() =>
	activeEntry.value?.runtime === "lua" ? "Lua 5.4" : "JavaScript",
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
	pinnedLines.value = new Set();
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
		window.matchMedia("(max-width: 1080px)").matches
	) {
		nextTick(() => {
			detailRef.value?.scrollIntoView({ behavior: "smooth", block: "start" });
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
	searchInputRef.value?.focus();
}

function togglePinLine(index: number) {
	const next = new Set(pinnedLines.value);
	if (next.has(index)) next.delete(index);
	else next.add(index);
	pinnedLines.value = next;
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

function copyDeepLink(slug: string) {
	selectEntry(slug);
	if (typeof window !== "undefined") {
		const url = `${window.location.origin}${window.location.pathname}#${slug}`;
		void copyText(url, slug, "link");
	}
}

function onGlobalKeydown(ev: KeyboardEvent) {
	const tag = (ev.target as HTMLElement | null)?.tagName;
	const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

	if (ev.key === "Escape" && openMenu.value) {
		openMenu.value = null;
		return;
	}
	if (ev.key === "/" && !inInput && !ev.ctrlKey && !ev.metaKey) {
		ev.preventDefault();
		searchInputRef.value?.focus();
		return;
	}
	if (ev.key === "Escape" && document.activeElement === searchInputRef.value) {
		if (query.value) {
			query.value = "";
		} else {
			searchInputRef.value?.blur();
		}
		return;
	}
	if ((ev.key === "ArrowDown" || ev.key === "ArrowUp") && !inInput) {
		const list = filteredEntries.value;
		if (!list.length) return;
		const idx = list.findIndex((e) => e.slug === activeEntry.value?.slug);
		const delta = ev.key === "ArrowDown" ? 1 : -1;
		const nextIdx = (idx + delta + list.length) % list.length;
		if (nextIdx !== idx) {
			ev.preventDefault();
			selectEntry(list[nextIdx].slug);
		}
	}
}

function syncFromHash() {
	if (typeof window === "undefined") return;
	const hash = decodeURIComponent(window.location.hash.replace(/^#/, ""));
	if (hash && activeEntries.value.some((entry) => entry.slug === hash)) {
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
	window.addEventListener("keydown", onGlobalKeydown);
	document.addEventListener("pointerdown", onDocumentPointerDown);
});

onBeforeUnmount(() => {
	window.removeEventListener("hashchange", syncFromHash);
	window.removeEventListener("keydown", onGlobalKeydown);
	document.removeEventListener("pointerdown", onDocumentPointerDown);
	window.clearTimeout(copyTimer);
});
</script>

<template>
	<div class="ar-shell">
		<!-- CONNECTED COMMAND HEADER -->
		<div class="ar-header">
			<div class="ar-search-row">
				<label class="ar-search">
					<svg class="ar-search-icon" viewBox="0 0 20 20" aria-hidden="true">
						<circle cx="8.5" cy="8.5" r="5.5" />
						<path d="m13 13 4 4" />
					</svg>
					<span class="ar-sr-only">{{ isEn ? "Search API reference" : "Buscar na referência de APIs" }}</span>
					<input
						ref="searchInputRef"
						v-model="query"
						type="search"
						:placeholder="isEn ? 'Search by method, module, permission, or behavior...' : 'Buscar por método, módulo, permissão ou comportamento...'"
						autocomplete="off"
						spellcheck="false"
					/>
					<div class="ar-search-right">
						<button
							v-if="query"
							type="button"
							class="ar-search-clear"
							:aria-label="isEn ? 'Clear search' : 'Limpar busca'"
							@click="query = ''"
						>
							<svg viewBox="0 0 16 16" aria-hidden="true">
								<path d="M4.5 4.5 11.5 11.5M11.5 4.5 4.5 11.5" />
							</svg>
						</button>
						<kbd v-else class="ar-kbd" :title="isEn ? 'Press / to search' : 'Pressione / para buscar'">/</kbd>
						<span class="ar-count-pill">{{ resultLabel }}</span>
					</div>
				</label>
			</div>

			<div class="ar-controls-row">
				<div
					class="ar-runtimes"
					role="group"
					:aria-label="isEn ? 'Filter by runtime' : 'Filtrar por runtime'"
				>
					<button
						type="button"
						class="ar-runtime-btn"
						:class="{ 'is-active': runtimeFilter === 'all' }"
						:aria-pressed="runtimeFilter === 'all'"
						@click="setRuntime('all')"
					>
						<span>{{ isEn ? "All" : "Todos" }}</span>
						<em>{{ runtimeCounts.all }}</em>
					</button>
					<button
						type="button"
						class="ar-runtime-btn"
						:class="{ 'is-active': runtimeFilter === 'lua' }"
						:aria-pressed="runtimeFilter === 'lua'"
						@click="setRuntime('lua')"
					>
						<span class="ar-rt-dot is-lua" aria-hidden="true" />
						<span>Lua 5.4</span>
						<em>{{ runtimeCounts.lua }}</em>
					</button>
					<button
						type="button"
						class="ar-runtime-btn"
						:class="{ 'is-active': runtimeFilter === 'quickjs' }"
						:aria-pressed="runtimeFilter === 'quickjs'"
						@click="setRuntime('quickjs')"
					>
						<span class="ar-rt-dot is-js" aria-hidden="true" />
						<span>QuickJS</span>
						<em>{{ runtimeCounts.quickjs }}</em>
					</button>
				</div>

				<div ref="filtersRef" class="ar-filters">
					<!-- CUSTOM WALUNA MODULE DROPDOWN -->
					<div class="ar-dropdown" :class="{ 'is-open': openMenu === 'module' }">
						<button
							type="button"
							class="ar-dd-trigger"
							:aria-expanded="openMenu === 'module'"
							aria-haspopup="listbox"
							@click="toggleMenu('module')"
						>
							<span class="ar-select-prefix">{{ isEn ? "Module" : "Módulo" }}</span>
							<span class="ar-dd-value" :class="{ 'is-mono': moduleFilter !== 'all' }">
								{{ moduleFilter === "all" ? (isEn ? "All" : "Todos") : moduleFilter }}
							</span>
							<svg class="ar-chevron" viewBox="0 0 16 16" aria-hidden="true">
								<path d="m4.5 6.5 3.5 3.5 3.5-3.5" />
							</svg>
						</button>

						<Transition name="ar-menu">
							<div
								v-if="openMenu === 'module'"
								class="ar-dd-menu"
								role="listbox"
								:aria-label="isEn ? 'Select module' : 'Selecionar módulo'"
							>
								<button
									type="button"
									role="option"
									class="ar-dd-option"
									:class="{ 'is-selected': moduleFilter === 'all' }"
									:aria-selected="moduleFilter === 'all'"
									@click="chooseModule('all')"
								>
									<span class="ar-dd-opt-label">{{ isEn ? "All modules" : "Todos os módulos" }}</span>
									<span class="ar-dd-opt-right">
										<em>{{ runtimeScopedEntries.length }}</em>
										<svg v-if="moduleFilter === 'all'" viewBox="0 0 16 16" aria-hidden="true">
											<path d="m3.5 8.5 3 3 6-6.5" />
										</svg>
									</span>
								</button>

								<button
									v-for="mod in availableModules"
									:key="mod.name"
									type="button"
									role="option"
									class="ar-dd-option"
									:class="{ 'is-selected': moduleFilter === mod.name }"
									:aria-selected="moduleFilter === mod.name"
									@click="chooseModule(mod.name)"
								>
									<span class="ar-dd-opt-label is-mono">{{ mod.name }}</span>
									<span class="ar-dd-opt-right">
										<em>{{ mod.count }}</em>
										<svg v-if="moduleFilter === mod.name" viewBox="0 0 16 16" aria-hidden="true">
											<path d="m3.5 8.5 3 3 6-6.5" />
										</svg>
									</span>
								</button>
							</div>
						</Transition>
					</div>

					<!-- CUSTOM WALUNA CATEGORY DROPDOWN -->
					<div class="ar-dropdown" :class="{ 'is-open': openMenu === 'category' }">
						<button
							type="button"
							class="ar-dd-trigger"
							:aria-expanded="openMenu === 'category'"
							aria-haspopup="listbox"
							@click="toggleMenu('category')"
						>
							<span class="ar-select-prefix">{{ isEn ? "Category" : "Categoria" }}</span>
							<span class="ar-dd-value">
								{{ categoryFilter === "all" ? (isEn ? "All" : "Todas") : categoryFilter }}
							</span>
							<svg class="ar-chevron" viewBox="0 0 16 16" aria-hidden="true">
								<path d="m4.5 6.5 3.5 3.5 3.5-3.5" />
							</svg>
						</button>

						<Transition name="ar-menu">
							<div
								v-if="openMenu === 'category'"
								class="ar-dd-menu"
								role="listbox"
								:aria-label="isEn ? 'Select category' : 'Selecionar categoria'"
							>
								<button
									type="button"
									role="option"
									class="ar-dd-option"
									:class="{ 'is-selected': categoryFilter === 'all' }"
									:aria-selected="categoryFilter === 'all'"
									@click="chooseCategory('all')"
								>
									<span class="ar-dd-opt-label">{{ isEn ? "All categories" : "Todas as categorias" }}</span>
									<span class="ar-dd-opt-right">
										<em>{{ runtimeScopedEntries.length }}</em>
										<svg v-if="categoryFilter === 'all'" viewBox="0 0 16 16" aria-hidden="true">
											<path d="m3.5 8.5 3 3 6-6.5" />
										</svg>
									</span>
								</button>

								<button
									v-for="cat in availableCategories"
									:key="cat.name"
									type="button"
									role="option"
									class="ar-dd-option"
									:class="{ 'is-selected': categoryFilter === cat.name }"
									:aria-selected="categoryFilter === cat.name"
									@click="chooseCategory(cat.name)"
								>
									<span class="ar-dd-opt-label">{{ cat.name }}</span>
									<span class="ar-dd-opt-right">
										<em>{{ cat.count }}</em>
										<svg v-if="categoryFilter === cat.name" viewBox="0 0 16 16" aria-hidden="true">
											<path d="m3.5 8.5 3 3 6-6.5" />
										</svg>
									</span>
								</button>
							</div>
						</Transition>
					</div>

					<button
						v-if="hasActiveFilters"
						type="button"
						class="ar-clear"
						@click="clearFilters"
					>
						{{ isEn ? "Clear" : "Limpar" }}
					</button>
				</div>
			</div>
		</div>

		<!-- CONNECTED WORKSPACE: SIDEBAR + ANIMATED DETAIL PANE -->
		<div class="ar-layout">
			<aside class="ar-sidebar" :aria-label="isEn ? 'API Index' : 'Índice de APIs'">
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
					{{ isEn ? "No API matches the current filters." : "Nenhuma API corresponde aos filtros atuais." }}
				</div>
			</aside>

			<div ref="detailRef" class="ar-detail-slot">
				<Transition name="w-panel" mode="out-in">
					<section
						v-if="activeEntry"
						:key="activeEntry.slug"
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
								<button
									type="button"
									class="ar-anchor"
									:title="isEn ? `Copy direct link to ${activeEntry.name}` : `Copiar link direto para ${activeEntry.name}`"
									@click="copyDeepLink(activeEntry.slug)"
								>
									{{
										isCopied(activeEntry.slug, "link")
											? (isEn ? "Link copied" : "Link copiado")
											: `#${activeEntry.slug}`
									}}
								</button>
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
								<span>{{ isEn ? "Permission" : "Permissão" }}</span>
								<code>{{ activeEntry.permission }}</code>
							</div>

							<div class="ar-signature">
								<div class="ar-signature-bar">
									<span>{{ isEn ? "Signature" : "Assinatura" }}</span>
									<button
										type="button"
										class="ar-copy"
										:class="{ 'is-copied': isCopied(activeEntry.slug, 'signature') }"
										@click="
											copyText(activeEntry.signature, activeEntry.slug, 'signature')
										"
									>
										{{
											isCopied(activeEntry.slug, "signature")
												? (isEn ? "Copied" : "Copiado")
												: (isEn ? "Copy" : "Copiar")
										}}
									</button>
								</div>
								<pre><code v-html="signatureHtml" /></pre>
							</div>
						</header>

						<div class="ar-section">
							<h3>{{ isEn ? "Behavior" : "Comportamento" }}</h3>
							<p>{{ activeEntry.behavior }}</p>
						</div>

						<div class="ar-section">
							<h3>{{ isEn ? "Parameters" : "Parâmetros" }}</h3>
							<div v-if="activeEntry.params.length" class="ar-table-wrap">
								<table class="ar-table">
									<thead>
										<tr>
											<th>{{ isEn ? "Parameter" : "Parâmetro" }}</th>
											<th>{{ isEn ? "Type" : "Tipo" }}</th>
											<th>{{ isEn ? "Required" : "Obrigatório" }}</th>
											<th>{{ isEn ? "Description" : "Descrição" }}</th>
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
													{{ field.required ? (isEn ? "Yes" : "Sim") : (isEn ? "No" : "Não") }}
												</span>
											</td>
											<td>{{ field.description }}</td>
										</tr>
									</tbody>
								</table>
							</div>
							<p v-else class="ar-muted">{{ isEn ? "This API takes no parameters." : "Esta API não recebe parâmetros." }}</p>
						</div>

						<div class="ar-section">
							<h3>{{ isEn ? "Returns" : "Retorno" }}</h3>
							<div v-if="activeEntry.returns.length" class="ar-table-wrap">
								<table class="ar-table">
									<thead>
										<tr>
											<th>{{ isEn ? "Name" : "Nome" }}</th>
											<th>{{ isEn ? "Type" : "Tipo" }}</th>
											<th>{{ isEn ? "Description" : "Descrição" }}</th>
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
							<p v-else class="ar-muted">{{ isEn ? "No return value documented." : "Sem retorno documentado." }}</p>
						</div>

						<div class="ar-section">
							<div class="ar-code-card">
								<div class="ar-code-bar">
									<div class="ar-code-meta">
										<span
											class="ar-rt-dot"
											:class="activeEntry.runtime === 'lua' ? 'is-lua' : 'is-js'"
											aria-hidden="true"
										/>
										<span>{{ isEn ? "Example" : "Exemplo" }}</span>
										<em>{{ exampleLanguage }}</em>
										<em>{{ exampleLines.length }} {{ isEn ? "lines" : "linhas" }}</em>
									</div>
									<button
										type="button"
										class="ar-copy"
										:class="{ 'is-copied': isCopied(activeEntry.slug, 'example') }"
										@click="copyText(activeEntry.example, activeEntry.slug, 'example')"
									>
										{{
											isCopied(activeEntry.slug, "example")
												? (isEn ? "Copied" : "Copiado")
												: (isEn ? "Copy example" : "Copiar exemplo")
										}}
									</button>
								</div>
								<div
									class="ar-code"
									role="region"
									:aria-label="`${isEn ? 'Example for' : 'Exemplo de'} ${activeEntry.name}`"
								>
									<div
										v-for="(line, index) in exampleLines"
										:key="index"
										class="ar-code-line"
										:class="{ 'is-pinned': pinnedLines.has(index) }"
									>
										<button
											type="button"
											class="ar-line-number"
											:title="isEn ? 'Highlight line' : 'Destacar linha'"
											@click="togglePinLine(index)"
										>
											{{ index + 1 }}
										</button>
										<span class="ar-line-text" v-html="line" />
									</div>
								</div>
							</div>
						</div>

						<div class="ar-section ar-notes-grid">
							<div class="ar-note-card">
								<h3>{{ isEn ? "Practical usage" : "Uso prático" }}</h3>
								<p>{{ activeEntry.usage }}</p>
							</div>
							<div class="ar-note-card">
								<h3>{{ isEn ? "Integration" : "Integração" }}</h3>
								<p>{{ activeEntry.integration }}</p>
							</div>
						</div>

						<div v-if="activeEntry.notes" class="ar-section">
							<h3>{{ isEn ? "Notes" : "Observações" }}</h3>
							<p>{{ activeEntry.notes }}</p>
						</div>
					</section>

					<div v-else key="empty" class="ar-empty-detail">
						<h2>{{ isEn ? "No API found" : "Nenhuma API encontrada" }}</h2>
						<p>
							{{ isEn ? "Try another query or clear runtime, module, and category filters." : "Tente outro termo ou remova os filtros de runtime, módulo e categoria." }}
						</p>
						<button type="button" class="ar-clear" @click="clearFilters">
							{{ isEn ? "Clear filters" : "Limpar filtros" }}
						</button>
					</div>
				</Transition>
			</div>
		</div>
	</div>
</template>

<style scoped>
.ar-shell {
	margin: 28px 0 40px;
	display: flex;
	flex-direction: column;
	gap: 20px;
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

/* CONNECTED 2-ROW COMMAND HEADER */
.ar-header {
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding: 16px;
	border-radius: 16px;
	background: var(--w-surface);
}

.ar-search {
	position: relative;
	display: flex;
	align-items: center;
	width: 100%;
	height: 46px;
	border-radius: 11px;
	background: #0a0a0d;
	transition: background-color 150ms ease, box-shadow 160ms ease;
}

.ar-search:focus-within {
	background: #0c0c10;
	box-shadow: 0 0 0 2px rgba(244, 244, 245, 0.14);
}

.ar-search-icon {
	position: absolute;
	left: 14px;
	width: 16px;
	height: 16px;
	fill: none;
	stroke: #71717a;
	stroke-width: 1.75;
	stroke-linecap: round;
	stroke-linejoin: round;
	pointer-events: none;
}

.ar-search input {
	width: 100%;
	height: 100%;
	padding: 0 132px 0 42px;
	border: 0;
	background: transparent;
	color: var(--w-ink);
	font-size: 13.5px;
	outline: none;
}

.ar-search input::placeholder {
	color: #5f5f69;
}

.ar-search-right {
	position: absolute;
	right: 10px;
	display: inline-flex;
	align-items: center;
	gap: 8px;
}

.ar-search-clear {
	display: inline-grid;
	place-items: center;
	width: 24px;
	height: 24px;
	border: 0;
	border-radius: 6px;
	background: var(--w-surface-hover);
	color: var(--w-ink-muted);
	cursor: pointer;
	transition: background-color 140ms ease, color 140ms ease;
}

.ar-search-clear:hover {
	background: var(--w-surface-active);
	color: var(--w-ink);
}

.ar-search-clear svg {
	width: 13px;
	height: 13px;
	fill: none;
	stroke: currentColor;
	stroke-width: 1.8;
	stroke-linecap: round;
}

.ar-kbd {
	display: inline-grid;
	place-items: center;
	min-width: 22px;
	height: 22px;
	padding: 0 6px;
	border-radius: 6px;
	background: var(--w-surface);
	font-family: var(--w-font-mono);
	font-size: 11px;
	color: var(--w-ink-subtle);
}

.ar-count-pill {
	padding: 4px 10px;
	border-radius: 999px;
	background: var(--w-surface);
	font-family: var(--w-font-mono);
	font-size: 11px;
	color: var(--w-ink-muted);
	font-variant-numeric: tabular-nums;
	white-space: nowrap;
}

.ar-controls-row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
}

.ar-runtimes {
	display: inline-flex;
	gap: 3px;
	padding: 3px;
	border-radius: 10px;
	background: #0a0a0d;
}

.ar-runtime-btn {
	display: inline-flex;
	align-items: center;
	gap: 7px;
	height: 34px;
	padding: 0 12px;
	border: 0;
	border-radius: 8px;
	background: transparent;
	color: #8f8f9a;
	font-family: var(--w-font-display);
	font-size: 12.5px;
	font-weight: 500;
	white-space: nowrap;
	cursor: pointer;
	transition: background-color 150ms ease, color 150ms ease;
}

.ar-runtime-btn em {
	font-style: normal;
	font-family: var(--w-font-mono);
	font-size: 10.5px;
	color: #5f5f69;
	font-variant-numeric: tabular-nums;
}

.ar-runtime-btn:hover {
	color: var(--w-ink);
}

.ar-runtime-btn.is-active {
	background: var(--w-surface-active);
	color: var(--w-ink);
}

.ar-runtime-btn.is-active em {
	color: #a1a1aa;
}

.ar-rt-dot {
	width: 7px;
	height: 7px;
	border-radius: 999px;
	flex-shrink: 0;
}

.ar-rt-dot.is-lua {
	background: #7dd3fc;
}

.ar-rt-dot.is-js {
	background: #fbbf24;
}

.ar-filters {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
}

.ar-dropdown {
	position: relative;
}

.ar-dd-trigger {
	display: inline-flex;
	align-items: center;
	gap: 8px;
	height: 40px;
	min-width: 174px;
	padding: 0 12px;
	border: 0;
	border-radius: 10px;
	background: #0a0a0d;
	color: var(--w-ink);
	font-size: 12.5px;
	cursor: pointer;
	transition: background-color 140ms ease, box-shadow 140ms ease;
}

.ar-dd-trigger:hover {
	background: #14141a;
}

.ar-dropdown.is-open .ar-dd-trigger {
	background: #14141a;
	box-shadow: 0 0 0 2px rgba(244, 244, 245, 0.14);
}

.ar-select-prefix {
	font-family: var(--w-font-display);
	font-size: 11px;
	font-weight: 500;
	color: var(--w-ink-subtle);
	flex-shrink: 0;
}

.ar-dd-value {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	text-align: left;
	font-weight: 500;
	color: var(--w-ink);
}

.ar-dd-value.is-mono,
.ar-dd-opt-label.is-mono {
	font-family: var(--w-font-mono);
	font-size: 12px;
}

.ar-chevron {
	width: 14px;
	height: 14px;
	flex-shrink: 0;
	fill: none;
	stroke: var(--w-ink-subtle);
	stroke-width: 1.75;
	stroke-linecap: round;
	stroke-linejoin: round;
	transition: transform 180ms ease, stroke 140ms ease;
}

.ar-dropdown.is-open .ar-chevron {
	transform: rotate(180deg);
	stroke: var(--w-ink);
}

.ar-dd-menu {
	position: absolute;
	top: calc(100% + 8px);
	right: 0;
	z-index: 50;
	min-width: 248px;
	max-height: 320px;
	overflow-y: auto;
	padding: 8px 6px;
	border-radius: 13px;
	background: #121217;
	box-shadow: 0 24px 60px -12px rgba(0, 0, 0, 0.92), 0 8px 20px -6px rgba(0, 0, 0, 0.65);
	display: flex;
	flex-direction: column;
	gap: 3px;
	scrollbar-gutter: stable;
}

.ar-dd-menu::-webkit-scrollbar-track {
	background: transparent;
	margin: 10px 0;
}

.ar-dd-option {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	width: 100%;
	padding: 8px 10px;
	border: 0;
	border-radius: 8px;
	background: transparent;
	color: #c4c4cc;
	font-size: 12.5px;
	text-align: left;
	cursor: pointer;
	transition: background-color 120ms ease, color 120ms ease;
}

.ar-dd-option:hover {
	background: rgba(255, 255, 255, 0.05);
	color: var(--w-ink);
}

.ar-dd-option.is-selected {
	background: var(--w-surface-active);
	color: var(--w-ink);
	font-weight: 500;
}

.ar-dd-opt-label {
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.ar-dd-opt-right {
	display: inline-flex;
	align-items: center;
	gap: 7px;
	flex-shrink: 0;
}

.ar-dd-opt-right em {
	font-style: normal;
	font-family: var(--w-font-mono);
	font-size: 10.5px;
	color: #63636e;
	font-variant-numeric: tabular-nums;
}

.ar-dd-option.is-selected .ar-dd-opt-right em {
	color: #a1a1aa;
}

.ar-dd-opt-right svg {
	width: 13px;
	height: 13px;
	fill: none;
	stroke: var(--w-ink);
	stroke-width: 2;
	stroke-linecap: round;
	stroke-linejoin: round;
}

.ar-menu-enter-active,
.ar-menu-leave-active {
	transition: opacity 150ms ease, transform 170ms cubic-bezier(0.22, 1, 0.36, 1);
	transform-origin: top right;
}

.ar-menu-enter-from,
.ar-menu-leave-to {
	opacity: 0;
	transform: translateY(-6px) scale(0.97);
}

.ar-clear {
	height: 40px;
	padding: 0 14px;
	border: 0;
	border-radius: 10px;
	background: var(--w-surface-hover);
	color: var(--w-ink);
	font-family: var(--w-font-display);
	font-size: 12px;
	font-weight: 500;
	cursor: pointer;
	transition: background-color 140ms ease, transform 140ms ease;
}

.ar-clear:hover {
	background: var(--w-surface-active);
	transform: translateY(-1px);
}

/* CONNECTED 2-COLUMN WORKSPACE WITH GENEROUS BREATHING ROOM */
.ar-layout {
	display: grid;
	grid-template-columns: 320px minmax(0, 1fr);
	gap: 22px;
	align-items: start;
}

.ar-sidebar {
	position: sticky;
	top: 84px;
	display: flex;
	flex-direction: column;
	max-height: calc(100vh - 112px);
	padding: 12px 6px 12px 12px;
	border-radius: 16px;
	background: #0e0e12;
	overflow: hidden;
}

.ar-list {
	overflow-y: auto;
	padding: 0 8px 0 0;
}

.ar-list::-webkit-scrollbar-track {
	background: transparent;
	margin: 6px 0;
}

.ar-group + .ar-group {
	margin-top: 14px;
	padding-top: 10px;
}

.ar-group-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 6px 10px 8px;
}

.ar-group-module {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-family: var(--w-font-mono);
	font-size: 11.5px;
	font-weight: 600;
	color: #a1a1aa;
}

.ar-group-runtime {
	flex: 0 0 auto;
	font-family: var(--w-font-display);
	font-size: 10px;
	font-weight: 600;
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
	gap: 3px;
	width: 100%;
	padding: 9px 12px;
	border: 0;
	border-radius: 10px;
	background: transparent;
	text-align: left;
	cursor: pointer;
	transition: background-color 140ms ease, transform 140ms ease;
}

.ar-item + .ar-item {
	margin-top: 2px;
}

.ar-item:hover {
	background: rgba(255, 255, 255, 0.04);
	transform: translateX(2px);
}

.ar-item.is-active {
	background: var(--w-surface-active);
}

.ar-item-name {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-family: var(--w-font-mono);
	font-size: 12px;
	color: #d4d4d8;
}

.ar-item.is-active .ar-item-name {
	color: var(--w-ink);
	font-weight: 500;
}

.ar-item-title {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: 11.5px;
	color: #71717a;
}

.ar-empty-list {
	padding: 32px 18px;
	text-align: center;
	font-size: 13px;
	color: #71717a;
}

/* DETAIL PANE */
.ar-detail-slot {
	min-width: 0;
	scroll-margin-top: 96px;
}

.ar-detail {
	min-width: 0;
	border-radius: 16px;
	background: var(--w-surface);
	overflow: hidden;
}

.ar-detail-head {
	padding: 28px 32px 26px;
}

.ar-badges {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
	margin-bottom: 14px;
}

.ar-badge {
	display: inline-flex;
	align-items: center;
	height: 24px;
	padding: 0 10px;
	border-radius: 7px;
	background: var(--w-surface-hover);
	font-family: var(--w-font-display);
	font-size: 11px;
	font-weight: 600;
	color: #a1a1aa;
}

.ar-badge-runtime[data-runtime="lua"] {
	background: rgba(56, 189, 248, 0.12);
	color: #7dd3fc;
}

.ar-badge-runtime[data-runtime="quickjs"] {
	background: rgba(251, 191, 36, 0.12);
	color: #fbbf24;
}

.ar-category {
	font-size: 12px;
	color: #71717a;
}

.ar-detail-head h2 {
	margin: 0;
	padding: 0;
	border: 0;
	font-family: var(--w-font-display);
	font-size: 24px;
	font-weight: 600;
	line-height: 1.25;
	letter-spacing: -0.025em;
	color: var(--w-ink);
}

.ar-name-row {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px 12px;
	margin-top: 10px;
}

.ar-name {
	padding: 3px 9px;
	border-radius: 7px;
	background: #18181f;
	font-family: var(--w-font-mono);
	font-size: 12.5px;
	color: var(--w-ink);
}

.ar-anchor {
	border: 0;
	padding: 2px 6px;
	border-radius: 6px;
	background: transparent;
	font-family: var(--w-font-mono);
	font-size: 11.5px;
	color: #63636e;
	cursor: pointer;
	transition: color 140ms ease, background-color 140ms ease;
}

.ar-anchor:hover {
	color: var(--w-ink);
	background: var(--w-surface-hover);
}

.ar-aliases {
	margin: 12px 0 0;
	font-size: 12px;
	color: #8a8a94;
}

.ar-alias {
	margin-left: 5px;
	padding: 2px 7px;
	border-radius: 5px;
	background: #18181f;
	font-family: var(--w-font-mono);
	font-size: 11px;
	color: #c4c4cc;
}

.ar-summary {
	margin: 14px 0 0;
	font-size: 14.5px;
	line-height: 1.65;
	color: #d4d4d8;
}

.ar-permission {
	display: inline-flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 8px;
	margin-top: 16px;
	padding: 6px 12px;
	border-radius: 9px;
	background: #0b0b0e;
	font-size: 12px;
	color: #8a8a94;
}

.ar-permission code {
	background: transparent !important;
	padding: 0 !important;
	font-family: var(--w-font-mono);
	font-size: 12px;
	color: #fbbf24;
}

.ar-signature {
	margin-top: 18px;
	border-radius: 12px;
	background: #0b0b0e;
	overflow: hidden;
}

.ar-signature-bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	padding: 9px 14px;
	background: #14141a;
	font-family: var(--w-font-display);
	font-size: 11.5px;
	font-weight: 500;
	color: #8a8a94;
}

.ar-signature pre {
	margin: 0;
	padding: 15px 18px;
	overflow-x: auto;
	background: transparent;
	font-family: var(--w-font-mono);
	font-size: 13px;
	line-height: 1.6;
	color: #e4e4e7;
}

.ar-signature code {
	font: inherit;
	background: transparent;
	color: inherit;
}

.ar-copy {
	padding: 5px 12px;
	border: 0;
	border-radius: 7px;
	background: #1d1d24;
	color: #e4e4e7;
	font-family: var(--w-font-display);
	font-size: 11.5px;
	font-weight: 500;
	cursor: pointer;
	transition: background-color 140ms ease, color 140ms ease;
}

.ar-copy:hover {
	background: #272731;
}

.ar-copy.is-copied {
	background: rgba(52, 211, 153, 0.16);
	color: #6ee7b7;
}

.ar-section {
	padding: 20px 32px;
}

.ar-section:last-child {
	padding-bottom: 30px;
}

.ar-section h3 {
	margin: 0 0 12px;
	padding: 0;
	border: 0;
	font-family: var(--w-font-display);
	font-size: 13.5px;
	font-weight: 600;
	color: var(--w-ink);
}

.ar-section p {
	margin: 0;
	font-size: 14px;
	line-height: 1.72;
	color: #c4c4cc;
}

.ar-section p.ar-muted {
	font-size: 13px;
	color: #71717a;
}

.ar-table-wrap {
	width: 100%;
	overflow-x: auto;
	border-radius: 12px;
	background: #0c0c10;
	-webkit-overflow-scrolling: touch;
}

.vp-doc .ar-table-wrap .ar-table,
.ar-table-wrap .ar-table {
	display: table !important;
	width: 100% !important;
	min-width: 100%;
	margin: 0 !important;
	border-radius: 0 !important;
	overflow: visible !important;
	border-collapse: collapse;
	table-layout: auto;
	font-size: 13px;
}

.vp-doc .ar-table th,
.ar-table th {
	padding: 11px 16px;
	background: #14141a;
	border: 0 !important;
	border-bottom: 1px solid rgba(255, 255, 255, 0.045) !important;
	font-family: var(--w-font-display);
	font-size: 11.5px;
	font-weight: 500;
	text-align: left;
	white-space: nowrap;
	color: #8a8a94;
}

.vp-doc .ar-table td,
.ar-table td {
	padding: 12px 16px;
	border: 0 !important;
	border-bottom: 1px solid rgba(255, 255, 255, 0.035) !important;
	line-height: 1.55;
	vertical-align: top;
	color: #c4c4cc;
}

.vp-doc .ar-table th:first-child,
.vp-doc .ar-table td:first-child,
.ar-table th:first-child,
.ar-table td:first-child {
	width: 1%;
	white-space: nowrap;
}

.vp-doc .ar-table th:nth-child(2),
.vp-doc .ar-table td:nth-child(2),
.ar-table th:nth-child(2),
.ar-table td:nth-child(2) {
	width: auto;
	max-width: 260px;
	white-space: normal;
}

.vp-doc .ar-table th:nth-child(3):not(:last-child),
.vp-doc .ar-table td:nth-child(3):not(:last-child),
.ar-table th:nth-child(3):not(:last-child),
.ar-table td:nth-child(3):not(:last-child) {
	width: 1%;
	white-space: nowrap;
}

.vp-doc .ar-table th:last-child,
.vp-doc .ar-table td:last-child,
.ar-table th:last-child,
.ar-table td:last-child {
	width: auto;
	min-width: 220px;
}

.vp-doc .ar-table tr:last-child td,
.ar-table tr:last-child td {
	border-bottom: 0 !important;
}

.ar-table code {
	font-family: var(--w-font-mono);
	font-size: 12px;
	color: #e4e4e7;
	white-space: nowrap;
}

.ar-table code.ar-type {
	display: inline-block;
	color: #7dd3fc;
	white-space: normal;
	word-break: normal;
	overflow-wrap: break-word;
}

.ar-required {
	display: inline-flex;
	align-items: center;
	height: 21px;
	padding: 0 8px;
	border-radius: 6px;
	background: #18181f;
	font-size: 11px;
	color: #8f8f9a;
}

.ar-required.is-required {
	background: rgba(251, 191, 36, 0.12);
	color: #fbbf24;
}

/* CONNECTED CODE EXAMPLE CARD */
.ar-code-card {
	border-radius: 13px;
	background: #0b0b0e;
	overflow: hidden;
}

.ar-code-bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	padding: 9px 14px;
	background: #14141a;
}

.ar-code-meta {
	display: inline-flex;
	align-items: center;
	gap: 8px;
	font-family: var(--w-font-display);
	font-size: 12px;
	font-weight: 600;
	color: var(--w-ink);
}

.ar-code-meta em {
	font-style: normal;
	font-family: var(--w-font-mono);
	font-size: 11px;
	font-weight: 400;
	color: var(--w-ink-subtle);
}

.ar-code {
	overflow-x: auto;
	padding: 14px 0;
	font-family: var(--w-font-mono);
	font-size: 12.5px;
	line-height: 1.65;
}

.ar-code-line {
	display: flex;
	min-width: max-content;
	padding-right: 18px;
	transition: background-color 120ms ease;
}

.ar-code-line:hover {
	background: rgba(255, 255, 255, 0.025);
}

.ar-code-line.is-pinned {
	background: rgba(244, 244, 245, 0.075);
}

.ar-line-number {
	flex: 0 0 48px;
	padding: 0 14px 0 0;
	border: 0;
	background: transparent;
	text-align: right;
	font: inherit;
	color: #4b4b55;
	font-variant-numeric: tabular-nums;
	user-select: none;
	cursor: pointer;
	transition: color 120ms ease;
}

.ar-line-number:hover,
.ar-code-line.is-pinned .ar-line-number {
	color: var(--w-ink);
}

.ar-line-text {
	white-space: pre;
	color: #d4d4d8;
}

.ar-notes-grid {
	display: grid;
	grid-template-columns: repeat(2, minmax(0, 1fr));
	gap: 14px;
}

.ar-note-card {
	padding: 18px 20px;
	border-radius: 12px;
	background: #0c0c10;
}

.ar-empty-detail {
	padding: 56px 24px;
	border-radius: 16px;
	background: var(--w-surface);
	text-align: center;
}

.ar-empty-detail h2 {
	margin: 0 0 8px;
	padding: 0;
	border: 0;
	font-family: var(--w-font-display);
	font-size: 18px;
	color: var(--w-ink);
}

.ar-empty-detail p {
	margin: 0 auto 16px;
	max-width: 380px;
	font-size: 13.5px;
	color: #8a8a94;
}

@media (max-width: 1080px) {
	.ar-layout {
		grid-template-columns: 1fr;
		gap: 16px;
	}

	.ar-sidebar {
		position: static;
		max-height: 280px;
	}
}

@media (max-width: 720px) {
	.ar-header {
		padding: 12px;
	}

	.ar-search input {
		padding-right: 104px;
		font-size: 13px;
	}

	.ar-kbd {
		display: none;
	}

	.ar-controls-row {
		flex-direction: column;
		align-items: stretch;
	}

	.ar-runtimes {
		width: 100%;
		display: grid;
		grid-template-columns: repeat(3, 1fr);
	}

	.ar-runtime-btn {
		justify-content: center;
		padding: 0 6px;
		font-size: 11.5px;
	}

	.ar-filters {
		display: grid;
		grid-template-columns: 1fr 1fr;
	}

	.ar-dropdown,
	.ar-dd-trigger {
		width: 100%;
		min-width: 0;
	}

	.ar-dd-menu {
		left: 0;
		right: auto;
		min-width: 100%;
	}

	.ar-clear {
		grid-column: 1 / -1;
	}

	.ar-detail-head,
	.ar-section {
		padding-left: 18px;
		padding-right: 18px;
	}

	.ar-notes-grid {
		grid-template-columns: 1fr;
	}
}
</style>
