import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	getSimilarColumns,
	groupSimilarTitles,
	MoreLikeThisSection,
} from "./MoreLikeThisSection";

it("fits columns to the actual content width", () => {
	expect(getSimilarColumns(808)).toBe(4);
	expect(getSimilarColumns(904)).toBe(5);
	expect(getSimilarColumns(1152)).toBe(6);
});

it("balances a lone recommendation into the previous row without dropping titles", () => {
	expect(groupSimilarTitles([1, 2, 3, 4, 5, 6, 7], 6)).toEqual([
		[1, 2, 3, 4, 5],
		[6, 7],
	]);
});

const getMoreLikeThisFnMock = vi.fn();

vi.mock("@tanstack/react-router", () => ({
	Link: ({
		children,
		to,
		params,
		...rest
	}: {
		children: ReactNode;
		to?: string;
		params?: { id?: string };
		className?: string;
	}) => (
		<a href={to?.replace("$id", String(params?.id ?? "")) ?? "#"} {...rest}>
			{children}
		</a>
	),
}));

vi.mock("@/server/recommendations", () => ({
	getMoreLikeThisFn: (...args: unknown[]) => getMoreLikeThisFnMock(...args),
}));

function makeAnime(id: number, title: string) {
	return {
		id: String(id),
		title,
		titles: { romaji: title, english: title, display: title },
		coverImage: `https://cdn.example/${id}.jpg`,
		artwork: { poster: `https://cdn.example/${id}.jpg` },
		year: 2024,
		formatLabel: "Série",
		score: 82,
	};
}

function renderWithQuery(ui: ReactNode) {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	return render(
		<QueryClientProvider client={client}>{ui}</QueryClientProvider>,
	);
}

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

beforeEach(() => {
	getMoreLikeThisFnMock.mockReset();
});

describe("MoreLikeThisSection vertical infinite scroll", () => {
	it("renders a vertical grid and loads subsequent deduplicated pages", async () => {
		getMoreLikeThisFnMock
			.mockResolvedValueOnce({
				ok: true,
				total: 3,
				hasMore: true,
				nextOffset: 2,
				data: [makeAnime(1, "Anime Um"), makeAnime(2, "Anime Dois")],
			})
			.mockResolvedValueOnce({
				ok: true,
				total: 3,
				hasMore: false,
				nextOffset: null,
				data: [makeAnime(2, "Anime Dois"), makeAnime(3, "Anime Tres")],
			});

		renderWithQuery(<MoreLikeThisSection animeId={99} />);

		await waitFor(() => {
			expect(screen.getByText("Anime Um")).toBeTruthy();
			expect(screen.getByText("Anime Dois")).toBeTruthy();
		});

		const loadMoreButton = screen.getByRole("button", {
			name: "Carregar mais títulos",
		});
		fireEvent.click(loadMoreButton);

		await waitFor(() => {
			expect(screen.getByText("Anime Tres")).toBeTruthy();
		});
		expect(screen.getAllByText("Anime Dois")).toHaveLength(1);
		expect(screen.queryByText(/\d+\+?\s+títulos/i)).toBeNull();
		const heading = screen.getByRole("heading", { name: "Títulos similares" });
		expect(heading.className).toContain("text-center");
		expect(getMoreLikeThisFnMock).toHaveBeenCalledTimes(2);
	});
});
