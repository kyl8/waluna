import { RefreshCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { cn } from "@/lib/utils";

export function StreamingSourceHeader({
	animeTitle,
	animeLogo,
	episodeNumber,
	onClose,
	onRefresh,
	loading = false,
	refreshing = false,
}: {
	animeTitle: string;
	animeLogo?: string;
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
		<div className="relative flex items-center justify-center">
			<div className="flex min-w-0 flex-col items-center px-16 text-center">
				{animeLogo ? (
					<OptimizedImage
						src={animeLogo}
						alt={animeTitle}
						variant="logo"
						priority
						placeholder="none"
						className="h-11 w-[min(260px,54vw)] bg-transparent sm:h-13"
						imgClassName="object-contain object-center drop-shadow"
						fallback={
							<h2 className="truncate text-base font-semibold leading-tight text-white">
								{animeTitle}
							</h2>
						}
					/>
				) : (
					<h2 className="truncate text-base font-semibold leading-tight text-white">
						{animeTitle}
					</h2>
				)}
				<p className="mt-1 text-[11px] font-medium text-zinc-500">
					Episódio {episodeNumber}
				</p>
			</div>
			<div className="absolute right-0 top-0 flex shrink-0 items-center gap-1">
				{refreshMessage && (
					<span
						aria-live="polite"
						className={cn(
							"rounded-md bg-white/[0.05] px-2 py-1 text-[11px] font-medium",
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
							"inline-flex size-8 items-center justify-center rounded-lg text-zinc-500 transition-[color,background-color,transform] duration-150",
							"hover:bg-white/[0.06] hover:text-zinc-100 active:scale-95 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/25",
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
					className="inline-flex size-8 items-center justify-center rounded-lg text-zinc-500 transition-[color,background-color,transform] duration-150 hover:bg-white/[0.06] hover:text-zinc-100 active:scale-95 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/25"
					aria-label="Fechar"
				>
					<X className="size-4" />
				</button>
			</div>
		</div>
	);
}
