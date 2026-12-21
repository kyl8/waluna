import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlayerPausedTitle, PlayerStatsOverlay } from "./player-overlays";

const SAMPLE_SECTIONS = [
	{
		title: "Vídeo",
		rows: [
			{ label: "Resolução do vídeo", value: "1920×1080" },
			{ label: "Codec", value: "h264" },
		],
	},
	{
		title: "Reprodução e quadros",
		rows: [{ label: "Estado", value: "Reproduzindo" }],
	},
];

function setupContainer(onClose = vi.fn()) {
	const host = document.createElement("div");
	host.style.position = "relative";
	host.style.width = "1280px";
	host.style.height = "720px";
	Object.defineProperty(host, "clientWidth", {
		configurable: true,
		value: 1280,
	});
	Object.defineProperty(host, "clientHeight", {
		configurable: true,
		value: 720,
	});
	document.body.appendChild(host);

	const result = render(
		<PlayerStatsOverlay nativeSections={SAMPLE_SECTIONS} onClose={onClose} />,
		{ container: host },
	);
	const dialog = screen.getByRole("dialog", { name: "Estatísticas de vídeo" });
	return { ...result, host, dialog, onClose };
}

function dispatchWindowPointer(type: string, init: Record<string, unknown>) {
	const EventCtor =
		typeof PointerEvent !== "undefined" ? PointerEvent : MouseEvent;
	const event = new EventCtor(type, {
		bubbles: true,
		cancelable: true,
		...(init as MouseEventInit),
	});
	if (!("pointerId" in event)) {
		Object.defineProperty(event, "pointerId", { value: init.pointerId ?? 1 });
	}
	fireEvent(window, event);
}

describe("PlayerStatsOverlay", () => {
	beforeEach(() => {
		localStorage.clear();
		delete document.documentElement.dataset.walunaWindowControls;
		delete document.documentElement.dataset.walunaFullscreen;
	});

	afterEach(() => {
		cleanup();
		document.body.innerHTML = "";
		vi.restoreAllMocks();
	});

	it("drags the stats panel by pressing anywhere inside the content and persists position", () => {
		const { dialog } = setupContainer();
		const initialLeft = Number.parseFloat(dialog.style.left);
		const initialTop = Number.parseFloat(dialog.style.top);

		const valueCell = screen.getByText("1920×1080");
		fireEvent.pointerDown(valueCell, {
			button: 0,
			pointerId: 1,
			clientX: 100,
			clientY: 120,
		});
		dispatchWindowPointer("pointermove", {
			pointerId: 1,
			clientX: 220,
			clientY: 200,
		});
		dispatchWindowPointer("pointerup", {
			pointerId: 1,
			clientX: 220,
			clientY: 200,
		});

		expect(Number.parseFloat(dialog.style.left)).toBe(initialLeft + 120);
		expect(Number.parseFloat(dialog.style.top)).toBe(initialTop + 80);

		const saved = JSON.parse(
			localStorage.getItem("waluna-video-stats-frame-v1") || "{}",
		);
		expect(saved.x).toBe(initialLeft + 120);
		expect(saved.y).toBe(initialTop + 80);
	});

	it("calls onClose without dragging when clicking the close button", () => {
		const onClose = vi.fn();
		const { dialog } = setupContainer(onClose);
		const initialLeft = dialog.style.left;
		const initialTop = dialog.style.top;

		const closeBtn = screen.getByRole("button", {
			name: "Fechar estatísticas",
		});
		fireEvent.pointerDown(closeBtn, {
			button: 0,
			pointerId: 1,
			clientX: 600,
			clientY: 24,
		});
		dispatchWindowPointer("pointermove", {
			pointerId: 1,
			clientX: 700,
			clientY: 124,
		});
		dispatchWindowPointer("pointerup", {
			pointerId: 1,
			clientX: 700,
			clientY: 124,
		});
		fireEvent.click(closeBtn);

		expect(onClose).toHaveBeenCalledTimes(1);
		expect(dialog.style.left).toBe(initialLeft);
		expect(dialog.style.top).toBe(initialTop);
	});

	it("resizes from the bottom-right handle without moving left/top", () => {
		const { dialog } = setupContainer();
		const initialLeft = dialog.style.left;
		const initialTop = dialog.style.top;
		const initialWidth = Number.parseFloat(dialog.style.width);
		const initialHeight = Number.parseFloat(dialog.style.height);

		const resizeHandle = screen.getByRole("button", {
			name: "Redimensionar Video Stats",
		});
		fireEvent.pointerDown(resizeHandle, {
			button: 0,
			pointerId: 2,
			clientX: 632,
			clientY: 492,
		});
		dispatchWindowPointer("pointermove", {
			pointerId: 2,
			clientX: 732,
			clientY: 572,
		});
		dispatchWindowPointer("pointerup", {
			pointerId: 2,
			clientX: 732,
			clientY: 572,
		});

		expect(dialog.style.left).toBe(initialLeft);
		expect(dialog.style.top).toBe(initialTop);
		expect(Number.parseFloat(dialog.style.width)).toBe(initialWidth + 100);
		expect(Number.parseFloat(dialog.style.height)).toBe(initialHeight + 80);
	});

	it("shows the anime clear logo in the paused title", () => {
		const { container, rerender } = render(
			<PlayerPausedTitle
				title="O Tio de Outro Mundo"
				logo="https://assets.fanart.tv/fanart/tv/1/clearlogo/tio.png"
				episodeTitle="Episódio 1 • Classe Lendária"
			/>,
		);

		const overlay = container.querySelector(".waluna-paused-title");
		expect(overlay?.getAttribute("data-visible")).toBe("true");
		const logo = screen.getByRole("img", { name: "O Tio de Outro Mundo" });
		expect(logo.getAttribute("src")).toBeTruthy();
		expect(logo.parentElement?.className).toContain("waluna-paused-logo");
		expect(logo.parentElement?.className).toContain("h-16");
		expect(logo.parentElement?.className).toContain("md:h-24");
		const label = screen.getByText("Você está assistindo");
		expect(label.className).toContain("waluna-paused-label");
		expect(label.className).toContain("text-sm");
		const episode = screen.getByText("Episódio 1 • Classe Lendária");
		expect(episode.className).toContain("waluna-paused-episode");
		expect(episode.className).toContain("text-zinc-500");
		expect(episode.className).toContain("text-base");
		expect(
			screen.queryByRole("heading", { name: "O Tio de Outro Mundo" }),
		).toBeNull();

		rerender(
			<PlayerPausedTitle
				title="O Tio de Outro Mundo"
				logo="https://assets.fanart.tv/fanart/tv/1/clearlogo/tio.png"
				episodeTitle="Episódio 1 • Classe Lendária"
				active={false}
			/>,
		);
		expect(overlay?.getAttribute("data-visible")).toBe("false");
	});

	it("falls back to the plain title when the anime has no logo", () => {
		render(<PlayerPausedTitle title="O Tio de Outro Mundo" />);

		expect(
			screen.getByRole("heading", { name: "O Tio de Outro Mundo" }),
		).toBeTruthy();
	});
});
