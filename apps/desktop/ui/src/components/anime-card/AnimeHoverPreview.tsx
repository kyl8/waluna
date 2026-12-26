import {
	type CSSProperties,
	type FocusEvent,
	forwardRef,
	memo,
	useMemo,
} from "react";
import { useAnimeDetails } from "@/hooks/useAnimeDetails";
import { useActiveProfile } from "@/hooks/useProfiles";
import { cn } from "@/lib/utils";
import { normalizeAnimeData } from "@/server/anime-adapter";
import { useAnimeLibraryActions } from "./hooks/useAnimeLibraryActions";
import { PreviewBody } from "./sub/PreviewBody";
import { PreviewBodySkeleton } from "./sub/PreviewBodySkeleton";
import { PreviewMedia } from "./sub/PreviewMedia";
import type {
	AnimeCardData,
	NormalizedAnimeCardData,
} from "./types/anime-card.types";
import {
	mergeAnimeCardEnrichment,
	normalizeAnime,
} from "./utils/anime-card-utils";

interface AnimeHoverPreviewProps {
	anime: AnimeCardData;
	normalized: NormalizedAnimeCardData;
	isVisible: boolean;
	position: {
		top: number;
		left: number;
		width: number;
	};
	trailerPreviewsEnabled: boolean;
	onClose: () => void;
	onKeepOpen: () => void;
	onLeave: () => void;
	onPreviewBlur: (event: FocusEvent<HTMLDivElement>) => void;
	onWatch: (anime: AnimeCardData) => void;
}

const AnimeHoverPreviewBase = forwardRef<
	HTMLDivElement,
	AnimeHoverPreviewProps
>(
	(
		{
			anime,
			normalized,
			isVisible,
			position,
			trailerPreviewsEnabled,
			onClose,
			onKeepOpen,
			onLeave,
			onPreviewBlur,
			onWatch,
		},
		ref,
	) => {
		const activeProfile = useActiveProfile();
		const locale = activeProfile.data?.preferences.language || "pt-BR";
		const localeReady = !activeProfile.isPending;
		const details = useAnimeDetails(
			normalized.id,
			anime.sourceType,
			undefined,
			isVisible && localeReady,
			locale,
		);
		const resolvedDetail = useMemo(() => {
			if (!details.data?.data) return null;
			const detail = normalizeAnimeData(details.data);
			return String(detail.id) === normalized.id ? detail : null;
		}, [details.data, normalized.id]);
		const enrichedAnime = useMemo(() => {
			if (!resolvedDetail) return anime;
			return mergeAnimeCardEnrichment(anime, resolvedDetail);
		}, [anime, resolvedDetail]);
		const enrichedNormalized = useMemo(
			() => normalizeAnime(enrichedAnime),
			[enrichedAnime],
		);
		const library = useAnimeLibraryActions(enrichedNormalized, isVisible);
		const metadataUnavailable =
			localeReady &&
			details.isFetched &&
			!details.isFetching &&
			!resolvedDetail;
		const previewImage = enrichedNormalized.banner || enrichedNormalized.cover;
		const previewStyle = {
			transform: `translate(${position.left}px, ${position.top}px)`,
			width: position.width,
		} satisfies CSSProperties;
		return (
			<div
				ref={ref}
				data-waluna-preview="anime"
				tabIndex={-1}
				style={previewStyle}
				onMouseEnter={onKeepOpen}
				onMouseLeave={onLeave}
				onFocus={onKeepOpen}
				onBlur={onPreviewBlur}
				role="dialog"
				className={cn(
					"waluna-overlay-font fixed left-0 top-0 z-[9999] isolate flex flex-col overflow-hidden rounded-xl bg-zinc-950 text-zinc-100 shadow-2xl motion-safe:transition-[scale,opacity] motion-safe:duration-150 motion-safe:ease-out",
					isVisible
						? "pointer-events-auto opacity-100"
						: "pointer-events-none opacity-0 motion-safe:scale-[0.98]",
				)}
				aria-label={`${enrichedNormalized.title} preview`}
			>
				<PreviewMedia
					title={enrichedNormalized.title}
					trailerId={
						trailerPreviewsEnabled ? enrichedNormalized.trailerId : undefined
					}
					image={previewImage}
					loading={!previewImage && !resolvedDetail && !metadataUnavailable}
					onClose={onClose}
				/>

				{enrichedNormalized.title ? (
					<PreviewBody
						anime={enrichedAnime}
						normalized={enrichedNormalized}
						canUseLibrary={library.canUseLibrary}
						isFavorite={library.isFavorite}
						isPlanned={library.isPlanned}
						libraryPending={library.libraryPending}
						onWatch={onWatch}
						onToggleLiked={library.toggleLiked}
						onToggleSaved={library.toggleSaved}
					/>
				) : (
					<PreviewBodySkeleton />
				)}
			</div>
		);
	},
);

AnimeHoverPreviewBase.displayName = "AnimeHoverPreview";

export const AnimeHoverPreview = memo(AnimeHoverPreviewBase);
