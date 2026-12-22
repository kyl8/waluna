import {
	memo,
	type ReactNode,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { cn } from "@/lib/utils";
import { getClientApiUrl } from "@/server/utils";

export type OptimizedImageVariant =
	| "poster"
	| "backdrop"
	| "logo"
	| "avatar"
	| "episode"
	| "original";

interface OptimizedImageProps {
	src?: string | null;
	alt: string;
	className?: string;
	imgClassName?: string;
	loading?: "eager" | "lazy";
	priority?: boolean;
	variant?: OptimizedImageVariant;
	sizes?: string;
	rootMargin?: string;
	proxy?: boolean;
	placeholder?: "auto" | "skeleton" | "none";
	fallback?: ReactNode;
	children?: ReactNode;
	onLoad?: () => void;
}

const loadedImages = new Set<string>();
const pendingPreloads = new Map<string, Promise<boolean>>();
const failedImages = new Map<string, number>();
const FAILED_IMAGE_TTL_MS = 60_000;
const MAX_IMAGE_CACHE_KEYS = 600;
const MAX_FAILED_IMAGE_KEYS = 200;
const IMAGE_PRELOAD_TIMEOUT_MS = 15_000;

// Shared IntersectionObserver pool so mounting 50+ cards on route switches
// never allocates dozens of individual native observers synchronously.
const sharedObservers = new Map<string, IntersectionObserver>();
const observerCallbacks = new WeakMap<Element, () => void>();

function observeNearViewport(
	node: Element,
	rootMargin: string,
	onVisible: () => void,
): () => void {
	if (typeof IntersectionObserver === "undefined") {
		onVisible();
		return () => {};
	}
	let observer = sharedObservers.get(rootMargin);
	if (!observer) {
		observer = new IntersectionObserver(
			(entries, obs) => {
				for (const entry of entries) {
					if (!entry.isIntersecting) continue;
					const cb = observerCallbacks.get(entry.target);
					if (cb) {
						observerCallbacks.delete(entry.target);
						obs.unobserve(entry.target);
						cb();
					}
				}
			},
			{ rootMargin },
		);
		sharedObservers.set(rootMargin, observer);
	}
	observerCallbacks.set(node, onVisible);
	observer.observe(node);
	return () => {
		observerCallbacks.delete(node);
		observer?.unobserve(node);
	};
}

export const OptimizedImage = memo(function OptimizedImage({
	src,
	alt,
	className,
	imgClassName,
	loading = "lazy",
	priority = false,
	variant = "original",
	sizes,
	rootMargin = "320px",
	proxy = true,
	placeholder = "auto",
	fallback,
	children,
	onLoad,
}: OptimizedImageProps) {
	const containerRef = useRef<HTMLDivElement>(null);
	const normalizedSrc = useMemo(() => normalizeImageUrl(src), [src]);
	const sources = useMemo(
		() => buildImageSources(normalizedSrc, variant, proxy),
		[normalizedSrc, proxy, variant],
	);
	const initialDirectFallback =
		proxy && sources.src !== normalizedSrc && hasRecentFailure(sources.src);
	const [nearViewport, setNearViewport] = useState(
		() => priority || loading === "eager",
	);
	const [directFallbackFor, setDirectFallbackFor] = useState<string | null>(
		() => (initialDirectFallback ? normalizedSrc : null),
	);
	const directFallback =
		initialDirectFallback || directFallbackFor === normalizedSrc;
	const activeSrc = directFallback ? normalizedSrc : sources.src;
	const preloadSrc = useMemo(
		() =>
			proxy && normalizedSrc
				? getOptimizedImagePreloadUrl(normalizedSrc, variant)
				: normalizedSrc,
		[normalizedSrc, proxy, variant],
	);
	const isPreloaded =
		loadedImages.has(activeSrc) ||
		(Boolean(preloadSrc) && loadedImages.has(preloadSrc));
	const [imageState, setImageState] = useState(() => ({
		src: activeSrc,
		loaded: isPreloaded,
		failed: hasRecentFailure(activeSrc),
	}));
	const loaded =
		imageState.src === activeSrc ? imageState.loaded : isPreloaded;
	const failed =
		imageState.src === activeSrc
			? imageState.failed
			: hasRecentFailure(activeSrc);

	useEffect(() => {
		if (priority || loading === "eager" || nearViewport) {
			setNearViewport(true);
			return;
		}

		const node = containerRef.current;
		if (!node) {
			setNearViewport(true);
			return;
		}

		return observeNearViewport(node, rootMargin, () => {
			setNearViewport(true);
		});
	}, [loading, nearViewport, priority, rootMargin]);

	if (!normalizedSrc || failed) {
		return (
			<div
				ref={containerRef}
				className={cn("relative overflow-hidden bg-zinc-900", className)}
			>
				{fallback}
				{children}
			</div>
		);
	}

	const canUseDirectFallback =
		proxy && !directFallback && sources.src !== normalizedSrc;
	const showPlaceholder =
		placeholder === "skeleton" ||
		(placeholder === "auto" && variant !== "logo");

	return (
		<div
			ref={containerRef}
			className={cn("relative overflow-hidden bg-zinc-900", className)}
			aria-busy={!loaded}
		>
			{nearViewport && (
				<img
					key={activeSrc}
					src={activeSrc}
					srcSet={directFallback ? undefined : sources.srcSet}
					sizes={sources.srcSet ? sizes || defaultSizes(variant) : undefined}
					alt={alt}
					className={cn(
						"waluna-optimized-image absolute inset-0 size-full object-cover",
						imgClassName,
					)}
					data-loaded={loaded ? "true" : "false"}
					style={loaded ? undefined : { opacity: 0 }}
					loading={priority ? "eager" : loading}
					fetchPriority={priority ? "high" : "auto"}
					decoding="async"
					onLoad={() => {
						markImageLoaded(activeSrc);
						failedImages.delete(activeSrc);
						setImageState({ src: activeSrc, loaded: true, failed: false });
						onLoad?.();
					}}
					onError={() => {
						markImageFailed(activeSrc);
						if (canUseDirectFallback) {
							setDirectFallbackFor(normalizedSrc);
							setImageState({
								src: normalizedSrc,
								loaded: loadedImages.has(normalizedSrc),
								failed: hasRecentFailure(normalizedSrc),
							});
							return;
						}
						setImageState({ src: activeSrc, loaded: false, failed: true });
					}}
				/>
			)}
			{showPlaceholder && !loaded && (
				<div
					aria-hidden="true"
					className="waluna-image-placeholder pointer-events-none absolute inset-0 bg-[#121215]"
				/>
			)}
			{children}
		</div>
	);
});

export function preloadOptimizedImage(
	src?: string | null,
	variant: OptimizedImageVariant = "original",
) {
	const normalized = normalizeImageUrl(src);
	if (!normalized || typeof Image === "undefined")
		return Promise.resolve(false);
	const target = getOptimizedImagePreloadUrl(normalized, variant);
	if (loadedImages.has(target)) return Promise.resolve(true);
	const pending = pendingPreloads.get(target);
	if (pending) return pending;

	const request = new Promise<boolean>((resolve) => {
		const candidates = target === normalized ? [target] : [target, normalized];
		const loadCandidate = (index: number) => {
			const candidate = candidates[index];
			if (!candidate) {
				resolve(false);
				return;
			}
			const image = new Image();
			let settled = false;
			const finish = (loaded: boolean) => {
				if (settled) return;
				settled = true;
				window.clearTimeout(timeout);
				image.onload = null;
				image.onerror = null;
				image.removeAttribute("src");
				if (loaded) {
					markImageLoaded(candidate);
					failedImages.delete(candidate);
					resolve(true);
					return;
				}
				markImageFailed(candidate);
				loadCandidate(index + 1);
			};
			const timeout = window.setTimeout(
				() => finish(false),
				IMAGE_PRELOAD_TIMEOUT_MS,
			);
			image.decoding = "async";
			image.onload = () => finish(true);
			image.onerror = () => finish(false);
			image.src = candidate;
		};
		loadCandidate(0);
	}).finally(() => pendingPreloads.delete(target));
	pendingPreloads.set(target, request);
	return request;
}

export function shouldLimitImagePreload() {
	if (typeof navigator === "undefined") return false;
	const connection = (
		navigator as Navigator & {
			connection?: { saveData?: boolean; effectiveType?: string };
		}
	).connection;
	return Boolean(
		connection?.saveData ||
			connection?.effectiveType === "slow-2g" ||
			connection?.effectiveType === "2g",
	);
}

export function toWalunaImageUrl(src: string) {
	if (
		!src ||
		src.startsWith("data:") ||
		src.startsWith("blob:") ||
		src.startsWith("/api/images/proxy") ||
		src.startsWith("/images/proxy") ||
		!/^https?:\/\//i.test(src)
	) {
		return src;
	}
	return `${getClientApiUrl()}/images/proxy?url=${encodeURIComponent(src)}`;
}

export function getOptimizedImagePreloadUrl(
	src: string,
	variant: OptimizedImageVariant,
) {
	const responsive = tmdbResponsiveUrls(src, variant);
	if (responsive.length === 0) return toWalunaImageUrl(src);

	const desiredWidth = defaultPreloadWidth(variant);
	const candidate =
		responsive.find(({ width }) => width >= desiredWidth) ?? responsive.at(-1);
	return toWalunaImageUrl(candidate?.url || src);
}

function buildImageSources(
	src: string,
	variant: OptimizedImageVariant,
	proxy: boolean,
) {
	const responsive = tmdbResponsiveUrls(src, variant);
	const mapUrl = (url: string) => (proxy ? toWalunaImageUrl(url) : url);
	if (responsive.length === 0) return { src: mapUrl(src), srcSet: undefined };
	return {
		src: mapUrl(responsive.at(-1)?.url || src),
		srcSet: responsive
			.map(({ url, width }) => `${mapUrl(url)} ${width}w`)
			.join(", "),
	};
}

function tmdbResponsiveUrls(src: string, variant: OptimizedImageVariant) {
	if (variant === "original") return [];
	const match = src.match(
		/^(https?:\/\/image\.tmdb\.org\/t\/p\/)(?:original|w\d+)(\/.*)$/i,
	);
	if (!match) return [];
	const widths = variantWidths(variant);
	return widths.map((width) => ({
		width,
		url: `${match[1]}w${width}${match[2]}`,
	}));
}

function variantWidths(variant: OptimizedImageVariant) {
	switch (variant) {
		case "avatar":
			return [92, 185, 342];
		case "poster":
			return [342, 500, 780];
		case "logo":
			return [300, 500, 780];
		case "episode":
			return [500, 780];
		case "backdrop":
			return [1280, 1920];
		default:
			return [];
	}
}

function defaultSizes(variant: OptimizedImageVariant) {
	switch (variant) {
		case "poster":
			return "(max-width: 640px) 342px, 500px";
		case "avatar":
			return "96px";
		case "episode":
			return "(max-width: 640px) 45vw, 500px";
		case "logo":
			return "(max-width: 640px) 65vw, 600px";
		case "backdrop":
			return "1920px";
		default:
			return undefined;
	}
}

function defaultPreloadWidth(variant: OptimizedImageVariant) {
	const viewportWidth =
		typeof window === "undefined" ? 1280 : window.innerWidth;
	const density =
		typeof window === "undefined"
			? 1
			: Math.min(2, Math.max(1, window.devicePixelRatio || 1));
	let cssWidth: number;
	switch (variant) {
		case "avatar":
			cssWidth = 96;
			break;
		case "poster":
			cssWidth = viewportWidth < 640 ? 110 : 180;
			break;
		case "logo":
			cssWidth = Math.min(520, viewportWidth * 0.65);
			break;
		case "episode":
			cssWidth = viewportWidth < 640 ? viewportWidth * 0.45 : 320;
			break;
		case "backdrop":
			cssWidth = viewportWidth;
			break;
		default:
			cssWidth = viewportWidth;
	}
	return Math.ceil(cssWidth * density);
}

function normalizeImageUrl(src?: string | null) {
	const value = String(src || "").trim();
	if (!value || value === "null" || value === "undefined") return "";
	return value.startsWith("//") ? `https:${value}` : value;
}

function hasRecentFailure(src: string) {
	const failedAt = failedImages.get(src);
	if (!failedAt) return false;
	if (Date.now() - failedAt < FAILED_IMAGE_TTL_MS) return true;
	failedImages.delete(src);
	return false;
}

function markImageLoaded(src: string) {
	loadedImages.delete(src);
	loadedImages.add(src);
	while (loadedImages.size > MAX_IMAGE_CACHE_KEYS) {
		const oldest = loadedImages.values().next().value;
		if (!oldest) break;
		loadedImages.delete(oldest);
	}
}

function markImageFailed(src: string) {
	failedImages.delete(src);
	failedImages.set(src, Date.now());
	while (failedImages.size > MAX_FAILED_IMAGE_KEYS) {
		const oldest = failedImages.keys().next().value;
		if (!oldest) break;
		failedImages.delete(oldest);
	}
}
