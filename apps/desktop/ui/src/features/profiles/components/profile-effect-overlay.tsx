import {
	type CSSProperties,
	memo,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { useProfileCosmeticsSettings } from "@/hooks/useProfileCustomizations";
import { cn } from "@/lib/utils";
import {
	resolveCosmeticAssetUrl,
	type ResolvedProfileEffect,
	type ResolvedProfileEffectLayer,
} from "@/server/cosmetics";

export interface ProfileEffectOverlayProps {
	effect?: ResolvedProfileEffect | null;
	/** Controls whether the multi-layer intro -> loop timeline is actively playing. */
	active?: boolean;
	/** Keep animating even when animate_cosmetics_on_hover_only is enabled (still respects OS reduced-motion). */
	alwaysAnimate?: boolean;
	/** Force static preview unless `hovered` or `active` triggers playback (used in picker grids). */
	animateOnHoverOnly?: boolean;
	/** External hover flag from the parent card/surface. */
	hovered?: boolean;
	/** Softly feather all outer edges (top/left/right/bottom) for borderless floating surfaces like the Waluna Profile header. */
	featherEdges?: boolean;
	/** Increment to cleanly replay the intro -> loop sequence from frame 0. */
	replayKey?: number;
	className?: string;
}

interface ActiveLayerInstance {
	key: string;
	src: string;
	isBlob: boolean;
	zOrder: number;
}

const FEATHER_EDGES_MASK: CSSProperties = {
	WebkitMaskImage:
		"linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,1) 6%, rgba(0,0,0,1) 76%, rgba(0,0,0,0) 100%), linear-gradient(to right, rgba(0,0,0,0) 0%, rgba(0,0,0,1) 9%, rgba(0,0,0,1) 91%, rgba(0,0,0,0) 100%)",
	WebkitMaskComposite: "source-in",
	maskImage:
		"linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,1) 6%, rgba(0,0,0,1) 76%, rgba(0,0,0,0) 100%), linear-gradient(to right, rgba(0,0,0,0) 0%, rgba(0,0,0,1) 9%, rgba(0,0,0,1) 91%, rgba(0,0,0,0) 100%)",
	maskComposite: "intersect",
};

// In-memory LRU Blob cache so every APNG/WebP cycle creates a fresh `blob:` URL
// that ALWAYS starts cleanly from frame 0 without re-downloading over HTTP.
const MAX_CACHED_EFFECT_BLOBS = 40;
const effectBlobCache = new Map<string, Promise<Blob | null>>();

function fetchLayerBlob(url: string): Promise<Blob | null> {
	if (typeof window === "undefined" || typeof fetch === "undefined") {
		return Promise.resolve(null);
	}
	const existing = effectBlobCache.get(url);
	if (existing) {
		// Refresh LRU order
		effectBlobCache.delete(url);
		effectBlobCache.set(url, existing);
		return existing;
	}

	const promise = fetch(url, { mode: "cors", credentials: "omit" })
		.then((res) => (res.ok ? res.blob() : null))
		.catch(() => null);

	effectBlobCache.set(url, promise);
	if (effectBlobCache.size > MAX_CACHED_EFFECT_BLOBS) {
		const oldestKey = effectBlobCache.keys().next().value;
		if (oldestKey) effectBlobCache.delete(oldestKey);
	}
	return promise;
}

function appendRestartNonce(url: string, nonce: number): string {
	return `${url}${url.includes("?") ? "&" : "?"}_=${nonce}`;
}

function revokeIfBlob(src: string, isBlob: boolean) {
	if (isBlob && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
		try {
			URL.revokeObjectURL(src);
		} catch {
			// Ignore already-revoked URLs
		}
	}
}

/**
 * Multi-layer animated Profile Effect overlay matching Discord's exact timeline engine:
 * - Fetches each layer Blob once (from local core/ disk cache or CDN) and mints a fresh
 *   `blob:` URL per cycle so single-play APNGs (`num_plays = 1`) ALWAYS start from frame 0
 *   with zero HTTP re-downloads and zero frozen last-frame bugs.
 * - Honors exact Discord timing (`startMs`, `durationMs`, `loop`, `loopDelayMs`, `zOrder`).
 * - Completely unmounts (zero DOM nodes, zero network requests) when `enable_profile_cosmetics` is OFF.
 * - Renders `reducedMotionUrl` / `staticUrl` when reduced-motion or idle hover-only mode is active.
 */
export const ProfileEffectOverlay = memo(function ProfileEffectOverlay({
	effect,
	active = true,
	alwaysAnimate = false,
	animateOnHoverOnly = false,
	hovered = false,
	featherEdges = false,
	replayKey = 0,
	className,
}: ProfileEffectOverlayProps) {
	const {
		enableProfileCosmetics,
		animateCosmeticsOnHoverOnly,
		prefersReducedMotion,
	} = useProfileCosmeticsSettings();

	const resolvedLayers = useMemo<ResolvedProfileEffectLayer[]>(() => {
		if (!enableProfileCosmetics || !effect?.layers?.length) return [];
		return effect.layers
			.map((layer) => {
				const url = resolveCosmeticAssetUrl(layer.url);
				if (!url) return null;
				return { ...layer, url };
			})
			.filter((l): l is ResolvedProfileEffectLayer => Boolean(l));
	}, [effect?.layers, enableProfileCosmetics]);

	const staticFallbackUrl = useMemo(() => {
		if (!enableProfileCosmetics || !effect) return undefined;
		const preferred = prefersReducedMotion
			? effect.reducedMotionUrl || effect.staticUrl
			: effect.staticUrl || effect.reducedMotionUrl;
		return resolveCosmeticAssetUrl(preferred);
	}, [effect, enableProfileCosmetics, prefersReducedMotion]);

	const hoverGate =
		!alwaysAnimate && (animateOnHoverOnly || animateCosmeticsOnHoverOnly);
	const useStaticOnly =
		prefersReducedMotion ||
		!active ||
		(hoverGate && !hovered) ||
		resolvedLayers.length === 0;

	const [activeLayers, setActiveLayers] = useState<ActiveLayerInstance[]>([]);
	const [staticFailed, setStaticFailed] = useState(false);
	const nonceRef = useRef(0);

	useEffect(() => {
		setStaticFailed(false);
	}, [staticFallbackUrl]);

	useEffect(() => {
		if (!enableProfileCosmetics || !effect || useStaticOnly) {
			setActiveLayers((prev) => {
				for (const item of prev) revokeIfBlob(item.src, item.isBlob);
				return [];
			});
			return;
		}

		let cancelled = false;
		const timers: number[] = [];
		const liveBlobs = new Set<string>();

		const cleanupAllBlobs = () => {
			for (const url of liveBlobs) {
				revokeIfBlob(url, true);
			}
			liveBlobs.clear();
		};

		const startTimeline = (blobs: Array<Blob | null>) => {
			if (cancelled) return;
			setActiveLayers((prev) => {
				for (const item of prev) revokeIfBlob(item.src, item.isBlob);
				return [];
			});

			const singleStaticCustom =
				resolvedLayers.length === 1 &&
				!resolvedLayers[0].loop &&
				Boolean(effect.isCustom);

			resolvedLayers.forEach((layer, idx) => {
				const blob = blobs[idx];
				const startMs = Math.max(0, layer.startMs || 0);
				const durationMs = Math.max(250, layer.durationMs || 3000);
				const loopDelayMs = Math.max(0, layer.loopDelayMs || 0);
				const layerSlotId = `${effect.id}-${idx}`;

				const triggerLayer = () => {
					if (cancelled) return;
					nonceRef.current += 1;
					const instanceNonce = nonceRef.current;
					const instanceKey = `${layerSlotId}-${instanceNonce}`;

					let src: string;
					let isBlob = false;
					if (
						blob &&
						typeof URL !== "undefined" &&
						typeof URL.createObjectURL === "function"
					) {
						src = URL.createObjectURL(blob);
						isBlob = true;
						liveBlobs.add(src);
					} else {
						src = appendRestartNonce(layer.url, instanceNonce);
					}

					setActiveLayers((prev) => [
						...prev,
						{
							key: instanceKey,
							src,
							isBlob,
							zOrder: layer.zOrder,
						},
					]);

					if (!singleStaticCustom) {
						// For zero-delay continuous loops, keep previous frame briefly (50ms) so next cycle overlaps with 0 flicker
						const removeAfter =
							layer.loop && loopDelayMs === 0 ? durationMs + 50 : durationMs;
						const removeTimer = window.setTimeout(() => {
							if (cancelled) return;
							setActiveLayers((prev) =>
								prev.filter((item) => item.key !== instanceKey),
							);
							if (isBlob) {
								liveBlobs.delete(src);
								revokeIfBlob(src, true);
							}
						}, removeAfter);
						timers.push(removeTimer);
					}

					if (layer.loop) {
						const nextTimer = window.setTimeout(
							triggerLayer,
							durationMs + loopDelayMs,
						);
						timers.push(nextTimer);
					}
				};

				if (startMs === 0) {
					triggerLayer();
				} else {
					timers.push(window.setTimeout(triggerLayer, startMs));
				}
			});
		};

		// Fetch all layer Blobs into RAM first so short intros never get clipped while downloading
		void Promise.all(resolvedLayers.map((l) => fetchLayerBlob(l.url))).then(
			startTimeline,
		);

		return () => {
			cancelled = true;
			for (const id of timers) {
				window.clearTimeout(id);
			}
			setActiveLayers([]);
			cleanupAllBlobs();
		};
	}, [effect, enableProfileCosmetics, replayKey, resolvedLayers, useStaticOnly]);

	// Master kill-switch OFF: complete unmount, zero DOM nodes, zero network requests.
	if (!enableProfileCosmetics || !effect) return null;

	const showStatic =
		useStaticOnly && Boolean(staticFallbackUrl) && !staticFailed;
	if (!showStatic && activeLayers.length === 0) return null;

	return (
		<div
			aria-hidden="true"
			data-profile-effect-id={effect.id}
			style={featherEdges ? FEATHER_EDGES_MASK : undefined}
			className={cn(
				"pointer-events-none absolute inset-0 select-none overflow-hidden rounded-[inherit] [contain:paint]",
				className,
			)}
		>
			{showStatic && staticFallbackUrl ? (
				<img
					src={staticFallbackUrl}
					alt=""
					draggable={false}
					decoding="async"
					onError={() => setStaticFailed(true)}
					className="absolute inset-0 size-full transform-gpu object-cover object-top"
				/>
			) : (
				activeLayers.map((layer) => (
					<img
						key={layer.key}
						src={layer.src}
						alt=""
						draggable={false}
						decoding="async"
						style={{ zIndex: layer.zOrder }}
						className="absolute inset-0 size-full transform-gpu object-cover object-top will-change-transform"
					/>
				))
			)}
		</div>
	);
});
