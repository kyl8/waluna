import { useQuery } from "@tanstack/react-query";
import { Building2, Film, HelpCircle, Loader2, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { getUiLocale, t, type UiLocale, useI18n } from "@/lib/i18n";
import {
	getAnimePreviewFn,
	getCharacterDetailsFn,
	getStaffDetailsFn,
	getStudioDetailsFn,
} from "@/server/anime";

export type NormalizedGender = "female" | "male" | "nonbinary" | "undefined";

export function normalizeGender(
	raw?: string | null,
	locale: UiLocale = getUiLocale(),
): {
	kind: NormalizedGender;
	label: string;
} | null {
	const value = raw?.trim().toLowerCase();
	if (!value) return null;
	if (
		value === "female" ||
		value === "f" ||
		value === "woman" ||
		value === "mulher"
	) {
		return { kind: "female", label: t("infoPage.gender.female", undefined, locale) };
	}
	if (
		value === "male" ||
		value === "m" ||
		value === "man" ||
		value === "homem"
	) {
		return { kind: "male", label: t("infoPage.gender.male", undefined, locale) };
	}
	if (value === "non-binary" || value === "nonbinary" || value === "nb") {
		return {
			kind: "nonbinary",
			label: t("infoPage.gender.nonBinary", undefined, locale),
		};
	}
	return {
		kind: "undefined",
		label: t("infoPage.gender.undefined", undefined, locale),
	};
}

export function GenderIcon({ kind }: { kind: NormalizedGender }) {
	switch (kind) {
		case "female":
			return (
				<svg
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					strokeWidth="2"
					strokeLinecap="round"
					strokeLinejoin="round"
					aria-hidden="true"
					className="size-3.5"
				>
					<circle cx="12" cy="9" r="5" />
					<path d="M12 14v7" />
					<path d="M9 18h6" />
				</svg>
			);
		case "male":
			return (
				<svg
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					strokeWidth="2"
					strokeLinecap="round"
					strokeLinejoin="round"
					aria-hidden="true"
					className="size-3.5"
				>
					<circle cx="10" cy="14" r="5" />
					<path d="M19 5l-5.4 5.4" />
					<path d="M15 5h4v4" />
				</svg>
			);
		case "nonbinary":
			return (
				<svg
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					strokeWidth="2"
					strokeLinecap="round"
					strokeLinejoin="round"
					aria-hidden="true"
					className="size-3.5"
				>
					<circle cx="12" cy="14" r="5" />
					<path d="M12 9V3" />
					<path d="M9 5l6 3" />
					<path d="M15 5L9 8" />
				</svg>
			);
		default:
			return <HelpCircle className="size-3.5" aria-hidden="true" />;
	}
}

export function MetaIconBadge({
	label,
	children,
}: {
	label: string;
	children: ReactNode;
}) {
	return (
		<span
			aria-label={label}
			className="group/tip relative inline-flex cursor-default items-center gap-1 text-zinc-400 transition-colors duration-150 hover:text-zinc-200"
		>
			{children}
			<span
				role="tooltip"
				className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1.5 -translate-x-1/2 translate-y-1 scale-[0.96] whitespace-nowrap rounded-lg bg-[#16161a] px-2 py-1 text-[11px] font-medium text-zinc-100 opacity-0 shadow-[0_8px_20px_rgba(0,0,0,0.65)] ring-1 ring-white/[0.06] transition-[opacity,transform] duration-150 ease-out will-change-[opacity,transform] group-hover/tip:translate-y-0 group-hover/tip:scale-100 group-hover/tip:opacity-100"
			>
				{label}
			</span>
		</span>
	);
}

export type AniListEntityKind = "staff" | "anime" | "character" | "studio";

export interface AniListEntityRef {
	kind: AniListEntityKind;
	id: number;
	label: string;
	image?: string | null;
	subtitle?: string | null;
}

export interface HoveredAniListEntity {
	entity: AniListEntityRef;
	rect: DOMRect;
}

export function parseAniListEntityUrl(
	url: string,
): { kind: AniListEntityKind; id: number } | null {
	const match = url.match(
		/^https?:\/\/(?:www\.)?anilist\.co\/(staff|anime|character|studio)\/(\d+)(?:[/?#]|$)/i,
	);
	if (!match) return null;
	const kind = match[1].toLowerCase() as AniListEntityKind;
	const id = Number(match[2]);
	if (!Number.isFinite(id) || id <= 0) return null;
	return { kind, id };
}

export function isAniListMangaUrl(url: string): boolean {
	return /^https?:\/\/(?:www\.)?anilist\.co\/manga\/\d+(?:[/?#]|$)/i.test(url);
}

function formatShortAnimeFormat(
	format: string | null | undefined,
	locale: UiLocale,
): string | null {
	if (!format) return null;
	switch (format.toUpperCase()) {
		case "TV":
			return t("infoPage.shortFormat.tv", undefined, locale);
		case "TV_SHORT":
			return t("infoPage.shortFormat.tvShort", undefined, locale);
		case "MOVIE":
			return t("infoPage.shortFormat.movie", undefined, locale);
		case "SPECIAL":
			return t("infoPage.shortFormat.special", undefined, locale);
		case "OVA":
			return t("infoPage.shortFormat.ova", undefined, locale);
		case "ONA":
			return t("infoPage.shortFormat.ona", undefined, locale);
		default:
			return format;
	}
}

export function AniListEntityHoverPortal({
	hovered,
}: {
	hovered: HoveredAniListEntity | null;
}) {
	if (!hovered || typeof document === "undefined") return null;
	return createPortal(
		<AniListEntityHoverCard entity={hovered.entity} rect={hovered.rect} />,
		document.body,
	);
}

function AniListEntityHoverCard({
	entity,
	rect,
}: {
	entity: AniListEntityRef;
	rect: DOMRect;
}) {
	const { t: translate, locale } = useI18n();
	const staffQuery = useQuery({
		queryKey: ["anime-staff", entity.id],
		queryFn: () => getStaffDetailsFn({ data: { id: entity.id } }),
		enabled: entity.kind === "staff" && entity.id > 0,
		staleTime: 1000 * 60 * 30,
	});

	const characterQuery = useQuery({
		queryKey: ["anime-character", entity.id, 0],
		queryFn: () => getCharacterDetailsFn({ data: { id: entity.id } }),
		enabled: entity.kind === "character" && entity.id > 0 && !entity.image,
		staleTime: 1000 * 60 * 30,
	});

	const animeQuery = useQuery({
		queryKey: ["anime-preview", entity.id],
		queryFn: () => getAnimePreviewFn({ data: { id: entity.id } }),
		enabled: entity.kind === "anime" && entity.id > 0,
		staleTime: 1000 * 60 * 30,
	});

	const studioQuery = useQuery({
		queryKey: ["anime-studio", entity.id],
		queryFn: () => getStudioDetailsFn({ data: { id: entity.id } }),
		enabled: entity.kind === "studio" && entity.id > 0,
		staleTime: 1000 * 60 * 30,
	});

	const showBelow = rect.top < 84;
	const left = Math.max(
		16,
		Math.min(window.innerWidth - 16, rect.left + rect.width / 2),
	);
	const top = showBelow ? rect.bottom + 8 : rect.top - 8;

	const cardStyle = {
		left: 0,
		top: 0,
		transform: showBelow
			? `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0) translateX(-50%)`
			: `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0) translate(-50%, -100%)`,
	} as const;

	if (entity.kind === "anime") {
		const data = animeQuery.data;
		const title = data?.title || entity.label;
		const cover = data?.cover || entity.image;
		const metaParts = [
			data?.year ? String(data.year) : null,
			formatShortAnimeFormat(data?.format, locale),
		].filter(Boolean);
		const subtitle =
			metaParts.length > 0
				? metaParts.join(" · ")
				: entity.subtitle || translate("infoPage.entity.anime");

		return (
			<div
				style={cardStyle}
				className="pointer-events-none fixed z-[300] will-change-transform"
			>
				<div
					role="tooltip"
					data-entity-preview="anime"
					className="waluna-hover-pop flex max-w-[260px] items-center gap-2.5 rounded-xl bg-[#16161a] p-2 pr-3 shadow-[0_10px_24px_rgba(0,0,0,0.7)] ring-1 ring-white/[0.06]"
				>
					<div className="relative h-12 w-8.5 shrink-0 overflow-hidden rounded-md bg-zinc-800/90">
						{cover ? (
							<OptimizedImage
								src={cover}
								alt={title}
								variant="poster"
								className="absolute inset-0 size-full"
								fallback={<AnimeFallbackMini />}
							/>
						) : animeQuery.isLoading ? (
							<LoadingMini />
						) : (
							<AnimeFallbackMini />
						)}
					</div>
					<div className="min-w-0">
						<p className="line-clamp-2 text-xs font-medium leading-snug text-zinc-100">
							{title}
						</p>
						<p className="mt-0.5 truncate text-[10.5px] text-zinc-400">
							{subtitle}
						</p>
					</div>
				</div>
			</div>
		);
	}

	if (entity.kind === "studio") {
		const data = studioQuery.data;
		const name = data?.name || entity.label;
		const topWorks = (data?.works ?? []).filter((w) => w.cover).slice(0, 3);

		return (
			<div
				style={cardStyle}
				className="pointer-events-none fixed z-[300] will-change-transform"
			>
				<div
					role="tooltip"
					data-entity-preview="studio"
					className="waluna-hover-pop flex max-w-[260px] items-center gap-2.5 rounded-xl bg-[#16161a] px-2.5 py-2 shadow-[0_10px_24px_rgba(0,0,0,0.7)] ring-1 ring-white/[0.06]"
				>
					<div className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/[0.06] p-1 text-zinc-300">
						{entity.image ? (
							<OptimizedImage
								src={entity.image}
								alt=""
								variant="logo"
								placeholder="none"
								className="size-full bg-transparent"
								imgClassName="object-contain object-center"
								fallback={<Building2 className="size-4" />}
							/>
						) : studioQuery.isLoading ? (
							<Loader2 className="size-3.5 animate-spin text-zinc-400" />
						) : (
							<Building2 className="size-4" />
						)}
					</div>
					<div className="min-w-0 flex-1">
						<p className="truncate text-xs font-medium text-zinc-100">{name}</p>
						<p className="text-[10.5px] text-zinc-400">
							{data?.isAnimationStudio === false
								? translate("infoPage.studio.producer")
								: translate("infoPage.studio.label")}
						</p>
					</div>
					{topWorks.length > 0 && (
						<div className="flex shrink-0 -space-x-1.5 pl-1">
							{topWorks.map((work) => (
								<div
									key={work.id}
									className="relative h-8 w-5.5 overflow-hidden rounded bg-zinc-800 ring-1 ring-[#16161a]"
								>
									{work.cover && (
										<OptimizedImage
											src={work.cover}
											alt={work.title}
											variant="poster"
											className="absolute inset-0 size-full"
										/>
									)}
								</div>
							))}
						</div>
					)}
				</div>
			</div>
		);
	}

	// staff or character
	const isStaff = entity.kind === "staff";
	const personName = isStaff
		? staffQuery.data?.name || entity.label
		: characterQuery.data?.name || entity.label;
	const personImage = isStaff
		? staffQuery.data?.image || entity.image
		: entity.image || characterQuery.data?.image;
	const personNative = isStaff
		? staffQuery.data?.nativeName
		: characterQuery.data?.nativeName;
	const isLoading = isStaff ? staffQuery.isLoading : characterQuery.isLoading;

	return (
		<div
			style={cardStyle}
			className="pointer-events-none fixed z-[300] will-change-transform"
		>
			<div
				role="tooltip"
				data-entity-preview={entity.kind}
				className="waluna-hover-pop flex max-w-[230px] items-center gap-2.5 rounded-xl bg-[#16161a] px-2.5 py-2 shadow-[0_10px_24px_rgba(0,0,0,0.7)] ring-1 ring-white/[0.06]"
			>
				<div className="relative size-9 shrink-0 overflow-hidden rounded-full bg-zinc-800">
					{personImage ? (
						<OptimizedImage
							src={personImage}
							alt={personName}
							variant="avatar"
							className="absolute inset-0 size-full"
							fallback={<PersonFallbackMini />}
						/>
					) : isLoading ? (
						<LoadingMini />
					) : (
						<PersonFallbackMini />
					)}
				</div>
				<div className="min-w-0">
					<p className="truncate text-xs font-medium text-zinc-100">
						{personName}
					</p>
					{personNative && (
						<p className="truncate text-[10.5px] text-zinc-400">
							{personNative}
						</p>
					)}
				</div>
			</div>
		</div>
	);
}

function PersonFallbackMini() {
	return (
		<div className="flex size-full items-center justify-center bg-zinc-800 text-zinc-500">
			<UserRound className="size-4" strokeWidth={1.6} />
		</div>
	);
}

function AnimeFallbackMini() {
	return (
		<div className="flex size-full items-center justify-center bg-zinc-800 text-zinc-500">
			<Film className="size-3.5" strokeWidth={1.6} />
		</div>
	);
}

function LoadingMini() {
	return (
		<div className="flex size-full items-center justify-center bg-zinc-800 text-zinc-500">
			<Loader2 className="size-3.5 animate-spin" />
		</div>
	);
}
