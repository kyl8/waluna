import {
	cleanup,
	fireEvent,
	render,
	waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LunaTimeline } from "./luna-timeline";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

it("renders white segmented chapter track with transparent gaps, buffer ranges, and integrated thumbnail overlay", async () => {
	const putImageData = vi.fn();
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
		() => ({ putImageData }) as unknown as CanvasRenderingContext2D,
	);
	vi.stubGlobal(
		"ImageData",
		class {
			constructor(
				readonly data: Uint8ClampedArray,
				readonly width: number,
				readonly height: number,
			) {}
		},
	);
	const onRequestThumbnail = vi.fn(async () => ({
		width: 4,
		height: 2,
		rgba: new Uint8ClampedArray(4 * 2 * 4).fill(255),
	}));

	const { container } = render(
		<LunaTimeline
			displayTime={30}
			duration={200}
			durationLabel="3:20"
			seekProgress={15}
			bufferedRanges={[
				{ start: 0, end: 80 },
				{ start: 120, end: 150 },
			]}
			chapters={[
				{ time: 0, title: "Prólogo" },
				{ time: 40, title: "Abertura" },
				{ time: 130, title: "Parte A" },
			]}
			videoAspect={16 / 9}
			onRequestThumbnail={onRequestThumbnail}
			onDragStart={vi.fn()}
			onDragChange={vi.fn()}
			onDragFinish={vi.fn()}
		/>,
	);

	// 3 chapter segments separated by real transparent flex gaps: [0..40], [40..130], [130..200].
	const segments = container.querySelectorAll("[data-timeline-segment]");
	expect(segments).toHaveLength(3);

	// Buffer spans across segments (0..40, 40..80, 120..130, 130..150 = 4 slices).
	const buffers = container.querySelectorAll("[data-timeline-buffer]");
	expect(buffers.length).toBeGreaterThanOrEqual(3);

	// Played progress bar is white (not blue).
	const played = container.querySelector("[data-timeline-played]");
	expect(played?.className).toContain("bg-white");
	expect(played?.className).not.toContain("bg-blue-500");

	// Mock bounding rect so hovering at x=50% corresponds to t=100s ("Abertura").
	const slider = container.querySelector(".group\\/slider") as HTMLElement;
	vi.spyOn(slider, "getBoundingClientRect").mockReturnValue({
		left: 0,
		right: 400,
		top: 0,
		bottom: 20,
		width: 400,
		height: 20,
		x: 0,
		y: 0,
		toJSON: () => {},
	});

	fireEvent.pointerMove(slider, { clientX: 200 });
	expect(
		container.querySelector("[data-timeline-chapter-title]")?.textContent,
	).toBe("Abertura");
	expect(
		container.querySelector("[data-timeline-hover-time]")?.textContent,
	).toBe("1:40");

	await waitFor(() => expect(onRequestThumbnail).toHaveBeenCalledWith(100));
	await waitFor(() => expect(putImageData).toHaveBeenCalled());

	// Canvas and chapter text live inside the same rounded preview card.
	const previewCard = container.querySelector("[data-timeline-preview]");
	expect(previewCard?.querySelector("canvas")).toBeTruthy();
	expect(
		previewCard?.querySelector("[data-timeline-chapter-title]")?.textContent,
	).toBe("Abertura");

	// Moving to 75% (150s) switches chapter overlay to "Parte A".
	fireEvent.pointerMove(slider, { clientX: 300 });
	expect(
		container.querySelector("[data-timeline-chapter-title]")?.textContent,
	).toBe("Parte A");
	expect(
		container.querySelector("[data-timeline-hover-time]")?.textContent,
	).toBe("2:30");

	fireEvent.pointerLeave(slider);
	expect(container.querySelector("[data-timeline-preview]")).toBeNull();
});
