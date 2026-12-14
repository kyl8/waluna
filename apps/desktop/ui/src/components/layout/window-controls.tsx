import type { Window as TauriWindow } from "@tauri-apps/api/window";
import { Copy, Cpu, MemoryStick, Minus, Server, Square, Thermometer, X } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { pickNetworkAddress, useNetworkAddresses } from "@/hooks/useNetworkAddresses";
import {
	type AppearancePreferences,
	getAppearancePreferences,
	type TopBarPreferences,
	type TopBarSlot,
} from "@/lib/settings";

type WindowAction = "minimize" | "maximize" | "close";
type WalunaDesktopWindow = Window & {
	__WALUNA_DESKTOP?: unknown;
	__TAURI_INTERNALS__?: unknown;
};

interface SystemMetricsSnapshot {
	ramPercent?: number | null;
	cpuPercent?: number | null;
	cpuGhz?: number | null;
	temperatureC?: number | null;
}

const WEEKDAYS_PT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"] as const;
const MONTHS_PT = [
	"jan",
	"fev",
	"mar",
	"abr",
	"mai",
	"jun",
	"jul",
	"ago",
	"set",
	"out",
	"nov",
	"dez",
] as const;

function formatTopBarClock(now: Date): { date: string; time: string } {
	const weekday = WEEKDAYS_PT[now.getDay()];
	const day = now.getDate();
	const month = MONTHS_PT[now.getMonth()];
	const hours = String(now.getHours()).padStart(2, "0");
	const minutes = String(now.getMinutes()).padStart(2, "0");
	return {
		date: `${weekday} ${day} de ${month}`,
		time: `${hours}:${minutes}`,
	};
}

export function WindowControls() {
	const [desktop, setDesktop] = useState(false);
	const [appWindow, setAppWindow] = useState<TauriWindow | null>(null);
	const [isMaximized, setIsMaximized] = useState(false);
	const [topBar, setTopBar] = useState<TopBarPreferences>(
		() => getAppearancePreferences().topBar,
	);
	const [clock, setClock] = useState(() => formatTopBarClock(new Date()));
	const [metrics, setMetrics] = useState<SystemMetricsSnapshot | null>(null);
	const { data: networkAddresses } = useNetworkAddresses(desktop && topBar.serverEnabled);

	const clockActive = topBar.clockEnabled && (topBar.showDate || topBar.showTime);
	const metricsActive =
		topBar.metricsEnabled &&
		(topBar.showRam ||
			topBar.showCpu ||
			topBar.showCpuGhz ||
			topBar.showTemperature);

	useEffect(() => {
		const desktopWindow = window as WalunaDesktopWindow;
		const isDesktop = Boolean(
			desktopWindow.__WALUNA_DESKTOP || desktopWindow.__TAURI_INTERNALS__,
		);
		setDesktop(isDesktop);
		if (!isDesktop) return;

		setTopBar(getAppearancePreferences().topBar);
		document.documentElement.dataset.walunaWindowControls = "on";
		void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => {
			setAppWindow(getCurrentWindow());
		});

		const onAppearanceChanged = (event: Event) => {
			const detail = (event as CustomEvent<AppearancePreferences>).detail;
			if (detail?.topBar) {
				setTopBar(detail.topBar);
			} else {
				setTopBar(getAppearancePreferences().topBar);
			}
		};
		window.addEventListener("waluna-appearance-changed", onAppearanceChanged);

		return () => {
			window.removeEventListener(
				"waluna-appearance-changed",
				onAppearanceChanged,
			);
			delete document.documentElement.dataset.walunaWindowControls;
		};
	}, []);

	useEffect(() => {
		if (!desktop || !clockActive) return;
		const tick = () => setClock(formatTopBarClock(new Date()));
		tick();
		const interval = window.setInterval(tick, 1000);
		return () => window.clearInterval(interval);
	}, [desktop, clockActive]);

	useEffect(() => {
		if (!desktop || !metricsActive) return;
		let cancelled = false;
		let invokeFn:
			| ((cmd: string) => Promise<SystemMetricsSnapshot>)
			| null = null;

		const poll = async () => {
			if (cancelled || document.visibilityState === "hidden") return;
			try {
				if (!invokeFn) {
					const mod = await import("@tauri-apps/api/core");
					invokeFn = mod.invoke as (
						cmd: string,
					) => Promise<SystemMetricsSnapshot>;
				}
				const snapshot = await invokeFn("waluna_system_metrics");
				if (!cancelled && snapshot) setMetrics(snapshot);
			} catch {
				// Ignore transient metric read errors outside Tauri runtime.
			}
		};

		void poll();
		const interval = window.setInterval(() => {
			void poll();
		}, 2000);
		const onVisibility = () => {
			if (document.visibilityState === "visible") void poll();
		};
		document.addEventListener("visibilitychange", onVisibility);

		return () => {
			cancelled = true;
			window.clearInterval(interval);
			document.removeEventListener("visibilitychange", onVisibility);
		};
	}, [desktop, metricsActive]);

	useEffect(() => {
		if (!desktop || !appWindow) return;

		let unlistenResize: (() => void) | null = null;
		const syncMaximized = () => {
			void appWindow
				.isMaximized()
				.then(setIsMaximized)
				.catch(() => {});
		};
		syncMaximized();
		void appWindow
			.onResized(syncMaximized)
			.then((fn) => {
				unlistenResize = fn;
			})
			.catch(() => {});

		let dragThresholdPx = 5;
		let pendingDrag: { x: number; y: number } | null = null;

		const clearPendingDrag = () => {
			if (!pendingDrag) return;
			pendingDrag = null;
			window.removeEventListener("mousemove", handleMouseMove, true);
			window.removeEventListener("mouseup", clearPendingDrag, true);
			window.removeEventListener("blur", clearPendingDrag);
		};

		const handleMouseMove = (event: MouseEvent) => {
			if (!pendingDrag) return;
			if ((event.buttons & 1) !== 1) {
				clearPendingDrag();
				return;
			}
			if (
				Math.hypot(event.clientX - pendingDrag.x, event.clientY - pendingDrag.y) <
				dragThresholdPx
			) {
				return;
			}
			clearPendingDrag();
			void startWindowDrag(appWindow);
		};

		const handleMouseDown = (event: MouseEvent) => {
			if (!shouldStartWindowDrag(event) || event.detail > 1) return;
			clearPendingDrag();
			pendingDrag = { x: event.clientX, y: event.clientY };
			window.addEventListener("mousemove", handleMouseMove, true);
			window.addEventListener("mouseup", clearPendingDrag, true);
			window.addEventListener("blur", clearPendingDrag);
		};
		const handleDoubleClick = (event: MouseEvent) => {
			clearPendingDrag();
			if (!shouldStartWindowDrag(event)) return;
			event.preventDefault();
			void runWindowAction(appWindow, "maximize", setIsMaximized);
		};

		window.addEventListener("mousedown", handleMouseDown, true);
		window.addEventListener("dblclick", handleDoubleClick, true);
		return () => {
			clearPendingDrag();
			unlistenResize?.();
			window.removeEventListener("mousedown", handleMouseDown, true);
			window.removeEventListener("dblclick", handleDoubleClick, true);
		};
	}, [appWindow, desktop]);

	if (!desktop) return null;

	const serverAddress = topBar.serverEnabled
		? pickNetworkAddress(networkAddresses ?? [], topBar.serverIp)
		: null;

	const clockNode: ReactNode = clockActive ? (
		<div
			key="clock"
			className="flex items-center gap-2 whitespace-nowrap text-[12px] font-medium tracking-tight text-zinc-100/90 tabular-nums"
		>
			{topBar.showDate && <span>{clock.date}</span>}
			{topBar.showTime && <span className="text-zinc-100">{clock.time}</span>}
		</div>
	) : null;

	const visibleMetricItems: ReactNode[] = [];
	if (metricsActive && metrics) {
		if (topBar.showRam && metrics.ramPercent != null) {
			visibleMetricItems.push(
				<span
					key="ram"
					className="inline-flex items-center gap-1"
					title="Uso de RAM"
				>
					<MemoryStick className="size-3.5 text-zinc-300/85" />
					{metrics.ramPercent}%
				</span>,
			);
		}
		if (topBar.showCpu && metrics.cpuPercent != null) {
			visibleMetricItems.push(
				<span
					key="cpu"
					className="inline-flex items-center gap-1"
					title="Uso de CPU"
				>
					<Cpu className="size-3.5 text-zinc-300/85" />
					{metrics.cpuPercent}%
				</span>,
			);
		}
		if (topBar.showCpuGhz && metrics.cpuGhz != null) {
			visibleMetricItems.push(
				<span
					key="ghz"
					className="inline-flex items-center gap-1"
					title="Frequência da CPU"
				>
					<Cpu className="size-3.5 text-zinc-300/85" />
					{metrics.cpuGhz.toFixed(1)} GHz
				</span>,
			);
		}
		if (topBar.showTemperature && metrics.temperatureC != null) {
			visibleMetricItems.push(
				<span
					key="temp"
					className="inline-flex items-center gap-1"
					title="Temperatura"
				>
					<Thermometer className="size-3.5 text-zinc-300/85" />
					{metrics.temperatureC}°C
				</span>,
			);
		}
	}

	const metricsNode: ReactNode =
		visibleMetricItems.length > 0 ? (
			<div
				key="metrics"
				className="flex items-center gap-3 whitespace-nowrap text-[11.5px] font-medium text-zinc-200/90 tabular-nums"
			>
				{visibleMetricItems}
			</div>
		) : null;

	const slots: Record<TopBarSlot, ReactNode[]> = {
		left: [],
		center: [],
		right: [],
	};
	if (serverAddress) {
		slots[topBar.serverPosition].push(
			<span
				key="server"
				className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11.5px] font-medium text-zinc-200/90 tabular-nums"
				title={`IP na rede · ${serverAddress.name}`}
			>
				<Server aria-hidden="true" className="size-3.5 text-zinc-300/85" />
				<span className="sr-only">IP na rede: </span>
				{serverAddress.ip}
			</span>,
		);
	}
	if (clockNode) slots[topBar.clockPosition].push(clockNode);
	if (metricsNode) slots[topBar.metricsPosition].push(metricsNode);

	return (
		<div
			data-waluna-window-drag-bar="true"
			className="waluna-desktop-chrome fixed inset-x-0 top-0 z-[210] flex h-9 items-center justify-between bg-transparent px-2 select-none [text-shadow:0_1px_4px_rgba(0,0,0,0.85)]"
		>
			{/* Left slot */}
			<div className="flex min-w-0 items-center gap-4 pl-1.5">
				{slots.left}
			</div>

			{/* Center slot */}
			{slots.center.length > 0 && (
				<div className="pointer-events-none absolute left-1/2 flex -translate-x-1/2 items-center gap-4">
					{slots.center}
				</div>
			)}

			{/* Right slot + window controls */}
			<div className="flex items-center gap-3">
				{slots.right.length > 0 && (
					<div className="hidden items-center gap-4 sm:flex">
						{slots.right}
					</div>
				)}

				<div
					data-waluna-no-window-drag="true"
					className="flex items-center gap-1"
				>
					<button
						type="button"
						aria-label="Minimizar"
						title="Minimizar"
						onClick={() =>
							void runWindowAction(appWindow, "minimize", setIsMaximized)
						}
						className="flex h-8 w-10 items-center justify-center rounded-md bg-transparent text-zinc-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
					>
						<Minus className="size-4" />
					</button>
					<button
						type="button"
						aria-label={isMaximized ? "Restaurar janela" : "Maximizar janela"}
						title={isMaximized ? "Restaurar janela" : "Maximizar janela"}
						onClick={() =>
							void runWindowAction(appWindow, "maximize", setIsMaximized)
						}
						className="flex h-8 w-10 items-center justify-center rounded-md bg-transparent text-zinc-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
					>
						{isMaximized ? (
							<Copy className="size-3.5" />
						) : (
							<Square className="size-3.5" />
						)}
					</button>
					<button
						type="button"
						aria-label="Fechar para a bandeja"
						title="Fechar para a bandeja"
						onClick={() =>
							void runWindowAction(appWindow, "close", setIsMaximized)
						}
						className="flex h-8 w-10 items-center justify-center rounded-md bg-transparent text-zinc-300 transition-colors hover:bg-red-500/80 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
					>
						<X className="size-4" />
					</button>
				</div>
			</div>
		</div>
	);
}

function shouldStartWindowDrag(event: MouseEvent) {
	if (event.defaultPrevented || event.button !== 0) return false;

	const target = event.target;
	if (!(target instanceof Element)) return event.clientY <= 36;

	const inDragRegion =
		event.clientY <= 36 ||
		Boolean(target.closest("[data-waluna-window-drag-bar]"));
	if (!inDragRegion) return false;

	return !target.closest(
		[
			"button",
			"a",
			"input",
			"textarea",
			"select",
			"summary",
			"[role='button']",
			"[role='link']",
			"[contenteditable='true']",
			"[data-waluna-no-window-drag]",
		].join(","),
	);
}

async function runWindowAction(
	appWindow: TauriWindow | null,
	action: WindowAction,
	onMaximizedChange?: (maximized: boolean) => void,
) {
	if (!appWindow) return;
	if (action === "minimize") {
		await appWindow.minimize();
		return;
	}
	if (action === "maximize") {
		try {
			const current = await appWindow.isMaximized();
			if (current) {
				await appWindow.unmaximize();
				onMaximizedChange?.(false);
			} else {
				await appWindow.maximize();
				onMaximizedChange?.(true);
			}
		} catch {
			await appWindow.toggleMaximize();
		}
		return;
	}
	await appWindow.close();
}

async function startWindowDrag(appWindow: TauriWindow | null) {
	if (!appWindow) return;
	await appWindow.startDragging();
}
