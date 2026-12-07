import { UserRound } from "lucide-react";
import { type CSSProperties, useEffect, useState } from "react";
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
const pendingAvatarSources = new Map<string, Promise<boolean>>();
const AVATAR_PRELOAD_TIMEOUT_MS = 15_000;
const MAX_AVATAR_CACHE_KEYS = 128;

export function preloadProfileAvatar(avatar?: string) {
	if (
		typeof window === "undefined" ||
		!avatar ||
		avatar.startsWith("waluna://avatar/")
	) {
		return Promise.resolve(true);
	}

	const imageSrc = resolveAvatarSource(avatar);
	if (loadedAvatarSources.has(imageSrc)) {
		return Promise.resolve(true);
	}
	const pending = pendingAvatarSources.get(imageSrc);
	if (pending) return pending;

	const request = new Promise<boolean>((resolve) => {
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
				loadedAvatarSources.add(imageSrc);
				while (loadedAvatarSources.size > MAX_AVATAR_CACHE_KEYS) {
					const oldest = loadedAvatarSources.values().next().value;
					if (!oldest) break;
					loadedAvatarSources.delete(oldest);
				}
			}
			resolve(loaded);
		};
		const timeout = window.setTimeout(
			() => finish(false),
			AVATAR_PRELOAD_TIMEOUT_MS,
		);
		image.decoding = "async";
		image.onload = () => finish(true);
		image.onerror = () => finish(false);
		image.src = imageSrc;
	}).finally(() => pendingAvatarSources.delete(imageSrc));
	pendingAvatarSources.set(imageSrc, request);
	return request;
}

export function ProfileAvatarView({
	name,
	avatar,
	accentColor,
	size = "lg",
	selected = false,
	className,
	hideImagePlaceholder = false,
}: ProfileAvatarViewProps) {
	const isImage = avatar && !avatar.startsWith("waluna://avatar/");
	const imageSrc = isImage ? resolveAvatarSource(avatar) : undefined;
	const [imageLoaded, setImageLoaded] = useState(() =>
		Boolean(imageSrc && loadedAvatarSources.has(imageSrc)),
	);
	const initials = getInitials(name || "Waluna");
	const accent = accentColor || "oklch(0.74 0.13 32)";
	const avatarStyle = {
		"--profile-accent": accent,
		background:
			hideImagePlaceholder && isImage && !imageLoaded
				? "transparent"
				: `radial-gradient(circle at 28% 23%, oklch(0.96 0.012 270 / 0.88) 0 7%, transparent 8%), ` +
					`radial-gradient(circle at 62% 35%, ${accent} 0 17%, transparent 18%), ` +
					`radial-gradient(circle at 50% 78%, oklch(0.1 0.012 270 / 0.78) 0 34%, transparent 35%), ` +
					`linear-gradient(140deg, ${accent}, oklch(0.12 0.012 270) 72%)`,
	} as CSSProperties;

	useEffect(() => {
		if (!imageSrc) {
			setImageLoaded(false);
			return;
		}
		setImageLoaded(loadedAvatarSources.has(imageSrc));
	}, [imageSrc]);

	return (
		<span
			className={cn(
				"profile-avatar-surface relative flex shrink-0 items-center justify-center rounded-full border text-zinc-50 transition duration-300",
				sizeClass[size],
				selected
					? "border-zinc-100 ring-2 ring-zinc-100/90"
					: "border-zinc-700/80",
				className,
			)}
		>
			<span
				className="profile-avatar-clip absolute inset-px flex items-center justify-center overflow-hidden rounded-full"
				style={avatarStyle}
			>
				{isImage ? (
					<img
						src={imageSrc}
						alt=""
						loading={size === "xs" ? "eager" : "lazy"}
						decoding="async"
						onLoad={() => {
							if (imageSrc) loadedAvatarSources.add(imageSrc);
							setImageLoaded(true);
						}}
						className={cn(
							"profile-avatar-image h-full w-full object-cover transition-opacity duration-200",
							imageLoaded ? "opacity-100" : "opacity-0",
						)}
					/>
				) : (
					<>
						<span className="absolute left-[18%] top-[18%] h-[21%] w-[21%] rounded-full bg-zinc-50/74" />
						<span className="absolute right-[22%] top-[29%] h-[12%] w-[12%] rounded-full bg-zinc-50/72" />
						<span
							className="absolute inset-x-[27%] top-[38%] h-[18%] rounded-full opacity-[0.45]"
							style={{ background: "var(--profile-accent)" }}
						/>
						<span className="absolute bottom-[12%] h-[48%] w-[58%] rounded-t-full bg-[oklch(0.08_0.01_270_/_0.72)]" />
						<span className="absolute inset-x-[18%] bottom-[2%] h-px bg-zinc-50/12" />
						<UserRound className="absolute h-2/3 w-2/3 text-zinc-950/20" />
						<span className="absolute bottom-[20%] rounded-md border border-zinc-50/10 bg-[oklch(0.08_0.01_270_/_0.72)] px-[0.62em] py-[0.22em] font-semibold leading-none tracking-normal text-zinc-50">
							{initials}
						</span>
					</>
				)}
			</span>
		</span>
	);
}

function resolveAvatarSource(avatar: string) {
	if (avatar.startsWith("/avatars/")) {
		return resolveClientApiUrl(`/plugins/cr_avatars${avatar}`);
	}
	if (avatar.startsWith("/plugins/")) {
		return resolveClientApiUrl(avatar);
	}
	if (/^https?:\/\//i.test(avatar)) {
		return resolveClientApiUrl(avatar);
	}
	return avatar;
}

function getInitials(name: string) {
	const initials = name
		.split(/\s+/)
		.filter(Boolean)
		.slice(0, 2)
		.map((part) => part[0]?.toUpperCase())
		.join("");
	return initials || "W";
}
