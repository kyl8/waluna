import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
	ArrowLeft,
	Cake,
	ChevronRight,
	Droplet,
	ExternalLink,
	Heart,
	Loader2,
	UserRound,
} from "lucide-react";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useState,
} from "react";
import { createPortal } from "react-dom";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { useI18n } from "@/lib/i18n";
import {
	type CharacterMentionRef,
	getCharacterDetailsFn,
	getStaffDetailsFn,
} from "@/server/anime";
import type { UnifiedPerson } from "@/server/anime-adapter";
import {
	type AniListEntityKind,
	AniListEntityHoverPortal,
	GenderIcon,
	type HoveredAniListEntity,
	MetaIconBadge,
	normalizeGender,
	parseAniListEntityUrl,
} from "./anilist-references";
import { FilmographySection } from "./FilmographySection";
import type { SelectedStaffSeed } from "./StaffModal";
import type { SelectedStudioSeed } from "./StudioModal";

export interface SelectedCharacterSeed {
	id: number;
	name: string;
	nativeName?: string;
	image?: string;
	role?: string;
}

interface CharacterModalProps {
	animeId?: number;
	cast: UnifiedPerson[];
	character: SelectedCharacterSeed | null;
	onSelectStaff?: (staff: SelectedStaffSeed) => void;
	onSelectStudio?: (studio: SelectedStudioSeed) => void;
	onClose: () => void;
}

interface HoveredMention {
	character: CharacterMentionRef;
	rect: DOMRect;
}

type DescriptionSegment =
	| { type: "text"; value: string }
	| { type: "mention"; label: string; character: CharacterMentionRef }
	| { type: "entity"; kind: Exclude<AniListEntityKind, "character">; id: number; label: string }
	| { type: "spoiler"; value: string };

export function CharacterModal({
	animeId,
	cast,
	character,
	onSelectStaff,
	onSelectStudio,
	onClose,
}: CharacterModalProps) {
	const { t, locale } = useI18n();
	const navigate = useNavigate();
	const queryClient = useQueryClient();
	const [current, setCurrent] = useState<SelectedCharacterSeed | null>(
		character,
	);
	const [history, setHistory] = useState<SelectedCharacterSeed[]>([]);
	const [hoveredMention, setHoveredMention] = useState<HoveredMention | null>(
		null,
	);
	const [hoveredEntity, setHoveredEntity] =
		useState<HoveredAniListEntity | null>(null);

	useEffect(() => {
		setCurrent(character);
		setHistory([]);
		setHoveredMention(null);
		setHoveredEntity(null);
	}, [character]);

	useEffect(() => {
		setHoveredMention(null);
		setHoveredEntity(null);
	}, [current?.id]);

	const detailQuery = useQuery({
		queryKey: ["anime-character", current?.id ?? 0, animeId ?? 0],
		queryFn: () =>
			getCharacterDetailsFn({
				data: { id: current!.id, mediaId: animeId },
			}),
		enabled: Boolean(current?.id && current.id > 0),
		staleTime: 1000 * 60 * 30,
	});

	const detail = detailQuery.data;

	const knownCharacters = useMemo(() => {
		const byId = new Map<number, CharacterMentionRef>();
		for (const person of cast) {
			if (!person.id) continue;
			byId.set(person.id, {
				id: person.id,
				name: person.name,
				nativeName: person.nativeName,
				image: person.image,
				role: person.role,
			});
		}
		for (const rel of detail?.relatedCharacters ?? []) {
			if (!rel.id) continue;
			const existing = byId.get(rel.id);
			byId.set(rel.id, {
				id: rel.id,
				name: rel.name || existing?.name || "",
				nativeName: rel.nativeName ?? existing?.nativeName,
				alternativeNames: rel.alternativeNames ?? existing?.alternativeNames,
				image: rel.image ?? existing?.image,
				role: rel.role ?? existing?.role,
			});
		}
		return Array.from(byId.values());
	}, [cast, detail?.relatedCharacters]);

	const selectMention = useCallback(
		(target: CharacterMentionRef) => {
			if (!target.id || target.id === current?.id) return;
			setHoveredMention(null);
			if (current) {
				setHistory((prev) => [...prev, current]);
			}
			setCurrent({
				id: target.id,
				name: target.name,
				nativeName: target.nativeName,
				image: target.image,
				role: target.role,
			});
		},
		[current],
	);

	const handleBack = useCallback(() => {
		setHoveredMention(null);
		setHoveredEntity(null);
		setHistory((prev) => {
			if (prev.length === 0) return prev;
			const last = prev[prev.length - 1];
			setCurrent(last);
			return prev.slice(0, -1);
		});
	}, []);

	const handleSelectEntity = useCallback(
		(
			kind: Exclude<AniListEntityKind, "character">,
			id: number,
			label: string,
		) => {
			setHoveredEntity(null);
			setHoveredMention(null);
			if (kind === "anime") {
				onClose();
				void navigate({
					to: "/info/$id",
					params: { id: String(id) },
					search: { source: "anilist" as const },
				});
				return;
			}
			if (kind === "staff" && onSelectStaff) {
				onSelectStaff({ id, name: label });
				return;
			}
			if (kind === "studio" && onSelectStudio) {
				onSelectStudio({ id, name: label });
			}
		},
		[navigate, onClose, onSelectStaff, onSelectStudio],
	);

	const displayName = detail?.name || current?.name || "";
	const displayNative = detail?.nativeName || current?.nativeName;
	const displayImage = detail?.image || current?.image;

	const genderInfo = useMemo(
		() => normalizeGender(detail?.gender, locale),
		[detail?.gender, locale],
	);

	const birthdayTooltip = useMemo(() => {
		const parts: string[] = [];
		const cleanAge = detail?.age?.trim();
		if (cleanAge) {
			parts.push(
				/\b(?:anos?|years?(?:\s+old)?)\b/i.test(cleanAge)
					? cleanAge
					: t("infoPage.ageYears", { age: cleanAge }),
			);
		}
		if (detail?.birthday?.trim()) {
			parts.push(detail.birthday.trim());
		}
		return parts.length > 0 ? parts.join(" · ") : null;
	}, [detail?.age, detail?.birthday, t]);

	const bloodTypeTooltip = useMemo(() => {
		const bt = detail?.bloodType?.trim();
		return bt ? t("infoPage.bloodType", { type: bt }) : null;
	}, [detail?.bloodType, t]);

	const favouritesCount =
		typeof detail?.favourites === "number" && detail.favourites > 0
			? detail.favourites
			: null;

	const hasMetaIcons = Boolean(
		genderInfo ||
			birthdayTooltip ||
			bloodTypeTooltip ||
			favouritesCount !== null,
	);

	const appearances = detail?.appearances ?? [];

	const descriptionSegments = useMemo(
		() =>
			parseCharacterDescription(
				detail?.description ?? "",
				knownCharacters,
				current?.id ?? -1,
			),
		[current?.id, detail?.description, knownCharacters],
	);

	const open = Boolean(character);

	return (
		<>
			<Dialog
				open={open}
				onOpenChange={(nextOpen) => {
					if (!nextOpen) {
						setHoveredMention(null);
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
							{displayName || t("infoPage.character.fallbackTitle")}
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
										fallback={<CharacterFallbackIcon />}
									/>
								) : (
									<CharacterFallbackIcon />
								)}
							</div>

							<div className="min-w-0 flex-1">
								{history.length > 0 && (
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
										{bloodTypeTooltip && (
											<MetaIconBadge label={bloodTypeTooltip}>
												<Droplet className="size-3.5" aria-hidden="true" />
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

						{/* Bio + Appearances (scrollbar hidden, scroll active) */}
						<div
							onScroll={() => {
								setHoveredMention(null);
								setHoveredEntity(null);
							}}
							className="no-scrollbar max-h-[52vh] space-y-5 overflow-y-auto text-[13.5px] leading-relaxed text-zinc-300/95"
						>
							{detailQuery.isLoading ? (
								<div className="flex items-center justify-center py-8 text-zinc-500">
									<Loader2 className="size-4 animate-spin" />
								</div>
							) : (
								<>
									{descriptionSegments.length > 0 ? (
										<p className="whitespace-pre-line">
											{renderSegments(
												descriptionSegments,
												(char, el) => {
													setHoveredEntity(null);
													setHoveredMention({
														character: char,
														rect: el.getBoundingClientRect(),
													});
												},
												() => setHoveredMention(null),
												selectMention,
												(kind, id, label, el) => {
													setHoveredMention(null);
													setHoveredEntity({
														entity: { kind, id, label },
														rect: el.getBoundingClientRect(),
													});
												},
												() => setHoveredEntity(null),
												handleSelectEntity,
												knownCharacters,
												current?.id ?? -1,
											)}
										</p>
									) : appearances.length === 0 ? (
										<p className="py-4 text-center text-xs text-zinc-500">
											{t("infoPage.noDescription")}
										</p>
									) : null}

									{appearances.length > 1 && (
										<FilmographySection
											key={`appearances-${current?.id ?? 0}`}
											title={t("infoPage.character.appearances")}
											items={appearances}
											getKey={(item) => item.id}
											getYear={(item) => item.year}
											getSearchText={(item) => item.title}
											renderItem={(item) => (
												<Link
													to="/info/$id"
													params={{ id: String(item.id) }}
													search={{ source: "anilist" as const }}
													onClick={onClose}
													title={item.title}
													className="group block min-w-0"
												>
													<div className="relative aspect-[2/3] w-full overflow-hidden rounded-lg bg-zinc-900">
														{item.cover ? (
															<OptimizedImage
																src={item.cover}
																alt={item.title}
																variant="poster"
																className="absolute inset-0 size-full"
																imgClassName="transition-transform duration-300 group-hover:scale-105"
															/>
														) : null}
													</div>
													<p className="mt-1 line-clamp-1 text-[10.5px] text-zinc-400 transition-colors group-hover:text-zinc-100">
														{item.title}
													</p>
												</Link>
											)}
										/>
									)}
								</>
							)}
						</div>

						{/* Voice Actor (clickable + hoverable like Criadores) */}
						{detail?.voiceActor &&
							(detail.voiceActor.id && onSelectStaff ? (
								<button
									type="button"
									onMouseEnter={() => {
										const vaId = detail.voiceActor?.id;
										if (!vaId) return;
										void queryClient.prefetchQuery({
											queryKey: ["anime-staff", vaId],
											queryFn: () => getStaffDetailsFn({ data: { id: vaId } }),
											staleTime: 1000 * 60 * 30,
										});
									}}
									onClick={() => {
										const va = detail.voiceActor;
										if (!va?.id) return;
										setHoveredMention(null);
										setHoveredEntity(null);
										onSelectStaff({
											id: va.id,
											name: va.name,
											nativeName: va.nativeName,
											image: va.image,
										});
									}}
									className="group/va flex w-full cursor-pointer items-center gap-3 rounded-xl bg-white/[0.03] px-3.5 py-2.5 text-left transition-[background-color,transform] duration-150 hover:bg-white/[0.075] active:scale-[0.992]"
								>
									<div className="relative size-8 shrink-0 overflow-hidden rounded-full bg-zinc-900">
										{detail.voiceActor.image ? (
											<OptimizedImage
												src={detail.voiceActor.image}
												alt={detail.voiceActor.name}
												variant="avatar"
												className="absolute inset-0 size-full transition-transform duration-200 group-hover/va:scale-105"
												fallback={<CharacterFallbackIcon />}
											/>
										) : (
											<CharacterFallbackIcon />
										)}
									</div>
									<div className="min-w-0 flex-1">
										<p className="truncate text-xs font-medium text-zinc-200 transition-colors group-hover/va:text-white">
											{detail.voiceActor.name}
											{detail.voiceActor.nativeName ? (
												<span className="font-normal text-zinc-500">
													{" "}
													· {detail.voiceActor.nativeName}
												</span>
											) : null}
										</p>
									</div>
									<span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] text-zinc-500 transition-colors group-hover/va:text-zinc-300">
										<span>{t("infoPage.character.originalVoice")}</span>
										<ChevronRight className="size-3 transition-transform duration-150 group-hover/va:translate-x-0.5" />
									</span>
								</button>
							) : (
								<div className="flex items-center gap-3 rounded-xl bg-white/[0.03] px-3.5 py-2.5">
									<div className="relative size-8 shrink-0 overflow-hidden rounded-full bg-zinc-900">
										{detail.voiceActor.image ? (
											<OptimizedImage
												src={detail.voiceActor.image}
												alt={detail.voiceActor.name}
												variant="avatar"
												className="absolute inset-0 size-full"
												fallback={<CharacterFallbackIcon />}
											/>
										) : (
											<CharacterFallbackIcon />
										)}
									</div>
									<div className="min-w-0 flex-1">
										<p className="truncate text-xs font-medium text-zinc-200">
											{detail.voiceActor.name}
											{detail.voiceActor.nativeName ? (
												<span className="font-normal text-zinc-500">
													{" "}
													· {detail.voiceActor.nativeName}
												</span>
											) : null}
										</p>
									</div>
									<span className="shrink-0 text-[10.5px] text-zinc-500">
										{t("infoPage.character.originalVoice")}
									</span>
								</div>
							))}
					</div>
				</DialogContent>
			</Dialog>

			{hoveredMention &&
				typeof document !== "undefined" &&
				createPortal(
					<MentionHoverPreview
						character={hoveredMention.character}
						rect={hoveredMention.rect}
					/>,
					document.body,
				)}
			<AniListEntityHoverPortal hovered={hoveredEntity} />
		</>
	);
}

/** Hover preview: strictly photo + name (pure GPU composited, zero backdrop blur) */
function MentionHoverPreview({
	character,
	rect,
}: {
	character: CharacterMentionRef;
	rect: DOMRect;
}) {
	const showBelow = rect.top < 72;
	const left = Math.max(
		16,
		Math.min(window.innerWidth - 16, rect.left + rect.width / 2),
	);
	const top = showBelow ? rect.bottom + 8 : rect.top - 8;

	return (
		<div
			style={{
				left: 0,
				top: 0,
				transform: showBelow
					? `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0) translateX(-50%)`
					: `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0) translate(-50%, -100%)`,
			}}
			className="pointer-events-none fixed z-[300] will-change-transform"
		>
			<div
				role="tooltip"
				data-mention-preview="true"
				className="waluna-hover-pop flex max-w-[220px] items-center gap-2.5 rounded-xl bg-[#16161a] px-2.5 py-2 shadow-[0_10px_24px_rgba(0,0,0,0.7)] ring-1 ring-white/[0.06]"
			>
				<div className="relative size-9 shrink-0 overflow-hidden rounded-full bg-zinc-800">
					{character.image ? (
						<OptimizedImage
							src={character.image}
							alt={character.name}
							variant="avatar"
							className="absolute inset-0 size-full"
							fallback={<CharacterFallbackIcon />}
						/>
					) : (
						<CharacterFallbackIcon />
					)}
				</div>
				<span className="truncate text-xs font-medium text-zinc-100">
					{character.name}
				</span>
			</div>
		</div>
	);
}

function CharacterFallbackIcon() {
	return (
		<div className="flex size-full items-center justify-center bg-zinc-900 text-zinc-600">
			<UserRound className="size-1/2" strokeWidth={1.5} />
		</div>
	);
}

function SpoilerSpan({
	text,
	knownCharacters,
	excludeId,
	onHoverStart,
	onHoverEnd,
	onSelect,
	onEntityHoverStart,
	onEntityHoverEnd,
	onEntitySelect,
}: {
	text: string;
	knownCharacters: CharacterMentionRef[];
	excludeId: number;
	onHoverStart: (char: CharacterMentionRef, el: HTMLElement) => void;
	onHoverEnd: () => void;
	onSelect: (char: CharacterMentionRef) => void;
	onEntityHoverStart: (
		kind: Exclude<AniListEntityKind, "character">,
		id: number,
		label: string,
		el: HTMLElement,
	) => void;
	onEntityHoverEnd: () => void;
	onEntitySelect: (
		kind: Exclude<AniListEntityKind, "character">,
		id: number,
		label: string,
	) => void;
}) {
	const { t } = useI18n();
	const [revealed, setRevealed] = useState(false);
	if (!revealed) {
		return (
			<button
				type="button"
				onClick={() => setRevealed(true)}
				className="mx-0.5 inline rounded bg-white/[0.09] px-1.5 py-0.5 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.15] hover:text-zinc-200"
			>
				{t("infoPage.spoiler")}
			</button>
		);
	}
	const inner = parseCharacterDescription(text, knownCharacters, excludeId);
	return (
		<span className="rounded bg-white/[0.05] px-1 text-zinc-200">
			{renderSegments(
				inner,
				onHoverStart,
				onHoverEnd,
				onSelect,
				onEntityHoverStart,
				onEntityHoverEnd,
				onEntitySelect,
				knownCharacters,
				excludeId,
			)}
		</span>
	);
}

function renderSegments(
	segments: DescriptionSegment[],
	onHoverStart: (char: CharacterMentionRef, el: HTMLElement) => void,
	onHoverEnd: () => void,
	onSelect: (char: CharacterMentionRef) => void,
	onEntityHoverStart: (
		kind: Exclude<AniListEntityKind, "character">,
		id: number,
		label: string,
		el: HTMLElement,
	) => void,
	onEntityHoverEnd: () => void,
	onEntitySelect: (
		kind: Exclude<AniListEntityKind, "character">,
		id: number,
		label: string,
	) => void,
	knownCharacters: CharacterMentionRef[],
	excludeId: number,
): ReactNode[] {
	return segments.map((seg, idx) => {
		if (seg.type === "spoiler") {
			return (
				<SpoilerSpan
					key={`sp-${idx}`}
					text={seg.value}
					knownCharacters={knownCharacters}
					excludeId={excludeId}
					onHoverStart={onHoverStart}
					onHoverEnd={onHoverEnd}
					onSelect={onSelect}
					onEntityHoverStart={onEntityHoverStart}
					onEntityHoverEnd={onEntityHoverEnd}
					onEntitySelect={onEntitySelect}
				/>
			);
		}
		if (seg.type === "mention") {
			return (
				<button
					key={`m-${seg.character.id}-${idx}`}
					type="button"
					onMouseEnter={(e) => onHoverStart(seg.character, e.currentTarget)}
					onMouseLeave={onHoverEnd}
					onFocus={(e) => {
						if (e.currentTarget.matches?.(":focus-visible")) {
							onHoverStart(seg.character, e.currentTarget);
						}
					}}
					onBlur={onHoverEnd}
					onClick={(e) => {
						e.currentTarget.blur();
						onSelect(seg.character);
					}}
					className="inline cursor-pointer rounded-[2px] font-medium text-zinc-100 underline decoration-white/30 underline-offset-[3px] transition-colors hover:text-white hover:decoration-white/80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/50"
				>
					{seg.label}
				</button>
			);
		}
		if (seg.type === "entity") {
			return (
				<button
					key={`e-${seg.kind}-${seg.id}-${idx}`}
					type="button"
					onMouseEnter={(e) =>
						onEntityHoverStart(seg.kind, seg.id, seg.label, e.currentTarget)
					}
					onMouseLeave={onEntityHoverEnd}
					onFocus={(e) => {
						if (e.currentTarget.matches?.(":focus-visible")) {
							onEntityHoverStart(seg.kind, seg.id, seg.label, e.currentTarget);
						}
					}}
					onBlur={onEntityHoverEnd}
					onClick={(e) => {
						e.currentTarget.blur();
						onEntitySelect(seg.kind, seg.id, seg.label);
					}}
					className="inline cursor-pointer rounded-[2px] font-medium text-zinc-100 underline decoration-white/30 underline-offset-[3px] transition-colors hover:text-white hover:decoration-white/80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/50"
				>
					{seg.label}
				</button>
			);
		}
		return <span key={`t-${idx}`}>{seg.value}</span>;
	});
}

function cleanAniListText(raw: string): string {
	return raw
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<\/?(i|b|em|strong|p)[^>]*>/gi, "")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&#0?39;/g, "'")
		.replace(/\*\*([^*]+)\*\*/g, "$1")
		.replace(/__([^_]+)__/g, "$1")
		.replace(/(^|\s)_([^_]+)_(?=\s|$|[.,!?;:])/g, "$1$2")
		.replace(/(^|\s)\*([^*]+)\*(?=\s|$|[.,!?;:])/g, "$1$2")
		.replace(/\s*\((?:Source|From):[^)]+\)\s*$/gim, "")
		.replace(/\n{3,}/g, "\n\n");
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const IGNORED_SINGLE_TOKENS = new Set([
	"king",
	"queen",
	"lord",
	"lady",
	"miss",
	"master",
	"father",
	"mother",
	"brother",
	"sister",
	"captain",
	"prince",
	"princess",
	"dark",
	"white",
	"black",
	"blue",
	"gold",
]);

export function parseCharacterDescription(
	raw: string,
	knownCharacters: CharacterMentionRef[],
	excludeId: number,
): DescriptionSegment[] {
	const cleaned = cleanAniListText(raw || "").trim();
	if (!cleaned) return [];

	// 1. Split out spoilers ~!text!~
	const spoilerSplit: Array<{ type: "text" | "spoiler"; value: string }> = [];
	const spoilerRegex = /~!([\s\S]*?)!~/g;
	let cursor = 0;
	for (const match of cleaned.matchAll(spoilerRegex)) {
		const idx = match.index ?? 0;
		if (idx > cursor) {
			spoilerSplit.push({ type: "text", value: cleaned.slice(cursor, idx) });
		}
		spoilerSplit.push({ type: "spoiler", value: match[1].trim() });
		cursor = idx + match[0].length;
	}
	if (cursor < cleaned.length) {
		spoilerSplit.push({ type: "text", value: cleaned.slice(cursor) });
	}

	const byId = new Map<number, CharacterMentionRef>();
	for (const c of knownCharacters) {
		if (c.id && c.id !== excludeId) byId.set(c.id, c);
	}

	// Build candidate alias -> character map (longest first; single tokens only if unique)
	const candidates = Array.from(byId.values());
	const tokenCounts = new Map<string, number>();
	for (const c of candidates) {
		const seenForChar = new Set<string>();
		for (const part of c.name.split(/\s+/)) {
			const norm = part.toLowerCase();
			if (norm.length >= 4 && !IGNORED_SINGLE_TOKENS.has(norm)) {
				if (!seenForChar.has(norm)) {
					seenForChar.add(norm);
					tokenCounts.set(norm, (tokenCounts.get(norm) ?? 0) + 1);
				}
			}
		}
	}

	const aliasMap = new Map<string, CharacterMentionRef>();
	const addAlias = (alias: string, char: CharacterMentionRef) => {
		const clean = alias.trim();
		if (clean.length < 3) return;
		const key = clean.toLowerCase();
		if (!aliasMap.has(key)) aliasMap.set(key, char);
	};

	for (const c of candidates) {
		addAlias(c.name, c);
		// Reversed "Last First" variant if 2 words
		const parts = c.name.trim().split(/\s+/);
		if (parts.length === 2) {
			addAlias(`${parts[1]} ${parts[0]}`, c);
		}
		for (const alt of c.alternativeNames ?? []) {
			if (alt.length >= 4 && !IGNORED_SINGLE_TOKENS.has(alt.toLowerCase())) {
				addAlias(alt, c);
			}
		}
	}
	// Unique single-word tokens (e.g. "Vantner", "Regas", "Euphemina", "Frieren")
	for (const c of candidates) {
		for (const part of c.name.split(/\s+/)) {
			const norm = part.toLowerCase();
			if (
				norm.length >= 4 &&
				!IGNORED_SINGLE_TOKENS.has(norm) &&
				tokenCounts.get(norm) === 1
			) {
				addAlias(part, c);
			}
		}
	}

	const sortedAliases = Array.from(aliasMap.keys()).sort(
		(a, b) => b.length - a.length,
	);
	const mentionRegex =
		sortedAliases.length > 0
			? new RegExp(
					`(^|[^\\p{L}\\p{N}])(${sortedAliases.map(escapeRegExp).join("|")})(?=$|[^\\p{L}\\p{N}])`,
					"giu",
				)
			: null;

	const linkRegex = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;

	const out: DescriptionSegment[] = [];
	const pushPlainTextWithMentions = (text: string) => {
		if (!text) return;
		if (!mentionRegex) {
			out.push({ type: "text", value: text });
			return;
		}
		mentionRegex.lastIndex = 0;
		let last = 0;
		for (const m of text.matchAll(mentionRegex)) {
			const fullIndex = m.index ?? 0;
			const prefix = m[1] ?? "";
			const matchedWord = m[2] ?? "";
			const start = fullIndex + prefix.length;
			if (start > last) {
				out.push({ type: "text", value: text.slice(last, start) });
			}
			const found = aliasMap.get(matchedWord.toLowerCase());
			if (found) {
				out.push({ type: "mention", label: matchedWord, character: found });
			} else {
				out.push({ type: "text", value: matchedWord });
			}
			last = start + matchedWord.length;
		}
		if (last < text.length) {
			out.push({ type: "text", value: text.slice(last) });
		}
	};

	for (const chunk of spoilerSplit) {
		if (chunk.type === "spoiler") {
			out.push(chunk);
			continue;
		}
		linkRegex.lastIndex = 0;
		let last = 0;
		for (const m of chunk.value.matchAll(linkRegex)) {
			const idx = m.index ?? 0;
			if (idx > last) {
				pushPlainTextWithMentions(chunk.value.slice(last, idx));
			}
			const label = m[1];
			const url = m[2];
			const entity = parseAniListEntityUrl(url);
			if (entity?.kind === "character") {
				if (entity.id !== excludeId) {
					const target = byId.get(entity.id) ?? { id: entity.id, name: label };
					out.push({ type: "mention", label, character: target });
				} else {
					out.push({ type: "text", value: label });
				}
			} else if (entity) {
				out.push({
					type: "entity",
					kind: entity.kind,
					id: entity.id,
					label,
				});
			} else {
				pushPlainTextWithMentions(label);
			}
			last = idx + m[0].length;
		}
		if (last < chunk.value.length) {
			pushPlainTextWithMentions(chunk.value.slice(last));
		}
	}

	return out;
}
