import {
	Check,
	Download,
	ExternalLink,
	Loader2,
	Package,
	X,
} from "lucide-react";
import { useEffect } from "react";
import {
	clearPreviewUpdate,
	dismissUpdatePrompt,
	formatReleaseNotesSummary,
	installAvailableUpdate,
	openPreviewUpdatePrompt,
	openUpdateReleasePage,
	setHideStartupUpdatePrompt,
	useAppUpdater,
} from "@/lib/updater";
import { cn } from "@/lib/utils";

function formatMb(bytes: number): string {
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UpdatePromptOverlay() {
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

	const summary = formatReleaseNotesSummary(availableUpdate.body);
	const progressPercent = downloadProgress.percent ?? 0;
	const primaryLabel = busy
		? "Atualizando..."
		: isPortable
			? availableUpdate.portableUrl
				? "Baixar Portable"
				: "Baixar atualização"
			: manualOnly
				? "Baixar atualização"
				: "Atualizar";

	return (
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="waluna-update-title"
			className="waluna-overlay-font fixed inset-0 z-[420] flex flex-col items-center justify-center overflow-hidden bg-[#050506] px-4 py-8 text-zinc-100 select-none animate-in fade-in duration-200"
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
						{isPortable ? "Modo instalador" : "Modo portable"}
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
						{mandatory ? "Modo opcional" : "Modo obrigatória"}
					</button>
					<button
						type="button"
						onClick={() => clearPreviewUpdate()}
						disabled={busy}
						className="inline-flex h-7 items-center gap-1 rounded-lg bg-white/[0.05] px-2.5 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-white/[0.1] hover:text-zinc-100 disabled:opacity-50"
					>
						<X className="size-3" />
						Fechar preview
					</button>
				</div>
			)}

			<div className="waluna-wizard-card relative z-10 flex w-full max-w-[420px] flex-col items-center text-center">
				<img
					src="/brand/logo.svg"
					alt="Waluna"
					draggable={false}
					className="mb-8 h-12 w-auto object-contain sm:h-14"
				/>

				<h1
					id="waluna-update-title"
					className="text-[28px] font-semibold tracking-[-0.03em] text-zinc-100 sm:text-[32px]"
				>
					{mandatory ? "Atualização Obrigatória" : "Atualização Disponível"}
				</h1>

				<div aria-hidden="true" className="my-5 h-px w-20 bg-white/12" />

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
							Modo Portable
						</span>
					)}
				</div>

				{summary && (
					<p className="mt-4 max-w-xs whitespace-pre-line text-xs leading-relaxed text-zinc-400">
						{summary}
					</p>
				)}

				{isPortable && (
					<p className="mt-3 max-w-xs rounded-xl bg-white/[0.035] px-3.5 py-2 text-[11.5px] leading-relaxed text-zinc-400">
						No modo Portable a atualização é manual: baixe a nova versão e
						substitua os arquivos da pasta.
					</p>
				)}

				{busy && (
					<div className="mt-6 w-full max-w-[290px] space-y-2">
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
								{status === "installing" ? "Instalando..." : "Baixando..."}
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
						className="mt-5 max-w-xs rounded-xl bg-white/[0.04] px-3.5 py-2 text-xs text-zinc-300"
					>
						{error}
					</p>
				)}

				<div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
					<button
						type="button"
						onClick={() => void installAvailableUpdate()}
						disabled={busy}
						className="inline-flex h-10 min-w-[132px] items-center justify-center gap-2 rounded-xl bg-zinc-300 px-5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300/50 disabled:opacity-60"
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
							Ignorar
						</button>
					)}
				</div>

				{isPortable && availableUpdate.portableUrl && availableUpdate.releaseUrl && (
					<button
						type="button"
						onClick={() => void openUpdateReleasePage()}
						disabled={busy}
						className="mt-3.5 inline-flex items-center gap-1.5 text-[11.5px] font-medium text-zinc-500 transition-colors hover:text-zinc-200"
					>
						<span>Ver página da release no GitHub</span>
						<ExternalLink className="size-3" />
					</button>
				)}

				{!mandatory && (
					<label className="mt-5 inline-flex cursor-pointer items-center gap-2 text-[11.5px] text-zinc-500 transition-colors hover:text-zinc-300">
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
						<span>Não mostrar novamente</span>
					</label>
				)}
			</div>
		</div>
	);
}
