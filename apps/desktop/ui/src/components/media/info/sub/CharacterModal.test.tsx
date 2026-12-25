import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	CharacterModal,
	parseCharacterDescription,
} from "./CharacterModal";
import { parseStaffDescription, StaffModal } from "./StaffModal";

const mockGetCharacterDetails = vi.fn();
const mockGetStaffDetails = vi.fn();
const mockGetStudioDetails = vi.fn();
const mockGetAnimePreview = vi.fn();
const mockNavigate = vi.fn();

vi.mock("@tanstack/react-router", async () => {
	const actual = await vi.importActual<typeof import("@tanstack/react-router")>(
		"@tanstack/react-router",
	);
	return {
		...actual,
		useNavigate: () => mockNavigate,
		Link: ({
			children,
			onClick,
			className,
			title,
		}: {
			children?: React.ReactNode;
			onClick?: () => void;
			className?: string;
			title?: string;
		}) => (
			<a href="#mock" onClick={onClick} className={className} title={title}>
				{children}
			</a>
		),
	};
});

vi.mock("@/server/anime", async () => {
	const actual =
		await vi.importActual<typeof import("@/server/anime")>("@/server/anime");
	return {
		...actual,
		getCharacterDetailsFn: (...args: unknown[]) =>
			mockGetCharacterDetails(...args),
		getStaffDetailsFn: (...args: unknown[]) => mockGetStaffDetails(...args),
		getStudioDetailsFn: (...args: unknown[]) => mockGetStudioDetails(...args),
		getAnimePreviewFn: (...args: unknown[]) => mockGetAnimePreview(...args),
	};
});

afterEach(() => {
	cleanup();
	mockGetCharacterDetails.mockReset();
	mockGetStaffDetails.mockReset();
	mockGetStudioDetails.mockReset();
	mockGetAnimePreview.mockReset();
	mockNavigate.mockReset();
});

const CAST = [
	{
		id: 1,
		name: "Yeong-U Sin",
		role: "MAIN",
		image: "https://cdn.example.com/grid.jpg",
	},
	{
		id: 2,
		name: "Vantner",
		role: "SUPPORTING",
		image: "https://cdn.example.com/vantner.jpg",
	},
	{
		id: 3,
		name: "Euphemina",
		role: "SUPPORTING",
		image: "https://cdn.example.com/euphemina.jpg",
	},
];

describe("CharacterModal", () => {
	it("detects plain-text and AniList link character mentions", () => {
		const segments = parseCharacterDescription(
			"Ally of Vantner and [Euphemina](https://anilist.co/character/3/Euphemina).",
			CAST.map((c) => ({ id: c.id, name: c.name, image: c.image })),
			1,
		);
		const mentions = segments.filter((s) => s.type === "mention");
		expect(mentions).toHaveLength(2);
		expect(mentions[0].character.id).toBe(2);
		expect(mentions[1].character.id).toBe(3);
	});

	it("renders icon-based translated gender, age and favourites, clickable voice actor, and does not auto-open mention tooltip", async () => {
		const onSelectStaff = vi.fn();
		mockGetCharacterDetails.mockImplementation(({ data }: { data: { id: number } }) => {
			if (data.id === 1) {
				return Promise.resolve({
					id: 1,
					name: "Yeong-U Sin",
					role: "MAIN",
					gender: "Female",
					age: "24",
					birthday: "15/07",
					bloodType: "A",
					favourites: 23114,
					image: "https://cdn.example.com/grid.jpg",
					description: "Fights alongside Vantner in raids.",
					voiceActor: {
						id: 777,
						name: "Chiaki Kobayashi",
						nativeName: "小林千晃",
						image: "https://cdn.example.com/va.jpg",
					},
					relatedCharacters: CAST,
				});
			}
			return Promise.resolve({
				id: 2,
				name: "Vantner",
				role: "SUPPORTING",
				gender: "Male",
				image: "https://cdn.example.com/vantner.jpg",
				description: "A reliable shield bearer.",
				relatedCharacters: CAST,
			});
		});

		const client = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});

		render(
			<QueryClientProvider client={client}>
				<CharacterModal
					animeId={100}
					cast={CAST}
					character={{
						id: 1,
						name: "Yeong-U Sin",
						role: "MAIN",
						image: "https://cdn.example.com/grid.jpg",
					}}
					onSelectStaff={onSelectStaff}
					onClose={() => {}}
				/>
			</QueryClientProvider>,
		);

		const mentionBtn = await screen.findByRole("button", { name: "Vantner" });

		// Mention hover preview must NOT be auto-opened on modal mount
		expect(document.querySelector('[data-mention-preview="true"]')).toBeNull();

		// Translated icon labels exist (gender, age/birthday, bloodType, favourites), raw English gender / role do not
		expect(screen.getByLabelText("Mulher")).toBeTruthy();
		expect(screen.getByLabelText("24 anos · 15/07")).toBeTruthy();
		expect(screen.getByLabelText("Tipo A")).toBeTruthy();
		expect(screen.getByLabelText("23.114 favoritos")).toBeTruthy();
		expect(screen.queryByText(/Female/i)).toBeNull();
		expect(screen.queryByText(/Principal/i)).toBeNull();

		// Voice actor card is clickable and opens staff modal
		const vaBtn = screen.getByRole("button", { name: /Chiaki Kobayashi/i });
		fireEvent.click(vaBtn);
		expect(onSelectStaff).toHaveBeenCalledWith({
			id: 777,
			name: "Chiaki Kobayashi",
			nativeName: "小林千晃",
			image: "https://cdn.example.com/va.jpg",
		});

		fireEvent.mouseEnter(mentionBtn);

		const preview = await waitFor(() => {
			const el = document.querySelector('[data-mention-preview="true"]');
			expect(el).toBeTruthy();
			return el as HTMLElement;
		});
		expect(preview.textContent).toBe("Vantner");
		expect(preview.querySelector("img")?.getAttribute("src")).toContain(
			"vantner.jpg",
		);

		fireEvent.click(mentionBtn);

		await waitFor(() => {
			expect(screen.getByText("A reliable shield bearer.")).toBeTruthy();
		});
		expect(screen.getByLabelText("Homem")).toBeTruthy();
		expect(screen.getByRole("button", { name: "Voltar" })).toBeTruthy();
		expect(document.querySelector('[data-mention-preview="true"]')).toBeNull();
	});
});

describe("StaffModal AniList references", () => {
	it("separates internal AniList entities (staff, studio, anime) from external social links", () => {
		const segments = parseStaffDescription(
			"[Twitter](https://twitter.com/kudo_m_) | Originating from [Artland](https://anilist.co/studio/8/Artland). Married to [Rika Nakase](https://anilist.co/staff/105419/Rika-Nakase). Known for [Bleach](https://anilist.co/anime/269/Bleach).",
		);

		const links = segments.filter((s) => s.type === "link");
		const entities = segments.filter((s) => s.type === "entity");

		expect(links).toEqual([
			{
				type: "link",
				label: "Twitter",
				url: "https://twitter.com/kudo_m_",
				network: "x",
			},
		]);
		expect(entities).toEqual([
			{ type: "entity", kind: "studio", id: 8, label: "Artland" },
			{ type: "entity", kind: "staff", id: 105419, label: "Rika Nakase" },
			{ type: "entity", kind: "anime", id: 269, label: "Bleach" },
		]);
	});

	it("previews and swaps staff, opens studio modal, and navigates internally to anime", async () => {
		mockGetStaffDetails.mockImplementation(({ data }: { data: { id: number } }) => {
			if (data.id === 10) {
				return Promise.resolve({
					id: 10,
					name: "Masashi Sogo",
					gender: "Male",
					age: 65,
					birthday: "1962",
					homeTown: "Saitama, Japan",
					favourites: 7,
					description:
						"Married to [Rika Nakase](https://anilist.co/staff/20/Rika-Nakase). Studio [Artland](https://anilist.co/studio/8/Artland) and [Bleach](https://anilist.co/anime/269/Bleach).",
					works: [],
				});
			}
			return Promise.resolve({
				id: 20,
				name: "Rika Nakase",
				gender: "Female",
				image: "https://cdn.example.com/rika.jpg",
				description: "Screenwriter and composer.",
				works: [],
			});
		});

		const onSelectStudio = vi.fn();
		const onClose = vi.fn();
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});

		render(
			<QueryClientProvider client={client}>
				<StaffModal
					staff={{ id: 10, name: "Masashi Sogo", role: "Original Creator" }}
					onSelectStudio={onSelectStudio}
					onClose={onClose}
				/>
			</QueryClientProvider>,
		);

		const rikaBtn = await screen.findByRole("button", { name: "Rika Nakase" });

		// Icon-based metadata for staff with translated hover tooltips
		expect(screen.getByLabelText("Homem")).toBeTruthy();
		expect(screen.getByLabelText("65 anos · 1962")).toBeTruthy();
		expect(screen.getByLabelText("Saitama, Japan")).toBeTruthy();
		expect(screen.getByLabelText("7 favoritos")).toBeTruthy();
		expect(screen.queryByText(/Criador original/i)).toBeNull();
		fireEvent.mouseEnter(rikaBtn);

		await waitFor(() => {
			const preview = document.querySelector('[data-entity-preview="staff"]');
			expect(preview?.textContent).toContain("Rika Nakase");
		});

		// Click studio triggers studio modal callback
		const studioBtn = screen.getByRole("button", { name: "Artland" });
		fireEvent.click(studioBtn);
		expect(onSelectStudio).toHaveBeenCalledWith({ id: 8, name: "Artland" });

		// Click anime navigates in-app
		const animeBtn = screen.getByRole("button", { name: "Bleach" });
		fireEvent.click(animeBtn);
		expect(mockNavigate).toHaveBeenCalledWith({
			to: "/info/$id",
			params: { id: "269" },
			search: { source: "anilist" },
		});

		// Click staff swaps modal in-place with back button
		fireEvent.click(rikaBtn);
		await waitFor(() => {
			expect(screen.getByText("Screenwriter and composer.")).toBeTruthy();
		});
		expect(screen.getByRole("button", { name: "Voltar" })).toBeTruthy();
	});

	it("keeps filmography collapsed behind disclosure arrow and filters by year when expanded", async () => {
		mockGetStaffDetails.mockResolvedValue({
			id: 99,
			name: "Chiaki Kobayashi",
			voicedCharacters: [
				{
					id: 101,
					name: "Stark",
					animeId: 1,
					animeTitle: "Sousou no Frieren",
					year: 2027,
				},
				{
					id: 102,
					name: "Ren Misono",
					animeId: 2,
					animeTitle: "Shiotaiou",
					year: 2026,
				},
			],
			works: [],
		});

		const client = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});

		render(
			<QueryClientProvider client={client}>
				<StaffModal
					staff={{ id: 99, name: "Chiaki Kobayashi" }}
					onClose={() => {}}
				/>
			</QueryClientProvider>,
		);

		// Collapsed by default to keep modal clean and minimalist
		const toggleBtn = await screen.findByRole("button", {
			name: /Personagens dublados/i,
		});
		expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
		expect(screen.queryByText("Stark")).toBeNull();

		// Expand filmography
		fireEvent.click(toggleBtn);
		expect(screen.getByText("Stark")).toBeTruthy();
		expect(screen.getByText("Ren Misono")).toBeTruthy();

		// Filter to 2026 only
		fireEvent.click(screen.getByRole("tab", { name: "2026" }));
		expect(screen.getByText("Ren Misono")).toBeTruthy();
		expect(screen.queryByText("Stark")).toBeNull();

		// Back to all years
		fireEvent.click(screen.getByRole("tab", { name: "Todos" }));
		expect(screen.getByText("Stark")).toBeTruthy();
		expect(screen.getByText("Ren Misono")).toBeTruthy();
	});
});
