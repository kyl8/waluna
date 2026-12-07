import { useQuery } from "@tanstack/react-query";
import { fetchPluginUiSlots } from "@/server/plugins";

const pluginUiSlotKeys = {
	all: ["plugins", "ui-slots"] as const,
};

export function usePluginUiSlots(enabled = true) {
	return useQuery({
		queryKey: pluginUiSlotKeys.all,
		queryFn: ({ signal }) => fetchPluginUiSlots(signal),
		enabled,
		retry: false,
		// Invalidated whenever plugin state/reload changes; avoid constant 30s background polling.
		staleTime: 5 * 60_000,
		refetchOnWindowFocus: false,
	});
}
