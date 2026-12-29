import { Globe } from "lucide-react";
import { toast } from "sonner";
import {
	useClearSourceCache,
	useClearSourceMatches,
	useDeleteSource,
	useDisableSource,
	useEnableSource,
	useSources,
} from "@/hooks/useSources";
import { useI18n } from "@/lib/i18n";
import type { SourceInfo } from "@/server/sources";
import { SourceCard } from "./source-card";

const rowSkeletonSlots = ["source-a", "source-b", "source-c", "source-d"];

export function SourceManager() {
	const { t } = useI18n();
	const { data, isLoading, error } = useSources();
	const { mutate: enableSource } = useEnableSource();
	const { mutate: disableSource } = useDisableSource();
	const { mutate: deleteSource } = useDeleteSource();
	const clearCache = useClearSourceCache();
	const clearMatches = useClearSourceMatches();

	const handleToggle = (id: string, shouldEnable: boolean) => {
		if (shouldEnable) {
			enableSource(id, {
				onSuccess: () => toast.success(t("sources.toast.enabled", { id })),
				onError: (err) =>
					toast.error(t("sources.errorPrefix", { error: String(err) })),
			});
		} else {
			disableSource(id, {
				onSuccess: () => toast.success(t("sources.toast.disabled", { id })),
				onError: (err) =>
					toast.error(t("sources.errorPrefix", { error: String(err) })),
			});
		}
	};

	const handleDelete = (id: string) => {
		deleteSource(id, {
			onSuccess: () => toast.success(t("sources.toast.removed", { id })),
			onError: (err) =>
				toast.error(t("sources.errorPrefix", { error: String(err) })),
		});
	};

	if (isLoading)
		return (
			<div className="space-y-3" aria-busy="true">
				{rowSkeletonSlots.map((slot) => (
					<SourceCard key={slot} loading />
				))}
			</div>
		);

	if (error) {
		return (
			<div className="flex flex-col items-center justify-center rounded-lg border border-zinc-900 bg-zinc-950 px-6 py-16 text-zinc-500">
				<Globe className="mb-3 h-8 w-8 text-red-300" />
				<p className="text-sm font-semibold text-zinc-100">
					{t("sources.loadError")}
				</p>
			</div>
		);
	}

	const sources = data?.data || [];
	return (
		<div className="sources-reveal space-y-4">
			{sources.length > 0 && (
				<div className="space-y-2">
					{sources.map((source: SourceInfo) => (
						<SourceCard
							key={source.id}
							source={source}
							onToggle={handleToggle}
							onDelete={handleDelete}
							onClearCache={(id) =>
								clearCache.mutate(id, {
									onSuccess: () =>
										toast.success(t("sources.toast.cacheCleared", { id })),
									onError: (err) =>
										toast.error(
											t("sources.errorPrefix", { error: String(err) }),
										),
								})
							}
							onClearMatches={(id) =>
								clearMatches.mutate(id, {
									onSuccess: () =>
										toast.success(t("sources.toast.matchesCleared", { id })),
									onError: (err) =>
										toast.error(
											t("sources.errorPrefix", { error: String(err) }),
										),
								})
							}
						/>
					))}
				</div>
			)}

			{sources.length === 0 && (
				<div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-zinc-900 bg-zinc-950 py-16 text-zinc-500">
					<Globe className="mb-3 h-10 w-10 opacity-20" />
					<p className="text-sm font-medium">{t("sources.empty")}</p>
				</div>
			)}
		</div>
	);
}
