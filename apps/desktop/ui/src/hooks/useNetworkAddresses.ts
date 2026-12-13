import { useQuery } from "@tanstack/react-query";
import { isDesktopRuntime } from "@/server/utils";

interface NetworkAddress {
	ip: string;
	name: string;
}

export function useNetworkAddresses(enabled: boolean) {
	return useQuery({
		queryKey: ["desktop", "network-addresses"],
		enabled: enabled && isDesktopRuntime(),
		queryFn: async () => {
			const { invoke } = await import("@tauri-apps/api/core");
			return invoke<NetworkAddress[]>("waluna_network_addresses");
		},
		staleTime: 30_000,
		// The single desktop query must not keep the prerender process alive.
		gcTime: Infinity,
		refetchInterval: 30_000,
		retry: false,
	});
}

export function pickNetworkAddress(
	addresses: NetworkAddress[],
	preferredIp: string | null,
) {
	return addresses.find(({ ip }) => ip === preferredIp) ?? addresses[0];
}
