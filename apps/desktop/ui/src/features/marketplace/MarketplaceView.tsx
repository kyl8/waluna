import { useQueryClient } from "@tanstack/react-query";
import {
	Activity,
	Code2,
	Download,
	FileText,
	FolderGit2,
	Globe,
	KeyRound,
	Loader2,
	Package,
	Plus,
	Puzzle,
	RefreshCw,
	Search,
	SlidersHorizontal,
	Trash2,
	Upload,
	X,
} from "lucide-react";
import {
	type ChangeEvent,
	lazy,
	memo,
	Suspense,
	useCallback,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import { AutoUpdateConfirmDialog } from "@/components/settings/MarketplaceSecuritySettings";
import { Switch } from "@/components/ui/switch";
import { PluginCard } from "@/features/plugins/components/PluginCard";
import { usePlugins, useReloadPlugins } from "@/hooks/usePlugins";
import { useSourceAuthStatuses } from "@/hooks/useSources";
import { type TranslationKey, useI18n } from "@/lib/i18n";
import { groupAuthSources } from "@/lib/source-auth-client";
import { clearMarketplacePendingNotifications } from "@/lib/notifications";
import { cn } from "@/lib/utils";
import {
	addMarketplaceRepo,
	applyMarketplaceUpdate,
	type BackupBundle,
	type BackupRestoreResult,
	type CatalogItemView,
	checkMarketplaceUpdates,
	exportExtensionsBackup,
	fetchMarketplaceCatalog,
	installMarketplaceItem,
	listMarketplaceRepos,
	listMarketplaceUpdates,
	type MarketplaceRepoRecord,
	type PendingUpdateSummary,
	previewMarketplaceUpdate,
	removeMarketplaceRepo,
	restoreExtensionsBackup,
	runSourceHealthcheck,
	type SourceHealthcheckData,
	setMarketplaceRepoAutoUpdate,
	type UpdatePreviewResult,
	uninstallMarketplaceItem,
} from "@/server/marketplace";
import {
	disableSourceFn,
	enableSourceFn,
	listSourcesFn,
	reloadSourcesFn,
	type SourceInfo,
} from "@/server/sources";
import { ExtensionLogsModal } from "./ExtensionLogsModal";
import {
	BackupPreviewModal,
	InstallPermissionsModal,
	UpdateDiffModal,
} from "./MarketplaceModals";
import {
	type OpenExtensionDraftRequest,
	PlaygroundTab,
} from "./PlaygroundTab";
import type { PluginInfo } from "@/server/plugins";
import { RepoCard } from "./RepoCard";
import { SourceSettingsModal } from "./SourceSettingsModal";

const SourceAuthManager = lazy(() =>
	import("@/components/sources/source-auth-manager").then((module) => ({
		default: module.SourceAuthManager,
	})),
);
const UnifiedSearchPanel = lazy(() =>
	import("@/features/sources/components/UnifiedSearchPanel").then((module) => ({
		default: module.UnifiedSearchPanel,
	})),
);

export type MarketplaceTab =
	| "catalog"
	| "installed"
	| "auth"
	| "repos"
	| "playground";

interface MarketplaceViewProps {
	defaultTab?: MarketplaceTab;
	defaultInstalledKind?: "plugins" | "sources";
	defaultSourcesView?: "list" | "search";
}

const STATUS_BADGE: Record<
	string,
	{ labelKey: TranslationKey; className: string }
> = {
	not_installed: {
		labelKey: "marketplace.status.available",
		className: "bg-zinc-900 text-zinc-400",
	},
	installed: {
		labelKey: "marketplace.status.installed",
		className: "bg-zinc-800/80 text-zinc-200",
	},
	update_available: {
		labelKey: "marketplace.status.update",
		className: "bg-emerald-500/15 text-emerald-300",
	},
	incompatible: {
		labelKey: "marketplace.status.incompatible",
		className: "bg-red-500/15 text-red-400",
	},
};

function ExtensionIcon({
	src,
	kind,
	alt,
}: {
	src?: string | null;
	kind: string;
	alt: string;
}) {
	const [broken, setBroken] = useState(false);
	if (!src || broken) {
		return (
			<div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-zinc-500">
				{kind === "plugin" ? (
					<Puzzle className="size-4" />
				) : (
					<Globe className="size-4" />
				)}
			</div>
		);
	}
	return (
		<img
			src={src}
			alt={alt}
			loading="lazy"
			decoding="async"
			onError={() => setBroken(true)}
			className="size-10 shrink-0 rounded-lg bg-zinc-900 object-cover"
		/>
	);
}

const CatalogRow = memo(function CatalogRow({
	item,
	index = 0,
	onInstall,
	onUpdate,
	onUninstall,
}: {
	item: CatalogItemView;
	index?: number;
	onInstall: (item: CatalogItemView) => void;
	onUpdate: (kind: string, id: string) => void;
	onUninstall: (kind: string, id: string) => void;
}) {
	const { t } = useI18n();
	const badge = STATUS_BADGE[item.status] ?? STATUS_BADGE.not_installed;
	return (
		<article
			className="waluna-market-row waluna-list-item waluna-card-hover group flex items-center justify-between gap-4 rounded-xl px-3 py-3 hover:bg-zinc-900/55"
			style={{ animationDelay: `${Math.min(index, 6) * 16}ms` }}
		>
			<div className="flex min-w-0 flex-1 items-center gap-3.5">
				<span className="waluna-market-icon inline-flex shrink-0">
					<ExtensionIcon src={item.iconUrl} kind={item.kind} alt={item.name} />
				</span>
				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-2">
						<h2 className="truncate text-sm font-semibold text-zinc-100">
							{item.name}
						</h2>
						<span className="font-mono text-[11px] text-zinc-500">
							v{item.version}
						</span>
						<span
							className={cn(
								"rounded-full px-2 py-0.5 text-[10px] font-semibold",
								badge.className,
							)}
						>
							{t(badge.labelKey)}
						</span>
						{item.nsfw && (
							<span className="rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-semibold text-red-400">
								{t("marketplace.nsfw")}
							</span>
						)}
					</div>
					{item.description && (
						<p className="mt-0.5 line-clamp-1 text-xs text-zinc-500">
							{item.description}
						</p>
					)}
				</div>
			</div>
			<div className="flex shrink-0 items-center gap-1.5">
				{item.status === "update_available" && (
					<button
						type="button"
						onClick={() => onUpdate(item.kind, item.id)}
						className="h-8 rounded-lg bg-emerald-500/15 px-3 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25"
					>
						{t("marketplace.update.action")}
					</button>
				)}
				{item.status === "installed" && (
					<button
						type="button"
						onClick={() => onUninstall(item.kind, item.id)}
						className="h-8 rounded-lg bg-zinc-950 px-3 text-xs font-medium text-zinc-400 transition hover:bg-zinc-800/70 hover:text-red-400"
					>
						{t("common.remove")}
					</button>
				)}
				{item.status === "not_installed" && (
					<button
						type="button"
						onClick={() => onInstall(item)}
						className="h-8 rounded-lg bg-zinc-300 px-3.5 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200"
					>
						{t("marketplace.install.action")}
					</button>
				)}
			</div>
		</article>
	);
});

const SourceRow = memo(function SourceRow({
	source,
	index = 0,
	health,
	checking,
	onHealthcheck,
	onSettings,
	onLogs,
	onEdit,
	onUninstall,
	onToggle,
}: {
	source: SourceInfo;
	index?: number;
	health?: SourceHealthcheckData | null;
	checking: boolean;
	onHealthcheck: (id: string) => void;
	onSettings: (source: SourceInfo) => void;
	onLogs: (source: SourceInfo) => void;
	onEdit: (source: SourceInfo) => void;
	onUninstall: (id: string) => void;
	onToggle: (source: SourceInfo, enabled: boolean) => void;
}) {
	const { t } = useI18n();
	return (
		<article
			className="waluna-market-row waluna-list-item waluna-card-hover group flex flex-wrap items-center justify-between gap-4 rounded-xl px-3 py-3 hover:bg-zinc-900/55"
			style={{ animationDelay: `${Math.min(index, 6) * 16}ms` }}
		>
			<div className="flex min-w-0 flex-1 items-center gap-3.5">
				<span className="waluna-market-icon inline-flex shrink-0">
					<ExtensionIcon
						src={source.icon_url}
						kind="source"
						alt={source.name}
					/>
				</span>
				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-2">
						<span className="truncate text-sm font-semibold text-zinc-100">
							{source.name}
						</span>
						{source.version && (
							<span className="font-mono text-[11px] text-zinc-500">
								v{source.version}
							</span>
						)}
					</div>
					{source.description && (
						<p className="mt-0.5 line-clamp-1 text-xs text-zinc-500">
							{source.description}
						</p>
					)}
					{health && (
						<p
							className={cn(
								"mt-0.5 font-mono text-[11px]",
								health.ok ? "text-emerald-300" : "text-red-400",
							)}
						>
							{health.ok
								? t("marketplace.health.ok")
								: t("marketplace.health.failed")}{" "}
							· {health.latencyMs}ms
							{health.status ? ` · HTTP ${health.status}` : ""}
							{health.cloudflareDetected ? " · Cloudflare" : ""}
						</p>
					)}
				</div>
			</div>
			<div className="flex shrink-0 items-center gap-1">
				<button
					type="button"
					disabled={checking}
					onClick={() => onHealthcheck(source.id)}
					className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-950 px-2.5 text-xs font-medium text-zinc-400 transition hover:bg-zinc-800/60 hover:text-zinc-100 disabled:opacity-50"
				>
					<Activity className="size-3.5" />
					{t("marketplace.source.test")}
				</button>
				{Boolean(source.settings?.length) && (
					<button
						type="button"
						onClick={() => onSettings(source)}
						className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-950 px-2.5 text-xs font-medium text-zinc-400 transition hover:bg-zinc-800/60 hover:text-zinc-100"
					>
						<SlidersHorizontal className="size-3.5" />
						{t("marketplace.source.configure")}
					</button>
				)}
				{(source.log_count ?? 0) > 0 && (
					<button
						type="button"
						onClick={() => onLogs(source)}
						className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-950 px-2.5 text-xs font-medium text-red-400 transition-colors hover:bg-red-500/15 hover:text-red-300"
					>
						<FileText className="size-3.5" />
						{t("marketplace.source.errorsLogs")}
					</button>
				)}
				<button
					type="button"
					onClick={() => onEdit(source)}
					aria-label={t("marketplace.source.editAria", { name: source.name })}
					className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.04] px-2.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.1] hover:text-white"
				>
					<Code2 className="size-3.5" />
					<span>{t("marketplace.edit")}</span>
				</button>
				<button
					type="button"
					onClick={() => onUninstall(source.id)}
					aria-label={t("marketplace.source.removeAria", { name: source.name })}
					className="inline-flex size-8 items-center justify-center rounded-lg bg-zinc-950 text-zinc-500 transition hover:bg-zinc-800/60 hover:text-red-400"
				>
					<Trash2 className="size-3.5" />
				</button>
				<div className="pl-1.5">
					<Switch
						checked={source.enabled}
						onCheckedChange={(checked) => onToggle(source, checked)}
						aria-label={t("marketplace.source.toggleAria", {
							name: source.name,
						})}
					/>
				</div>
			</div>
		</article>
	);
});

export function MarketplaceView({
	defaultTab = "catalog",
	defaultInstalledKind = "plugins",
	defaultSourcesView = "list",
}: MarketplaceViewProps) {
	const { t } = useI18n();
	const [tab, setTab] = useState<MarketplaceTab>(defaultTab);
	const [installedKind, setInstalledKind] = useState<"plugins" | "sources">(
		defaultInstalledKind,
	);
	const [sourcesView, setSourcesView] = useState<"list" | "search">(
		defaultSourcesView,
	);
	const [playgroundMounted, setPlaygroundMounted] = useState(
		defaultTab === "playground",
	);
	const [editExtensionRequest, setEditExtensionRequest] =
		useState<OpenExtensionDraftRequest | null>(null);

	const handleEditPlugin = useCallback((plugin: PluginInfo) => {
		setPlaygroundMounted(true);
		setTab("playground");
		setEditExtensionRequest({ kind: "plugin", plugin, nonce: Date.now() });
	}, []);

	const handleEditSource = useCallback((source: SourceInfo) => {
		setPlaygroundMounted(true);
		setTab("playground");
		setEditExtensionRequest({ kind: "source", source, nonce: Date.now() });
	}, []);
	const queryClient = useQueryClient();
	const authStatuses = useSourceAuthStatuses();
	const authGroups = useMemo(
		() => groupAuthSources(authStatuses.data?.data || []),
		[authStatuses.data?.data],
	);
	const connectedAuthCount = useMemo(
		() => authGroups.filter((g) => g.primary.connected).length,
		[authGroups],
	);

	useEffect(() => {
		setTab(defaultTab);
	}, [defaultTab]);

	useEffect(() => {
		setInstalledKind(defaultInstalledKind);
	}, [defaultInstalledKind]);

	useEffect(() => {
		setSourcesView(defaultSourcesView);
	}, [defaultSourcesView]);

	// Raw catalog fetched once (with manual refresh); all filters are instant client-side.
	const [rawCatalog, setRawCatalog] = useState<CatalogItemView[]>([]);
	const [pendingUpdates, setPendingUpdates] = useState<PendingUpdateSummary[]>(
		[],
	);
	const [catalogLoaded, setCatalogLoaded] = useState(false);
	const [catalogLoading, setCatalogLoading] = useState(false);
	const [search, setSearch] = useState("");
	const [kindFilter, setKindFilter] = useState<"all" | "source" | "plugin">(
		"all",
	);
	const [showNsfw, setShowNsfw] = useState(false);
	const nsfwId = useId();
	const [installTarget, setInstallTarget] = useState<CatalogItemView | null>(
		null,
	);
	const [installing, setInstalling] = useState(false);
	const [updatePreview, setUpdatePreview] =
		useState<UpdatePreviewResult | null>(null);
	const [applyingUpdate, setApplyingUpdate] = useState(false);

	// Installed state
	const pluginsQuery = usePlugins();
	const reloadPlugins = useReloadPlugins();
	const [sources, setSources] = useState<SourceInfo[]>([]);
	const [sourcesLoaded, setSourcesLoaded] = useState(false);
	const [sourcesLoading, setSourcesLoading] = useState(false);
	const [healthBySource, setHealthBySource] = useState<
		Record<string, SourceHealthcheckData | null>
	>({});
	const [checkingSourceId, setCheckingSourceId] = useState<string | null>(null);
	const [settingsSource, setSettingsSource] = useState<SourceInfo | null>(null);
	const [logsTarget, setLogsTarget] = useState<{
		kind: "source" | "plugin";
		id: string;
		name: string;
	} | null>(null);

	// Repos & Backup state
	const [repos, setRepos] = useState<MarketplaceRepoRecord[]>([]);
	const [reposLoaded, setReposLoaded] = useState(false);
	const [reposLoading, setReposLoading] = useState(false);
	const [repoUrl, setRepoUrl] = useState("");
	const [addingRepo, setAddingRepo] = useState(false);
	const [confirmRepoAuto, setConfirmRepoAuto] =
		useState<MarketplaceRepoRecord | null>(null);
	const [savingRepoAuto, setSavingRepoAuto] = useState(false);
	const [playgroundCustomHeight, setPlaygroundCustomHeight] = useState(false);
	const [checkingUpdates, setCheckingUpdates] = useState(false);
	const [backupBundle, setBackupBundle] = useState<BackupBundle | null>(null);
	const [backupPreview, setBackupPreview] =
		useState<BackupRestoreResult | null>(null);
	const [restoringBackup, setRestoringBackup] = useState(false);
	const fileInputRef = useRef<HTMLInputElement | null>(null);

	const loadCatalog = useCallback(async () => {
		setCatalogLoading(true);
		try {
			const res = await fetchMarketplaceCatalog({ nsfw: true });
			if (res.ok) {
				setRawCatalog(res.data ?? []);
				setCatalogLoaded(true);
			} else {
				toast.error(res.error || t("marketplace.toast.catalogLoadError"));
			}
		} catch (err) {
			toast.error(t("marketplace.toast.catalogError", { error: String(err) }));
		} finally {
			setCatalogLoading(false);
		}
	}, [t]);

	const loadSources = useCallback(async () => {
		setSourcesLoading(true);
		try {
			const res = await listSourcesFn();
			if (res.ok) {
				setSources(res.data ?? []);
				setSourcesLoaded(true);
			}
		} catch (err) {
			toast.error(t("marketplace.toast.sourcesError", { error: String(err) }));
		} finally {
			setSourcesLoading(false);
		}
	}, [t]);

	const loadRepos = useCallback(async () => {
		setReposLoading(true);
		try {
			const res = await listMarketplaceRepos();
			if (res.ok) {
				setRepos(res.data ?? []);
				setReposLoaded(true);
			} else {
				toast.error(res.error || t("marketplace.toast.reposLoadError"));
			}
		} catch (err) {
			toast.error(t("marketplace.toast.reposError", { error: String(err) }));
		} finally {
			setReposLoading(false);
		}
	}, [t]);

	const loadPendingUpdates = useCallback(async () => {
		try {
			const res = await listMarketplaceUpdates();
			if (res.ok) {
				const next = res.data ?? [];
				setPendingUpdates(next);
				if (next.length === 0) {
					clearMarketplacePendingNotifications();
				}
			}
		} catch {
			// Ignore transient failures
		}
	}, []);

	useEffect(() => {
		// Preload cheap local SQLite counts immediately so tab badges never flash 0.
		if (!reposLoaded) void loadRepos();
		if (!sourcesLoaded) void loadSources();
		void loadPendingUpdates();
	}, [loadPendingUpdates, loadRepos, loadSources, reposLoaded, sourcesLoaded]);

	useEffect(() => {
		const handleExtensionsChanged = () => {
			void loadSources();
			void loadPendingUpdates();
			if (catalogLoaded) void loadCatalog();
			void queryClient.invalidateQueries({ queryKey: ["plugins"] });
			void queryClient.invalidateQueries({ queryKey: ["sources"] });
		};
		window.addEventListener("waluna:extensions-changed", handleExtensionsChanged);
		return () => {
			window.removeEventListener(
				"waluna:extensions-changed",
				handleExtensionsChanged,
			);
		};
	}, [catalogLoaded, loadCatalog, loadPendingUpdates, loadSources, queryClient]);

	useEffect(() => {
		if (tab === "catalog" && !catalogLoaded) void loadCatalog();
		else if (tab === "playground") setPlaygroundMounted(true);
	}, [catalogLoaded, loadCatalog, tab]);

	const availableUpdates = useMemo(() => {
		const fromCatalog = rawCatalog
			.filter((i) => i.status === "update_available")
			.map((i) => ({
				kind: i.kind,
				id: i.id,
				name: i.name,
				currentVersion: i.installedVersion ?? "?",
				nextVersion: i.updateVersion ?? i.version,
			}));
		if (fromCatalog.length > 0) return fromCatalog;
		return pendingUpdates.map((u) => ({
			kind: u.kind,
			id: u.id,
			name: u.id,
			currentVersion: u.currentVersion,
			nextVersion: u.nextVersion,
		}));
	}, [pendingUpdates, rawCatalog]);

	const filteredCatalog = useMemo(() => {
		const term = search.trim().toLowerCase();
		return rawCatalog.filter((item) => {
			if (!showNsfw && item.nsfw) return false;
			if (kindFilter !== "all" && item.kind !== kindFilter) return false;
			if (!term) return true;
			return `${item.name} ${item.id} ${item.description ?? ""}`
				.toLowerCase()
				.includes(term);
		});
	}, [kindFilter, rawCatalog, search, showNsfw]);

	const plugins = pluginsQuery.data?.data ?? [];

	const filteredPlugins = useMemo(() => {
		const term = search.trim().toLowerCase();
		if (!term) return plugins;
		return plugins.filter((p) =>
			`${p.name} ${p.id} ${p.description ?? ""}`.toLowerCase().includes(term),
		);
	}, [plugins, search]);

	const filteredSources = useMemo(() => {
		const term = search.trim().toLowerCase();
		if (!term) return sources;
		return sources.filter((s) =>
			`${s.name} ${s.id} ${s.description ?? ""}`.toLowerCase().includes(term),
		);
	}, [search, sources]);

	const handleInstallConfirm = useCallback(
		async (item: CatalogItemView, autoUpdate: boolean) => {
			setInstalling(true);
			try {
				const res = await installMarketplaceItem({
					repoId: item.repoId,
					kind: item.kind,
					id: item.id,
					autoUpdate,
					manifestUrl: item.manifestUrl,
					payloadUrl: item.payloadUrl,
					sha256: item.sha256,
				});
				if (!res.ok) {
					toast.error(res.error || t("marketplace.toast.installError"));
					return;
				}
				toast.success(t("marketplace.toast.installed", { name: item.name }));
				setInstallTarget(null);
				void loadCatalog();
				void loadSources();
				void queryClient.invalidateQueries({ queryKey: ["plugins"] });
			} catch (err) {
				toast.error(t("marketplace.errorPrefix", { error: String(err) }));
			} finally {
				setInstalling(false);
			}
		},
		[loadCatalog, loadSources, queryClient, t],
	);

	const handleOpenUpdate = useCallback(
		async (kind: string, id: string) => {
			try {
				const res = await previewMarketplaceUpdate(kind, id);
				if (!res.ok || !res.data) {
					toast.error(res.error || t("marketplace.toast.diffError"));
					return;
				}
				setUpdatePreview(res.data);
			} catch (err) {
				toast.error(t("marketplace.errorPrefix", { error: String(err) }));
			}
		},
		[t],
	);

	const handleApplyUpdate = useCallback(
		async (preview: UpdatePreviewResult, acceptPermissions: boolean) => {
			setApplyingUpdate(true);
			try {
				const res = await applyMarketplaceUpdate(
					preview.kind,
					preview.id,
					acceptPermissions,
				);
				if (!res.ok) {
					toast.error(res.error || t("marketplace.toast.updateError"));
					return;
				}
				toast.success(t("marketplace.toast.updated", { id: preview.id }));
				setUpdatePreview(null);
				void loadCatalog();
				void loadSources();
				void loadPendingUpdates();
				void queryClient.invalidateQueries({ queryKey: ["plugins"] });
			} catch (err) {
				toast.error(t("marketplace.errorPrefix", { error: String(err) }));
			} finally {
				setApplyingUpdate(false);
			}
		},
		[loadCatalog, loadPendingUpdates, loadSources, queryClient, t],
	);

	const handleUninstall = useCallback(
		async (kind: string, id: string) => {
			try {
				const res = await uninstallMarketplaceItem(kind, id);
				if (!res.ok) {
					toast.error(res.error || t("marketplace.toast.removeError"));
					return;
				}
				if (res.removed) {
					toast.success(t("marketplace.toast.removed", { id }));
					void loadCatalog();
					void loadSources();
					void queryClient.invalidateQueries({ queryKey: ["plugins"] });
				} else {
					toast.warning(t("marketplace.toast.localOrBundled"));
				}
			} catch (err) {
				toast.error(t("marketplace.errorPrefix", { error: String(err) }));
			}
		},
		[loadCatalog, loadSources, queryClient, t],
	);

	const handleToggleSource = useCallback(
		async (source: SourceInfo, enabled: boolean) => {
			try {
				if (enabled) await enableSourceFn({ data: source.id });
				else await disableSourceFn({ data: source.id });
				await loadSources();
			} catch (err) {
				toast.error(t("marketplace.errorPrefix", { error: String(err) }));
			}
		},
		[loadSources, t],
	);

	const handleHealthcheck = useCallback(
		async (sourceId: string) => {
			setCheckingSourceId(sourceId);
			try {
				const res = await runSourceHealthcheck(sourceId);
				if (res.data) {
					setHealthBySource((prev) => ({
						...prev,
						[sourceId]: res.data ?? null,
					}));
					if (res.data.cloudflareDetected) {
						toast.warning(
							res.data.suggestion || t("marketplace.toast.cloudflareDetected"),
						);
					}
				} else {
					toast.error(res.error || t("marketplace.toast.healthcheckFailed"));
				}
			} catch (err) {
				toast.error(t("marketplace.errorPrefix", { error: String(err) }));
			} finally {
				setCheckingSourceId(null);
			}
		},
		[t],
	);

	const handleAddRepo = async () => {
		if (!repoUrl.trim()) return;
		setAddingRepo(true);
		try {
			const res = await addMarketplaceRepo(repoUrl.trim());
			if (!res.ok) {
				toast.error(res.error || t("marketplace.toast.repoAddError"));
				return;
			}
			toast.success(t("marketplace.toast.repoAdded"));
			setRepoUrl("");
			await loadRepos();
			void loadCatalog();
		} catch (err) {
			toast.error(t("marketplace.errorPrefix", { error: String(err) }));
		} finally {
			setAddingRepo(false);
		}
	};

	const handleRemoveRepo = async (id: string) => {
		try {
			const res = await removeMarketplaceRepo(id);
			if (!res.ok) {
				toast.error(res.error || t("marketplace.toast.removeError"));
				return;
			}
			toast.success(t("marketplace.toast.repoRemoved"));
			void loadRepos();
			void loadCatalog();
		} catch (err) {
			toast.error(t("marketplace.errorPrefix", { error: String(err) }));
		}
	};

	const applyRepoAutoUpdate = async (
		repo: MarketplaceRepoRecord,
		next: boolean,
	) => {
		setSavingRepoAuto(true);
		try {
			const res = await setMarketplaceRepoAutoUpdate(repo.id, next);
			if (!res.ok) {
				toast.error(res.error || t("marketplace.toast.repoUpdateError"));
				return;
			}
			setRepos((prev) =>
				prev.map((r) => (r.id === repo.id ? { ...r, autoUpdate: next } : r)),
			);
			toast.success(
				next
					? t("marketplace.toast.repoAutoUpdateOn", { name: repo.name })
					: t("marketplace.toast.repoAutoUpdateOff", { name: repo.name }),
			);
		} catch (err) {
			toast.error(t("marketplace.errorPrefix", { error: String(err) }));
		} finally {
			setSavingRepoAuto(false);
		}
	};

	const handleToggleRepoAutoUpdate = (
		repo: MarketplaceRepoRecord,
		next: boolean,
	) => {
		if (!next) {
			void applyRepoAutoUpdate(repo, false);
			return;
		}
		setConfirmRepoAuto(repo);
	};

	const handleCheckUpdates = async () => {
		setCheckingUpdates(true);
		try {
			const res = await checkMarketplaceUpdates();
			if (res.ok) {
				const autoUpdated = res.autoUpdated ?? 0;
				const pending = res.pending?.length ?? 0;
				if (autoUpdated > 0 && pending > 0) {
					toast.success(
						t("marketplace.toast.updatesMixed", {
							auto: autoUpdated,
							pending,
						}),
					);
				} else if (autoUpdated > 0) {
					toast.success(
						t("marketplace.toast.updatesAuto", { count: autoUpdated }),
					);
				} else if (pending > 0) {
					toast.info(t("marketplace.toast.updatesPending", { count: pending }));
				} else {
					toast.success(t("marketplace.toast.upToDate"));
				}
				void loadCatalog();
				void loadSources();
				void loadPendingUpdates();
				void queryClient.invalidateQueries({ queryKey: ["plugins"] });
			} else {
				toast.error(res.error || t("marketplace.toast.checkError"));
			}
		} catch (err) {
			toast.error(t("marketplace.errorPrefix", { error: String(err) }));
		} finally {
			setCheckingUpdates(false);
		}
	};

	const handleExportBackup = async () => {
		try {
			const res = await exportExtensionsBackup();
			if (!res.ok || !res.data) {
				toast.error(res.error || t("marketplace.toast.exportError"));
				return;
			}
			const blob = new Blob([JSON.stringify(res.data, null, 2)], {
				type: "application/json",
			});
			const url = URL.createObjectURL(blob);
			const link = document.createElement("a");
			link.href = url;
			link.download = `waluna-backup-${new Date().toISOString().slice(0, 10)}.waluna-backup.json`;
			link.click();
			URL.revokeObjectURL(url);
			toast.success(t("marketplace.toast.backupExported"));
		} catch (err) {
			toast.error(t("marketplace.errorPrefix", { error: String(err) }));
		}
	};

	const handleBackupFileChange = async (
		event: ChangeEvent<HTMLInputElement>,
	) => {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (!file) return;
		try {
			const parsed = JSON.parse(await file.text()) as BackupBundle;
			const preview = await restoreExtensionsBackup(parsed, true);
			if (!preview.ok) {
				toast.error(preview.error || t("marketplace.toast.backupInvalid"));
				return;
			}
			setBackupBundle(parsed);
			setBackupPreview(preview);
		} catch (err) {
			toast.error(t("marketplace.toast.invalidFile", { error: String(err) }));
		}
	};

	const handleConfirmRestore = async () => {
		if (!backupBundle) return;
		setRestoringBackup(true);
		try {
			const res = await restoreExtensionsBackup(backupBundle, false);
			if (!res.ok) {
				toast.error(res.error || t("marketplace.toast.restoreError"));
				return;
			}
			toast.success(t("marketplace.toast.backupRestored"));
			setBackupBundle(null);
			setBackupPreview(null);
			void loadRepos();
			void loadSources();
			void queryClient.invalidateQueries({ queryKey: ["plugins"] });
		} catch (err) {
			toast.error(t("marketplace.errorPrefix", { error: String(err) }));
		} finally {
			setRestoringBackup(false);
		}
	};

	const mainTabs: Array<{
		id: MarketplaceTab;
		label: string;
		icon: typeof Package;
		count?: number;
	}> = [
		{
			id: "catalog",
			label: t("marketplace.tabs.catalog"),
			icon: Package,
			count: rawCatalog.filter((i) => showNsfw || !i.nsfw).length,
		},
		{
			id: "installed",
			label: t("marketplace.tabs.installed"),
			icon: Puzzle,
			count: plugins.length + sources.length,
		},
		{
			id: "auth",
			label: t("marketplace.tabs.auth"),
			icon: KeyRound,
			count: authGroups.length > 0 ? connectedAuthCount : undefined,
		},
		{
			id: "repos",
			label: t("marketplace.tabs.repos"),
			icon: FolderGit2,
			count: repos.length,
		},
		{
			id: "playground",
			label: t("marketplace.tabs.playground"),
			icon: Code2,
		},
	];

	const emptyCatalogParts = t("marketplace.emptyCatalog", { repo: "\0" }).split(
		"\0",
	);

	const isPlayground = tab === "playground";
	return (
		<div
			className={cn(
				"waluna-marketplace overflow-x-hidden bg-zinc-950 text-zinc-100",
				isPlayground
					? playgroundCustomHeight
						? "flex min-h-[calc(100dvh-var(--waluna-titlebar-height,0px))] flex-col pb-8"
						: "flex min-h-[calc(100dvh-var(--waluna-titlebar-height,0px)-1.5rem)] flex-col lg:h-[calc(100dvh-var(--waluna-titlebar-height,0px)-1.5rem)] lg:overflow-hidden"
					: "min-h-[calc(100dvh-var(--waluna-nav-space,5rem))] pb-6",
			)}
		>
			<main
				className={cn(
					"waluna-page-gutter mx-auto flex w-full max-w-[1440px] flex-col gap-4 pt-6",
					isPlayground &&
						(playgroundCustomHeight
							? "flex-1"
							: "min-h-0 flex-1 pb-1 lg:overflow-hidden"),
				)}
			>
				<header className="flex shrink-0 flex-wrap items-center justify-between gap-3">
					<h1 className="text-2xl font-semibold tracking-tight text-zinc-100">
						{t("nav.marketplace")}
					</h1>
					<div className="flex items-center gap-1.5">
						<button
							type="button"
							onClick={() => void handleExportBackup()}
							className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-zinc-950 px-3 text-xs font-semibold text-zinc-400 transition hover:bg-zinc-800/50 hover:text-zinc-100"
						>
							<Download className="size-3.5" />
							{t("marketplace.export")}
						</button>
						<button
							type="button"
							onClick={() => fileInputRef.current?.click()}
							className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-zinc-950 px-3 text-xs font-semibold text-zinc-400 transition hover:bg-zinc-800/50 hover:text-zinc-100"
						>
							<Upload className="size-3.5" />
							{t("marketplace.import")}
						</button>
						<input
							ref={fileInputRef}
							type="file"
							accept=".json,.waluna-backup.json"
							onChange={(e) => void handleBackupFileChange(e)}
							className="hidden"
						/>
					</div>
				</header>

				<div className="flex flex-wrap items-center gap-2">
					{mainTabs.map((item) => {
						const Icon = item.icon;
						const active = tab === item.id;
						return (
							<button
								key={item.id}
								type="button"
								onClick={() => setTab(item.id)}
								aria-pressed={active}
								data-active={active ? "true" : "false"}
								className={cn(
									"waluna-market-tab inline-flex h-10 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:translate-y-0",
									active
										? "translate-y-0 bg-zinc-800/80 text-zinc-100"
										: "bg-zinc-950 text-zinc-500 hover:-translate-y-0.5 hover:bg-zinc-800/50 hover:text-zinc-100",
								)}
							>
								<Icon className="size-4 shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]" />
								<span>{item.label}</span>
								{typeof item.count === "number" && (
									<span
										key={`${item.id}-${item.count}`}
										className={cn(
											"waluna-market-count rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
											active
												? "bg-zinc-300 text-zinc-950"
												: "bg-zinc-900 text-zinc-400",
										)}
									>
										{item.count}
									</span>
								)}
							</button>
						);
					})}

					{(tab === "catalog" ||
						(tab === "installed" &&
							(installedKind === "plugins" || sourcesView === "list"))) && (
						<div className="relative ml-auto w-48 sm:w-60">
							<Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-500" />
							<input
								type="text"
								value={search}
								onChange={(e) => setSearch(e.target.value)}
								placeholder={t("marketplace.searchPlaceholder")}
								aria-label={t("marketplace.filterAria")}
								className="waluna-market-search h-10 w-full rounded-lg bg-zinc-900/70 pl-8 pr-8 text-xs text-zinc-100 placeholder:text-zinc-500 transition-colors duration-200 hover:bg-zinc-900 focus:bg-zinc-900 focus:outline-none"
							/>
							{search && (
								<button
									type="button"
									onClick={() => setSearch("")}
									aria-label={t("marketplace.clearSearchAria")}
									className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-500 hover:text-zinc-100"
								>
									<X className="size-3.5" />
								</button>
							)}
						</div>
					)}
				</div>

				{availableUpdates.length > 0 && tab !== "playground" && (
					<div className="waluna-market-banner waluna-panel-enter flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/[0.03] px-4 py-2.5">
						<div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
							<span className="waluna-status-dot size-1.5 shrink-0 rounded-full bg-white" />
							<span className="truncate font-medium text-zinc-200">
								{availableUpdates
									.slice(0, 3)
									.map((u) => `${u.name} v${u.nextVersion}`)
									.join(" · ")}
								{availableUpdates.length > 3
									? ` +${availableUpdates.length - 3}`
									: ""}
							</span>
						</div>
						<button
							type="button"
							onClick={() => {
								const first = availableUpdates[0];
								if (first) void handleOpenUpdate(first.kind, first.id);
							}}
							className="h-7 shrink-0 rounded-lg bg-zinc-300 px-3 text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200"
						>
							{t("marketplace.update.action")}
						</button>
					</div>
				)}

				{tab === "catalog" && (
					<section key="tab-catalog" className="waluna-panel-enter space-y-3">
						<div className="flex flex-wrap items-center gap-1.5">
							{(
								[
									["all", t("marketplace.filter.all")],
									["plugin", t("marketplace.filter.plugins")],
									["source", t("marketplace.filter.sources")],
								] as const
							).map(([value, label]) => (
								<button
									key={value}
									type="button"
									onClick={() => setKindFilter(value)}
									data-active={kindFilter === value ? "true" : "false"}
									className={cn(
										"waluna-market-pill h-8 rounded-lg px-3 text-xs font-semibold transition-colors",
										kindFilter === value
											? "bg-zinc-800/80 text-zinc-100"
											: "bg-zinc-950 text-zinc-500 hover:bg-zinc-800/50 hover:text-zinc-100",
									)}
								>
									{label}
								</button>
							))}
							<button
								type="button"
								disabled={catalogLoading}
								onClick={() => void handleCheckUpdates()}
								className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-950 px-3 text-xs font-medium text-zinc-400 transition hover:bg-zinc-800/50 hover:text-zinc-100 disabled:opacity-50"
							>
								<RefreshCw
									className={cn("size-3.5", catalogLoading && "animate-spin")}
								/>
								{t("marketplace.refresh")}
							</button>
							<label
								htmlFor={nsfwId}
								className="flex cursor-pointer items-center gap-2 pl-2 text-xs text-zinc-500"
							>
								{t("marketplace.nsfw")}
								<Switch
									id={nsfwId}
									checked={showNsfw}
									onCheckedChange={setShowNsfw}
									aria-label={t("marketplace.showNsfwAria")}
								/>
							</label>
						</div>

						{catalogLoading && !catalogLoaded ? (
							<div className="flex items-center gap-2 py-12 text-xs text-zinc-500">
								<Loader2 className="size-3.5 animate-spin" />
								{t("common.loading")}
							</div>
						) : filteredCatalog.length === 0 ? (
							<div className="waluna-market-empty rounded-xl bg-white/[0.02] py-14 text-center text-xs text-zinc-500">
								{emptyCatalogParts[0]}
								<code className="font-mono text-zinc-400">
									gh:kyl8/waluna-extensions
								</code>
								{emptyCatalogParts[1]}
							</div>
						) : (
							<div className="space-y-1">
								{filteredCatalog.map((item, idx) => (
									<CatalogRow
										key={`${item.repoId}:${item.kind}:${item.id}`}
										item={item}
										index={idx}
										onInstall={setInstallTarget}
										onUpdate={(k, id) => void handleOpenUpdate(k, id)}
										onUninstall={(k, id) => void handleUninstall(k, id)}
									/>
								))}
							</div>
						)}
					</section>
				)}

				{tab === "installed" && (
					<section key="tab-installed" className="waluna-panel-enter space-y-3">
						<div className="flex flex-wrap items-center gap-1.5">
							<button
								type="button"
								onClick={() => setInstalledKind("plugins")}
								data-active={installedKind === "plugins" ? "true" : "false"}
								className={cn(
									"waluna-market-pill inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-semibold transition-colors",
									installedKind === "plugins"
										? "bg-zinc-800/80 text-zinc-100"
										: "bg-zinc-950 text-zinc-500 hover:bg-zinc-800/50 hover:text-zinc-100",
								)}
							>
								<Puzzle className="size-3.5" />
								{t("marketplace.filter.plugins")}
								<span
									key={`plugins-${plugins.length}`}
									className={cn(
										"waluna-market-count rounded-full px-1.5 py-0.5 text-[10px] tabular-nums",
										installedKind === "plugins"
											? "bg-zinc-300 text-zinc-950"
											: "bg-zinc-900 text-zinc-400",
									)}
								>
									{plugins.length}
								</span>
							</button>
							<button
								type="button"
								onClick={() => setInstalledKind("sources")}
								data-active={installedKind === "sources" ? "true" : "false"}
								className={cn(
									"waluna-market-pill inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-semibold transition-colors",
									installedKind === "sources"
										? "bg-zinc-800/80 text-zinc-100"
										: "bg-zinc-950 text-zinc-500 hover:bg-zinc-800/50 hover:text-zinc-100",
								)}
							>
								<Globe className="size-3.5" />
								{t("marketplace.filter.sources")}
								<span
									key={`sources-${sources.length}`}
									className={cn(
										"waluna-market-count rounded-full px-1.5 py-0.5 text-[10px] tabular-nums",
										installedKind === "sources"
											? "bg-zinc-300 text-zinc-950"
											: "bg-zinc-900 text-zinc-400",
									)}
								>
									{sources.length}
								</span>
							</button>

							{installedKind === "sources" && (
								<div className="ml-2 inline-flex items-center gap-0.5 rounded-lg bg-zinc-900/70 p-0.5">
									<button
										type="button"
										onClick={() => setSourcesView("list")}
										data-active={sourcesView === "list" ? "true" : "false"}
										className={cn(
											"waluna-market-pill h-8 rounded-md px-2.5 text-xs font-semibold transition-colors",
											sourcesView === "list"
												? "bg-zinc-800 text-zinc-100"
												: "text-zinc-500 hover:text-zinc-200",
										)}
									>
										{t("marketplace.sourcesView.list")}
									</button>
									<button
										type="button"
										onClick={() => setSourcesView("search")}
										data-active={sourcesView === "search" ? "true" : "false"}
										className={cn(
											"waluna-market-pill inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors",
											sourcesView === "search"
												? "bg-zinc-800 text-zinc-100"
												: "text-zinc-500 hover:text-zinc-200",
										)}
									>
										<Search className="size-3.5" />
										{t("marketplace.sourcesView.search")}
									</button>
								</div>
							)}

							<button
								type="button"
								disabled={reloadPlugins.isPending || sourcesLoading}
								onClick={() => {
									void Promise.all([
										reloadSourcesFn(),
										reloadPlugins.mutateAsync(),
									])
										.then(() => {
											toast.success(t("marketplace.toast.reloaded"));
											void loadSources();
											void loadPendingUpdates();
											if (catalogLoaded) void loadCatalog();
											void queryClient.invalidateQueries({
												queryKey: ["sources"],
											});
											void queryClient.invalidateQueries({
												queryKey: ["plugins"],
											});
										})
										.catch((err) => {
											toast.error(
												t("marketplace.toast.reloadError", {
													error: String(err),
												}),
											);
										});
								}}
								className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg bg-zinc-950 px-3 text-xs font-medium text-zinc-400 transition hover:bg-zinc-800/50 hover:text-zinc-100"
							>
								<RefreshCw
									className={cn(
										"size-3.5",
										(reloadPlugins.isPending || sourcesLoading) && "animate-spin",
									)}
								/>
								{t("marketplace.reload")}
							</button>
						</div>

						{installedKind === "plugins" ? (
							<div className="min-w-0 divide-y divide-white/[0.04]">
								{filteredPlugins.map((plugin) => (
									<PluginCard
										key={plugin.id}
										plugin={plugin}
										onEdit={handleEditPlugin}
									/>
								))}
								{!pluginsQuery.isLoading && filteredPlugins.length === 0 && (
									<p className="waluna-market-empty py-10 text-center text-xs text-zinc-500">
										{t("marketplace.emptyPlugins")}
									</p>
								)}
							</div>
						) : sourcesView === "search" ? (
							<Suspense
								fallback={
									<div className="flex items-center gap-2 py-10 text-xs text-zinc-500">
										<Loader2 className="size-3.5 animate-spin" />
										{t("common.loading")}
									</div>
								}
							>
								<UnifiedSearchPanel />
							</Suspense>
						) : sourcesLoading && !sourcesLoaded ? (
							<div className="flex items-center gap-2 py-10 text-xs text-zinc-500">
								<Loader2 className="size-3.5 animate-spin" />
								{t("common.loading")}
							</div>
						) : (
							<div key="installed-sources-list" className="min-w-0 space-y-1">
								{filteredSources.map((source, idx) => (
									<SourceRow
										key={source.id}
										source={source}
										index={idx}
										health={healthBySource[source.id]}
										checking={checkingSourceId === source.id}
										onHealthcheck={(id) => void handleHealthcheck(id)}
										onSettings={setSettingsSource}
										onLogs={(s) =>
											setLogsTarget({ kind: "source", id: s.id, name: s.name })
										}
										onEdit={handleEditSource}
										onUninstall={(id) => void handleUninstall("source", id)}
										onToggle={(s, checked) =>
											void handleToggleSource(s, checked)
										}
									/>
								))}
								{filteredSources.length === 0 && (
									<p className="waluna-market-empty py-10 text-center text-xs text-zinc-500">
										{t("marketplace.emptySources")}
									</p>
								)}
							</div>
						)}
					</section>
				)}

				{tab === "auth" && (
					<section key="tab-auth" className="waluna-panel-enter">
						<Suspense
							fallback={
								<div className="flex items-center gap-2 py-10 text-xs text-zinc-500">
									<Loader2 className="size-3.5 animate-spin" />
									{t("common.loading")}
								</div>
							}
						>
							<SourceAuthManager />
						</Suspense>
					</section>
				)}

				{tab === "repos" && (
					<section key="tab-repos" className="waluna-panel-enter space-y-4">
						<div className="flex flex-wrap items-center gap-2">
							<input
								type="text"
								value={repoUrl}
								onChange={(e) => setRepoUrl(e.target.value)}
								onKeyDown={(e) => {
									if (e.key === "Enter") void handleAddRepo();
								}}
								placeholder={t("marketplace.repos.placeholder")}
								className="h-10 min-w-[240px] flex-1 rounded-lg bg-zinc-900/70 px-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus:bg-zinc-900 focus:outline-none"
							/>
							<button
								type="button"
								disabled={addingRepo || !repoUrl.trim()}
								onClick={() => void handleAddRepo()}
								className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
							>
								<Plus className="size-3.5" />
								{t("marketplace.repos.add")}
							</button>
							<button
								type="button"
								disabled={checkingUpdates}
								onClick={() => void handleCheckUpdates()}
								className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-zinc-950 px-3 text-xs font-medium text-zinc-400 transition hover:bg-zinc-800/50 hover:text-zinc-100"
							>
								<RefreshCw
									className={cn("size-3.5", checkingUpdates && "animate-spin")}
								/>
								{t("marketplace.repos.checkUpdates")}
							</button>
						</div>

						{reposLoading && !reposLoaded ? (
							<div className="flex items-center gap-2 py-8 text-xs text-zinc-500">
								<Loader2 className="size-3.5 animate-spin" />
								{t("common.loading")}
							</div>
						) : repos.length === 0 ? (
							<p className="waluna-market-empty py-10 text-center text-xs text-zinc-500">
								{t("marketplace.repos.empty")}
							</p>
						) : (
							<div className="min-w-0 space-y-2">
								{repos.map((repo) => (
									<RepoCard
										key={repo.id}
										repo={repo}
										onRemove={(id) => void handleRemoveRepo(id)}
										onToggleAutoUpdate={handleToggleRepoAutoUpdate}
									/>
								))}
							</div>
						)}
					</section>
				)}

				{playgroundMounted && (
					<div
						className={cn(
							tab === "playground"
								? cn(
										"waluna-panel-enter flex flex-1 flex-col",
										!playgroundCustomHeight && "min-h-0 lg:overflow-hidden",
									)
								: "hidden",
						)}
					>
						<PlaygroundTab
							openExtensionRequest={editExtensionRequest}
							onCustomHeightChange={setPlaygroundCustomHeight}
							onInstalledExtensionApplied={(kind) => {
								if (kind === "plugin") {
									void queryClient.invalidateQueries({ queryKey: ["plugins"] });
								} else {
									void loadSources();
									void queryClient.invalidateQueries({ queryKey: ["sources"] });
								}
							}}
						/>
					</div>
				)}
			</main>

			<InstallPermissionsModal
				item={installTarget}
				installing={installing}
				onClose={() => setInstallTarget(null)}
				onConfirm={(item, autoUpdate) =>
					void handleInstallConfirm(item, autoUpdate)
				}
			/>
			<UpdateDiffModal
				preview={updatePreview}
				applying={applyingUpdate}
				onClose={() => setUpdatePreview(null)}
				onApply={(preview, accepted) =>
					void handleApplyUpdate(preview, accepted)
				}
			/>
			<BackupPreviewModal
				bundle={backupBundle}
				preview={backupPreview}
				restoring={restoringBackup}
				onClose={() => {
					setBackupBundle(null);
					setBackupPreview(null);
				}}
				onConfirm={() => void handleConfirmRestore()}
			/>
			{settingsSource && (
				<SourceSettingsModal
					sourceId={settingsSource.id}
					sourceName={settingsSource.name}
					open={Boolean(settingsSource)}
					onOpenChange={(open) => {
						if (!open) setSettingsSource(null);
					}}
				/>
			)}
			{logsTarget && (
				<ExtensionLogsModal
					kind={logsTarget.kind}
					id={logsTarget.id}
					name={logsTarget.name}
					open={Boolean(logsTarget)}
					onCleared={() => {
						if (logsTarget.kind === "source") void loadSources();
						else void queryClient.invalidateQueries({ queryKey: ["plugins"] });
					}}
					onOpenChange={(open) => {
						if (!open) setLogsTarget(null);
					}}
				/>
			)}
			<AutoUpdateConfirmDialog
				open={Boolean(confirmRepoAuto)}
				targetLabel={confirmRepoAuto?.name ?? ""}
				saving={savingRepoAuto}
				onClose={() => setConfirmRepoAuto(null)}
				onConfirm={async () => {
					if (!confirmRepoAuto) return;
					const target = confirmRepoAuto;
					setConfirmRepoAuto(null);
					await applyRepoAutoUpdate(target, true);
				}}
			/>
		</div>
	);
}
