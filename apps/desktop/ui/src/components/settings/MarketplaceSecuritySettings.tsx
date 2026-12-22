import { ShieldAlert, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import {
	getMarketplaceSettings,
	listMarketplaceRepos,
	type MarketplaceRepoRecord,
	saveMarketplaceSettings,
	setMarketplaceRepoAutoUpdate,
} from "@/server/marketplace";

export const STARTUP_NOTIFY_STORAGE_KEY = "waluna:marketplace:startup-notify";

export function isStartupUpdateNotifyEnabled(): boolean {
	if (typeof window === "undefined") return true;
	try {
		return window.localStorage.getItem(STARTUP_NOTIFY_STORAGE_KEY) !== "false";
	} catch {
		return true;
	}
}

export function setStartupUpdateNotifyEnabled(enabled: boolean): void {
	if (typeof window === "undefined") return;
	try {
		window.localStorage.setItem(
			STARTUP_NOTIFY_STORAGE_KEY,
			enabled ? "true" : "false",
		);
	} catch {
		// Ignore storage quota issues
	}
}

export function AutoUpdateConfirmDialog({
	open,
	targetLabel,
	saving,
	onClose,
	onConfirm,
}: {
	open: boolean;
	targetLabel: string;
	saving?: boolean;
	onClose: () => void;
	onConfirm: () => void | Promise<void>;
}) {
	const [step, setStep] = useState<1 | 2>(1);
	const [acknowledged, setAcknowledged] = useState(false);

	useEffect(() => {
		if (open) {
			setStep(1);
			setAcknowledged(false);
		}
	}, [open]);

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (!next) onClose();
			}}
		>
			<DialogContent className="border-0 bg-zinc-950 text-zinc-100 shadow-2xl sm:max-w-md">
				<DialogHeader>
					<div className="flex items-center gap-2">
						<ShieldAlert className="size-4 text-amber-400" />
						<DialogTitle className="text-base font-semibold text-zinc-100">
							{step === 1
								? "Ativar auto-update? (1/2)"
								: "Confirmar auto-update (2/2)"}
						</DialogTitle>
					</div>
				</DialogHeader>

				{step === 1 ? (
					<div className="space-y-3 text-xs leading-relaxed text-zinc-400">
						<p>
							Updates de{" "}
							<span className="font-semibold text-zinc-100">{targetLabel}</span>{" "}
							serão baixados e aplicados automaticamente ao iniciar o Waluna sem
							pedir revisão do diff.
						</p>
						<ul className="space-y-1.5 rounded-lg bg-white/[0.03] p-3 text-zinc-300">
							<li>
								• Somente HTTPS e mesma origem/prefixo do repositório original
							</li>
							<li>
								• Checksum SHA-256 obrigatório para payload e arquivos extras
							</li>
							<li>
								• Bloqueio automático se permissões, domínios ou flags mudarem
							</li>
						</ul>
						<div className="flex justify-end gap-2 pt-2">
							<button
								type="button"
								onClick={onClose}
								className="h-8 rounded-lg bg-white/[0.04] px-3 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
							>
								Cancelar
							</button>
							<button
								type="button"
								onClick={() => setStep(2)}
								className="h-8 rounded-lg bg-amber-500/20 px-3.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/30"
							>
								Continuar
							</button>
						</div>
					</div>
				) : (
					<div className="space-y-4 text-xs leading-relaxed text-zinc-400">
						<p className="text-zinc-300">
							Tem certeza que deseja ativar atualizações automáticas para{" "}
							<span className="font-semibold text-zinc-100">{targetLabel}</span>
							? Só ative se você confia no autor deste repositório.
						</p>
						<label className="flex cursor-pointer items-start gap-2.5 rounded-lg bg-white/[0.03] p-3 text-zinc-200">
							<input
								type="checkbox"
								checked={acknowledged}
								onChange={(e) => setAcknowledged(e.target.checked)}
								className="mt-0.5 accent-zinc-100"
							/>
							<span>
								Confio na origem configurada e quero ativar o auto-update.
							</span>
						</label>
						<div className="flex justify-end gap-2 pt-1">
							<button
								type="button"
								onClick={() => setStep(1)}
								className="h-8 rounded-lg bg-white/[0.04] px-3 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
							>
								Voltar
							</button>
							<button
								type="button"
								disabled={!acknowledged || saving}
								onClick={() => void onConfirm()}
								className="h-8 rounded-lg bg-zinc-300 px-3.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-40"
							>
								Sim, ativar
							</button>
						</div>
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}

type PendingConfirmTarget =
	| { kind: "global"; label: string }
	| { kind: "repo"; repoId: string; label: string };

export function MarketplaceSecuritySettings() {
	const [globalAutoUpdate, setGlobalAutoUpdate] = useState(false);
	const [startupNotify, setStartupNotify] = useState(() =>
		isStartupUpdateNotifyEnabled(),
	);
	const [repos, setRepos] = useState<MarketplaceRepoRecord[]>([]);
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [pendingConfirm, setPendingConfirm] =
		useState<PendingConfirmTarget | null>(null);

	const load = useCallback(async () => {
		try {
			const [settingsRes, reposRes] = await Promise.all([
				getMarketplaceSettings(),
				listMarketplaceRepos(),
			]);
			if (settingsRes.ok && settingsRes.data) {
				setGlobalAutoUpdate(Boolean(settingsRes.data.autoUpdate));
			}
			if (reposRes.ok && reposRes.data) {
				setRepos(reposRes.data);
			}
		} catch {
			// Ignore if core is temporarily unavailable
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void load();
	}, [load]);

	const persistGlobal = async (next: boolean) => {
		setSaving(true);
		try {
			const res = await saveMarketplaceSettings(next);
			if (!res.ok) {
				toast.error(res.error || "Falha ao salvar");
				return;
			}
			setGlobalAutoUpdate(next);
			toast.success(
				next ? "Auto-update global ativado" : "Auto-update global desativado",
			);
		} catch (err) {
			toast.error(`Erro: ${String(err)}`);
		} finally {
			setSaving(false);
		}
	};

	const persistRepo = async (repoId: string, label: string, next: boolean) => {
		setSaving(true);
		try {
			const res = await setMarketplaceRepoAutoUpdate(repoId, next);
			if (!res.ok) {
				toast.error(res.error || "Falha ao atualizar repositório");
				return;
			}
			setRepos((prev) =>
				prev.map((r) => (r.id === repoId ? { ...r, autoUpdate: next } : r)),
			);
			toast.success(
				next
					? `Auto-update ativado em "${label}"`
					: `Auto-update desativado em "${label}"`,
			);
		} catch (err) {
			toast.error(`Erro: ${String(err)}`);
		} finally {
			setSaving(false);
		}
	};

	const handleConfirm = async () => {
		if (!pendingConfirm) return;
		const target = pendingConfirm;
		setPendingConfirm(null);
		if (target.kind === "global") {
			await persistGlobal(true);
		} else {
			await persistRepo(target.repoId, target.label, true);
		}
	};

	return (
		<>
			<div className="rounded-xl bg-zinc-900/45 p-5">
				<div className="flex items-start justify-between gap-4">
					<div className="flex items-start gap-3">
						<div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-zinc-200">
							{globalAutoUpdate ? (
								<ShieldCheck className="size-5 text-emerald-400" />
							) : (
								<ShieldAlert className="size-5 text-zinc-400" />
							)}
						</div>
						<div className="min-w-0">
							<h3 className="text-base font-bold text-zinc-100">
								Auto-update do Marketplace
							</h3>
							<p className="mt-1 text-xs text-zinc-500">
								Atualiza extensões automaticamente ao abrir o Waluna quando
								permissões, domínios, origem e SHA-256 permanecerem válidos.
							</p>
						</div>
					</div>
					<Switch
						checked={globalAutoUpdate}
						disabled={loading || saving}
						onCheckedChange={(checked) => {
							if (!checked) void persistGlobal(false);
							else
								setPendingConfirm({
									kind: "global",
									label: "todos os repositórios",
								});
						}}
						aria-label="Auto-update global do Marketplace"
					/>
				</div>

				<div className="mt-4 flex items-center justify-between gap-4 border-t border-white/[0.05] pt-4">
					<div className="min-w-0">
						<p className="text-xs font-semibold text-zinc-200">
							Notificar atualizações ao iniciar
						</p>
						<p className="mt-0.5 text-[11px] text-zinc-500">
							Exibe aviso ao abrir o Waluna. Os updates continuam sempre
							visíveis na aba Marketplace.
						</p>
					</div>
					<Switch
						checked={startupNotify}
						onCheckedChange={(checked) => {
							setStartupNotify(checked);
							setStartupUpdateNotifyEnabled(checked);
							toast.success(
								checked
									? "Notificação de startup ativada"
									: "Notificação de startup desativada",
							);
						}}
						aria-label="Notificar atualizações ao iniciar"
					/>
				</div>

				{repos.length > 0 && (
					<div className="mt-4 space-y-2 border-t border-white/[0.05] pt-4">
						<p className="text-[11px] font-medium text-zinc-500">
							Por repositório
						</p>
						<div className="space-y-1.5">
							{repos.map((repo) => {
								const enabled = globalAutoUpdate || Boolean(repo.autoUpdate);
								const isHttps = repo.url.startsWith("https://");
								return (
									<div
										key={repo.id}
										className="flex items-center justify-between gap-3 rounded-lg bg-zinc-950/70 px-3 py-2.5"
									>
										<div className="min-w-0 flex-1">
											<div className="flex items-center gap-1.5">
												{isHttps ? (
													<ShieldCheck className="size-3.5 shrink-0 text-emerald-400" />
												) : (
													<ShieldAlert className="size-3.5 shrink-0 text-amber-400" />
												)}
												<span className="truncate text-xs font-semibold text-zinc-200">
													{repo.name}
												</span>
											</div>
											<p className="mt-0.5 truncate font-mono text-[10.5px] text-zinc-500">
												{repo.url}
											</p>
										</div>
										<Switch
											checked={enabled}
											disabled={loading || saving || globalAutoUpdate}
											onCheckedChange={(checked) => {
												if (!checked) {
													void persistRepo(repo.id, repo.name, false);
												} else {
													setPendingConfirm({
														kind: "repo",
														repoId: repo.id,
														label: repo.name,
													});
												}
											}}
											aria-label={`Auto-update para ${repo.name}`}
										/>
									</div>
								);
							})}
						</div>
					</div>
				)}
			</div>

			<AutoUpdateConfirmDialog
				open={Boolean(pendingConfirm)}
				targetLabel={pendingConfirm?.label ?? ""}
				saving={saving}
				onClose={() => setPendingConfirm(null)}
				onConfirm={handleConfirm}
			/>
		</>
	);
}
