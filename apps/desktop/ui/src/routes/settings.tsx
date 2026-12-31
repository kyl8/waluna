import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
	Calendar,
	Clock,
	Cpu,
	Database,
	FolderOpen,
	HardDrive,
	MemoryStick,
	Music,
	Palette,
	PanelTop,
	Play,
	RotateCcw,
	Shield,
	Sparkles,
	Thermometer,
	Trash2,
} from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ApiKeysSettings } from "@/components/settings/ApiKeysSettings";
import { FontSettings } from "@/components/settings/FontSettings";
import { LanguageSettings } from "@/components/settings/LanguageSettings";
import { MarketplaceSecuritySettings } from "@/components/settings/MarketplaceSecuritySettings";
import { TorrentProviderSettings } from "@/components/settings/TorrentProviderSettings";
import { UpdatesSettings } from "@/components/settings/UpdatesSettings";
import { useTheme } from "@/components/theme-provider";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SettingsRecordsTab } from "@/features/settings/components/SettingsRecordsTab";
import {
	type SettingsTabId,
	SettingsTabs,
} from "@/features/settings/components/SettingsTabs";
import {
	cacheInfoQueryOptions,
	prefetchSettingsData,
	settingsQueryKeys,
} from "@/hooks/usePreloadSettings";
import { ostCacheStatsQueryOptions, ostQueryKeys } from "@/hooks/useOst";
import { t as translate, useI18n } from "@/lib/i18n";
import {
	type AppearancePreferences,
	type AppearancePreferencesPatch,
	getAppearancePreferences,
	getSettings,
	loadSettings,
	type OstPlayerStyle,
	resetAppearancePreferences,
	resetTopBarPreferences,
	type ThemePreference,
	type TopBarPreferences,
	updateAppearancePreferences,
	updateSettings,
	type WalunaSettings,
	type WalunaSettingsPatch,
} from "@/lib/settings";
import { cn } from "@/lib/utils";
import { clearOstCacheFn } from "@/server/ost";
import {
	clearCacheFn,
	clearLocalDataFn,
	getCacheInfoFn,
	openStoragePathFn,
	resetWalunaSettingsFn,
	warmLibraryCacheFn,
} from "@/server/settings";

export const Route = createFileRoute("/settings")({ component: Settings });

export function Settings() {
	const { t } = useI18n();
	const [settings, setSettingsState] = useState<WalunaSettings>(() =>
		getSettings(),
	);
	const [appearance, setAppearance] = useState<AppearancePreferences>(() =>
		getAppearancePreferences(),
	);
	const [busy, setBusy] = useState<string | null>(null);
	const [confirm, setConfirm] = useState<ConfirmState | null>(null);
	const [activeTab, setActiveTab] = useState<SettingsTabId>("appearance");
	const { setTheme } = useTheme();
	const queryClient = useQueryClient();

	const cacheInfoQuery = useQuery(cacheInfoQueryOptions());
	const cacheInfo = cacheInfoQuery.data ?? null;
	const ostStatsQuery = useQuery(ostCacheStatsQueryOptions());
	const ostStats = ostStatsQuery.data ?? null;

	useEffect(() => {
		let mounted = true;
		prefetchSettingsData(queryClient);
		void loadSettings()
			.then((next) => {
				if (mounted) setSettingsState(next);
			})
			.catch(() => {
				if (mounted) {
					toast.error(t("settings.loadError"));
				}
			});
		return () => {
			mounted = false;
		};
	}, [queryClient]);

	useEffect(() => {
		const onAppearanceChanged = (event: Event) => {
			const detail = (event as CustomEvent<AppearancePreferences>).detail;
			if (detail) setAppearance(detail);
		};
		window.addEventListener("waluna-appearance-changed", onAppearanceChanged);
		return () =>
			window.removeEventListener(
				"waluna-appearance-changed",
				onAppearanceChanged,
			);
	}, []);

	async function patch(partial: WalunaSettingsPatch, message?: string) {
		setBusy("setting");
		try {
			const next = await updateSettings(partial);
			setSettingsState(next);
			if (message) toast.success(message);
		} catch (error) {
			toast.error(errorMessage(error));
		} finally {
			setBusy(null);
		}
	}

	function patchAppearance(partial: AppearancePreferencesPatch) {
		setAppearance(updateAppearancePreferences(partial));
	}

	function patchTopBar(partial: Partial<TopBarPreferences>) {
		patchAppearance({ topBar: partial });
	}

	function resetTopBarLayout() {
		patchAppearance({ topBar: resetTopBarPreferences() });
		toast.success(t("settings.topBar.resetToast"));
	}

	async function refreshCacheInfo() {
		const payload = await getCacheInfoFn();
		if (payload?.ok) {
			queryClient.setQueryData(settingsQueryKeys.cacheInfo, payload.data);
		} else {
			await queryClient.invalidateQueries({
				queryKey: settingsQueryKeys.cacheInfo,
			});
		}
	}

	async function runAction(
		key: string,
		action: () => Promise<unknown>,
		message: string,
	) {
		setBusy(key);
		try {
			await action();
			toast.success(message);
		} catch (error) {
			toast.error(errorMessage(error));
		} finally {
			setBusy(null);
		}
	}

	return (
		<div className="min-h-screen overflow-x-hidden text-zinc-100">
			<div className="waluna-page-gutter mx-auto flex w-full max-w-[1060px] flex-col gap-5 pb-24 pt-9">
				<header className="sources-reveal flex flex-col items-center">
					<h1 className="sr-only">{t("settings.title")}</h1>
					<img
						src="/brand/logo.svg"
						alt="Waluna"
						draggable={false}
						className="h-8 w-auto object-contain opacity-95"
					/>
				</header>

				<SettingsTabs activeTab={activeTab} onTabChange={setActiveTab} />

				<div
					key={activeTab}
					className="waluna-settings-panel grid min-w-0 grid-cols-1 gap-4"
				>
					{activeTab === "appearance" && (
						<div className="grid min-w-0 grid-cols-1 gap-4">
							<div className="grid min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-2">
								<UpdatesSettings />
								<SettingsSection
									icon={Palette}
									title={t("settings.appearance.title")}
									description={t("settings.appearance.description")}
								>
									<SelectRow
										label={t("settings.appearance.theme")}
										value={appearance.theme}
										onChange={(value) => {
											const theme = toThemePreference(value);
											setTheme(theme);
											setAppearance((current) => ({ ...current, theme }));
										}}
										options={[
											["system", t("settings.appearance.theme.system")],
											["dark", t("settings.appearance.theme.dark")],
											["light", t("settings.appearance.theme.light")],
										]}
									/>
									<SwitchRow
										label={t("settings.appearance.animations")}
										description={t("settings.appearance.animationsDesc")}
										checked={appearance.animations}
										onChange={(animations) => patchAppearance({ animations })}
									/>
									<SwitchRow
										label={t("settings.appearance.scrollbars")}
										description={t("settings.appearance.scrollbarsDesc")}
										checked={appearance.showScrollbars}
										onChange={(showScrollbars) =>
											patchAppearance({ showScrollbars })
										}
									/>
									<SelectRow
										label={t("settings.appearance.fontSize")}
										value={String(appearance.fontScale)}
										onChange={(fontScale) =>
											patchAppearance({ fontScale: Number(fontScale) })
										}
										options={[
											["0.95", "95%"],
											["1", "100%"],
											["1.05", "105%"],
											["1.1", "110%"],
										]}
									/>
								</SettingsSection>
							</div>

							<LanguageSettings />

							<SettingsSection
								icon={Sparkles}
								title={t("settings.cosmetics.title")}
								description={t("settings.cosmetics.description")}
							>
								<SwitchRow
									label={t("settings.cosmetics.masterLabel")}
									description={t("settings.cosmetics.masterDesc")}
									checked={settings.cosmetics.enableProfileCosmetics}
									disabled={busy === "setting"}
									onChange={(enableProfileCosmetics) => {
										patchAppearance({
											profileCustomizations: enableProfileCosmetics,
										});
										void patch({
											cosmetics: { enableProfileCosmetics },
										}).then(() => {
											void queryClient.invalidateQueries({
												queryKey: ["profiles"],
											});
											void queryClient.invalidateQueries({
												queryKey: ["cosmetic-packs"],
											});
										});
									}}
								/>
								{settings.cosmetics.enableProfileCosmetics && (
									<SwitchRow
										label={t("settings.cosmetics.hoverOnlyLabel")}
										description={t("settings.cosmetics.hoverOnlyDesc")}
										checked={settings.cosmetics.animateCosmeticsOnHoverOnly}
										disabled={busy === "setting"}
										onChange={(animateCosmeticsOnHoverOnly) =>
											void patch({
												cosmetics: { animateCosmeticsOnHoverOnly },
											})
										}
									/>
								)}
							</SettingsSection>

							<FontSettings
								value={appearance.fontFamily}
								onChange={(fontFamily) => patchAppearance({ fontFamily })}
							/>

							<SettingsSection
								icon={PanelTop}
								title={t("settings.topBar.title")}
								description={t("settings.topBar.description")}
								headerAction={
									<Button
										type="button"
										variant="ghost"
										size="sm"
										onClick={resetTopBarLayout}
										title={t("settings.topBar.resetTitle")}
										className="shrink-0 rounded-md bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-white"
									>
										<RotateCcw className="size-3.5" />
										{t("settings.topBar.reset")}
									</Button>
								}
							>
								<div className="space-y-4 py-4">
									<div className="flex items-center justify-between gap-5">
										<SettingText
											label={t("settings.topBar.notifications")}
											description={t("settings.topBar.notificationsDesc")}
										/>
										<Switch
											aria-label={t("settings.topBar.notificationsAria")}
											checked={appearance.topBar.notificationsEnabled}
											onCheckedChange={(notificationsEnabled) =>
												patchTopBar({ notificationsEnabled })
											}
										/>
									</div>
								</div>

								<div className="space-y-4 py-4">
									<div className="flex items-center justify-between gap-5">
										<SettingText
											label={t("settings.topBar.watchTogether")}
											description={t("settings.topBar.watchTogetherDesc")}
										/>
										<Switch
											aria-label={t("settings.topBar.watchTogetherAria")}
											checked={appearance.topBar.watchTogetherEnabled}
											onCheckedChange={(watchTogetherEnabled) =>
												patchTopBar({ watchTogetherEnabled })
											}
										/>
									</div>
								</div>

								<div className="space-y-4 py-4">
									<div className="flex items-center justify-between gap-5">
										<SettingText
											label={t("settings.topBar.server")}
											description={t("settings.topBar.serverDesc")}
										/>
										<Switch
											aria-label={t("settings.topBar.serverAria")}
											checked={appearance.topBar.serverEnabled}
											onCheckedChange={(serverEnabled) =>
												patchTopBar({ serverEnabled })
											}
										/>
									</div>
								</div>
								<div className="space-y-4 py-4">
									<div className="flex items-center justify-between gap-5">
										<SettingText
											label={t("settings.topBar.clock")}
											description={t("settings.topBar.clockDesc")}
										/>
										<Switch
											aria-label={t("settings.topBar.clockAria")}
											checked={appearance.topBar.clockEnabled}
											onCheckedChange={(clockEnabled) =>
												patchTopBar({ clockEnabled })
											}
										/>
									</div>

									<div className="grid gap-2.5 sm:grid-cols-2">
										<CompactToggleCard
											icon={Calendar}
											label={t("settings.topBar.showDate")}
											hint={t("settings.topBar.showDateHint")}
											checked={appearance.topBar.showDate}
											disabled={!appearance.topBar.clockEnabled}
											onChange={(showDate) => patchTopBar({ showDate })}
										/>
										<CompactToggleCard
											icon={Clock}
											label={t("settings.topBar.showTime")}
											hint={t("settings.topBar.showTimeHint")}
											checked={appearance.topBar.showTime}
											disabled={!appearance.topBar.clockEnabled}
											onChange={(showTime) => patchTopBar({ showTime })}
										/>
									</div>
								</div>

								<div className="space-y-4 py-4">
									<div className="flex items-center justify-between gap-5">
										<SettingText
											label={t("settings.topBar.metrics")}
											description={t("settings.topBar.metricsDesc")}
										/>
										<Switch
											aria-label={t("settings.topBar.metricsAria")}
											checked={appearance.topBar.metricsEnabled}
											onCheckedChange={(metricsEnabled) =>
												patchTopBar({ metricsEnabled })
											}
										/>
									</div>

									<div className="grid gap-2.5 sm:grid-cols-2">
										<CompactToggleCard
											icon={MemoryStick}
											label={t("settings.topBar.ram")}
											hint={t("settings.topBar.ramHint")}
											checked={appearance.topBar.showRam}
											disabled={!appearance.topBar.metricsEnabled}
											onChange={(showRam) => patchTopBar({ showRam })}
										/>
										<CompactToggleCard
											icon={Cpu}
											label={t("settings.topBar.cpu")}
											hint={t("settings.topBar.cpuHint")}
											checked={appearance.topBar.showCpu}
											disabled={!appearance.topBar.metricsEnabled}
											onChange={(showCpu) => patchTopBar({ showCpu })}
										/>
										<CompactToggleCard
											icon={Cpu}
											label={t("settings.topBar.cpuGhz")}
											hint={t("settings.topBar.cpuGhzHint")}
											checked={appearance.topBar.showCpuGhz}
											disabled={!appearance.topBar.metricsEnabled}
											onChange={(showCpuGhz) => patchTopBar({ showCpuGhz })}
										/>
										<CompactToggleCard
											icon={Thermometer}
											label={t("settings.topBar.temp")}
											hint={t("settings.topBar.tempHint")}
											checked={appearance.topBar.showTemperature}
											disabled={!appearance.topBar.metricsEnabled}
											onChange={(showTemperature) =>
												patchTopBar({ showTemperature })
											}
										/>
									</div>
								</div>
							</SettingsSection>
						</div>
					)}

					{activeTab === "content" && (
						<SettingsSection
							icon={Shield}
							title={t("settings.content.title")}
							description={t("settings.content.description")}
						>
							<SwitchRow
								label={t("settings.content.hideAdult")}
								description={t("settings.content.hideAdultDesc")}
								checked={settings.content.hideAdultContent}
								disabled={busy === "setting"}
								onChange={(hideAdultContent) =>
									void patch({ content: { hideAdultContent } })
								}
							/>
							<SwitchRow
								label={t("settings.content.enableStreaming")}
								description={t("settings.content.enableStreamingDesc")}
								checked={settings.content.enableStreaming}
								disabled={busy === "setting"}
								onChange={(enableStreaming) =>
									void patch({ content: { enableStreaming } })
								}
							/>
							<SelectRow
								label={t("settings.content.preferredAudio")}
								description={t("settings.content.preferredAudioDesc")}
								value={settings.content.preferredAudio}
								disabled={busy === "setting"}
								onChange={(preferredAudio) =>
									void patch({
										content: {
											preferredAudio: toPreferredAudio(preferredAudio),
										},
									})
								}
								options={[
									["sub", t("settings.content.audio.sub")],
									["dub", t("settings.content.audio.dub")],
									["auto", t("settings.content.audio.auto")],
								]}
							/>
						</SettingsSection>
					)}

					{activeTab === "playback" && (
						<SettingsSection
							icon={Play}
							title={t("settings.playback.title")}
							description={t("settings.playback.description")}
						>
							<SwitchRow
								label={t("settings.playback.autoplay")}
								checked={settings.playback.autoplay}
								disabled={busy === "setting"}
								onChange={(autoplay) => void patch({ playback: { autoplay } })}
							/>
							<SwitchRow
								label={t("settings.playback.trailerPreviews")}
								checked={settings.playback.trailerPreviews}
								disabled={busy === "setting"}
								onChange={(trailerPreviews) =>
									void patch({ playback: { trailerPreviews } })
								}
							/>
							<SwitchRow
								label={t("settings.playback.exponentialVolume")}
								description={t("settings.playback.exponentialVolumeDesc")}
								checked={settings.playback.exponentialVolume}
								disabled={busy === "setting"}
								onChange={(exponentialVolume) =>
									void patch({ playback: { exponentialVolume } })
								}
							/>
							<SwitchRow
								label={t("settings.playback.autoplayNext")}
								checked={settings.playback.autoplayNext}
								disabled={busy === "setting"}
								onChange={(autoplayNext) =>
									void patch({ playback: { autoplayNext } })
								}
							/>
							{settings.playback.autoplayNext && (
								<SelectRow
									label={t("settings.playback.autoplayCountdown")}
									value={String(settings.playback.autoplayCountdownSec)}
									disabled={busy === "setting"}
									onChange={(value) =>
										void patch({
											playback: {
												autoplayCountdownSec: Number(value) || 0,
											},
										})
									}
									options={[
										["0", t("settings.playback.countdown.0")],
										["3", t("settings.playback.countdown.3")],
										["5", t("settings.playback.countdown.5")],
										["10", t("settings.playback.countdown.10")],
									]}
								/>
							)}
							<SwitchRow
								label={t("settings.playback.skipFillers")}
								checked={settings.playback.skipFillers}
								disabled={busy === "setting"}
								onChange={(skipFillers) =>
									void patch({ playback: { skipFillers } })
								}
							/>
							<SwitchRow
								label={t("settings.playback.miniplayer")}
								description={t("settings.playback.miniplayerDesc")}
								checked={settings.playback.miniplayerEnabled}
								disabled={busy === "setting"}
								onChange={(miniplayerEnabled) =>
									void patch({ playback: { miniplayerEnabled } })
								}
							/>
							{settings.playback.miniplayerEnabled && (
								<SwitchRow
									label={t("settings.playback.backToMiniplayer")}
									checked={settings.playback.backToMiniplayer}
									disabled={busy === "setting"}
									onChange={(backToMiniplayer) =>
										void patch({ playback: { backToMiniplayer } })
									}
								/>
							)}
							<SelectRow
								label={t("settings.playback.onWindowBlur")}
								value={settings.playback.onWindowBlurAction}
								disabled={busy === "setting"}
								onChange={(value) =>
									void patch({
										playback: {
											onWindowBlurAction: value as "none" | "pause" | "pip",
										},
									})
								}
								options={[
									["pip", t("settings.playback.blur.pip")],
									["pause", t("settings.playback.blur.pause")],
									["none", t("settings.playback.blur.none")],
								]}
							/>
							{settings.playback.onWindowBlurAction === "pause" && (
								<SwitchRow
									label={t("settings.playback.autoResume")}
									checked={settings.playback.autoResumeOnFocus}
									disabled={busy === "setting"}
									onChange={(autoResumeOnFocus) =>
										void patch({ playback: { autoResumeOnFocus } })
									}
								/>
							)}
							<SwitchRow
								label={t("settings.playback.quickSkip85")}
								description={t("settings.playback.quickSkip85Desc")}
								checked={settings.playback.quickSkip85sEnabled}
								disabled={busy === "setting"}
								onChange={(quickSkip85sEnabled) =>
									void patch({ playback: { quickSkip85sEnabled } })
								}
							/>
							<SwitchRow
								label={t("settings.playback.wheelVolume")}
								checked={settings.playback.wheelVolumeEnabled}
								disabled={busy === "setting"}
								onChange={(wheelVolumeEnabled) =>
									void patch({ playback: { wheelVolumeEnabled } })
								}
							/>
							<SwitchRow
								label={t("settings.playback.doubleClickFullscreen")}
								checked={settings.playback.doubleClickFullscreenEnabled}
								disabled={busy === "setting"}
								onChange={(doubleClickFullscreenEnabled) =>
									void patch({ playback: { doubleClickFullscreenEnabled } })
								}
							/>
							<SwitchRow
								label={t("settings.playback.rememberTrackLanguages")}
								description={t("settings.playback.rememberTrackLanguagesDesc")}
								checked={settings.playback.rememberTrackLanguages}
								disabled={busy === "setting"}
								onChange={(rememberTrackLanguages) =>
									void patch({ playback: { rememberTrackLanguages } })
								}
							/>
							<SwitchRow
								label={t("settings.playback.subtitleDelay")}
								description={t("settings.playback.subtitleDelayDesc")}
								checked={settings.playback.subtitleDelayEnabled}
								disabled={busy === "setting"}
								onChange={(subtitleDelayEnabled) =>
									void patch({ playback: { subtitleDelayEnabled } })
								}
							/>
							<SwitchRow
								label={t("settings.playback.screenShareMode")}
								description={t("settings.playback.screenShareModeDesc")}
								checked={settings.playback.screenShareMode}
								disabled={busy === "setting"}
								onChange={(screenShareMode) =>
									void patch({ playback: { screenShareMode } })
								}
							/>
						</SettingsSection>
					)}

					{activeTab === "storage" && (
						<div className="grid min-w-0 grid-cols-1 gap-4">
						<SettingsSection
							icon={HardDrive}
							title={t("settings.storage.title")}
							description={t("settings.storage.description")}
						>
							<PathRow
								label={t("settings.storage.cachePath")}
								value={cacheInfo?.baseDir || t("common.loading")}
								openLabel={t("common.open")}
								onOpen={() =>
									void runAction(
										"open-cache",
										() => openStoragePathFn({ data: { kind: "cache" } }),
										t("settings.storage.cacheOpened"),
									)
								}
							/>
							<PathRow
								label={t("settings.storage.dataPath")}
								value={cacheInfo?.dataDir || t("common.loading")}
								openLabel={t("common.open")}
								onOpen={() =>
									void runAction(
										"open-data",
										() => openStoragePathFn({ data: { kind: "data" } }),
										t("settings.storage.dataOpened"),
									)
								}
							/>

							{cacheInfo?.providers && (
								<div className="rounded-xl bg-white/[0.025] px-4 py-3.5 space-y-2.5">
									<div className="flex items-center justify-between">
										<span className="text-xs font-medium text-zinc-200">
											{t("settings.storage.providersTitle")}
										</span>
										<span className="text-[11px] text-zinc-500">
											{t("settings.storage.providersSubtitle")}
										</span>
									</div>
									<div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
										{(
											[
												["anilist", "AniList"],
												["tmdb", "TMDB"],
												["fanart", "Fanart.tv"],
											] as const
										).map(([key, label]) => {
											const snap = cacheInfo.providers?.[key];
											const state = snap?.state ?? "ok";
											const dotClass =
												state === "open"
													? "bg-red-400"
													: state === "degraded"
														? "bg-amber-400"
														: "bg-emerald-400";
											const labelText =
												state === "open"
													? t("settings.storage.providerPaused", {
															sec: snap?.retryInSec ?? 0,
														})
													: state === "degraded"
														? t("settings.storage.providerDegraded")
														: t("settings.storage.providerOnline");
											return (
												<div
													key={key}
													className="flex items-center justify-between rounded-lg bg-black/30 px-3 py-2 text-xs"
												>
													<span className="flex items-center gap-2 font-medium text-zinc-200">
														<span
															className={cn(
																"size-1.5 rounded-full",
																dotClass,
															)}
														/>
														{label}
													</span>
													<span className="tabular-nums text-[11px] text-zinc-400">
														{labelText}
													</span>
												</div>
											);
										})}
									</div>
								</div>
							)}

							<div className="rounded-xl bg-white/[0.025] px-4 py-3.5 space-y-2">
								<div className="flex items-center justify-between text-xs">
									<span className="font-medium text-zinc-200">
										{t("settings.storage.usageTitle")}
									</span>
									<span className="tabular-nums text-[11px] text-zinc-500">
										{t("settings.storage.tempLimit", {
											mb: cacheInfo?.maxImageCacheMb ?? 500,
										})}
									</span>
								</div>
								<div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
									<div className="rounded-lg bg-black/30 px-3 py-2.5">
										<p className="text-[11px] text-zinc-500">
											{t("settings.storage.pinnedTitle")}
										</p>
										<p className="mt-0.5 text-sm font-semibold tabular-nums text-zinc-100">
											{formatBytes(cacheInfo?.pinned?.totalBytes || 0)}
										</p>
										<p className="mt-0.5 text-[11px] tabular-nums text-zinc-500">
											{t("settings.storage.counts", {
												meta: cacheInfo?.pinned?.metadataCount ?? 0,
												images: cacheInfo?.pinned?.imageCount ?? 0,
											})}
										</p>
									</div>
									<div className="rounded-lg bg-black/30 px-3 py-2.5">
										<p className="text-[11px] text-zinc-500">
											{t("settings.storage.tempTitle")}
										</p>
										<p className="mt-0.5 text-sm font-semibold tabular-nums text-zinc-100">
											{formatBytes(
												cacheInfo?.temporary?.totalBytes ??
													cacheInfo?.totalSizeBytes ??
													0,
											)}
										</p>
										<p className="mt-0.5 text-[11px] tabular-nums text-zinc-500">
											{t("settings.storage.counts", {
												meta: cacheInfo?.temporary?.metadataCount ?? 0,
												images: cacheInfo?.temporary?.imageCount ?? 0,
											})}
										</p>
									</div>
								</div>
							</div>

							<ActionRow
								label={t("settings.storage.warmLabel")}
								description={
									cacheInfo?.warmup?.running
										? t("settings.storage.warmRunning", {
												completed: cacheInfo.warmup.completed,
												total: cacheInfo.warmup.total,
												title: cacheInfo.warmup.currentTitle
													? ` (${cacheInfo.warmup.currentTitle})`
													: "",
											})
										: cacheInfo?.warmup?.pausedByCircuitBreaker
											? t("settings.storage.warmPaused")
											: t("settings.storage.warmDesc")
								}
								actionLabel={
									cacheInfo?.warmup?.running
										? t("settings.storage.warmActionRunning")
										: t("settings.storage.warmLabel")
								}
								disabled={
									busy === "warm-cache" || Boolean(cacheInfo?.warmup?.running)
								}
								onClick={() =>
									void runAction(
										"warm-cache",
										async () => {
											await warmLibraryCacheFn();
											await refreshCacheInfo();
										},
										t("settings.storage.warmStarted"),
									)
								}
							/>

							<ActionRow
								label={t("settings.storage.clearTempLabel")}
								description={t("settings.storage.clearTempDesc", {
									size: formatBytes(
										cacheInfo?.temporary?.totalBytes ??
											cacheInfo?.totalSizeBytes ??
											0,
									),
								})}
								actionLabel={t("settings.storage.clearTempLabel")}
								disabled={busy === "clear-cache"}
								onClick={() =>
									setConfirm({
										title: t("settings.storage.clearTempLabel"),
										description: t("settings.storage.clearTempConfirm"),
										action: async () => {
											await runAction(
												"clear-cache",
												() => clearCacheFn(),
												t("settings.storage.clearTempDone"),
											);
											await refreshCacheInfo();
										},
									})
								}
							/>
							<ActionRow
								label={t("settings.storage.locationLabel")}
								description={t("settings.storage.locationDesc")}
								actionLabel={t("settings.storage.locationAction")}
								onClick={() =>
									void runAction(
										"storage-setup",
										async () => {
											await invokeTauri("waluna_clear_storage_preference");
											await invokeTauri("waluna_relaunch");
										},
										t("settings.storage.locationToast"),
									)
								}
							/>
						</SettingsSection>

						<SettingsSection
							icon={Music}
							title={t("settings.ost.title")}
							description={t("settings.ost.description")}
						>
							<SwitchRow
								label={t("settings.ost.enableLabel")}
								description={t("settings.ost.enableDesc")}
								checked={settings.ost.enableOstPlayer}
								disabled={busy === "setting"}
								onChange={(enableOstPlayer) =>
									void patch({ ost: { enableOstPlayer } }).then(() => {
										void queryClient.invalidateQueries({
											queryKey: ["ost"],
										});
									})
								}
							/>
							{settings.ost.enableOstPlayer && (
								<>
									<SelectRow
										label={t("settings.ost.playerStyleLabel")}
										description={t("settings.ost.playerStyleDesc")}
										value={appearance.ostPlayerStyle}
										onChange={(value) =>
											patchAppearance({
												ostPlayerStyle: value as OstPlayerStyle,
											})
										}
										options={[
											["thin", t("settings.ost.style.thin")],
											["compact", t("settings.ost.style.compact")],
											["card", t("settings.ost.style.card")],
											["bar", t("settings.ost.style.bar")],
										]}
									/>
									<SelectRow
										label={t("settings.ost.cacheLimitLabel")}
										description={t("settings.ost.cacheLimitDesc")}
										value={String(settings.ost.ostCacheMaxMb)}
										disabled={busy === "setting"}
										onChange={(value) =>
											void patch({
												ost: { ostCacheMaxMb: Number(value) || 0 },
											}).then(() => {
												void queryClient.invalidateQueries({
													queryKey: ostQueryKeys.cacheStats,
												});
											})
										}
										options={[
											["0", t("settings.ost.limitStreamOnly")],
											["250", "250 MB"],
											["500", "500 MB"],
											["1024", "1 GB"],
											["2048", "2 GB"],
										]}
									/>
								</>
							)}
							<ActionRow
								label={t("settings.ost.clearCacheLabel")}
								description={t("settings.ost.clearCacheDesc", {
									size: formatBytes(ostStats?.totalBytes ?? 0),
									count: ostStats?.trackCount ?? 0,
								})}
								actionLabel={t("settings.ost.clearCacheAction")}
								disabled={busy === "clear-ost-cache"}
								onClick={() =>
									void runAction(
										"clear-ost-cache",
										async () => {
											await clearOstCacheFn();
											await queryClient.invalidateQueries({
												queryKey: ["ost"],
											});
										},
										t("settings.ost.clearCacheDone"),
									)
								}
							/>
						</SettingsSection>
						</div>
					)}

					{activeTab === "integrations" && (
						<div className="grid min-w-0 grid-cols-1 gap-5">
							<MarketplaceSecuritySettings />
							<TorrentProviderSettings />
							<ApiKeysSettings />
						</div>
					)}

					{activeTab === "data" && (
						<SettingsSection
							icon={Database}
							title={t("settings.data.title")}
							description={t("settings.data.description")}
						>
							{(
								[
									[
										"history",
										t("settings.data.history"),
										t("settings.data.historyDesc"),
									],
									[
										"favorites",
										t("settings.data.favorites"),
										t("settings.data.favoritesDesc"),
									],
									[
										"library",
										t("settings.data.library"),
										t("settings.data.libraryDesc"),
									],
								] as const
							).map(([kind, label, description]) => (
								<ActionRow
									key={kind}
									label={label}
									description={description}
									actionLabel={t("common.clear")}
									danger
									onClick={() =>
										setConfirm({
											title: t("settings.data.clearTitle", {
												label: label.toLowerCase(),
											}),
											description,
											phrase: kind === "library" ? "LIMPAR" : undefined,
											action: () =>
												runAction(
													`clear-${kind}`,
													async () => {
														const result = await clearLocalDataFn({
															data: { kind },
														});
														await queryClient.cancelQueries({
															queryKey: ["library"],
														});
														queryClient.removeQueries({
															queryKey: ["library"],
														});
														return result;
													},
													t("settings.data.cleared", { label }),
												),
										})
									}
								/>
							))}
							<ActionRow
								label={t("settings.data.resetLabel")}
								description={t("settings.data.resetDesc")}
								actionLabel={t("common.reset")}
								danger
								onClick={() =>
									setConfirm({
										title: t("settings.data.resetLabel"),
										description: t("settings.data.resetConfirm"),
										phrase: "RESET",
										action: () =>
											runAction(
												"reset-settings",
												async () => {
													await resetWalunaSettingsFn();
													setSettingsState(await loadSettings());
													const defaults = resetAppearancePreferences();
													setAppearance(defaults);
													setTheme(defaults.theme);
												},
												t("settings.data.resetDone"),
											),
									})
								}
							/>
						</SettingsSection>
					)}

					{activeTab === "records" && <SettingsRecordsTab />}
				</div>
			</div>

			<ConfirmDialog
				confirm={confirm}
				onOpenChange={(open) => !open && setConfirm(null)}
			/>
		</div>
	);
}

function SettingsSection({
	icon: Icon,
	title,
	description,
	headerAction,
	children,
}: {
	icon: ComponentType<{ className?: string }>;
	title: string;
	description: string;
	headerAction?: ReactNode;
	children: ReactNode;
}) {
	return (
		<section className="group/section waluna-settings-section overflow-hidden rounded-2xl bg-white/[0.025]">
			<div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.05] px-5 py-4">
				<div className="flex items-center gap-3">
					<div className="flex size-8 items-center justify-center rounded-lg bg-white/[0.05] text-zinc-300 transition-transform duration-200 ease-out group-hover/section:scale-105">
						<Icon className="size-4" />
					</div>
					<div>
						<h2 className="text-sm font-semibold leading-tight text-zinc-100">
							{title}
						</h2>
						<p className="mt-0.5 text-xs text-zinc-500">{description}</p>
					</div>
				</div>
				{headerAction}
			</div>
			<div className="divide-y divide-white/[0.05] px-5">{children}</div>
		</section>
	);
}

function CompactToggleCard({
	icon: Icon,
	label,
	hint,
	checked,
	disabled,
	onChange,
}: {
	icon: ComponentType<{ className?: string }>;
	label: string;
	hint: string;
	checked: boolean;
	disabled?: boolean;
	onChange: (value: boolean) => void;
}) {
	return (
		<div
			className={cn(
				"flex items-center justify-between gap-3 rounded-xl bg-white/[0.03] px-3.5 py-2.5 transition-opacity",
				disabled && "opacity-45",
			)}
		>
			<div className="flex min-w-0 items-center gap-2.5">
				<Icon className="size-4 shrink-0 text-zinc-400" />
				<div className="min-w-0">
					<p className="truncate text-xs font-medium text-zinc-200">{label}</p>
					<p className="truncate text-[11px] text-zinc-500">{hint}</p>
				</div>
			</div>
			<Switch
				aria-label={label}
				checked={checked}
				disabled={disabled}
				onCheckedChange={onChange}
			/>
		</div>
	);
}

function SwitchRow({
	label,
	description,
	checked,
	disabled,
	onChange,
}: {
	label: string;
	description?: string;
	checked: boolean;
	disabled?: boolean;
	onChange: (value: boolean) => void;
}) {
	return (
		<div className="flex items-center justify-between gap-5 py-3.5">
			<SettingText label={label} description={description} />
			<Switch
				aria-label={label}
				checked={checked}
				disabled={disabled}
				onCheckedChange={onChange}
			/>
		</div>
	);
}

function SelectRow({
	label,
	description,
	value,
	options,
	disabled,
	onChange,
}: {
	label: string;
	description?: string;
	value: string;
	options: Array<[string, string]>;
	disabled?: boolean;
	onChange: (value: string) => void;
}) {
	return (
		<div className="flex flex-col gap-2.5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
			<SettingText label={label} description={description} />
			<div
				role="radiogroup"
				aria-label={label}
				className="inline-flex w-fit max-w-full flex-wrap items-center gap-1 rounded-xl bg-white/[0.04] p-1"
			>
				{options.map(([optionValue, optionLabel]) => {
					const active = value === optionValue;
					return (
						<button
							key={optionValue}
							type="button"
							role="radio"
							aria-checked={active}
							disabled={disabled}
							onClick={() => onChange(optionValue)}
							className={cn(
								"h-7 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/35 disabled:opacity-40",
								active
									? "bg-zinc-300 text-zinc-950 font-semibold"
									: "bg-transparent text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100",
							)}
						>
							{optionLabel}
						</button>
					);
				})}
			</div>
		</div>
	);
}

function SettingText({
	label,
	description,
}: {
	label: string;
	description?: string;
}) {
	return (
		<div className="min-w-0">
			<Label className="text-[13px] font-medium text-zinc-100">{label}</Label>
			{description && (
				<p className="mt-0.5 max-w-lg text-xs leading-relaxed text-zinc-500">
					{description}
				</p>
			)}
		</div>
	);
}

function PathRow({
	label,
	value,
	openLabel = "Abrir",
	onOpen,
}: {
	label: string;
	value: string;
	openLabel?: string;
	onOpen: () => void;
}) {
	return (
		<div className="flex items-center justify-between gap-4 py-3.5">
			<div className="min-w-0">
				<p className="text-[13px] font-medium text-zinc-100">{label}</p>
				<p className="mt-0.5 truncate font-mono text-xs text-zinc-500">
					{value}
				</p>
			</div>
			<Button
				variant="ghost"
				size="sm"
				className="shrink-0 rounded-lg bg-white/[0.06] text-xs font-medium text-zinc-200 hover:bg-white/[0.11] hover:text-white"
				onClick={onOpen}
			>
				<FolderOpen className="size-3.5" />
				{openLabel}
			</Button>
		</div>
	);
}

function ActionRow({
	label,
	description,
	actionLabel,
	danger = false,
	disabled,
	onClick,
}: {
	label: string;
	description: string;
	actionLabel: string;
	danger?: boolean;
	disabled?: boolean;
	onClick: () => void;
}) {
	return (
		<div className="flex items-center justify-between gap-4 py-3.5">
			<SettingText label={label} description={description} />
			<Button
				variant="ghost"
				size="sm"
				disabled={disabled}
				className="shrink-0 rounded-lg bg-white/[0.06] text-xs font-medium text-zinc-200 hover:bg-white/[0.11] hover:text-white"
				onClick={onClick}
			>
				{danger ? (
					<Trash2 className="size-3.5" />
				) : (
					<RotateCcw className="size-3.5" />
				)}
				{actionLabel}
			</Button>
		</div>
	);
}

interface ConfirmState {
	title: string;
	description: string;
	phrase?: string;
	action: () => Promise<unknown> | unknown;
}

function ConfirmDialog({
	confirm,
	onOpenChange,
}: {
	confirm: ConfirmState | null;
	onOpenChange: (open: boolean) => void;
}) {
	const { t } = useI18n();
	const [input, setInput] = useState("");
	const confirmKey = confirm
		? `${confirm.title}:${confirm.phrase ?? ""}`
		: "closed";
	useEffect(() => {
		void confirmKey;
		setInput("");
	}, [confirmKey]);
	if (!confirm) return null;
	const canConfirm = !confirm.phrase || input === confirm.phrase;
	return (
		<Dialog open onOpenChange={onOpenChange}>
			<DialogContent className="rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-100 shadow-2xl sm:max-w-[440px]">
				<DialogHeader>
					<DialogTitle>{confirm.title}</DialogTitle>
					<DialogDescription>{confirm.description}</DialogDescription>
				</DialogHeader>
				{confirm.phrase && (
					<div className="space-y-2">
						<Label className="text-xs text-zinc-500">
							{t("settings.confirmPhrase", { phrase: confirm.phrase })}
						</Label>
						<input
							value={input}
							onChange={(event) => setInput(event.target.value)}
							className="h-10 w-full rounded-md border border-zinc-800 bg-black px-3 text-sm text-zinc-100 outline-none focus:border-zinc-600"
						/>
					</div>
				)}
				<DialogFooter>
					<Button variant="ghost" onClick={() => onOpenChange(false)}>
						{t("common.cancel")}
					</Button>
					<Button
						disabled={!canConfirm}
						className="rounded-lg bg-zinc-300 text-xs font-semibold text-zinc-950 hover:bg-zinc-200"
						onClick={async () => {
							await confirm.action();
							onOpenChange(false);
						}}
					>
						{t("common.confirm")}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

async function invokeTauri(command: string) {
	if (typeof window === "undefined" || !window.__WALUNA_DESKTOP) {
		throw new Error(translate("settings.desktopOnlyAction"));
	}
	const { invoke } = await import("@tauri-apps/api/core");
	await invoke(command);
}

function toThemePreference(value: string): ThemePreference {
	return value === "light" || value === "dark" ? value : "system";
}

function toPreferredAudio(
	value: string,
): WalunaSettings["content"]["preferredAudio"] {
	return value === "dub" || value === "auto" ? value : "sub";
}

function errorMessage(error: unknown) {
	return error instanceof Error ? error.message : String(error);
}

function formatBytes(value: number) {
	if (!Number.isFinite(value) || value <= 0) return "0 B";
	const units = ["B", "KB", "MB", "GB", "TB"];
	let next = value;
	let unit = 0;
	while (next >= 1024 && unit < units.length - 1) {
		next /= 1024;
		unit += 1;
	}
	return `${next.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}
