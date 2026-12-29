import { Loader2 } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export function ResolvingState() {
	const { t } = useI18n();
	return (
		<div className="flex min-h-[300px] flex-col items-center justify-center gap-3 text-center px-6">
			<div className="flex size-12 items-center justify-center rounded-xl bg-zinc-800">
				<Loader2 className="size-6 animate-spin text-zinc-200" />
			</div>
			<div>
				<p className="text-sm font-semibold text-white">
					{t("torrents.readingMetadata")}
				</p>
				<p className="mt-1 text-xs text-zinc-500">
					{t("torrents.resolveHint")}
				</p>
			</div>
		</div>
	);
}
