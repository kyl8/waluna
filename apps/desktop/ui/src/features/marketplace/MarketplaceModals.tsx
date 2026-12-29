import { ChevronDown, Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type {
	BackupBundle,
	BackupRestoreResult,
	CatalogItemView,
	UpdatePreviewResult,
} from "@/server/marketplace";

interface InstallModalProps {
	item: CatalogItemView | null;
	installing: boolean;
	onClose: () => void;
	onConfirm: (item: CatalogItemView, autoUpdate: boolean) => void;
}

export function InstallPermissionsModal({
	item,
	installing,
	onClose,
	onConfirm,
}: InstallModalProps) {
	const { t } = useI18n();
	const [autoUpdate, setAutoUpdate] = useState(false);

	useEffect(() => {
		setAutoUpdate(false);
	}, [item?.id, item?.kind]);

	return (
		<Dialog
			open={Boolean(item)}
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
		>
			{item && (
				<DialogContent className="border-0 bg-zinc-950 text-zinc-100 shadow-2xl sm:max-w-lg">
					<DialogHeader>
						<div className="flex items-center gap-2 pr-7">
							<DialogTitle className="truncate text-base font-semibold text-zinc-100">
								{item.name}
							</DialogTitle>
							<span className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-[11px] text-zinc-400">
								v{item.version}
							</span>
						</div>
					</DialogHeader>
					<div className="space-y-3 py-1 text-xs">
						{item.description && (
							<p className="text-zinc-400">{item.description}</p>
						)}
						{item.permissions.length > 0 && (
							<div className="space-y-1.5 rounded-xl bg-white/[0.03] p-3">
								<p className="font-medium text-zinc-300">
									{t("marketplace.install.permissions", {
										count: item.permissions.length,
									})}
								</p>
								<div className="flex flex-wrap gap-1.5">
									{item.permissions.map((perm) => (
										<span
											key={perm}
											className="rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] text-zinc-300"
										>
											{perm}
										</span>
									))}
								</div>
							</div>
						)}
						{Boolean(
							item.allow?.domains?.length ||
								item.allow?.readPaths?.length ||
								item.allow?.writePaths?.length,
						) && (
							<div className="space-y-1 rounded-xl bg-white/[0.03] p-3">
								<p className="font-medium text-zinc-300">
									{t("marketplace.install.allowlist")}
								</p>
								{Boolean(item.allow?.domains?.length) && (
									<p className="break-all text-zinc-400">
										{t("marketplace.install.domains")}{" "}
										<span className="font-mono text-zinc-200">
											{item.allow.domains.join(", ")}
										</span>
									</p>
								)}
								{Boolean(item.allow?.readPaths?.length) && (
									<p className="break-all text-zinc-400">
										{t("marketplace.install.readPaths")}{" "}
										<span className="font-mono text-zinc-200">
											{item.allow.readPaths.join(", ")}
										</span>
									</p>
								)}
								{Boolean(item.allow?.writePaths?.length) && (
									<p className="break-all text-zinc-400">
										{t("marketplace.install.writePaths")}{" "}
										<span className="font-mono text-zinc-200">
											{item.allow.writePaths.join(", ")}
										</span>
									</p>
								)}
							</div>
						)}
						{item.unsafeFlags?.length > 0 && (
							<div className="flex items-start gap-2 rounded-xl bg-amber-500/10 p-3 text-amber-200">
								<ShieldAlert className="mt-0.5 size-4 shrink-0" />
								<div className="min-w-0">
									<p className="font-medium">
										{t("marketplace.install.unsafeFlags")}
									</p>
									<p className="break-all font-mono text-[11px]">
										{item.unsafeFlags.join(", ")}
									</p>
								</div>
							</div>
						)}
						<div className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.03] px-3 py-2.5">
							<span className="font-medium text-zinc-200">
								{t("marketplace.autoUpdate")}
							</span>
							<Switch checked={autoUpdate} onCheckedChange={setAutoUpdate} />
						</div>
					</div>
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
							disabled={installing}
							onClick={() => onConfirm(item, autoUpdate)}
							className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-300 px-3.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-50"
						>
							{installing && <Loader2 className="size-3.5 animate-spin" />}
							{installing
								? t("marketplace.install.installing")
								: t("marketplace.install.action")}
						</button>
					</div>
				</DialogContent>
			)}
		</Dialog>
	);
}

interface UpdateDiffModalProps {
	preview: UpdatePreviewResult | null;
	applying: boolean;
	onClose: () => void;
	onApply: (preview: UpdatePreviewResult, acceptPermissions: boolean) => void;
}

export function UpdateDiffModal({
	preview,
	applying,
	onClose,
	onApply,
}: UpdateDiffModalProps) {
	const { t } = useI18n();
	const [accepted, setAccepted] = useState(false);
	const [showDiff, setShowDiff] = useState(false);

	useEffect(() => {
		setAccepted(false);
		setShowDiff(false);
	}, [preview?.id, preview?.nextVersion]);

	const securityChanged = Boolean(
		preview &&
			(preview.permissionsChanged ||
				preview.allowChanged ||
				preview.unsafeFlagsChanged),
	);

	const diffStats = useMemo(() => {
		if (!preview?.diff) return { lines: [] as string[], added: 0, removed: 0 };
		const lines = preview.diff.split("\n");
		let added = 0;
		let removed = 0;
		for (const line of lines) {
			if (line.startsWith("+") && !line.startsWith("+++")) added += 1;
			else if (line.startsWith("-") && !line.startsWith("---")) removed += 1;
		}
		return { lines, added, removed };
	}, [preview?.diff]);

	return (
		<Dialog
			open={Boolean(preview)}
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
		>
			{preview && (
				<DialogContent className="w-[95vw] max-w-xl overflow-hidden border-0 bg-zinc-950 text-zinc-100 shadow-2xl">
					<DialogHeader>
						<div className="flex min-w-0 items-center gap-2 pr-7">
							<DialogTitle className="truncate text-base font-semibold text-zinc-100">
								{preview.id}
							</DialogTitle>
							<span className="shrink-0 rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] text-zinc-300">
								v{preview.currentVersion} → v{preview.nextVersion}
							</span>
						</div>
					</DialogHeader>

					<div className="min-w-0 space-y-3 text-xs">
						{securityChanged ? (
							<div className="space-y-2 rounded-xl bg-amber-500/10 p-3 text-amber-200">
								<div className="flex items-center gap-2 font-medium">
									<ShieldAlert className="size-4 shrink-0" />
									<span>{t("marketplace.update.permissionsChanged")}</span>
								</div>
								{preview.permissionsChanged && (
									<p className="break-all font-mono text-[11px] text-amber-100/90">
										{t("marketplace.update.permissionsLine", {
											list:
												preview.newPermissions.join(", ") ||
												t("marketplace.noneFeminine"),
										})}
									</p>
								)}
								{preview.allowChanged && (
									<p className="break-all font-mono text-[11px] text-amber-100/90">
										{t("marketplace.update.domainsLine", {
											list:
												preview.newAllow.domains.join(", ") ||
												t("marketplace.noneMasculine"),
										})}
									</p>
								)}
								{preview.unsafeFlagsChanged && (
									<p className="break-all font-mono text-[11px] text-amber-100/90">
										{t("marketplace.update.flagsLine", {
											list:
												preview.newUnsafeFlags.join(", ") ||
												t("marketplace.noneFeminine"),
										})}
									</p>
								)}
								<label className="flex cursor-pointer items-center gap-2 pt-1 text-zinc-100">
									<input
										type="checkbox"
										checked={accepted}
										onChange={(e) => setAccepted(e.target.checked)}
										className="accent-zinc-100"
									/>
									<span>{t("marketplace.update.acceptPermissions")}</span>
								</label>
							</div>
						) : (
							<div className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.03] px-3.5 py-2.5">
								<div className="flex items-center gap-2 text-zinc-300">
									<ShieldCheck className="size-4 shrink-0 text-zinc-400" />
									<span>{t("marketplace.update.permissionsUnchanged")}</span>
								</div>
								<div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
									{diffStats.added > 0 && (
										<span className="text-zinc-200">+{diffStats.added}</span>
									)}
									{diffStats.removed > 0 && (
										<span className="text-zinc-500">-{diffStats.removed}</span>
									)}
									{diffStats.added === 0 && diffStats.removed === 0 && (
										<span className="text-zinc-500">
											{t("marketplace.update.noCodeChanges")}
										</span>
									)}
								</div>
							</div>
						)}

						{diffStats.lines.length > 0 &&
							(diffStats.added > 0 || diffStats.removed > 0) && (
								<div className="min-w-0 space-y-2">
									<button
										type="button"
										onClick={() => setShowDiff((open) => !open)}
										className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-100"
									>
										<span>
											{showDiff
												? t("marketplace.update.hideChanges")
												: t("marketplace.update.showChanges")}
										</span>
										<ChevronDown
											className={cn(
												"size-3.5 transition-transform duration-150",
												showDiff && "rotate-180",
											)}
										/>
									</button>

									{showDiff && (
										<div className="player-settings-scrollbar max-h-[38vh] w-full min-w-0 overflow-auto rounded-xl bg-white/[0.025] p-3 font-mono text-[11px] leading-relaxed">
											{diffStats.lines.map((line, idx) => (
												<div
													key={`${idx}-${line.slice(0, 12)}`}
													className={cn(
														"whitespace-pre-wrap break-all px-1.5 py-0.5 rounded-sm",
														line.startsWith("+") && !line.startsWith("+++")
															? "bg-emerald-500/10 text-emerald-300"
															: line.startsWith("-") && !line.startsWith("---")
																? "bg-red-500/10 text-red-400"
																: line.startsWith("@@")
																	? "text-zinc-500"
																	: "text-zinc-400",
													)}
												>
													{line || " "}
												</div>
											))}
										</div>
									)}
								</div>
							)}
					</div>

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
							disabled={applying || (securityChanged && !accepted)}
							onClick={() => onApply(preview, accepted)}
							className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-300 px-3.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-40"
						>
							{applying && <Loader2 className="size-3.5 animate-spin" />}
							{applying
								? t("marketplace.update.updating")
								: t("marketplace.update.action")}
						</button>
					</div>
				</DialogContent>
			)}
		</Dialog>
	);
}

interface BackupPreviewModalProps {
	bundle: BackupBundle | null;
	preview: BackupRestoreResult | null;
	restoring: boolean;
	onClose: () => void;
	onConfirm: () => void;
}

export function BackupPreviewModal({
	bundle,
	preview,
	restoring,
	onClose,
	onConfirm,
}: BackupPreviewModalProps) {
	const { t } = useI18n();
	return (
		<Dialog
			open={Boolean(bundle && preview)}
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
		>
			{bundle && preview && (
				<DialogContent className="border-0 bg-zinc-950 text-zinc-100 shadow-2xl sm:max-w-md">
					<DialogHeader>
						<DialogTitle className="text-base font-semibold text-zinc-100">
							{t("marketplace.backup.restoreTitle")}
						</DialogTitle>
					</DialogHeader>
					<div className="space-y-1.5 rounded-xl bg-white/[0.03] p-3 text-xs text-zinc-300">
						<p>
							{t("marketplace.backup.reposCount", {
								count: preview.reposCount ?? bundle.repos.length,
							})}
						</p>
						<p>
							{t("marketplace.backup.extensionsCount", {
								count: preview.installedCount ?? bundle.installed.length,
							})}
						</p>
						<p>
							{t("marketplace.backup.settingsCount", {
								count:
									preview.settingsSourcesCount ??
									Object.keys(bundle.sourceSettings ?? {}).length,
							})}
						</p>
					</div>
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
							disabled={restoring}
							onClick={onConfirm}
							className="h-8 rounded-lg bg-zinc-300 px-3.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-50"
						>
							{restoring
								? t("marketplace.backup.restoring")
								: t("marketplace.backup.restoreAction")}
						</button>
					</div>
				</DialogContent>
			)}
		</Dialog>
	);
}
