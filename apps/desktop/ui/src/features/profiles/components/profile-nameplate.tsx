import { memo, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useProfileCosmeticsSettings } from "@/hooks/useProfileCustomizations";
import { cn } from "@/lib/utils";
import {
	type ResolvedNameplate,
	resolveCosmeticAssetUrl,
} from "@/server/cosmetics";

export interface ProfileNameplateLike {
	url?: string | null;
	staticUrl?: string | null;
	paletteColor?: string | null;
	isVideo?: boolean;
	animated?: boolean;
}

interface ProfileNameplateProps {
	nameplate?: ResolvedNameplate | ProfileNameplateLike | null;
	/** Keep animating even when animate_cosmetics_on_hover_only is enabled (still respects prefers-reduced-motion). */
	alwaysAnimate?: boolean;
	/** Force static preview while idle and animate only on hover (used by picker grids for 60fps scrolling). */
	animateOnHoverOnly?: boolean;
	className?: string;
	children: ReactNode;
}

type MediaStage = "img" | "video" | "static-fallback" | "failed";

function hexToRgba(hex: string | null | undefined, alpha: number): string {
	const clean = (hex ?? "").trim();
	if (/^#[0-9a-fA-F]{6}$/.test(clean)) {
		const r = Number.parseInt(clean.slice(1, 3), 16);
		const g = Number.parseInt(clean.slice(3, 5), 16);
		const b = Number.parseInt(clean.slice(5, 7), 16);
		return `rgba(${r}, ${g}, ${b}, ${alpha})`;
	}
	return `rgba(161, 161, 170, ${alpha})`;
}

const ART_MASK_STYLE = {
	WebkitMaskImage:
		"linear-gradient(to right, transparent 0%, rgba(0,0,0,0.42) 30%, rgba(0,0,0,0.92) 70%, rgba(0,0,0,0.85) 100%)",
	maskImage:
		"linear-gradient(to right, transparent 0%, rgba(0,0,0,0.42) 30%, rgba(0,0,0,0.92) 70%, rgba(0,0,0,0.85) 100%)",
} as const;

/**
 * Borderless 16:3 animated Nameplate background strip.
 * - Complete visual removal & zero network requests when `enable_profile_cosmetics` is OFF.
 * - Soft feathered translucent gradient with zero harsh box border.
 * - Supports APNG / WebP / GIF (`<img>`) and WebM (`<video>`), auto-promoting to `<video>` if an
 *   extensionless cached asset URL (`/api/v1/cosmetics/assets/<hash>`) serves `video/webm`.
 */
export const ProfileNameplate = memo(function ProfileNameplate({
	nameplate,
	alwaysAnimate = false,
	animateOnHoverOnly = false,
	className,
	children,
}: ProfileNameplateProps) {
	const {
		enableProfileCosmetics,
		animateCosmeticsOnHoverOnly,
		prefersReducedMotion,
	} = useProfileCosmeticsSettings();
	const [hovered, setHovered] = useState(false);
	const videoRef = useRef<HTMLVideoElement | null>(null);

	const active = enableProfileCosmetics ? nameplate : null;
	const animatedUrl = useMemo(
		() => (active?.url ? resolveCosmeticAssetUrl(active.url) : undefined),
		[active?.url],
	);
	const staticUrl = useMemo(
		() =>
			active?.staticUrl ? resolveCosmeticAssetUrl(active.staticUrl) : undefined,
		[active?.staticUrl],
	);

	const knownVideo = useMemo(() => {
		if (!active) return false;
		if (active.isVideo) return true;
		const clean = (active.url ?? "").split("?")[0].toLowerCase();
		return clean.endsWith(".webm");
	}, [active]);

	const hoverGateActive =
		!alwaysAnimate && (animateOnHoverOnly || animateCosmeticsOnHoverOnly);
	const shouldPauseAnimation =
		prefersReducedMotion || (hoverGateActive && !hovered);

	const usingStaticIdle = Boolean(shouldPauseAnimation && staticUrl);
	// In hover-only picker grids, avoid mounting idle <video> decoders even if staticUrl is absent.
	const deferVideoUntilHover = Boolean(hoverGateActive && !hovered && knownVideo && !staticUrl);
	const initialStage: MediaStage = usingStaticIdle
		? "img"
		: knownVideo
			? "video"
			: "img";

	const [stage, setStage] = useState<MediaStage>(initialStage);

	const effectiveSrc = usingStaticIdle
		? staticUrl
		: stage === "static-fallback"
			? staticUrl
			: animatedUrl;

	useEffect(() => {
		setStage(initialStage);
	}, [animatedUrl, staticUrl, initialStage]);

	const renderVideo = Boolean(
		!usingStaticIdle && !deferVideoUntilHover && stage === "video" && effectiveSrc,
	);

	useEffect(() => {
		const el = videoRef.current;
		if (!el) return;
		if (shouldPauseAnimation) {
			el.pause?.();
			return;
		}
		const resume = () => {
			if (document.visibilityState === "hidden") return;
			if (el.paused) {
				void el.play?.()?.catch?.(() => {});
			}
		};
		resume();
		window.addEventListener("focus", resume);
		window.addEventListener("waluna:window-focus", resume);
		window.addEventListener("waluna:desktop-shown", resume);
		document.addEventListener("visibilitychange", resume);
		return () => {
			window.removeEventListener("focus", resume);
			window.removeEventListener("waluna:window-focus", resume);
			window.removeEventListener("waluna:desktop-shown", resume);
			document.removeEventListener("visibilitychange", resume);
		};
	}, [shouldPauseAnimation, renderVideo]);

	const handleImgError = () => {
		if (usingStaticIdle) {
			// Static PNG missing/broken: try animated image or video
			if (animatedUrl) {
				setStage(knownVideo ? "video" : "failed");
			} else {
				setStage("failed");
			}
			return;
		}
		if (stage === "img" && animatedUrl) {
			// Extensionless `/api/v1/cosmetics/assets/<hash>` may serve `video/webm`: promote to <video>
			setStage("video");
			return;
		}
		setStage("failed");
	};

	const handleVideoError = () => {
		if (staticUrl && stage === "video") {
			setStage("static-fallback");
			return;
		}
		setStage("failed");
	};

	const showLayer =
		enableProfileCosmetics &&
		Boolean(effectiveSrc) &&
		stage !== "failed" &&
		!deferVideoUntilHover;

	const gradientBg =
		enableProfileCosmetics && Boolean(effectiveSrc) && stage !== "failed"
			? `linear-gradient(90deg, rgba(16, 16, 20, 0.36) 0%, rgba(16, 16, 20, 0.18) 46%, ${hexToRgba(active?.paletteColor, 0.22)} 100%)`
			: undefined;

	return (
		<div
			onMouseEnter={hoverGateActive ? () => setHovered(true) : undefined}
			onMouseLeave={hoverGateActive ? () => setHovered(false) : undefined}
			style={gradientBg ? { backgroundImage: gradientBg } : undefined}
			className={cn(
				"waluna-nameplate relative overflow-hidden [contain:paint]",
				className,
			)}
		>
			{showLayer && effectiveSrc && (
				<>
					{renderVideo ? (
						<video
							ref={videoRef}
							src={effectiveSrc}
							preload="metadata"
							autoPlay={!shouldPauseAnimation}
							loop
							muted
							playsInline
							aria-hidden="true"
							onError={handleVideoError}
							style={ART_MASK_STYLE}
							className="pointer-events-none absolute inset-y-0 right-0 h-full w-[78%] transform-gpu select-none object-cover object-right opacity-80"
						/>
					) : (
						<img
							src={effectiveSrc}
							alt=""
							aria-hidden="true"
							draggable={false}
							loading="lazy"
							decoding="async"
							onError={handleImgError}
							style={ART_MASK_STYLE}
							className="pointer-events-none absolute inset-y-0 right-0 h-full w-[78%] transform-gpu select-none object-cover object-right opacity-80"
						/>
					)}
					{/* Subtle left readability veil without opaque box edge */}
					<span
						aria-hidden="true"
						className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#09090b]/58 via-[#09090b]/18 to-transparent"
					/>
				</>
			)}
			<div className="relative z-10">{children}</div>
		</div>
	);
});
