import { Button } from "@/components/ui/button";
import { EpisodeErrorState } from "./EpisodeErrorState";

export function DismissedSourceMatchState({
	sourceName,
	onChoose,
}: {
	sourceName: string;
	onChoose: () => void;
}) {
	return (
		<div className="flex min-h-full flex-col items-center justify-center gap-3 px-4 py-8 text-center">
			<EpisodeErrorState
				type="empty"
				message={`Escolha um match do ${sourceName} para carregar os episodios desta obra.`}
			/>

			<Button
				className="rounded-md bg-zinc-300 text-zinc-950 hover:bg-zinc-200"
				onClick={onChoose}
			>
				Escolher match
			</Button>
		</div>
	);
}
