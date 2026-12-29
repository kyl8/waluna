import {
	CalendarClock,
	CalendarDays,
	LayoutGrid,
	LayoutList,
	Radio,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type {
	CalendarTab,
	CalendarViewMode,
} from "../types/calendar.types";

const tabs = [
	{
		id: "episodes",
		labelKey: "calendar.tabs.episodes",
		icon: CalendarClock,
	},
	{ id: "releases", labelKey: "calendar.tabs.releases", icon: Radio },
] as const;

const viewModes = [
	{ id: "grid", labelKey: "calendar.view.grid", icon: LayoutGrid },
	{ id: "list", labelKey: "calendar.view.list", icon: LayoutList },
	{ id: "calendar", labelKey: "calendar.view.calendar", icon: CalendarDays },
] as const;

export function CalendarTabs({
	activeTab,
	viewMode,
	onTabChange,
	onViewModeChange,
}: {
	activeTab: CalendarTab;
	viewMode: CalendarViewMode;
	onTabChange: (tab: CalendarTab) => void;
	onViewModeChange: (view: CalendarViewMode) => void;
}) {
	const { t } = useI18n();
	return (
		<div className="flex w-full items-center gap-2 text-zinc-100 sm:w-auto sm:justify-end">
			<div className="inline-flex min-w-0 flex-1 items-center gap-1 rounded-xl bg-zinc-900/55 p-1 sm:flex-none">
				{tabs.map((tab) => {
					const Icon = tab.icon;
					const active = activeTab === tab.id;
					return (
						<button
							key={tab.id}
							type="button"
							onClick={() => onTabChange(tab.id)}
							className={cn(
								"inline-flex h-8 min-w-0 flex-1 items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100 sm:min-w-[116px] sm:flex-none",
								active
									? "bg-zinc-800/90 text-zinc-100"
									: "text-zinc-400 hover:bg-zinc-800/40 hover:text-zinc-100",
							)}
							aria-pressed={active}
						>
							<Icon className="size-3.5" aria-hidden="true" />
							{t(tab.labelKey)}
						</button>
					);
				})}
			</div>

			<fieldset className="m-0 inline-flex shrink-0 items-center gap-1 rounded-xl border-0 bg-zinc-900/55 p-1 shadow-none">
				<legend className="sr-only">{t("calendar.view.legend")}</legend>
				{viewModes.map((mode) => {
					const Icon = mode.icon;
					const active = viewMode === mode.id;
					const modeLabel = t("calendar.view.modeAria", {
						mode: t(mode.labelKey),
					});
					return (
						<button
							key={mode.id}
							type="button"
							onClick={() => onViewModeChange(mode.id)}
							className={cn(
								"inline-flex size-8 items-center justify-center rounded-lg text-zinc-500 transition-[background-color,color] duration-150 ease-out hover:bg-zinc-800/50 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100",
								active && "bg-zinc-800/90 text-zinc-100",
							)}
							aria-label={modeLabel}
							aria-pressed={active}
							title={modeLabel}
						>
							<Icon className="size-3.5" aria-hidden="true" />
						</button>
					);
				})}
			</fieldset>
		</div>
	);
}
