import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import {
	marketplaceReposQueryOptions,
	marketplaceSettingsQueryOptions,
	settingsQueryKeys,
} from "@/hooks/usePreloadSettings";
import { useI18n } from "@/lib/i18n";
import {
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
	const { t } = useI18n();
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
								? t("settingsMarketplace.confirmTitle1")
								: t("settingsMarketplace.confirmTitle2")}
						</DialogTitle>
					</div>
				</DialogHeader>

				{step === 1 ? (
					<div className="space-y-3 text-xs leading-relaxed text-zinc-400">
						<p>
							{t("settingsMarketplace.step1Prefix")}{" "}
							<span className="font-semibold text-zinc-100">{targetLabel}</span>{" "}
							{t("settingsMarketplace.step1Suffix")}
						</p>
						<ul className="space-y-1.5 rounded-lg bg-white/[0.03] p-3 text-zinc-300">
							<li>{t("settingsMarketplace.ruleHttps")}</li>
							<li>{t("settingsMarketplace.ruleSha256")}</li>
							<li>{t("settingsMarketplace.rulePermissions")}</li>
						</ul>
						<div className="flex justify-end gap-2 pt-2">
							<button
								type="button"
								onClick={onClose}
								className="h-8 rounded-lg bg-white/[0.04] px-3 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
							>
								{t("common.cancel")}
							</button>
							<button
								type="button"
								onClick={() => setStep(2)}
								className="h-8 rounded-lg bg-amber-500/20 px-3.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/30"
							>
								{t("settingsMarketplace.continue")}
							</button>
						</div>
					</div>
				) : (
					<div className="space-y-4 text-xs leading-relaxed text-zinc-400">
						<p className="text-zinc-300">
							{t("settingsMarketplace.step2Prefix")}{" "}
							<span className="font-semibold text-zinc-100">{targetLabel}</span>
							{t("settingsMarketplace.step2Suffix")}
						</p>
						<label className="flex cursor-pointer items-start gap-2.5 rounded-lg bg-white/[0.03] p-3 text-zinc-200">
							<input
								type="checkbox"
								checked={acknowledged}
								onChange={(e) => setAcknowledged(e.target.checked)}
								className="mt-0.5 accent-zinc-100"
							/>
							<span>{t("settingsMarketplace.trustCheckbox")}</span>
						</label>
						<div className="flex justify-end gap-2 pt-1">
							<button
								type="button"
								onClick={() => setStep(1)}
								className="h-8 rounded-lg bg-white/[0.04] px-3 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.08] hover:text-zinc-100"
							>
								{t("settingsMarketplace.back")}
							</button>
							<button
								type="button"
								disabled={!acknowledged || saving}
								onClick={() => void onConfirm()}
								className="h-8 rounded-lg bg-zinc-300 px-3.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-40"
							>
								{t("settingsMarketplace.confirmEnable")}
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
	const { t } = useI18n();
	const queryClient = useQueryClient();
	const settingsQuery = useQuery(marketplaceSettingsQueryOptions());
	const reposQuery = useQuery(marketplaceReposQueryOptions());
	const [globalAutoUpdate, setGlobalAutoUpdate] = useState(() =>
		Boolean(settingsQuery.data?.data?.autoUpdate),
	);
	const [startupNotify, setStartupNotify] = useState(() =>
		isStartupUpdateNotifyEnabled(),
	);
	const [repos, setRepos] = useState<MarketplaceRepoRecord[]>(
		() => reposQuery.data?.data ?? [],
	);
	const [saving, setSaving] = useState(false);
	const [pendingConfirm, setPendingConfirm] =
		useState<PendingConfirmTarget | null>(null);

	useEffect(() => {
		if (settingsQuery.data?.ok && settingsQuery.data.data) {
			setGlobalAutoUpdate(Boolean(settingsQuery.data.data.autoUpdate));
		}
	}, [settingsQuery.data]);

	useEffect(() => {
		if (reposQuery.data?.ok && reposQuery.data.data) {
			setRepos(reposQuery.data.data);
		}
	}, [reposQuery.data]);

	const loading =
		(settingsQuery.isLoading && !settingsQuery.data) ||
		(reposQuery.isLoading && !reposQuery.data);

	const persistGlobal = async (next: boolean) => {
		setSaving(true);
		try {
			const res = await saveMarketplaceSettings(next);
			if (!res.ok) {
				toast.error(res.error || t("settingsMarketplace.saveFailed"));
				return;
			}
			setGlobalAutoUpdate(next);
			void queryClient.invalidateQueries({
				queryKey: settingsQueryKeys.marketplaceSettings,
			});
			toast.success(
				next
					? t("settingsMarketplace.globalEnabled")
					: t("settingsMarketplace.globalDisabled"),
			);
		} catch (err) {
			toast.error(t("settingsMarketplace.error", { error: String(err) }));
		} finally {
			setSaving(false);
		}
	};

	const persistRepo = async (repoId: string, label: string, next: boolean) => {
		setSaving(true);
		try {
			const res = await setMarketplaceRepoAutoUpdate(repoId, next);
			if (!res.ok) {
				toast.error(res.error || t("settingsMarketplace.repoUpdateFailed"));
				return;
			}
			setRepos((prev) =>
				prev.map((r) => (r.id === repoId ? { ...r, autoUpdate: next } : r)),
			);
			void queryClient.invalidateQueries({
				queryKey: settingsQueryKeys.marketplaceRepos,
			});
			toast.success(
				next
					? t("settingsMarketplace.repoEnabled", { name: label })
					: t("settingsMarketplace.repoDisabled", { name: label }),
			);
		} catch (err) {
			toast.error(t("settingsMarketplace.error", { error: String(err) }));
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
								{t("settingsMarketplace.title")}
							</h3>
							<p className="mt-1 text-xs text-zinc-500">
								{t("settingsMarketplace.description")}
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
									label: t("settingsMarketplace.allRepos"),
								});
						}}
						aria-label={t("settingsMarketplace.globalAria")}
					/>
				</div>

				<div className="mt-4 flex items-center justify-between gap-4 border-t border-white/[0.05] pt-4">
					<div className="min-w-0">
						<p className="text-xs font-semibold text-zinc-200">
							{t("settingsMarketplace.startupNotifyTitle")}
						</p>
						<p className="mt-0.5 text-[11px] text-zinc-500">
							{t("settingsMarketplace.startupNotifyDesc")}
						</p>
					</div>
					<Switch
						checked={startupNotify}
						onCheckedChange={(checked) => {
							setStartupNotify(checked);
							setStartupUpdateNotifyEnabled(checked);
							toast.success(
								checked
									? t("settingsMarketplace.startupNotifyEnabled")
									: t("settingsMarketplace.startupNotifyDisabled"),
							);
						}}
						aria-label={t("settingsMarketplace.startupNotifyTitle")}
					/>
				</div>

				{repos.length > 0 && (
					<div className="mt-4 space-y-2 border-t border-white/[0.05] pt-4">
						<p className="text-[11px] font-medium text-zinc-500">
							{t("settingsMarketplace.perRepo")}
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
											aria-label={t("settingsMarketplace.repoAria", {
												name: repo.name,
											})}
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
