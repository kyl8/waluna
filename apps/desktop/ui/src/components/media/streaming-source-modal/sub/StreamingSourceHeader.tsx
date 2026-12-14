import { RefreshCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export function StreamingSourceHeader({
	animeTitle,
	episodeNumber,
	onClose,
	onRefresh,
	loading = false,
	refreshing = false,
}: {
	animeTitle: string;
	episodeNumber: number;
	onClose: () => void;
	onRefresh?: () => Promise<void>;
	loading?: boolean;
	refreshing?: boolean;
}) {
	const [refreshState, setRefreshState] = useState<
		"idle" | "loading" | "success" | "error"
	>("idle");
	const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		return () => {
			if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
		};
	}, []);

	const handleRefresh = async () => {
		if (!onRefresh) return;
		if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
		setRefreshState("loading");
		try {
			await onRefresh();
			setRefreshState("success");
		} catch {
			setRefreshState("error");
		} finally {
			resetTimerRef.current = setTimeout(() => {
				resetTimerRef.current = null;
				setRefreshState("idle");
			}, 1800);
		}
	};

	const refreshMessage =
		refreshState === "loading"
			? "Recarregando..."
			: refreshState === "success"
				? "Atualizado"
				: refreshState === "error"
					? "Erro ao atualizar"
					: "";

	return (
		<div className="flex items-start justify-between gap-3">
			<div className="min-w-0">
				<h2 className="truncate text-lg font-semibold leading-tight text-white">
					{animeTitle}
				</h2>
				<p className="mt-1 text-xs text-zinc-400">
					Escolher fonte · Episódio {episodeNumber}
				</p>
			</div>
			<div className="flex shrink-0 items-center gap-1.5">
				{refreshMessage && (
					<span
						aria-live="polite"
						className={cn(
							"rounded-md bg-zinc-900 px-2 py-1 text-[11px] font-medium",
							refreshState === "error" ? "text-rose-400" : "text-zinc-300",
						)}
					>
						{refreshMessage}
					</span>
				)}
				{onRefresh && (
					<button
						type="button"
						aria-label={
							refreshState === "loading"
								? "Recarregando sources"
								: "Recarregar sources"
						}
						aria-busy={refreshState === "loading" || refreshing}
						title="Recarregar sources"
						onClick={() => {
							void handleRefresh();
						}}
						disabled={loading || refreshing || refreshState === "loading"}
						className={cn(
							"inline-flex size-8 items-center justify-center rounded-lg text-zinc-500 transition-colors",
							"hover:bg-zinc-900 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-500",
							"disabled:pointer-events-none disabled:opacity-40",
						)}
					>
						<RefreshCw
							className={cn(
								"size-4",
								(refreshing || refreshState === "loading") && "animate-spin",
							)}
						/>
					</button>
				)}
				<button
					type="button"
					onClick={onClose}
					className="inline-flex size-8 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-zinc-900 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-500"
					aria-label="Fechar"
				>
					<X className="size-4" />
				</button>
			</div>
		</div>
	);
}
