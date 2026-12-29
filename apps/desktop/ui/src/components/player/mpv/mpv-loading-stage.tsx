import {
	ChevronLeft,
	History,
	Loader2,
	Play,
	RotateCcw,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { LunaTopControls } from "../luna/luna-top-controls";
import type { ResumePrompt } from "../player-contract";

const mascotLoading = "/brand/loading.webp";

export function useMpvLoadingImage(key: string, enabled: boolean) {
	const [selected, setSelected] = useState<{ key: string; src?: string }>();
	useEffect(() => {
		if (!enabled) return;
		const controller = new AbortController();
		async function chooseImage() {
			try {
				const response = await fetch("/loading-assets.json", {
					cache: "no-store",
					signal: controller.signal,
				});
				if (!response.ok) return;
				const files: unknown = await response.json();
				if (!Array.isArray(files) || controller.signal.aborted) return;
				const paths = files.filter(
					(item): item is string =>
						typeof item === "string" &&
						/^\/brand\/emotes\/[a-z0-9-]+\.webp$/.test(item),
				);
				setSelected({
					key,
					src: paths[Math.floor(Math.random() * paths.length)],
				});
			} catch {
				// The artwork is optional; playback doesn't wait for it.
			}
		}
		void chooseImage();
		return () => controller.abort();
	}, [key, enabled]);
	return enabled && selected?.key === key ? selected.src : undefined;
}

export function MpvLoadingIndicator({
	className,
	imageSrc,
}: {
	className?: string;
	imageSrc?: string;
}) {
	const { t } = useI18n();
	const [failedSrc, setFailedSrc] = useState<string>();
	const [mascotFailed, setMascotFailed] = useState(false);
	const custom = imageSrc && imageSrc !== failedSrc ? imageSrc : undefined;
	const src = custom ?? (!mascotFailed ? mascotLoading : undefined);

	return (
		<output
			className={cn(
				"flex flex-col items-center gap-3 text-sm font-medium text-zinc-100",
				className,
			)}
		>
			<div className="grid size-28 max-h-[35dvh] max-w-[35dvh] shrink-0 place-items-center sm:size-32">
				{src ? (
					<picture className="block size-full min-h-0 min-w-0">
						{custom && (
							<source
								media="(prefers-reduced-motion: reduce)"
								srcSet={mascotLoading}
							/>
						)}
						<img
							src={src}
							width={112}
							height={112}
							alt=""
							onError={(event) => {
								if (custom) setFailedSrc(custom);
								if (
									!custom ||
									event.currentTarget.currentSrc.endsWith(mascotLoading)
								) {
									setMascotFailed(true);
								}
							}}
							className="block size-full rounded-xl object-contain object-center"
						/>
					</picture>
				) : (
					<Loader2
						aria-hidden="true"
						className="size-7 animate-spin text-zinc-400 motion-reduce:animate-none"
					/>
				)}
			</div>
			<span>{t("player.loading.video")}</span>
		</output>
	);
}

function MpvStageBackdrop({ image }: { image?: string }) {
	if (!image) return null;
	return (
		<div
			aria-hidden="true"
			className="pointer-events-none fixed inset-0 overflow-hidden [contain:strict] transform-gpu"
		>
			<OptimizedImage
				src={image}
				alt=""
				variant="backdrop"
				priority
				placeholder="none"
				className="absolute inset-0 bg-transparent transform-gpu will-change-transform"
				imgClassName="scale-105 object-cover opacity-30 blur-xl"
			/>
			<div className="absolute inset-0 bg-gradient-to-r from-zinc-950 via-zinc-950/85 to-zinc-950/35" />
			<div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/15 to-zinc-950/70" />
		</div>
	);
}

function MpvResumeScreen({
	resumePrompt,
	title,
	logo,
	episodeTitle,
	preview,
}: {
	resumePrompt: ResumePrompt;
	title?: string;
	logo?: string;
	episodeTitle?: string;
	preview?: string;
}) {
	const { t } = useI18n();
	const titleId = useId();
	const descriptionId = useId();
	const continueButton = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		continueButton.current?.focus();
	}, []);
	const displayTitle = title?.trim() || t("player.resume.fallbackTitle");

	return (
		<div className="relative z-10 mx-auto flex min-h-full w-full max-w-[1440px] items-center px-5 pb-12 pt-24 sm:px-10 lg:px-16">
			<div className="grid w-full items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,23rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,27rem)]">
				<section
					aria-labelledby={titleId}
					aria-describedby={descriptionId}
					className="max-w-2xl"
				>
					<h2
						id={titleId}
						className={
							logo
								? "sr-only"
								: "waluna-resume-logo text-3xl font-semibold tracking-tight text-zinc-100 sm:text-4xl"
						}
					>
						{displayTitle}
					</h2>
					{logo && (
						<div className="waluna-resume-logo">
							<OptimizedImage
								src={logo}
								alt=""
								variant="logo"
								priority
								placeholder="none"
								className="h-20 w-[min(560px,82vw)] bg-transparent md:h-28"
								imgClassName="object-contain object-left"
								fallback={
									<span className="text-3xl font-semibold tracking-tight text-zinc-100 sm:text-4xl">
										{displayTitle}
									</span>
								}
							/>
						</div>
					)}
					{episodeTitle && (
						<p className="waluna-resume-episode mt-3 text-base font-medium text-zinc-400 sm:text-lg">
							{episodeTitle}
						</p>
					)}
					<p
						id={descriptionId}
						className="waluna-resume-progress mt-6 inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-3.5 py-2 text-sm text-zinc-400 shadow-lg"
					>
						<History
							aria-hidden="true"
							className="size-4 shrink-0 text-zinc-500"
						/>
						<span>{t("player.resume.stoppedAt")}</span>
						<span className="font-semibold tabular-nums text-zinc-100">
							{resumePrompt.timeLabel}
						</span>
					</p>
					<div className="waluna-resume-actions mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
						<Button
							ref={continueButton}
							type="button"
							onClick={resumePrompt.onResume}
							className="h-12 transform-gpu rounded-lg bg-zinc-300 px-5 text-[15px] font-semibold text-zinc-950 shadow-lg transition-[background-color,transform] duration-150 hover:bg-zinc-200 active:scale-[0.98] focus-visible:ring-zinc-300 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
						>
							<Play aria-hidden="true" className="size-4 fill-current" />
							{t("player.resume.continueWhereLeft")}
						</Button>
						<Button
							type="button"
							variant="secondary"
							onClick={resumePrompt.onStartOver}
							className="h-12 transform-gpu rounded-lg bg-zinc-900 px-5 text-[15px] font-medium text-zinc-200 transition-[background-color,color,transform] duration-150 hover:bg-zinc-800 hover:text-zinc-100 active:scale-[0.98] focus-visible:ring-zinc-400"
						>
							<RotateCcw aria-hidden="true" className="size-4" />
							{t("player.resume.fromStart")}
						</Button>
					</div>
				</section>
				{preview && (
					<div className="waluna-resume-preview hidden [contain:layout_style_paint] lg:block">
						<OptimizedImage
							src={preview}
							alt=""
							variant="backdrop"
							priority
							placeholder="skeleton"
							className="aspect-[16/10] w-full rounded-xl bg-zinc-900 shadow-xl"
							imgClassName="object-cover"
						/>
					</div>
				)}
			</div>
		</div>
	);
}

export function PlayerEndedScreen({
	title,
	logo,
	episodeTitle,
	poster,
	nextEpisode,
	skippedFillers = 0,
	onNextEpisode,
	onReplay,
	onBack,
}: {
	title?: string;
	logo?: string;
	episodeTitle?: string;
	poster?: string;
	nextEpisode?: { number: number; title: string; image?: string } | null;
	skippedFillers?: number;
	onNextEpisode?: () => void;
	onReplay: () => void;
	onBack?: () => void;
}) {
	const { t } = useI18n();
	const titleId = useId();
	const primaryButton = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		primaryButton.current?.focus();
	}, []);
	const displayTitle = title?.trim() || t("player.ended.completed");
	const previewSrc = nextEpisode?.image || poster;
	const nextEpisodeLabel = nextEpisode
		? t("player.episodes.episodeNumber", { number: nextEpisode.number })
		: "";
	const subtitle = nextEpisode
		? nextEpisode.title &&
			nextEpisode.title !== `Episódio ${nextEpisode.number}` &&
			nextEpisode.title !== `Episode ${nextEpisode.number}` &&
			nextEpisode.title !== nextEpisodeLabel
			? `${nextEpisodeLabel} · ${nextEpisode.title}`
			: nextEpisodeLabel
		: episodeTitle;

	return (
		<div
			role="dialog"
			aria-labelledby={titleId}
			className="absolute inset-0 z-[55] overflow-hidden bg-zinc-950 text-zinc-100"
		>
			<MpvStageBackdrop image={previewSrc} />
			<div className="waluna-resume-brand pointer-events-none fixed right-5 top-[calc(var(--waluna-titlebar-height,0px)+1.125rem)] z-20 select-none sm:right-8">
				<img
					src="/brand/logo.svg"
					alt="Waluna"
					width={686}
					height={274}
					draggable={false}
					className="h-7 w-auto opacity-90 sm:h-8"
				/>
			</div>
			<div className="relative z-10 mx-auto flex min-h-full w-full max-w-[1440px] items-center px-5 pb-12 pt-24 sm:px-10 lg:px-16">
				<div className="grid w-full items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,23rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,27rem)]">
					<section aria-labelledby={titleId} className="max-w-2xl">
						<h2
							id={titleId}
							className={
								logo
									? "sr-only"
									: "waluna-resume-logo text-3xl font-semibold tracking-tight text-zinc-100 sm:text-4xl"
							}
						>
							{displayTitle}
						</h2>
						{logo && (
							<div className="waluna-resume-logo">
								<OptimizedImage
									src={logo}
									alt=""
									variant="logo"
									priority
									placeholder="none"
									className="h-20 w-[min(560px,82vw)] bg-transparent md:h-28"
									imgClassName="object-contain object-left"
									fallback={
										<span className="text-3xl font-semibold tracking-tight text-zinc-100 sm:text-4xl">
											{displayTitle}
										</span>
									}
								/>
							</div>
						)}
						{subtitle && (
							<p className="waluna-resume-episode mt-3 flex flex-wrap items-center gap-2 text-base font-medium text-zinc-400 sm:text-lg">
								<span>{subtitle}</span>
								{nextEpisode && skippedFillers > 0 && (
									<span className="text-xs font-normal text-zinc-500">
										{skippedFillers === 1
											? t("player.upNext.skippedFiller", {
													count: skippedFillers,
												})
											: t("player.upNext.skippedFillers", {
													count: skippedFillers,
												})}
									</span>
								)}
							</p>
						)}
						{!nextEpisode && (
							<p className="waluna-resume-episode mt-1.5 text-sm text-zinc-500">
								{t("player.ended.completed")}
							</p>
						)}
						<div className="waluna-resume-actions mt-7 flex items-center gap-3">
							{nextEpisode && onNextEpisode ? (
								<Button
									ref={primaryButton}
									type="button"
									onClick={onNextEpisode}
									className="h-12 transform-gpu rounded-lg bg-zinc-300 px-5 text-[15px] font-semibold text-zinc-950 shadow-lg transition-[background-color,transform] duration-150 hover:bg-zinc-200 active:scale-[0.98] focus-visible:ring-zinc-300 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
								>
									<Play aria-hidden="true" className="size-4 fill-current" />
									{t("player.controls.nextEpisode")}
								</Button>
							) : (
								<Button
									ref={primaryButton}
									type="button"
									onClick={onReplay}
									className="h-12 transform-gpu rounded-lg bg-zinc-300 px-5 text-[15px] font-semibold text-zinc-950 shadow-lg transition-[background-color,transform] duration-150 hover:bg-zinc-200 active:scale-[0.98] focus-visible:ring-zinc-300 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950"
								>
									<RotateCcw aria-hidden="true" className="size-4" />
									{t("player.ended.replay")}
								</Button>
							)}
							{onBack && (
								<button
									type="button"
									aria-label={t("player.controls.back")}
									title={t("player.controls.back")}
									onClick={onBack}
									className="inline-flex size-12 shrink-0 transform-gpu items-center justify-center rounded-lg bg-zinc-900 text-zinc-200 transition-[background-color,color,transform] duration-150 hover:bg-zinc-800 hover:text-white active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-400"
								>
									<ChevronLeft size={22} />
								</button>
							)}
						</div>
					</section>
					{previewSrc && (
						<div className="waluna-resume-preview hidden [contain:layout_style_paint] lg:block">
							<OptimizedImage
								src={previewSrc}
								alt=""
								variant="backdrop"
								priority
								placeholder="skeleton"
								className="aspect-[16/10] w-full rounded-xl bg-zinc-900 shadow-xl"
								imgClassName="object-cover"
							/>
						</div>
					)}
				</div>
			</div>
		</div>
	);
}

export function MpvLoadingStage({
	onBack,
	imageSrc,
	resumePrompt,
	title,
	logo,
	episodeTitle,
	poster,
	backdrop,
	elevated = false,
}: {
	onBack?: () => void;
	imageSrc?: string;
	resumePrompt?: ResumePrompt | null;
	title?: string;
	logo?: string;
	episodeTitle?: string;
	poster?: string;
	backdrop?: string;
	elevated?: boolean;
}) {
	const { t } = useI18n();
	const backdropSrc = backdrop || poster;
	const previewSrc = poster || backdrop;

	return createPortal(
		<section
			data-desktop-mpv-loading
			aria-label={t("player.aria.videoPlayer")}
			className={cn(
				"fixed inset-0 overflow-auto bg-zinc-950 text-zinc-100",
				elevated ? "z-[205]" : "z-[200]",
			)}
		>
			<MpvStageBackdrop image={backdropSrc} />
			<LunaTopControls
				visible
				hasEpisodes={false}
				showEpisodes={false}
				onBack={onBack}
				onToggleEpisodes={() => {}}
			/>
			{resumePrompt ? (
				<>
					<div className="waluna-resume-brand pointer-events-none fixed right-5 top-[calc(var(--waluna-titlebar-height,0px)+1.125rem)] z-20 select-none sm:right-8">
						<img
							src="/brand/logo.svg"
							alt="Waluna"
							width={686}
							height={274}
							draggable={false}
							className="h-7 w-auto opacity-90 sm:h-8"
						/>
					</div>
					<MpvResumeScreen
						resumePrompt={resumePrompt}
						title={title}
						logo={logo}
						episodeTitle={episodeTitle}
						preview={previewSrc}
					/>
				</>
			) : (
				<div className="pointer-events-none relative z-30 grid min-h-full w-full place-items-center px-4 py-16">
					<MpvLoadingIndicator imageSrc={imageSrc} />
				</div>
			)}
		</section>,
		document.body,
	);
}
