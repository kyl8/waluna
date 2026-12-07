import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PersonCard } from "./PersonCard";

afterEach(cleanup);

describe("PersonCard", () => {
	it("uses a premium accessible placeholder when the portrait is missing", () => {
		const personId = "mimigi-placeholder";
		render(
			<PersonCard id={personId} name="mimigi" subtitle="Assistant Director" />,
		);

		expect(
			screen.getByRole("img", {
				name: "Imagem indisponível para mimigi",
			}),
		).toBeTruthy();
		expect(screen.queryByText("NO IMAGE")).toBeNull();
	});

	it("treats source default portraits as unavailable", () => {
		const personId = "mimigi-default";
		render(
			<PersonCard
				id={personId}
				name="mimigi"
				subtitle="Assistant Director"
				image="https://cdn.example.com/character/default.jpg"
			/>,
		);

		expect(
			screen.getByRole("img", {
				name: "Imagem indisponível para mimigi",
			}),
		).toBeTruthy();
	});
});
