import { AlertCircle, Tv } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export function EpisodeErrorState({
	type,
	message,
}: {
	type: "error" | "empty";
	message?: string;
}) {
	const { t } = useI18n();
	const Icon = type === "error" ? AlertCircle : Tv;
	return (
		<div className="flex min-h-[300px] flex-col items-center justify-center gap-3 px-6 text-center">
			<Icon className="size-10 text-zinc-700" />
			<div>
				<p className="text-sm font-semibold text-zinc-300">
					{type === "error"
						? t("streamingModal.error.sourceUnavailable")
						: t("streamingModal.error.noEpisodes")}
				</p>
				<p className="mt-1 max-w-sm text-xs leading-relaxed text-zinc-600">
					{message || t("streamingModal.error.defaultHint")}
				</p>
			</div>
		</div>
	);
}
