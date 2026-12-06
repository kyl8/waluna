import type { Window as TauriWindow } from "@tauri-apps/api/window";
import { Maximize2, Minus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

type WindowAction = "minimize" | "maximize" | "close";
type WalunaDesktopWindow = Window & {
	__WALUNA_DESKTOP?: unknown;
	__TAURI_INTERNALS__?: unknown;
};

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

	useEffect(() => {
		const desktopWindow = window as WalunaDesktopWindow;
		const isDesktop = Boolean(
			desktopWindow.__WALUNA_DESKTOP || desktopWindow.__TAURI_INTERNALS__,
		);
		setDesktop(isDesktop);
		if (!isDesktop) return;

		document.documentElement.dataset.walunaWindowControls = "on";
		void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => {
			setAppWindow(getCurrentWindow());
		});

		return () => {
			delete document.documentElement.dataset.walunaWindowControls;
		};
	}, []);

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

	return (
		<div className="waluna-desktop-chrome fixed inset-x-0 top-0 z-[210] h-10 pointer-events-none">
			<div className="pointer-events-none absolute right-2 top-2 z-10 flex items-center gap-1">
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
								"pointer-events-auto flex size-8 items-center justify-center rounded-md text-zinc-300 transition-colors",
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
	);
}

function shouldStartWindowDrag(event: MouseEvent) {
	if (event.defaultPrevented || event.button !== 0) return false;

	const target = event.target;
	if (!(target instanceof Element)) return event.clientY <= 40;

	const inDragRegion =
		event.clientY <= 40 || Boolean(target.closest("[data-tauri-drag-region]"));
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
