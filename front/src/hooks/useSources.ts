import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	captureSourceBrowserAuthFn,
	clearSourceCacheFn,
	clearSourceMatchesFn,
	deleteSourceFn,
	disableSourceFn,
	enableSourceFn,
	getSourceMatchFn,
	listSourceAuthFn,
	listSourcesFn,
	removeSourceMatchFn,
	removeSourceSessionFn,
	type SerializableRecord,
	type SourceAuthStatus,
	type SourceCandidate,
	type SourceListResponse,
	type SourceMatch,
	type SourceSessionInput,
	saveSourceMatchFn,
	saveSourceSessionFn,
	searchSourceCandidatesFn,
	startSourceBrowserAuthFn,
	testSourceAuthFn,
	type UnifiedSearchResponse,
	unifiedSearchFn,
} from "@/server/sources";

export function useSources() {
	return useQuery<SourceListResponse>({
		queryKey: ["sources", "all"],
		queryFn: () => listSourcesFn(),
		staleTime: 1000 * 60 * 2,
	});
}

export function useSourceAuthStatuses() {
	return useQuery<{
		ok: boolean;
		data: SourceAuthStatus[];
		error?: string;
	}>({
		queryKey: ["sources", "auth"],
		queryFn: () => listSourceAuthFn(),
		staleTime: 1000 * 20,
		refetchOnMount: "always",
	});
}

export function useUnifiedSearch(
	query: string,
	sources?: string,
	limit?: number,
) {
	return useQuery<UnifiedSearchResponse>({
		queryKey: ["sources", "unified-search", query, sources, limit],
		queryFn: () => unifiedSearchFn({ data: { q: query, sources, limit } }),
		enabled: query.length >= 2,
		staleTime: 1000 * 60,
	});
}

export function useSourceCandidates(
	sourceId?: string,
	query?: string,
	context?: SerializableRecord,
	enabled = true,
) {
	return useQuery<{
		ok: boolean;
		data: SourceCandidate[];
		count?: number;
		error?: string;
	}>({
		queryKey: ["sources", "candidates", sourceId, query, context],
		queryFn: () =>
			searchSourceCandidatesFn({
				data: {
					sourceId: sourceId ?? "",
					query: query ?? "",
					limit: 50,
					context,
				},
			}),
		enabled: enabled && Boolean(sourceId && query && query.length >= 2),
		staleTime: 1000 * 60 * 5,
	});
}

export function useSourceMatch(
	sourceId?: string,
	anilistId?: number,
	enabled = true,
) {
	return useQuery<{
		ok: boolean;
		data: SourceMatch | null;
		error?: string;
	}>({
		queryKey: ["sources", "match", sourceId, anilistId],
		queryFn: () =>
			getSourceMatchFn({
				data: { sourceId: sourceId ?? "", anilistId: anilistId ?? 0 },
			}),
		enabled: enabled && Boolean(sourceId && anilistId),
		staleTime: 1000 * 60,
	});
}

export function useEnableSource() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => enableSourceFn({ data: id }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["sources"] });
		},
	});
}

export function useDisableSource() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => disableSourceFn({ data: id }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["sources"] });
		},
	});
}

export function useDeleteSource() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => deleteSourceFn({ data: id }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["sources"] });
		},
	});
}

export function useSaveSourceSession() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: { sourceId: string; session: SourceSessionInput }) =>
			saveSourceSessionFn({ data: payload }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["sources"] });
			queryClient.invalidateQueries({ queryKey: ["sources", "auth"] });
			queryClient.invalidateQueries({ queryKey: ["source-episodes"] });
			queryClient.invalidateQueries({ queryKey: ["sources", "candidates"] });
		},
	});
}

export function useRemoveSourceSession() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (sourceId: string) => removeSourceSessionFn({ data: sourceId }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["sources"] });
			queryClient.invalidateQueries({ queryKey: ["sources", "auth"] });
			queryClient.invalidateQueries({ queryKey: ["source-episodes"] });
			queryClient.invalidateQueries({ queryKey: ["sources", "candidates"] });
		},
	});
}

export function useTestSourceAuth() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (sourceId: string) => testSourceAuthFn({ data: sourceId }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["sources", "auth"] });
		},
		onError: () => {
			queryClient.invalidateQueries({ queryKey: ["sources", "auth"] });
		},
	});
}

export function useStartSourceBrowserAuth() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (sourceId: string) =>
			startSourceBrowserAuthFn({ data: sourceId }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["sources", "auth"] });
		},
	});
}

export function useCaptureSourceBrowserAuth() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (sourceId: string) =>
			captureSourceBrowserAuthFn({ data: sourceId }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["sources"] });
			queryClient.invalidateQueries({ queryKey: ["sources", "auth"] });
		},
	});
}

export function useSaveSourceMatch() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: {
			sourceId: string;
			anilistId: number;
			sourceAnimeId: string;
			sourceTitle?: string;
			matchedTitle?: string;
			sourcePayload?: Record<string, unknown> | null;
		}) => saveSourceMatchFn({ data: payload as never }),
		onSuccess: (_data, payload) => {
			queryClient.invalidateQueries({
				queryKey: ["sources", "match", payload.sourceId, payload.anilistId],
			});
			queryClient.invalidateQueries({ queryKey: ["source-episodes"] });
		},
	});
}

export function useRemoveSourceMatch() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (payload: { sourceId: string; anilistId: number }) =>
			removeSourceMatchFn({ data: payload }),
		onSuccess: (_data, payload) => {
			queryClient.invalidateQueries({
				queryKey: ["sources", "match", payload.sourceId, payload.anilistId],
			});
			queryClient.invalidateQueries({ queryKey: ["source-episodes"] });
		},
	});
}

export function useClearSourceMatches() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (sourceId: string) => clearSourceMatchesFn({ data: sourceId }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["sources", "match"] });
			queryClient.invalidateQueries({ queryKey: ["source-episodes"] });
		},
	});
}

export function useClearSourceCache() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (sourceId: string) => clearSourceCacheFn({ data: sourceId }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["sources"] });
			queryClient.invalidateQueries({ queryKey: ["source-episodes"] });
		},
	});
}
