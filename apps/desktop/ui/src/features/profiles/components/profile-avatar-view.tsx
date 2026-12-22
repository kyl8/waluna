import { UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { resolveClientApiUrl } from "@/server/utils";

type ProfileAvatarViewProps = {
	name: string;
	avatar?: string;
	accentColor?: string;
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
	size = "lg",
	selected = false,
	className,
	hideImagePlaceholder = false,
}: ProfileAvatarViewProps) {
	const imgRef = useRef<HTMLImageElement | null>(null);
	const isImage = Boolean(avatar && !avatar.startsWith("waluna://avatar/"));
	const imageSrc = isImage ? resolveAvatarSource(avatar!) : undefined;
	const [imageLoaded, setImageLoaded] = useState(() =>
		Boolean(imageSrc && loadedAvatarSources.has(imageSrc)),
	);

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
			className={cn(
				"profile-avatar-surface relative flex shrink-0 items-center justify-center rounded-full border text-zinc-400 transition duration-300",
				sizeClass[size],
				selected
					? "border-zinc-100 ring-2 ring-zinc-100/90"
					: "border-zinc-800",
				className,
			)}
		>
			<span
				className={cn(
					"profile-avatar-clip absolute inset-0 flex items-center justify-center overflow-hidden rounded-full",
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
					<UserRound className="h-[46%] w-[46%] text-zinc-600" strokeWidth={1.6} />
				)}
			</span>
		</span>
	);
}

export function resolveProfileMediaUrl(
	source?: string | null,
): string | undefined {
	if (!source) return undefined;
	if (source.startsWith("/avatars/")) {
		return resolveClientApiUrl(`/plugins/cr_avatars${source}`);
	}
	if (source.startsWith("/banners/")) {
		return resolveClientApiUrl(`/plugins/cr_banners${source}`);
	}
	if (source.startsWith("/plugins/") || source.startsWith("/profiles/")) {
		return resolveClientApiUrl(source);
	}
	if (/^https?:\/\//i.test(source)) {
		return resolveClientApiUrl(source);
	}
	return source;
}

function resolveAvatarSource(avatar: string) {
	return resolveProfileMediaUrl(avatar) ?? avatar;
}
