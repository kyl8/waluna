import { Loader2, Tv } from "lucide-react";

export function EmptySourceState({ loading }: { loading: boolean }) {
	return (
		<div className="flex min-h-[300px] flex-col items-center justify-center gap-3 px-6 text-center">
			{loading ? (
				<Loader2 className="size-8 animate-spin text-zinc-600" />
			) : (
				<Tv className="size-10 text-zinc-700" />
			)}
			<div>
				<p className="text-sm font-semibold text-zinc-300">
					{loading ? "Carregando sources" : "Nenhuma source de streaming"}
				</p>
				<p className="mt-1 max-w-sm text-xs leading-relaxed text-zinc-600">
					As sources externas aparecem aqui quando estão habilitadas em Sources.
				</p>
			</div>
		</div>
	);
}
