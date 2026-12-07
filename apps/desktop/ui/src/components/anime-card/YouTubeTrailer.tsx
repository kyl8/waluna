import { memo } from "react";
import { cn } from "@/lib/utils";
import { useYouTubeTrailer } from "./hooks/useYouTubeTrailer";
import { TrailerBackdrop } from "./sub/TrailerBackdrop";
import { TrailerFrame } from "./sub/TrailerFrame";
import { TrailerVolumeControl } from "./sub/TrailerVolumeControl";

interface YouTubeTrailerProps {
	trailerId?: string;
	fallbackImage?: string;
	title: string;
	className?: string;
}

export const YouTubeTrailer = memo(
	({ trailerId, fallbackImage, title, className }: YouTubeTrailerProps) => {
		const trailer = useYouTubeTrailer(trailerId);

		return (
			<div
				className={cn(
					"relative h-full w-full overflow-hidden rounded-t bg-black",
					className,
				)}
			>
				<TrailerBackdrop fallbackImage={fallbackImage} />
				{trailer.trailerSrc && (
					<TrailerFrame
						frameRef={trailer.iframeRef}
						src={trailer.trailerSrc}
						title={`${title} trailer`}
						loaded={trailer.loaded}
						onLoad={trailer.handleIframeLoad}
					/>
				)}
				{trailer.hasTrailer && trailer.loaded && (
					<TrailerVolumeControl
						muted={trailer.muted}
						volume={trailer.volume}
						title={title}
						className="bottom-2 right-2"
						onToggleMute={trailer.toggleMute}
						onVolumeChange={trailer.setVolume}
					/>
				)}
			</div>
		);
	},
);

YouTubeTrailer.displayName = "YouTubeTrailer";
