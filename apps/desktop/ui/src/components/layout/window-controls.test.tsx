import { describe, expect, it } from "vitest";
import { pickNetworkAddress } from "@/hooks/useNetworkAddresses";

describe("network address in the title bar", () => {
	const addresses = [
		{ ip: "192.168.1.7", name: "Ethernet" },
		{ ip: "26.1.2.3", name: "VPN" },
	];

	it("defaults to the best detected address and honors a manual selection", () => {
		expect(pickNetworkAddress(addresses, null)).toEqual(addresses[0]);
		expect(pickNetworkAddress(addresses, "26.1.2.3")).toEqual(addresses[1]);
	});

	it("falls back to a real address only when available", () => {
		expect(pickNetworkAddress(addresses, "172.26.192.1")).toEqual(addresses[0]);
		expect(pickNetworkAddress([], "192.168.1.7")).toBeUndefined();
	});
});
