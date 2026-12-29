import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useSources } from "@/hooks/useSources";
import { useI18n } from "@/lib/i18n";
import type { SourceInfo } from "@/server/sources";

export function useStreamingSourceSelection(preferredSourceId?: string) {
	const { t } = useI18n();
	const queryClient = useQueryClient();
	const {
		data: sourcesData,
		isLoading: sourcesLoading,
		isFetching: sourcesRefreshing,
		refetch,
	} = useSources();
	const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);

	const streamingSources = useMemo(() => {
		const sources = sourcesData?.data || [];
		return sources
			.filter((source: SourceInfo) => {
				if (!source.enabled) return false;
				const sourceType = source.source_type.toLowerCase();
				return sourceType === "anime" || sourceType === "streaming";
			})
			.sort((a, b) => a.priority - b.priority);
	}, [sourcesData]);

	useEffect(() => {
		if (streamingSources.length === 0) {
			setSelectedSourceId(null);
			return;
		}
		if (
			!selectedSourceId ||
			!streamingSources.some((source) => source.id === selectedSourceId)
		) {
			const preferred = streamingSources.find(
				(source) => source.id === preferredSourceId,
			);
			setSelectedSourceId(preferred?.id || streamingSources[0].id);
		}
	}, [streamingSources, selectedSourceId, preferredSourceId]);

	const selectedSource = useMemo(
		() =>
			streamingSources.find((source) => source.id === selectedSourceId) ||
			streamingSources[0] ||
			null,
		[streamingSources, selectedSourceId],
	);

	return {
		selectedSource,
		streamingSources,
		sourcesLoading,
		sourcesRefreshing,
		refreshSources: async () => {
			await Promise.all([
				queryClient.invalidateQueries({ queryKey: ["source-episodes"] }),
				queryClient.invalidateQueries({ queryKey: ["sources", "candidates"] }),
				queryClient.invalidateQueries({ queryKey: ["sources", "match"] }),
			]);
			const refreshed = await refetch();
			if (refreshed.data?.ok === false || refreshed.error) {
				throw (
					refreshed.error || new Error(t("streamingModal.refreshError"))
				);
			}
		},
		setSelectedSourceId,
	};
}
