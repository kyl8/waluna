import { RefreshCw, Server } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { SourceInfo } from "@/server/sources";

export function SourceTabs({
	loading,
	sources,
	selectedId,
	onSelect,
	onRefresh,
	refreshing = false,
}: {
	loading: boolean;
	sources: SourceInfo[];
	selectedId?: string;
	onSelect: (id: string) => void;
	onRefresh?: () => Promise<void>;
	refreshing?: boolean;
}) {
	const [refreshState, setRefreshState] = useState<
		"idle" | "loading" | "success" | "error"
	>("idle");
	const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		return () => {
			if (resetTimerRef.current) {
				clearTimeout(resetTimerRef.current);
			}
		};
	}, []);

	const scheduleReset = () => {
		if (resetTimerRef.current) {
			clearTimeout(resetTimerRef.current);
		}
		resetTimerRef.current = setTimeout(() => {
			resetTimerRef.current = null;
			setRefreshState("idle");
		}, 1800);
	};

	const handleRefresh = async () => {
		if (!onRefresh) return;
		setRefreshState("loading");
		try {
			await onRefresh();
			setRefreshState("success");
		} catch {
			setRefreshState("error");
		} finally {
			scheduleReset();
		}
	};

	const refreshMessage =
		refreshState === "loading"
			? "Recarregando sources..."
			: refreshState === "success"
				? "Sources recarregadas"
				: refreshState === "error"
					? "Falha ao recarregar"
					: "";

	return (
		<div className="mt-4 flex items-center gap-2">
			<div className="flex min-w-0 flex-1 flex-wrap gap-2">
				{loading ? (
					<Skeleton width={144} height={36} borderRadius={8} />
				) : (
					sources.map((source) => (
						<button
							key={source.id}
							type="button"
							onClick={() => onSelect(source.id)}
							aria-pressed={selectedId === source.id}
							className={cn(
								"inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-semibold transition-colors",
								"focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-500",
								selectedId === source.id
									? "bg-zinc-800/80 text-white"
									: "bg-zinc-900 text-zinc-500 hover:bg-zinc-800/50 hover:text-zinc-200",
							)}
						>
							<Server className="size-3.5" />
							{source.name}
						</button>
					))
				)}
			</div>
			<div className="flex shrink-0 items-center gap-2">
				{refreshMessage && (
					<span
						aria-live="polite"
						className={cn(
							"max-w-[150px] truncate rounded-md bg-zinc-900 px-2 py-1 text-[11px] font-medium",
							refreshState === "success" && "text-zinc-200",
							refreshState === "error" && "text-rose-400",
							refreshState === "loading" && "text-zinc-400",
							refreshState === "idle" && "text-zinc-500",
						)}
					>
						{refreshMessage}
					</span>
				)}
				<button
					type="button"
					aria-label={
						refreshState === "loading"
							? "Recarregando sources"
							: "Recarregar sources"
					}
					aria-busy={refreshState === "loading" || refreshing}
					title={
						refreshState === "loading"
							? "Recarregando sources..."
							: "Recarregar sources"
					}
					onClick={() => {
						void handleRefresh();
					}}
					disabled={
						!onRefresh || loading || refreshing || refreshState === "loading"
					}
					className={cn(
						"inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-zinc-500 transition-colors",
						"hover:bg-zinc-800/70 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-500",
						"disabled:pointer-events-none disabled:opacity-50",
					)}
				>
					<RefreshCw
						className={cn(
							"size-4",
							(refreshing || refreshState === "loading") && "animate-spin",
						)}
					/>
				</button>
			</div>
		</div>
	);
}
