import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SourceInfo } from "@/server/sources";
import { SourceTabs } from "./SourceTabs";

function makeSource(
	id: string,
	name: string,
	icon_url: string | null = null,
): SourceInfo {
	return {
		id,
		name,
		description: "",
		source_type: "anime",
		content_type: "direct_streaming",
		status: "active",
		enabled: true,
		priority: 20,
		endpoints: [],
		icon_url,
		country: "BR",
		language: ["pt-BR"],
	};
}

describe("SourceTabs", () => {
	afterEach(() => {
		cleanup();
	});

	it("renders each source favicon when icon_url is present and falls back when absent", () => {
		const { container } = render(
			<SourceTabs
				loading={false}
				selectedId="animesfhd"
				onSelect={vi.fn()}
				sources={[
					makeSource(
						"animesfhd",
						"AnimesFHD",
						"https://animesfhd.net/assets/img/pwa/apple-touch-icon-180.png",
					),
					makeSource("local", "Local Source", null),
				]}
			/>,
		);

		const imgs = container.querySelectorAll("img");
		expect(imgs).toHaveLength(1);
		expect(imgs[0]?.getAttribute("src")).toBe(
			"https://animesfhd.net/assets/img/pwa/apple-touch-icon-180.png",
		);
		expect(
			screen.getByRole("button", { name: "AnimesFHD" }).getAttribute("aria-pressed"),
		).toBe("true");
		expect(
			screen
				.getByRole("button", { name: "Local Source" })
				.getAttribute("aria-pressed"),
		).toBe("false");
	});

	it("shows quick filter when there are 7 or more sources and selects matching items", () => {
		const onSelect = vi.fn();
		const sources = [
			makeSource("animefire", "AnimeFire"),
			makeSource("animezey", "AnimeZeY"),
			makeSource("animesfhd", "AnimesFHD"),
			makeSource("otakulogia", "Otakulogia"),
			makeSource("onlinecc", "AnimesOnlineCC"),
			makeSource("sushi", "Sushi Animes"),
			makeSource("anitsu", "Twicestans"),
		];

		render(
			<SourceTabs
				loading={false}
				selectedId="animefire"
				onSelect={onSelect}
				sources={sources}
			/>,
		);

		const filterInput = screen.getByLabelText("Filtrar fonte");
		fireEvent.change(filterInput, { target: { value: "sushi" } });

		expect(screen.queryByRole("button", { name: "AnimeFire" })).toBeNull();
		const sushiButton = screen.getByRole("button", { name: "Sushi Animes" });
		fireEvent.click(sushiButton);
		expect(onSelect).toHaveBeenCalledWith("sushi");
	});
});
