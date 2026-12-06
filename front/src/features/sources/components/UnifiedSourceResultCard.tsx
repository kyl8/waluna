import { AlertCircle, CheckCircle2, Globe } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { UnifiedSearchResponse } from "@/server/sources";

type UnifiedSourceResult = UnifiedSearchResponse["results"][string];

interface UnifiedSourceResultCardProps {
	result?: UnifiedSourceResult;
	sourceId?: string;
	loading?: boolean;
}

export function UnifiedSourceResultCard({
	result,
	sourceId,
}: UnifiedSourceResultCardProps) {
	if (!result) {
		return (
			<article
				className="rounded-lg border border-zinc-900 bg-zinc-950 p-4"
				aria-busy="true"
			>
				<div className="flex items-center justify-between gap-3 text-sm leading-5">
					<Skeleton width="32%" />
					<div className="flex gap-2">
						<Skeleton width={64} height={24} borderRadius={6} />
						<Skeleton width={72} height={24} borderRadius={6} />
					</div>
				</div>
				<div className="mt-3 text-xs leading-5">
					<Skeleton count={2} />
				</div>
			</article>
		);
	}

	const success = result.status === "success";

	return (
		<article className="sources-row-enter rounded-lg border border-zinc-900 bg-zinc-950 p-4 transition duration-200 hover:border-zinc-800 hover:bg-zinc-900/70">
			<div className="space-y-3">
				<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
					<h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-zinc-100">
						<Globe className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
						<span className="truncate">{sourceId}</span>
					</h3>
					<div className="flex flex-wrap items-center gap-2">
						<span
							className={cn(
								"inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10px] font-semibold",
								success
									? "border-emerald-900/50 bg-emerald-950/40 text-emerald-300"
									: "border-red-950/70 bg-red-950/30 text-red-300",
							)}
						>
							{success ? (
								<CheckCircle2 className="h-3 w-3" />
							) : (
								<AlertCircle className="h-3 w-3" />
							)}
							{result.status}
						</span>
						<span className="text-[10px] font-semibold tabular-nums text-zinc-600">
							{result.latency_ms}ms
						</span>
						<span className="rounded-md border border-zinc-900 bg-zinc-900 px-2 py-1 text-[10px] font-semibold text-zinc-500">
							{result.count} results
						</span>
					</div>
				</div>
				{result.error && (
					<p className="rounded-lg border border-red-950/70 bg-red-950/20 px-3 py-2 text-xs text-red-300">
						{result.error}
					</p>
				)}
				{result.data && result.data.length > 0 && (
					<UnifiedResultItems items={result.data as unknown[]} />
				)}
			</div>
		</article>
	);
}

function UnifiedResultItems({ items }: { items: unknown[] }) {
	return (
		<div className="space-y-1">
			{items.slice(0, 5).map((item) => (
				<div
					key={getResultItemKey(item)}
					className="flex items-center gap-2 rounded-md bg-zinc-900 px-3 py-2 text-xs transition-colors hover:bg-zinc-800"
				>
					<span className="flex-1 truncate font-medium text-zinc-300">
						{getResultItemTitle(item)}
					</span>
				</div>
			))}
			{items.length > 5 && (
				<p className="pt-1 text-center text-[10px] font-medium text-zinc-600">
					+{items.length - 5} mais resultados
				</p>
			)}
		</div>
	);
}

function getResultItemKey(item: unknown) {
	if (item && typeof item === "object") {
		const record = item as Record<string, unknown>;
		const id = record.id || record.url || record.title || record.name;
		if (typeof id === "string" || typeof id === "number") {
			return String(id);
		}
	}

	const serialized = JSON.stringify(item);
	return serialized ? serialized.slice(0, 120) : String(item);
}

function getResultItemTitle(item: unknown) {
	if (item && typeof item === "object") {
		const record = item as Record<string, unknown>;
		for (const key of ["title", "name", "id"]) {
			const value = record[key];
			if (typeof value === "string" && value.trim()) return value;
		}
	}

	if (typeof item === "string") return item;
	return JSON.stringify(item).slice(0, 80);
}
