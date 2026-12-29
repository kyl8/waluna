import { AlertCircle, Check, RefreshCw } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { PackSyncProgress } from "@/server/profiles";

export function ProfilePackProgressBar({
	progress,
	isTriggering,
	onRetry,
	className,
}: {
	progress?: PackSyncProgress;
	isTriggering?: boolean;
	onRetry?: () => void;
	className?: string;
}) {
	const { t } = useI18n();
	if (!progress) return null;

	const isRunning = progress.status === "running" || Boolean(isTriggering);
	const isError = progress.status === "error";
	const hasMissing = progress.status === "done" && progress.failed > 0;

	if (!isRunning && !isError && !hasMissing) return null;

	const clampedPercent = Math.max(0, Math.min(100, progress.percent || 0));
	const scale = clampedPercent / 100;

	return (
		<div
			className={cn(
				"flex w-full items-center gap-3 rounded-xl bg-zinc-900/90 px-4 py-2.5 text-xs text-zinc-300",
				className,
			)}
			role="status"
			aria-live="polite"
		>
			<div className="min-w-0 flex-1 space-y-1.5">
				<div className="flex items-center justify-between gap-3">
					<div className="flex min-w-0 items-center gap-2">
						{isError && (
							<AlertCircle
								className="size-3.5 shrink-0 text-zinc-400"
								aria-hidden="true"
							/>
						)}
						{!isRunning && !isError && (
							<Check
								className="size-3.5 shrink-0 text-zinc-400"
								aria-hidden="true"
							/>
						)}
						<span className="truncate font-medium text-zinc-100">
							{isRunning
								? t("profilePicker.packDownloading", { label: progress.label })
								: isError
									? t("profilePicker.packError", { label: progress.label })
									: t("profilePicker.packSynced", { label: progress.label })}
						</span>
						{isRunning && (progress.currentGroup || progress.currentFile) && (
							<span className="hidden truncate text-zinc-500 sm:inline">
								{progress.currentGroup || progress.currentFile}
								{progress.currentGroup && progress.currentFile
									? ` · ${progress.currentFile}`
									: ""}
							</span>
						)}
						{isError && progress.error && (
							<span className="truncate text-zinc-500">{progress.error}</span>
						)}
						{!isRunning && hasMissing && (
							<span className="truncate text-zinc-500">
								{t("profilePicker.packFailedCount", { count: progress.failed })}
							</span>
						)}
					</div>

					<div className="flex shrink-0 items-center gap-2.5 tabular-nums text-zinc-400">
						{progress.total > 0 && (
							<span>
								{progress.completed}/{progress.total}
							</span>
						)}
						{isRunning && (
							<span className="w-9 text-right font-medium text-zinc-200">
								{clampedPercent}%
							</span>
						)}
					</div>
				</div>

				{isRunning && (
					<div className="relative h-1 w-full overflow-hidden rounded-full bg-zinc-800">
						<div
							className="h-full w-full origin-left transform-gpu rounded-full bg-zinc-200 transition-transform duration-200 ease-out will-change-transform"
							style={{ transform: `scaleX(${Math.max(0.02, scale)})` }}
						/>
					</div>
				)}
			</div>

			{!isRunning && onRetry && (
				<button
					type="button"
					onClick={onRetry}
					aria-label={t("profilePicker.packRetryAria", {
						label: progress.label,
					})}
					title={t("profilePicker.packRetryTitle")}
					className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-zinc-800/80 text-zinc-300 transition hover:bg-zinc-700 hover:text-zinc-100"
				>
					<RefreshCw className="size-3.5" />
				</button>
			)}
		</div>
	);
}
