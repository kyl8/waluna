import { AlertCircle, CheckCircle2, Globe } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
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
	const { t } = useI18n();
	if (!result) {
		return (
			<article className="rounded-xl bg-white/[0.025] p-4" aria-busy="true">
				<div className="flex items-center justify-between gap-3 text-sm leading-5">
					<Skeleton width="32%" />
					<div className="flex gap-2">
						<Skeleton width={64} height={22} borderRadius={999} />
						<Skeleton width={72} height={22} borderRadius={999} />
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
		<article className="rounded-xl bg-white/[0.025] p-4 transition-colors hover:bg-zinc-900/60">
			<div className="space-y-2.5">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-zinc-100">
						<Globe className="size-3.5 shrink-0 text-zinc-500" />
						<span className="truncate">{sourceId}</span>
					</h3>
					<div className="flex flex-wrap items-center gap-2">
						<span
							className={cn(
								"inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold",
								success
									? "bg-emerald-500/15 text-emerald-300"
									: "bg-red-500/15 text-red-400",
							)}
						>
							{success ? (
								<CheckCircle2 className="size-3" />
							) : (
								<AlertCircle className="size-3" />
							)}
							{result.status === "success"
								? t("sources.search.statusSuccess")
								: result.status === "error"
									? t("sources.search.statusError")
									: result.status}
						</span>
						<span className="font-mono text-[11px] tabular-nums text-zinc-500">
							{result.latency_ms}ms
						</span>
						<span className="rounded-full bg-zinc-900 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-400">
							{result.count}
						</span>
					</div>
				</div>
				{result.error && (
					<p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-300">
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
	const { t } = useI18n();
	return (
		<div className="space-y-1">
			{items.slice(0, 5).map((item) => (
				<div
					key={getResultItemKey(item)}
					className="flex items-center gap-2 rounded-lg bg-zinc-950/80 px-3 py-2 text-xs text-zinc-300 transition-colors hover:bg-zinc-900"
				>
					<span className="flex-1 truncate font-medium">
						{getResultItemTitle(item)}
					</span>
				</div>
			))}
			{items.length > 5 && (
				<p className="pt-1 text-center text-[11px] text-zinc-500">
					{t("sources.search.moreResults", { count: items.length - 5 })}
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
