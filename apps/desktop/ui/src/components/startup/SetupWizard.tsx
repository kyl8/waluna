import {
	AlertTriangle,
	Check,
	ChevronLeft,
	ChevronRight,
	Download,
	FolderOpen,
	Globe,
	HardDrive,
	Loader2,
	Package,
	Plus,
	RefreshCw,
	X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { Switch } from "@/components/ui/switch";
import { type TranslationKey, useI18n } from "@/lib/i18n";
import { getRandomAnimeBackdrops } from "@/lib/random-backdrops";
import { cn } from "@/lib/utils";
import {
	addMarketplaceRepo,
	type CatalogItemView,
	fetchMarketplaceCatalog,
	installMarketplaceItem,
	listMarketplaceRepos,
	type MarketplaceRepoRecord,
} from "@/server/marketplace";
import {
	completeSetup,
	type DiskSpaceInfo,
	getDiskSpace,
	getSetupStatus,
	type SetupBrowserConfig,
} from "@/server/setup";
import { isDesktopRuntime } from "@/server/utils";

type WizardStep = 0 | 1 | 2;

const STEPS: ReadonlyArray<{
	id: WizardStep;
	labelKey: TranslationKey;
	icon: typeof HardDrive;
}> = [
	{ id: 0, labelKey: "startup.step.storage", icon: HardDrive },
	{ id: 1, labelKey: "startup.step.network", icon: Globe },
	{ id: 2, labelKey: "startup.step.extensions", icon: Package },
];

const DEFAULT_REPO_SHORTCUT = "gh:kyl8/waluna-extensions";

function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
	const units = ["B", "KB", "MB", "GB", "TB"];
	let value = bytes;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit += 1;
	}
	return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export interface SetupWizardProps {
	mode?: "first-run" | "reopen";
	onComplete: () => void;
	onClose?: () => void;
}

export function SetupWizard({
	mode = "first-run",
	onComplete,
	onClose,
}: SetupWizardProps) {
	const { t } = useI18n();
	const [step, setStep] = useState<WizardStep>(0);
	const [loadingStatus, setLoadingStatus] = useState(true);
	const [saving, setSaving] = useState(false);

	// Step 1: Storage
	const [downloadDir, setDownloadDir] = useState("");
	const [persistTorrentFiles, setPersistTorrentFiles] = useState(false);
	const [diskSpace, setDiskSpace] = useState<DiskSpaceInfo | null>(null);
	const [diskLoading, setDiskLoading] = useState(false);
	const [diskError, setDiskError] = useState<string | null>(null);

	// Step 2: Network & Browser
	const [portInput, setPortInput] = useState("8080");
	const [lanAccess, setLanAccess] = useState(false);
	const [browser, setBrowser] = useState<SetupBrowserConfig>({
		enabled: false,
		executablePath: "",
		cdpUrl: "",
		flaresolverrUrl: "",
	});

	// Step 3: Extensions (Marketplace)
	const [repoUrlInput, setRepoUrlInput] = useState(DEFAULT_REPO_SHORTCUT);
	const [repos, setRepos] = useState<MarketplaceRepoRecord[]>([]);
	const [catalog, setCatalog] = useState<CatalogItemView[]>([]);
	const [marketplaceLoading, setMarketplaceLoading] = useState(false);
	const [addingRepo, setAddingRepo] = useState(false);
	const [installingKey, setInstallingKey] = useState<string | null>(null);

	// Random rotating scenic GPU backdrops (diverse pool across trending, seasonal & popular)
	const [backdropUrls, setBackdropUrls] = useState<string[]>([]);
	const [backdropIndex, setBackdropIndex] = useState(0);
	const prevStepRef = useRef<WizardStep>(step);

	useEffect(() => {
		let active = true;
		void getSetupStatus()
			.then((res) => {
				if (!active || !res.ok || !res.data) return;
				setDownloadDir(res.data.downloadDir || "");
				setPersistTorrentFiles(Boolean(res.data.persistTorrentFiles));
				setLanAccess(Boolean(res.data.lanAccess));
				setPortInput(String(res.data.port || 8080));
				setBrowser({
					enabled: Boolean(res.data.browser?.enabled),
					executablePath: res.data.browser?.executablePath || "",
					cdpUrl: res.data.browser?.cdpUrl || "",
					flaresolverrUrl: res.data.browser?.flaresolverrUrl || "",
				});
			})
			.catch(() => undefined)
			.finally(() => {
				if (active) setLoadingStatus(false);
			});

		void getRandomAnimeBackdrops().then((urls) => {
			if (!active || urls.length === 0) return;
			setBackdropUrls(urls);
			setBackdropIndex(0);
		});

		return () => {
			active = false;
		};
	}, []);

	// Advance to a fresh backdrop only when the user actually switches steps
	useEffect(() => {
		if (prevStepRef.current === step) return;
		prevStepRef.current = step;
		if (backdropUrls.length <= 1) return;
		setBackdropIndex((prev) => (prev + 1) % backdropUrls.length);
	}, [step, backdropUrls.length]);

	// Reset a fresh 12s timer after every backdrop change so manual + auto never collide
	useEffect(() => {
		if (backdropUrls.length <= 1) return;
		const timer = window.setTimeout(() => {
			setBackdropIndex((prev) => (prev + 1) % backdropUrls.length);
		}, 12000);
		return () => window.clearTimeout(timer);
	}, [backdropUrls.length, backdropIndex]);

	useEffect(() => {
		if (loadingStatus) return;
		let active = true;
		setDiskLoading(true);
		setDiskError(null);
		const timer = window.setTimeout(() => {
			void getDiskSpace(downloadDir)
				.then((res) => {
					if (!active) return;
					if (res.ok && res.data) {
						setDiskSpace(res.data);
						setDiskError(null);
					} else {
						setDiskSpace(null);
						setDiskError(res.error || "__unavailable__");
					}
				})
				.catch(() => {
					if (!active) return;
					setDiskSpace(null);
					setDiskError("__unavailable__");
				})
				.finally(() => {
					if (active) setDiskLoading(false);
				});
		}, 260);
		return () => {
			active = false;
			window.clearTimeout(timer);
		};
	}, [downloadDir, loadingStatus]);

	const loadMarketplaceData = useCallback(async () => {
		setMarketplaceLoading(true);
		try {
			const [reposRes, catalogRes] = await Promise.all([
				listMarketplaceRepos(),
				fetchMarketplaceCatalog({ nsfw: false }),
			]);
			if (reposRes.ok && Array.isArray(reposRes.data)) {
				setRepos(reposRes.data);
			}
			if (catalogRes.ok && Array.isArray(catalogRes.data)) {
				setCatalog(catalogRes.data);
			}
		} catch {
			// Offline fallback
		} finally {
			setMarketplaceLoading(false);
		}
	}, []);

	useEffect(() => {
		if (step === 2) {
			void loadMarketplaceData();
		}
	}, [step, loadMarketplaceData]);

	async function pickDirectory() {
		if (!isDesktopRuntime()) {
			toast.info(t("startup.desktopOnly"));
			return;
		}
		try {
			const { open } = await import("@tauri-apps/plugin-dialog");
			const selected = await open({
				directory: true,
				multiple: false,
				defaultPath: downloadDir || undefined,
				title: t("startup.selectFolderTitle"),
			});
			if (typeof selected === "string" && selected.trim()) {
				setDownloadDir(selected.trim());
			}
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : t("startup.pickerError"),
			);
		}
	}

	async function pickBrowserExecutable() {
		if (!isDesktopRuntime()) {
			toast.info(t("startup.desktopOnly"));
			return;
		}
		try {
			const { open } = await import("@tauri-apps/plugin-dialog");
			const selected = await open({
				directory: false,
				multiple: false,
				defaultPath: browser.executablePath || undefined,
				title: t("startup.selectBrowserTitle"),
			});
			if (typeof selected === "string" && selected.trim()) {
				setBrowser((prev) => ({
					...prev,
					enabled: true,
					executablePath: selected.trim(),
				}));
			}
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : t("startup.pickerError"),
			);
		}
	}

	async function handleAddRepo() {
		const target = repoUrlInput.trim();
		if (!target) return;
		setAddingRepo(true);
		try {
			const res = await addMarketplaceRepo(target);
			if (!res.ok) {
				toast.error(res.error || t("startup.addRepoError"));
				return;
			}
			toast.success(
				t("startup.repoAdded", { name: res.data?.name || target }),
			);
			setRepoUrlInput("");
			await loadMarketplaceData();
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : t("startup.addRepoFailed"),
			);
		} finally {
			setAddingRepo(false);
		}
	}

	async function handleInstallExtension(item: CatalogItemView) {
		const key = `${item.kind}:${item.id}`;
		setInstallingKey(key);
		try {
			const res = await installMarketplaceItem({
				repoId: item.repoId,
				kind: item.kind,
				id: item.id,
				autoUpdate: false,
				manifestUrl: item.manifestUrl,
				payloadUrl: item.payloadUrl,
				sha256: item.sha256 ?? null,
			});
			if (!res.ok) {
				toast.error(
					res.error || t("startup.installFailed", { name: item.name }),
				);
				return;
			}
			toast.success(t("startup.installedToast", { name: item.name }));
			window.dispatchEvent(new CustomEvent("waluna:extensions-changed"));
			await loadMarketplaceData();
		} catch (error) {
			toast.error(
				error instanceof Error
					? error.message
					: t("startup.installFailed", { name: item.name }),
			);
		} finally {
			setInstallingKey(null);
		}
	}

	const parsedPort = useMemo(() => {
		const value = Number.parseInt(portInput, 10);
		if (!Number.isFinite(value) || value < 1024 || value > 65535) return null;
		return value;
	}, [portInput]);

	async function handleFinish() {
		if (parsedPort == null) {
			toast.error(t("startup.invalidPort"));
			setStep(1);
			return;
		}
		setSaving(true);
		try {
			const res = await completeSetup({
				downloadDir: downloadDir.trim() || undefined,
				persistTorrentFiles,
				lanAccess,
				port: parsedPort,
				browser: {
					enabled: browser.enabled,
					executablePath: browser.executablePath.trim(),
					cdpUrl: browser.cdpUrl.trim(),
					flaresolverrUrl: browser.flaresolverrUrl.trim(),
				},
			});
			if (!res.ok) {
				toast.error(res.error || t("startup.saveFailed"));
				return;
			}
			toast.success(
				mode === "reopen" ? t("startup.settingsSaved") : t("startup.ready"),
			);
			onComplete();
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : t("startup.saveFailed"),
			);
		} finally {
			setSaving(false);
		}
	}

	const usedPercent =
		diskSpace && diskSpace.totalBytes > 0
			? Math.min(
					100,
					Math.max(
						0,
						Math.round(
							((diskSpace.totalBytes - diskSpace.availableBytes) /
								diskSpace.totalBytes) *
								100,
						),
					),
				)
			: 0;

	const lowDisk = Boolean(diskSpace && !diskSpace.meetsRecommendedMin);
	const activeBackdrop =
		backdropUrls.length > 0
			? backdropUrls[backdropIndex % backdropUrls.length]
			: null;

	const resolvedDiskError =
		diskError === "__unavailable__" ? t("startup.diskUnavailable") : diskError;

	return (
		<div
			role="dialog"
			aria-modal="true"
			aria-label={t("startup.dialogAria")}
			className="fixed inset-0 z-[360] flex items-center justify-center overflow-hidden bg-zinc-950 px-4 py-8 text-zinc-100"
		>
			{/* Cinematic GPU-composited anime backdrop (Biblioteca-style) */}
			<div
				aria-hidden="true"
				className="pointer-events-none absolute inset-0 overflow-hidden [contain:layout_paint] transform-gpu"
			>
				{activeBackdrop ? (
					<OptimizedImage
						key={activeBackdrop}
						src={activeBackdrop}
						alt=""
						variant="backdrop"
						sizes="1920px"
						priority
						placeholder="none"
						className="library-hero-art absolute inset-0 size-full"
						imgClassName="object-cover object-center opacity-[0.38]"
					/>
				) : (
					<div
						className="absolute inset-0"
						style={{
							backgroundImage:
								"radial-gradient(ellipse 68% 58% at 50% 35%, rgba(255,255,255,0.065), transparent 72%)",
						}}
					/>
				)}
				<div
					className="absolute inset-0"
					style={{
						backgroundImage:
							"radial-gradient(ellipse 78% 72% at 50% 48%, rgba(9,9,11,0.46) 0%, rgba(9,9,11,0.82) 68%, rgba(9,9,11,0.96) 100%)",
					}}
				/>
				<div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-zinc-950 via-zinc-950/70 to-transparent" />
			</div>

			{mode === "reopen" && onClose && (
				<button
					type="button"
					onClick={onClose}
					aria-label={t("common.close")}
					className="fixed right-6 top-12 z-20 inline-flex size-9 items-center justify-center rounded-xl bg-zinc-950/65 text-zinc-400 backdrop-blur-md transition-colors hover:bg-zinc-900/85 hover:text-zinc-100"
				>
					<X className="size-4" />
				</button>
			)}

			{/* Floating borderless Waluna wizard */}
			<div className="waluna-wizard-card relative z-10 flex max-h-[min(88dvh,640px)] w-full max-w-[500px] flex-col">
				{/* Top Bar: Brand + Stepper */}
				<header className="pb-5">
					<div className="flex items-center justify-center">
						<img
							src="/brand/logo.svg"
							alt="Waluna"
							draggable={false}
							className="h-10 w-auto object-contain opacity-95 drop-shadow-[0_8px_24px_rgba(0,0,0,0.75)] sm:h-11"
						/>
					</div>

					<ol className="mt-6 grid grid-cols-3 gap-1 rounded-xl bg-zinc-950/70 p-1 backdrop-blur-md">
						{STEPS.map((item) => {
							const Icon = item.icon;
							const isCurrent = step === item.id;
							const isDone = step > item.id;
							return (
								<li key={item.id}>
									<button
										type="button"
										onClick={() => setStep(item.id)}
										className={cn(
											"flex w-full items-center justify-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors",
											isCurrent
												? "bg-white/[0.12] text-zinc-100"
												: isDone
													? "text-zinc-300 hover:bg-white/[0.05]"
													: "text-zinc-400 hover:text-zinc-200",
										)}
									>
										{isDone ? (
											<Check className="size-3.5 text-zinc-200" />
										) : (
											<Icon className="size-3.5" />
										)}
										<span className="truncate">{t(item.labelKey)}</span>
									</button>
								</li>
							);
						})}
					</ol>
				</header>

				{/* Step Content */}
				<div className="player-settings-scrollbar flex-1 overflow-y-auto py-1">
					{loadingStatus ? (
						<div className="flex min-h-[210px] items-center justify-center">
							<Loader2 className="size-4 animate-spin text-zinc-500" />
						</div>
					) : step === 0 ? (
						<div key="step-0" className="waluna-settings-panel space-y-4">
							<div className="space-y-2.5">
								<label
									htmlFor="setup-download-dir"
									className="text-xs font-medium text-zinc-300"
								>
									{t("startup.downloadsLabel")}
								</label>
								<div className="flex gap-2">
									<input
										id="setup-download-dir"
										type="text"
										value={downloadDir}
										onChange={(event) => setDownloadDir(event.target.value)}
										placeholder={t("startup.downloadsPlaceholder")}
										className="h-10 min-w-0 flex-1 rounded-xl bg-zinc-950/70 px-3.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 backdrop-blur-md outline-none transition-colors focus:bg-zinc-950/90"
									/>
									<button
										type="button"
										onClick={() => void pickDirectory()}
										className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-zinc-950/70 px-3.5 text-xs font-medium text-zinc-200 backdrop-blur-md transition-colors hover:bg-zinc-900/90 hover:text-white"
									>
										<FolderOpen className="size-3.5" />
										{t("startup.select")}
									</button>
								</div>

								{/* Inline minimal disk bar */}
								<div className="space-y-1.5 pt-1">
									<div className="flex items-center justify-between text-[11px] tabular-nums">
										<span
											className={cn(
												"inline-flex items-center gap-1.5",
												lowDisk ? "text-amber-300" : "text-zinc-300",
											)}
										>
											{lowDisk && <AlertTriangle className="size-3" />}
											{diskLoading
												? t("startup.checkingDisk")
												: resolvedDiskError
													? resolvedDiskError
													: diskSpace
														? lowDisk
															? t("startup.diskFreeLow", {
																	free: formatBytes(diskSpace.availableBytes),
																})
															: t("startup.diskFree", {
																	free: formatBytes(diskSpace.availableBytes),
																})
														: ""}
										</span>
										{diskSpace && (
											<span className="text-zinc-400">
												{formatBytes(diskSpace.totalBytes)}
											</span>
										)}
									</div>
									<div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.12]">
										<div
											className={cn(
												"h-full w-full origin-left rounded-full transition-transform duration-300 ease-out",
												lowDisk ? "bg-amber-400/80" : "bg-zinc-300/85",
											)}
											style={{
												transform: `scaleX(${Math.max(0, Math.min(1, usedPercent / 100))})`,
											}}
										/>
									</div>
								</div>
							</div>

							<div className="flex items-center justify-between gap-4 rounded-xl bg-zinc-950/70 px-4 py-3.5 backdrop-blur-md">
								<div className="min-w-0">
									<p className="text-[13px] font-medium text-zinc-100">
										{t("startup.keepFilesTitle")}
									</p>
									<p className="mt-0.5 text-[11px] text-zinc-400">
										{t("startup.keepFilesDesc")}
									</p>
								</div>
								<Switch
									aria-label={t("startup.keepFilesTitle")}
									checked={persistTorrentFiles}
									onCheckedChange={setPersistTorrentFiles}
								/>
							</div>
						</div>
					) : step === 1 ? (
						<div key="step-1" className="waluna-settings-panel space-y-3">
							<div className="divide-y divide-white/[0.06] rounded-xl bg-zinc-950/70 px-4 backdrop-blur-md">
								<div className="flex items-center justify-between gap-4 py-3">
									<label
										htmlFor="setup-port"
										className="text-[13px] font-medium text-zinc-100"
									>
										{t("startup.localPort")}
									</label>
									<input
										id="setup-port"
										type="text"
										inputMode="numeric"
										maxLength={5}
										value={portInput}
										onChange={(event) =>
											setPortInput(
												event.target.value.replace(/\D/g, "").slice(0, 5),
											)
										}
										placeholder="8080"
										className={cn(
											"h-8 w-20 rounded-lg bg-white/[0.07] px-2 text-center font-mono text-xs tabular-nums text-zinc-100 placeholder:text-zinc-500 outline-none transition-colors focus:bg-white/[0.12]",
											parsedPort == null && "ring-1 ring-red-500/70",
										)}
									/>
								</div>

								<div className="flex items-center justify-between gap-4 py-3">
									<div className="min-w-0">
										<p className="text-[13px] font-medium text-zinc-100">
											{t("startup.lanAccessTitle")}
										</p>
										<p className="mt-0.5 text-[11px] text-zinc-400">
											{t("startup.lanAccessDesc")}
										</p>
									</div>
									<Switch
										aria-label={t("startup.lanAccessTitle")}
										checked={lanAccess}
										onCheckedChange={setLanAccess}
									/>
								</div>
							</div>

							<div className="rounded-xl bg-zinc-950/70 px-4 py-3.5 backdrop-blur-md">
								<div className="flex items-center justify-between gap-4">
									<div className="min-w-0">
										<p className="text-[13px] font-medium text-zinc-100">
											{t("startup.browserTitle")}
										</p>
										<p className="mt-0.5 text-[11px] text-zinc-400">
											{t("startup.browserDesc")}
										</p>
									</div>
									<Switch
										aria-label={t("startup.browserTitle")}
										checked={browser.enabled}
										onCheckedChange={(enabled) =>
											setBrowser((prev) => ({ ...prev, enabled }))
										}
									/>
								</div>

								{browser.enabled && (
									<div className="mt-3.5 space-y-2.5 border-t border-white/[0.06] pt-3.5">
										<div className="flex gap-2">
											<input
												aria-label={t("startup.browserExeAria")}
												type="text"
												value={browser.executablePath}
												onChange={(event) =>
													setBrowser((prev) => ({
														...prev,
														executablePath: event.target.value,
													}))
												}
												placeholder={t("startup.browserExePlaceholder")}
												className="h-9 min-w-0 flex-1 rounded-lg bg-black/55 px-3 font-mono text-[11.5px] text-zinc-100 placeholder:text-zinc-500 outline-none focus:bg-black/80"
											/>
											<button
												type="button"
												onClick={() => void pickBrowserExecutable()}
												className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-white/[0.08] px-3 text-xs font-medium text-zinc-200 transition-colors hover:bg-white/[0.14] hover:text-white"
											>
												<FolderOpen className="size-3.5" />
												{t("startup.fileButton")}
											</button>
										</div>

										<div className="grid grid-cols-2 gap-2">
											<input
												aria-label={t("startup.cdpAria")}
												type="text"
												value={browser.cdpUrl}
												onChange={(event) =>
													setBrowser((prev) => ({
														...prev,
														cdpUrl: event.target.value,
													}))
												}
												placeholder="CDP · http://127.0.0.1:9222"
												className="h-9 w-full rounded-lg bg-black/55 px-3 font-mono text-[11.5px] text-zinc-100 placeholder:text-zinc-500 outline-none focus:bg-black/80"
											/>
											<input
												aria-label={t("startup.flaresolverrAria")}
												type="text"
												value={browser.flaresolverrUrl}
												onChange={(event) =>
													setBrowser((prev) => ({
														...prev,
														flaresolverrUrl: event.target.value,
													}))
												}
												placeholder="FlareSolverr · :8191/v1"
												className="h-9 w-full rounded-lg bg-black/55 px-3 font-mono text-[11.5px] text-zinc-100 placeholder:text-zinc-500 outline-none focus:bg-black/80"
											/>
										</div>
									</div>
								)}
							</div>
						</div>
					) : (
						<div key="step-2" className="waluna-settings-panel space-y-3">
							<div className="flex gap-2">
								<input
									aria-label={t("startup.repoInputAria")}
									type="text"
									value={repoUrlInput}
									onChange={(event) => setRepoUrlInput(event.target.value)}
									onKeyDown={(event) => {
										if (event.key === "Enter") {
											event.preventDefault();
											void handleAddRepo();
										}
									}}
									placeholder="gh:kyl8/waluna-extensions"
									className="h-10 min-w-0 flex-1 rounded-xl bg-zinc-950/70 px-3.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 backdrop-blur-md outline-none transition-colors focus:bg-zinc-950/90"
								/>
								<button
									type="button"
									disabled={addingRepo}
									onClick={() => void handleAddRepo()}
									className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-zinc-950/70 px-3.5 text-xs font-medium text-zinc-100 backdrop-blur-md transition-colors hover:bg-zinc-900/90 disabled:opacity-50"
								>
									{addingRepo ? (
										<Loader2 className="size-3.5 animate-spin" />
									) : (
										<Plus className="size-3.5" />
									)}
									{t("startup.add")}
								</button>
							</div>

							{repos.length > 0 && (
								<div className="flex flex-wrap items-center gap-1.5">
									{repos.map((repo) => (
										<span
											key={repo.id}
											className="inline-flex items-center gap-1.5 rounded-md bg-zinc-950/70 px-2 py-1 text-[11px] text-zinc-300 backdrop-blur-md"
										>
											<span className="size-1.5 rounded-full bg-zinc-400" />
											{repo.name}
										</span>
									))}
									<button
										type="button"
										onClick={() => void loadMarketplaceData()}
										disabled={marketplaceLoading}
										aria-label={t("startup.reload")}
										className="inline-flex size-6 items-center justify-center rounded-md bg-zinc-950/60 text-zinc-400 backdrop-blur-md transition-colors hover:bg-zinc-900/80 hover:text-zinc-100"
									>
										<RefreshCw
											className={cn(
												"size-3",
												marketplaceLoading && "animate-spin",
											)}
										/>
									</button>
								</div>
							)}

							<div className="rounded-xl bg-zinc-950/70 backdrop-blur-md">
								{marketplaceLoading && catalog.length === 0 ? (
									<div className="flex items-center justify-center py-9">
										<Loader2 className="size-4 animate-spin text-zinc-500" />
									</div>
								) : catalog.length === 0 ? (
									<p className="py-9 text-center text-xs text-zinc-500">
										{t("startup.noExtensions")}
									</p>
								) : (
									<ul className="player-settings-scrollbar max-h-[210px] divide-y divide-white/[0.04] overflow-y-auto">
										{catalog.slice(0, 12).map((item) => {
											const key = `${item.kind}:${item.id}`;
											const installed =
												item.status === "installed" ||
												item.status === "update_available";
											const installing = installingKey === key;
											return (
												<li
													key={key}
													className="flex items-center justify-between gap-3 px-3.5 py-2.5"
												>
													<div className="flex min-w-0 items-center gap-2.5">
														{item.iconUrl ? (
															<img
																src={item.iconUrl}
																alt=""
																className="size-7 shrink-0 rounded-lg bg-zinc-900 object-cover"
															/>
														) : (
															<div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-zinc-500">
																<Package className="size-3.5" />
															</div>
														)}
														<span className="truncate text-xs font-medium text-zinc-100">
															{item.name}
														</span>
														<span className="shrink-0 text-[10px] text-zinc-500">
															{item.kind === "plugin"
																? t("startup.kindPlugin")
																: t("startup.kindSource")}
														</span>
													</div>
													<button
														type="button"
														disabled={installed || installing}
														onClick={() => void handleInstallExtension(item)}
														className={cn(
															"inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium transition-colors",
															installed
																? "bg-transparent text-zinc-500"
																: "bg-white/[0.08] text-zinc-100 hover:bg-zinc-300 hover:text-zinc-950 disabled:opacity-50",
														)}
													>
														{installing ? (
															<Loader2 className="size-3 animate-spin" />
														) : installed ? (
															<Check className="size-3" />
														) : (
															<Download className="size-3" />
														)}
														{installed
															? t("startup.installed")
															: t("startup.install")}
													</button>
												</li>
											);
										})}
									</ul>
								)}
							</div>
						</div>
					)}
				</div>

				{/* Footer */}
				<footer className="flex items-center justify-between gap-3 pt-5">
					<button
						type="button"
						disabled={step === 0 || saving}
						onClick={() =>
							setStep((prev) => Math.max(0, prev - 1) as WizardStep)
						}
						className="inline-flex h-9 items-center gap-1 rounded-xl bg-zinc-950/60 px-3 text-xs font-medium text-zinc-300 backdrop-blur-md transition-colors hover:bg-zinc-900/85 hover:text-white disabled:pointer-events-none disabled:opacity-0"
					>
						<ChevronLeft className="size-3.5" />
						{t("common.previous")}
					</button>

					<div className="flex items-center gap-2">
						{step === 2 && (
							<button
								type="button"
								disabled={saving}
								onClick={() => void handleFinish()}
								className="inline-flex h-9 items-center rounded-xl bg-zinc-950/60 px-3 text-xs font-medium text-zinc-300 backdrop-blur-md transition-colors hover:bg-zinc-900/85 hover:text-white disabled:opacity-50"
							>
								{t("startup.skip")}
							</button>
						)}

						{step < 2 ? (
							<button
								type="button"
								disabled={loadingStatus}
								onClick={() => {
									if (step === 1 && parsedPort == null) {
										toast.error(t("startup.invalidPort"));
										return;
									}
									setStep((prev) => Math.min(2, prev + 1) as WizardStep);
								}}
								className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-50"
							>
								{t("startup.next")}
								<ChevronRight className="size-3.5" />
							</button>
						) : (
							<button
								type="button"
								disabled={saving}
								onClick={() => void handleFinish()}
								className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-50"
							>
								{saving ? (
									<Loader2 className="size-3.5 animate-spin" />
								) : (
									<Check className="size-3.5" />
								)}
								{t("common.done")}
							</button>
						)}
					</div>
				</footer>
			</div>
		</div>
	);
}
