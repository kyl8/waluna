import { lazy, memo, Suspense } from "react";
import { MpvLoadingStage } from "./mpv/mpv-loading-stage";
import type { PlayerProps } from "./player-contract";

export type { PlayerProps } from "./player-contract";

const MpvPlayer = lazy(() =>
	import("./mpv/mpv-player").then((module) => ({ default: module.MpvPlayer })),
);

function getStablePlayerKey(src: PlayerProps["src"]): string {
	if (typeof src === "string") return src;
	if (Array.isArray(src)) {
		const first = src[0];
		return typeof first === "string" ? first : (first?.src ?? "");
	}
	return src?.src ?? "";
}

export const AnimePlayer = memo(function AnimePlayer(props: PlayerProps) {
	const playerKey = getStablePlayerKey(props.src) || String(props.currentEpisodeIndex ?? 0);
	return (
		<Suspense
			fallback={
				<MpvLoadingStage
					onBack={props.onBack}
					imageSrc={props.loadingImageSrc}
					title={props.title}
					logo={props.logo}
					episodeTitle={props.episodeTitle}
					poster={props.poster}
				/>
			}
		>
			<MpvPlayer key={playerKey} {...props} />
		</Suspense>
	);
});

AnimePlayer.displayName = "AnimePlayer";
