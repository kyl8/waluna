import { useEffect, useState } from "react";

export function useIdleReady(enabled = true) {
	const [ready, setReady] = useState(false);

	useEffect(() => {
		if (!enabled) {
			setReady(false);
			return;
		}

		if (typeof window.requestIdleCallback === "function") {
			const handle = window.requestIdleCallback(() => setReady(true), {
				timeout: 1500,
			});
			return () => window.cancelIdleCallback(handle);
		}

		const frame = window.requestAnimationFrame(() => setReady(true));
		return () => window.cancelAnimationFrame(frame);
	}, [enabled]);

	return ready;
}
