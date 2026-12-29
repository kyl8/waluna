import {
	ArrowLeft,
	Check,
	Download,
	FileVideo,
	Folder,
	Loader2,
	Play,
	Search,
} from "lucide-react";
import { useMemo, useState } from "react";
import type { TorrentFilePickerMode } from "@/hooks/useTorrentPlayback";
import { formatBytes } from "@/lib/format-utils";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { PickerFile } from "../types/episode-source.types";

function matchesEpisodeNumber(name: string, episode?: number): boolean {
	if (!episode || !Number.isFinite(episode)) return false;
	const padded = String(episode).padStart(2, "0");
	const re = new RegExp(
		`(?:^|[\\s._\\-\\[\\(])(?:s\\d+e|ep?\\s*|#|-\\s*)?0*${episode}(?:$|[^\\d])|(?:e${padded})(?:$|[^\\d])`,
		"i",
	);
	return re.test(name);
}

export function FilePickerView({
	title,
	files,
	preferredEpisode,
	mode = "watch",
	startingTitle,
	onBack,
	onSelect,
	onDownloadFiles,
}: {
	title: string;
	files: PickerFile[];
	preferredEpisode?: number;
	mode?: TorrentFilePickerMode;
	startingTitle: string | null;
	onBack: () => void;
	onSelect: (fileIndex: number) => void;
	onDownloadFiles?: (fileIndices: number[]) => void;
}) {
	const { t } = useI18n();
	const [query, setQuery] = useState("");
	const [selectedIndices, setSelectedIndices] = useState<Set<number>>(() => {
		if (mode === "download" && preferredEpisode) {
			const match = files.find((file) =>
				matchesEpisodeNumber(file.name, preferredEpisode),
			);
			if (match) return new Set([match.index]);
		}
		return new Set();
	});

	const sortedFiles = useMemo(
		() =>
			[...files].sort((a, b) =>
				a.name.localeCompare(b.name, undefined, { numeric: true }),
			),
		[files],
	);

	const filteredFiles = useMemo(() => {
		const trimmed = query.trim().toLowerCase();
		if (!trimmed) return sortedFiles;
		return sortedFiles.filter((file) =>
			file.name.toLowerCase().includes(trimmed),
		);
	}, [query, sortedFiles]);

	const selectedSizeBytes = useMemo(() => {
		let total = 0;
		for (const file of files) {
			if (selectedIndices.has(file.index)) total += file.size;
		}
		return total;
	}, [files, selectedIndices]);

	const busy = Boolean(startingTitle);

	function toggleSelection(fileIndex: number) {
		setSelectedIndices((current) => {
			const next = new Set(current);
			if (next.has(fileIndex)) next.delete(fileIndex);
			else next.add(fileIndex);
			return next;
		});
	}

	return (
		<div className="flex max-h-[min(78dvh,42rem)] flex-col gap-3.5 p-4 sm:p-5">
			<div className="flex items-center justify-between gap-3">
				<button
					type="button"
					onClick={onBack}
					className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
				>
					<ArrowLeft className="size-3.5" aria-hidden="true" />
					{t("torrents.backToResults")}
				</button>
				<span className="text-xs tabular-nums text-zinc-500">
					{files.length === 1
						? t("episodeModal.filePicker.fileCountHintOne", {
								count: files.length,
							})
						: t("episodeModal.filePicker.fileCountHintOther", {
								count: files.length,
							})}
				</span>
			</div>

			<div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
				<div className="flex min-w-0 items-center gap-3 rounded-xl bg-zinc-900/55 p-3 sm:flex-1">
					<div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-zinc-800/80 text-zinc-200">
						<Folder className="size-4" aria-hidden="true" />
					</div>
					<div className="min-w-0">
						<p className="text-sm font-semibold text-zinc-100">
							{t("torrents.multiFile")}
						</p>
						<p className="mt-0.5 truncate text-xs text-zinc-400" title={title}>
							{title}
						</p>
					</div>
				</div>

				{files.length > 6 && (
					<label className="relative sm:w-56">
						<Search
							className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-500"
							aria-hidden="true"
						/>
						<input
							type="search"
							value={query}
							onChange={(event) => setQuery(event.target.value)}
							placeholder={t("episodeModal.filePicker.filterPlaceholder")}
							aria-label={t("episodeModal.filePicker.filterPlaceholder")}
							className="h-10 w-full rounded-xl bg-zinc-900/65 pl-8 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-zinc-700"
						/>
					</label>
				)}
			</div>

			<div className="episode-source-scrollbar min-h-0 flex-1 divide-y divide-white/[0.04] overflow-y-auto rounded-xl bg-zinc-900/35">
				{filteredFiles.map((file) => {
					const checked = selectedIndices.has(file.index);
					const isPreferred = matchesEpisodeNumber(file.name, preferredEpisode);
					return (
						<FilePickerRow
							key={file.index}
							file={file}
							checked={checked}
							isPreferred={isPreferred}
							disabled={busy}
							canDownload={Boolean(onDownloadFiles)}
							onToggle={() => toggleSelection(file.index)}
							onWatch={() => onSelect(file.index)}
							onDownloadSingle={() => onDownloadFiles?.([file.index])}
						/>
					);
				})}
			</div>

			{onDownloadFiles && selectedIndices.size > 0 && (
				<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-zinc-900/70 px-4 py-2.5">
					<p className="text-xs text-zinc-300 tabular-nums">
						<strong className="font-semibold text-zinc-100">
							{selectedIndices.size === 1
								? t("episodeModal.filePicker.selectedOne", {
										count: selectedIndices.size,
									})
								: t("episodeModal.filePicker.selectedOther", {
										count: selectedIndices.size,
									})}
						</strong>{" "}
						· {formatBytes(selectedSizeBytes)}
					</p>
					<div className="flex items-center gap-2">
						<button
							type="button"
							onClick={() => setSelectedIndices(new Set())}
							className="h-8 rounded-lg px-3 text-xs font-medium text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
						>
							{t("common.clear")}
						</button>
						<button
							type="button"
							disabled={busy}
							onClick={() => onDownloadFiles(Array.from(selectedIndices))}
							className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-300 px-3.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-50"
						>
							{busy ? (
								<Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
							) : (
								<Download className="size-3.5" aria-hidden="true" />
							)}
							{t("episodeModal.filePicker.downloadSelected")}
						</button>
					</div>
				</div>
			)}
		</div>
	);
}

function FilePickerRow({
	file,
	checked,
	isPreferred,
	disabled,
	canDownload,
	onToggle,
	onWatch,
	onDownloadSingle,
}: {
	file: PickerFile;
	checked: boolean;
	isPreferred: boolean;
	disabled: boolean;
	canDownload: boolean;
	onToggle: () => void;
	onWatch: () => void;
	onDownloadSingle: () => void;
}) {
	const { t } = useI18n();
	return (
		<div
			className={cn(
				"group flex min-h-14 items-center gap-3 px-3 py-2.5 transition-colors sm:px-4",
				isPreferred && "bg-zinc-800/35",
				!disabled && "hover:bg-zinc-800/55",
				disabled && "opacity-55",
			)}
		>
			{canDownload && (
				<button
					type="button"
					role="checkbox"
					aria-checked={checked}
					aria-label={t("episodeModal.filePicker.selectFileAria", {
						name: file.name,
					})}
					disabled={disabled}
					onClick={onToggle}
					className={cn(
						"flex size-5 shrink-0 items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100",
						checked
							? "bg-zinc-300 text-zinc-950"
							: "bg-zinc-800/90 text-transparent hover:bg-zinc-700",
					)}
				>
					<Check className="size-3.5" aria-hidden="true" />
				</button>
			)}

			<button
				type="button"
				disabled={disabled}
				onClick={onWatch}
				className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none"
			>
				<div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-zinc-800/80 text-zinc-400">
					<FileVideo className="size-4" aria-hidden="true" />
				</div>
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-2">
						<p
							className="truncate text-sm font-medium text-zinc-100 group-hover:text-white"
							title={file.name}
						>
							{file.name}
						</p>
						{isPreferred && (
							<span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
								{t("episodeModal.filePicker.matching")}
							</span>
						)}
					</div>
					<p className="mt-0.5 text-xs tabular-nums text-zinc-500">
						{formatBytes(file.size)}
					</p>
				</div>
			</button>

			<div className="flex shrink-0 items-center gap-1.5">
				<button
					type="button"
					disabled={disabled}
					onClick={onWatch}
					className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-800 px-3 text-xs font-medium text-zinc-100 transition-colors hover:bg-zinc-300 hover:text-zinc-950 disabled:opacity-50"
				>
					<Play className="size-3" aria-hidden="true" />
					{t("episodeModal.filePicker.watch")}
				</button>
				{canDownload && (
					<button
						type="button"
						disabled={disabled}
						onClick={onDownloadSingle}
						title={t("episodeModal.filePicker.downloadSingleTitle")}
						aria-label={t("episodeModal.filePicker.downloadSingleAria", {
							name: file.name,
						})}
						className="inline-flex size-8 items-center justify-center rounded-lg bg-zinc-900/90 text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
					>
						<Download className="size-3.5" aria-hidden="true" />
					</button>
				)}
			</div>
		</div>
	);
}
