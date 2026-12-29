import { Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { SourceIcon } from "@/components/sources/source-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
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
	const { t } = useI18n();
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
				aria-label={t("streamingModal.sourcesAria")}
				className="flex shrink-0 gap-1.5 sm:w-[208px] sm:flex-col"
			>
				{["a", "b", "c", "d"].map((slot) => (
					<Skeleton key={slot} width="100%" height={40} borderRadius={8} />
				))}
			</aside>
		);
	}

	return (
		<aside
			aria-label={t("streamingModal.sourcesAria")}
			className="flex shrink-0 flex-col sm:min-h-0 sm:w-[208px]"
		>
			{showFilter && (
				<div className="hidden shrink-0 pb-2 sm:block">
					<div className="flex h-9 items-center gap-2 rounded-lg bg-white/[0.04] px-2.5 transition-colors focus-within:bg-white/[0.07]">
						<Search className="size-3.5 shrink-0 text-zinc-500" />
						<input
							type="text"
							value={query}
							onChange={(event) => setQuery(event.target.value)}
							placeholder={t("streamingModal.searchPlaceholder")}
							aria-label={t("streamingModal.filterSourceAria")}
							className="min-w-0 flex-1 bg-transparent text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
						/>
						{query && (
							<button
								type="button"
								aria-label={t("streamingModal.clearFilter")}
								onClick={() => setQuery("")}
								className="text-zinc-500 transition-colors hover:text-zinc-200"
							>
								<X className="size-3" />
							</button>
						)}
					</div>
				</div>
			)}

			<div
				className={cn(
					"player-settings-scrollbar flex gap-1 overflow-x-auto",
					"sm:min-h-0 sm:flex-1 sm:flex-col sm:gap-0.5 sm:overflow-x-hidden sm:overflow-y-auto sm:pr-0.5",
				)}
			>
				{filteredSources.length === 0 ? (
					<p className="px-2 py-4 text-center text-xs text-zinc-600">
						{t("streamingModal.noFilterResults")}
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
									"group flex h-10 w-auto shrink-0 items-center gap-2.5 rounded-lg px-2.5 text-left transition-[color,background-color] duration-150 sm:w-full",
									"focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-white/25",
									active
										? "bg-white/[0.09] text-white"
										: "bg-transparent text-zinc-400 hover:bg-white/[0.045] hover:text-zinc-100",
								)}
							>
								<SourceIcon
									source={source}
									className="size-5 shrink-0 rounded-md"
									iconClassName="size-4"
								/>
								<span className="min-w-0 flex-1 truncate text-[13px] font-medium leading-tight">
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
