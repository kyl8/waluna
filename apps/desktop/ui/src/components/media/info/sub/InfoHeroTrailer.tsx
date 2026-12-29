import { useEffect, useRef, useState } from "react";
import { useYouTubeTrailer } from "@/components/anime-card/hooks/useYouTubeTrailer";
import { TrailerVolumeControl } from "@/components/anime-card/sub/TrailerVolumeControl";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const TRAILER_REVEAL_DELAY_MS = 2500;
const TRAILER_END_GUARD_SECONDS = 1.5;

interface InfoHeroTrailerProps {
	enabled: boolean;
	title: string;
	trailerId?: string;
}

export function InfoHeroTrailer({
	enabled,
	title,
	trailerId,
}: InfoHeroTrailerProps) {
	const { t } = useI18n();
	const [mounted, setMounted] = useState(false);
	const [showVideo, setShowVideo] = useState(false);
	const trailer = useYouTubeTrailer(enabled ? trailerId : undefined, {
		loop: false,
	});

	useEffect(() => {
		setMounted(true);
	}, []);

	const active = mounted && enabled && Boolean(trailer.trailerSrc);

	useEffect(() => {
		if (!active || trailer.playbackState !== "playing") {
			setShowVideo(false);
			return;
		}

		const timer = window.setTimeout(
			() => setShowVideo(true),
			TRAILER_REVEAL_DELAY_MS,
		);
		return () => window.clearTimeout(timer);
	}, [active, trailer.playbackState]);

	const replayTimerRef = useRef<number | null>(null);

	useEffect(() => {
		return () => {
			if (replayTimerRef.current !== null) {
				window.clearTimeout(replayTimerRef.current);
				replayTimerRef.current = null;
			}
		};
	}, []);

	useEffect(() => {
		if (trailer.playbackState !== "ended") return;

		setShowVideo(false);
		if (replayTimerRef.current !== null) {
			window.clearTimeout(replayTimerRef.current);
		}
		replayTimerRef.current = window.setTimeout(() => {
			replayTimerRef.current = null;
			trailer.replay();
		}, 250);
	}, [trailer.playbackState, trailer.replay]);

	useEffect(() => {
		const { currentTime, duration } = trailer.progress;
		if (
			!showVideo ||
			!duration ||
			duration - currentTime > TRAILER_END_GUARD_SECONDS
		) {
			return;
		}

		setShowVideo(false);
		if (replayTimerRef.current !== null) {
			window.clearTimeout(replayTimerRef.current);
		}
		replayTimerRef.current = window.setTimeout(() => {
			replayTimerRef.current = null;
			trailer.replay();
		}, 250);
	}, [showVideo, trailer.progress, trailer.replay]);

	if (!active || !trailer.trailerSrc) return null;

	return (
		<>
			<div
				className={cn(
					"pointer-events-none absolute inset-x-0 top-0 z-0 overflow-hidden opacity-0 transition-opacity duration-500",
					showVideo && "opacity-100",
				)}
				style={{ height: "100dvh", minHeight: "100%" }}
			>
				<div
					className="absolute left-1/2 top-1/2 aspect-video min-h-full min-w-full -translate-x-1/2 -translate-y-1/2"
					style={{ width: "max(100vw, calc(100vh * 16 / 9))" }}
				>
					<iframe
						ref={trailer.iframeRef}
						src={trailer.trailerSrc}
						title={t("infoPage.trailer.ambientPreviewTitle", { title })}
						allow="autoplay; encrypted-media"
						onLoad={trailer.handleIframeLoad}
						className="pointer-events-none absolute left-1/2 top-1/2 h-[calc(100%+220px)] w-[calc(100%+360px)] max-w-none -translate-x-1/2 -translate-y-1/2 border-0"
					/>
				</div>
				<div className="absolute inset-0 z-[1]" aria-hidden="true" />
			</div>
			{showVideo && trailer.playbackState === "playing" && (
				<TrailerVolumeControl
					muted={trailer.muted}
					volume={trailer.volume}
					title={title}
					className="bottom-4 right-6 sm:right-9"
					onToggleMute={trailer.toggleMute}
					onVolumeChange={trailer.setVolume}
				/>
			)}
		</>
	);
}
