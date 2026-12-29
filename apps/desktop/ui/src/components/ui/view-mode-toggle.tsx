import { LayoutGrid, LayoutList } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export const contentViewModeValues = ["grid", "list"] as const;
export type ContentViewMode = (typeof contentViewModeValues)[number];

const modes = [
	{ id: "grid", labelKey: "layout.viewMode.grid" as const, icon: LayoutGrid },
	{ id: "list", labelKey: "layout.viewMode.list" as const, icon: LayoutList },
] as const;

export function ViewModeToggle({
	value,
	onChange,
}: {
	value: ContentViewMode;
	onChange: (value: ContentViewMode) => void;
}) {
	const { t } = useI18n();
	return (
		<fieldset className="m-0 inline-flex min-w-0 gap-1 rounded-lg border-0 bg-zinc-950 p-1 shadow-none">
			<legend className="sr-only">{t("layout.viewMode.legend")}</legend>
			{modes.map((mode) => {
				const Icon = mode.icon;
				const active = value === mode.id;
				const label = t(mode.labelKey);
				return (
					<button
						key={mode.id}
						type="button"
						onClick={() => onChange(mode.id)}
						className={cn(
							"inline-flex size-8 items-center justify-center rounded-md text-zinc-500 transition-[background-color,color] duration-150 ease-out hover:bg-zinc-800/50 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100",
							active && "bg-zinc-800/80 text-zinc-100",
						)}
						aria-label={t("layout.viewMode.modeAria", { mode: label })}
						aria-pressed={active}
						title={t("layout.viewMode.modeAria", { mode: label })}
					>
						<Icon className="size-3.5" />
					</button>
				);
			})}
		</fieldset>
	);
}
