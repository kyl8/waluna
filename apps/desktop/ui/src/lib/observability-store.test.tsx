import { act, render } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const sendReliable = vi.hoisted(() => vi.fn());

vi.mock("@/lib/waluna-socket", () => ({
	walunaSocket: { sendReliable },
}));

import { usePlayerOperationLifecycle } from "./observability-store";

function PlayerOperation({ operationId }: { operationId: string }) {
	usePlayerOperationLifecycle(operationId);
	return null;
}

afterEach(() => {
	vi.useRealTimers();
	sendReliable.mockReset();
});

describe("player observability ownership", () => {
	it("does not cancel and reopen the same operation during StrictMode replay", () => {
		vi.useFakeTimers();
		const view = render(
			<StrictMode>
				<PlayerOperation operationId="play_strict" />
			</StrictMode>,
		);

		expect(sendReliable).toHaveBeenCalledTimes(1);
		expect(sendReliable).toHaveBeenCalledWith("observability.player.open", {
			operation_id: "play_strict",
		});

		act(() => vi.runOnlyPendingTimers());
		expect(sendReliable).toHaveBeenCalledTimes(1);

		view.unmount();
		act(() => vi.runOnlyPendingTimers());
		expect(sendReliable).toHaveBeenLastCalledWith(
			"observability.player.cancelled",
			{ operation_id: "play_strict" },
		);
	});
});
