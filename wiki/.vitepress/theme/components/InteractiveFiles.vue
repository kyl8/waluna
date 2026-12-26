<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import {
	exampleTrees,
	type FileNode,
} from "../data/examples";
import { highlightCodeLines } from "./highlight";

const props = defineProps<{ variant: "plugin" | "source" }>();

const dataset = computed(() => exampleTrees[props.variant]);

function collectFolders(nodes: FileNode[], acc: string[] = []) {
	for (const node of nodes) {
		if (node.type === "folder") {
			acc.push(node.id);
			if (node.children) collectFolders(node.children, acc);
		}
	}
	return acc;
}

function findFile(nodes: FileNode[], id: string): FileNode | null {
	for (const node of nodes) {
		if (node.type === "file" && node.id === id) return node;
		if (node.children) {
			const found = findFile(node.children, id);
			if (found) return found;
		}
	}
	return null;
}

function buildRows(
	nodes: FileNode[],
	expanded: Set<string>,
	depth = 0,
	acc: Array<{ node: FileNode; depth: number }> = [],
) {
	for (const node of nodes) {
		acc.push({ node, depth });
		if (node.type === "folder" && expanded.has(node.id) && node.children) {
			buildRows(node.children, expanded, depth + 1, acc);
		}
	}
	return acc;
}

const expanded = ref<Set<string>>(
	new Set(collectFolders(exampleTrees[props.variant].tree)),
);
const selectedId = ref(exampleTrees[props.variant].defaultFileId);
const copied = ref(false);
let copyTimer: number | undefined;

const visibleRows = computed(() =>
	buildRows(dataset.value.tree, expanded.value),
);

const selectedFile = computed(
	() =>
		findFile(dataset.value.tree, selectedId.value) ??
		findFile(dataset.value.tree, dataset.value.defaultFileId) ??
		dataset.value.tree[0],
);

const langLabel = computed(() => {
	const lang = selectedFile.value.lang;
	if (lang === "javascript") return "JavaScript";
	if (lang === "lua") return "Lua";
	return "JSON";
});

const highlightedLines = computed(() =>
	highlightCodeLines(selectedFile.value.code ?? "", selectedFile.value.lang ?? "json"),
);

function toggleFolder(node: FileNode) {
	const next = new Set(expanded.value);
	if (next.has(node.id)) next.delete(node.id);
	else next.add(node.id);
	expanded.value = next;
}

function selectFile(node: FileNode) {
	selectedId.value = node.id;
	copied.value = false;
}

async function copyFile() {
	const code = selectedFile.value.code ?? "";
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

onBeforeUnmount(() => {
	window.clearTimeout(copyTimer);
});
</script>

<template>
	<div class="files-shell">
		<div class="files-bar">
			<div class="files-root">
				<svg viewBox="0 0 16 16" aria-hidden="true">
					<path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h3L8 4.5h4.5A1.5 1.5 0 0 1 14 6v5.5A1.5 1.5 0 0 1 12.5 13h-9A1.5 1.5 0 0 1 2 11.5z" />
				</svg>
				<span>{{ dataset.rootLabel }}</span>
			</div>
			<span class="files-hint">Abra as pastas e clique em um arquivo</span>
		</div>

		<div class="files-body">
			<div class="files-tree" role="tree" aria-label="Arquivos do exemplo">
				<button
					v-for="row in visibleRows"
					:key="row.node.id"
					type="button"
					class="files-row"
					:class="{
						'is-folder': row.node.type === 'folder',
						'is-selected':
							row.node.type === 'file' && row.node.id === selectedFile.id,
					}"
					:style="{ paddingLeft: `${14 + row.depth * 18}px` }"
					role="treeitem"
					:aria-expanded="
						row.node.type === 'folder'
							? expanded.has(row.node.id)
							: undefined
					"
					:aria-selected="
						row.node.type === 'file' && row.node.id === selectedFile.id
					"
					@click="
						row.node.type === 'folder'
							? toggleFolder(row.node)
							: selectFile(row.node)
					"
				>
					<svg
						v-if="row.node.type === 'folder'"
						class="files-chevron"
						:class="{ 'is-open': expanded.has(row.node.id) }"
						viewBox="0 0 16 16"
						aria-hidden="true"
					>
						<path d="M6 3.5 10.5 8 6 12.5" />
					</svg>
					<span v-else class="files-chevron-spacer" aria-hidden="true" />

					<svg
						v-if="row.node.type === 'folder'"
						class="files-icon"
						viewBox="0 0 16 16"
						aria-hidden="true"
					>
						<path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h3L8 4.5h4.5A1.5 1.5 0 0 1 14 6v5.5A1.5 1.5 0 0 1 12.5 13h-9A1.5 1.5 0 0 1 2 11.5z" />
					</svg>
					<svg v-else class="files-icon" viewBox="0 0 16 16" aria-hidden="true">
						<path d="M4 2.5h5l3 3v8H4z" />
						<path d="M9 2.5v3h3" />
					</svg>

					<span class="files-name">{{ row.node.name }}</span>
				</button>
			</div>

			<div class="files-preview">
				<div class="files-preview-head">
					<div class="files-path">
						<span class="files-path-root">{{ dataset.rootLabel }}/</span>
						<span>{{ selectedFile.path }}</span>
					</div>
					<div class="files-actions">
						<span class="files-lang">{{ langLabel }}</span>
						<button type="button" class="files-copy" @click="copyFile">
							{{ copied ? "Copiado" : "Copiar" }}
						</button>
					</div>
				</div>

				<Transition name="w-panel" mode="out-in">
					<div
						:key="selectedFile.id"
						class="files-code"
						role="region"
						:aria-label="`Conteúdo de ${selectedFile.name}`"
					>
						<div
							v-for="(line, index) in highlightedLines"
							:key="index"
							class="files-line"
						>
							<span class="files-line-number" aria-hidden="true">{{ index + 1 }}</span>
							<span class="files-line-text" v-html="line" />
						</div>
					</div>
				</Transition>
			</div>
		</div>
	</div>
</template>

<style scoped>
.files-shell {
	margin: 22px 0 28px;
	border: 0;
	border-radius: 14px;
	background: #101014;
	overflow: hidden;
}

.files-bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 16px;
	padding: 11px 16px;
	border-bottom: 0;
	background: #141419;
}

.files-root {
	display: inline-flex;
	align-items: center;
	gap: 8px;
	font-family: var(--vp-font-family-mono);
	font-size: 12px;
	color: var(--vp-c-text-1);
}

.files-root svg {
	width: 15px;
	height: 15px;
	fill: none;
	stroke: #a1a1aa;
	stroke-width: 1.4;
	stroke-linecap: round;
	stroke-linejoin: round;
}

.files-hint {
	font-size: 12px;
	color: var(--vp-c-text-3);
}

.files-body {
	display: grid;
	grid-template-columns: 250px minmax(0, 1fr);
	min-height: 380px;
}

.files-tree {
	padding: 10px 8px;
	border-right: 0;
	background: #0e0e12;
}

.files-row {
	display: flex;
	align-items: center;
	gap: 6px;
	width: 100%;
	min-height: 32px;
	padding-right: 10px;
	border: 0;
	border-radius: 7px;
	background: transparent;
	color: #c4c4cc;
	font-family: var(--vp-font-family-mono);
	font-size: 12.5px;
	line-height: 1.2;
	text-align: left;
	cursor: pointer;
	transition:
		background-color 140ms ease,
		color 140ms ease;
}

.files-row:hover {
	background: rgba(255, 255, 255, 0.045);
	color: #f4f4f5;
}

.files-row:focus-visible {
	outline: 2px solid #a1a1aa;
	outline-offset: -2px;
}

.files-row.is-folder {
	color: #d4d4d8;
}

.files-row.is-selected {
	background: rgba(255, 255, 255, 0.09);
	color: #fafafa;
}

.files-chevron,
.files-chevron-spacer {
	flex: 0 0 12px;
	width: 12px;
	height: 12px;
}

.files-chevron {
	fill: none;
	stroke: #71717a;
	stroke-width: 1.6;
	stroke-linecap: round;
	stroke-linejoin: round;
	transition: transform 160ms ease;
}

.files-chevron.is-open {
	transform: rotate(90deg);
}

.files-icon {
	flex: 0 0 15px;
	width: 15px;
	height: 15px;
	fill: none;
	stroke: #8f8f9a;
	stroke-width: 1.35;
	stroke-linecap: round;
	stroke-linejoin: round;
}

.files-row.is-selected .files-icon {
	stroke: #e4e4e7;
}

.files-name {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.files-preview {
	min-width: 0;
	background: #0b0b0e;
}

.files-preview-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 14px;
	padding: 11px 14px;
	border-bottom: 0;
	background: #111116;
}

.files-path {
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-family: var(--vp-font-family-mono);
	font-size: 12px;
	color: #e4e4e7;
}

.files-path-root {
	color: #71717a;
}

.files-actions {
	display: inline-flex;
	align-items: center;
	gap: 10px;
	flex: 0 0 auto;
}

.files-lang {
	padding: 3px 8px;
	border: 0;
	border-radius: 6px;
	background: var(--w-surface-hover);
	font-family: var(--vp-font-family-mono);
	font-size: 10.5px;
	letter-spacing: 0.02em;
	color: #a1a1aa;
}

.files-copy {
	min-width: 66px;
	padding: 5px 11px;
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

.files-copy:hover {
	background: var(--w-surface-active);
}

.files-copy:focus-visible {
	outline: 2px solid #a1a1aa;
	outline-offset: 2px;
}

.files-code {
	max-height: 520px;
	overflow: auto;
	padding: 13px 0;
	font-family: var(--vp-font-family-mono);
	font-size: 12.5px;
	line-height: 1.62;
	tab-size: 2;
}

.files-line {
	display: flex;
	min-width: max-content;
	padding-right: 18px;
}

.files-line-number {
	flex: 0 0 48px;
	padding-right: 14px;
	text-align: right;
	color: #4b4b55;
	user-select: none;
	font-variant-numeric: tabular-nums;
}

.files-line-text {
	white-space: pre;
	color: #d4d4d8;
}

@media (max-width: 760px) {
	.files-bar {
		align-items: flex-start;
		flex-direction: column;
		gap: 4px;
	}

	.files-body {
		grid-template-columns: 1fr;
	}

	.files-tree {
		border-right: 0;
		border-bottom: 1px solid var(--vp-c-divider);
	}

	.files-code {
		max-height: 430px;
		font-size: 12px;
	}
}
</style>
