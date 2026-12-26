import {
	Download,
	Eye,
	Loader2,
	RefreshCw,
	SlidersHorizontal,
} from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
	checkForAppUpdate,
	clearPreviewUpdate,
	openPreviewUpdatePrompt,
	openUpdatePrompt,
	resolveCurrentAppVersion,
	setHideStartupUpdatePrompt,
	useAppUpdater,
} from "@/lib/updater";
import { openSetupWizard } from "@/server/setup";

export function UpdatesSettings() {
	const {
		currentVersion,
		isPortable,
		status,
		availableUpdate,
		hideStartupUpdatePrompt,
		error,
	} = useAppUpdater();

	useEffect(() => {
		void resolveCurrentAppVersion();
	}, []);

	const checking = status === "checking";
	const updating = status === "downloading" || status === "installing";

	return (
		<section className="sources-reveal overflow-hidden rounded-2xl bg-white/[0.025]">
			<div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.05] px-5 py-4">
				<div className="flex items-center gap-3">
					<div className="flex size-8 items-center justify-center rounded-lg bg-white/[0.05] text-zinc-300">
						<Download className="size-4" />
					</div>
					<div>
						<h2 className="text-sm font-semibold leading-tight text-zinc-100">
							Atualizações
						</h2>
						<p className="mt-0.5 text-xs text-zinc-500">
							Releases do Waluna e assistente inicial.
						</p>
					</div>
				</div>
				<div className="flex items-center gap-1.5">
					{isPortable && (
						<span className="rounded-lg bg-white/[0.05] px-2.5 py-1 text-xs font-medium text-zinc-400">
							Portable
						</span>
					)}
					<span className="rounded-lg bg-white/[0.05] px-2.5 py-1 text-xs font-medium tabular-nums text-zinc-300">
						v{currentVersion}
					</span>
				</div>
			</div>

			<div className="divide-y divide-white/[0.05] px-5">
				<div className="flex flex-wrap items-center justify-between gap-4 py-3.5">
					<div className="min-w-0">
						<Label className="text-[13px] font-medium text-zinc-100">
							Versão do aplicativo
						</Label>
						<p className="mt-0.5 text-xs text-zinc-500">
							{availableUpdate
								? `Waluna v${availableUpdate.version} disponível${availableUpdate.isPreview ? " (preview)" : ""}`
								: error
									? error
									: status === "up_to_date"
										? `Waluna v${currentVersion} está atualizado.`
										: `Instalado: v${currentVersion}`}
						</p>
					</div>
					<div className="flex items-center gap-2">
						{availableUpdate && (
							<Button
								size="sm"
								disabled={updating}
								onClick={() => openUpdatePrompt()}
								className="rounded-lg bg-zinc-300 text-xs font-semibold text-zinc-950 hover:bg-zinc-200"
							>
								<Download className="size-3.5" />
								{availableUpdate.isPortable || isPortable
									? `Baixar v${availableUpdate.version}`
									: `Atualizar para v${availableUpdate.version}`}
							</Button>
						)}
						<Button
							variant="ghost"
							size="sm"
							disabled={checking || updating}
							onClick={() => void checkForAppUpdate({ manual: true })}
							className="rounded-lg bg-white/[0.06] text-xs font-medium text-zinc-200 hover:bg-white/[0.11] hover:text-white"
						>
							{checking ? (
								<Loader2 className="size-3.5 animate-spin" />
							) : (
								<RefreshCw className="size-3.5" />
							)}
							Verificar
						</Button>
					</div>
				</div>

				<div className="flex items-center justify-between gap-5 py-3.5">
					<div className="min-w-0">
						<Label className="text-[13px] font-medium text-zinc-100">
							Não mostrar tela de atualização ao iniciar
						</Label>
						<p className="mt-0.5 text-xs text-zinc-500">
							O sininho continua avisando sempre que houver nova versão.
						</p>
					</div>
					<Switch
						aria-label="Não mostrar tela de atualização ao iniciar"
						checked={hideStartupUpdatePrompt}
						onCheckedChange={(checked) => setHideStartupUpdatePrompt(checked)}
					/>
				</div>

				<div className="flex flex-wrap items-center justify-between gap-4 py-3.5">
					<div className="min-w-0">
						<Label className="text-[13px] font-medium text-zinc-100">
							Assistente inicial
						</Label>
						<p className="mt-0.5 text-xs text-zinc-500">
							Armazenamento, rede e extensões.
						</p>
					</div>
					<Button
						variant="ghost"
						size="sm"
						onClick={() => openSetupWizard()}
						className="shrink-0 rounded-lg bg-white/[0.06] text-xs font-medium text-zinc-200 hover:bg-white/[0.11] hover:text-white"
					>
						<SlidersHorizontal className="size-3.5" />
						Reabrir
					</Button>
				</div>

				<div className="flex flex-wrap items-center justify-between gap-4 py-3.5">
					<div className="min-w-0">
						<Label className="text-[13px] font-medium text-zinc-100">
							Preview da Tela de Update
						</Label>
						<p className="mt-0.5 text-xs text-zinc-500">
							Simula uma atualização para revisão visual.
						</p>
					</div>
					<div className="flex items-center gap-2">
						{availableUpdate?.isPreview && (
							<Button
								variant="ghost"
								size="sm"
								onClick={() => clearPreviewUpdate()}
								className="shrink-0 rounded-lg bg-white/[0.05] text-xs font-medium text-zinc-400 hover:bg-white/[0.1] hover:text-zinc-100"
							>
								Limpar
							</Button>
						)}
						<Button
							variant="ghost"
							size="sm"
							onClick={() => openPreviewUpdatePrompt()}
							className="shrink-0 rounded-lg bg-white/[0.06] text-xs font-medium text-zinc-200 hover:bg-white/[0.11] hover:text-white"
						>
							<Eye className="size-3.5" />
							Preview
						</Button>
					</div>
				</div>
			</div>
		</section>
	);
}
