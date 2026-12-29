import {
	AppWindow,
	ArrowLeft,
	Loader2,
	LogIn,
	RotateCcw,
	ShieldCheck,
} from "lucide-react";
import { createPortal } from "react-dom";
import { LunaTopControls } from "@/components/player/luna/luna-top-controls";
import type { ResumePrompt } from "@/components/player/player-contract";
import { PlayerLoadingSpinner } from "@/components/player/ui/player-overlays";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { useI18n } from "@/lib/i18n";
import type { WatchSourceAuthState } from "../hooks/use-watch-source-auth";

export function ResolvingStreamState({
	sourceLabel,
	message,
	progress,
}: {
	sourceLabel?: string;
	message?: string | null;
	progress?: number | null;
}) {
	const { t } = useI18n();
	return (
		<div className="w-full aspect-video flex flex-col items-center justify-center gap-4 bg-black/90">
			<PlayerLoadingSpinner
				progress={progress == null ? null : progress * 100}
				size="large"
			/>
			<div className="space-y-1 text-center">
				<p className="font-semibold text-zinc-100">
					{message || t("watch.resolving.title")}
				</p>
				{sourceLabel && (
					<p className="text-xs text-zinc-500">
						{t("watch.sourceLabel", { source: sourceLabel })}
					</p>
				)}
			</div>
		</div>
	);
}

function formatExternalStreamError(
	error: string | null | undefined,
	fallback: string,
) {
	const raw = String(error || "").trim();
	if (!raw) {
		return fallback;
	}
	const cleaned = raw
		.replace(/^QuickJS source '[^']+' method '[^']+' failed:\s*/i, "")
		.split(/\r?\n/)[0]
		?.trim();
	return cleaned || raw;
}

function PlayerStageBackdrop({ image }: { image?: string }) {
	if (!image) return null;
	return (
		<div
			aria-hidden="true"
			className="pointer-events-none fixed inset-0 overflow-hidden [contain:strict]"
		>
			<OptimizedImage
				src={image}
				alt=""
				variant="backdrop"
				priority
				placeholder="none"
				className="absolute inset-0 bg-transparent"
				imgClassName="scale-105 object-cover opacity-20 blur-2xl"
			/>
			<div className="absolute inset-0 bg-gradient-to-b from-zinc-950/75 via-zinc-950/88 to-zinc-950" />
		</div>
	);
}

export function ExternalStreamErrorState({
	error,
	sourceLabel,
	title,
	episodeTitle,
	backdrop,
	fullscreenStage = false,
	onBack,
	onRetry,
}: {
	error?: string | null;
	sourceLabel?: string;
	title?: string;
	episodeTitle?: string;
	backdrop?: string;
	fullscreenStage?: boolean;
	onBack?: () => void;
	onRetry?: () => Promise<unknown> | unknown;
}) {
	const { t } = useI18n();
	const content = (
		<div className="waluna-overlay-font relative z-10 flex flex-col items-center justify-center gap-5 px-6 text-center">
			<img
				src="/brand/emotes/sad.webp"
				alt=""
				width={96}
				height={96}
				draggable={false}
				className="size-24 object-contain opacity-95 select-none"
			/>
			<div className="max-w-md space-y-1.5">
				<h2 className="text-lg font-semibold tracking-tight text-zinc-100">
					{t("watch.error.title")}
				</h2>
				{(title || episodeTitle) && (
					<p className="text-xs font-medium text-zinc-400">
						{[title, episodeTitle].filter(Boolean).join(" · ")}
					</p>
				)}
				<p className="pt-1 text-[13px] leading-relaxed text-zinc-400">
					{formatExternalStreamError(error, t("watch.error.noStreamFound"))}
				</p>
				{sourceLabel && (
					<p className="text-[11px] text-zinc-500">
						{t("watch.sourceLabel", { source: sourceLabel })}
					</p>
				)}
			</div>

			<div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
				{onRetry && (
					<button
						type="button"
						onClick={() => void onRetry()}
						className="inline-flex h-10 items-center gap-2 rounded-xl bg-zinc-100 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white active:scale-[0.98]"
					>
						<RotateCcw className="size-3.5" />
						{t("watch.error.retry")}
					</button>
				)}
				{onBack && (
					<button
						type="button"
						onClick={onBack}
						className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/[0.07] px-4 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.12] hover:text-white active:scale-[0.98]"
					>
						<ArrowLeft className="size-3.5" />
						{t("player.controls.back")}
					</button>
				)}
			</div>
		</div>
	);

	if (fullscreenStage && typeof document !== "undefined") {
		return createPortal(
			<section
				aria-label={t("watch.error.stageAria")}
				className="fixed inset-0 z-[200] flex items-center justify-center overflow-hidden bg-zinc-950 text-zinc-100"
			>
				<PlayerStageBackdrop image={backdrop} />
				<LunaTopControls
					visible
					hasEpisodes={false}
					showEpisodes={false}
					onBack={onBack}
					onToggleEpisodes={() => {}}
				/>
				{content}
			</section>,
			document.body,
		);
	}

	return (
		<div className="relative flex aspect-video w-full items-center justify-center overflow-hidden bg-zinc-950 py-10">
			{content}
		</div>
	);
}

export function WatchSourceAuthPanel({
	auth,
	backdrop,
	fullscreenStage = false,
	onBack,
	onRetry,
}: {
	auth: WatchSourceAuthState;
	backdrop?: string;
	fullscreenStage?: boolean;
	onBack?: () => void;
	onRetry?: () => Promise<unknown> | unknown;
}) {
	const { t } = useI18n();
	const busy = auth.starting || auth.checking;

	const content = (
		<div className="waluna-overlay-font relative z-10 flex flex-col items-center justify-center gap-4 px-6 text-center">
			<div className="flex size-12 items-center justify-center rounded-2xl bg-white/[0.06] text-zinc-200">
				{busy || auth.started ? (
					<Loader2 className="size-5 animate-spin" />
				) : (
					<ShieldCheck className="size-5" />
				)}
			</div>
			<div className="max-w-md space-y-1.5">
				<h2 className="text-base font-semibold tracking-tight text-zinc-100">
					{t("watch.auth.connectTitle", { source: auth.sourceName })}
				</h2>
				<p className="text-[13px] leading-relaxed text-zinc-400">
					{auth.error
						? auth.error
						: auth.started
							? auth.isDesktop
								? t("watch.auth.pendingDesktop")
								: t("watch.auth.pendingWeb")
							: auth.isDiscord
								? t("watch.auth.promptDiscord", { source: auth.sourceName })
								: t("watch.auth.promptDefault", { source: auth.sourceName })}
				</p>
			</div>
			<div className="flex flex-wrap items-center justify-center gap-2 pt-1">
				{auth.isDesktop && auth.started ? (
					<button
						type="button"
						onClick={auth.focusWindow}
						disabled={busy}
						className="inline-flex h-10 items-center gap-2 rounded-xl bg-zinc-100 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-60"
					>
						<AppWindow className="size-3.5" />
						{t("watch.auth.focusWindow")}
					</button>
				) : (
					<button
						type="button"
						onClick={auth.start}
						disabled={busy}
						className="inline-flex h-10 items-center gap-2 rounded-xl bg-zinc-100 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white disabled:opacity-60"
					>
						<LogIn className="size-3.5" />
						{auth.starting
							? t("watch.auth.opening")
							: auth.isDiscord
								? t("watch.auth.signInDiscord")
								: t("watch.auth.connectTitle", { source: auth.sourceName })}
					</button>
				)}
				{auth.started ? (
					<button
						type="button"
						onClick={auth.verify}
						disabled={busy}
						className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/[0.07] px-4 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.12] disabled:opacity-60"
					>
						<RotateCcw className="size-3.5" />
						{t("watch.auth.verify")}
					</button>
				) : (
					onRetry && (
						<button
							type="button"
							onClick={() => void onRetry()}
							disabled={busy}
							className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/[0.07] px-4 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.12] disabled:opacity-60"
						>
							<RotateCcw className="size-3.5" />
							{t("watch.error.retry")}
						</button>
					)
				)}
				{onBack && (
					<button
						type="button"
						onClick={onBack}
						className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/[0.04] px-4 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.09] hover:text-zinc-100"
					>
						<ArrowLeft className="size-3.5" />
						{t("player.controls.back")}
					</button>
				)}
			</div>
		</div>
	);

	if (fullscreenStage && typeof document !== "undefined") {
		return createPortal(
			<section
				aria-label={t("watch.auth.stageAria")}
				className="fixed inset-0 z-[200] flex items-center justify-center overflow-hidden bg-zinc-950 text-zinc-100"
			>
				<PlayerStageBackdrop image={backdrop} />
				<LunaTopControls
					visible
					hasEpisodes={false}
					showEpisodes={false}
					onBack={onBack}
					onToggleEpisodes={() => {}}
				/>
				{content}
			</section>,
			document.body,
		);
	}

	return (
		<div className="relative flex aspect-video w-full items-center justify-center overflow-hidden bg-zinc-950 py-10">
			{content}
		</div>
	);
}

export function ResumeCheckingState() {
	const { t } = useI18n();
	return (
		<div className="w-full aspect-video flex flex-col items-center justify-center gap-4 bg-black/90 px-6 text-center">
			<PlayerLoadingSpinner />
			<div className="space-y-1">
				<p className="font-semibold text-zinc-100">
					{t("watch.resume.checkingTitle")}
				</p>
				<p className="text-sm text-zinc-500">
					{t("watch.resume.checkingDesc")}
				</p>
			</div>
		</div>
	);
}

export function ResumePromptState({ prompt }: { prompt: ResumePrompt }) {
	const { t } = useI18n();
	return (
		<div className="w-full aspect-video flex items-center justify-center bg-black/90 px-4">
			<div className="w-full max-w-md rounded-xl border border-transparent bg-zinc-950 p-5 text-center shadow-2xl">
				<p className="text-xs font-semibold uppercase tracking-[0.18em] text-zinc-500">
					{t("player.resume.fallbackTitle")}
				</p>
				<h3 className="mt-2 text-lg font-semibold text-zinc-100">
					{t("watch.resume.returnToTime", { time: prompt.timeLabel })}
				</h3>
				<p className="mt-2 text-sm text-zinc-400">
					{t("watch.resume.savedDesc")}
				</p>
				<div className="mt-5 flex justify-center gap-2">
					<button
						type="button"
						onClick={prompt.onStartOver}
						className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
					>
						{t("player.resume.fromStart")}
					</button>
					<button
						type="button"
						onClick={prompt.onResume}
						className="rounded-lg bg-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200"
					>
						{t("watch.resume.continue")}
					</button>
				</div>
			</div>
		</div>
	);
}
