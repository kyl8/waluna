import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
	CalendarDays,
	ChevronLeft,
	ChevronRight,
	Clapperboard,
	MonitorPlay,
	Play,
	Star,
	Tv,
} from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useState } from "react";
import { normalizeScore } from "@/components/anime-card/utils/anime-card-utils";
import { Button } from "@/components/ui/button";
import { useIsRouteActive } from "@/components/layout/KeepAliveTabs";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Skeleton } from "@/components/ui/skeleton";
import { animeDetailsOptions, useAnimeDetails } from "@/hooks/useAnimeDetails";
import { useActiveProfile } from "@/hooks/useProfiles";
import {
	getAppPerformanceLifecycleSnapshot,
	useAppPerformanceLifecycle,
} from "@/lib/app-performance-lifecycle";
import { resolveClearLogo } from "@/lib/artwork";
import { resolveGenreIcon, selectInformativeGenres } from "@/lib/genre-icons";
import { useI18n } from "@/lib/i18n";
import {
	normalizeAnimeData,
	type UnifiedAnime,
	type UnifiedAnimeItem,
} from "@/server/anime-adapter";

const AUTOPLAY_DELAY = 8000;
const HERO_CONTENT_LAYOUT =
	"waluna-home-gutter waluna-home-hero-height relative flex w-full items-end pb-16 pt-20 sm:pb-20 2xl:pb-24";
const HERO_TITLE_STYLE =
	"text-balance text-3xl font-semibold leading-tight tracking-[-0.025em] sm:text-4xl 2xl:text-5xl";
const HERO_ARROW_STYLE =
	"flex size-7 items-center justify-center rounded-full text-zinc-400 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/40";

function getHeroImage(anime: UnifiedAnimeItem) {
	return (
		anime.fanartLogoless ||
		anime.artwork?.fanartNoLogo ||
		anime.artwork?.fanartNoLogo2 ||
		anime.bannerImage ||
		anime.artwork?.fanart ||
		anime.artwork?.banner ||
		anime.banner ||
		anime.artwork?.poster ||
		anime.artwork?.coverLarge ||
		anime.artwork?.cover ||
		anime.coverImage ||
		anime.image ||
		null
	);
}

function hasCleanLogolessHeroBackdrop(
	anime: UnifiedAnimeItem,
	heroImage: string | null,
) {
	if (!heroImage) return false;
	const verifiedLogoless = [
		anime.fanartLogoless,
		anime.artwork?.fanartNoLogo,
		anime.artwork?.fanartNoLogo2,
	].filter((url): url is string => Boolean(url?.trim()));
	if (verifiedLogoless.includes(heroImage)) return true;
	// AniList wide banners (anilistcdn) are clean art without baked-in logos,
	// whereas TMDB default listing backdrops often embed the title logo.
	return !heroImage.includes("image.tmdb.org");
}

export const HeroCarousel = memo(function HeroCarousel({
	animes,
	isLoading = false,
}: {
	animes: UnifiedAnimeItem[];
	isLoading?: boolean;
}) {
	const [index, setIndex] = useState(0);
	const [paused, setPaused] = useState(false);
	const { t, locale: uiLocale, translateAnimeFormat } = useI18n();
	const isRouteActive = useIsRouteActive();
	const lifecycle = useAppPerformanceLifecycle();
	const queryClient = useQueryClient();
	const activeProfile = useActiveProfile();
	const locale = activeProfile.data?.preferences.language || uiLocale;
	const localeReady = !activeProfile.isPending;

	const total = animes.length;

	const current = useMemo(
		() => (total > 0 ? animes[index % total] : null),
		[animes, index, total],
	);
	const currentDetails = useAnimeDetails(
		current ? String(current.id) : "",
		current?.sourceType,
		undefined,
		Boolean(current) && localeReady,
		locale,
	);
	const enrichedCurrent = useMemo(() => {
		if (!current || !currentDetails.data?.data) return null;
		return resolveHeroContent(current, normalizeAnimeData(currentDetails.data));
	}, [current, currentDetails.data]);

	useEffect(() => {
		if (total === 0) return;
		setIndex((currentIndex) => {
			const normalized = ((currentIndex % total) + total) % total;
			return normalized === currentIndex ? currentIndex : normalized;
		});
	}, [total]);

	const go = useCallback(
		(next: number) => {
			if (total <= 1) return;

			setIndex(((next % total) + total) % total);
		},
		[total],
	);

	const next = useCallback(() => go(index + 1), [go, index]);
	const prev = useCallback(() => go(index - 1), [go, index]);

	useEffect(() => {
		if (
			total <= 1 ||
			paused ||
			!isRouteActive ||
			!lifecycle.visualActive ||
			!enrichedCurrent
		)
			return;

		const timer = window.setTimeout(() => {
			if (!getAppPerformanceLifecycleSnapshot().visualActive) return;
			setIndex((index + 1) % total);
		}, AUTOPLAY_DELAY);

		return () => window.clearTimeout(timer);
	}, [enrichedCurrent, index, isRouteActive, lifecycle.visualActive, paused, total]);

	useEffect(() => {
		if (
			total <= 1 ||
			!current ||
			!localeReady ||
			!lifecycle.visualActive ||
			currentDetails.isPending
		) {
			return;
		}
		const nextAnime = animes[(index + 1) % total];
		if (!nextAnime || nextAnime.id === current.id) return;

		const timer = window.setTimeout(() => {
			if (!getAppPerformanceLifecycleSnapshot().visualActive) return;
			void queryClient.prefetchQuery(
				animeDetailsOptions(
					String(nextAnime.id),
					nextAnime.sourceType,
					undefined,
					true,
					locale,
				),
			);
		}, 750);

		return () => window.clearTimeout(timer);
	}, [
		animes,
		current,
		currentDetails.isPending,
		index,
		lifecycle.visualActive,
		locale,
		localeReady,
		queryClient,
		total,
	]);

	const [failedSlideCount, setFailedSlideCount] = useState(0);
	const currentDetailsSettledEmpty =
		Boolean(current) &&
		localeReady &&
		currentDetails.isFetched &&
		!currentDetails.isFetching &&
		!enrichedCurrent;

	useEffect(() => {
		if (enrichedCurrent) {
			setFailedSlideCount(0);
			return;
		}
		if (!currentDetailsSettledEmpty || total <= 1 || failedSlideCount >= total) {
			return;
		}
		setFailedSlideCount((count) => count + 1);
		setIndex((currentIndex) => (currentIndex + 1) % total);
	}, [currentDetailsSettledEmpty, enrichedCurrent, failedSlideCount, total]);

	if (!enrichedCurrent) {
		const detailsSettled =
			localeReady && currentDetails.isFetched && !currentDetails.isFetching;
		if (!isLoading && (!current || (detailsSettled && (total <= 1 || failedSlideCount >= total))))
			return <HeroCarouselEmpty />;

		return (
			<section
				className="group relative isolate w-full overflow-hidden bg-background text-foreground"
				aria-label={t("home.featuredLoading")}
				aria-busy="true"
				onMouseLeave={() => setPaused(false)}
			>
				<Skeleton
					containerClassName="absolute inset-0 block"
					className="size-full rounded-none opacity-45"
				/>
				<div className="absolute inset-0 bg-gradient-to-t from-background via-background/70 to-transparent" />
				<div className={HERO_CONTENT_LAYOUT}>
					<div className="w-full px-5 sm:px-7">
						<div className="max-w-[34rem]">
							<div className="flex h-20 max-w-72 items-end sm:h-28 2xl:h-36">
								<Skeleton width="100%" height={42} />
							</div>
							<div className="mt-3 flex flex-wrap items-center gap-2.5 text-sm">
								<Skeleton width={56} inline />
								<Skeleton width={72} inline />
								<Skeleton width={48} inline />
							</div>
							<div className="mt-4 text-sm leading-6 sm:text-base">
								<Skeleton count={3} />
							</div>
							<div className="mt-5">
								<Skeleton width={144} height={44} borderRadius="9999px" />
							</div>
						</div>
					</div>
				</div>
			</section>
		);
	}

	const heroImage = getHeroImage(enrichedCurrent);
	const rawHeroLogo =
		resolveClearLogo(enrichedCurrent.logo, enrichedCurrent.artwork?.logo) ||
		null;
	const heroLogo =
		rawHeroLogo && hasCleanLogolessHeroBackdrop(enrichedCurrent, heroImage)
			? rawHeroLogo
			: null;
	const genres = selectInformativeGenres(
		enrichedCurrent.genres ?? [],
		2,
		uiLocale,
	);
	const year = `${enrichedCurrent.year}`.match(/\d{4}/)?.[0] ?? "";
	const rawFormat = enrichedCurrent.format || enrichedCurrent.formatLabel;
	const format = rawFormat
		? translateAnimeFormat(rawFormat) || rawFormat
		: "";
	const FormatIcon = /^(ona|web)$/i.test(rawFormat ?? "")
		? MonitorPlay
		: /^(filme|movie)$/i.test(rawFormat ?? "")
			? Clapperboard
			: Tv;

	const score = normalizeScore(enrichedCurrent.score);

	return (
		<section
			className="group relative isolate w-full overflow-hidden bg-background text-foreground"
			aria-roledescription="carousel"
			aria-label={t("homeUi.carousel.aria")}
			onMouseEnter={() => setPaused(true)}
			onMouseLeave={() => setPaused(false)}
		>
			<div className="pointer-events-none absolute inset-0 select-none">
				{heroImage && (
					<div className="absolute inset-0 2xl:left-[30%] 2xl:[mask-image:linear-gradient(to_right,transparent,black_18%,black_100%)] 2xl:[-webkit-mask-image:linear-gradient(to_right,transparent,black_18%,black_100%)]">
						<OptimizedImage
							src={heroImage}
							alt=""
							variant="backdrop"
							sizes="1920px"
							priority
							className="size-full bg-background"
							imgClassName="object-top opacity-75 transition duration-700 ease-out lg:opacity-90 group-hover:scale-[1.015]"
						/>
					</div>
				)}

				<div
					className="hidden 2xl:block absolute inset-0"
					style={{
						background:
							"linear-gradient(90deg, hsl(var(--background)) 0%, hsl(var(--background) / 0.92) 34%, hsl(var(--background) / 0.34) 68%, hsl(var(--background) / 0.18) 100%)",
					}}
				/>

				<div
					className="absolute inset-0 2xl:hidden"
					style={{
						background:
							"linear-gradient(90deg, hsl(var(--background)) 0%, hsl(var(--background) / 0.88) 24%, hsl(var(--background) / 0.2) 52%, transparent 70%)",
					}}
				/>

				<div
					className="absolute inset-0"
					style={{
						background:
							"linear-gradient(180deg, hsl(var(--background) / 0.78) 0%, hsl(var(--background) / 0.25) 13%, transparent 28%), linear-gradient(0deg, hsl(var(--background)) 0%, hsl(var(--background) / 0.78) 22%, transparent 58%)",
					}}
				/>
			</div>

			<div className={HERO_CONTENT_LAYOUT}>
				<div className="w-full px-5 sm:px-7">
					<div
						key={enrichedCurrent.id}
						className="max-w-[34rem] motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1.5 duration-300"
					>
						<h2 className={HERO_TITLE_STYLE}>
							{heroLogo ? (
								<OptimizedImage
									src={heroLogo}
									alt={enrichedCurrent.title}
									variant="logo"
									priority
									className="flex h-20 w-full max-w-[26rem] items-end bg-transparent sm:h-28 2xl:h-36 2xl:max-w-[32rem]"
									imgClassName="object-contain object-left-bottom drop-shadow-[0_8px_24px_rgba(0,0,0,0.85)]"
									fallback={<span>{enrichedCurrent.title}</span>}
								/>
							) : (
								enrichedCurrent.title
							)}
						</h2>

						{(score || year || format || genres.length > 0) && (
							<div className="mt-3.5 flex min-h-6 flex-wrap items-center gap-2 text-xs font-medium leading-none tabular-nums text-zinc-300">
								{score && (
									<span className="inline-flex h-6 items-center gap-1 rounded-lg bg-black/45 px-2 font-semibold text-white">
										<Star className="size-3 fill-current" aria-hidden="true" />
										<span className="sr-only">
											{t("homeUi.carousel.scoreSr")}{" "}
										</span>
										{score}
									</span>
								)}
								{year && (
									<span
										className="inline-flex h-6 items-center gap-1.5 rounded-lg bg-black/40 px-2 text-zinc-200"
										title={t("homeUi.carousel.releaseYearTitle", { year })}
									>
										<CalendarDays className="size-3.5 text-zinc-400" aria-hidden="true" />
										<span className="sr-only">
											{t("homeUi.carousel.releaseYearSr")}{" "}
										</span>
										{year}
									</span>
								)}
								{format && (
									<span
										className="inline-flex size-6 items-center justify-center rounded-lg bg-black/40 text-zinc-300"
										role="img"
										aria-label={t("homeUi.carousel.formatLabel", { format })}
										title={t("homeUi.carousel.formatLabel", { format })}
									>
										<FormatIcon className="size-3.5" aria-hidden="true" />
									</span>
								)}
								{genres.map((genre) => {
									const GenreIcon = resolveGenreIcon(genre);
									return (
										<span
											key={genre}
											className="inline-flex size-6 items-center justify-center rounded-lg bg-black/40 text-zinc-300"
											role="img"
											aria-label={genre}
											title={genre}
										>
											<GenreIcon className="size-3.5" aria-hidden="true" />
										</span>
									);
								})}
							</div>
						)}

						{enrichedCurrent.description && (
							<p className="mt-3.5 line-clamp-3 max-w-[52ch] text-xs leading-6 text-zinc-300/90 sm:text-sm sm:leading-6">
								{enrichedCurrent.description}
							</p>
						)}

						<Button
							asChild
							size="lg"
							className="mt-5 h-10 gap-2 rounded-xl bg-zinc-300 px-5 text-xs font-semibold text-zinc-950 shadow-none transition-[background-color,transform] duration-150 hover:bg-zinc-200 active:scale-[0.98]"
						>
							<Link
								to="/info/$id"
								params={{ id: enrichedCurrent.id.toString() }}
							>
								<Play className="size-3.5 fill-current" aria-hidden="true" />
								{t("homeUi.carousel.watchNow")}
							</Link>
						</Button>
					</div>
				</div>
			</div>

			{total > 1 && (
				<nav
					aria-label={t("homeUi.carousel.navAria")}
					className="absolute inset-x-0 bottom-5 z-20 mx-auto flex w-fit items-center gap-0.5"
				>
					<button
						type="button"
						onClick={prev}
						className={HERO_ARROW_STYLE}
						aria-label={t("homeUi.carousel.prevAria")}
					>
						<ChevronLeft className="size-3.5" aria-hidden="true" />
					</button>
					<div className="flex items-center gap-1 px-1">
						{animes.map((anime, slideIndex) => {
							const active = slideIndex === index;
							return (
								<button
									key={`${anime.id}-${slideIndex}`}
									type="button"
									onClick={() => go(slideIndex)}
									className="group/indicator flex h-6 items-center justify-center px-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-full"
									aria-current={active ? "true" : undefined}
									aria-label={t("homeUi.carousel.goToSlideAria", {
										index: slideIndex + 1,
									})}
								>
									<span
										aria-hidden="true"
										className={
											active
												? "h-1.5 w-5 rounded-full bg-zinc-300/85 transition-[width,background-color] duration-300 ease-out motion-reduce:transition-none"
												: "size-1.5 rounded-full bg-white/25 transition-[width,background-color] duration-200 ease-out group-hover/indicator:bg-white/55 motion-reduce:transition-none"
										}
									/>
								</button>
							);
						})}
					</div>
					<button
						type="button"
						onClick={next}
						className={HERO_ARROW_STYLE}
						aria-label={t("homeUi.carousel.nextAria")}
					>
						<ChevronRight className="size-3.5" aria-hidden="true" />
					</button>
				</nav>
			)}
		</section>
	);
});

HeroCarousel.displayName = "HeroCarousel";

export function mergeHeroEnrichment(
	summary: UnifiedAnimeItem,
	detail: UnifiedAnime,
): UnifiedAnimeItem {
	if (String(detail.id) !== String(summary.id)) return summary;

	const artwork = {
		...summary.artwork,
		...detail.artwork,
	};
	const poster =
		detail.coverImage ||
		artwork.coverLarge ||
		artwork.cover ||
		artwork.poster ||
		summary.image;
	const banner =
		detail.fanartLogoless ||
		artwork.fanartNoLogo ||
		artwork.fanartNoLogo2 ||
		detail.bannerImage ||
		artwork.fanart ||
		artwork.banner ||
		summary.banner;

	return {
		...summary,
		title: detail.title || summary.title,
		titles: detail.titles || summary.titles,
		image: poster,
		coverImage: poster,
		bannerImage: banner,
		banner,
		artwork,
		fanartLogoless:
			detail.fanartLogoless || artwork.fanartNoLogo || summary.fanartLogoless,
		logo: detail.logo || artwork.logo || summary.logo,
		description: detail.synopsis || detail.description || summary.description,
		synopsis: detail.synopsis || detail.description || summary.synopsis,
		score: detail.score || summary.score,
		formatLabel: detail.formatLabel || summary.formatLabel,
		statusLabel: detail.statusLabel || summary.statusLabel,
		seasonLabel: detail.seasonLabel || summary.seasonLabel,
		status: detail.status || summary.status,
		season: detail.season || summary.season,
		format: detail.format || summary.format,
		episodes: detail.episodes || summary.episodes,
		year: detail.year || summary.year,
		genres: detail.genres.length > 0 ? detail.genres : summary.genres,
		meta: detail.meta || summary.meta,
	};
}

export function resolveHeroContent(
	summary: UnifiedAnimeItem | null,
	detail: UnifiedAnime | null,
) {
	if (!summary || !detail || String(detail.id) !== String(summary.id)) {
		return null;
	}
	return mergeHeroEnrichment(summary, detail);
}

function HeroCarouselEmpty() {
	const { t } = useI18n();
	return (
		<section
			className="waluna-home-hero-height relative isolate w-full overflow-hidden bg-background"
			aria-label={t("home.featuredUnavailable")}
		>
			<div className="absolute inset-0 bg-[radial-gradient(circle_at_72%_24%,hsl(var(--primary)/0.08),transparent_34%)]" />
			<div className="waluna-home-gutter waluna-home-hero-height relative flex items-end pb-20 pt-24 2xl:pb-24">
				<div className="w-full px-5 sm:px-7">
					<div className="max-w-[34rem] space-y-4">
						<img
							src="/brand/logo.svg"
							alt="Waluna"
							draggable={false}
							className="h-7 w-auto object-contain opacity-90"
						/>
						<h2 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
							{t("homeUi.carousel.emptyTitle")}
						</h2>
						<p className="text-sm text-muted-foreground">
							{t("homeUi.carousel.emptyDesc")}
						</p>
					</div>
				</div>
			</div>
		</section>
	);
}
