import { WifiOff, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import type { ProviderCircuitSnapshot } from "@/server/settings";
import { getApiUrl, rustFetch } from "@/server/utils";

interface HealthResponse {
	ok?: boolean;
	providers?: Record<string, ProviderCircuitSnapshot>;
}

/**
 * Discrete monochrome banner rendered ONLY when AniList's circuit breaker is open.
 * Never pollutes the UI if only TMDB or Fanart.tv are unavailable.
 */
export function AnilistOutageBanner() {
	const { t } = useI18n();
	const [anilist, setAnilist] = useState<ProviderCircuitSnapshot | null>(null);
	const [dismissedUntil, setDismissedUntil] = useState<number>(0);

	useEffect(() => {
		let cancelled = false;

		const poll = async () => {
			if (typeof document !== "undefined" && document.hidden) return;
			try {
				const res = await rustFetch(`${getApiUrl()}/health`);
				if (!res.ok || cancelled) return;
				const body = (await res.json()) as HealthResponse;
				const next = body?.providers?.anilist ?? null;
				if (!cancelled) setAnilist(next);
			} catch {
				// Ignore transient local polling error
			}
		};

		void poll();
		const id = window.setInterval(poll, 30_000);
		return () => {
			cancelled = true;
			window.clearInterval(id);
		};
	}, []);

	if (!anilist || anilist.state !== "open" || Date.now() < dismissedUntil) {
		return null;
	}

	return (
		<div
			role="status"
			aria-live="polite"
			className="pointer-events-auto fixed bottom-4 right-4 z-[175] flex max-w-sm items-center gap-2.5 rounded-xl bg-[#141418]/95 px-3.5 py-2.5 text-xs text-zinc-200 shadow-[0_14px_36px_rgba(0,0,0,0.72)] ring-1 ring-white/[0.08]"
		>
			<WifiOff className="size-3.5 shrink-0 text-amber-400" aria-hidden="true" />
			<span className="leading-snug">
				{t("banner.anilistOffline", {
					retry: anilist.retryInSec > 0 ? ` (${anilist.retryInSec}s)` : "",
				})}
			</span>
			<button
				type="button"
				onClick={() => setDismissedUntil(Date.now() + 120_000)}
				aria-label={t("banner.dismiss")}
				className="ml-1 inline-flex size-5 shrink-0 items-center justify-center rounded-md text-zinc-500 transition-colors hover:bg-white/[0.08] hover:text-zinc-200"
			>
				<X className="size-3" />
			</button>
		</div>
	);
}
