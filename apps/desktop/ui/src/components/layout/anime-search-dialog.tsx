import { Command as CommandPrimitive } from "cmdk";
import { Disc3, Film, SearchIcon, Sparkles, Terminal, Tv, XIcon } from "lucide-react";
import { type ElementType, useEffect, useState } from "react";
import { toast } from "sonner";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import type { SearchResult } from "@/content-sources/types";
import {
	getGenres,
	getPoster,
	groupByType,
	useAnimeSearch,
} from "@/hooks/useAnimeSearch";
import { usePluginUiSlots } from "@/hooks/usePluginUiSlots";
import { formatAnimeSeason } from "@/lib/anime-season";
import { translateAnimeFormat, translateGenre, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { Anime } from "@/server/anime";
import { type PluginUiSlot, triggerPluginFn } from "@/server/plugins";

const TYPE_ICONS: Record<string, ElementType> = {
	TV: Tv,
	MOVIE: Film,
	Movie: Film,
	OVA: Disc3,
	ONA: Disc3,
	Special: Sparkles,
	SPECIAL: Sparkles,
};

function GroupHeader({ type, count }: { type: string; count: number }) {
	const { locale } = useI18n();
	const Icon = TYPE_ICONS[type] || Tv;
	return (
		<div className="flex items-center justify-between px-3 pt-3 pb-1.5">
			<div className="flex items-center gap-2">
				<div className="flex h-6 w-6 items-center justify-center rounded-md bg-zinc-950">
					<Icon className="size-3.5 text-zinc-500" />
				</div>
				<span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
					{translateAnimeFormat(type, locale)}
				</span>
			</div>
			<span className="flex h-5 min-w-[22px] items-center justify-center rounded-full bg-zinc-900 px-1.5 text-[10px] font-semibold tabular-nums text-zinc-400">
				{count}
			</span>
		</div>
	);
}

function SearchResultItem({
	anime,
	onSelect,
}: {
	anime?: Anime;
	onSelect?: () => void;
	loading?: boolean;
}) {
	const { t, locale } = useI18n();
	if (!anime) {
		return (
			<div
				className="mx-1.5 flex items-center gap-3.5 rounded-lg px-3 py-2.5"
				aria-busy="true"
			>
				<Skeleton width={48} height={68} borderRadius={6} />
				<div className="min-w-0 flex-1 text-sm leading-5">
					<Skeleton width="60%" />
					<Skeleton width="40%" />
					<div className="flex gap-1.5 pt-1">
						<Skeleton width={56} height={18} borderRadius={4} />
						<Skeleton width={64} height={18} borderRadius={4} />
					</div>
				</div>
			</div>
		);
	}

	const poster = getPoster(anime);
	const genres = getGenres(anime);
	const title =
		(locale === "pt-BR" ? anime.titles?.portuguese : anime.titles?.english) ||
		anime.titles?.display ||
		anime.titles?.romaji ||
		anime.title ||
		t("searchDialog.unknownTitle");
	const subtitle = anime.titles?.native || undefined;
	const seasonLabel = formatAnimeSeason(
		anime.season || anime.seasonLabel,
		anime.year,
		locale,
	);
	const formatLabel = translateAnimeFormat(
		anime.format || anime.type || anime.formatLabel,
		locale,
	);
	const episodesLabel =
		typeof anime.episodes === "number" && anime.episodes > 0
			? t("searchDialog.episodesShort", { count: anime.episodes })
			: "";

	return (
		<CommandPrimitive.Item
			value={`${title}-${anime.id}`}
			onSelect={onSelect}
			className={cn(
				"group/item mx-1.5 flex cursor-pointer items-center gap-3.5 rounded-lg px-3 py-2.5 outline-none transition-[background-color,color] duration-150",
				"hover:bg-zinc-800/50 data-[selected=true]:bg-zinc-800/80",
			)}
		>
			{poster ? (
				<div className="relative shrink-0 overflow-hidden rounded-md shadow-sm">
					<OptimizedImage
						src={poster}
						alt={title}
						variant="poster"
						className="h-[68px] w-12 bg-zinc-900"
					/>
					<div className="absolute inset-0 rounded-md ring-1 ring-inset ring-zinc-800/70" />
				</div>
			) : (
				<div className="flex h-[68px] w-12 shrink-0 items-center justify-center rounded-md bg-zinc-900 ring-1 ring-inset ring-zinc-800/70">
					<Tv className="size-4 text-zinc-700" />
				</div>
			)}

			<div className="min-w-0 flex-1 space-y-0.5">
				<p className="truncate text-sm font-semibold leading-snug text-zinc-100">
					{title}
				</p>
				{subtitle && (
					<p className="truncate text-[11px] leading-snug text-zinc-500">
						{subtitle}
					</p>
				)}
				{(formatLabel || seasonLabel || episodesLabel) && (
					<div className="flex flex-wrap items-center gap-1.5 pt-1">
						{formatLabel && (
							<span className="rounded bg-zinc-900 px-2 py-[3px] text-[10px] font-semibold uppercase leading-none tracking-[0.05em] text-zinc-400">
								{formatLabel}
							</span>
						)}
						{seasonLabel && (
							<span className="rounded bg-zinc-900 px-2 py-[3px] text-[10px] font-semibold leading-none text-zinc-400">
								{seasonLabel}
							</span>
						)}
						{episodesLabel && (
							<span className="rounded bg-zinc-900 px-2 py-[3px] text-[10px] font-semibold leading-none text-zinc-500">
								{episodesLabel}
							</span>
						)}
					</div>
				)}
				{genres.length > 0 && (
					<div className="flex items-center gap-1 pt-1">
						{genres.slice(0, 2).map((g) => (
							<span
								key={g}
								className="rounded bg-zinc-900 px-2 py-[3px] text-[10px] font-medium leading-none text-zinc-500"
							>
								{translateGenre(g, locale)}
							</span>
						))}
					</div>
				)}
			</div>
		</CommandPrimitive.Item>
	);
}

function ExternalResultItem({
	result,
	onSelect,
}: {
	result: SearchResult;
	onSelect: () => void;
}) {
	return (
		<CommandPrimitive.Item
			value={`external-${result.sourceId}-${result.id}`}
			onSelect={onSelect}
			className="group/item mx-1.5 flex cursor-pointer items-center gap-3.5 rounded-lg px-3 py-2.5 outline-none transition-colors hover:bg-zinc-800/50 data-[selected=true]:bg-zinc-800/80"
		>
			<div className="h-[68px] w-12 shrink-0 overflow-hidden rounded-md bg-zinc-900">
				{result.poster ? (
					<OptimizedImage
						src={result.poster}
						alt={result.title}
						variant="poster"
						className="size-full"
					/>
				) : (
					<Tv className="m-auto mt-6 size-4 text-zinc-700" />
				)}
			</div>
			<div className="min-w-0 flex-1">
				<p className="truncate text-sm font-semibold text-zinc-100">
					{result.title}
				</p>
				<p className="mt-1 text-[11px] font-medium text-zinc-500">
					<span className="capitalize">{result.type}</span> ·{" "}
					{result.sourceName}
				</p>
				{result.year && (
					<p className="mt-1 text-[10px] text-zinc-600">{result.year}</p>
				)}
			</div>
		</CommandPrimitive.Item>
	);
}

interface AnimeSearchDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

export function AnimeSearchDialog({
	open,
	onOpenChange,
}: AnimeSearchDialogProps) {
	const { t } = useI18n();
	const search = useAnimeSearch(open, onOpenChange);
	const { data: pluginUiData } = usePluginUiSlots(open);
	const pluginCommands = (pluginUiData?.data ?? []).filter(
		(slot) => slot.kind === "command" && slot.visible !== false,
	);
	const term = search.query.trim().toLowerCase();
	const filteredCommands = term
		? pluginCommands.filter((cmd) =>
				`${cmd.label} ${cmd.pluginId} ${cmd.tooltip ?? ""}`
					.toLowerCase()
					.includes(term),
			)
		: pluginCommands;
	const runPluginCommand = async (cmd: PluginUiSlot) => {
		onOpenChange(false);
		try {
			const res = await triggerPluginFn({
				data: {
					id: cmd.pluginId,
					hook: cmd.onRun || cmd.command || cmd.event || "on_ui_action",
					payload: cmd.payload ?? { commandId: cmd.id },
				},
			});
			if (!res.ok) {
				toast.error(
					res.error || t("searchDialog.pluginCmdError", { label: cmd.label }),
				);
			}
		} catch (err) {
			toast.error(`${t("common.error")}: ${String(err)}`);
		}
	};
	const grouped = groupByType(search.results);
	const totalResults = search.results.length + search.externalResults.length;
	const [resultTab, setResultTab] = useState<"anilist" | "external">("anilist");
	const visibleCount =
		resultTab === "anilist"
			? search.results.length
			: search.externalResults.length;
	const activeLoading =
		resultTab === "anilist" ? search.isLoading : search.externalLoading;

	useEffect(() => {
		if (!open || !search.query.trim()) setResultTab("anilist");
	}, [open, search.query]);

	useEffect(() => {
		if (
			search.hasSearched &&
			!search.isLoading &&
			!search.externalLoading &&
			search.results.length === 0 &&
			search.externalResults.length > 0
		)
			setResultTab("external");
	}, [
		search.externalLoading,
		search.externalResults.length,
		search.hasSearched,
		search.isLoading,
		search.results.length,
	]);

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogHeader className="sr-only">
				<DialogTitle>{t("searchDialog.title")}</DialogTitle>
				<DialogDescription>
					{t("searchDialog.description")}
				</DialogDescription>
			</DialogHeader>
			<DialogContent
				className="gap-0 overflow-hidden border-zinc-800/50 bg-zinc-950 p-0 text-zinc-100 shadow-2xl sm:max-w-[760px]"
				showCloseButton={false}
			>
				<CommandPrimitive
					className="flex h-full w-full flex-col overflow-hidden rounded-lg"
					shouldFilter={false}
				>
					<div className="flex h-[72px] items-center gap-3 border-b border-zinc-800/50 bg-zinc-950 px-5 sm:px-6">
						{search.isLoading || search.externalLoading ? (
							<div className="size-5 shrink-0 animate-spin rounded-full border-2 border-zinc-800 border-t-zinc-100" />
						) : (
							<SearchIcon className="size-5 shrink-0 text-zinc-500" />
						)}
						<CommandPrimitive.Input
							ref={search.inputRef}
							value={search.query}
							onValueChange={search.setQuery}
							placeholder={t("searchDialog.placeholder")}
							className="flex h-full w-full bg-transparent text-base font-semibold text-zinc-100 outline-none placeholder:text-zinc-600 sm:text-lg"
						/>
						{search.query && (
							<button
								type="button"
								onClick={search.clearQuery}
								className="shrink-0 rounded-md p-2 text-zinc-500 transition-[background-color,color] duration-150 hover:bg-zinc-800/50 hover:text-zinc-100"
								aria-label={t("searchDialog.clearAria")}
							>
								<XIcon className="size-4" />
							</button>
						)}
					</div>

					{search.hasSearched && (
						<div className="grid grid-cols-2 border-b border-zinc-800/50 bg-zinc-950 px-3 pt-2">
							<button
								type="button"
								onClick={() => setResultTab("anilist")}
								className={cn(
									"relative flex h-11 items-center justify-center gap-2 text-xs font-semibold transition-colors",
									resultTab === "anilist"
										? "text-zinc-100"
										: "text-zinc-500 hover:text-zinc-300",
								)}
							>
								AniList{" "}
								<span className="rounded-full bg-zinc-900 px-2 py-0.5 text-[10px] tabular-nums text-zinc-400">
									{search.results.length}
								</span>
								{resultTab === "anilist" && (
									<span className="absolute inset-x-4 bottom-0 h-0.5 rounded-full bg-zinc-100" />
								)}
							</button>
							<button
								type="button"
								onClick={() => setResultTab("external")}
								className={cn(
									"relative flex h-11 items-center justify-center gap-2 text-xs font-semibold transition-colors",
									resultTab === "external"
										? "text-zinc-100"
										: "text-zinc-500 hover:text-zinc-300",
								)}
							>
								{t("searchDialog.externalSources")}{" "}
								<span className="rounded-full bg-zinc-900 px-2 py-0.5 text-[10px] tabular-nums text-zinc-400">
									{search.externalResults.length}
								</span>
								{resultTab === "external" && (
									<span className="absolute inset-x-4 bottom-0 h-0.5 rounded-full bg-zinc-100" />
								)}
							</button>
						</div>
					)}

					<CommandPrimitive.List className="ep-scrollbar max-h-[560px] overflow-y-auto overflow-x-hidden">
						{activeLoading && (
							<div className="p-1.5">
								<SearchResultItem loading />
								<SearchResultItem loading />
								<SearchResultItem loading />
							</div>
						)}

						{/* Empty */}
						{!activeLoading && search.hasSearched && visibleCount === 0 && (
							<div className="flex flex-col items-center justify-center gap-2 py-12">
								<SearchIcon className="size-8 text-zinc-800" />
								<p className="text-sm text-zinc-600">
									{t("searchDialog.empty")}
								</p>
							</div>
						)}

						{!activeLoading && !search.hasSearched && filteredCommands.length === 0 && (
							<div className="flex flex-col items-center justify-center gap-2 py-12">
								<div className="flex size-10 items-center justify-center rounded-lg bg-zinc-950">
									<SearchIcon className="size-5 text-zinc-700" />
								</div>
								<p className="text-xs text-zinc-700">
									{t("searchDialog.prompt")}
								</p>
							</div>
						)}

						{!activeLoading && filteredCommands.length > 0 && (
							<CommandPrimitive.Group>
								<div className="flex items-center gap-2 px-3 pt-3 pb-1.5">
									<div className="flex h-6 w-6 items-center justify-center rounded-md bg-zinc-950">
										<Terminal className="size-3.5 text-zinc-500" />
									</div>
									<span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-zinc-500">
										{t("searchDialog.pluginCommands")}
									</span>
								</div>
								{filteredCommands.map((cmd) => (
									<CommandPrimitive.Item
										key={`${cmd.pluginId}:${cmd.id}`}
										value={`plugin-cmd-${cmd.pluginId}-${cmd.id}`}
										disabled={cmd.disabled}
										onSelect={() => {
											void runPluginCommand(cmd);
										}}
										className="mx-1.5 flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm text-zinc-200 outline-none transition-colors hover:bg-zinc-800/50 data-[disabled=true]:opacity-40 data-[selected=true]:bg-zinc-800/80"
									>
										<div className="min-w-0">
											<p className="truncate font-medium text-zinc-100">
												{cmd.label}
											</p>
											<p className="truncate text-[11px] text-zinc-500">
												{cmd.tooltip || cmd.pluginId}
											</p>
										</div>
										{cmd.shortcut && (
											<kbd className="shrink-0 rounded border border-white/[0.08] bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
												{cmd.shortcut}
											</kbd>
										)}
									</CommandPrimitive.Item>
								))}
							</CommandPrimitive.Group>
						)}

						{!activeLoading &&
							resultTab === "anilist" &&
							Object.entries(grouped).map(([type, animes]) => (
								<CommandPrimitive.Group key={type}>
									<GroupHeader type={type} count={animes.length} />
									{animes.map((anime) => (
										<SearchResultItem
											key={anime.id}
											anime={anime}
											onSelect={() => search.handleSelect(anime)}
										/>
									))}
								</CommandPrimitive.Group>
							))}

						{!activeLoading &&
							resultTab === "external" &&
							search.externalResults.length > 0 && (
								<CommandPrimitive.Group>
									{search.externalResults.map((result) => (
										<ExternalResultItem
											key={`${result.sourceId}:${result.id}`}
											result={result}
											onSelect={() => search.handleExternalSelect(result)}
										/>
									))}
								</CommandPrimitive.Group>
							)}

						{!activeLoading && visibleCount > 0 && <div className="h-2" />}
					</CommandPrimitive.List>

					{totalResults > 0 && !activeLoading && (
						<div className="flex items-center justify-between border-t border-zinc-800/50 bg-zinc-950 px-5 py-2">
							<div className="flex items-center gap-2">
								<p className="text-[10px] text-zinc-600">
									{visibleCount === 1
										? t("searchDialog.resultsCountSingular", {
												count: visibleCount,
											})
										: t("searchDialog.resultsCountPlural", {
												count: visibleCount,
											})}
								</p>
								<span className="rounded border border-zinc-800/60 bg-zinc-950 px-1.5 py-0.5 text-[9px] font-medium text-zinc-500">
									{search.source}
								</span>
							</div>
							<div className="flex items-center gap-1.5">
								<kbd className="rounded border border-zinc-800/60 bg-zinc-950 px-1.5 py-0.5 font-mono text-[9px] text-zinc-500">
									↑↓
								</kbd>
								<kbd className="ml-1 rounded border border-zinc-800/60 bg-zinc-950 px-1.5 py-0.5 font-mono text-[9px] text-zinc-500">
									↵
								</kbd>
							</div>
						</div>
					)}
				</CommandPrimitive>
			</DialogContent>
		</Dialog>
	);
}
