import type { LucideIcon } from "lucide-react";
import { Heart, History, ListPlus } from "lucide-react";
import { ViewModeToggle } from "@/components/ui/view-mode-toggle";
import { cn } from "@/lib/utils";
import type { LibraryTab, ViewMode } from "../types/library.types";

const tabs: Array<{ id: LibraryTab; label: string; icon: LucideIcon }> = [
	{ id: "history", label: "Histórico", icon: History },
	{ id: "favorites", label: "Favoritos", icon: Heart },
	{ id: "planned", label: "Planejados", icon: ListPlus },
];

interface LibraryTabsProps {
	activeTab: LibraryTab;
	counts: Record<LibraryTab, number>;
	onTabChange: (tab: LibraryTab) => void;
	onViewModeChange: (viewMode: ViewMode) => void;
	viewMode: ViewMode;
}

export function LibraryTabs({
	activeTab,
	counts,
	onTabChange,
	onViewModeChange,
	viewMode,
}: LibraryTabsProps) {
	return (
		<div className="flex flex-wrap items-center gap-2 text-zinc-100">
			{tabs.map((tab) => {
				const Icon = tab.icon;
				const active = activeTab === tab.id;
				return (
					<button
						key={tab.id}
						type="button"
						onClick={() => onTabChange(tab.id)}
						className={cn(
							"inline-flex min-w-0 flex-1 basis-[calc(50%_-_0.25rem)] items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-[background-color,color,transform] duration-150 ease-out focus-visible:outline-none active:translate-y-0 sm:min-w-[132px] sm:flex-none sm:basis-auto",
							active
								? "translate-y-0 bg-zinc-800/80 text-zinc-100"
								: "bg-zinc-950 text-zinc-500 hover:-translate-y-0.5 hover:bg-zinc-800/50 hover:text-zinc-100",
						)}
						aria-pressed={active}
					>
						<Icon className="size-4" />
						{tab.label}
						<span
							className={cn(
								"rounded-full px-1.5 py-0.5 text-[11px] font-semibold",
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
			<div className="sm:ml-1">
				<ViewModeToggle value={viewMode} onChange={onViewModeChange} />
			</div>
		</div>
	);
}
