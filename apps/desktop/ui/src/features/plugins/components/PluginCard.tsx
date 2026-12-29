import {
	ChevronDown,
	Code2,
	Database,
	FileText,
	Loader2,
	Play,
	RefreshCw,
	ShieldCheck,
	SlidersHorizontal,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
	useApprovePlugin,
	useDisablePlugin,
	useEnablePlugin,
	useRunPluginSchedule,
} from "@/hooks/usePlugins";
import { usePluginUiSlots } from "@/hooks/usePluginUiSlots";
import { type TranslationKey, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { PluginInfo, PluginScheduleStatus } from "@/server/plugins";
import { PluginHookList } from "./PluginHookList";
import { PluginLogModal } from "./PluginLogModal";
import { PluginPermissionList } from "./PluginPermissionList";
import { PluginSettingsModal } from "./PluginSettingsModal";
import { PluginStatusBadge } from "./PluginStatusBadge";
import { PluginStorageModal } from "./PluginStorageModal";
import { PluginTestHookModal } from "./PluginTestHookModal";

interface PluginCardProps {
	plugin?: PluginInfo;
	loading?: boolean;
	onEdit?: (plugin: PluginInfo) => void;
}

export function PluginCard({ plugin, onEdit }: PluginCardProps) {
	const { t, locale } = useI18n();
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [logsOpen, setLogsOpen] = useState(false);
	const [storageOpen, setStorageOpen] = useState(false);
	const [testHookOpen, setTestHookOpen] = useState(false);
	const [detailsExpanded, setDetailsExpanded] = useState(false);
	const enablePlugin = useEnablePlugin();
	const disablePlugin = useDisablePlugin();
	const approvePlugin = useApprovePlugin();
	const runSchedule = useRunPluginSchedule();
	const uiSlots = usePluginUiSlots(Boolean(plugin?.enabled));
	const toggling = enablePlugin.isPending || disablePlugin.isPending;

	if (!plugin) {
		return (
			<article className="flex min-h-24 flex-col gap-3 py-5" aria-busy="true">
				<header className="flex items-start justify-between gap-4">
					<div className="min-w-0 flex-1 space-y-2 text-sm">
						<Skeleton width="30%" />
						<Skeleton width="48%" />
					</div>
					<Skeleton width={40} height={22} borderRadius={999} />
				</header>
			</article>
		);
	}

	const settingsSchema =
		uiSlots.data?.settings?.find((item) => item.pluginId === plugin.id) ??
		null;

	const handleToggle = (next: boolean) => {
		if (next) {
			enablePlugin.mutate(plugin.id, {
				onSuccess: () =>
					toast.success(t("plugins.toast.enabled", { name: plugin.name })),
				onError: (err) =>
					toast.error(t("plugins.errorPrefix", { error: String(err) })),
			});
		} else {
			disablePlugin.mutate(plugin.id, {
				onSuccess: () =>
					toast.success(t("plugins.toast.disabled", { name: plugin.name })),
				onError: (err) =>
					toast.error(t("plugins.errorPrefix", { error: String(err) })),
			});
		}
	};

	const handleRunSchedule = (scheduleId: string) => {
		runSchedule.mutate(
			{ id: plugin.id, scheduleId },
			{
				onSuccess: (res) => {
					if (res.ok) {
						toast.success(t("plugins.toast.scheduleRun", { id: scheduleId }));
					} else {
						toast.error(
							t("plugins.errorPrefix", {
								error: res.error || t("plugins.toast.scheduleFailed"),
							}),
						);
					}
				},
				onError: (err) =>
					toast.error(t("plugins.errorPrefix", { error: String(err) })),
			},
		);
	};

	return (
		<>
			<article
				className={cn(
					"waluna-list-item flex min-w-0 flex-col gap-3 rounded-xl px-3 py-5 transition-colors duration-150 hover:bg-white/[0.025]",
					!plugin.enabled && "opacity-75 hover:opacity-100",
				)}
			>
				<header className="flex items-start justify-between gap-4">
					<div className="min-w-0 flex-1">
						<div className="flex flex-wrap items-baseline gap-2.5">
							<h2 className="truncate text-[15px] font-medium tracking-tight text-zinc-100">
								{plugin.name}
							</h2>
							<span className="font-mono text-[11px] text-zinc-500">
								v{plugin.version}
							</span>
							<PluginStatusBadge
								status={plugin.runtimeStatus}
								hasError={Boolean(plugin.lastError)}
							/>
						</div>
						{plugin.description && (
							<p className="mt-1.5 line-clamp-2 max-w-2xl text-[13px] leading-relaxed text-zinc-400">
								{plugin.description}
							</p>
						)}
					</div>
					<div className="flex shrink-0 items-center gap-2.5 pt-0.5">
						{onEdit && (
							<button
								type="button"
								onClick={() => onEdit(plugin)}
								aria-label={t("plugins.card.editAria", { name: plugin.name })}
								className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-white/[0.04] px-2.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.1] hover:text-white"
							>
								<Code2 className="size-3.5" />
								<span>{t("plugins.card.edit")}</span>
							</button>
						)}
						{toggling && (
							<Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-400" />
						)}
						<Switch
							checked={plugin.enabled}
							onCheckedChange={handleToggle}
							disabled={toggling}
							aria-label={
								plugin.enabled
									? t("plugins.card.disableAria")
									: t("plugins.card.enableAria")
							}
						/>
					</div>
				</header>

				{plugin.lastError && (
					<p className="break-all font-mono text-xs text-red-400/90">
						{plugin.lastError}
					</p>
				)}

				{plugin.schedules && plugin.schedules.length > 0 && (
					<section className="space-y-1.5">
						{plugin.schedules.map((schedule) => {
							const failed =
								Boolean(schedule.lastError) &&
								(schedule.lastErrorAt ?? 0) >= (schedule.lastSuccessAt ?? 0);
							const status = getScheduleStatus(schedule, failed);
							const pendingThisSchedule =
								runSchedule.isPending &&
								runSchedule.variables?.id === plugin.id &&
								runSchedule.variables?.scheduleId === schedule.id;
							const nextRun = formatScheduleTime(schedule.nextRunAt, locale);
							const lastSuccess = formatScheduleTime(
								schedule.lastSuccessAt,
								locale,
							);
							return (
								<div
									key={schedule.id}
									className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/[0.025] px-3.5 py-2.5 text-xs text-zinc-400"
								>
									<div className="min-w-0 space-y-1">
										<div className="flex flex-wrap items-baseline gap-2">
											<span className="font-medium text-zinc-200">
												{schedule.id}
											</span>
											<span className="font-mono text-[11px] text-zinc-500">
												{schedule.hook}
											</span>
											<span
												className={cn(
													"text-[11px] font-medium",
													status.className,
												)}
											>
												{t(status.labelKey)}
											</span>
										</div>
										<div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-500">
											<span>
												{t("plugins.schedule.every", {
													interval: formatScheduleInterval(
														schedule.intervalSeconds,
														t,
													),
												})}
											</span>
											{nextRun && (
												<span>
													· {t("plugins.schedule.next", { time: nextRun })}
												</span>
											)}
											<span>
												·{" "}
												{lastSuccess
													? t("plugins.schedule.lastOk", { time: lastSuccess })
													: t("plugins.schedule.neverRun")}
											</span>
											<span>
												·{" "}
												{schedule.runCount > 0
													? t("plugins.schedule.runStats", {
															success: schedule.successCount,
															total: schedule.runCount,
														})
													: t("plugins.schedule.zeroRuns")}
											</span>
										</div>
										{failed && schedule.lastError && (
											<div className="line-clamp-2 break-all font-mono text-[11px] text-red-400/80">
												{schedule.lastError}
											</div>
										)}
									</div>
									<Button
										size="xs"
										variant="ghost"
										className="h-7 w-fit gap-1.5 rounded-md px-2.5 text-[11px] text-zinc-300 hover:bg-white/[0.06] hover:text-zinc-100"
										onClick={() => handleRunSchedule(schedule.id)}
										disabled={
											!plugin.enabled || schedule.running || pendingThisSchedule
										}
									>
										{pendingThisSchedule ? (
											<Loader2 className="h-3 w-3 animate-spin" />
										) : (
											<RefreshCw className="h-3 w-3" />
										)}
										{t("plugins.schedule.runNow")}
									</Button>
								</div>
							);
						})}
					</section>
				)}

				<div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
					<button
						type="button"
						onClick={() => setDetailsExpanded((open) => !open)}
						aria-expanded={detailsExpanded}
						className="inline-flex items-center gap-1.5 text-left text-xs text-zinc-400 transition hover:text-zinc-200"
					>
						<span>
							{detailsExpanded
								? t("plugins.card.hideDetails")
								: t("plugins.card.showDetails")}
						</span>
						<ChevronDown
							className={cn(
								"size-3.5 transition-transform duration-200",
								detailsExpanded && "rotate-180",
							)}
						/>
					</button>

					<div className="flex flex-wrap items-center gap-1">
						{plugin.runtimeStatus === "pending_approval" && (
							<Button
								size="sm"
								variant="ghost"
								className="h-7 gap-1.5 rounded-md bg-amber-500/10 px-2.5 text-xs text-amber-300 hover:bg-amber-500/20 hover:text-amber-200"
								disabled={approvePlugin.isPending}
								onClick={() =>
									approvePlugin.mutate(plugin.id, {
										onSuccess: () =>
											toast.success(
												t("plugins.toast.approved", { name: plugin.name }),
											),
										onError: (err) =>
											toast.error(
												t("plugins.errorPrefix", { error: String(err) }),
											),
									})
								}
							>
								<ShieldCheck className="h-3.5 w-3.5" />
								{t("plugins.card.approvePermissions")}
							</Button>
						)}
						{settingsSchema && (
							<Button
								size="sm"
								variant="ghost"
								className="h-7 gap-1.5 rounded-md px-2.5 text-xs text-zinc-200 hover:bg-white/[0.08] hover:text-white"
								onClick={() => setSettingsOpen(true)}
							>
								<SlidersHorizontal className="h-3.5 w-3.5" />
								{t("plugins.card.configure")}
							</Button>
						)}
						{(plugin.hasLogs || plugin.lastError) && (
							<Button
								size="sm"
								variant="ghost"
								className="h-7 gap-1.5 rounded-md px-2.5 text-xs text-red-400 hover:bg-red-500/10 hover:text-red-300"
								onClick={() => setLogsOpen(true)}
							>
								<FileText className="h-3.5 w-3.5" />
								{t("plugins.card.errorsLogs")}
							</Button>
						)}
						<Button
							size="sm"
							variant="ghost"
							className="h-7 gap-1.5 rounded-md px-2.5 text-xs text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
							onClick={() => setStorageOpen(true)}
						>
							<Database className="h-3.5 w-3.5" />
							{t("plugins.card.storage")}
						</Button>
						<Button
							size="sm"
							variant="ghost"
							className="h-7 gap-1.5 rounded-md px-2.5 text-xs text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
							onClick={() => setTestHookOpen(true)}
							disabled={!plugin.enabled || plugin.hooks.length === 0}
						>
							<Play className="h-3.5 w-3.5" />
							{t("plugins.card.testHook")}
						</Button>
					</div>
				</div>

				{detailsExpanded && (
					<div className="space-y-3 pt-2">
						<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
							<span className="font-mono">{plugin.id}</span>
							{plugin.author && <span>· {plugin.author}</span>}
						</div>
						<div className="grid gap-4 lg:grid-cols-2">
							<section>
								<div className="mb-1.5 text-[11px] font-medium text-zinc-500">
									{t("plugins.card.permissionsCount", {
										count: plugin.permissions.length,
									})}
								</div>
								<PluginPermissionList permissions={plugin.permissions} />
							</section>
							<section>
								<div className="mb-1.5 text-[11px] font-medium text-zinc-500">
									{t("plugins.card.hooksCount", { count: plugin.hooks.length })}
								</div>
								<PluginHookList hooks={plugin.hooks} />
							</section>
						</div>
					</div>
				)}
			</article>

			{settingsOpen && (
				<PluginSettingsModal
					pluginId={plugin.id}
					pluginName={plugin.name}
					fallbackSchema={settingsSchema}
					open={settingsOpen}
					onOpenChange={setSettingsOpen}
				/>
			)}
			{logsOpen && (
				<PluginLogModal
					pluginId={plugin.id}
					open={logsOpen}
					onOpenChange={setLogsOpen}
				/>
			)}
			{storageOpen && (
				<PluginStorageModal
					pluginId={plugin.id}
					open={storageOpen}
					onOpenChange={setStorageOpen}
				/>
			)}
			{testHookOpen && (
				<PluginTestHookModal
					plugin={plugin}
					open={testHookOpen}
					onOpenChange={setTestHookOpen}
				/>
			)}
		</>
	);
}

function formatScheduleTime(ts: number | null | undefined, locale: string) {
	if (!ts) return null;
	return new Intl.DateTimeFormat(locale, {
		dateStyle: "short",
		timeStyle: "short",
	}).format(new Date(ts * 1000));
}

function formatScheduleInterval(
	seconds: number,
	t: (key: TranslationKey, vars?: Record<string, string | number>) => string,
) {
	if (seconds % 2_592_000 === 0) {
		const count = seconds / 2_592_000;
		return t(
			count === 1 ? "plugins.interval.monthOne" : "plugins.interval.monthMany",
			{ count },
		);
	}
	if (seconds % 604_800 === 0) {
		const count = seconds / 604_800;
		return t(
			count === 1 ? "plugins.interval.weekOne" : "plugins.interval.weekMany",
			{ count },
		);
	}
	if (seconds % 86_400 === 0) {
		const count = seconds / 86_400;
		return t(
			count === 1 ? "plugins.interval.dayOne" : "plugins.interval.dayMany",
			{ count },
		);
	}
	if (seconds % 3_600 === 0) {
		const count = seconds / 3_600;
		return t(
			count === 1 ? "plugins.interval.hourOne" : "plugins.interval.hourMany",
			{ count },
		);
	}
	if (seconds % 60 === 0) {
		return t("plugins.interval.minutes", { count: seconds / 60 });
	}
	return t("plugins.interval.seconds", { count: seconds });
}

function getScheduleStatus(
	schedule: PluginScheduleStatus,
	failed: boolean,
): { labelKey: TranslationKey; className: string } {
	if (schedule.running) {
		return {
			labelKey: "plugins.schedule.statusRunning",
			className: "text-blue-400",
		};
	}
	if (failed) {
		return {
			labelKey: "plugins.schedule.statusFailed",
			className: "text-red-400",
		};
	}
	if (schedule.lastSuccessAt) {
		return {
			labelKey: "plugins.schedule.statusOk",
			className: "text-zinc-400",
		};
	}
	return {
		labelKey: "plugins.schedule.statusWaiting",
		className: "text-zinc-500",
	};
}
