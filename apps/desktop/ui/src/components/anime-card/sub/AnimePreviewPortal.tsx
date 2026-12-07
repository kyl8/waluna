import { lazy, Suspense } from "react";
import { createPortal } from "react-dom";
import type { AnimePreviewState } from "../hooks/useAnimePreview";
import type {
	AnimeCardData,
	NormalizedAnimeCardData,
} from "../types/anime-card.types";

interface AnimePreviewPortalProps {
	anime: AnimeCardData;
	normalized: NormalizedAnimeCardData;
	preview: AnimePreviewState;
	trailerPreviewsEnabled: boolean;
	onWatch: (anime: AnimeCardData) => void;
}

const AnimeHoverPreview = lazy(() =>
	import("../AnimeHoverPreview").then((module) => ({
		default: module.AnimeHoverPreview,
	})),
);

export function AnimePreviewPortal({
	anime,
	normalized,
	preview,
	trailerPreviewsEnabled,
	onWatch,
}: AnimePreviewPortalProps) {
	if (!preview.renderPreview || typeof document === "undefined") return null;
	return createPortal(
		<Suspense fallback={null}>
			<AnimeHoverPreview
				ref={preview.previewRef}
				anime={anime}
				normalized={normalized}
				isVisible={preview.previewVisible}
				position={preview.position}
				trailerPreviewsEnabled={trailerPreviewsEnabled}
				onClose={preview.closePreview}
				onKeepOpen={preview.keepOpen}
				onLeave={preview.scheduleClose}
				onPreviewBlur={preview.handleBlur}
				onWatch={onWatch}
			/>
		</Suspense>,
		document.body,
	);
}
