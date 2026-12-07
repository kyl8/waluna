import { CalendarClock, Radio } from "lucide-react";
import {
	type ContentViewMode,
	ViewModeToggle,
} from "@/components/ui/view-mode-toggle";
import { cn } from "@/lib/utils";
import type { CalendarTab } from "../types/calendar.types";

const tabs = [
	{ id: "releases", label: "Releases", icon: Radio },
	{ id: "episodes", label: "Episódios", icon: CalendarClock },
] as const;

export function CalendarTabs({
	activeTab,
	viewMode,
	onTabChange,
	onViewModeChange,
}: {
	activeTab: CalendarTab;
	viewMode: ContentViewMode;
	onTabChange: (tab: CalendarTab) => void;
	onViewModeChange: (view: ContentViewMode) => void;
}) {
	return (
		<div className="flex w-full items-center gap-2 text-zinc-100 sm:w-auto sm:justify-end">
			<div className="inline-flex min-w-0 flex-1 items-center gap-1 rounded-lg bg-zinc-900/70 p-1 sm:flex-none">
				{tabs.map((tab) => {
					const Icon = tab.icon;
					const active = activeTab === tab.id;
					return (
						<button
							key={tab.id}
							type="button"
							onClick={() => onTabChange(tab.id)}
							className={cn(
								"inline-flex h-8 min-w-0 flex-1 items-center justify-center gap-2 rounded-md px-3.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100 sm:min-w-[116px] sm:flex-none",
								active
									? "bg-zinc-800 text-zinc-100"
									: "text-zinc-400 hover:bg-zinc-800/40 hover:text-zinc-100",
							)}
							aria-pressed={active}
						>
							<Icon className="size-3.5" aria-hidden="true" />
							{tab.label}
						</button>
					);
				})}
			</div>
			<div className="shrink-0">
				<ViewModeToggle value={viewMode} onChange={onViewModeChange} />
			</div>
		</div>
	);
}
