import { UserRound } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { toWalunaImageUrl } from "@/components/ui/optimized-image";
import { useProfileCosmeticsSettings } from "@/hooks/useProfileCustomizations";
import { cn } from "@/lib/utils";
import {
	type ResolvedAvatarDecoration,
	resolveCosmeticAssetUrl,
} from "@/server/cosmetics";
import type { ProfileCosmetics } from "@/server/profiles";
import { resolveClientApiUrl } from "@/server/utils";
import {
	getProfileMediaImageStyle,
	parseProfileMediaFraming,
} from "../utils/profile-media-framing";

type ProfileAvatarViewProps = {
	name: string;
	avatar?: string;
	accentColor?: string;
	cosmetics?: ProfileCosmetics | null;
	decoration?: ResolvedAvatarDecoration | null;
	/** Force static decoration frame while idle and animate only on hover (used in picker grids). */
	animateOnHoverOnly?: boolean;
	frameVariant?: "full" | "compact" | "mini" | "none";
	size?: "xs" | "sm" | "md" | "lg" | "xl" | "picker";
	selected?: boolean;
	className?: string;
	hideImagePlaceholder?: boolean;
};

const sizeClass = {
	xs: "h-8 w-8 text-[10px]",
	sm: "h-12 w-12 text-xs",
	md: "h-16 w-16 text-sm",
	lg: "h-20 w-20 text-base sm:h-24 sm:w-24 sm:text-lg",
	xl: "h-28 w-28 text-xl sm:h-40 sm:w-40 sm:text-2xl",
	picker: "h-28 w-28 text-base sm:h-36 sm:w-36 md:h-44 md:w-44 md:text-xl",
};

const loadedAvatarSources = new Set<string>();
const MAX_AVATAR_CACHE_KEYS = 256;

export function isProfileAvatarLoaded(src?: string | null): boolean {
	return Boolean(src && loadedAvatarSources.has(src));
}

export function markProfileAvatarLoaded(src?: string | null) {
	if (!src) return;
	loadedAvatarSources.add(src);
	if (loadedAvatarSources.size > MAX_AVATAR_CACHE_KEYS) {
		const oldest = loadedAvatarSources.values().next().value;
		if (oldest) loadedAvatarSources.delete(oldest);
	}
}

export const ProfileAvatarView = memo(function ProfileAvatarView({
	avatar,
	decoration,
	animateOnHoverOnly = false,
	size = "lg",
	selected = false,
	className,
	hideImagePlaceholder = false,
}: ProfileAvatarViewProps) {
	const imgRef = useRef<HTMLImageElement | null>(null);
	const [hovered, setHovered] = useState(false);
	const [decorationFailed, setDecorationFailed] = useState(false);
	const isImage = Boolean(avatar && !avatar.startsWith("waluna://avatar/"));
	const parsedAvatar = useMemo(
		() => parseProfileMediaFraming(isImage ? avatar : undefined),
		[avatar, isImage],
	);
	const imageSrc = isImage ? resolveAvatarSource(parsedAvatar.url) : undefined;
	const imageFramingStyle = useMemo(
		() => getProfileMediaImageStyle(parsedAvatar.framing),
		[parsedAvatar.framing],
	);
	const [imageLoaded, setImageLoaded] = useState(() =>
		Boolean(imageSrc && loadedAvatarSources.has(imageSrc)),
	);

	const {
		enableProfileCosmetics,
		animateCosmeticsOnHoverOnly,
		prefersReducedMotion,
	} = useProfileCosmeticsSettings();
	const activeDecoration = enableProfileCosmetics ? decoration : null;
	const decorationAnimatedUrl = activeDecoration?.url
		? resolveCosmeticAssetUrl(activeDecoration.url)
		: undefined;
	const decorationStaticUrl = activeDecoration?.staticUrl
		? resolveCosmeticAssetUrl(activeDecoration.staticUrl)
		: undefined;
	const hoverGate = animateOnHoverOnly || animateCosmeticsOnHoverOnly;
	const shouldUseStatic =
		Boolean(decorationStaticUrl) &&
		(prefersReducedMotion || (hoverGate && !hovered));
	const decorationSrc = shouldUseStatic
		? decorationStaticUrl
		: decorationAnimatedUrl;
	const decorationScale =
		activeDecoration &&
		Number.isFinite(activeDecoration.scale) &&
		activeDecoration.scale > 0
			? Math.min(1.5, Math.max(1.0, activeDecoration.scale))
			: 1.2;

	useEffect(() => {
		setDecorationFailed(false);
	}, [decorationSrc]);

	const showImageDecoration =
		enableProfileCosmetics && Boolean(decorationSrc) && !decorationFailed;

	useEffect(() => {
		if (!imageSrc) {
			setImageLoaded(false);
			return;
		}
		if (loadedAvatarSources.has(imageSrc)) {
			setImageLoaded(true);
			return;
		}
		const node = imgRef.current;
		if (node && node.complete && node.naturalWidth > 0) {
			markProfileAvatarLoaded(imageSrc);
			setImageLoaded(true);
			return;
		}
		setImageLoaded(false);
	}, [imageSrc]);

	return (
		<span
			onMouseEnter={hoverGate ? () => setHovered(true) : undefined}
			onMouseLeave={hoverGate ? () => setHovered(false) : undefined}
			className={cn(
				"profile-avatar-surface relative flex shrink-0 items-center justify-center overflow-visible rounded-full border text-zinc-400",
				sizeClass[size],
				showImageDecoration
					? "border-transparent"
					: selected
						? "border-zinc-100 ring-2 ring-zinc-100/90"
						: "border-zinc-800/80",
				className,
			)}
		>
			<span
				className={cn(
					"profile-avatar-clip relative z-10 flex size-full items-center justify-center overflow-hidden rounded-full",
					hideImagePlaceholder && isImage && !imageLoaded
						? "bg-transparent"
						: "bg-zinc-900",
				)}
			>
				{isImage ? (
					<img
						ref={imgRef}
						src={imageSrc}
						alt=""
						loading={size === "picker" || animateOnHoverOnly ? "lazy" : "eager"}
						decoding="async"
						style={imageFramingStyle}
						onLoad={() => {
							markProfileAvatarLoaded(imageSrc);
							setImageLoaded(true);
						}}
						className={cn(
							"profile-avatar-image h-full w-full transform-gpu object-cover transition-opacity duration-150",
							imageLoaded ? "opacity-100" : "opacity-0",
						)}
					/>
				) : (
					<UserRound
						className="h-[46%] w-[46%] text-zinc-600"
						strokeWidth={1.6}
					/>
				)}
			</span>
			{showImageDecoration && decorationSrc && (
				<img
					src={decorationSrc}
					alt=""
					aria-hidden="true"
					draggable={false}
					loading={size === "picker" || animateOnHoverOnly ? "lazy" : "eager"}
					decoding="async"
					onError={() => setDecorationFailed(true)}
					style={{
						width: `${decorationScale * 100}%`,
						height: `${decorationScale * 100}%`,
					}}
					className="pointer-events-none absolute left-1/2 top-1/2 z-20 max-w-none -translate-x-1/2 -translate-y-1/2 select-none object-contain"
				/>
			)}
		</span>
	);
});

function isRemotePublicHttpUrl(raw: string): boolean {
	if (!/^https?:\/\//i.test(raw)) return false;
	try {
		const parsed = new URL(raw);
		const host = parsed.hostname.toLowerCase();
		if (host === "localhost" || host === "127.0.0.1" || host === "::1") {
			return false;
		}
		return !parsed.pathname.includes("/images/proxy");
	} catch {
		return false;
	}
}

export function resolveProfileMediaUrl(
	source?: string | null,
): string | undefined {
	if (!source) return undefined;
	const clean = parseProfileMediaFraming(source).url;
	if (!clean) return undefined;
	if (clean.startsWith("/avatars/")) {
		return resolveClientApiUrl(`/plugins/cr_avatars${clean}`);
	}
	if (clean.startsWith("/banners/")) {
		return resolveClientApiUrl(`/plugins/cr_banners${clean}`);
	}
	if (
		clean.startsWith("/plugins/") ||
		clean.startsWith("/profiles/") ||
		clean.startsWith("/api/v1/cosmetics/")
	) {
		return resolveClientApiUrl(clean);
	}
	if (isRemotePublicHttpUrl(clean)) {
		return toWalunaImageUrl(clean);
	}
	if (/^https?:\/\//i.test(clean)) {
		return resolveClientApiUrl(clean);
	}
	return clean;
}

function resolveAvatarSource(avatar: string) {
	return resolveProfileMediaUrl(avatar) ?? avatar;
}
