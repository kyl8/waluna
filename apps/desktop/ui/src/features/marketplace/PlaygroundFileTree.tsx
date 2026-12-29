import {
	Braces,
	ChevronRight,
	FileCode2,
	FileText,
	Folder,
	FolderOpen,
	Loader2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { ExtensionFileEntry } from "@/server/plugins";
import type { EditorLang } from "./CodeEditor";

export function detectLangFromFileName(name: string): EditorLang {
	const clean = name.toLowerCase().replace(/\.tmp$/i, "");
	if (clean.endsWith(".lua") || clean.endsWith(".luau")) return "lua";
	if (clean.endsWith(".json")) return "json";
	if (
		clean.endsWith(".js") ||
		clean.endsWith(".mjs") ||
		clean.endsWith(".cjs") ||
		clean.endsWith(".ts")
	) {
		return "js";
	}
	return "text";
}

export function FileTypeIcon({
	fileName,
	fallbackLang,
}: {
	fileName: string;
	fallbackLang?: EditorLang;
}) {
	const clean = fileName.toLowerCase().replace(/\.tmp$/i, "");
	const lang =
		clean.includes(".") || !fallbackLang
			? detectLangFromFileName(clean)
			: fallbackLang;

	if (lang === "js") {
		return (
			<svg
				viewBox="0 0 24 24"
				className="block size-3.5 shrink-0"
				aria-hidden="true"
			>
				<rect width="24" height="24" rx="3.5" fill="#F7DF1E" />
				<path
					d="M6.4 18.2l1.65-1c.32.56.61 1.04 1.31 1.04.67 0 1.09-.26 1.09-1.27V10.1h2.04v6.9c0 2.09-1.23 3.04-3.02 3.04-1.62 0-2.55-.84-3.07-1.84zm7.4-.22l1.65-.96c.43.71 1 1.24 2.01 1.24.84 0 1.38-.42 1.38-1.01 0-.7-.56-.95-1.49-1.36l-.51-.22c-1.48-.63-2.46-1.42-2.46-3.09 0-1.54 1.17-2.71 3-2.71 1.3 0 2.24.45 2.91 1.64l-1.59 1.02c-.35-.63-.73-.88-1.32-.88-.6 0-.98.38-.98.88 0 .61.38.86 1.25 1.24l.51.22c1.75.75 2.74 1.51 2.74 3.23 0 1.85-1.45 2.86-3.4 2.86-1.91 0-3.14-.91-3.74-2.1z"
					fill="#1A1A1A"
				/>
			</svg>
		);
	}
	if (lang === "lua") {
		return (
			<svg
				viewBox="0 0 24 24"
				className="block size-3.5 shrink-0"
				aria-hidden="true"
			>
				<circle
					cx="11.5"
					cy="12.5"
					r="10.2"
					fill="none"
					stroke="#8992B5"
					strokeWidth="1.2"
					strokeDasharray="2.2 2"
					opacity="0.6"
				/>
				<circle cx="11.5" cy="12.5" r="7.8" fill="#2C43A8" />
				<circle cx="14.4" cy="9.6" r="2.2" fill="#F8F8F2" />
				<circle cx="19.6" cy="4.4" r="2.3" fill="#4B6BFF" />
			</svg>
		);
	}
	if (lang === "json") {
		return <Braces className="size-3.5 shrink-0 text-amber-300/80" />;
	}
	if (clean.endsWith(".css") || clean.endsWith(".html")) {
		return <FileCode2 className="size-3.5 shrink-0 text-sky-300/80" />;
	}
	return <FileText className="size-3.5 shrink-0 text-zinc-400" />;
}

interface TreeDirNode {
	kind: "dir";
	name: string;
	path: string;
	children: TreeNode[];
}

interface TreeFileNode {
	kind: "file";
	name: string;
	entry: ExtensionFileEntry;
}

type TreeNode = TreeDirNode | TreeFileNode;

function buildFileTree(files: ExtensionFileEntry[]): TreeNode[] {
	const root: TreeDirNode = { kind: "dir", name: "", path: "", children: [] };

	for (const entry of files) {
		const parts = entry.path.split("/").filter(Boolean);
		let cursor = root;
		for (let i = 0; i < parts.length; i += 1) {
			const part = parts[i];
			const isLast = i === parts.length - 1;
			if (isLast) {
				cursor.children.push({ kind: "file", name: part, entry });
			} else {
				const dirPath = parts.slice(0, i + 1).join("/");
				let next = cursor.children.find(
					(c): c is TreeDirNode => c.kind === "dir" && c.path === dirPath,
				);
				if (!next) {
					next = { kind: "dir", name: part, path: dirPath, children: [] };
					cursor.children.push(next);
				}
				cursor = next;
			}
		}
	}

	const sortNodes = (nodes: TreeNode[]): TreeNode[] => {
		nodes.sort((a, b) => {
			if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
			if (a.kind === "file" && b.kind === "file") {
				if (a.entry.isEntry !== b.entry.isEntry) {
					return a.entry.isEntry ? -1 : 1;
				}
			}
			return a.name.localeCompare(b.name);
		});
		for (const node of nodes) {
			if (node.kind === "dir") sortNodes(node.children);
		}
		return nodes;
	};

	return sortNodes(root.children);
}

interface PlaygroundFileTreeProps {
	extensionName: string;
	files: ExtensionFileEntry[];
	activeFilePath: string;
	dirtyPaths: Set<string>;
	loadingFilePath?: string | null;
	width?: number;
	onSelectFile: (filePath: string) => void;
}

export function PlaygroundFileTree({
	extensionName,
	files,
	activeFilePath,
	dirtyPaths,
	loadingFilePath,
	width = 192,
	onSelectFile,
}: PlaygroundFileTreeProps) {
	const { t } = useI18n();
	const tree = useMemo(() => buildFileTree(files), [files]);
	const [collapsedDirs, setCollapsedDirs] = useState<Set<string>>(
		() => new Set(),
	);

	const toggleDir = (dirPath: string) => {
		setCollapsedDirs((prev) => {
			const next = new Set(prev);
			if (next.has(dirPath)) next.delete(dirPath);
			else next.add(dirPath);
			return next;
		});
	};

	const renderNodes = (nodes: TreeNode[], depth: number) =>
		nodes.map((node) => {
			if (node.kind === "dir") {
				const collapsed = collapsedDirs.has(node.path);
				return (
					<div key={`dir:${node.path}`}>
						<button
							type="button"
							onClick={() => toggleDir(node.path)}
							style={{ paddingLeft: `${8 + depth * 12}px` }}
							className="flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-[11.5px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.04] hover:text-zinc-200"
						>
							<ChevronRight
								className={cn(
									"size-3 shrink-0 text-zinc-600 transition-transform duration-150",
									!collapsed && "rotate-90",
								)}
							/>
							{collapsed ? (
								<Folder className="size-3.5 shrink-0 text-zinc-500" />
							) : (
								<FolderOpen className="size-3.5 shrink-0 text-zinc-400" />
							)}
							<span className="truncate">{node.name}</span>
						</button>
						{!collapsed && renderNodes(node.children, depth + 1)}
					</div>
				);
			}

			const { entry } = node;
			const active =
				entry.path.toLowerCase() === activeFilePath.toLowerCase();
			const hasDraft = entry.hasDraft || dirtyPaths.has(entry.path);
			const loading = loadingFilePath === entry.path;

			return (
				<button
					key={`file:${entry.path}`}
					type="button"
					onClick={() => onSelectFile(entry.path)}
					title={entry.path}
					style={{ paddingLeft: `${22 + depth * 12}px` }}
					className={cn(
						"flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-[11.5px] transition-colors",
						active
							? "bg-white/[0.08] font-medium text-zinc-100"
							: "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200",
					)}
				>
					{loading ? (
						<Loader2 className="size-3.5 shrink-0 animate-spin text-zinc-400" />
					) : (
						<FileTypeIcon fileName={node.name} />
					)}
					<span className="min-w-0 flex-1 truncate">{node.name}</span>
					{entry.isEntry && (
						<span className="shrink-0 rounded bg-white/[0.06] px-1 py-0.2 font-mono text-[9px] text-zinc-500">
							{t("playground.fileTree.entryBadge")}
						</span>
					)}
					{hasDraft && (
						<span
							title={t("playground.fileTree.draftActive")}
							className="size-1.5 shrink-0 rounded-full bg-amber-300"
						/>
					)}
				</button>
			);
		});

	return (
		<aside
			style={{ width }}
			className="flex shrink-0 flex-col overflow-hidden bg-zinc-950/70"
		>
			<div className="flex h-8 shrink-0 items-center justify-between gap-2 px-3">
				<span className="truncate text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">
					{extensionName}
				</span>
				<span className="font-mono text-[10px] tabular-nums text-zinc-600">
					{files.length}
				</span>
			</div>
			<div className="no-scrollbar min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1.5 pb-2">
				{renderNodes(tree, 0)}
			</div>
		</aside>
	);
}
