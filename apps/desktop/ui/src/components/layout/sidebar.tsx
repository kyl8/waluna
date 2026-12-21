import { Link, useRouterState } from "@tanstack/react-router";
import {
	BookOpen,
	CalendarDays,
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
} from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { lazy, Suspense, useEffect, useState } from "react";
import { DropdownMenuContent } from "@/components/ui/dropdown-menu";
import { useIdleReady } from "@/hooks/useIdleReady";
import { usePluginUiSlots } from "@/hooks/usePluginUiSlots";
import { useActiveProfile } from "@/hooks/useProfiles";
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
	label: string;
	path: string;
};

const mainNavItems: SidebarItem[] = [
	{ label: "Home", icon: Home, path: "/" },
	{ label: "Explorar", icon: BookOpen, path: "/catalog" },
	{ label: "Biblioteca", icon: Library, path: "/library" },
	{ label: "Calendário", icon: CalendarDays, path: "/calendar" },
	{ label: "Torrents", icon: Download, path: "/torrents" },
	{ label: "Marketplace", icon: Puzzle, path: "/marketplace" },
];

const menuItemClass =
	"relative flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm outline-none data-[highlighted]:bg-accent aria-[current=page]:font-semibold";

export function BottomBar() {
	const [openSearch, setOpenSearch] = useState(false);
	const [openMagnet, setOpenMagnet] = useState(false);
	const { data: activeProfile } = useActiveProfile();
	const pluginUiReady = useIdleReady();
	const { data: pluginUiSlots } = usePluginUiSlots(pluginUiReady);

	const currentPath = useRouterState({
		select: (state) => state.location.pathname,
	});
	const pluginSidebarItems =
		pluginUiSlots?.data.filter((slot) => slot.kind === "sidebar.item") ?? [];
	const moreItems = [
		...mainNavItems.slice(3),
		{
			icon: UserRound,
			label: activeProfile?.name || "Perfis",
			path: "/profiles",
		},
		{ icon: Settings, label: "Ajustes", path: "/settings" },
	];
	const moreActive =
		moreItems.some((item) => isActivePath(currentPath, item.path)) ||
		pluginSidebarItems.some(
			(item) => item.route && isActivePath(currentPath, item.route),
		);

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

	return (
		<>
			<div className="waluna-bottom-dock">
				<div className="waluna-bottom-dock-handle" aria-hidden="true" />
				<nav
					aria-label="Navegação principal"
					className="waluna-bottom-bar grid w-full grid-cols-5 gap-0.5 rounded-full border border-border/70 bg-popover p-0.5 text-popover-foreground"
				>
					{mainNavItems.slice(0, 3).map((item) => (
						<DockLink
							key={item.path}
							item={item}
							active={isActivePath(currentPath, item.path)}
						/>
					))}
					<button
						type="button"
						onClick={() => setOpenSearch(true)}
						className={dockItemClass(false)}
						aria-label="Buscar"
						title="Buscar (Ctrl+K)"
					>
						<Search className="size-[18px]" aria-hidden="true" />
					</button>
					<DropdownMenu.Root modal={false}>
						<DropdownMenu.Trigger
							className={dockItemClass(moreActive)}
							aria-label="Mais"
							title="Mais"
						>
							<Ellipsis className="size-[18px]" aria-hidden="true" />
						</DropdownMenu.Trigger>
						<DropdownMenuContent
							side="top"
							align="end"
							sideOffset={14}
							className="w-56 rounded-xl p-1.5"
						>
							{moreItems.map((item) => (
								<DropdownMenu.Item key={item.path} asChild>
									<Link
										to={item.path}
										aria-current={
											isActivePath(currentPath, item.path) ? "page" : undefined
										}
										className={menuItemClass}
									>
										<item.icon className="size-4 shrink-0" aria-hidden="true" />
										<span className="truncate">{item.label}</span>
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
							<DropdownMenu.Item
								onSelect={() => setOpenMagnet(true)}
								className={menuItemClass}
								title="Magnet (Ctrl+M)"
							>
								<Magnet className="size-4" aria-hidden="true" />
								Abrir link magnet
							</DropdownMenu.Item>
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

function DockLink({ active, item }: { active: boolean; item: SidebarItem }) {
	const Icon = item.icon;
	return (
		<Link
			to={item.path}
			preload="intent"
			preloadDelay={250}
			aria-current={active ? "page" : undefined}
			aria-label={item.label}
			className={dockItemClass(active)}
			title={item.label}
		>
			<Icon className="size-[18px]" aria-hidden="true" />
		</Link>
	);
}

function dockItemClass(active: boolean) {
	return cn(
		"relative flex min-h-9 min-w-0 items-center justify-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [@media(pointer:coarse)]:min-h-11",
		active
			? "text-foreground after:pointer-events-none after:absolute after:bottom-1 after:left-1/2 after:size-0.5 after:-translate-x-1/2 after:rounded-full after:bg-current"
			: "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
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
