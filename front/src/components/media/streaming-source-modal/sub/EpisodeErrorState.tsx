import { AlertCircle, Tv } from "lucide-react";

export function EpisodeErrorState({
	type,
	message,
}: {
	type: "error" | "empty";
	message?: string;
}) {
	const Icon = type === "error" ? AlertCircle : Tv;
	return (
		<div className="flex min-h-[300px] flex-col items-center justify-center gap-3 px-6 text-center">
			<Icon className="size-10 text-zinc-700" />
			<div>
				<p className="text-sm font-semibold text-zinc-300">
					{type === "error"
						? "Source indisponível"
						: "Nenhum episódio encontrado"}
				</p>
				<p className="mt-1 max-w-sm text-xs leading-relaxed text-zinc-600">
					{message ||
						"Tente outra source ou outro modo de áudio. Algumas sources podem mudar a estrutura sem aviso."}
				</p>
			</div>
		</div>
	);
}
