import { X } from "lucide-react";

export function StreamingSourceHeader({
	animeTitle,
	episodeNumber,
	onClose,
}: {
	animeTitle: string;
	episodeNumber: number;
	onClose: () => void;
}) {
	return (
		<div className="flex items-start justify-between gap-3">
			<div className="min-w-0">
				<h2 className="truncate text-xl font-semibold leading-tight text-white">
					{animeTitle}
				</h2>
				<p className="mt-1 text-sm text-zinc-400">
					Escolher fonte · Episódio {episodeNumber}
				</p>
			</div>
			<button
				type="button"
				onClick={onClose}
				className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full text-zinc-500 transition-colors hover:text-zinc-200"
				aria-label="Fechar"
			>
				<X className="size-4" />
			</button>
		</div>
	);
}
