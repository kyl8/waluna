import { Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { SourceIcon } from "@/components/sources/source-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { SourceInfo } from "@/server/sources";

const FILTER_THRESHOLD = 7;

export function SourceTabs({
	loading,
	sources,
	selectedId,
	onSelect,
}: {
	loading: boolean;
	sources: SourceInfo[];
	selectedId?: string;
	onSelect: (id: string) => void;
}) {
	const [query, setQuery] = useState("");
	const showFilter = !loading && sources.length >= FILTER_THRESHOLD;

	const filteredSources = useMemo(() => {
		const term = query.trim().toLowerCase();
		if (!term) return sources;
		return sources.filter(
			(source) =>
				source.name.toLowerCase().includes(term) ||
				source.id.toLowerCase().includes(term),
		);
	}, [query, sources]);

	if (loading) {
		return (
			<aside
				aria-label="Fontes"
				className="flex shrink-0 gap-2 px-4 py-2 sm:w-[216px] sm:flex-col sm:px-3"
			>
				{["a", "b", "c", "d"].map((slot) => (
					<Skeleton key={slot} width="100%" height={36} borderRadius={8} />
				))}
			</aside>
		);
	}

	return (
		<aside
			aria-label="Fontes"
			className="flex shrink-0 flex-col sm:min-h-0 sm:w-[216px]"
		>
			{showFilter && (
				<div className="hidden shrink-0 px-3 pt-2 pb-1.5 sm:block">
					<div className="flex h-8 items-center gap-2 rounded-lg bg-zinc-900/60 px-2.5 focus-within:bg-zinc-900">
						<Search className="size-3.5 shrink-0 text-zinc-500" />
						<input
							type="text"
							value={query}
							onChange={(event) => setQuery(event.target.value)}
							placeholder="Buscar..."
							aria-label="Filtrar fonte"
							className="min-w-0 flex-1 bg-transparent text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
						/>
						{query && (
							<button
								type="button"
								aria-label="Limpar filtro"
								onClick={() => setQuery("")}
								className="text-zinc-500 hover:text-zinc-200"
							>
								<X className="size-3" />
							</button>
						)}
					</div>
				</div>
			)}

			<div
				className={cn(
					"episode-source-scrollbar flex gap-1.5 overflow-x-auto px-4 py-2",
					"sm:min-h-0 sm:flex-1 sm:flex-col sm:gap-1 sm:overflow-x-hidden sm:overflow-y-auto sm:px-3 sm:py-2",
				)}
			>
				{filteredSources.length === 0 ? (
					<p className="px-2 py-4 text-center text-xs text-zinc-600">
						Sem resultados
					</p>
				) : (
					filteredSources.map((source) => {
						const active = selectedId === source.id;
						return (
							<button
								key={source.id}
								type="button"
								onClick={() => onSelect(source.id)}
								aria-pressed={active}
								title={source.name}
								className={cn(
									"group flex h-9 shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left text-xs font-semibold transition-colors",
									"focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-500 sm:w-full",
									active
										? "bg-zinc-800/80 text-white"
										: "bg-transparent text-zinc-500 hover:bg-zinc-900/70 hover:text-zinc-200",
								)}
							>
								<SourceIcon
									source={source}
									className="size-5 rounded"
									iconClassName="size-3.5"
								/>
								<span className="truncate whitespace-nowrap">
									{source.name}
								</span>
							</button>
						);
					})
				)}
			</div>
		</aside>
	);
}
