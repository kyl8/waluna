import { Search } from "lucide-react";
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
		<div className="sources-reveal space-y-5">
			<div className="relative">
				<Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-600" />
				<input
					value={searchQuery}
					onChange={(event) => setSearchQuery(event.target.value)}
					placeholder="Buscar em todas as sources habilitadas..."
					className="h-14 w-full rounded-lg border border-zinc-900 bg-zinc-950 pl-12 pr-4 text-base font-medium text-zinc-100 outline-none transition duration-200 placeholder:text-zinc-700 focus:border-zinc-700 focus:bg-zinc-950"
				/>
			</div>
			{deferredQuery.length < 2 ? (
				<div className="rounded-lg border border-dashed border-zinc-900 bg-zinc-950 px-5 py-12 text-center text-sm font-medium text-zinc-600">
					Digite pelo menos 2 caracteres.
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
		<div className="space-y-4">
			<div className="player-scrollbar max-h-[600px] space-y-2 overflow-y-auto pr-2">
				{Object.entries(searchResults.results).map(([sourceId, result]) => (
					<UnifiedSourceResultCard
						key={sourceId}
						sourceId={sourceId}
						result={result}
					/>
				))}
			</div>
		</div>
	);
}
