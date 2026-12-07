import { Loader2, RotateCcw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";

export type PluginFilter = "all" | "active" | "disabled" | "error";

interface PluginsHeaderProps {
	count: number;
	activeCount: number;
	disabledCount: number;
	errorCount: number;
	filter: PluginFilter;
	search: string;
	onFilterChange: (filter: PluginFilter) => void;
	onSearchChange: (value: string) => void;
	onReload: () => void;
	reloading: boolean;
}

const FILTER_OPTIONS: Array<{ id: PluginFilter; label: string }> = [
	{ id: "all", label: "Todos" },
	{ id: "active", label: "Ativos" },
	{ id: "disabled", label: "Desativados" },
	{ id: "error", label: "Com erro" },
];

export function PluginsHeader({
	count,
	activeCount,
	disabledCount,
	errorCount,
	filter,
	search,
	onFilterChange,
	onSearchChange,
	onReload,
	reloading,
}: PluginsHeaderProps) {
	const countByFilter: Record<PluginFilter, number> = {
		all: count,
		active: activeCount,
		disabled: disabledCount,
		error: errorCount,
	};

	return (
		<header className="space-y-5">
			<div className="flex flex-wrap items-baseline justify-between gap-4">
				<div>
					<h1 className="text-2xl font-semibold tracking-tight text-zinc-50">
						Plugins
					</h1>
					<p className="mt-1 text-xs text-zinc-500">
						{activeCount} ativo{activeCount === 1 ? "" : "s"} · {disabledCount}{" "}
						desativado{disabledCount === 1 ? "" : "s"}
						{errorCount > 0 && (
							<span className="ml-2 font-medium text-red-400">
								· {errorCount} com erro
							</span>
						)}
					</p>
				</div>
				<Button
					variant="ghost"
					size="sm"
					onClick={onReload}
					disabled={reloading}
					className="h-8 gap-1.5 rounded-lg bg-white/[0.04] px-3 text-xs font-medium text-zinc-300 hover:bg-white/[0.08] hover:text-zinc-100"
				>
					{reloading ? (
						<Loader2 className="h-3.5 w-3.5 animate-spin" />
					) : (
						<RotateCcw className="h-3.5 w-3.5" />
					)}
					Recarregar plugins
				</Button>
			</div>

			<div className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex flex-wrap items-center gap-1">
					{FILTER_OPTIONS.map((option) => {
						const itemCount = countByFilter[option.id];
						if (option.id === "error" && itemCount === 0 && filter !== "error")
							return null;
						const active = filter === option.id;
						return (
							<button
								key={option.id}
								type="button"
								onClick={() => onFilterChange(option.id)}
								className={
									active
										? "inline-flex items-center gap-1.5 rounded-lg bg-white/[0.08] px-3 py-1.5 text-xs font-medium text-zinc-100 transition"
										: "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-500 transition hover:bg-white/[0.04] hover:text-zinc-200"
								}
							>
								<span>{option.label}</span>
								<span className="text-[11px] tabular-nums text-zinc-500">
									{itemCount}
								</span>
							</button>
						);
					})}
				</div>

				<div className="relative w-full sm:w-64">
					<Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-zinc-600" />
					<input
						type="search"
						value={search}
						onChange={(e) => onSearchChange(e.target.value)}
						placeholder="Filtrar plugins..."
						aria-label="Filtrar plugins"
						className="h-8 w-full rounded-lg bg-white/[0.04] pl-8 pr-3 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none transition focus:bg-white/[0.07]"
					/>
				</div>
			</div>
		</header>
	);
}
