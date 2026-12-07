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
				className="rounded-md bg-white text-black hover:bg-white/90"
				onClick={onChoose}
			>
				Escolher match
			</Button>
		</div>
	);
}
