import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
	type MouseEvent,
	memo,
	useCallback,
	useEffect,
	useMemo,
	useRef,
} from "react";
import { shouldLimitImagePreload } from "@/components/ui/optimized-image";
import { animeDetailsOptions } from "@/hooks/useAnimeDetails";
import { useActiveProfile } from "@/hooks/useProfiles";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useAnimePreview } from "./hooks/useAnimePreview";
import { AnimePoster } from "./sub/AnimePoster";
import { AnimePreviewPortal } from "./sub/AnimePreviewPortal";
import type { AnimeCardData, AnimeCardProps } from "./types/anime-card.types";
import { normalizeAnime } from "./utils/anime-card-utils";

export type { AnimeCardData } from "./types/anime-card.types";

export const AnimeCard = memo(
	({
		anime,
		rank,
		sourceOverride,
		className,
		trailerPreviewsEnabled = true,
		eagerPoster = false,
		onWatch,
	}: AnimeCardProps) => {
		const navigate = useNavigate();
		const queryClient = useQueryClient();
		const activeProfile = useActiveProfile();
		const { t, locale: uiLocale } = useI18n();
		const locale = activeProfile.data?.preferences.language || uiLocale;
		const prefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
		const preview = useAnimePreview();
		const normalized = useMemo(
			() => normalizeAnime(anime, rank, uiLocale),
			[anime, rank, uiLocale],
		);
		const source = sourceOverride || anime.sourceType || "anilist";
		const cancelPrefetch = useCallback(() => {
			if (!prefetchTimerRef.current) return;
			clearTimeout(prefetchTimerRef.current);
			prefetchTimerRef.current = null;
		}, []);
		useEffect(() => cancelPrefetch, [cancelPrefetch]);
		const schedulePreviewIntent = useCallback(() => {
			preview.openPreview();
			cancelPrefetch();
			if (activeProfile.isPending) return;
			prefetchTimerRef.current = setTimeout(() => {
				void queryClient.prefetchQuery(
					animeDetailsOptions(normalized.id, source, undefined, true, locale),
				);
			}, 90);
		}, [
			activeProfile.isPending,
			cancelPrefetch,
			locale,
			normalized.id,
			preview.openPreview,
			queryClient,
			source,
		]);
		const handleLeave = useCallback(() => {
			cancelPrefetch();
			preview.scheduleClose();
		}, [cancelPrefetch, preview.scheduleClose]);
		const infoSearch = useMemo(
			() => (source === "anilist" ? { source: "anilist" as const } : {}),
			[source],
		);
		const infoParams = useMemo(() => ({ id: normalized.id }), [normalized.id]);
		const allowIntentPreload = useMemo(() => !shouldLimitImagePreload(), []);
		const handleClick = useCallback(
			(event: MouseEvent<HTMLAnchorElement>) => {
				if (!onWatch) return;
				event.preventDefault();
				onWatch(anime as AnimeCardData);
			},
			[anime, onWatch],
		);
		const handleWatch = useCallback(
			(selectedAnime: AnimeCardData) => {
				preview.closePreview();
				if (onWatch) {
					onWatch(selectedAnime);
					return;
				}
				void navigate({
					to: "/info/$id",
					params: infoParams,
					search: infoSearch,
				});
			},
			[navigate, onWatch, preview.closePreview, infoParams, infoSearch],
		);

		return (
			<article
				className={cn("group relative w-full rounded-xl", className)}
				style={
					eagerPoster
						? undefined
						: {
								contentVisibility: "auto",
								containIntrinsicSize: "auto 260px",
							}
				}
			>
				<Link
					ref={preview.anchorRef}
					to="/info/$id"
					params={infoParams}
					search={infoSearch}
					preload={allowIntentPreload ? "intent" : false}
					preloadDelay={650}
					onClick={handleClick}
					onMouseEnter={schedulePreviewIntent}
					onMouseLeave={handleLeave}
					onFocus={schedulePreviewIntent}
					onBlur={preview.handleBlur}
					onKeyDown={preview.handleCardKeyDown}
					className="group/poster relative block overflow-hidden rounded-xl text-left outline-none ring-offset-background after:pointer-events-none after:absolute after:inset-0 after:bg-zinc-950/35 after:opacity-0 after:transition-opacity after:duration-200 hover:after:opacity-100 aria-expanded:after:opacity-100 focus-visible:ring-2 focus-visible:ring-zinc-100/70 focus-visible:ring-offset-2 motion-reduce:after:transition-none"
					aria-label={t("animeCard.openAria", { title: normalized.title })}
					aria-expanded={preview.previewVisible}
					aria-haspopup="dialog"
				>
					<AnimePoster
						eager={eagerPoster}
						cover={normalized.cover}
						title={normalized.title}
						rank={rank}
					/>
				</Link>
				<AnimePreviewPortal
					anime={anime}
					normalized={normalized}
					preview={preview}
					trailerPreviewsEnabled={trailerPreviewsEnabled}
					onWatch={handleWatch}
				/>
			</article>
		);
	},
);

AnimeCard.displayName = "AnimeCard";
