import { Check, ChevronDown, Search } from "lucide-react";
import { useMemo, useState } from "react";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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

/**
 * Single-value filter dropdown built on DropdownMenu (same primitive as the
 * working genre picker). Radix `Select` was not committing onValueChange here,
 * so this uses an explicit open-state + plain option buttons instead.
 */
export function FilterSelect({
	value,
	placeholder,
	options,
	anyLabel = "Qualquer",
	onChange,
	className,
}: FilterSelectProps) {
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
						"flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-sm font-medium text-zinc-400 transition-colors hover:bg-zinc-800/70 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-600 data-[active=true]:border-zinc-100/30 data-[active=true]:text-zinc-100",
						className,
					)}
				>
					<span className="truncate">
						{selected ? selected.label : placeholder}
					</span>
					<ChevronDown className="size-4 shrink-0 opacity-50" />
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent
				align="start"
				className="w-[--radix-dropdown-menu-trigger-width] min-w-[180px] rounded-lg border-zinc-800 bg-zinc-950 p-2 text-zinc-100 shadow-2xl"
			>
				{searchable && (
					<div className="relative mb-2">
						<Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
						<input
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							onKeyDown={(e) => e.stopPropagation()}
							placeholder="Buscar..."
							className="h-9 w-full rounded-md border border-zinc-800 bg-zinc-900 pl-8 pr-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-700 focus:outline-none"
						/>
					</div>
				)}

				<div className="ep-scrollbar max-h-64 overflow-y-auto pr-1">
					<Option
						label={anyLabel}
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
							Nada encontrado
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
			className={[
				"flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm transition-colors",
				active
					? "bg-zinc-100 text-zinc-950"
					: muted
						? "text-zinc-500 hover:bg-zinc-800 hover:text-zinc-100"
						: "text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100",
			].join(" ")}
		>
			<span className="truncate">{label}</span>
			{active && <Check className="size-4 shrink-0" />}
		</button>
	);
}
