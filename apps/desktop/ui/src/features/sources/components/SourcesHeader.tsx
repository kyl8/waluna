import { Globe } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export function SourcesHeader() {
	const { t } = useI18n();
	return (
		<header className="sources-reveal flex items-center gap-3">
			<div className="flex items-center gap-4">
				<div className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-900 bg-zinc-950 text-zinc-200">
					<Globe className="h-5 w-5" />
				</div>
				<div>
					<h1 className="text-2xl font-bold tracking-tight text-zinc-100">
						{t("sources.title")}
					</h1>
				</div>
			</div>
		</header>
	);
}
