import {
	BookOpen,
	Check,
	Download,
	ExternalLink,
	Loader2,
	Monitor,
	Package,
	Play,
	RefreshCw,
	ShieldCheck,
	Smartphone,
	Sparkles,
	Type,
	Wifi,
	Wrench,
	X,
	Zap,
} from "lucide-react";
import { useEffect, useMemo } from "react";
import walunaLogoUrl from "@/assets/logo.svg";
import { useI18n } from "@/lib/i18n";
import {
	clearPreviewUpdate,
	dismissUpdatePrompt,
	installAvailableUpdate,
	openPreviewUpdatePrompt,
	openUpdateReleasePage,
	setHideStartupUpdatePrompt,
	useAppUpdater,
} from "@/lib/updater";
import { cn } from "@/lib/utils";
import {
	parseReleaseHighlights,
	type ReleaseHighlightIcon,
} from "./release-notes-parser";

function formatMb(bytes: number): string {
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function HighlightIcon({ kind }: { kind: ReleaseHighlightIcon }) {
	const cls = "size-3.5 shrink-0 text-zinc-300";
	switch (kind) {
		case "mobile":
			return <Smartphone className={cls} />;
		case "desktop":
			return <Monitor className={cls} />;
		case "font":
			return <Type className={cls} />;
		case "docs":
			return <BookOpen className={cls} />;
		case "player":
			return <Play className={cls} />;
		case "sync":
			return <RefreshCw className={cls} />;
		case "network":
			return <Wifi className={cls} />;
		case "security":
			return <ShieldCheck className={cls} />;
		case "perf":
			return <Zap className={cls} />;
		case "fix":
			return <Wrench className={cls} />;
		default:
			return <Sparkles className={cls} />;
	}
}

export function UpdatePromptOverlay() {
	const { t } = useI18n();
	const {
		availableUpdate,
		promptOpen,
		status,
		downloadProgress,
		hideStartupUpdatePrompt,
		error,
	} = useAppUpdater();

	const mandatory = Boolean(availableUpdate?.mandatory);
	const isPortable = Boolean(availableUpdate?.isPortable);
	const manualOnly = Boolean(
		availableUpdate?.isPortable || availableUpdate?.manualDownloadOnly,
	);
	const busy = status === "downloading" || status === "installing";

	const parsedNotes = useMemo(
		() => parseReleaseHighlights(availableUpdate?.body, 3),
		[availableUpdate?.body],
	);

	useEffect(() => {
		if (!promptOpen || mandatory || busy) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				dismissUpdatePrompt();
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [promptOpen, mandatory, busy]);

	if (!promptOpen || !availableUpdate) return null;

	const progressPercent = downloadProgress.percent ?? 0;
	const primaryLabel = busy
		? t("updater.updating")
		: isPortable
			? availableUpdate.portableUrl
				? t("updater.downloadPortable")
				: t("updater.downloadUpdate")
			: manualOnly
				? t("updater.downloadUpdate")
				: t("updater.update");

	return (
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="waluna-update-title"
			className="waluna-overlay-font fixed inset-0 z-[420] flex flex-col items-center overflow-y-auto bg-[#050506] px-4 py-6 text-zinc-100 select-none animate-in fade-in duration-200"
		>
			{availableUpdate.isPreview && (
				<div className="fixed right-6 top-12 z-20 flex items-center gap-1.5">
					<button
						type="button"
						onClick={() =>
							openPreviewUpdatePrompt({ mandatory, portable: !isPortable })
						}
						disabled={busy}
						className="h-7 rounded-lg bg-white/[0.05] px-2.5 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.1] hover:text-zinc-100 disabled:opacity-50"
					>
						{isPortable
							? t("updater.previewInstallerMode")
							: t("updater.previewPortableMode")}
					</button>
					<button
						type="button"
						onClick={() =>
							openPreviewUpdatePrompt({
								mandatory: !mandatory,
								portable: isPortable,
							})
						}
						disabled={busy}
						className="h-7 rounded-lg bg-white/[0.05] px-2.5 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.1] hover:text-zinc-100 disabled:opacity-50"
					>
						{mandatory
							? t("updater.previewOptionalMode")
							: t("updater.previewMandatoryMode")}
					</button>
					<button
						type="button"
						onClick={() => clearPreviewUpdate()}
						disabled={busy}
						className="inline-flex h-7 items-center gap-1 rounded-lg bg-white/[0.05] px-2.5 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.1] hover:text-zinc-100 disabled:opacity-50"
					>
						<X className="size-3" />
						{t("updater.closePreview")}
					</button>
				</div>
			)}

			<div className="waluna-wizard-card relative z-10 my-auto flex w-full max-w-[448px] flex-col items-center text-center">
				<img
					src={walunaLogoUrl}
					alt="Waluna"
					draggable={false}
					className="mb-4 h-10 w-auto object-contain sm:h-11"
				/>

				<h1
					id="waluna-update-title"
					className="text-[24px] font-semibold tracking-[-0.03em] text-zinc-100 sm:text-[26px]"
				>
					{mandatory
						? t("updater.mandatoryTitle")
						: t("updater.availableTitle")}
				</h1>

				<div aria-hidden="true" className="my-3.5 h-px w-16 bg-white/10" />

				<div className="flex flex-wrap items-center justify-center gap-2">
					<div className="inline-flex items-center gap-2 rounded-full bg-white/[0.04] px-3.5 py-1 text-xs font-medium tabular-nums">
						<span className="text-zinc-500">
							v{availableUpdate.currentVersion}
						</span>
						<span className="text-zinc-600">→</span>
						<span className="text-zinc-200">v{availableUpdate.version}</span>
					</div>

					{isPortable && (
						<span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1 text-[11px] font-medium text-zinc-300">
							<Package className="size-3 text-zinc-400" />
							{t("updater.portableMode")}
						</span>
					)}
				</div>

				{parsedNotes.highlights.length > 0 && (
					<div className="mt-4 w-full rounded-2xl bg-white/[0.03] px-4 py-3 text-left">
						<ul className="space-y-2.5">
							{parsedNotes.highlights.map((item) => (
								<li
									key={item.id}
									className="flex items-start gap-2.5 text-[12px] leading-relaxed text-zinc-400"
								>
									<span
										aria-hidden="true"
										className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-lg bg-white/[0.05]"
									>
										<HighlightIcon kind={item.icon} />
									</span>
									<span className="min-w-0 flex-1">
										{item.tokens.map((tok, i) => {
											if (tok.type === "bold") {
												return (
													<strong
														key={`${item.id}-${i}`}
														className="font-medium text-zinc-100"
													>
														{tok.value}
													</strong>
												);
											}
											if (tok.type === "code") {
												return (
													<code
														key={`${item.id}-${i}`}
														className="mx-0.5 rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10.5px] text-zinc-200"
													>
														{tok.value}
													</code>
												);
											}
											return <span key={`${item.id}-${i}`}>{tok.value}</span>;
										})}
									</span>
								</li>
							))}
						</ul>
					</div>
				)}

				{isPortable && (
					<p className="mt-3 max-w-sm text-[11.5px] leading-relaxed text-zinc-500">
						{t("updater.portableHint")}
					</p>
				)}

				{busy && (
					<div className="mt-5 w-full max-w-[300px] space-y-2">
						<div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.07]">
							<div
								className={cn(
									"h-full origin-left rounded-full bg-zinc-300 transition-transform duration-150 ease-out",
									downloadProgress.percent == null && "animate-pulse",
								)}
								style={{
									transform: `scaleX(${Math.max(0.04, progressPercent / 100)})`,
								}}
							/>
						</div>
						<div className="flex items-center justify-between text-[11px] tabular-nums text-zinc-500">
							<span>
								{status === "installing"
									? t("updater.installing")
									: t("updater.downloading")}
							</span>
							<span>
								{downloadProgress.total
									? `${formatMb(downloadProgress.downloaded)} / ${formatMb(downloadProgress.total)}`
									: downloadProgress.percent != null
										? `${downloadProgress.percent}%`
										: ""}
							</span>
						</div>
					</div>
				)}

				{error && (
					<p
						role="alert"
						className="mt-4 max-w-sm rounded-xl bg-white/[0.04] px-3.5 py-2 text-xs text-zinc-300"
					>
						{error}
					</p>
				)}

				<div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
					<button
						type="button"
						onClick={() => void installAvailableUpdate()}
						disabled={busy}
						className="inline-flex h-10 min-w-[132px] items-center justify-center gap-2 rounded-xl bg-zinc-200 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-white active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300/50 disabled:opacity-60"
					>
						{busy ? (
							<Loader2 className="size-3.5 animate-spin" />
						) : manualOnly ? (
							<ExternalLink className="size-3.5" />
						) : (
							<Download className="size-3.5" />
						)}
						{primaryLabel}
					</button>

					{!mandatory && (
						<button
							type="button"
							onClick={() => dismissUpdatePrompt()}
							disabled={busy}
							className="inline-flex h-10 min-w-[104px] items-center justify-center rounded-xl bg-white/[0.04] px-5 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.09] hover:text-zinc-100 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/35 disabled:opacity-40"
						>
							{t("updater.ignore")}
						</button>
					)}
				</div>

				{availableUpdate.releaseUrl && (isPortable || parsedNotes.hasMore) && (
					<button
						type="button"
						onClick={() => void openUpdateReleasePage()}
						disabled={busy}
						className="mt-3 inline-flex items-center gap-1.5 text-[11.5px] font-medium text-zinc-500 transition-colors hover:text-zinc-200"
					>
						<span>
							{parsedNotes.hasMore
								? t("updater.viewFullChangelog")
								: t("updater.viewReleasePage")}
						</span>
						<ExternalLink className="size-3" />
					</button>
				)}

				{!mandatory && (
					<label className="mt-4 inline-flex cursor-pointer items-center gap-2 text-[11.5px] text-zinc-500 transition-colors hover:text-zinc-300">
						<span className="relative inline-flex size-4 items-center justify-center">
							<input
								type="checkbox"
								checked={hideStartupUpdatePrompt}
								onChange={(event) =>
									setHideStartupUpdatePrompt(event.target.checked)
								}
								disabled={busy}
								className="peer sr-only"
							/>
							<span className="flex size-3.5 items-center justify-center rounded bg-white/[0.08] transition-colors peer-checked:bg-zinc-300 peer-focus-visible:ring-2 peer-focus-visible:ring-zinc-300/40">
								{hideStartupUpdatePrompt && (
									<Check className="size-2.5 stroke-[3] text-zinc-950" />
								)}
							</span>
						</span>
						<span>{t("updater.dontShowAgain")}</span>
					</label>
				)}
			</div>
		</div>
	);
}
