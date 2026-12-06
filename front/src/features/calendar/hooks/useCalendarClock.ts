import { useEffect, useState } from "react";
import { useAppPerformanceLifecycle } from "@/lib/app-performance-lifecycle";

export function useCalendarClock() {
	const [now, setNow] = useState(() => Date.now());
	const { uiActive } = useAppPerformanceLifecycle();

	useEffect(() => {
		if (!uiActive) return;
		setNow(Date.now());
		let interval = 0;
		const timeout = window.setTimeout(
			() => {
				setNow(Date.now());
				interval = window.setInterval(() => setNow(Date.now()), 60_000);
			},
			60_000 - (Date.now() % 60_000),
		);
		return () => {
			window.clearTimeout(timeout);
			window.clearInterval(interval);
		};
	}, [uiActive]);

	return now;
}
