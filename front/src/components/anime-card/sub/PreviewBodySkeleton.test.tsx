import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
	PreviewBodySkeleton,
	PreviewBodyUnavailable,
} from "./PreviewBodySkeleton";

afterEach(cleanup);

describe("localized hover metadata states", () => {
	it("shows a stable skeleton while TMDB metadata loads", () => {
		const { container } = render(<PreviewBodySkeleton />);

		expect(
			screen
				.getByLabelText("Carregando metadados localizados")
				.getAttribute("aria-busy"),
		).toBe("true");
		expect(
			container.querySelectorAll(".react-loading-skeleton").length,
		).toBeGreaterThan(0);
	});

	it("shows a neutral error only when detail providers fail", () => {
		render(<PreviewBodyUnavailable />);

		expect(
			screen.getByText("Não foi possível carregar os detalhes"),
		).toBeTruthy();
		expect(screen.queryByText(/TMDB|AniList/u)).toBeNull();
	});
});
