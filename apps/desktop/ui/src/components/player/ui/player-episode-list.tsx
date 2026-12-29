import { useVirtualizer } from "@tanstack/react-virtual";
import { BookOpen, Check } from "lucide-react";
import {
	type CSSProperties,
	type Ref,
	useEffect,
	useMemo,
	useRef,
} from "react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { Episode } from "../player-types";

interface PlayerEpisodeListProps {
	episodes: Episode[];
	currentEpisodeIndex: number;
	focusEpisodeIndex?: number;
	title?: string;
	visible: boolean;
	onSelect?: (episode: Episode, index: number) => void;
	onClose?: () => void;
}

const EPISODE_VIRTUALIZATION_THRESHOLD = 80;

function cleanDescription(value?: string) {
	const cleaned = String(value || "")
		.replace(/<[^>]*>/g, " ")
		.replace(/\s+/g, " ")
		.trim();
	if (!cleaned || /^no description available\.?$/i.test(cleaned)) return "";
	return cleaned;
}

function normalizeTitle(value: string) {
	return value
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^\w]+/g, " ")
		.trim();
}

function episodeTitleParts(episode: Episode, fallback: string) {
	const number = episode.numberDisplay || String(episode.number);
	const title = String(episode.title || "").trim();
	if (!title) return { label: "", title: fallback };

	const normalizedTitle = normalizeTitle(title);
	const normalizedFallback = normalizeTitle(fallback);
	const normalizedPt = normalizeTitle(`Episódio ${number}`);
	const normalizedEnglish = normalizeTitle(`Episode ${number}`);
	const normalizedNumber = normalizeTitle(number);
	const isGeneratedTitle =
		normalizedTitle === normalizedFallback ||
		normalizedTitle === normalizedPt ||
		normalizedTitle === normalizedEnglish ||
		normalizedTitle === normalizedNumber;

	return isGeneratedTitle
		? { label: "", title: fallback }
		: { label: fallback, title };
}

export function PlayerEpisodeList({
	episodes,
	currentEpisodeIndex,
	focusEpisodeIndex,
	title,
	visible,
	onSelect,
}: PlayerEpisodeListProps) {
	const { t } = useI18n();
	const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
	const scrollRef = useRef<HTMLDivElement>(null);
	const shouldVirtualize = episodes.length > EPISODE_VIRTUALIZATION_THRESHOLD;
	const virtualizer = useVirtualizer({
		count: episodes.length,
		getScrollElement: () => scrollRef.current,
		estimateSize: () => 54,
		overscan: 5,
		enabled: shouldVirtualize,
	});
	const activeFocusIndex = useMemo(() => {
		const next = Number.isFinite(Number(focusEpisodeIndex))
			? Number(focusEpisodeIndex)
			: currentEpisodeIndex;
		return Math.max(0, Math.min(episodes.length - 1, next));
	}, [currentEpisodeIndex, episodes.length, focusEpisodeIndex]);

	useEffect(() => {
		if (!visible || episodes.length === 0) return;
		const timeout = window.setTimeout(() => {
			if (shouldVirtualize) {
				virtualizer.scrollToIndex(activeFocusIndex, {
					align: "center",
					behavior: "smooth",
				});
			} else {
				itemRefs.current[activeFocusIndex]?.scrollIntoView({
					block: "center",
					behavior: "smooth",
				});
			}
		}, 120);
		return () => window.clearTimeout(timeout);
	}, [
		activeFocusIndex,
		episodes.length,
		shouldVirtualize,
		virtualizer,
		visible,
	]);

	return (
		<section
			aria-label={t("player.episodes.listAria")}
			data-visible={visible ? "true" : "false"}
			className={cn(
				"relative h-full w-full",
				"flex flex-col overflow-hidden rounded-lg",
				"border border-white/5 bg-zinc-950/95 text-zinc-100 shadow-2xl",
			)}
		>
			<div className="flex h-10 shrink-0 items-center gap-2 px-3 text-sm font-medium text-zinc-400">
				<BookOpen className="size-3.5" />
				<span className="min-w-0 truncate">
					{title || t("player.episodes.seasonDefault")}
				</span>
			</div>

			<div
				ref={scrollRef}
				className={cn(
					"episode-source-scrollbar min-h-0 flex-1 overflow-y-auto px-2 pb-2",
					!shouldVirtualize && "space-y-1",
				)}
				data-virtualized-player-episodes={shouldVirtualize ? "true" : "false"}
			>
				{shouldVirtualize ? (
					<div
						className="relative w-full"
						style={{ height: `${virtualizer.getTotalSize()}px` }}
					>
						{virtualizer.getVirtualItems().map((virtualRow) => {
							const episode = episodes[virtualRow.index];
							if (!episode) return null;
							return (
								<div
									key={episode.id}
									ref={virtualizer.measureElement}
									data-index={virtualRow.index}
									className="absolute left-0 top-0 w-full pb-1"
									style={{
										transform: `translateY(${virtualRow.start}px)`,
									}}
								>
									<PlayerEpisodeButton
										episode={episode}
										index={virtualRow.index}
										isCurrent={virtualRow.index === currentEpisodeIndex}
										onSelect={onSelect}
									/>
								</div>
							);
						})}
					</div>
				) : (
					episodes.map((episode, index) => (
						<PlayerEpisodeButton
							key={episode.id}
							episode={episode}
							index={index}
							isCurrent={index === currentEpisodeIndex}
							buttonRef={(node) => {
								itemRefs.current[index] = node;
							}}
							onSelect={onSelect}
						/>
					))
				)}
			</div>
		</section>
	);
}

function PlayerEpisodeButton({
	episode,
	index,
	isCurrent,
	buttonRef,
	onSelect,
}: {
	episode: Episode;
	index: number;
	isCurrent: boolean;
	buttonRef?: Ref<HTMLButtonElement>;
	onSelect?: (episode: Episode, index: number) => void;
}) {
	const { t } = useI18n();
	const description = cleanDescription(episode.description);
	const number = episode.numberDisplay || String(episode.number);
	const titleParts = episodeTitleParts(
		episode,
		t("player.episodes.episodeNumber", { number }),
	);

	return (
		<button
			ref={buttonRef}
			type="button"
			onClick={() => onSelect?.(episode, index)}
			className={cn(
				"player-episode-item-reveal",
				"group/episode relative w-full overflow-hidden rounded-md text-left",
				"transition-[height,transform,background-color] duration-300 ease-out focus-visible:outline-none",
				"h-[50px] bg-zinc-900/70 hover:h-32 hover:bg-zinc-800/80 focus-visible:h-32 focus-visible:bg-zinc-800/80",
			)}
			style={
				{
					"--player-episode-delay": `${Math.min(index, 10) * 28}ms`,
				} as CSSProperties
			}
		>
			{episode.image ? (
				<OptimizedImage
					src={episode.image}
					alt=""
					variant="episode"
					className="absolute inset-0 size-full"
					imgClassName="opacity-55 transition-transform duration-500 ease-out group-hover/episode:scale-[1.025] group-focus-visible/episode:scale-[1.025]"
				/>
			) : (
				<div className="absolute inset-0 bg-zinc-900" />
			)}
			<div className="absolute inset-0 bg-black/45" />

			<div className="relative z-10 flex h-full min-w-0 flex-col px-3 py-2">
				<div className="flex min-w-0 items-start gap-2">
					<div className="min-w-0 flex-1">
						{titleParts.label && (
							<div className="text-[11px] font-medium leading-none text-zinc-400">
								{titleParts.label}
							</div>
						)}
						<div
							title={titleParts.title}
							className={cn(
								"line-clamp-1 text-sm font-semibold leading-tight text-white",
								"group-hover/episode:line-clamp-2 group-focus-visible/episode:line-clamp-2",
								titleParts.label && "mt-1",
							)}
						>
							{titleParts.title}
						</div>
					</div>
					{isCurrent && (
						<Check size={14} className="mt-0.5 shrink-0 text-emerald-400" />
					)}
				</div>

				{description && (
					<p
						className={cn(
							"mt-2 max-h-0 overflow-hidden text-xs leading-snug text-zinc-300/90 opacity-0 transition-[max-height,opacity] duration-300 line-clamp-3",
							"group-hover/episode:max-h-14 group-hover/episode:opacity-100 group-focus-visible/episode:max-h-14 group-focus-visible/episode:opacity-100",
						)}
					>
						{description}
					</p>
				)}
			</div>
		</button>
	);
}
