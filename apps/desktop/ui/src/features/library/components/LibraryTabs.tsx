import type { LucideIcon } from "lucide-react";
import {
	ArrowDownUp,
	BarChart3,
	CheckCircle2,
	ChevronDown,
	Download,
	Heart,
	History,
	ListPlus,
	PauseCircle,
	Play,
	Search,
	Tv,
	X,
	XCircle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { ViewModeToggle } from "@/components/ui/view-mode-toggle";
import { cn } from "@/lib/utils";
import type { LibrarySort } from "@/server/library";
import type { LibraryTab, ViewMode } from "../types/library.types";

const primaryTabs: Array<{ id: LibraryTab; label: string; icon: LucideIcon }> =
	[
		{ id: "continue", label: "Continuar", icon: Play },
		{ id: "planned", label: "Planejados", icon: ListPlus },
		{ id: "history", label: "Histórico", icon: History },
	];

const overflowTabs: Array<{
	id: LibraryTab;
	label: string;
	icon: LucideIcon;
	hideCount?: boolean;
}> = [
	{ id: "watching", label: "Assistindo", icon: Tv },
	{ id: "completed", label: "Completos", icon: CheckCircle2 },
	{ id: "paused", label: "Pausados", icon: PauseCircle },
	{ id: "dropped", label: "Dropados", icon: XCircle },
	{ id: "favorites", label: "Favoritos", icon: Heart },
	{ id: "stats", label: "Estatísticas", icon: BarChart3, hideCount: true },
];

const sortOptions: Array<{ value: LibrarySort; label: string }> = [
	{ value: "recent", label: "Recentes" },
	{ value: "score", label: "Nota" },
	{ value: "title", label: "A–Z" },
	{ value: "progress", label: "Progresso" },
];

interface LibraryTabsProps {
	activeTab: LibraryTab;
	counts: Record<LibraryTab, number>;
	onTabChange: (tab: LibraryTab) => void;
	onViewModeChange: (viewMode: ViewMode) => void;
	viewMode: ViewMode;
	search: string;
	onSearchChange: (value: string) => void;
	sort: LibrarySort;
	onSortChange: (value: LibrarySort) => void;
	onOpenTransfer: () => void;
}

export function LibraryTabs({
	activeTab,
	counts,
	onTabChange,
	onViewModeChange,
	viewMode,
	search,
	onSearchChange,
	sort,
	onSortChange,
	onOpenTransfer,
}: LibraryTabsProps) {
	const [menuOpen, setMenuOpen] = useState(false);
	const menuRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		if (!menuOpen) return;
		const onMouseDown = (event: MouseEvent) => {
			if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
				setMenuOpen(false);
			}
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") setMenuOpen(false);
		};
		document.addEventListener("mousedown", onMouseDown);
		document.addEventListener("keydown", onKeyDown);
		return () => {
			document.removeEventListener("mousedown", onMouseDown);
			document.removeEventListener("keydown", onKeyDown);
		};
	}, [menuOpen]);

	const activeOverflow = overflowTabs.find((tab) => tab.id === activeTab);
	const showCatalogControls = activeTab !== "history" && activeTab !== "stats";

	return (
		<div className="flex flex-wrap items-center gap-2 text-zinc-100">
			{primaryTabs.map((tab) => {
				const Icon = tab.icon;
				const active = activeTab === tab.id;
				return (
					<button
						key={tab.id}
						type="button"
						onClick={() => onTabChange(tab.id)}
						className={cn(
							"group/tab inline-flex h-10 min-w-0 transform-gpu items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-none active:scale-[0.98]",
							active
								? "translate-y-0 bg-zinc-800/85 text-zinc-100"
								: "bg-zinc-950 text-zinc-500 hover:-translate-y-0.5 hover:bg-zinc-800/50 hover:text-zinc-100",
						)}
						aria-pressed={active}
					>
						<Icon
							className={cn(
								"size-4 shrink-0 transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
								active ? "scale-105" : "group-hover/tab:scale-105",
							)}
						/>
						<span>{tab.label}</span>
						<span
							className={cn(
								"rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums transition-colors duration-150",
								active
									? "bg-zinc-100 text-zinc-950"
									: "bg-zinc-900 text-zinc-400",
							)}
						>
							{counts[tab.id]}
						</span>
					</button>
				);
			})}

			<div ref={menuRef} className="relative">
				<button
					type="button"
					onClick={() => setMenuOpen((prev) => !prev)}
					aria-expanded={menuOpen}
					aria-haspopup="menu"
					aria-label="Mais seções da biblioteca"
					className={cn(
						"inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-none",
						activeOverflow || menuOpen
							? "bg-zinc-800/80 text-zinc-100"
							: "bg-zinc-950 text-zinc-500 hover:-translate-y-0.5 hover:bg-zinc-800/50 hover:text-zinc-100",
					)}
				>
					{activeOverflow && (
						<>
							<activeOverflow.icon className="size-4 shrink-0" />
							<span>{activeOverflow.label}</span>
							{!activeOverflow.hideCount && (
								<span className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-zinc-950">
									{counts[activeOverflow.id]}
								</span>
							)}
						</>
					)}
					<ChevronDown
						className={cn(
							"size-4 transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
							menuOpen && "rotate-180",
						)}
					/>
				</button>

				{menuOpen && (
					<div
						role="menu"
						className="waluna-library-popover absolute left-0 top-full z-[260] mt-2 flex w-52 flex-col gap-1 rounded-xl bg-zinc-950 p-2 shadow-2xl"
					>
						{overflowTabs.map((tab, idx) => {
							const Icon = tab.icon;
							const active = activeTab === tab.id;
							const isStats = tab.id === "stats";
							return (
								<div key={tab.id} className="waluna-popup-item">
									{isStats && idx > 0 && (
										<div className="mx-1.5 my-1.5 h-px bg-zinc-800/70" />
									)}
									<button
										type="button"
										role="menuitem"
										onClick={() => {
											onTabChange(tab.id);
											setMenuOpen(false);
										}}
										className={cn(
											"flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors",
											active
												? "bg-zinc-800/80 text-zinc-100"
												: "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-100",
										)}
									>
										<span className="flex items-center gap-2.5">
											<Icon className="size-3.5 shrink-0" />
											<span>{tab.label}</span>
										</span>
										{!tab.hideCount && (
											<span
												className={cn(
													"rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
													active
														? "bg-zinc-100 text-zinc-950"
														: "bg-zinc-900 text-zinc-400",
												)}
											>
												{counts[tab.id]}
											</span>
										)}
									</button>
								</div>
							);
						})}
					</div>
				)}
			</div>

			<div className="ml-auto flex flex-wrap items-center gap-2">
				{activeTab !== "stats" && (
					<div className="relative w-44 sm:w-52">
						<Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-500" />
						<input
							type="text"
							value={search}
							onChange={(event) => onSearchChange(event.target.value)}
							placeholder="Buscar..."
							aria-label="Filtrar biblioteca por título"
							className="h-10 w-full rounded-lg bg-zinc-950 pl-8 pr-8 text-xs text-zinc-100 placeholder:text-zinc-500 transition-colors hover:bg-zinc-900/70 focus:bg-zinc-900 focus:outline-none"
						/>
						{search && (
							<button
								type="button"
								onClick={() => onSearchChange("")}
								className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-500 hover:text-zinc-100"
								aria-label="Limpar busca"
							>
								<X className="size-3.5" />
							</button>
						)}
					</div>
				)}

				{showCatalogControls && (
					<Select
						value={sort}
						onValueChange={(value) => onSortChange(value as LibrarySort)}
					>
						<SelectTrigger
							aria-label="Ordenar biblioteca"
							className="h-10 gap-2 rounded-lg border-0 bg-zinc-950 px-3 text-xs font-semibold text-zinc-400 shadow-none transition-colors hover:bg-zinc-800/50 hover:text-zinc-100 focus-visible:ring-0 data-[state=open]:bg-zinc-800/80 data-[state=open]:text-zinc-100"
						>
							<ArrowDownUp className="size-3.5 text-zinc-500" />
							<SelectValue />
						</SelectTrigger>
						<SelectContent
							position="popper"
							align="end"
							className="waluna-library-popover border-0 bg-zinc-950 text-zinc-100 shadow-2xl data-[state=open]:animate-none data-[state=closed]:animate-none"
						>
							{sortOptions.map((option) => (
								<SelectItem
									key={option.value}
									value={option.value}
									className="rounded-md text-xs text-zinc-300 focus:bg-zinc-800/80 focus:text-white"
								>
									{option.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				)}

				<button
					type="button"
					onClick={onOpenTransfer}
					className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-zinc-950 px-3 text-xs font-semibold text-zinc-400 transition-[background-color,color] duration-150 hover:bg-zinc-800/50 hover:text-zinc-100 focus-visible:outline-none"
				>
					<Download className="size-3.5 shrink-0" />
					<span>Importar / Backup</span>
				</button>

				{showCatalogControls && (
					<ViewModeToggle value={viewMode} onChange={onViewModeChange} />
				)}
			</div>
		</div>
	);
}
