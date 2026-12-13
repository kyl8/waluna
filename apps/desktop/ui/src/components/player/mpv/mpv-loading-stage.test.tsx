import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { MpvLoadingIndicator } from "./mpv-loading-stage";

afterEach(cleanup);

it("shows the static mascot until custom artwork is available", () => {
	const { container, rerender } = render(<MpvLoadingIndicator />);
	const image = container.querySelector("img");
	expect(image?.getAttribute("src")).toBe("/brand/loading.webp");

	rerender(<MpvLoadingIndicator imageSrc="/loading/my-art.gif" />);
	expect(image?.getAttribute("src")).toBe("/loading/my-art.gif");
	expect(
		container
			.querySelector('source[media="(prefers-reduced-motion: reduce)"]')
			?.getAttribute("srcset"),
	).toBe("/brand/loading.webp");
});

it("falls back to the mascot and then to a spinner after image errors", () => {
	const { container } = render(
		<MpvLoadingIndicator imageSrc="/loading/missing.gif" />,
	);
	const image = container.querySelector("img");
	if (!image) throw new Error("Expected selected loading artwork");
	fireEvent.error(image);
	expect(image.getAttribute("src")).toBe("/brand/loading.webp");
	fireEvent.error(image);
	expect(container.querySelector("img")).toBeNull();
	expect(container.querySelector("svg")).toBeTruthy();
});
