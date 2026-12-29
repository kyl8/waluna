import { CalendarDays, ListVideo, Star } from "lucide-react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import { resolveClearLogo } from "@/lib/artwork";
import { t as translateText, type UiLocale, useI18n } from "@/lib/i18n";
import type { InfoAnime } from "../types/info.types";
import { formatLocalizedAnimeSeason } from "../utils/info-utils";
import { InfoHeroActions } from "./InfoHeroActions";
import { InfoHeroTrailer } from "./InfoHeroTrailer";

interface LoadedInfoHeroProps {
	loading?: false;
	anime: InfoAnime;
	canPlay: boolean;
	episodeCount: number;
	heroBackgroundImage: string;
	trailerId?: string;
	trailerPreviewsEnabled: boolean;
	isFavorite: boolean;
	isPlanned: boolean;
	libraryPending: boolean;
	onAddToPlanned: () => void;
	onOpenSynopsis: () => void;
	onPlay: () => void;
	onToggleFavorite: () => void;
}

type InfoHeroProps = LoadedInfoHeroProps | { loading: true };

export function InfoHero(props: InfoHeroProps) {
	const { t, locale } = useI18n();
	const loading = props.loading === true;
	const loadedProps = "anime" in props ? props : undefined;
	const anime = loadedProps?.anime;
	const logo = anime ? resolveClearLogo(anime.artwork?.logo, anime.logo) : "";
	const displayTitle = anime?.titles?.display || anime?.title || "";
	const seasonSubtitle = logo
		? extractSeasonSubtitle(displayTitle, locale)
		: "";
	const season = anime
		? formatLocalizedAnimeSeason(
				anime.season || anime.seasonLabel,
				undefined,
				locale,
			)
		: "";
	const year = anime?.year && anime.year !== "?" ? String(anime.year) : "";
	const seasonAndYear = [season, year].filter(Boolean).join(", ");
	const scorePercentage = normalizeScorePercentage(anime?.score);
	const episodeCount =
		loadedProps && loadedProps.episodeCount > 0
			? loadedProps.episodeCount
			: anime?.episodes || 0;
	const heroBackgroundImage = loadedProps?.heroBackgroundImage || "";
	const heroMediaStyle = { height: "100dvh", minHeight: "100%" };
	const heroFadeStyle = {
		...heroMediaStyle,
		backgroundImage:
			"linear-gradient(to top, hsl(var(--background)) 0%, hsl(var(--background) / 0.88) 15%, hsl(var(--background) / 0.48) 32%, hsl(var(--background) / 0.12) 48%, transparent 62%)",
	};

	return (
		<div
			className="relative isolate w-full overflow-visible"
			style={{ minHeight: "68vh", maxHeight: "700px" }}
			aria-busy={loading || undefined}
		>
			<div
				className="pointer-events-none absolute inset-x-0 top-0 z-0"
				style={heroMediaStyle}
			>
				{loading ? (
					<Skeleton
						containerClassName="absolute inset-0 block leading-none"
						className="h-full rounded-none"
					/>
				) : heroBackgroundImage ? (
					<OptimizedImage
						src={heroBackgroundImage}
						alt=""
						variant="backdrop"
						priority
						className="size-full bg-background"
						imgClassName="object-cover opacity-60 animate-in fade-in duration-1000"
					/>
				) : null}
			</div>
			{!loading && (
				<InfoHeroTrailer
					enabled={loadedProps?.trailerPreviewsEnabled || false}
					title={anime?.titles?.display || anime?.title || ""}
					trailerId={loadedProps?.trailerId}
				/>
			)}
			<div
				className="pointer-events-none absolute inset-x-0 top-0 z-[1] bg-radial-gradient from-transparent via-background/40 to-background"
				style={heroMediaStyle}
			/>
			<div
				className="pointer-events-none absolute inset-x-0 top-0 z-[1]"
				style={heroFadeStyle}
			/>
			<div
				className="pointer-events-none absolute left-0 top-0 z-[1] w-[80%] bg-gradient-to-r from-background via-background/80 to-transparent"
				style={heroMediaStyle}
			/>
			<div
				className="waluna-page-gutter relative z-10 mx-auto flex h-full w-full max-w-[1800px] flex-col items-center justify-end pb-5 pt-28"
				style={{ minHeight: "68vh" }}
			>
				<div className="flex w-full max-w-[52rem] flex-col items-center gap-5 text-center">
					{loading ? (
						<div className="flex w-full justify-center text-xs font-semibold uppercase tracking-[0.18em] text-white/55">
							<Skeleton width={112} />
						</div>
					) : (
						seasonAndYear && (
							<p className="inline-flex items-center justify-center gap-2 text-center text-xs font-semibold uppercase tracking-[0.18em] text-white/55 drop-shadow-md">
								<CalendarDays
									className="size-3.5"
									strokeWidth={1.8}
									aria-hidden="true"
								/>
								{seasonAndYear}
							</p>
						)
					)}
					<h1 className="w-full font-bold leading-tight tracking-tight text-white drop-shadow-lg">
						{!loading && logo ? (
							<div className="flex flex-col items-center">
								<OptimizedImage
									src={logo}
									alt={displayTitle}
									variant="logo"
									priority
									className="mx-auto h-28 w-full max-w-[42rem] bg-transparent sm:h-36 lg:h-44 lg:max-w-[48rem]"
									imgClassName="object-contain object-center drop-shadow-lg"
								/>
								{seasonSubtitle && (
									<span className="mt-2 inline-flex items-center rounded-md bg-white/[0.07] px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.18em] text-zinc-200/90">
										{seasonSubtitle}
									</span>
								)}
							</div>
						) : (
							<span className="mx-auto block max-w-[18ch] text-center text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl">
								{loading ? (
									<Skeleton width="min(28rem, 62vw)" />
								) : (
									anime?.titles?.display || anime?.title
								)}
							</span>
						)}
					</h1>
					<div className="flex min-h-6 w-full flex-wrap items-center justify-center gap-3 text-sm font-medium text-white/80 drop-shadow-md">
						{loading ? (
							<>
								<Skeleton width={64} />
								<Skeleton width={48} />
							</>
						) : (
							<>
								{scorePercentage > 0 && (
									<span
										className="inline-flex items-center gap-2 font-bold tabular-nums text-green-400"
										title={t("infoPage.hero.score", { score: scorePercentage })}
									>
										<span className="sr-only">
											{t("infoPage.hero.scoreSr", { score: scorePercentage })}
										</span>
										<Star className="size-5 fill-current" aria-hidden="true" />
										<span aria-hidden="true">{scorePercentage}%</span>
									</span>
								)}
								{scorePercentage > 0 && episodeCount > 0 && (
									<span className="h-3 w-px bg-white/20" aria-hidden="true" />
								)}
								{episodeCount > 0 && (
									<span
										className="inline-flex items-center gap-2 font-semibold tabular-nums text-white/80"
										title={
											episodeCount === 1
												? t("infoPage.hero.episodeCountOne", {
														count: episodeCount,
													})
												: t("infoPage.hero.episodeCountOther", {
														count: episodeCount,
													})
										}
									>
										<span className="sr-only">
											{episodeCount === 1
												? t("infoPage.hero.episodeCountOneSr", {
														count: episodeCount,
													})
												: t("infoPage.hero.episodeCountOtherSr", {
														count: episodeCount,
													})}
										</span>
										<ListVideo
											className="size-5"
											strokeWidth={1.8}
											aria-hidden="true"
										/>
										<span aria-hidden="true">{episodeCount}</span>
									</span>
								)}
							</>
						)}
					</div>

					{loadedProps ? (
						<InfoHeroActions
							canPlay={loadedProps.canPlay}
							isFavorite={loadedProps.isFavorite}
							isPlanned={loadedProps.isPlanned}
							libraryPending={loadedProps.libraryPending}
							onAddToPlanned={loadedProps.onAddToPlanned}
							onOpenSynopsis={loadedProps.onOpenSynopsis}
							onPlay={loadedProps.onPlay}
							onToggleFavorite={loadedProps.onToggleFavorite}
						/>
					) : (
						<InfoHeroActions loading />
					)}
				</div>
			</div>
		</div>
	);
}

function normalizeScorePercentage(score?: number) {
	if (!score || score <= 0) return 0;
	return Math.round(Math.min(100, score > 10 ? score : score * 10));
}

function extractSeasonSubtitle(title: string, locale: UiLocale): string {
	const value = title.trim();
	if (!value) return "";
	const seasonMatch = value.match(
		/(?:[:\-–—]\s*)?((?:Season|Part|Cour|Temporada)\s+\d+(?:\s+(?:Part|Parte)\s+\d+)?|\d+(?:st|nd|rd|th)\s+Season|Final\s+Season(?:\s+(?:Part|Parte)\s+\d+)?|The\s+Next\s+Passage(?:\s+Part\s+\d+)?|Zoku\s+Shou(?:\s+\d+)?|Brotherhood|Shippuden|x2\s*(?:Shou|Ten|Ketsu)?)$/i,
	);
	const raw = seasonMatch?.[1]?.trim() || "";
	if (!raw) return "";
	const isEnglish = locale.toLowerCase().startsWith("en");
	return raw
		.replace(/^Final\s+Season\b/i, () =>
			translateText("infoPage.seasonSubtitle.final", undefined, locale),
		)
		.replace(/^(?:Season|Temporada)\s+(\d+)\b/i, (_match, num: string) =>
			translateText("infoPage.seasonNumber", { number: num }, locale),
		)
		.replace(/^(\d+)(?:st|nd|rd|th)\s+Season\b/i, (match, num: string) =>
			isEnglish
				? match
				: translateText(
						"infoPage.seasonSubtitle.ordinal",
						{ number: num },
						locale,
					),
		)
		.replace(/\b(?:Part|Parte)\s+(\d+)\b/gi, (_match, num: string) =>
			translateText("infoPage.seasonSubtitle.part", { number: num }, locale),
		);
}
