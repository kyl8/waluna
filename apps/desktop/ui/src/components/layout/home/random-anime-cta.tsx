import { useNavigate } from "@tanstack/react-router";
import { Loader2, Shuffle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
	getAllTimePopularAnimeFn,
	getPopularThisSeasonFn,
	getTrendingNowFn,
} from "@/server/anime";
import { normalizeAnimeList } from "@/server/anime-adapter";

export function RandomAnimeCta() {
	const navigate = useNavigate();
	const [loading, setLoading] = useState(false);

	const handleRandom = async () => {
		if (loading) return;
		setLoading(true);
		try {
			const pick = Math.floor(Math.random() * 3);
			const res =
				pick === 0
					? await getTrendingNowFn()
					: pick === 1
						? await getPopularThisSeasonFn()
						: await getAllTimePopularAnimeFn();
			const list = normalizeAnimeList({
				data: res?.data ?? [],
				ok: true,
				source: res?.source,
			}).filter((item) => Boolean(item.id));
			if (list.length === 0) {
				toast.error("Não foi possível sortear um anime agora.");
				return;
			}
			const chosen = list[Math.floor(Math.random() * list.length)];
			if (!chosen) return;
			void navigate({
				to: "/info/$id",
				params: { id: String(chosen.id) },
				search: { source: chosen.sourceType || "anilist" },
			});
		} catch {
			toast.error("Falha ao buscar anime aleatório.");
		} finally {
			setLoading(false);
		}
	};

	return (
		<section
			aria-label="Sortear anime aleatório"
			className="flex flex-col items-center justify-center px-5 pb-4 pt-12 text-center"
		>
			<h3 className="text-lg font-semibold tracking-tight text-zinc-100 sm:text-xl">
				Não sabe o que ver?
			</h3>
			<button
				type="button"
				disabled={loading}
				onClick={() => void handleRandom()}
				className="mt-4 inline-flex h-10 transform-gpu items-center justify-center gap-2 rounded-xl bg-red-600 px-6 text-xs font-semibold uppercase tracking-[0.14em] text-white shadow-[0_10px_28px_rgba(220,38,38,0.28)] transition-[background-color,transform] duration-150 ease-out hover:bg-red-500 active:scale-[0.96] disabled:opacity-60"
			>
				{loading ? (
					<Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
				) : (
					<Shuffle className="size-3.5" aria-hidden="true" />
				)}
				<span>Random</span>
			</button>
		</section>
	);
}
