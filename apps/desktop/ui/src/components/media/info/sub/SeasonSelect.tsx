import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface SeasonSelectOption {
	number: number;
	name: string;
}

export function SeasonSelect({
	options,
	value,
	onValueChange,
	compact = false,
}: {
	options: SeasonSelectOption[];
	value: number;
	onValueChange: (season: number) => void;
	compact?: boolean;
}) {
	const { t } = useI18n();
	return (
		<Select
			value={String(value)}
			onValueChange={(nextValue) => onValueChange(Number(nextValue))}
		>
			<SelectTrigger
				aria-label={t("infoPage.selectSeasonAria")}
				className={cn(
					"waluna-overlay-font bg-[#111113]/90 text-zinc-100 shadow-none hover:bg-[#18181b] focus-visible:ring-white/15 data-[state=open]:bg-[#18181b]",
					compact
						? "h-10 w-28 rounded-xl border-transparent px-4 text-xs font-semibold hover:border-transparent focus-visible:border-transparent data-[state=open]:border-transparent"
						: "h-9 min-w-[8.5rem] rounded-xl border-transparent px-3.5 text-xs font-semibold hover:border-transparent focus-visible:border-transparent data-[state=open]:border-transparent",
				)}
			>
				<SelectValue />
			</SelectTrigger>
			<SelectContent
				position="popper"
				align={compact ? "start" : "end"}
				sideOffset={6}
				className="waluna-overlay-font min-w-[var(--radix-select-trigger-width)] rounded-xl border-0 bg-[#111113] p-1 text-zinc-100 shadow-2xl shadow-black/70"
			>
				{options.map((option) => (
					<SelectItem
						key={option.number}
						value={String(option.number)}
						className="rounded-lg py-2 text-xs font-medium text-zinc-300 focus:bg-white/10 focus:text-white data-[state=checked]:font-semibold data-[state=checked]:text-white"
					>
						{option.name}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}
