import { Search, X } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { useUnifiedSearch } from "@/hooks/useSources";
import type { UnifiedSearchResponse } from "@/server/sources";
import { UnifiedSourceResultCard } from "./UnifiedSourceResultCard";

const searchSkeletonSlots = ["search-a", "search-b", "search-c", "search-d"];

export function UnifiedSearchPanel() {
	const [searchQuery, setSearchQuery] = useState("");
	const deferredQuery = useDeferredValue(searchQuery.trim());
	const { data: searchResults, isLoading: isSearching } =
		useUnifiedSearch(deferredQuery);

	return (
		<div className="space-y-4">
			<div className="relative">
				<Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
				<input
					value={searchQuery}
					onChange={(event) => setSearchQuery(event.target.value)}
					placeholder="Testar pesquisa global nas sources ativas..."
					aria-label="Pesquisa global nas sources"
					className="h-10 w-full rounded-lg bg-zinc-900/70 pl-10 pr-9 text-xs font-medium text-zinc-100 placeholder:text-zinc-500 transition-colors hover:bg-zinc-900 focus:bg-zinc-900 focus:outline-none"
				/>
				{searchQuery && (
					<button
						type="button"
						onClick={() => setSearchQuery("")}
						aria-label="Limpar pesquisa"
						className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-500 hover:text-zinc-100"
					>
						<X className="size-3.5" />
					</button>
				)}
			</div>
			{deferredQuery.length < 2 ? (
				<div className="rounded-xl bg-white/[0.02] px-5 py-12 text-center text-xs text-zinc-500">
					Digite pelo menos 2 caracteres para testar a busca em todas as sources
					habilitadas.
				</div>
			) : (
				<UnifiedSearchResults
					isSearching={isSearching}
					searchResults={searchResults}
				/>
			)}
		</div>
	);
}

function UnifiedSearchResults({
	isSearching,
	searchResults,
}: {
	isSearching: boolean;
	searchResults?: UnifiedSearchResponse;
}) {
	if (isSearching) {
		return (
			<div className="space-y-2" aria-busy="true">
				{searchSkeletonSlots.map((slot) => (
					<UnifiedSourceResultCard key={slot} loading />
				))}
			</div>
		);
	}
	if (!searchResults?.ok) return null;

	return (
		<div className="space-y-2">
			{Object.entries(searchResults.results).map(([sourceId, result]) => (
				<UnifiedSourceResultCard
					key={sourceId}
					sourceId={sourceId}
					result={result}
				/>
			))}
		</div>
	);
}
