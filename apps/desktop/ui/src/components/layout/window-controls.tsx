import type { Window as TauriWindow } from "@tauri-apps/api/window";
import {
	Bell,
	Copy,
	Cpu,
	MemoryStick,
	Minus,
	Server,
	Square,
	Thermometer,
	Users,
	X,
} from "lucide-react";
import type { ReactNode, PointerEvent as ReactPointerEvent } from "react";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import {
	pickNetworkAddress,
	useNetworkAddresses,
} from "@/hooks/useNetworkAddresses";
import { type UiLocale, useI18n } from "@/lib/i18n";
import {
	type AppearancePreferences,
	getAppearancePreferences,
	getTopBarItemPosition,
	isTopBarMetricItemId,
	placeTopBarItemAtCenter,
	type TopBarItemId,
	type TopBarPreferences,
	type TopBarSlot,
	updateAppearancePreferences,
} from "@/lib/settings";
import {
	getTopBarDropGeometry,
	getTopBarDropPinnedPositions,
	getTopBarSlotForX,
	layoutTopBarItems,
	resolveTopBarDropPlacement,
	type TopBarDropGeometry,
	type TopBarDropLanding,
	type TopBarDropPlacement,
	type TopBarItemBox,
	type TopBarLayoutItem,
} from "@/lib/top-bar-drag";
import { cn } from "@/lib/utils";
import { useWatchTogether } from "@/features/rooms/context/watch-together-context";
import { TopBarNotifications } from "./TopBarNotifications";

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

interface TopBarDropGuides {
	left: number;
	dividerLeft: number;
	dividerRight: number;
	right: number;
	center: number;
}

interface TopBarDragState {
	itemId: TopBarItemId;
	targetSlot: TopBarSlot;
	guides: TopBarDropGuides;
	landing: TopBarDropLanding;
	ghostWidth: number;
	ghostHeight: number;
	ghostX: number;
	ghostY: number;
}

interface TopBarLayoutState {
	boxes: Partial<Record<TopBarItemId, TopBarItemBox>>;
	originLeft: number;
	originTop: number;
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

const DRAG_ACTIVATION_PX = 4;
const LAYOUT_EPSILON = 0.25;

function formatTopBarClock(
	now: Date,
	locale: UiLocale,
): { date: string; time: string } {
	const hours = String(now.getHours()).padStart(2, "0");
	const minutes = String(now.getMinutes()).padStart(2, "0");
	if (locale === "pt-BR") {
		const weekday = WEEKDAYS_PT[now.getDay()];
		const day = now.getDate();
		const month = MONTHS_PT[now.getMonth()];
		return {
			date: `${weekday} ${day} de ${month}`,
			time: `${hours}:${minutes}`,
		};
	}
	const formattedDate = new Intl.DateTimeFormat(locale, {
		weekday: "short",
		month: "short",
		day: "numeric",
	}).format(now);
	return {
		date: formattedDate,
		time: `${hours}:${minutes}`,
	};
}

export function WindowControls({
	inFullPlayer = false,
}: {
	inFullPlayer?: boolean;
} = {}) {
	const { t, locale } = useI18n();
	const [desktop, setDesktop] = useState(false);
	const watchTogether = useWatchTogether();
	const [appWindow, setAppWindow] = useState<TauriWindow | null>(null);
	const [isMaximized, setIsMaximized] = useState(false);
	const [topBar, setTopBar] = useState<TopBarPreferences>(
		() => getAppearancePreferences().topBar,
	);
	const [clock, setClock] = useState(() =>
		formatTopBarClock(new Date(), locale),
	);
	const [metrics, setMetrics] = useState<SystemMetricsSnapshot | null>(null);
	const [dragState, setDragState] = useState<TopBarDragState | null>(null);
	const [layoutState, setLayoutState] = useState<TopBarLayoutState | null>(
		null,
	);
	const layoutRef = useRef<TopBarLayoutState | null>(null);
	layoutRef.current = layoutState;
	const barRef = useRef<HTMLDivElement>(null);
	const controlsRef = useRef<HTMLDivElement>(null);
	const topBarRef = useRef(topBar);
	topBarRef.current = topBar;
	const suppressClickRef = useRef(false);
	const dragRef = useRef<{
		itemId: TopBarItemId;
		pointerId: number;
		active: boolean;
		geometry: TopBarDropGeometry;
		guides: TopBarDropGuides;
		baseTopBar: TopBarPreferences;
		items: TopBarLayoutItem[];
		itemWidth: number;
		itemHeight: number;
		offsetX: number;
		offsetY: number;
	} | null>(null);
	const dragCleanupRef = useRef<(() => void) | null>(null);

	useEffect(() => {
		return () => {
			dragCleanupRef.current?.();
			dragCleanupRef.current = null;
			dragRef.current = null;
			suppressClickRef.current = false;
		};
	}, []);

	const { data: networkAddresses } = useNetworkAddresses(
		desktop && topBar.serverEnabled,
	);

	const clockActive =
		topBar.clockEnabled && (topBar.showDate || topBar.showTime);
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
		const tick = () => setClock(formatTopBarClock(new Date(), locale));
		tick();
		const interval = window.setInterval(tick, 1000);
		return () => window.clearInterval(interval);
	}, [desktop, clockActive, locale]);

	useEffect(() => {
		if (!desktop || !metricsActive) return;
		let cancelled = false;
		let invokeFn: ((cmd: string) => Promise<SystemMetricsSnapshot>) | null =
			null;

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

		const dragThresholdPx = 5;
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
				Math.hypot(
					event.clientX - pendingDrag.x,
					event.clientY - pendingDrag.y,
				) < dragThresholdPx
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

	const serverAddress = topBar.serverEnabled
		? pickNetworkAddress(networkAddresses ?? [], topBar.serverIp)
		: null;

	// biome-ignore lint/correctness/useExhaustiveDependencies: content updates (clock, metrics, server IP) change widget widths even when topBar itself is unchanged.
	useLayoutEffect(() => {
		if (!desktop) return;
		const recomputeLayout = () => {
			const bar = barRef.current;
			if (!bar) return;
			const barRect = bar.getBoundingClientRect();
			if (barRect.width <= 0 || barRect.height <= 0) return;
			const controlsRect = controlsRef.current?.getBoundingClientRect() ?? null;
			const geometry = getTopBarDropGeometry(barRect, controlsRect);
			const items = collectTopBarItems(bar, topBar.itemOrder);
			if (items.length === 0) return;
			const boxes: Partial<Record<TopBarItemId, TopBarItemBox>> = {};
			for (const box of layoutTopBarItems(topBar, items, geometry)) {
				boxes[box.id] = box;
			}
			const nextLayout: TopBarLayoutState = {
				boxes,
				originLeft: geometry.barLeft,
				originTop: geometry.barTop,
			};
			const previous = layoutRef.current;
			if (previous && topBarLayoutsEqual(previous, nextLayout)) return;
			setLayoutState(nextLayout);
		};
		recomputeLayout();
		window.addEventListener("resize", recomputeLayout);
		let observer: ResizeObserver | null = null;
		if (typeof ResizeObserver !== "undefined") {
			observer = new ResizeObserver(() => recomputeLayout());
			if (barRef.current) observer.observe(barRef.current);
			if (controlsRef.current) observer.observe(controlsRef.current);
			for (const node of barRef.current?.querySelectorAll<HTMLElement>(
				"[data-topbar-item]",
			) ?? []) {
				observer.observe(node);
			}
		}
		return () => {
			window.removeEventListener("resize", recomputeLayout);
			observer?.disconnect();
		};
	}, [
		desktop,
		topBar,
		clock.date,
		clock.time,
		metrics,
		serverAddress?.ip,
		inFullPlayer,
		watchTogether?.room?.peers.length,
		watchTogether?.unreadCount,
		watchTogether?.panelOpen,
	]);

	const beginItemDrag = useCallback(
		(event: ReactPointerEvent<HTMLElement>, itemId: TopBarItemId) => {
			if (event.button !== 0 || dragRef.current) return;
			// Controls inside the notifications popover are not drag handles.
			if (
				(event.target as Element | null)?.closest?.(
					".waluna-notification-popover, [data-waluna-no-topbar-drag]",
				)
			) {
				return;
			}
			const bar = barRef.current;
			const barRect = bar?.getBoundingClientRect();
			const itemNode = event.currentTarget;
			const itemRect = itemNode.getBoundingClientRect();
			if (!bar || !barRect || itemRect.width <= 0 || itemRect.height <= 0) {
				return;
			}
			event.stopPropagation();

			const pointerId = event.pointerId;
			const items = collectTopBarItems(bar, topBarRef.current.itemOrder);
			if (!items.some((item) => item.id === itemId)) {
				items.push({
					id: itemId,
					width: itemRect.width,
					height: itemRect.height,
				});
			}
			const controlsRect = controlsRef.current?.getBoundingClientRect() ?? null;
			const geometry = getTopBarDropGeometry(barRect, controlsRect);
			const guides: TopBarDropGuides = {
				left: geometry.usableLeft - geometry.barLeft,
				dividerLeft: geometry.dividerLeft - geometry.barLeft,
				dividerRight: geometry.dividerRight - geometry.barLeft,
				right: geometry.usableRight - geometry.barLeft,
				center: geometry.center - geometry.barLeft,
			};
			const op = {
				itemId,
				pointerId,
				active: false,
				geometry,
				guides,
				baseTopBar: topBarRef.current,
				items,
				itemWidth: itemRect.width,
				itemHeight: itemRect.height,
				offsetX: event.clientX - itemRect.left,
				offsetY: event.clientY - itemRect.top,
			};
			dragRef.current = op;
			const startX = event.clientX;
			const startY = event.clientY;

			const removeListeners = () => {
				window.removeEventListener("pointermove", onMove, true);
				window.removeEventListener("pointerup", onUp, true);
				window.removeEventListener("pointercancel", onCancel, true);
				window.removeEventListener("blur", onBlur);
			};
			const releaseCapture = () => {
				try {
					if (bar.hasPointerCapture?.(pointerId)) {
						bar.releasePointerCapture(pointerId);
					}
				} catch {
					// Ignore release failures after unmount.
				}
			};
			const abort = () => {
				removeListeners();
				releaseCapture();
				dragRef.current = null;
				dragCleanupRef.current = null;
			};
			dragCleanupRef.current = abort;
			const finish = (resetClickSuppression = false) => {
				abort();
				if (resetClickSuppression) suppressClickRef.current = false;
				setDragState(null);
			};

			const resolvePlacement = (clientX: number): TopBarDropPlacement =>
				resolveTopBarDropPlacement(
					op.baseTopBar,
					itemId,
					op.items,
					op.geometry,
					clientX - op.offsetX,
				);

			const publish = (clientX: number, clientY: number) => {
				const placement = resolvePlacement(clientX);
				const targetSlot = getTopBarSlotForX(
					placement.left + placement.width / 2,
					op.geometry,
				);
				setDragState({
					itemId,
					targetSlot,
					guides,
					landing: placement,
					ghostWidth: op.itemWidth,
					ghostHeight: op.itemHeight,
					ghostX: clientX - op.offsetX,
					ghostY: clientY - op.offsetY,
				});
			};

			const onMove = (moveEvent: PointerEvent) => {
				const current = dragRef.current;
				if (!current || current.pointerId !== pointerId) return;
				const wasActive = current.active;
				if (!wasActive) {
					if (moveEvent.pointerType === "mouse" && moveEvent.buttons === 0) {
						finish(true);
						return;
					}
					const dx = moveEvent.clientX - startX;
					const dy = moveEvent.clientY - startY;
					if (Math.hypot(dx, dy) < DRAG_ACTIVATION_PX) return;
					current.active = true;
					suppressClickRef.current = true;
					try {
						bar.setPointerCapture?.(pointerId);
					} catch {
						// Pointer capture is best-effort.
					}
				}
				if (moveEvent.cancelable) moveEvent.preventDefault();
				publish(moveEvent.clientX, moveEvent.clientY);
			};

			const onUp = (upEvent: PointerEvent) => {
				const current = dragRef.current;
				if (!current || current.pointerId !== pointerId) return;
				if (!current.active) {
					finish();
					return;
				}
				// Recompute from release coordinates so fast drops always
				// commit to the exact landing spot last shown under the pointer.
				const placement = resolvePlacement(upEvent.clientX);
				const targetSlot = getTopBarSlotForX(
					placement.left + placement.width / 2,
					current.geometry,
				);
				const pinnedPositions = getTopBarDropPinnedPositions(
					current.baseTopBar,
					current.itemId,
					current.items,
					current.geometry,
				);
				finish();
				const nextTopBar = placeTopBarItemAtCenter(
					topBarRef.current,
					current.itemId,
					placement.center,
					targetSlot,
					pinnedPositions,
				);
				setTopBar(nextTopBar);
				updateAppearancePreferences({ topBar: nextTopBar });
				window.setTimeout(() => {
					suppressClickRef.current = false;
				}, 80);
			};

			const onCancel = (cancelEvent: PointerEvent) => {
				const current = dragRef.current;
				if (!current || current.pointerId !== cancelEvent.pointerId) return;
				finish(true);
			};
			const onBlur = () => finish(true);

			window.addEventListener("pointermove", onMove, true);
			window.addEventListener("pointerup", onUp, true);
			window.addEventListener("pointercancel", onCancel, true);
			window.addEventListener("blur", onBlur);
		},
		[],
	);

	if (!desktop) return null;

	const visibleMetricItems: Partial<Record<TopBarItemId, ReactNode>> = {};
	if (metricsActive && metrics) {
		if (topBar.showRam && metrics.ramPercent != null) {
			visibleMetricItems.ram = (
				<span
					className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11.5px] font-medium text-zinc-200/90 tabular-nums"
					title={t("topbar.ramDragTitle")}
				>
					<MemoryStick
						aria-hidden="true"
						className="size-3.5 text-zinc-300/85"
					/>
					{metrics.ramPercent}%
				</span>
			);
		}
		if (topBar.showCpu && metrics.cpuPercent != null) {
			visibleMetricItems.cpu = (
				<span
					className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11.5px] font-medium text-zinc-200/90 tabular-nums"
					title={t("topbar.cpuDragTitle")}
				>
					<Cpu aria-hidden="true" className="size-3.5 text-zinc-300/85" />
					{metrics.cpuPercent}%
				</span>
			);
		}
		if (topBar.showCpuGhz && metrics.cpuGhz != null) {
			visibleMetricItems.cpuGhz = (
				<span
					className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11.5px] font-medium text-zinc-200/90 tabular-nums"
					title={t("topbar.cpuGhzDragTitle")}
				>
					<Cpu aria-hidden="true" className="size-3.5 text-zinc-300/85" />
					{metrics.cpuGhz.toFixed(1)} GHz
				</span>
			);
		}
		if (topBar.showTemperature && metrics.temperatureC != null) {
			visibleMetricItems.temperature = (
				<span
					className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11.5px] font-medium text-zinc-200/90 tabular-nums"
					title={t("topbar.tempDragTitle")}
				>
					<Thermometer
						aria-hidden="true"
						className="size-3.5 text-zinc-300/85"
					/>
					{metrics.temperatureC}°C
				</span>
			);
		}
	}

	const renderItemContent = (
		itemId: TopBarItemId,
		slot: TopBarSlot,
		ghost = false,
	): ReactNode => {
		let content: ReactNode = null;
		if (itemId === "server" && serverAddress) {
			content = (
				<span
					className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11.5px] font-medium text-zinc-200/90 tabular-nums"
					title={t("topbar.serverDragTitle", { name: serverAddress.name })}
				>
					<Server aria-hidden="true" className="size-3.5 text-zinc-300/85" />
					<span className="sr-only">{t("settings.topBar.server")}: </span>
					{serverAddress.ip}
				</span>
			);
		} else if (itemId === "clock" && clockActive) {
			content = (
				<div
					title={t("topbar.clockDragTitle")}
					className="flex items-center gap-2 whitespace-nowrap text-[12px] font-medium tracking-tight text-zinc-100/90 tabular-nums"
				>
					{topBar.showDate && <span>{clock.date}</span>}
					{topBar.showTime && (
						<span className="text-zinc-100">{clock.time}</span>
					)}
				</div>
			);
		} else if (itemId === "notifications" && topBar.notificationsEnabled) {
			content = ghost ? (
				<span className="inline-flex size-7 items-center justify-center text-zinc-100">
					<Bell className="size-3.5" />
				</span>
			) : (
				<TopBarNotifications slot={slot} suppressClickRef={suppressClickRef} />
			);
		} else if (
			itemId === "watchTogether" &&
			topBar.watchTogetherEnabled &&
			!inFullPlayer &&
			watchTogether
		) {
			content = ghost ? (
				<span className="inline-flex size-7 items-center justify-center text-zinc-100">
					<Users className="size-3.5" />
				</span>
			) : (
				<button
					type="button"
					aria-label={
						watchTogether.room
							? t("topbar.wtRoomAria", {
									count: watchTogether.room.peers.length,
								})
							: t("settings.topBar.watchTogether")
					}
					title={
						watchTogether.room
							? t("topbar.wtRoomDragTitle", {
									count: watchTogether.room.peers.length,
								})
							: t("topbar.wtDragTitle")
					}
					onClick={() => {
						if (suppressClickRef.current) return;
						if (watchTogether.room) {
							watchTogether.togglePanel();
						} else {
							watchTogether.openModal();
						}
					}}
					className={cn(
						"relative inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40",
						watchTogether.room
							? "bg-white/[0.11] text-white hover:bg-white/[0.17]"
							: "bg-transparent text-zinc-200/90 hover:bg-white/10 hover:text-white",
					)}
				>
					<Users className="size-3.5" />
					{watchTogether.room && (
						<>
							<span className="size-1.5 rounded-full bg-emerald-400" />
							<span className="tabular-nums">
								{watchTogether.room.peers.length}
							</span>
						</>
					)}
					{watchTogether.unreadCount > 0 && !watchTogether.panelOpen && (
						<span className="inline-flex min-w-[15px] items-center justify-center rounded-full bg-zinc-100 px-1 text-[9.5px] font-bold text-zinc-950 tabular-nums">
							{watchTogether.unreadCount > 9
								? "9+"
								: watchTogether.unreadCount}
						</span>
					)}
				</button>
			);
		} else if (visibleMetricItems[itemId]) {
			content = visibleMetricItems[itemId];
		}

		return content;
	};

	const renderedItems: ReactNode[] = [];
	for (const itemId of topBar.itemOrder) {
		const slot = getTopBarItemPosition(topBar, itemId);
		const content = renderItemContent(itemId, slot);
		if (!content) continue;
		const isBeingDragged = dragState?.itemId === itemId;
		const box = layoutState?.boxes[itemId];
		const positioned = Boolean(layoutState && box);
		renderedItems.push(
			<div
				key={itemId}
				data-topbar-item={itemId}
				data-topbar-dragging={isBeingDragged ? "true" : undefined}
				data-waluna-no-window-drag="true"
				onPointerDown={(event) => beginItemDrag(event, itemId)}
				style={{
					left:
						positioned && layoutState && box
							? box.left - layoutState.originLeft
							: 0,
					top:
						positioned && layoutState && box
							? box.top - layoutState.originTop
							: 0,
					visibility: positioned ? "visible" : "hidden",
				}}
				className={cn(
					"absolute z-10 flex touch-none items-center rounded-md px-1 py-0.5 transition-colors duration-150 select-none",
					isTopBarMetricItemId(itemId) && "hidden sm:flex",
					isBeingDragged
						? "pointer-events-none z-20 cursor-grabbing bg-zinc-800/20 opacity-25 outline outline-1 outline-dashed outline-white/20 [&_*]:pointer-events-none"
						: "cursor-grab hover:bg-white/[0.06]",
				)}
			>
				{content}
			</div>,
		);
	}

	return (
		<div
			ref={barRef}
			data-waluna-window-drag-bar="true"
			className="waluna-desktop-chrome fixed inset-x-0 top-0 z-[300] flex h-9 items-center bg-transparent px-2 select-none [text-shadow:0_1px_4px_rgba(0,0,0,0.85)]"
		>
			{/* Drop zones, center marker and guide only while dragging */}
			{dragState && (
				<div
					aria-hidden="true"
					className="pointer-events-none absolute inset-0 z-0"
				>
					<span
						data-topbar-center-marker="true"
						style={{ left: dragState.guides.center }}
						className="absolute top-0 h-2 w-[1.5px] -translate-x-1/2 bg-white/35"
					/>
					{(["left", "center", "right"] as const).map((zone) => {
						const start =
							zone === "left"
								? dragState.guides.left
								: zone === "center"
									? dragState.guides.dividerLeft
									: dragState.guides.dividerRight;
						const end =
							zone === "left"
								? dragState.guides.dividerLeft
								: zone === "center"
									? dragState.guides.dividerRight
									: dragState.guides.right;
						const active = dragState.targetSlot === zone;
						return (
							<div
								key={zone}
								data-topbar-zone={zone}
								data-active={active ? "true" : "false"}
								className={cn(
									"absolute inset-y-1 rounded-md border transition-colors duration-150",
									active
										? "border-white/25 bg-white/[0.07]"
										: "border-white/[0.05] bg-white/[0.015]",
								)}
								style={{
									left: start,
									width: Math.max(0, end - start),
								}}
							/>
						);
					})}
					<span
						data-topbar-center-guide="true"
						style={{ left: dragState.guides.center }}
						className="absolute inset-y-1 w-0 -translate-x-1/2 border-l border-dashed border-white/30"
					/>
					<span
						aria-hidden="true"
						data-topbar-center-label="true"
						style={{ left: dragState.guides.center }}
						className="absolute top-0.5 -translate-x-1/2 rounded bg-zinc-950/75 px-1 text-[8px] leading-3 font-medium tracking-wide text-white/65 uppercase"
					>
						{t("topbar.centerGuide")}
					</span>
				</div>
			)}

			{renderedItems}

			{/* Window controls stay in normal flow and define the right boundary */}
			<div
				ref={controlsRef}
				data-waluna-no-window-drag="true"
				className="relative z-20 ml-auto flex items-center gap-1"
			>
				<button
					type="button"
					aria-label={t("topbar.minimize")}
					title={t("topbar.minimize")}
					onClick={() =>
						void runWindowAction(appWindow, "minimize", setIsMaximized)
					}
					className="flex h-8 w-10 items-center justify-center rounded-md bg-transparent text-zinc-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
				>
					<Minus className="size-4" />
				</button>
				<button
					type="button"
					aria-label={
						isMaximized ? t("topbar.restoreWindow") : t("topbar.maximizeWindow")
					}
					title={
						isMaximized ? t("topbar.restoreWindow") : t("topbar.maximizeWindow")
					}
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
					aria-label={t("topbar.closeToTray")}
					title={t("topbar.closeToTray")}
					onClick={() =>
						void runWindowAction(appWindow, "close", setIsMaximized)
					}
					className="flex h-8 w-10 items-center justify-center rounded-md bg-transparent text-zinc-300 transition-colors hover:bg-red-500/80 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
				>
					<X className="size-4" />
				</button>
			</div>

			{/* Exact landing placeholder shown at the resolved free spot */}
			{dragState && (
				<div
					aria-hidden="true"
					data-topbar-drop-placeholder="true"
					data-slot={dragState.targetSlot}
					className="pointer-events-none fixed top-0 left-0 z-[240] rounded-md border border-dashed border-white/40 bg-white/[0.06]"
					style={{
						width: dragState.landing.width,
						height: dragState.landing.height,
						transform: `translate3d(${dragState.landing.left}px, ${dragState.landing.top}px, 0)`,
						willChange: "transform",
					}}
				>
					<span
						data-topbar-drop-caret="true"
						className="waluna-topbar-drop-caret absolute -left-px inset-y-0 w-0.5 rounded-full bg-white"
					/>
				</div>
			)}

			{/* Floating preview that follows the pointer 1:1 */}
			{dragState && (
				<div
					aria-hidden="true"
					data-topbar-drag-ghost="true"
					className="pointer-events-none fixed top-0 left-0 z-[300] flex touch-none items-center rounded-md bg-zinc-900/95 px-1 py-0.5 outline outline-1 outline-white/25 select-none [&_*]:pointer-events-none"
					style={{
						width: dragState.ghostWidth,
						height: dragState.ghostHeight,
						transform: `translate3d(${dragState.ghostX}px, ${dragState.ghostY}px, 0)`,
						willChange: "transform",
					}}
				>
					{renderItemContent(dragState.itemId, dragState.targetSlot, true)}
				</div>
			)}
		</div>
	);
}

function collectTopBarItems(
	bar: HTMLElement,
	order: TopBarItemId[],
): TopBarLayoutItem[] {
	const items: TopBarLayoutItem[] = [];
	for (const id of order) {
		const node = bar.querySelector<HTMLElement>(`[data-topbar-item="${id}"]`);
		if (!node) continue;
		const rect = node.getBoundingClientRect();
		if (rect.width <= 0 || rect.height <= 0) continue;
		items.push({ id, width: rect.width, height: rect.height });
	}
	return items;
}

function topBarLayoutsEqual(
	first: TopBarLayoutState,
	second: TopBarLayoutState,
): boolean {
	return (
		Math.abs(first.originLeft - second.originLeft) < LAYOUT_EPSILON &&
		Math.abs(first.originTop - second.originTop) < LAYOUT_EPSILON &&
		topBarBoxesEqual(first.boxes, second.boxes)
	);
}

function topBarBoxesEqual(
	first: Partial<Record<TopBarItemId, TopBarItemBox>>,
	second: Partial<Record<TopBarItemId, TopBarItemBox>>,
): boolean {
	const firstKeys = Object.keys(first) as TopBarItemId[];
	const secondKeys = Object.keys(second) as TopBarItemId[];
	if (firstKeys.length !== secondKeys.length) return false;
	for (const key of firstKeys) {
		const a = first[key];
		const b = second[key];
		if (!a || !b) return false;
		if (
			Math.abs(a.left - b.left) >= LAYOUT_EPSILON ||
			Math.abs(a.top - b.top) >= LAYOUT_EPSILON ||
			Math.abs(a.width - b.width) >= LAYOUT_EPSILON ||
			Math.abs(a.height - b.height) >= LAYOUT_EPSILON
		) {
			return false;
		}
	}
	return true;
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
