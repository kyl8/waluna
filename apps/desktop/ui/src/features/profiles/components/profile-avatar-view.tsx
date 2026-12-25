import { UserRound } from "lucide-react";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { toWalunaImageUrl } from "@/components/ui/optimized-image";
import { useProfileCustomizationsEnabled } from "@/hooks/useProfileCustomizations";
import { cn } from "@/lib/utils";
import type { ProfileCosmetics } from "@/server/profiles";
import { resolveClientApiUrl } from "@/server/utils";
import { getFrameColors } from "../constants/profile-cosmetics";
import {
	getProfileMediaImageStyle,
	parseProfileMediaFraming,
} from "../utils/profile-media-framing";

type ProfileAvatarViewProps = {
	name: string;
	avatar?: string;
	accentColor?: string;
	cosmetics?: ProfileCosmetics | null;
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

export function ProfileAvatarView({
	avatar,
	accentColor,
	cosmetics,
	frameVariant = "none",
	size = "lg",
	selected = false,
	className,
	hideImagePlaceholder = false,
}: ProfileAvatarViewProps) {
	const imgRef = useRef<HTMLImageElement | null>(null);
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

	const customizationsEnabled = useProfileCustomizationsEnabled();
	const frame = useMemo(
		() =>
			getFrameColors(customizationsEnabled ? cosmetics : undefined, accentColor),
		[customizationsEnabled, cosmetics, accentColor],
	);
	const showFrame =
		customizationsEnabled && frameVariant !== "none" && frame.id !== "none";
	const effectiveFrameStyle =
		frame.id === "custom" ? frame.customStyle : frame.id;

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

	const frameCssVars = showFrame
		? ({
				"--wf-c1": frame.primary,
				"--wf-c2": frame.secondary,
			} as CSSProperties)
		: undefined;

	return (
		<span
			style={frameCssVars}
			className={cn(
				"profile-avatar-surface relative flex shrink-0 items-center justify-center rounded-full border text-zinc-400 transition duration-300",
				sizeClass[size],
				showFrame
					? "border-transparent"
					: selected
						? "border-zinc-100 ring-2 ring-zinc-100/90"
						: "border-zinc-800",
				className,
			)}
		>
			{showFrame && (
				<AvatarFrameOverlay
					styleId={effectiveFrameStyle}
					variant={frameVariant}
				/>
			)}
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
						loading={size === "picker" ? "lazy" : "eager"}
						decoding="async"
						style={imageFramingStyle}
						onLoad={() => {
							markProfileAvatarLoaded(imageSrc);
							setImageLoaded(true);
						}}
						className={cn(
							"profile-avatar-image h-full w-full transform-gpu object-cover transition-opacity duration-200",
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
		</span>
	);
}

function AvatarFrameOverlay({
	styleId,
	variant,
}: {
	styleId: string;
	variant: "full" | "compact" | "mini";
}) {
	const insetClass =
		variant === "mini"
			? "-inset-[2px]"
			: variant === "compact"
				? "-inset-[3px]"
				: "-inset-[4px]";

	// Mini (dock menu): subtle clean ring only, zero visual noise
	if (variant === "mini") {
		return (
			<span
				aria-hidden="true"
				className={cn(
					"waluna-avatar-frame pointer-events-none absolute rounded-full p-[1.5px]",
					insetClass,
					styleId === "prism"
						? "waluna-frame-prism"
						: "waluna-frame-conic-soft",
				)}
			>
				<span className="block size-full rounded-full bg-zinc-950" />
			</span>
		);
	}

	const isFull = variant === "full";

	return (
		<>
			{/* Soft outer ambient halo (GPU opacity/transform only) */}
			{isFull && (
				<span
					aria-hidden="true"
					className={cn(
						"waluna-avatar-frame pointer-events-none absolute -inset-[7px] rounded-full opacity-30 blur-[8px]",
						styleId === "prism"
							? "waluna-frame-prism"
							: "waluna-frame-conic-soft",
					)}
				/>
			)}

			{/* Primary luminous ring */}
			<span
				aria-hidden="true"
				className={cn(
					"waluna-avatar-frame pointer-events-none absolute rounded-full",
					insetClass,
					isFull ? "p-[2.5px]" : "p-[2px]",
					styleId === "pulse"
						? "waluna-frame-pulse"
						: styleId === "prism"
							? "waluna-frame-prism"
							: styleId === "wired"
								? "waluna-frame-wired"
								: styleId === "eclipse"
									? "waluna-frame-eclipse"
									: "waluna-frame-conic",
				)}
			>
				<span className="block size-full rounded-full bg-zinc-950" />
			</span>

			{/* Precision minimal hairline geometric arcs — zero clipart/emojis */}
			{(styleId === "orbital" ||
				styleId === "wired" ||
				styleId === "abyss" ||
				styleId === "alchemy" ||
				styleId === "aurora" ||
				styleId === "constellation") && (
				<svg
					viewBox="0 0 120 120"
					aria-hidden="true"
					className={cn(
						"waluna-avatar-frame waluna-frame-orbit-svg pointer-events-none absolute z-20 overflow-visible",
						isFull ? "-inset-[10px]" : "-inset-[7px]",
					)}
				>
					{styleId === "orbital" && (
						<>
							<circle
								cx="60"
								cy="60"
								r="55"
								fill="none"
								stroke="var(--wf-c1)"
								strokeWidth="0.9"
								strokeDasharray="28 52"
								strokeLinecap="round"
								opacity="0.55"
							/>
							<circle
								cx="60"
								cy="5"
								r={isFull ? "2.1" : "1.5"}
								fill="var(--wf-c1)"
								opacity="0.9"
							/>
							<circle
								cx="60"
								cy="115"
								r={isFull ? "1.4" : "1.1"}
								fill="var(--wf-c2)"
								opacity="0.7"
							/>
						</>
					)}

					{styleId === "wired" && (
						<>
							<circle
								cx="60"
								cy="60"
								r="54.5"
								fill="none"
								stroke="var(--wf-c1)"
								strokeWidth="1"
								strokeDasharray="16 20 4 20"
								strokeLinecap="round"
								opacity="0.7"
							/>
							<circle
								cx="60"
								cy="60"
								r="57.5"
								fill="none"
								stroke="var(--wf-c2)"
								strokeWidth="0.75"
								strokeDasharray="6 24"
								strokeLinecap="round"
								opacity="0.45"
							/>
						</>
					)}

					{styleId === "abyss" && (
						<>
							<circle
								cx="60"
								cy="60"
								r="55"
								fill="none"
								stroke="#2dd4bf"
								strokeWidth="0.9"
								strokeDasharray="22 34"
								strokeLinecap="round"
								opacity="0.65"
							/>
							<circle
								cx="60"
								cy="60"
								r="57.5"
								fill="none"
								stroke="#fbbf24"
								strokeWidth="0.75"
								strokeDasharray="10 42"
								strokeLinecap="round"
								opacity="0.5"
							/>
						</>
					)}

					{styleId === "alchemy" && (
						<>
							<circle
								cx="60"
								cy="60"
								r="54.5"
								fill="none"
								stroke="#fbbf24"
								strokeWidth="0.85"
								opacity="0.5"
							/>
							<circle
								cx="60"
								cy="60"
								r="57.5"
								fill="none"
								stroke="#f87171"
								strokeWidth="0.9"
								strokeDasharray="3 12"
								strokeLinecap="round"
								opacity="0.55"
							/>
						</>
					)}

					{styleId === "aurora" && (
						<>
							<path
								d="M16 36a52 52 0 0 1 88 0"
								fill="none"
								stroke="#22d3ee"
								strokeWidth="1.2"
								strokeLinecap="round"
								opacity="0.65"
							/>
							<path
								d="M104 84a52 52 0 0 1-88 0"
								fill="none"
								stroke="#a78bfa"
								strokeWidth="1.2"
								strokeLinecap="round"
								opacity="0.65"
							/>
						</>
					)}

					{styleId === "constellation" && (
						<>
							<circle
								cx="60"
								cy="60"
								r="55"
								fill="none"
								stroke="#93c5fd"
								strokeWidth="0.8"
								strokeDasharray="18 38"
								strokeLinecap="round"
								opacity="0.5"
							/>
							<circle cx="60" cy="5" r="1.5" fill="#e0f2fe" opacity="0.9" />
							<circle cx="111" cy="78" r="1.2" fill="#c4b5fd" opacity="0.8" />
							<circle cx="14" cy="84" r="1.2" fill="#93c5fd" opacity="0.75" />
						</>
					)}
				</svg>
			)}
		</>
	);
}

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
	if (clean.startsWith("/plugins/") || clean.startsWith("/profiles/")) {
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
