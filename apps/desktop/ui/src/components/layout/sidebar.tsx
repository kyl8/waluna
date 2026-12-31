import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
	BookOpen,
	CalendarDays,
	Check,
	ChevronRight,
	Download,
	Ellipsis,
	Globe,
	Home,
	Library,
	type LucideIcon,
	Magnet,
	PlayCircle,
	Puzzle,
	Search,
	Settings,
	UserRound,
	Users,
	X,
} from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { DropdownMenuContent } from "@/components/ui/dropdown-menu";
import { ProfileAvatarView } from "@/features/profiles/components/profile-avatar-view";
import { ProfileDisplayName } from "@/features/profiles/components/profile-display-name";
import { ProfileEffectOverlay } from "@/features/profiles/components/profile-effect-overlay";
import { ProfileNameplate } from "@/features/profiles/components/profile-nameplate";
import { computeProfileThemeTokens } from "@/features/profiles/utils/profile-theme";
import { useProfileCustomizationsEnabled } from "@/hooks/useProfileCustomizations";
import {
	prefetchProfileChunk,
	preloadProfilePrimaryMedia,
} from "@/features/profiles/hooks/usePreloadProfile";
import { useIdleReady } from "@/hooks/useIdleReady";
import { usePluginUiSlots } from "@/hooks/usePluginUiSlots";
import {
	prefetchCosmeticPacks,
	prefetchSettingsChunk,
	prefetchSettingsData,
} from "@/hooks/usePreloadSettings";
import {
	useActiveProfile,
	useProfileAnilistSync,
} from "@/hooks/useProfiles";
import { type TranslationKey, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const MagnetModal = lazy(() =>
	import("@/components/torrent/magnet-modal").then((module) => ({
		default: module.MagnetModal,
	})),
);
const AnimeSearchDialog = lazy(() =>
	import("./anime-search-dialog").then((module) => ({
		default: module.AnimeSearchDialog,
	})),
);

type SidebarItem = {
	icon: LucideIcon;
	labelKey: TranslationKey;
	path: string;
};

const mainNavItems: SidebarItem[] = [
	{ labelKey: "nav.home", icon: Home, path: "/" },
	{ labelKey: "nav.explore", icon: BookOpen, path: "/catalog" },
	{ labelKey: "nav.library", icon: Library, path: "/library" },
	{ labelKey: "nav.calendar", icon: CalendarDays, path: "/calendar" },
	{ labelKey: "nav.torrents", icon: Download, path: "/torrents" },
	{ labelKey: "nav.marketplace", icon: Puzzle, path: "/marketplace" },
];

const menuItemClass =
	"group/menu relative flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-zinc-300 outline-none transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.98] data-[highlighted]:bg-white/[0.07] data-[highlighted]:text-white aria-[current=page]:bg-white/[0.09] aria-[current=page]:font-semibold aria-[current=page]:text-white";

function AniListMiniIcon({ className }: { className?: string }) {
	return (
		<svg
			viewBox="0 0 24 24"
			fill="currentColor"
			className={className}
			aria-hidden="true"
		>
			<path d="M6.361 2.943 0 21.056h4.942l1.077-3.133H11.4l1.052 3.133H22.9c.71 0 1.1-.392 1.1-1.101V17.53c0-.71-.39-1.101-1.1-1.101h-6.483V4.045c0-.71-.392-1.102-1.101-1.102h-2.422c-.71 0-1.101.392-1.101 1.102v1.064l-.758-2.166zm2.324 5.948 1.688 5.018H7.144z" />
		</svg>
	);
}

export function BottomBar() {
	const { t } = useI18n();
	const queryClient = useQueryClient();
	const navigate = useNavigate();
	const [openSearch, setOpenSearch] = useState(false);
	const [openMagnet, setOpenMagnet] = useState(false);
	const [moreMenuOpen, setMoreMenuOpen] = useState(false);
	const { data: activeProfile } = useActiveProfile();
	const cosmeticsEnabled = useProfileCustomizationsEnabled();
	const sidebarThemeTokens = useMemo(
		() =>
			computeProfileThemeTokens(activeProfile?.profileTheme, cosmeticsEnabled),
		[activeProfile?.profileTheme, cosmeticsEnabled],
	);
	const pluginUiReady = useIdleReady();
	const { data: anilistSync } = useProfileAnilistSync(
		activeProfile?.id,
		pluginUiReady,
	);
	const { data: pluginUiSlots } = usePluginUiSlots(pluginUiReady);

	const currentPath = useRouterState({
		select: (state) => state.location.pathname,
	});
	const pluginSidebarItems =
		pluginUiSlots?.data.filter((slot) => slot.kind === "sidebar.item") ?? [];
	const navMoreItems = mainNavItems.slice(3);
	const moreActive =
		navMoreItems.some((item) => isActivePath(currentPath, item.path)) ||
		isActivePath(currentPath, "/profiles") ||
		isActivePath(currentPath, "/settings") ||
		pluginSidebarItems.some(
			(item) => item.route && isActivePath(currentPath, item.route),
		);

	const activeDockSlot = (() => {
		for (let i = 0; i < 3; i += 1) {
			if (isActivePath(currentPath, mainNavItems[i].path)) return i;
		}
		if (moreActive) return 4;
		return -1;
	})();

	useEffect(() => {
		const down = (event: KeyboardEvent) => {
			if (event.key === "k" && (event.metaKey || event.ctrlKey)) {
				event.preventDefault();
				setOpenSearch((open) => !open);
			}
			if (event.key === "m" && (event.metaKey || event.ctrlKey)) {
				event.preventDefault();
				setOpenMagnet((open) => !open);
			}
		};
		document.addEventListener("keydown", down);
		return () => document.removeEventListener("keydown", down);
	}, []);

	// Warm main route chunks + Settings/Cache data during browser idle time so switching tabs never
	// stalls on a Suspense boundary or shows "Carregando..." flashes.
	useEffect(() => {
		if (!pluginUiReady) return;
		const run = () => {
			void Promise.allSettled([
				import("@/features/home/components/DesktopHomeScreen"),
				import("@/features/catalog/components/DesktopCatalogScreen"),
				import("@/features/library/components/DesktopLibraryScreen"),
				import("@/features/calendar/components/EpisodeCalendar"),
				import("@/features/profiles/components/profile-experience"),
				import("@/routes/settings"),
			]);
			prefetchSettingsData(queryClient);
			prefetchCosmeticPacks(queryClient);
		};
		if (typeof window.requestIdleCallback === "function") {
			const id = window.requestIdleCallback(run, { timeout: 2500 });
			return () => window.cancelIdleCallback(id);
		}
		const timer = window.setTimeout(run, 1200);
		return () => window.clearTimeout(timer);
	}, [pluginUiReady, queryClient]);

	return (
		<>
			<div className="waluna-bottom-dock">
				<div className="waluna-bottom-dock-handle" aria-hidden="true" />
				<nav
					aria-label={t("nav.mainAria")}
					className="waluna-bottom-bar relative grid w-full grid-cols-5 items-center gap-1 rounded-[10px] bg-[#09090b] p-1.5 text-zinc-100 shadow-[0_14px_36px_rgba(0,0,0,0.88)] ring-1 ring-white/[0.07]"
				>
					{activeDockSlot >= 0 && (
						<span
							aria-hidden="true"
							className="waluna-dock-active-pill pointer-events-none absolute bottom-1.5 left-1.5 top-1.5 rounded-[7px] bg-white/[0.11]"
							style={{
								width: "calc((100% - 0.75rem - 1rem) / 5)",
								transform: `translate3d(calc(${activeDockSlot} * (100% + 0.25rem)), 0, 0)`,
							}}
						/>
					)}
					{mainNavItems.slice(0, 3).map((item) => (
						<DockLink
							key={item.path}
							item={item}
							label={t(item.labelKey)}
							active={isActivePath(currentPath, item.path)}
						/>
					))}
					<button
						type="button"
						onClick={() => setOpenSearch(true)}
						className={dockItemClass(false)}
						aria-label={t("nav.search")}
						title={t("nav.searchShortcut")}
					>
						<Search
							className="size-[18px] transition-transform duration-150 ease-out group-hover/dock:-translate-y-[1px] group-active/dock:scale-90"
							aria-hidden="true"
						/>
						<DockTooltip label={t("nav.search")} />
					</button>
					<DropdownMenu.Root
						modal={false}
						open={moreMenuOpen}
						onOpenChange={setMoreMenuOpen}
					>
						<DropdownMenu.Trigger
							className={dockItemClass(moreActive)}
							aria-label={t("nav.more")}
							title={t("nav.more")}
							onMouseEnter={() => {
								prefetchProfileChunk();
								prefetchSettingsData(queryClient);
								prefetchCosmeticPacks(queryClient);
								void preloadProfilePrimaryMedia(activeProfile);
							}}
						>
							<Ellipsis
								className="size-[18px] transition-transform duration-150 ease-out group-hover/dock:-translate-y-[1px] group-active/dock:scale-90"
								aria-hidden="true"
							/>
							<DockTooltip label={t("nav.more")} />
						</DropdownMenu.Trigger>
						<DropdownMenuContent
							side="top"
							align="end"
							sideOffset={14}
							style={
								sidebarThemeTokens.isThemed
									? {
											...sidebarThemeTokens.cssVars,
											backgroundImage: sidebarThemeTokens.rimGradient,
											padding: "1.5px",
										}
									: undefined
							}
							className={cn(
								"waluna-dock-menu relative w-64 overflow-hidden rounded-xl border-0 text-zinc-100 shadow-[0_24px_56px_rgba(0,0,0,0.92)]",
								!sidebarThemeTokens.isThemed &&
									"bg-[#09090b] p-2 ring-1 ring-white/[0.07]",
							)}
						>
							<div
								style={
									sidebarThemeTokens.isThemed
										? {
												backgroundImage: sidebarThemeTokens.bodyGradient,
												borderRadius: "calc(0.75rem - 1.5px)",
											}
										: undefined
								}
								className={cn(
									"relative overflow-hidden",
									sidebarThemeTokens.isThemed && "p-2",
								)}
							>
							<ProfileEffectOverlay
								effect={activeProfile?.profileEffect}
								active={moreMenuOpen}
								alwaysAnimate
								className="z-20"
							/>
							<ProfileNameplate
								nameplate={activeProfile?.nameplate}
								className="rounded-lg bg-white/[0.03] p-1"
							>
								<div className="flex items-center gap-1.5">
									<DropdownMenu.Item asChild>
										<Link
											to="/profiles"
											onMouseEnter={() => {
												prefetchProfileChunk();
												void preloadProfilePrimaryMedia(activeProfile);
											}}
											onFocus={() => {
												prefetchProfileChunk();
												void preloadProfilePrimaryMedia(activeProfile);
											}}
											onClick={() =>
												window.dispatchEvent(
													new CustomEvent("waluna:profiles-view", {
														detail: "profile",
													}),
												)
											}
											aria-current={
												isActivePath(currentPath, "/profiles")
													? "page"
													: undefined
											}
											className="group/profile flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 outline-none transition-[background-color,transform] duration-150 ease-out active:scale-[0.98] data-[highlighted]:bg-white/[0.07] aria-[current=page]:bg-white/[0.08]"
										>
											<ProfileAvatarView
												name={activeProfile?.name || "Perfil"}
												avatar={activeProfile?.avatar}
												accentColor={activeProfile?.accentColor}
												cosmetics={activeProfile?.cosmetics}
												decoration={activeProfile?.avatarDecoration}
												frameVariant="mini"
												size="xs"
												className="border-white/15"
											/>
											<div className="min-w-0 flex-1">
												<p className="truncate text-xs font-semibold">
													<ProfileDisplayName
														name={activeProfile?.name || t("nav.profiles")}
														nameStyle={activeProfile?.nameStyle}
													/>
												</p>
												<p className="mt-0.5 truncate text-[10.5px] text-zinc-400">
													{t("nav.myProfile")}
												</p>
											</div>
											<ChevronRight
												className="size-3.5 shrink-0 text-zinc-500 transition-transform duration-150 group-data-[highlighted]/profile:translate-x-0.5 group-data-[highlighted]/profile:text-zinc-200"
												aria-hidden="true"
											/>
										</Link>
									</DropdownMenu.Item>

								<DropdownMenu.Item asChild>
									<button
										type="button"
										onClick={() =>
											void navigate({
												to: "/library",
												search: { transfer: true },
											})
										}
										title={
											anilistSync?.linked
												? anilistSync.lastStatus === "auth_expired"
													? "Token do AniList expirado — clique para reconectar"
													: (anilistSync.pendingConflictCount ?? 0) > 0
														? `${anilistSync.pendingConflictCount} conflitos pendentes no AniList`
														: `AniList (${anilistSync.anilistUsername})`
												: "Sincronizar com AniList na biblioteca"
										}
										aria-label={
											anilistSync?.linked
												? "AniList sincronizado"
												: "Sincronizar com AniList"
										}
										className="relative inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-md bg-white/[0.03] px-2 text-zinc-300 outline-none transition-[background-color,color,transform] duration-150 active:scale-[0.96] data-[highlighted]:bg-white/[0.09] data-[highlighted]:text-white"
									>
										<AniListMiniIcon className="size-3.5 text-zinc-300" />
										{anilistSync?.linked ? (
											anilistSync.syncDirection === "both" ? (
												<span className="font-mono text-[11px] font-semibold text-zinc-100">
													⇄
												</span>
											) : anilistSync.syncDirection === "push" ? (
												<span className="font-mono text-[11px] font-semibold text-zinc-100">
													↑
												</span>
											) : anilistSync.syncDirection === "pull" ? (
												<span className="font-mono text-[11px] font-semibold text-zinc-100">
													↓
												</span>
											) : (
												<Check className="size-3 text-zinc-400" strokeWidth={2.5} />
											)
										) : (
											<X className="size-3 text-zinc-500" strokeWidth={2.5} />
										)}
										{anilistSync?.linked &&
											((anilistSync.pendingConflictCount ?? 0) > 0 ||
												anilistSync.lastStatus === "auth_expired") && (
												<span
													aria-hidden="true"
													className="absolute right-1 top-1 size-1.5 rounded-full bg-amber-400"
												/>
											)}
									</button>
								</DropdownMenu.Item>

								<DropdownMenu.Item asChild>
									<Link
										to="/profiles"
										search={{ view: "switch" }}
										onMouseEnter={prefetchProfileChunk}
										onFocus={prefetchProfileChunk}
										onClick={() =>
											window.dispatchEvent(
												new CustomEvent("waluna:profiles-view", {
													detail: "switch",
												}),
											)
										}
										title={t("nav.switchProfile")}
										aria-label={t("nav.switchProfile")}
										className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-md bg-white/[0.03] text-zinc-400 outline-none transition-[background-color,color,transform] duration-150 active:scale-[0.96] data-[highlighted]:bg-white/[0.09] data-[highlighted]:text-white"
									>
										<Users className="size-3.5" aria-hidden="true" />
									</Link>
								</DropdownMenu.Item>
							</div>
							</ProfileNameplate>

							<div className="my-2 h-px bg-white/[0.06]" />

							<div className="space-y-1">
								{navMoreItems.map((item) => (
									<DropdownMenu.Item key={item.path} asChild>
										<Link
											to={item.path}
											aria-current={
												isActivePath(currentPath, item.path)
													? "page"
													: undefined
											}
											className={menuItemClass}
										>
											<item.icon
												className="size-4 shrink-0 text-zinc-400 transition-transform duration-150 group-data-[highlighted]/menu:translate-x-0.5 group-data-[highlighted]/menu:text-zinc-100"
												aria-hidden="true"
											/>
											<span className="truncate">{t(item.labelKey)}</span>
										</Link>
									</DropdownMenu.Item>
								))}
								{pluginSidebarItems.map((item) => (
									<PluginSidebarLink
										key={`${item.pluginId}:${item.id}`}
										item={item}
										active={Boolean(
											item.route && isActivePath(currentPath, item.route),
										)}
									/>
								))}
							</div>

							<div className="my-2 h-px bg-white/[0.06]" />

							<div className="space-y-1">
								<DropdownMenu.Item
									onSelect={() => setOpenMagnet(true)}
									className={menuItemClass}
									title="Magnet (Ctrl+M)"
								>
									<Magnet
										className="size-4 shrink-0 text-zinc-400 transition-transform duration-150 group-data-[highlighted]/menu:translate-x-0.5 group-data-[highlighted]/menu:text-zinc-100"
										aria-hidden="true"
									/>
									<span className="flex-1 truncate">{t("nav.openMagnet")}</span>
									<kbd className="rounded bg-white/[0.05] px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
										Ctrl+M
									</kbd>
								</DropdownMenu.Item>
								<DropdownMenu.Item asChild>
									<Link
										to="/settings"
										preload="intent"
										onMouseEnter={() => {
											prefetchSettingsChunk();
											prefetchSettingsData(queryClient);
										}}
										onFocus={() => {
											prefetchSettingsChunk();
											prefetchSettingsData(queryClient);
										}}
										aria-current={
											isActivePath(currentPath, "/settings")
												? "page"
												: undefined
										}
										className={menuItemClass}
									>
										<Settings
											className="size-4 shrink-0 text-zinc-400 transition-transform duration-150 group-data-[highlighted]/menu:rotate-45 group-data-[highlighted]/menu:text-zinc-100"
											aria-hidden="true"
										/>
										<span className="truncate">{t("nav.settings")}</span>
									</Link>
								</DropdownMenu.Item>
							</div>
							</div>
						</DropdownMenuContent>
					</DropdownMenu.Root>
				</nav>
			</div>

			{openMagnet && (
				<Suspense fallback={null}>
					<MagnetModal open onOpenChange={setOpenMagnet} />
				</Suspense>
			)}
			{openSearch && (
				<Suspense fallback={null}>
					<AnimeSearchDialog open onOpenChange={setOpenSearch} />
				</Suspense>
			)}
		</>
	);
}

function PluginSidebarLink({
	active,
	item,
}: {
	active: boolean;
	item: {
		id: string;
		pluginId: string;
		label: string;
		title?: string | null;
		icon?: string | null;
		route?: string | null;
		event?: string | null;
		payload?: unknown;
		badge?: string | null;
	};
}) {
	const Icon = iconForPluginSlot(item.icon);
	const title = item.title || item.label;

	if (item.route?.startsWith("/")) {
		return (
			<DropdownMenu.Item asChild>
				<Link
					to={item.route as never}
					preload="intent"
					preloadDelay={250}
					aria-current={active ? "page" : undefined}
					className={menuItemClass}
					title={title}
				>
					<Icon className="size-4 shrink-0" aria-hidden="true" />
					<span className="truncate">{item.label}</span>
					{item.badge && <SidebarBadge value={item.badge} />}
				</Link>
			</DropdownMenu.Item>
		);
	}

	return (
		<DropdownMenu.Item
			className={menuItemClass}
			title={title}
			onSelect={() => {
				window.dispatchEvent(
					new CustomEvent("waluna:plugin-sidebar", {
						detail: {
							id: item.id,
							pluginId: item.pluginId,
							event: item.event,
							payload: item.payload,
						},
					}),
				);
			}}
		>
			<Icon className="size-4 shrink-0" aria-hidden="true" />
			<span className="truncate">{item.label}</span>
			{item.badge && <SidebarBadge value={item.badge} />}
		</DropdownMenu.Item>
	);
}

function DockLink({
	active,
	item,
	label,
}: {
	active: boolean;
	item: SidebarItem;
	label: string;
}) {
	const Icon = item.icon;
	return (
		<Link
			to={item.path}
			preload="intent"
			preloadDelay={40}
			aria-current={active ? "page" : undefined}
			aria-label={label}
			className={dockItemClass(active)}
			title={label}
		>
			<Icon
				className="size-[18px] transition-transform duration-150 ease-out group-hover/dock:-translate-y-[1px] group-active/dock:scale-90"
				aria-hidden="true"
			/>
			<DockTooltip label={label} />
		</Link>
	);
}

function DockTooltip({ label }: { label: string }) {
	return (
		<span
			aria-hidden="true"
			className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 translate-y-1 whitespace-nowrap rounded-md bg-[#121215] px-2 py-0.5 text-[10.5px] font-medium tracking-tight text-zinc-200 opacity-0 shadow-[0_6px_18px_rgba(0,0,0,0.65)] transition-[opacity,transform] duration-150 ease-out group-hover/dock:translate-y-0 group-hover/dock:opacity-100"
		>
			{label}
		</span>
	);
}

function dockItemClass(active: boolean) {
	return cn(
		"group/dock relative z-10 flex h-10 min-w-0 items-center justify-center rounded-[7px] outline-none transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.94] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/35 [@media(pointer:coarse)]:h-11",
		active
			? "text-white after:pointer-events-none after:absolute after:bottom-1 after:left-1/2 after:h-[2px] after:w-3.5 after:-translate-x-1/2 after:rounded-full after:bg-white"
			: "text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-100",
	);
}

function SidebarBadge({ value }: { value: string }) {
	return (
		<span className="ml-auto rounded-full bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">
			{value.slice(0, 3)}
		</span>
	);
}

function iconForPluginSlot(icon?: string | null): LucideIcon {
	switch ((icon || "").toLowerCase()) {
		case "book":
		case "library":
			return Library;
		case "download":
		case "downloads":
			return Download;
		case "globe":
		case "source":
		case "sources":
			return Globe;
		case "magnet":
			return Magnet;
		case "search":
			return Search;
		case "settings":
			return Settings;
		case "user":
		case "profile":
			return UserRound;
		case "play":
			return PlayCircle;
		default:
			return Puzzle;
	}
}

function isActivePath(currentPath: string, itemPath: string) {
	if (itemPath === "/") return currentPath === "/";
	if (
		itemPath === "/marketplace" &&
		(currentPath === "/plugins" ||
			currentPath.startsWith("/plugins/") ||
			currentPath === "/sources" ||
			currentPath.startsWith("/sources/"))
	) {
		return true;
	}
	return currentPath === itemPath || currentPath.startsWith(`${itemPath}/`);
}
