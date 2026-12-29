import {
	ArrowLeft,
	BarChart3,
	Check,
	ChevronDown,
	ChevronLeft,
	ChevronRight,
	Download,
	Image as ImageIcon,
	ListVideo,
	Loader2,
	LogIn,
	Minus,
	Play,
	Plus,
	RefreshCw,
	Search,
	SendHorizontal,
	ShieldCheck,
	SkipForward,
	Sparkles,
	Trash2,
	Tv,
	Upload,
	X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type TranslationKey, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { type Anime, getCatalogAnimeFn } from "@/server/anime";
import {
	ALLOWED_MASCOT_EMOTES,
	ALLOWED_ROOM_REACTIONS,
	encodeLocalImageFileForRoom,
	type FloatingReactionKind,
	type MascotEmoteId,
	type RoomGifCategory,
	type RoomGifItem,
	type RoomMediaState,
	type RoomPeer,
	type RoomPollState,
	type RoomQueueItem,
	resolveSafeRoomAvatarUrl,
	resolveSafeRoomMediaProxyUrl,
	searchRoomGifsApi,
	validateSafeRoomMediaUrl,
} from "@/server/rooms";
import { listSourcesFn, type SourceInfo } from "@/server/sources";
import type { PendingSourceSetup } from "../context/watch-together-context";
import { parseRichChatTokens } from "../utils/chat-rich-text";

const NO_SCROLLBAR =
	"[scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden";

const MASCOT_EMOTE_LABEL_KEY: Record<MascotEmoteId, TranslationKey> = {
	confused: "wt.emote.confused",
	sad: "wt.emote.sad",
	sleepy: "wt.emote.sleepy",
	uneasy: "wt.emote.uneasy",
	distant: "wt.emote.distant",
	"closed-eyes": "wt.emote.closedEyes",
};

/**
 * Smart source preparation card for guests when the Host is playing from a
 * source that is not yet installed, disabled, or requires login (e.g. Anitsu).
 * Installs strictly from the user's trusted Marketplace catalog (zero remote URLs).
 */
export function RoomSourcePrepareCard({
	setup,
	onInstallOrEnable,
	onConnectAuth,
	onUseFallback,
	onDismiss,
}: {
	setup: PendingSourceSetup;
	onInstallOrEnable: () => void;
	onConnectAuth: () => void;
	onUseFallback: () => void;
	onDismiss: () => void;
}) {
	const { t } = useI18n();
	const fallbackLabel = setup.fallbackSourceName
		? t("wt.source.useFallback", { source: setup.fallbackSourceName })
		: setup.media.magnetHash
			? t("wt.source.useTorrent")
			: t("wt.source.otherSource");

	return (
		<div className="mx-2.5 mb-1.5 rounded-xl bg-white/[0.055] p-3 text-zinc-100">
			<div className="flex items-start justify-between gap-2">
				<div className="min-w-0">
					<p className="text-[11.5px] font-semibold text-white">
						{setup.reason === "auth_required"
							? t("wt.source.connect", { source: setup.sourceName })
							: setup.reason === "disabled"
								? t("wt.source.enable", { source: setup.sourceName })
								: t("wt.source.install", { source: setup.sourceName })}
					</p>
					<p className="mt-0.5 text-[10.5px] leading-relaxed text-zinc-400">
						{setup.reason === "auth_required"
							? setup.authStarted
								? t("wt.source.authStartedDesc")
								: t("wt.source.authRequiredDesc", {
										source: setup.sourceName,
									})
							: t("wt.source.prepareDesc", { source: setup.sourceName })}
					</p>
				</div>
				<button
					type="button"
					aria-label={t("wt.dismiss")}
					onClick={onDismiss}
					className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-zinc-500 hover:bg-white/[0.08] hover:text-zinc-200"
				>
					<X className="size-3.5" />
				</button>
			</div>

			{setup.error && (
				<p className="mt-1.5 text-[10.5px] text-red-400">{setup.error}</p>
			)}

			<div className="mt-2.5 flex flex-wrap items-center gap-1.5">
				{setup.reason === "auth_required" ? (
					<button
						type="button"
						disabled={setup.busy}
						onClick={onConnectAuth}
						className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-zinc-100 px-2.5 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-50"
					>
						{setup.busy || setup.authStarted ? (
							<Loader2 className="size-3 animate-spin" />
						) : (
							<LogIn className="size-3" />
						)}
						{setup.authStarted
							? t("wt.source.waitingLogin")
							: setup.isDiscord
								? t("watch.auth.signInDiscord")
								: t("wt.source.signInTo", { source: setup.sourceName })}
					</button>
				) : (
					<button
						type="button"
						disabled={setup.busy}
						onClick={onInstallOrEnable}
						className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-zinc-100 px-2.5 text-[11px] font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-50"
					>
						{setup.busy ? (
							<Loader2 className="size-3 animate-spin" />
						) : (
							<Download className="size-3" />
						)}
						{setup.busy
							? t("wt.source.preparing")
							: setup.reason === "disabled"
								? t("wt.source.enable", { source: setup.sourceName })
								: t("wt.source.install", { source: setup.sourceName })}
					</button>
				)}

				<button
					type="button"
					disabled={setup.busy}
					onClick={onUseFallback}
					className="inline-flex h-7 items-center gap-1 rounded-lg bg-white/[0.07] px-2.5 text-[11px] font-medium text-zinc-200 transition-colors hover:bg-white/[0.13] disabled:opacity-50"
				>
					<RefreshCw className="size-3" />
					{fallbackLabel}
				</button>
			</div>
		</div>
	);
}

/** Compact "Now Watching" bar at top of chat with quick return to video + queue next ep. */
export function RoomNowPlayingBar({
	media,
	canControl,
	onOpenVideo,
	onQueueNextEpisode,
}: {
	media: RoomMediaState;
	canControl: boolean;
	onOpenVideo: () => void;
	onQueueNextEpisode: () => void;
}) {
	const { t } = useI18n();
	const poster = resolveSafeRoomAvatarUrl(media.animePoster);
	const epLabel = Number.isInteger(media.episodeNumber)
		? String(media.episodeNumber)
		: media.episodeNumber.toFixed(1);

	return (
		<div className="mx-2.5 mb-1 flex items-center gap-2 rounded-xl bg-white/[0.035] px-2 py-1.5">
			{poster ? (
				<img
					src={poster}
					alt=""
					loading="lazy"
					referrerPolicy="no-referrer"
					className="h-8 w-6 shrink-0 rounded object-cover"
				/>
			) : (
				<div className="flex h-8 w-6 shrink-0 items-center justify-center rounded bg-white/[0.06] text-zinc-400">
					<Tv className="size-3" />
				</div>
			)}
			<div className="min-w-0 flex-1">
				<p className="truncate text-[11px] font-medium text-zinc-200">
					{media.animeTitle}
				</p>
				<p className="text-[10px] text-zinc-500 tabular-nums">
					{t("player.episodes.epShort", { number: epLabel })}
					{media.preferredSourceName ? ` · ${media.preferredSourceName}` : ""}
				</p>
			</div>
			<div className="flex shrink-0 items-center gap-1">
				{canControl && (
					<button
						type="button"
						title={t("wt.queue.addNextTitle")}
						aria-label={t("wt.queue.addNextTitle")}
						onClick={onQueueNextEpisode}
						className="inline-flex size-6 items-center justify-center rounded-md bg-white/[0.06] text-zinc-300 transition-colors hover:bg-white/[0.13] hover:text-white"
					>
						<Plus className="size-3" />
					</button>
				)}
				<button
					type="button"
					title={t("wt.nowPlaying.goToVideo")}
					aria-label={t("wt.nowPlaying.goToVideo")}
					onClick={onOpenVideo}
					className="inline-flex h-6 items-center gap-1 rounded-md bg-white/[0.08] px-2 text-[10.5px] font-medium text-zinc-100 transition-colors hover:bg-white/[0.15]"
				>
					<Play className="size-2.5 fill-current" />
					{t("wt.nowPlaying.watch")}
				</button>
			</div>
		</div>
	);
}

/** Collapsible shared episode queue inside the WatchTogether side panel. */
export function RoomQueueSection({
	items,
	canControl,
	onOpenAdd,
	onPlayNext,
	onRemove,
	onClear,
}: {
	items: RoomQueueItem[];
	canControl: boolean;
	onOpenAdd: () => void;
	onPlayNext: () => void;
	onRemove: (id: string) => void;
	onClear: () => void;
}) {
	const { t } = useI18n();
	const [expanded, setExpanded] = useState(false);
	if (items.length === 0 && !canControl) return null;

	return (
		<div className="px-2.5 pb-1">
			<div className="flex items-center justify-between gap-1 rounded-xl bg-white/[0.035] px-2.5 py-1.5 text-[11px] text-zinc-400">
				<button
					type="button"
					onClick={() => {
						if (items.length > 0) setExpanded((prev) => !prev);
						else if (canControl) onOpenAdd();
					}}
					className="flex min-w-0 flex-1 items-center gap-1.5 text-left hover:text-zinc-200"
				>
					<ListVideo className="size-3 shrink-0" />
					<span className="truncate font-medium">
						{items.length > 0
							? t("wt.queue.count", { count: items.length })
							: t("wt.queue.empty")}
					</span>
					{items.length > 0 &&
						(expanded ? (
							<ChevronDown className="size-3 shrink-0" />
						) : (
							<ChevronRight className="size-3 shrink-0" />
						))}
				</button>
				{canControl && (
					<div className="flex shrink-0 items-center gap-1">
						<button
							type="button"
							title={t("wt.queue.addAria")}
							aria-label={t("wt.queue.addAria")}
							onClick={onOpenAdd}
							className="inline-flex h-5 items-center gap-0.5 rounded bg-white/[0.08] px-1.5 text-[10px] font-medium text-zinc-100 transition-colors hover:bg-white/[0.15]"
						>
							<Plus className="size-2.5" />
							<span>{t("wt.queue.addShort")}</span>
						</button>
						{items.length > 0 && (
							<>
								<button
									type="button"
									title={t("wt.queue.playNextAria")}
									aria-label={t("wt.queue.playNextAria")}
									onClick={onPlayNext}
									className="inline-flex h-5 items-center gap-0.5 rounded bg-white/[0.09] px-1.5 text-[10px] font-medium text-zinc-100 hover:bg-white/[0.16]"
								>
									<SkipForward className="size-2.5" />
								</button>
								<button
									type="button"
									title={t("wt.queue.clearAria")}
									aria-label={t("wt.queue.clearAria")}
									onClick={onClear}
									className="inline-flex size-5 items-center justify-center rounded text-zinc-500 hover:bg-white/[0.08] hover:text-zinc-200"
								>
									<Trash2 className="size-2.5" />
								</button>
							</>
						)}
					</div>
				)}
			</div>

			{expanded && items.length > 0 && (
				<div
					className={cn(
						"mt-1 max-h-28 space-y-0.5 overflow-y-auto rounded-xl bg-white/[0.025] p-1",
						NO_SCROLLBAR,
					)}
				>
					{items.map((item, idx) => {
						const ep = Number.isInteger(item.episodeNumber)
							? String(item.episodeNumber)
							: item.episodeNumber.toFixed(1);
						return (
							<div
								key={item.id}
								className="group flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-[11px] hover:bg-white/[0.04]"
							>
								<span className="min-w-0 truncate text-zinc-300">
									<span className="mr-1.5 text-[10px] text-zinc-500 tabular-nums">
										{idx + 1}.
									</span>
									{item.animeTitle} ·{" "}
									<span className="text-zinc-400">
										{t("player.episodes.epShort", { number: ep })}
									</span>
									{item.preferredSourceName && (
										<span className="ml-1 text-[9.5px] text-zinc-500">
											· {item.preferredSourceName}
										</span>
									)}
								</span>
								{canControl && (
									<button
										type="button"
										aria-label={t("wt.queue.removeAria")}
										onClick={() => onRemove(item.id)}
										className="shrink-0 rounded p-0.5 text-zinc-500 opacity-0 transition-opacity hover:bg-white/10 hover:text-zinc-200 group-hover:opacity-100"
									>
										<X className="size-3" />
									</button>
								)}
							</div>
						);
					})}
				</div>
			)}
		</div>
	);
}

function resolveAnimeDisplayTitle(anime: Anime): string {
	return (
		anime.titles?.display ||
		anime.titles?.portuguese ||
		anime.titles?.english ||
		anime.titles?.romaji ||
		anime.title ||
		"Anime"
	);
}

function resolveAnimeAnilistId(anime: Anime): number | null {
	const raw = anime.ids?.anilist ?? Number(anime.id);
	return Number.isInteger(raw) && raw > 0 ? raw : null;
}

function resolveAnimePoster(anime: Anime): string | undefined {
	return (
		anime.artwork?.poster ||
		anime.artwork?.coverMedium ||
		anime.artwork?.coverLarge ||
		anime.artwork?.cover ||
		anime.coverImage?.medium ||
		anime.coverImage?.large ||
		undefined
	);
}

/** In-panel sheet to queue an episode from ANY anime (search + episode + source picker). */
export function RoomQueueAddOverlay({
	currentMedia,
	queue,
	onAdd,
	onClose,
}: {
	currentMedia: RoomMediaState | null;
	queue: RoomQueueItem[];
	onAdd: (item: {
		anilistId: number;
		episodeNumber: number;
		animeTitle: string;
		animePoster?: string;
		preferredSourceId?: string;
		preferredSourceName?: string;
	}) => Promise<void>;
	onClose: () => void;
}) {
	const { t } = useI18n();
	const [query, setQuery] = useState("");
	const [results, setResults] = useState<Anime[]>([]);
	const [searching, setSearching] = useState(false);
	const [selected, setSelected] = useState<Anime | null>(null);
	const [episode, setEpisode] = useState("1");
	const [sources, setSources] = useState<SourceInfo[]>([]);
	const [selectedSourceId, setSelectedSourceId] = useState<string>(
		currentMedia?.preferredSourceId ?? "",
	);
	const [sourceMenuOpen, setSourceMenuOpen] = useState(false);
	const [adding, setAdding] = useState(false);

	useEffect(() => {
		let cancelled = false;
		void listSourcesFn()
			.then((res) => {
				if (cancelled) return;
				const enabled = (res?.data ?? []).filter((s) => s.enabled);
				setSources(enabled);
			})
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	}, []);

	useEffect(() => {
		const trimmed = query.trim();
		if (trimmed.length < 2) {
			setResults([]);
			setSearching(false);
			return;
		}
		let cancelled = false;
		setSearching(true);
		const timer = window.setTimeout(async () => {
			try {
				const res = await getCatalogAnimeFn({
					data: { search: trimmed, perPage: 8 },
				});
				if (!cancelled) {
					setResults((res?.data ?? []).filter((a) => resolveAnimeAnilistId(a) !== null));
				}
			} catch {
				if (!cancelled) setResults([]);
			} finally {
				if (!cancelled) setSearching(false);
			}
		}, 260);
		return () => {
			cancelled = true;
			window.clearTimeout(timer);
		};
	}, [query]);

	const nextCurrentEp = currentMedia
		? (() => {
				const same = queue.filter((q) => q.anilistId === currentMedia.anilistId);
				const maxEp =
					same.length > 0
						? Math.max(...same.map((q) => q.episodeNumber))
						: currentMedia.episodeNumber;
				return Math.floor(maxEp) + 1;
			})()
		: null;

	const chosenSourceObj = sources.find((s) => s.id === selectedSourceId) ?? null;

	const handleQuickAddCurrent = async () => {
		if (!currentMedia || nextCurrentEp === null || adding) return;
		setAdding(true);
		try {
			await onAdd({
				anilistId: currentMedia.anilistId,
				episodeNumber: nextCurrentEp,
				animeTitle: currentMedia.animeTitle,
				animePoster: currentMedia.animePoster ?? undefined,
				preferredSourceId: currentMedia.preferredSourceId ?? undefined,
				preferredSourceName: currentMedia.preferredSourceName ?? undefined,
			});
			onClose();
		} finally {
			setAdding(false);
		}
	};

	const handleConfirmSelected = async () => {
		if (!selected || adding) return;
		const anilistId = resolveAnimeAnilistId(selected);
		const epNum = Number.parseFloat(episode.replace(",", "."));
		if (!anilistId || !Number.isFinite(epNum) || epNum <= 0 || epNum > 9999) {
			return;
		}
		setAdding(true);
		try {
			await onAdd({
				anilistId,
				episodeNumber: epNum,
				animeTitle: resolveAnimeDisplayTitle(selected),
				animePoster: resolveAnimePoster(selected),
				preferredSourceId: chosenSourceObj?.id ?? undefined,
				preferredSourceName: chosenSourceObj?.name ?? undefined,
			});
			onClose();
		} finally {
			setAdding(false);
		}
	};

	const parsedEp = Number.parseFloat(episode.replace(",", "."));
	const epValid = Number.isFinite(parsedEp) && parsedEp > 0 && parsedEp <= 9999;
	const maxEpisodesHint =
		selected && typeof selected.episodes === "number" && selected.episodes > 0
			? selected.episodes
			: null;

	return (
		<div
			data-no-panel-drag="true"
			className="absolute inset-x-2 top-[46px] bottom-[54px] z-40 flex flex-col overflow-hidden rounded-xl bg-[#121216]/98 p-2.5 shadow-[0_16px_48px_rgba(0,0,0,0.88)] backdrop-blur-2xl"
		>
			<div className="mb-2 flex shrink-0 items-center justify-between gap-2">
				<div className="flex min-w-0 items-center gap-1.5">
					{selected && (
						<button
							type="button"
							aria-label={t("wt.queue.backToSearch")}
							onClick={() => setSelected(null)}
							className="inline-flex size-5 shrink-0 items-center justify-center rounded-md text-zinc-400 hover:bg-white/[0.08] hover:text-white"
						>
							<ArrowLeft className="size-3" />
						</button>
					)}
					<span className="truncate text-[11.5px] font-semibold text-zinc-100">
						{selected ? t("wt.queue.episodeAndSource") : t("wt.queue.addTitle")}
					</span>
				</div>
				<button
					type="button"
					aria-label={t("common.close")}
					onClick={onClose}
					className="inline-flex size-5 shrink-0 items-center justify-center rounded-md text-zinc-500 hover:bg-white/[0.08] hover:text-zinc-200"
				>
					<X className="size-3.5" />
				</button>
			</div>

			{selected ? (
				<div className="flex min-h-0 flex-1 flex-col gap-2.5">
					<div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto">
						{/* Anime summary card (shrink-0 so title is never clipped) */}
						<div className="flex shrink-0 items-center gap-2.5 rounded-xl bg-white/[0.045] p-2">
							{resolveAnimePoster(selected) ? (
								<img
									src={resolveAnimePoster(selected)}
									alt=""
									loading="lazy"
									referrerPolicy="no-referrer"
									className="h-11 w-8 shrink-0 rounded-md object-cover"
								/>
							) : (
								<div className="flex h-11 w-8 shrink-0 items-center justify-center rounded-md bg-white/[0.06] text-zinc-400">
									<Tv className="size-3.5" />
								</div>
							)}
							<div className="min-w-0 flex-1">
								<p className="truncate text-xs font-semibold text-zinc-100">
									{resolveAnimeDisplayTitle(selected)}
								</p>
								{maxEpisodesHint && (
									<p className="mt-0.5 text-[10.5px] text-zinc-500 tabular-nums">
										{t("wt.queue.episodesCount", { count: maxEpisodesHint })}
									</p>
								)}
							</div>
						</div>

						{/* Minimalist 2-row form: Episode stepper + Source dropdown */}
						<div className="shrink-0 space-y-2">
							<div className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.045] px-2.5 py-1.5">
								<span className="text-[11px] font-medium text-zinc-400">
									{t("wt.queue.episodeLabel")}
								</span>
								<div className="flex items-center gap-1">
									<button
										type="button"
										aria-label={t("wt.queue.prevEpisode")}
										onClick={() => {
											const cur = Math.max(
												1,
												Math.floor(epValid ? parsedEp : 1) - 1,
											);
											setEpisode(String(cur));
										}}
										className="inline-flex size-6 items-center justify-center rounded-md bg-white/[0.06] text-zinc-200 transition-colors hover:bg-white/[0.14]"
									>
										<Minus className="size-3" />
									</button>
									<input
										type="number"
										min={1}
										max={maxEpisodesHint ?? 9999}
										step={1}
										value={episode}
										onChange={(e) => setEpisode(e.target.value)}
										onKeyDown={(e) => {
											if (e.key === "Enter") {
												e.preventDefault();
												void handleConfirmSelected();
											}
										}}
										className="h-6 w-12 rounded-md bg-white/[0.06] text-center text-xs font-semibold text-zinc-100 tabular-nums focus:bg-white/[0.11] focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
									/>
									<button
										type="button"
										aria-label={t("player.controls.nextEpisode")}
										onClick={() => {
											const next = Math.floor(epValid ? parsedEp : 0) + 1;
											const clamped = maxEpisodesHint
												? Math.min(maxEpisodesHint, next)
												: next;
											setEpisode(String(clamped));
										}}
										className="inline-flex size-6 items-center justify-center rounded-md bg-white/[0.06] text-zinc-200 transition-colors hover:bg-white/[0.14]"
									>
										<Plus className="size-3" />
									</button>
								</div>
							</div>

							{/* Minimalist single-line Source dropdown */}
							<div>
								<button
									type="button"
									aria-expanded={sourceMenuOpen}
									onClick={() => setSourceMenuOpen((prev) => !prev)}
									className="flex w-full items-center justify-between gap-2 rounded-xl bg-white/[0.045] px-2.5 py-2 text-left transition-colors hover:bg-white/[0.08]"
								>
									<span className="text-[11px] font-medium text-zinc-400">
										{t("wt.queue.sourceLabel")}
									</span>
									<span className="flex min-w-0 items-center gap-1 text-[11.5px] font-medium text-zinc-100">
										<span className="truncate">
											{chosenSourceObj?.name ?? t("wt.queue.sourceAuto")}
										</span>
										<ChevronDown
											className={cn(
												"size-3.5 shrink-0 text-zinc-400 transition-transform",
												sourceMenuOpen && "rotate-180",
											)}
										/>
									</span>
								</button>

								{sourceMenuOpen && (
									<div className="mt-1 max-h-32 space-y-0.5 overflow-y-auto rounded-xl bg-[#18181d] p-1 shadow-lg">
										<button
											type="button"
											onClick={() => {
												setSelectedSourceId("");
												setSourceMenuOpen(false);
											}}
											className={cn(
												"flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[11px] transition-colors",
												selectedSourceId === ""
													? "bg-white/[0.1] font-semibold text-white"
													: "text-zinc-300 hover:bg-white/[0.06]",
											)}
										>
											<span>{t("wt.queue.sourceAuto")}</span>
											{selectedSourceId === "" && (
												<Check className="size-3 shrink-0 text-zinc-200" />
											)}
										</button>
										{sources.map((src) => {
											const active = selectedSourceId === src.id;
											return (
												<button
													key={src.id}
													type="button"
													onClick={() => {
														setSelectedSourceId(src.id);
														setSourceMenuOpen(false);
													}}
													className={cn(
														"flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[11px] transition-colors",
														active
															? "bg-white/[0.1] font-semibold text-white"
															: "text-zinc-300 hover:bg-white/[0.06]",
													)}
												>
													<span className="truncate">{src.name}</span>
													{active && (
														<Check className="size-3 shrink-0 text-zinc-200" />
													)}
												</button>
											);
										})}
									</div>
								)}
							</div>
						</div>
					</div>

					<button
						type="button"
						disabled={!epValid || adding}
						onClick={() => void handleConfirmSelected()}
						className="inline-flex h-8 w-full shrink-0 items-center justify-center gap-1.5 rounded-xl bg-zinc-100 px-3 text-[11.5px] font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-40"
					>
						{adding ? (
							<Loader2 className="size-3.5 animate-spin" />
						) : (
							<Plus className="size-3.5" />
						)}
						{epValid
							? t("wt.queue.addEpConfirm", { ep: episode })
							: t("wt.queue.addEpConfirmEmpty")}
					</button>
				</div>
			) : (
				<div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
					{currentMedia && nextCurrentEp !== null && (
						<button
							type="button"
							disabled={adding}
							onClick={() => void handleQuickAddCurrent()}
							className="flex w-full shrink-0 items-center justify-between gap-2 rounded-lg bg-white/[0.06] px-2.5 py-1.5 text-left text-[11px] text-zinc-200 transition-colors hover:bg-white/[0.11] disabled:opacity-50"
						>
							<span className="min-w-0 truncate">
								{t("wt.queue.nextPrefix")}{" "}
								<strong className="font-semibold text-white">
									{currentMedia.animeTitle}
								</strong>
							</span>
							<span className="shrink-0 whitespace-nowrap rounded bg-white/[0.1] px-1.5 py-0.5 text-[10px] font-semibold text-zinc-100 tabular-nums">
								{t("wt.queue.plusEp", { ep: nextCurrentEp })}
							</span>
						</button>
					)}

					<div className="flex shrink-0 items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 py-1.5">
						<Search className="size-3.5 shrink-0 text-zinc-500" />
						<input
							type="text"
							autoFocus
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							placeholder={t("wt.queue.searchPlaceholder")}
							className="w-0 min-w-0 flex-1 bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
						/>
						{searching && (
							<Loader2 className="size-3 shrink-0 animate-spin text-zinc-400" />
						)}
					</div>

					<div
						className={cn(
							"min-h-0 flex-1 space-y-1 overflow-y-auto overflow-x-hidden",
							NO_SCROLLBAR,
						)}
					>
						{query.trim().length < 2 ? (
							<p className="py-5 text-center text-[11px] text-zinc-500">
								{t("wt.queue.searchPrompt")}
							</p>
						) : results.length === 0 && !searching ? (
							<p className="py-5 text-center text-[11px] text-zinc-500">
								{t("wt.queue.noResults")}
							</p>
						) : (
							results.map((anime) => {
								const title = resolveAnimeDisplayTitle(anime);
								const poster = resolveAnimePoster(anime);
								const id = resolveAnimeAnilistId(anime);
								return (
									<button
										key={String(id ?? title)}
										type="button"
										onClick={() => {
											setSelected(anime);
											setEpisode("1");
										}}
										className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/[0.08]"
									>
										{poster ? (
											<img
												src={poster}
												alt=""
												loading="lazy"
												referrerPolicy="no-referrer"
												className="h-9 w-6 shrink-0 rounded object-cover"
											/>
										) : (
											<div className="flex h-9 w-6 shrink-0 items-center justify-center rounded bg-white/[0.06] text-zinc-400">
												<Tv className="size-3" />
											</div>
										)}
										<div className="min-w-0 flex-1">
											<p className="truncate text-[11.5px] font-medium text-zinc-100">
												{title}
											</p>
											<p className="text-[10px] text-zinc-500 tabular-nums">
												{typeof anime.episodes === "number" &&
												anime.episodes > 0
													? t("wt.queue.epsShort", { count: anime.episodes })
													: t("wt.queue.chooseEp")}
											</p>
										</div>
										<ChevronRight className="size-3.5 shrink-0 text-zinc-500" />
									</button>
								);
							})
						)}
					</div>
				</div>
			)}
		</div>
	);
}

/** Live interactive poll card rendered cleanly above chat messages. */
export function RoomPollCard({
	poll,
	localPeerId,
	canClose,
	onVote,
	onClose,
}: {
	poll: RoomPollState;
	localPeerId: string;
	canClose: boolean;
	onVote: (optionIndex: number) => void;
	onClose: () => void;
}) {
	const { t } = useI18n();
	const voteEntries = Object.entries(poll.votes);
	const totalVotes = voteEntries.length;
	const myVote = poll.votes[localPeerId];

	return (
		<div className="mx-2.5 mb-1.5 rounded-xl bg-white/[0.045] p-2.5">
			<div className="mb-2 flex items-start justify-between gap-2">
				<div className="flex min-w-0 items-center gap-1.5">
					<BarChart3 className="size-3.5 shrink-0 text-zinc-300" />
					<p className="truncate text-[11.5px] font-semibold text-zinc-100">
						{poll.question}
					</p>
				</div>
				{canClose && (
					<button
						type="button"
						title={t("wt.poll.closeAria")}
						aria-label={t("wt.poll.closeAria")}
						onClick={onClose}
						className="inline-flex size-5 shrink-0 items-center justify-center rounded text-zinc-500 hover:bg-white/[0.08] hover:text-zinc-200"
					>
						<X className="size-3" />
					</button>
				)}
			</div>

			<div className="space-y-1">
				{poll.options.map((opt, idx) => {
					const count = voteEntries.filter(([, v]) => v === idx).length;
					const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
					const selected = myVote === idx;
					return (
						<button
							key={`${poll.id}-${idx}`}
							type="button"
							onClick={() => onVote(idx)}
							className={cn(
								"relative flex w-full items-center justify-between overflow-hidden rounded-lg px-2.5 py-1.5 text-left text-[11px] transition-colors",
								selected
									? "bg-white/[0.15] text-white"
									: "bg-white/[0.04] text-zinc-300 hover:bg-white/[0.08]",
							)}
						>
							<span
								aria-hidden="true"
								className="pointer-events-none absolute inset-y-0 left-0 bg-white/[0.08] transition-[width] duration-300"
								style={{ width: `${pct}%` }}
							/>
							<span className="relative z-10 truncate font-medium">{opt}</span>
							<span className="relative z-10 ml-2 shrink-0 text-[10px] text-zinc-400 tabular-nums">
								{count}
								{totalVotes > 0 ? ` · ${pct}%` : ""}
							</span>
						</button>
					);
				})}
			</div>
		</div>
	);
}

/** Safe React-only rich text renderer for spoilers, timestamps, and @mentions. */
export function RichMessageContent({
	text,
	peers,
	localPeerId,
	canSeek,
	onSeekTimestamp,
}: {
	text: string;
	peers: RoomPeer[];
	localPeerId: string;
	canSeek: boolean;
	onSeekTimestamp: (seconds: number) => void;
}) {
	const { t } = useI18n();
	const [revealedSpoilers, setRevealedSpoilers] = useState<
		Record<number, boolean>
	>({});
	const tokens = parseRichChatTokens(text, peers, localPeerId);

	return (
		<>
			{tokens.map((tok, i) => {
				if (tok.kind === "text") {
					return <span key={i}>{tok.text}</span>;
				}
				if (tok.kind === "spoiler") {
					const open = Boolean(revealedSpoilers[i]);
					return (
						<button
							key={i}
							type="button"
							title={
								open ? t("wt.spoiler.revealed") : t("wt.spoiler.revealHint")
							}
							onClick={() =>
								setRevealedSpoilers((prev) => ({ ...prev, [i]: !prev[i] }))
							}
							className={cn(
								"mx-0.5 inline rounded px-1.5 py-0.5 text-left transition-all",
								open
									? "bg-white/[0.08] text-zinc-100"
									: "bg-white/[0.16] text-transparent blur-[3px] hover:bg-white/[0.22] select-none",
							)}
						>
							{tok.text}
						</button>
					);
				}
				if (tok.kind === "timestamp") {
					return (
						<button
							key={i}
							type="button"
							disabled={!canSeek}
							title={
								canSeek
									? t("wt.timestamp.seekTo", { time: tok.label })
									: t("wt.timestamp.moment", { time: tok.label })
							}
							onClick={() => {
								if (canSeek) onSeekTimestamp(tok.seconds);
							}}
							className={cn(
								"mx-0.5 inline-flex items-center rounded bg-white/[0.09] px-1.5 py-0.5 font-mono text-[11px] font-medium text-zinc-100 tabular-nums",
								canSeek
									? "cursor-pointer hover:bg-white/[0.18]"
									: "cursor-default opacity-80",
							)}
						>
							{tok.label}
						</button>
					);
				}
				return (
					<span
						key={i}
						style={{ color: tok.accentColor }}
						className={cn(
							"rounded px-1 font-semibold",
							tok.isLocal && "bg-white/[0.1]",
						)}
					>
						@{tok.displayName}
					</span>
				);
			})}
		</>
	);
}

/**
 * Discord-style in-panel Media Picker:
 * - GIFs tab: real Tenor free-text search + anime reactions, zero scrollbars (minimalist arrows)
 * - Stickers tab: official Waluna mascot stickers (Chat or Floating on video)
 * - Imagem tab: upload straight from PC (re-encoded/verified) OR paste trusted HTTPS image link
 */
export function MascotStickerPicker({
	onSendChatEmote,
	onSendFloating,
	onSendMedia,
	onSendInlineMedia,
	onClose,
}: {
	onSendChatEmote: (emote: MascotEmoteId) => void;
	onSendFloating: (kind: FloatingReactionKind, value: string) => void;
	onSendMedia: (mediaUrl: string, caption?: string) => void;
	onSendInlineMedia: (inlineMediaB64: string, caption?: string) => void;
	onClose: () => void;
}) {
	const { t } = useI18n();
	const [tab, setTab] = useState<"gifs" | "stickers" | "image">("gifs");
	const [stickerMode, setStickerMode] = useState<"chat" | "float">("chat");

	// GIF Search state
	const [gifQuery, setGifQuery] = useState("");
	const [gifItems, setGifItems] = useState<RoomGifItem[]>([]);
	const [gifCategories, setGifCategories] = useState<RoomGifCategory[]>([]);
	const [gifLoading, setGifLoading] = useState(false);
	const catScrollRef = useRef<HTMLDivElement>(null);
	const [catScrollState, setCatScrollState] = useState({
		left: false,
		right: false,
	});

	// Safe Image (PC Upload + URL) state
	const fileInputRef = useRef<HTMLInputElement>(null);
	const [localEncodedB64, setLocalEncodedB64] = useState<string | null>(null);
	const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
	const [localFileName, setLocalFileName] = useState<string | null>(null);
	const [localEncoding, setLocalEncoding] = useState(false);
	const [localError, setLocalError] = useState<string | null>(null);
	const [imageUrlInput, setImageUrlInput] = useState("");
	const [imageCaption, setImageCaption] = useState("");
	const [previewFailed, setPreviewFailed] = useState(false);

	useEffect(() => {
		return () => {
			if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
		};
	}, [localPreviewUrl]);

	const syncCatArrows = () => {
		const el = catScrollRef.current;
		if (!el) return;
		setCatScrollState({
			left: el.scrollLeft > 4,
			right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
		});
	};

	useEffect(() => {
		if (tab !== "gifs") return;
		let cancelled = false;
		setGifLoading(true);
		const timer = window.setTimeout(async () => {
			try {
				const res = await searchRoomGifsApi(gifQuery, 14);
				if (!cancelled) {
					setGifItems(res.items ?? []);
					if (res.categories?.length) {
						setGifCategories(res.categories);
						window.requestAnimationFrame(syncCatArrows);
					}
				}
			} catch {
				if (!cancelled) setGifItems([]);
			} finally {
				if (!cancelled) setGifLoading(false);
			}
		}, gifQuery.trim() ? 300 : 0);
		return () => {
			cancelled = true;
			window.clearTimeout(timer);
		};
	}, [tab, gifQuery]);

	const handlePickLocalFile = async (file: File | undefined) => {
		if (!file) return;
		setLocalError(null);
		setLocalEncoding(true);
		try {
			const b64 = await encodeLocalImageFileForRoom(file);
			if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
			setLocalPreviewUrl(URL.createObjectURL(file));
			setLocalEncodedB64(b64);
			setLocalFileName(file.name);
			setImageUrlInput("");
		} catch (err) {
			setLocalEncodedB64(null);
			setLocalFileName(null);
			setLocalError(
				err instanceof Error ? err.message : t("wt.media.invalidOrTooLarge"),
			);
		} finally {
			setLocalEncoding(false);
		}
	};

	const validatedImageUrl = validateSafeRoomMediaUrl(imageUrlInput);
	const proxiedImagePreview = validatedImageUrl
		? resolveSafeRoomMediaProxyUrl(validatedImageUrl)
		: null;
	const hasInvalidImageInput =
		imageUrlInput.trim().length > 0 && !validatedImageUrl;

	return (
		<div
			data-no-panel-drag="true"
			className="absolute inset-x-2 top-[46px] bottom-[54px] z-40 flex flex-col overflow-hidden rounded-xl bg-[#121216]/98 p-2.5 shadow-[0_16px_48px_rgba(0,0,0,0.88)] backdrop-blur-2xl"
		>
			{/* Top segmented tabs */}
			<div className="mb-2 flex shrink-0 items-center justify-between gap-1.5">
				<div className="flex min-w-0 flex-1 rounded-lg bg-white/[0.05] p-0.5 text-[10.5px]">
					{(
						[
							["gifs", t("wt.picker.tabGifs")],
							["stickers", t("wt.picker.tabStickers")],
							["image", t("wt.picker.tabImage")],
						] as const
					).map(([id, label]) => (
						<button
							key={id}
							type="button"
							onClick={() => setTab(id)}
							className={cn(
								"flex-1 truncate rounded-md px-2 py-1 font-medium transition-colors",
								tab === id
									? "bg-white/[0.14] text-white"
									: "text-zinc-400 hover:text-zinc-200",
							)}
						>
							{label}
						</button>
					))}
				</div>
				<button
					type="button"
					aria-label={t("common.close")}
					onClick={onClose}
					className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-zinc-500 hover:bg-white/[0.08] hover:text-zinc-200"
				>
					<X className="size-3.5" />
				</button>
			</div>

			{/* TAB 1: GIFs Search (Discord-style, real Tenor search + minimalist arrows) */}
			{tab === "gifs" && (
				<div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
					<div className="flex shrink-0 items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 py-1.5">
						<Search className="size-3.5 shrink-0 text-zinc-500" />
						<input
							type="text"
							autoFocus
							value={gifQuery}
							onChange={(e) => setGifQuery(e.target.value)}
							placeholder={t("wt.picker.gifSearchPlaceholder")}
							className="w-0 min-w-0 flex-1 bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
						/>
						{gifQuery && (
							<button
								type="button"
								aria-label={t("wt.picker.clearSearch")}
								onClick={() => setGifQuery("")}
								className="shrink-0 text-zinc-500 hover:text-zinc-200"
							>
								<X className="size-3" />
							</button>
						)}
					</div>

					{gifCategories.length > 0 && (
						<div className="relative flex shrink-0 items-center gap-1">
							{catScrollState.left && (
								<button
									type="button"
									aria-label={t("wt.picker.scrollCatLeft")}
									onClick={() => {
										catScrollRef.current?.scrollBy({
											left: -130,
											behavior: "smooth",
										});
									}}
									className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-zinc-300 transition-colors hover:bg-white/[0.16] hover:text-white"
								>
									<ChevronLeft className="size-3" />
								</button>
							)}
							<div
								ref={catScrollRef}
								onScroll={syncCatArrows}
								className={cn(
									"flex min-w-0 flex-1 gap-1 overflow-x-auto",
									NO_SCROLLBAR,
								)}
							>
								{gifCategories.map((cat) => {
									const active =
										gifQuery.trim().toLowerCase() === cat.label.toLowerCase() ||
										gifQuery.trim().toLowerCase() === cat.id.toLowerCase();
									return (
										<button
											key={cat.id}
											type="button"
											onClick={() => setGifQuery(active ? "" : cat.label)}
											className={cn(
												"shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors",
												active
													? "bg-zinc-100 text-zinc-950"
													: "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]",
											)}
										>
											{cat.label}
										</button>
									);
								})}
							</div>
							{catScrollState.right && (
								<button
									type="button"
									aria-label={t("wt.picker.scrollCatRight")}
									onClick={() => {
										catScrollRef.current?.scrollBy({
											left: 130,
											behavior: "smooth",
										});
									}}
									className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-zinc-300 transition-colors hover:bg-white/[0.16] hover:text-white"
								>
									<ChevronRight className="size-3" />
								</button>
							)}
						</div>
					)}

					<div
						className={cn(
							"min-h-0 flex-1 overflow-y-auto overflow-x-hidden",
							NO_SCROLLBAR,
						)}
					>
						{gifLoading ? (
							<div className="flex h-full items-center justify-center py-8 text-zinc-400">
								<Loader2 className="size-4 animate-spin" />
							</div>
						) : gifItems.length === 0 ? (
							<p className="py-8 text-center text-[11px] text-zinc-500">
								{t("wt.picker.noGifs")}
							</p>
						) : (
							<div className="grid grid-cols-2 gap-1.5">
								{gifItems.map((item) => {
									const proxySrc = resolveSafeRoomMediaProxyUrl(
										item.previewUrl || item.url,
									);
									if (!proxySrc) return null;
									return (
										<button
											key={item.id}
											type="button"
											title={item.title}
											onClick={() => onSendMedia(item.url)}
											className="group relative aspect-[4/3] overflow-hidden rounded-lg bg-white/[0.04] transition-all hover:brightness-110 active:scale-[0.98]"
										>
											<img
												src={proxySrc}
												alt={item.title}
												loading="lazy"
												decoding="async"
												referrerPolicy="no-referrer"
												draggable={false}
												className="size-full object-cover"
											/>
											<span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/80 to-transparent px-1.5 py-1 text-left text-[9.5px] font-medium text-zinc-200 opacity-0 transition-opacity group-hover:opacity-100">
												{item.title}
											</span>
										</button>
									);
								})}
							</div>
						)}
					</div>
				</div>
			)}

			{/* TAB 2: Official Waluna Mascot Stickers & Floating Reactions */}
			{tab === "stickers" && (
				<div
					className={cn(
						"flex min-h-0 flex-1 flex-col overflow-y-auto",
						NO_SCROLLBAR,
					)}
				>
					<div className="mb-2 flex items-center justify-between gap-2">
						<span className="flex min-w-0 items-center gap-1 truncate text-[10.5px] font-medium text-zinc-400">
							<Sparkles className="size-3 shrink-0" />
							<span className="truncate">
								{stickerMode === "chat"
									? t("wt.picker.sendInChat")
									: t("wt.picker.screenReaction")}
							</span>
						</span>
						<div className="flex shrink-0 rounded-lg bg-white/[0.05] p-0.5 text-[10px]">
							<button
								type="button"
								onClick={() => setStickerMode("chat")}
								className={cn(
									"rounded-md px-2 py-0.5 font-medium transition-colors",
									stickerMode === "chat"
										? "bg-white/[0.14] text-white"
										: "text-zinc-400 hover:text-zinc-200",
								)}
							>
								{t("wt.picker.modeChat")}
							</button>
							<button
								type="button"
								onClick={() => setStickerMode("float")}
								className={cn(
									"rounded-md px-2 py-0.5 font-medium transition-colors",
									stickerMode === "float"
										? "bg-white/[0.14] text-white"
										: "text-zinc-400 hover:text-zinc-200",
								)}
							>
								{t("wt.picker.modeScreen")}
							</button>
						</div>
					</div>

					<div className="grid grid-cols-3 gap-1.5">
						{ALLOWED_MASCOT_EMOTES.map((emote) => {
							const emoteLabel = t(MASCOT_EMOTE_LABEL_KEY[emote.id]);
							return (
								<button
									key={emote.id}
									type="button"
									title={emoteLabel}
									onClick={() => {
										if (stickerMode === "chat") {
											onSendChatEmote(emote.id);
										} else {
											onSendFloating("emote", emote.id);
										}
									}}
									className="flex flex-col items-center gap-1 rounded-lg bg-white/[0.03] p-1.5 transition-colors hover:bg-white/[0.09] active:scale-95"
								>
									<img
										src={emote.src}
										alt={emoteLabel}
										width={36}
										height={36}
										draggable={false}
										className="size-9 object-contain"
									/>
									<span className="truncate text-[10px] text-zinc-400">
										{emoteLabel}
									</span>
								</button>
							);
						})}
					</div>

					{stickerMode === "float" && (
						<div className="mt-2 flex flex-wrap items-center justify-center gap-1 rounded-lg bg-white/[0.03] p-1.5">
							{ALLOWED_ROOM_REACTIONS.map((emoji) => (
								<button
									key={emoji}
									type="button"
									onClick={() => onSendFloating("emoji", emoji)}
									className="inline-flex size-7 items-center justify-center rounded-lg text-sm transition-transform hover:scale-110 hover:bg-white/[0.09]"
								>
									{emoji}
								</button>
							))}
						</div>
					)}
				</div>
			)}

			{/* TAB 3: Upload from PC (safe canvas re-encode + P2P RAM) OR trusted HTTPS link */}
			{tab === "image" && (
				<div
					className={cn(
						"flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto",
						NO_SCROLLBAR,
					)}
				>
					<input
						ref={fileInputRef}
						type="file"
						accept="image/png,image/jpeg,image/webp,image/gif"
						className="hidden"
						onChange={(e) => {
							void handlePickLocalFile(e.target.files?.[0]);
							e.target.value = "";
						}}
					/>

					<button
						type="button"
						disabled={localEncoding}
						onClick={() => fileInputRef.current?.click()}
						className="flex w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-white/[0.07] px-3 py-2 text-[11.5px] font-medium text-zinc-100 transition-colors hover:bg-white/[0.13] disabled:opacity-50"
					>
						{localEncoding ? (
							<Loader2 className="size-3.5 animate-spin" />
						) : (
							<Upload className="size-3.5" />
						)}
						<span>
							{localEncoding
								? t("wt.picker.processingImage")
								: localFileName
									? t("wt.picker.changeFile", { name: localFileName })
									: t("wt.picker.chooseFromPc")}
						</span>
					</button>

					{localError && (
						<p className="rounded-lg bg-red-500/12 px-2.5 py-1.5 text-[10.5px] text-red-300">
							{localError}
						</p>
					)}

					{localPreviewUrl && localEncodedB64 && (
						<div className="relative flex max-h-32 items-center justify-center overflow-hidden rounded-lg bg-black/40 p-1">
							<img
								src={localPreviewUrl}
								alt={t("wt.picker.localPreviewAlt")}
								draggable={false}
								className="max-h-28 rounded object-contain"
							/>
							<button
								type="button"
								aria-label={t("wt.picker.removeImageAria")}
								onClick={() => {
									setLocalEncodedB64(null);
									setLocalFileName(null);
									if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
									setLocalPreviewUrl(null);
								}}
								className="absolute right-1 top-1 inline-flex size-5 items-center justify-center rounded-full bg-black/70 text-zinc-300 hover:text-white"
							>
								<X className="size-3" />
							</button>
						</div>
					)}

					{!localEncodedB64 && (
						<>
							<div className="flex items-center gap-1.5 rounded-lg bg-white/[0.06] px-2.5 py-1.5">
								<ImageIcon className="size-3.5 shrink-0 text-zinc-500" />
								<input
									type="url"
									value={imageUrlInput}
									onChange={(e) => {
										setImageUrlInput(e.target.value);
										setPreviewFailed(false);
									}}
									placeholder={t("wt.picker.pasteUrlPlaceholder")}
									className="w-0 min-w-0 flex-1 bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
								/>
							</div>

							{hasInvalidImageInput && (
								<p className="rounded-lg bg-red-500/12 px-2.5 py-1.5 text-[10.5px] leading-snug text-red-300">
									{t("wt.picker.blockedUrlError")}
								</p>
							)}

							{proxiedImagePreview && !previewFailed && (
								<div className="relative flex max-h-28 items-center justify-center overflow-hidden rounded-lg bg-black/40 p-1">
									<img
										src={proxiedImagePreview}
										alt={t("wt.picker.previewAlt")}
										loading="lazy"
										referrerPolicy="no-referrer"
										draggable={false}
										onError={() => setPreviewFailed(true)}
										className="max-h-24 rounded object-contain"
									/>
								</div>
							)}
							{previewFailed && (
								<p className="text-[10.5px] text-amber-300/90">
									{t("wt.picker.signatureError")}
								</p>
							)}
						</>
					)}

					<input
						type="text"
						maxLength={200}
						value={imageCaption}
						onChange={(e) => setImageCaption(e.target.value)}
						placeholder={t("wt.picker.captionPlaceholder")}
						className="rounded-lg bg-white/[0.05] px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:bg-white/[0.08] focus:outline-none"
					/>

					<p className="flex items-center gap-1 text-[10px] text-zinc-500">
						<ShieldCheck className="size-3 shrink-0 text-zinc-400" />
						<span>{t("wt.picker.securityNote")}</span>
					</p>

					<button
						type="button"
						disabled={
							localEncoding ||
							(!localEncodedB64 && (!validatedImageUrl || previewFailed))
						}
						onClick={() => {
							if (localEncodedB64) {
								onSendInlineMedia(localEncodedB64, imageCaption.trim());
								return;
							}
							if (validatedImageUrl) {
								onSendMedia(validatedImageUrl, imageCaption.trim());
							}
						}}
						className="mt-auto inline-flex h-8 w-full shrink-0 items-center justify-center gap-1.5 rounded-lg bg-zinc-100 px-3 text-[11.5px] font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-40"
					>
						<SendHorizontal className="size-3" />
						{t("wt.picker.sendImage")}
					</button>
				</div>
			)}
		</div>
	);
}
