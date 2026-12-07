import { Search, X } from "lucide-react";

export function CatalogEmptyState({ onClear }: { onClear: () => void }) {
	return (
		<div className="flex min-h-[320px] flex-col items-center justify-center rounded-xl border border-transparent bg-zinc-950 px-6 py-16 text-center">
			<div className="mb-4 flex size-11 items-center justify-center rounded-lg bg-zinc-900 text-zinc-500">
				<Search className="size-5" />
			</div>
			<h3 className="text-base font-semibold text-zinc-100">
				Nenhum resultado
			</h3>
			<p className="mt-2 max-w-sm text-sm leading-6 text-zinc-500">
				Esse filtro não trouxe títulos agora.
			</p>
			<button
				type="button"
				onClick={onClear}
				className="mt-5 inline-flex h-9 items-center gap-2 rounded-lg bg-zinc-100 px-4 text-sm font-semibold text-zinc-950 transition-colors duration-150 hover:bg-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
			>
				<X className="size-4" />
				Limpar filtro
			</button>
		</div>
	);
}
