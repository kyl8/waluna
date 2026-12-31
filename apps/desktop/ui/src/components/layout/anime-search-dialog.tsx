import { Command as CommandPrimitive } from "cmdk";
import {
	ArrowUpRight,
	Disc3,
	Film,
	SearchIcon,
	Sparkles,
	Terminal,
	Tv,
	XIcon,
} from "lucide-react";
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

function GroupHeader({ type }: { type: string }) {
	const { locale } = useI18n();
	const Icon = TYPE_ICONS[type] || Tv;
	return (
		<div className="flex items-center gap-2 px-4 pb-1.5 pt-3.5">
			<Icon className="size-3 text-zinc-600" aria-hidden="true" />
			<span className="text-[10.5px] font-medium uppercase tracking-[0.18em] text-zinc-500">
				{translateAnimeFormat(type, locale)}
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
				className="mx-2 flex items-center gap-4 rounded-xl px-3 py-2.5"
				aria-busy="true"
			>
				<Skeleton width={56} height={80} borderRadius={10} />
				<div className="min-w-0 flex-1 space-y-2">
					<Skeleton width="58%" height={15} />
					<Skeleton width="36%" height={12} />
					<Skeleton width="48%" height={11} />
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

	const metaLine = [seasonLabel, episodesLabel].filter(Boolean).join(" · ");
	const genreLine = genres
		.slice(0, 3)
		.map((g) => translateGenre(g, locale))
		.join(" · ");

	return (
		<CommandPrimitive.Item
			value={`${title}-${anime.id}`}
			onSelect={onSelect}
			className={cn(
				"group/item mx-2 flex cursor-pointer items-center gap-4 rounded-xl px-3 py-2.5 outline-none transition-colors duration-150",
				"hover:bg-white/[0.04] data-[selected=true]:bg-white/[0.065]",
			)}
		>
			{/* Distinctive taller rounded editorial cover with subtle zoom + inner hairline */}
			<div className="relative h-[82px] w-[58px] shrink-0 overflow-hidden rounded-[10px] bg-white/[0.03] shadow-[0_6px_18px_rgba(0,0,0,0.5)] ring-1 ring-white/[0.09]">
				{poster ? (
					<OptimizedImage
						src={poster}
						alt={title}
						variant="poster"
						className="size-full"
						imgClassName="transition-transform duration-300 ease-out group-hover/item:scale-[1.05] group-data-[selected=true]/item:scale-[1.05]"
					/>
				) : (
					<div className="flex size-full items-center justify-center">
						<Tv className="size-4 text-zinc-700" />
					</div>
				)}
				<div
					aria-hidden="true"
					className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-black/45 to-transparent"
				/>
			</div>

			<div className="min-w-0 flex-1 space-y-1">
				<div className="flex items-center gap-2">
					<p className="min-w-0 truncate text-[14px] font-medium leading-snug tracking-[-0.015em] text-zinc-100 group-data-[selected=true]/item:text-white">
						{title}
					</p>
					{formatLabel && (
						<span className="shrink-0 rounded-md bg-white/[0.05] px-1.5 py-0.5 font-sans text-[9.5px] font-medium uppercase leading-none tracking-[0.08em] text-zinc-400">
							{formatLabel}
						</span>
					)}
				</div>

				{subtitle && (
					<p className="truncate text-[11.5px] leading-snug text-zinc-500">
						{subtitle}
					</p>
				)}

				{metaLine && (
					<p className="truncate text-[11.5px] leading-snug text-zinc-400 tabular-nums">
						{metaLine}
					</p>
				)}

				{genreLine && (
					<p className="truncate text-[11px] leading-snug text-zinc-500/90">
						{genreLine}
					</p>
				)}
			</div>

			<ArrowUpRight
				className="size-4 shrink-0 text-zinc-600 opacity-0 transition-[opacity,transform,color] duration-150 group-hover/item:opacity-100 group-data-[selected=true]/item:translate-x-0.5 group-data-[selected=true]/item:-translate-y-0.5 group-data-[selected=true]/item:text-zinc-300 group-data-[selected=true]/item:opacity-100"
				aria-hidden="true"
			/>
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
			className="group/item mx-2 flex cursor-pointer items-center gap-4 rounded-xl px-3 py-2.5 outline-none transition-colors hover:bg-white/[0.04] data-[selected=true]:bg-white/[0.065]"
		>
			<div className="relative h-[82px] w-[58px] shrink-0 overflow-hidden rounded-[10px] bg-white/[0.03] shadow-[0_6px_18px_rgba(0,0,0,0.5)] ring-1 ring-white/[0.09]">
				{result.poster ? (
					<OptimizedImage
						src={result.poster}
						alt={result.title}
						variant="poster"
						className="size-full"
						imgClassName="transition-transform duration-300 ease-out group-hover/item:scale-[1.05]"
					/>
				) : (
					<div className="flex size-full items-center justify-center">
						<Tv className="size-4 text-zinc-700" />
					</div>
				)}
			</div>
			<div className="min-w-0 flex-1 space-y-1">
				<div className="flex items-center gap-2">
					<p className="min-w-0 truncate text-[14px] font-medium tracking-[-0.015em] text-zinc-100">
						{result.title}
					</p>
					{result.type && (
						<span className="shrink-0 rounded-md bg-white/[0.05] px-1.5 py-0.5 font-sans text-[9.5px] font-medium uppercase leading-none tracking-[0.08em] text-zinc-400">
							{result.type}
						</span>
					)}
				</div>
				<p className="truncate text-[11.5px] text-zinc-500">
					{[result.sourceName, result.year].filter(Boolean).join(" · ")}
				</p>
			</div>
			<ArrowUpRight
				className="size-4 shrink-0 text-zinc-600 opacity-0 transition-opacity duration-150 group-hover/item:opacity-100 group-data-[selected=true]/item:text-zinc-300 group-data-[selected=true]/item:opacity-100"
				aria-hidden="true"
			/>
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
				className="gap-0 overflow-hidden rounded-2xl border-0 bg-[#0a0a0d]/95 p-0 font-sans text-zinc-100 shadow-[0_32px_80px_rgba(0,0,0,0.92)] ring-1 ring-white/[0.08] backdrop-blur-xl sm:max-w-[680px]"
				showCloseButton={false}
			>
				<CommandPrimitive
					className="flex h-full w-full flex-col overflow-hidden"
					shouldFilter={false}
				>
					{/* Clean minimalist search input bar */}
					<div className="flex h-14 items-center gap-3 border-b border-white/[0.06] px-5">
						{search.isLoading || search.externalLoading ? (
							<div className="size-4 shrink-0 animate-spin rounded-full border-[1.5px] border-white/15 border-t-white" />
						) : (
							<SearchIcon className="size-4 shrink-0 text-zinc-500" />
						)}
						<CommandPrimitive.Input
							ref={search.inputRef}
							value={search.query}
							onValueChange={search.setQuery}
							placeholder={t("searchDialog.placeholder")}
							className="flex h-full w-full bg-transparent text-[15px] font-medium tracking-[-0.01em] text-zinc-100 outline-none placeholder:text-zinc-600"
						/>
						{search.query ? (
							<button
								type="button"
								onClick={search.clearQuery}
								className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors duration-150 hover:bg-white/[0.07] hover:text-zinc-100"
								aria-label={t("searchDialog.clearAria")}
							>
								<XIcon className="size-3.5" />
							</button>
						) : (
							<kbd className="shrink-0 font-sans text-[10px] font-medium tracking-wider text-zinc-600">
								ESC
							</kbd>
						)}
					</div>

					{/* Minimalist underline tabs */}
					{search.hasSearched && (
						<div className="flex items-center justify-center gap-8 border-b border-white/[0.05] px-5">
							<button
								type="button"
								onClick={() => setResultTab("anilist")}
								className={cn(
									"relative flex h-10 items-center gap-1.5 text-xs font-medium transition-colors",
									resultTab === "anilist"
										? "text-zinc-100"
										: "text-zinc-500 hover:text-zinc-300",
								)}
							>
								<span>AniList</span>
								<span className="font-sans text-[10.5px] font-medium tabular-nums text-zinc-600">
									{search.results.length}
								</span>
								{resultTab === "anilist" && (
									<span className="absolute inset-x-0 bottom-0 h-[1.5px] rounded-full bg-zinc-100" />
								)}
							</button>
							<button
								type="button"
								onClick={() => setResultTab("external")}
								className={cn(
									"relative flex h-10 items-center gap-1.5 text-xs font-medium transition-colors",
									resultTab === "external"
										? "text-zinc-100"
										: "text-zinc-500 hover:text-zinc-300",
								)}
							>
								<span>{t("searchDialog.externalSources")}</span>
								<span className="font-sans text-[10.5px] font-medium tabular-nums text-zinc-600">
									{search.externalResults.length}
								</span>
								{resultTab === "external" && (
									<span className="absolute inset-x-0 bottom-0 h-[1.5px] rounded-full bg-zinc-100" />
								)}
							</button>
						</div>
					)}

					<CommandPrimitive.List className="ep-scrollbar max-h-[520px] overflow-y-auto overflow-x-hidden">
						{activeLoading && (
							<div className="space-y-1 py-2">
								<SearchResultItem loading />
								<SearchResultItem loading />
								<SearchResultItem loading />
							</div>
						)}

						{/* Empty */}
						{!activeLoading && search.hasSearched && visibleCount === 0 && (
							<div className="flex flex-col items-center justify-center gap-2 py-12">
								<SearchIcon className="size-6 text-zinc-700" />
								<p className="text-xs text-zinc-500">
									{t("searchDialog.empty")}
								</p>
							</div>
						)}

						{!activeLoading &&
							!search.hasSearched &&
							filteredCommands.length === 0 && (
								<div className="flex items-center justify-center py-9">
									<p className="text-xs text-zinc-600">
										{t("searchDialog.prompt")}
									</p>
								</div>
							)}

						{!activeLoading && filteredCommands.length > 0 && (
							<CommandPrimitive.Group>
								<div className="flex items-center gap-2 px-4 pb-1.5 pt-3.5">
									<Terminal className="size-3 text-zinc-600" />
									<span className="text-[10.5px] font-medium uppercase tracking-[0.18em] text-zinc-500">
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
										className="mx-2 flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm text-zinc-200 outline-none transition-colors hover:bg-white/[0.04] data-[disabled=true]:opacity-40 data-[selected=true]:bg-white/[0.065]"
									>
										<div className="min-w-0">
											<p className="truncate text-[13.5px] font-medium text-zinc-100">
												{cmd.label}
											</p>
											<p className="truncate text-[11px] text-zinc-500">
												{cmd.tooltip || cmd.pluginId}
											</p>
										</div>
										{cmd.shortcut && (
											<kbd className="shrink-0 rounded-md bg-white/[0.05] px-1.5 py-0.5 font-sans text-[10px] font-medium text-zinc-400">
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
									<GroupHeader type={type} />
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

						{!activeLoading && visibleCount > 0 && <div className="h-2.5" />}
					</CommandPrimitive.List>

					{totalResults > 0 && !activeLoading && (
						<div className="flex items-center justify-between border-t border-white/[0.05] px-5 py-2 text-[10.5px] text-zinc-600">
							<span className="tabular-nums">
								{visibleCount === 1
									? t("searchDialog.resultsCountSingular", {
											count: visibleCount,
										})
									: t("searchDialog.resultsCountPlural", {
											count: visibleCount,
										})}
							</span>
							<div className="flex items-center gap-2 font-sans text-[10px] text-zinc-600">
								<span>↑↓</span>
								<span>↵</span>
							</div>
						</div>
					)}
				</CommandPrimitive>
			</DialogContent>
		</Dialog>
	);
}
