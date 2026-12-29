import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { EpisodeErrorState } from "./EpisodeErrorState";

export function DismissedSourceMatchState({
	sourceName,
	onChoose,
}: {
	sourceName: string;
	onChoose: () => void;
}) {
	const { t } = useI18n();
	return (
		<div className="flex min-h-full flex-col items-center justify-center gap-3 px-4 py-8 text-center">
			<EpisodeErrorState
				type="empty"
				message={t("streamingModal.match.dismissedMessage", {
					source: sourceName,
				})}
			/>

			<Button
				className="rounded-md bg-zinc-300 text-zinc-950 hover:bg-zinc-200"
				onClick={onChoose}
			>
				{t("streamingModal.match.chooseButton")}
			</Button>
		</div>
	);
}
