import type { Window as TauriWindow } from "@tauri-apps/api/window";
import { Cpu, Maximize2, MemoryStick, Minus, Server, Thermometer, X } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import {
	type AppearancePreferences,
	getAppearancePreferences,
	type TopBarPreferences,
	type TopBarSlot,
} from "@/lib/settings";
import { cn } from "@/lib/utils";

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

const controls: Array<{
	action: WindowAction;
	label: string;
	icon: typeof Minus;
	danger?: boolean;
}> = [
	{ action: "minimize", label: "Minimizar", icon: Minus },
	{ action: "maximize", label: "Maximizar", icon: Maximize2 },
	{ action: "close", label: "Fechar", icon: X, danger: true },
];

export function WindowControls() {
	const [desktop, setDesktop] = useState(false);
	const [appWindow, setAppWindow] = useState<TauriWindow | null>(null);
	const [topBar, setTopBar] = useState<TopBarPreferences>(
		() => getAppearancePreferences().topBar,
	);
	const [clock, setClock] = useState(() => formatTopBarClock(new Date()));
	const [metrics, setMetrics] = useState<SystemMetricsSnapshot | null>(null);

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

		const handleMouseDown = (event: MouseEvent) => {
			if (!shouldStartWindowDrag(event) || event.detail > 1) return;
			event.preventDefault();
			void startWindowDrag(appWindow);
		};
		const handleDoubleClick = (event: MouseEvent) => {
			if (!shouldStartWindowDrag(event)) return;
			event.preventDefault();
			void runWindowAction(appWindow, "maximize");
		};

		window.addEventListener("mousedown", handleMouseDown, true);
		window.addEventListener("dblclick", handleDoubleClick, true);
		return () => {
			window.removeEventListener("mousedown", handleMouseDown, true);
			window.removeEventListener("dblclick", handleDoubleClick, true);
		};
	}, [appWindow, desktop]);

	if (!desktop) return null;

	const serverAddress = topBar.serverEnabled
		? formatServerAddress(window.__WALUNA_DESKTOP_API_URL__)
		: null;

	const clockNode: ReactNode = clockActive ? (
		<div
			key="clock"
			data-tauri-drag-region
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
				data-tauri-drag-region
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
				data-tauri-drag-region
				className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11.5px] font-medium text-zinc-200/90 tabular-nums"
				title="Endereço do servidor Waluna"
			>
				<Server aria-hidden="true" className="size-3.5 text-zinc-300/85" />
				<span className="sr-only">Servidor: </span>
				{serverAddress}
			</span>,
		);
	}
	if (clockNode) slots[topBar.clockPosition].push(clockNode);
	if (metricsNode) slots[topBar.metricsPosition].push(metricsNode);

	return (
		<div
			data-tauri-drag-region
			className="waluna-desktop-chrome fixed inset-x-0 top-0 z-[210] flex h-9 items-center justify-between bg-transparent px-2 select-none [text-shadow:0_1px_4px_rgba(0,0,0,0.85)]"
		>
			{/* Left slot */}
			<div
				data-tauri-drag-region
				className="flex min-w-0 items-center gap-4 pl-1.5"
			>
				{slots.left}
			</div>

			{/* Center slot */}
			{slots.center.length > 0 && (
				<div
					data-tauri-drag-region
					className="pointer-events-none absolute left-1/2 flex -translate-x-1/2 items-center gap-4"
				>
					{slots.center}
				</div>
			)}

			{/* Right slot + window controls */}
			<div className="flex items-center gap-3">
				{slots.right.length > 0 && (
					<div
						data-tauri-drag-region
						className="hidden items-center gap-4 sm:flex"
					>
						{slots.right}
					</div>
				)}

				<div className="flex items-center gap-0.5">
					{controls.map((control) => {
						const Icon = control.icon;
						return (
							<button
								key={control.action}
								type="button"
								aria-label={control.label}
								title={control.label}
								onClick={() => runWindowAction(appWindow, control.action)}
								className={cn(
									"flex size-7 items-center justify-center rounded-md text-zinc-300 transition-colors",
									"bg-transparent hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50",
									control.danger && "hover:bg-red-500/80 hover:text-white",
								)}
							>
								<Icon className="size-4" />
							</button>
						);
					})}
				</div>
			</div>
		</div>
	);
}

export function formatServerAddress(apiUrl: string | undefined): string | null {
	if (!apiUrl) return null;
	try {
		const url = new URL(apiUrl);
		return url.protocol === "http:" || url.protocol === "https:" ? url.host : null;
	} catch {
		return null;
	}
}

function shouldStartWindowDrag(event: MouseEvent) {
	if (event.defaultPrevented || event.button !== 0) return false;

	const target = event.target;
	if (!(target instanceof Element)) return event.clientY <= 36;

	const inDragRegion =
		event.clientY <= 36 || Boolean(target.closest("[data-tauri-drag-region]"));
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
) {
	if (!appWindow) return;
	if (action === "minimize") {
		window.dispatchEvent(new CustomEvent("waluna:desktop-hidden"));
		await appWindow.minimize();
	} else if (action === "maximize") await appWindow.toggleMaximize();
	else await appWindow.close();
}

async function startWindowDrag(appWindow: TauriWindow | null) {
	if (!appWindow) return;
	await appWindow.startDragging();
}
