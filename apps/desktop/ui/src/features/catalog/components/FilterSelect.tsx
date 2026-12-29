import { Check, ChevronDown, Search } from "lucide-react";
import { useMemo, useState } from "react";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface FilterSelectOption {
	value: string;
	label: string;
}

interface FilterSelectProps {
	value?: string;
	placeholder: string;
	options: readonly FilterSelectOption[];
	anyLabel?: string;
	onChange: (value: string | undefined) => void;
	className?: string;
}

export function FilterSelect({
	value,
	placeholder,
	options,
	anyLabel,
	onChange,
	className,
}: FilterSelectProps) {
	const { t } = useI18n();
	const resolvedAnyLabel = anyLabel ?? t("catalog.advanced.any");
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const selected = value ? options.find((o) => o.value === value) : undefined;
	const searchable = options.length > 10;

	const filtered = useMemo(() => {
		const q = query.trim().toLowerCase();
		if (!q) return options;
		return options.filter((o) => o.label.toLowerCase().includes(q));
	}, [options, query]);

	const pick = (next: string | undefined) => {
		onChange(next);
		setOpen(false);
		setQuery("");
	};

	return (
		<DropdownMenu open={open} onOpenChange={setOpen}>
			<DropdownMenuTrigger asChild>
				<button
					type="button"
					data-active={value ? "true" : undefined}
					className={cn(
						"flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-xl bg-zinc-900/90 px-3 text-xs font-medium text-zinc-400 transition-[background-color,color] duration-150 hover:bg-zinc-800/90 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/20 data-[active=true]:bg-white/[0.1] data-[active=true]:text-zinc-100",
						className,
					)}
				>
					<span className="truncate">
						{selected ? selected.label : placeholder}
					</span>
					<ChevronDown className="size-3.5 shrink-0 opacity-50" />
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent
				align="start"
				className="w-[--radix-dropdown-menu-trigger-width] min-w-[176px] rounded-xl border-0 bg-[#121215] p-1.5 text-zinc-100 shadow-[0_20px_50px_rgba(0,0,0,0.92)] ring-1 ring-white/[0.06]"
			>
				{searchable && (
					<div className="relative mb-1.5">
						<Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-zinc-500" />
						<input
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							onKeyDown={(e) => e.stopPropagation()}
							placeholder={t("catalog.selectSearchPlaceholder")}
							className="h-8 w-full rounded-lg bg-white/[0.05] pl-8 pr-2 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:bg-white/[0.09]"
						/>
					</div>
				)}

				<div className="player-settings-scrollbar max-h-60 space-y-0.5 overflow-y-auto pr-0.5">
					<Option
						label={resolvedAnyLabel}
						active={!value}
						muted
						onClick={() => pick(undefined)}
					/>
					{filtered.map((option) => (
						<Option
							key={option.value}
							label={option.label}
							active={value === option.value}
							onClick={() => pick(option.value)}
						/>
					))}
					{filtered.length === 0 && (
						<p className="px-2 py-3 text-center text-xs text-zinc-500">
							{t("catalog.nothingFound")}
						</p>
					)}
				</div>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function Option({
	label,
	active,
	muted,
	onClick,
}: {
	label: string;
	active: boolean;
	muted?: boolean;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			className={cn(
				"flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors",
				active
					? "bg-zinc-300 font-semibold text-zinc-950"
					: muted
						? "text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200"
						: "text-zinc-300 hover:bg-white/[0.06] hover:text-white",
			)}
		>
			<span className="truncate">{label}</span>
			{active && <Check className="size-3.5 shrink-0" />}
		</button>
	);
}
