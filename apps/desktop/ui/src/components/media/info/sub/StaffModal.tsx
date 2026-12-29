import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
	ArrowLeft,
	BookOpen,
	Cake,
	ExternalLink,
	Globe,
	Heart,
	Loader2,
	MapPin,
	UserRound,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { getUiLocale, t as translateText, type UiLocale, useI18n } from "@/lib/i18n";
import { getStaffDetailsFn } from "@/server/anime";
import type { UnifiedPerson, UnifiedRelation } from "@/server/anime-adapter";
import {
	type AniListEntityKind,
	AniListEntityHoverPortal,
	type AniListEntityRef,
	GenderIcon,
	type HoveredAniListEntity,
	isAniListMangaUrl,
	MetaIconBadge,
	normalizeGender,
	parseAniListEntityUrl,
} from "./anilist-references";
import type { SelectedCharacterSeed } from "./CharacterModal";
import { FilmographySection } from "./FilmographySection";
import type { SelectedStudioSeed } from "./StudioModal";

export interface SelectedStaffSeed {
	id: number;
	name: string;
	nativeName?: string;
	image?: string;
	role?: string;
}

interface StaffModalProps {
	staff: SelectedStaffSeed | null;
	knownStaff?: UnifiedPerson[];
	knownCharacters?: UnifiedPerson[];
	knownRelations?: UnifiedRelation[];
	onSelectCharacter?: (character: SelectedCharacterSeed) => void;
	onSelectStudio?: (studio: SelectedStudioSeed) => void;
	onBack?: () => void;
	onClose: () => void;
}

export type SocialNetwork =
	| "x"
	| "instagram"
	| "youtube"
	| "pixiv"
	| "bluesky"
	| "tiktok"
	| "facebook"
	| "twitch"
	| "github"
	| "manga"
	| "website";

export type StaffDescriptionSegment =
	| { type: "text"; value: string }
	| { type: "link"; label: string; url: string; network: SocialNetwork }
	| { type: "entity"; kind: AniListEntityKind; id: number; label: string };

export function detectSocialNetwork(
	url: string,
	label?: string,
): SocialNetwork {
	if (isAniListMangaUrl(url)) return "manga";

	let host = "";
	try {
		host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
	} catch {
		host = url.toLowerCase();
	}
	const hint = `${host} ${(label ?? "").toLowerCase()}`;

	if (
		host === "x.com" ||
		host.endsWith(".x.com") ||
		host === "twitter.com" ||
		host.endsWith(".twitter.com") ||
		/\btwitter\b/.test(hint)
	) {
		return "x";
	}
	if (host === "instagram.com" || host.endsWith(".instagram.com")) {
		return "instagram";
	}
	if (
		host === "youtube.com" ||
		host.endsWith(".youtube.com") ||
		host === "youtu.be"
	) {
		return "youtube";
	}
	if (host === "pixiv.net" || host.endsWith(".pixiv.net")) {
		return "pixiv";
	}
	if (host === "bsky.app" || host.endsWith(".bsky.app")) {
		return "bluesky";
	}
	if (host === "tiktok.com" || host.endsWith(".tiktok.com")) {
		return "tiktok";
	}
	if (
		host === "facebook.com" ||
		host.endsWith(".facebook.com") ||
		host === "fb.com"
	) {
		return "facebook";
	}
	if (host === "twitch.tv" || host.endsWith(".twitch.tv")) {
		return "twitch";
	}
	if (host === "github.com" || host.endsWith(".github.com")) {
		return "github";
	}
	return "website";
}

function defaultLinkLabel(
	url: string,
	network: SocialNetwork,
	locale: UiLocale = getUiLocale(),
): string {
	switch (network) {
		case "x":
			return "Twitter / X";
		case "instagram":
			return "Instagram";
		case "youtube":
			return "YouTube";
		case "pixiv":
			return "Pixiv";
		case "bluesky":
			return "Bluesky";
		case "tiktok":
			return "TikTok";
		case "facebook":
			return "Facebook";
		case "twitch":
			return "Twitch";
		case "github":
			return "GitHub";
		case "manga":
			return translateText("infoPage.sourceMaterial.manga", undefined, locale);
		default:
			try {
				return new URL(url).hostname.replace(/^www\./, "");
			} catch {
				return url;
			}
	}
}

export function parseStaffDescription(
	raw: string,
	locale: UiLocale = getUiLocale(),
): StaffDescriptionSegment[] {
	if (!raw) return [];
	const cleaned = raw
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(
			/<a\s+[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
			(_m, href: string, inner: string) => {
				const text = inner.replace(/<[^>]+>/g, "").trim();
				return `[${text || href}](${href})`;
			},
		)
		.replace(/<\/?(i|b|em|strong|p)[^>]*>/gi, "")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#0?39;/g, "'")
		.replace(/\*\*([^*]+)\*\*/g, "$1")
		.replace(/__([^_]+)__/g, "$1")
		.replace(/~![\s\S]*?!~/g, "")
		.replace(/\s*\((?:Source|From):[^)]+\)\s*$/gim, "")
		.replace(/\n{3,}/g, "\n\n")
		.trim();

	if (!cleaned) return [];

	const segments: StaffDescriptionSegment[] = [];
	// Match markdown links [Label](https://...) OR bare URLs https://...
	const tokenRegex =
		/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s<>()]+)/g;
	let cursor = 0;

	for (const match of cleaned.matchAll(tokenRegex)) {
		const idx = match.index ?? 0;
		if (idx > cursor) {
			segments.push({ type: "text", value: cleaned.slice(cursor, idx) });
		}

		if (match[1] !== undefined && match[2] !== undefined) {
			const url = match[2].trim();
			const entity = parseAniListEntityUrl(url);
			if (entity) {
				segments.push({
					type: "entity",
					kind: entity.kind,
					id: entity.id,
					label: match[1].trim() || url,
				});
			} else {
				const network = detectSocialNetwork(url, match[1]);
				const label = match[1].trim() || defaultLinkLabel(url, network, locale);
				segments.push({ type: "link", label, url, network });
			}
			cursor = idx + match[0].length;
		} else if (match[3] !== undefined) {
			let rawUrl = match[3];
			let trailing = "";
			while (/[.,;:!?]$/.test(rawUrl)) {
				trailing = rawUrl.slice(-1) + trailing;
				rawUrl = rawUrl.slice(0, -1);
			}
			const entity = parseAniListEntityUrl(rawUrl);
			if (entity) {
				const slug = rawUrl.split("/").filter(Boolean).pop() ?? "";
				const label =
					slug && !/^\d+$/.test(slug)
						? decodeURIComponent(slug).replace(/[-_]+/g, " ")
						: entity.kind === "anime"
							? translateText(
									"infoPage.entity.animeWithId",
									{ id: entity.id },
									locale,
								)
							: entity.kind === "studio"
								? translateText(
										"infoPage.entity.studioWithId",
										{ id: entity.id },
										locale,
									)
								: `#${entity.id}`;
				segments.push({
					type: "entity",
					kind: entity.kind,
					id: entity.id,
					label,
				});
			} else {
				const network = detectSocialNetwork(rawUrl);
				segments.push({
					type: "link",
					label: defaultLinkLabel(rawUrl, network, locale),
					url: rawUrl,
					network,
				});
			}
			if (trailing) {
				segments.push({ type: "text", value: trailing });
			}
			cursor = idx + match[0].length;
		}
	}

	if (cursor < cleaned.length) {
		segments.push({ type: "text", value: cleaned.slice(cursor) });
	}

	return segments;
}

function SocialNetworkIcon({ network }: { network: SocialNetwork }) {
	switch (network) {
		case "x":
			return (
				<svg
					viewBox="0 0 24 24"
					fill="currentColor"
					aria-hidden="true"
					className="size-3 shrink-0"
				>
					<path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
				</svg>
			);
		case "instagram":
			return (
				<svg
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					strokeWidth="2"
					strokeLinecap="round"
					strokeLinejoin="round"
					aria-hidden="true"
					className="size-3 shrink-0"
				>
					<rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
					<path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
					<line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
				</svg>
			);
		case "youtube":
			return (
				<svg
					viewBox="0 0 24 24"
					fill="currentColor"
					aria-hidden="true"
					className="size-3 shrink-0"
				>
					<path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31.3 31.3 0 0 0 0 12a31.3 31.3 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31.3 31.3 0 0 0 24 12a31.3 31.3 0 0 0-.5-5.8ZM9.6 15.6V8.4l6.3 3.6-6.3 3.6Z" />
				</svg>
			);
		case "pixiv":
			return (
				<svg
					viewBox="0 0 24 24"
					fill="currentColor"
					aria-hidden="true"
					className="size-3 shrink-0"
				>
					<path d="M12.3 3.5c-4.7 0-8.1 2.7-8.8 6.4-.1.5.2.9.7 1 .4.1.9-.2 1-.6.5-2.6 2.8-4.7 6.3-4.9v14.8c0 .5.4.9.9.9s.9-.4.9-.9v-4c.6.2 1.2.3 1.9.3 3.6 0 6.3-2.5 6.3-6.1 0-4.1-3.3-6.9-9.2-6.9Zm1 11.2c-.8 0-1.5-.2-2-.5V5.4c.3 0 .7-.1 1-.1 4.4 0 7.1 2 7.1 5.1 0 2.6-2 4.3-6.1 4.3Z" />
				</svg>
			);
		case "bluesky":
			return (
				<svg
					viewBox="0 0 24 24"
					fill="currentColor"
					aria-hidden="true"
					className="size-3 shrink-0"
				>
					<path d="M5.2 3.7C7.9 5.7 10.8 9.8 12 12.2c1.2-2.4 4.1-6.5 6.8-8.5 1.9-1.4 4.9-2.5 4.9 1 0 .7-.4 5.8-.6 6.6-.8 2.9-3.7 3.6-6.3 3.2 4.5.8 5.6 3.3 3.2 5.8-4.7 4.8-6.8-1.2-7.3-2.7-.1-.3-.2-.5-.2-.5s-.1.2-.2.5c-.5 1.5-2.6 7.5-7.3 2.7-2.4-2.5-1.3-5 3.2-5.8-2.6.4-5.5-.3-6.3-3.2-.2-.8-.6-5.9-.6-6.6 0-3.5 3-2.4 4.9-1Z" />
				</svg>
			);
		case "tiktok":
			return (
				<svg
					viewBox="0 0 24 24"
					fill="currentColor"
					aria-hidden="true"
					className="size-3 shrink-0"
				>
					<path d="M19.6 6.7a4.8 4.8 0 0 1-3.8-4.5h-3.1v13.2a2.7 2.7 0 1 1-1.9-2.6V9.6a5.8 5.8 0 1 0 5 5.8V8.8a7.8 7.8 0 0 0 3.8 1V6.7Z" />
				</svg>
			);
		case "facebook":
			return (
				<svg
					viewBox="0 0 24 24"
					fill="currentColor"
					aria-hidden="true"
					className="size-3 shrink-0"
				>
					<path d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5Z" />
				</svg>
			);
		case "twitch":
			return (
				<svg
					viewBox="0 0 24 24"
					fill="currentColor"
					aria-hidden="true"
					className="size-3 shrink-0"
				>
					<path d="M4.3 2 2 5.4v14.8h5.2V22h2.9l2.4-1.8h3.7L22 14.4V2H4.3Zm15.9 11.6-3.1 3.1h-4.7l-2.4 2.4v-2.4H5.8V3.8h14.4v9.8ZM16.4 7h-1.8v5.2h1.8V7Zm-4.9 0H9.7v5.2h1.8V7Z" />
				</svg>
			);
		case "github":
			return (
				<svg
					viewBox="0 0 24 24"
					fill="currentColor"
					aria-hidden="true"
					className="size-3 shrink-0"
				>
					<path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.9 1.53 2.35 1.09 2.92.83.09-.65.35-1.09.64-1.34-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02A9.56 9.56 0 0 1 12 6.84c.85 0 1.71.11 2.5.33 1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.69-4.57 4.93.36.31.68.92.68 1.85v2.75c0 .27.18.58.69.48A10 10 0 0 0 12 2Z" />
				</svg>
			);
		case "manga":
			return <BookOpen className="size-3 shrink-0" />;
		default:
			return <Globe className="size-3 shrink-0" />;
	}
}

export function StaffModal({
	staff,
	knownStaff,
	knownCharacters,
	knownRelations,
	onSelectCharacter,
	onSelectStudio,
	onBack,
	onClose,
}: StaffModalProps) {
	const { t, locale } = useI18n();
	const navigate = useNavigate();
	const [current, setCurrent] = useState<SelectedStaffSeed | null>(staff);
	const [history, setHistory] = useState<SelectedStaffSeed[]>([]);
	const [hoveredEntity, setHoveredEntity] =
		useState<HoveredAniListEntity | null>(null);

	useEffect(() => {
		setCurrent(staff);
		setHistory([]);
		setHoveredEntity(null);
	}, [staff]);

	useEffect(() => {
		setHoveredEntity(null);
	}, [current?.id]);

	const detailQuery = useQuery({
		queryKey: ["anime-staff", current?.id ?? 0],
		queryFn: () => getStaffDetailsFn({ data: { id: current!.id } }),
		enabled: Boolean(current?.id && current.id > 0),
		staleTime: 1000 * 60 * 30,
	});

	const detail = detailQuery.data;
	const displayName = detail?.name || current?.name || "";
	const displayNative = detail?.nativeName || current?.nativeName;
	const displayImage = detail?.image || current?.image;

	const works = detail?.works ?? [];
	const voicedCharacters = detail?.voicedCharacters ?? [];

	const genderInfo = useMemo(
		() => normalizeGender(detail?.gender, locale),
		[detail?.gender, locale],
	);

	const birthdayTooltip = useMemo(() => {
		const parts: string[] = [];
		if (detail?.age) parts.push(t("infoPage.ageYears", { age: detail.age }));
		if (detail?.birthday) parts.push(detail.birthday);
		return parts.length > 0 ? parts.join(" · ") : null;
	}, [detail?.age, detail?.birthday, t]);

	const homeTown = detail?.homeTown?.trim() || null;

	const favouritesCount =
		typeof detail?.favourites === "number" && detail.favourites > 0
			? detail.favourites
			: null;

	const hasMetaIcons = Boolean(
		genderInfo || birthdayTooltip || homeTown || favouritesCount !== null,
	);

	const descriptionSegments = useMemo(
		() => parseStaffDescription(detail?.description ?? "", locale),
		[detail?.description, locale],
	);

	const buildEntityRef = useCallback(
		(kind: AniListEntityKind, id: number, label: string): AniListEntityRef => {
			if (kind === "staff") {
				const found = knownStaff?.find((p) => p.id === id);
				return { kind, id, label: found?.name || label, image: found?.image };
			}
			if (kind === "character") {
				const found = knownCharacters?.find((p) => p.id === id);
				return { kind, id, label: found?.name || label, image: found?.image };
			}
			if (kind === "anime") {
				const workMatch = works.find((w) => w.id === id);
				if (workMatch) {
					return {
						kind,
						id,
						label: workMatch.title || label,
						image: workMatch.cover,
					};
				}
				const relMatch = knownRelations?.find((r) => r.id === id);
				if (relMatch) {
					return {
						kind,
						id,
						label: relMatch.title || label,
						image: relMatch.poster,
					};
				}
			}
			return { kind, id, label };
		},
		[knownCharacters, knownRelations, knownStaff, works],
	);

	const handleSelectEntity = useCallback(
		(kind: AniListEntityKind, id: number, label: string) => {
			setHoveredEntity(null);
			if (kind === "staff") {
				if (id === current?.id) return;
				const found = knownStaff?.find((p) => p.id === id);
				if (current) setHistory((prev) => [...prev, current]);
				setCurrent({
					id,
					name: found?.name || label,
					nativeName: found?.nativeName,
					image: found?.image,
					role: found?.role,
				});
				return;
			}
			if (kind === "anime") {
				onClose();
				void navigate({
					to: "/info/$id",
					params: { id: String(id) },
					search: { source: "anilist" as const },
				});
				return;
			}
			if (kind === "studio" && onSelectStudio) {
				onSelectStudio({ id, name: label });
				return;
			}
			if (kind === "character" && onSelectCharacter) {
				const found = knownCharacters?.find((p) => p.id === id);
				onSelectCharacter({
					id,
					name: found?.name || label,
					nativeName: found?.nativeName,
					image: found?.image,
					role: found?.role,
				});
			}
		},
		[
			current,
			knownCharacters,
			knownStaff,
			navigate,
			onClose,
			onSelectCharacter,
			onSelectStudio,
		],
	);

	const handleBack = useCallback(() => {
		setHoveredEntity(null);
		if (history.length > 0) {
			const last = history[history.length - 1];
			setCurrent(last);
			setHistory((prev) => prev.slice(0, -1));
			return;
		}
		onBack?.();
	}, [history, onBack]);

	return (
		<>
			<Dialog
				open={Boolean(staff)}
				onOpenChange={(nextOpen) => {
					if (!nextOpen) {
						setHoveredEntity(null);
						onClose();
					}
				}}
			>
				<DialogContent
					aria-describedby={undefined}
					onOpenAutoFocus={(event) => event.preventDefault()}
					className="max-w-xl overflow-hidden rounded-2xl border-0 bg-[#0b0b0d] p-0 text-zinc-100 shadow-[0_28px_80px_rgba(0,0,0,0.88)]"
				>
					<DialogHeader className="sr-only">
						<DialogTitle>
							{displayName || t("infoPage.staff.fallbackTitle")}
						</DialogTitle>
					</DialogHeader>

					<div
						key={current?.id ?? 0}
						className="animate-in fade-in-0 zoom-in-[0.985] space-y-5 p-6 duration-200"
					>
						{/* Header (minimal, zero borders) */}
						<div className="flex items-center gap-4 pr-8">
							<div className="relative size-20 shrink-0 overflow-hidden rounded-full bg-zinc-900 sm:size-22">
								{displayImage ? (
									<OptimizedImage
										src={displayImage}
										alt={displayName}
										variant="avatar"
										className="absolute inset-0 size-full"
										fallback={<StaffFallbackIcon />}
									/>
								) : (
									<StaffFallbackIcon />
								)}
							</div>

							<div className="min-w-0 flex-1">
								{(history.length > 0 || onBack) && (
									<button
										type="button"
										onClick={handleBack}
										className="mb-1 inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 transition-colors hover:text-zinc-200"
									>
										<ArrowLeft className="size-3" />
										<span>{t("infoPage.back")}</span>
									</button>
								)}
								<div className="flex items-center gap-2">
									<h2 className="truncate text-lg font-semibold leading-tight tracking-tight text-white sm:text-xl">
										{displayName}
									</h2>
									{detail?.siteUrl && (
										<a
											href={detail.siteUrl}
											target="_blank"
											rel="noreferrer"
											title={t("infoPage.viewOnAnilist")}
											aria-label={t("infoPage.viewOnAnilist")}
											className="shrink-0 text-zinc-500 transition-colors hover:text-zinc-200"
										>
											<ExternalLink className="size-3.5" />
										</a>
									)}
								</div>
								{displayNative && (
									<p className="mt-0.5 truncate text-xs text-zinc-500">
										{displayNative}
									</p>
								)}
								{hasMetaIcons && (
									<div className="mt-2.5 flex items-center gap-3 text-[11.5px]">
										{genderInfo && (
											<MetaIconBadge label={genderInfo.label}>
												<GenderIcon kind={genderInfo.kind} />
											</MetaIconBadge>
										)}
										{birthdayTooltip && (
											<MetaIconBadge label={birthdayTooltip}>
												<Cake className="size-3.5" aria-hidden="true" />
											</MetaIconBadge>
										)}
										{homeTown && (
											<MetaIconBadge label={homeTown}>
												<MapPin className="size-3.5" aria-hidden="true" />
											</MetaIconBadge>
										)}
										{favouritesCount !== null && (
											<MetaIconBadge
												label={
													favouritesCount === 1
														? t("infoPage.favourites.one")
														: t("infoPage.favourites.other", {
																count: favouritesCount.toLocaleString(locale),
															})
												}
											>
												<Heart className="size-3.5" aria-hidden="true" />
												<span className="tabular-nums">
													{favouritesCount.toLocaleString(locale)}
												</span>
											</MetaIconBadge>
										)}
									</div>
								)}
							</div>
						</div>

						{/* Bio + filterable filmography (hidden scrollbar, scroll active) */}
						<div
							onScroll={() => setHoveredEntity(null)}
							className="no-scrollbar max-h-[54vh] space-y-5 overflow-y-auto text-[13.5px] leading-relaxed text-zinc-300/95"
						>
							{detailQuery.isLoading ? (
								<div className="flex items-center justify-center py-8 text-zinc-500">
									<Loader2 className="size-4 animate-spin" />
								</div>
							) : (
								<>
									{descriptionSegments.length > 0 ? (
										<div className="whitespace-pre-line">
											{descriptionSegments.map((seg, idx) => {
												if (seg.type === "entity") {
													const entity = buildEntityRef(
														seg.kind,
														seg.id,
														seg.label,
													);
													return (
														<button
															key={`ent-${seg.kind}-${seg.id}-${idx}`}
															type="button"
															onMouseEnter={(e) =>
																setHoveredEntity({
																	entity,
																	rect: e.currentTarget.getBoundingClientRect(),
																})
															}
															onMouseLeave={() => setHoveredEntity(null)}
															onFocus={(e) => {
																if (e.currentTarget.matches?.(":focus-visible")) {
																	setHoveredEntity({
																		entity,
																		rect: e.currentTarget.getBoundingClientRect(),
																	});
																}
															}}
															onBlur={() => setHoveredEntity(null)}
															onClick={(e) => {
																e.currentTarget.blur();
																handleSelectEntity(
																	seg.kind,
																	seg.id,
																	seg.label,
																);
															}}
															className="inline cursor-pointer rounded-[2px] font-medium text-zinc-100 underline decoration-white/30 underline-offset-[3px] transition-colors hover:text-white hover:decoration-white/80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/50"
														>
															{seg.label}
														</button>
													);
												}
												if (seg.type === "link") {
													return (
														<a
															key={`link-${idx}-${seg.url}`}
															href={seg.url}
															target="_blank"
															rel="noreferrer"
															className="mx-0.5 inline-flex items-center gap-1.5 rounded-md bg-white/[0.06] px-2 py-0.5 align-baseline text-[12px] font-medium text-zinc-200 transition-colors hover:bg-white/[0.14] hover:text-white"
														>
															<SocialNetworkIcon network={seg.network} />
															<span>{seg.label}</span>
														</a>
													);
												}
												return <span key={`txt-${idx}`}>{seg.value}</span>;
											})}
										</div>
									) : works.length === 0 && voicedCharacters.length === 0 ? (
										<p className="py-4 text-center text-xs text-zinc-500">
											{t("infoPage.noDescription")}
										</p>
									) : null}

									<div className="space-y-2.5">
										{voicedCharacters.length > 0 && (
											<FilmographySection
												key={`chars-${current?.id ?? 0}`}
												title={t("infoPage.staff.voicedCharacters")}
												items={voicedCharacters}
												getKey={(ch) => `${ch.id}-${ch.animeId ?? 0}`}
												getYear={(ch) => ch.year}
												getSearchText={(ch) =>
													`${ch.name} ${ch.nativeName ?? ""} ${ch.animeTitle ?? ""}`
												}
												renderItem={(ch) => (
													<div className="group relative min-w-0">
														<button
															type="button"
															onClick={() => {
																onSelectCharacter?.({
																	id: ch.id,
																	name: ch.name,
																	nativeName: ch.nativeName ?? undefined,
																	image: ch.image ?? undefined,
																	role: ch.role ?? undefined,
																});
															}}
															title={
																ch.animeTitle
																	? `${ch.name} · ${ch.animeTitle}`
																	: ch.name
															}
															className="block w-full cursor-pointer text-left"
														>
															<div className="relative aspect-[2/3] w-full overflow-hidden rounded-lg bg-zinc-900">
																{ch.image ? (
																	<OptimizedImage
																		src={ch.image}
																		alt={ch.name}
																		variant="avatar"
																		className="absolute inset-0 size-full"
																		imgClassName="transition-transform duration-300 group-hover:scale-105"
																	/>
																) : (
																	<StaffFallbackIcon />
																)}
															</div>
															<p className="mt-1 line-clamp-1 text-[10.5px] font-medium text-zinc-200 transition-colors group-hover:text-white">
																{ch.name}
															</p>
															{ch.animeTitle && (
																<p className="line-clamp-1 text-[9.5px] text-zinc-500">
																	{ch.animeTitle}
																</p>
															)}
														</button>
														{ch.animeCover && ch.animeId && (
															<Link
																to="/info/$id"
																params={{ id: String(ch.animeId) }}
																search={{ source: "anilist" as const }}
																onClick={onClose}
																title={ch.animeTitle ?? t("infoPage.openAnime")}
																aria-label={
																	ch.animeTitle
																		? t("infoPage.openTitle", {
																				title: ch.animeTitle,
																			})
																		: t("infoPage.openAnime")
																}
																className="absolute bottom-[34px] right-1 z-10 h-8 w-5.5 overflow-hidden rounded-[4px] bg-zinc-900 shadow-md ring-1 ring-[#0b0b0d] transition-transform duration-150 hover:scale-110"
															>
																<OptimizedImage
																	src={ch.animeCover}
																	alt={ch.animeTitle ?? ""}
																	variant="poster"
																	className="absolute inset-0 size-full"
																/>
															</Link>
														)}
													</div>
												)}
											/>
										)}

										{works.length > 0 && (
											<FilmographySection
												key={`works-${current?.id ?? 0}`}
												title={t("infoPage.works")}
												items={works}
												getKey={(work) => work.id}
												getYear={(work) => work.year}
												getSearchText={(work) =>
													`${work.title} ${work.role ?? ""}`
												}
												renderItem={(work) => (
													<Link
														to="/info/$id"
														params={{ id: String(work.id) }}
														search={{ source: "anilist" as const }}
														onClick={onClose}
														title={work.title}
														className="group block min-w-0"
													>
														<div className="relative aspect-[2/3] w-full overflow-hidden rounded-lg bg-zinc-900">
															{work.cover ? (
																<OptimizedImage
																	src={work.cover}
																	alt={work.title}
																	variant="poster"
																	className="absolute inset-0 size-full"
																	imgClassName="transition-transform duration-300 group-hover:scale-105"
																/>
															) : null}
														</div>
														<p className="mt-1 line-clamp-1 text-[10.5px] text-zinc-400 transition-colors group-hover:text-zinc-100">
															{work.title}
														</p>
													</Link>
												)}
											/>
										)}
									</div>
								</>
							)}
						</div>
					</div>
				</DialogContent>
			</Dialog>

			<AniListEntityHoverPortal hovered={hoveredEntity} />
		</>
	);
}

function StaffFallbackIcon() {
	return (
		<div className="flex size-full items-center justify-center bg-zinc-900 text-zinc-600">
			<UserRound className="size-1/2" strokeWidth={1.5} />
		</div>
	);
}
