import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	PLUGIN_INSPECT_REFETCH_MS,
	PLUGIN_INSPECT_STALE_MS,
	PLUGIN_LIST_STALE_MS,
	PLUGIN_LOG_LINES_DEFAULT,
} from "@/features/plugins/constants";
import type { JsonValue } from "@/server/json";
import {
	approvePluginFn,
	clearPluginLogsFn,
	deletePluginStorageFn,
	disablePluginFn,
	enablePluginFn,
	getPluginLogsFn,
	getPluginSettingsFn,
	getPluginStorageFn,
	listPluginsFn,
	type PluginListResponse,
	type RunScheduleInput,
	reloadPluginsFn,
	runPluginScheduleFn,
	savePluginSettingsFn,
	type TestHookInput,
	testPluginHookFn,
} from "@/server/plugins";

const PLUGINS_QUERY_KEY = ["plugins"] as const;

function invalidatePluginRuntimeData(
	queryClient: ReturnType<typeof useQueryClient>,
) {
	queryClient.invalidateQueries({ queryKey: PLUGINS_QUERY_KEY });
	queryClient.invalidateQueries({ queryKey: ["plugins", "ui-slots"] });
	queryClient.invalidateQueries({ queryKey: ["profiles", "avatars"] });
	queryClient.invalidateQueries({ queryKey: ["profiles", "active"] });
}

export function usePlugins() {
	return useQuery<PluginListResponse>({
		queryKey: [...PLUGINS_QUERY_KEY, "list"],
		queryFn: () => listPluginsFn(),
		staleTime: PLUGIN_LIST_STALE_MS,
		refetchInterval: false,
	});
}

export function useReloadPlugins() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: () => reloadPluginsFn(),
		onSuccess: () => {
			invalidatePluginRuntimeData(queryClient);
		},
	});
}

export function useEnablePlugin() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => enablePluginFn({ data: id }),
		onSuccess: () => {
			invalidatePluginRuntimeData(queryClient);
		},
	});
}

export function useDisablePlugin() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => disablePluginFn({ data: id }),
		onSuccess: () => {
			invalidatePluginRuntimeData(queryClient);
		},
	});
}

export function useApprovePlugin() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => approvePluginFn({ data: id }),
		onSuccess: () => {
			invalidatePluginRuntimeData(queryClient);
		},
	});
}

export function usePluginLogs(
	id?: string,
	lines: number = PLUGIN_LOG_LINES_DEFAULT,
	enabled = true,
) {
	return useQuery({
		queryKey: [...PLUGINS_QUERY_KEY, "logs", id, lines],
		queryFn: () => {
			if (!id) throw new Error("plugin id required");
			return getPluginLogsFn({ data: { id, lines } });
		},
		enabled: Boolean(id) && enabled,
		staleTime: PLUGIN_INSPECT_STALE_MS,
		refetchInterval: enabled ? PLUGIN_INSPECT_REFETCH_MS : false,
	});
}

export function usePluginStorage(id?: string, enabled = true) {
	return useQuery({
		queryKey: [...PLUGINS_QUERY_KEY, "storage", id],
		queryFn: () => {
			if (!id) throw new Error("plugin id required");
			return getPluginStorageFn({ data: id });
		},
		enabled: Boolean(id) && enabled,
		staleTime: PLUGIN_INSPECT_STALE_MS,
	});
}

export function useTestPluginHook() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (input: TestHookInput) => testPluginHookFn({ data: input }),
		onSuccess: () => {
			invalidatePluginRuntimeData(queryClient);
		},
	});
}

export function useRunPluginSchedule() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (input: RunScheduleInput) =>
			runPluginScheduleFn({ data: input }),
		onSuccess: () => {
			invalidatePluginRuntimeData(queryClient);
		},
	});
}

export function useClearPluginLogs() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => clearPluginLogsFn({ data: id }),
		onSuccess: (_data, id) => {
			queryClient.invalidateQueries({
				queryKey: [...PLUGINS_QUERY_KEY, "logs", id],
			});
		},
	});
}

export function useDeletePluginStorage() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (params: { id: string; key?: string }) =>
			deletePluginStorageFn({ data: params }),
		onSuccess: (_data, params) => {
			queryClient.invalidateQueries({
				queryKey: [...PLUGINS_QUERY_KEY, "storage", params.id],
			});
		},
	});
}

export function usePluginSettings(id?: string, enabled = true) {
	return useQuery({
		queryKey: [...PLUGINS_QUERY_KEY, "settings", id],
		queryFn: () => {
			if (!id) throw new Error("plugin id required");
			return getPluginSettingsFn({ data: id });
		},
		enabled: Boolean(id) && enabled,
		staleTime: PLUGIN_INSPECT_STALE_MS,
	});
}

export function useSavePluginSettings() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (params: { id: string; values: Record<string, JsonValue> }) =>
			savePluginSettingsFn({ data: params }),
		onSuccess: (_data, params) => {
			queryClient.invalidateQueries({
				queryKey: [...PLUGINS_QUERY_KEY, "settings", params.id],
			});
			invalidatePluginRuntimeData(queryClient);
		},
	});
}
