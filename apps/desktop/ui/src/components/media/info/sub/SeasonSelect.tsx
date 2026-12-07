import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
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
	return (
		<Select
			value={String(value)}
			onValueChange={(nextValue) => onValueChange(Number(nextValue))}
		>
			<SelectTrigger
				aria-label="Selecionar temporada"
				className={cn(
					"bg-[#111113] text-zinc-100 shadow-none hover:bg-[#18181b] focus-visible:ring-white/5 data-[state=open]:bg-[#18181b]",
					compact
						? "h-10 w-28 rounded-xl border-transparent px-4 text-xs font-extrabold hover:border-transparent focus-visible:border-transparent data-[state=open]:border-transparent"
						: "h-9 min-w-[8.5rem] rounded-lg border-transparent px-3 text-sm font-bold hover:border-transparent focus-visible:border-transparent data-[state=open]:border-transparent",
				)}
			>
				<SelectValue />
			</SelectTrigger>
			<SelectContent
				position="popper"
				align={compact ? "start" : "end"}
				sideOffset={6}
				className="min-w-[var(--radix-select-trigger-width)] rounded-lg border-0 bg-[#111113] p-1 text-zinc-100 shadow-2xl shadow-black/70"
			>
				{options.map((option) => (
					<SelectItem
						key={option.number}
						value={String(option.number)}
						className="rounded-md py-2.5 text-sm font-semibold text-zinc-300 focus:bg-white/10 focus:text-white data-[state=checked]:text-white"
					>
						{option.name}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}
