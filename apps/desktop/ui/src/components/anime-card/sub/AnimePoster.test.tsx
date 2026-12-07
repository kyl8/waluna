import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { AnimePoster } from "./AnimePoster";

afterEach(cleanup);

it("starts eager posters immediately and identifies the anime if its image fails", () => {
	render(<AnimePoster cover="/cover.png" title="One Piece" eager />);

	const poster = screen.getByRole("img", { name: "One Piece" });
	expect(poster.getAttribute("loading")).toBe("eager");
	fireEvent.error(poster);
	expect(screen.queryByRole("img")).toBeNull();
	expect(screen.getByText("One Piece")).toBeTruthy();
});
