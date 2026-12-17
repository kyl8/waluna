import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import ReleaseMarkdown from "./ReleaseMarkdown";

afterEach(cleanup);

describe("ReleaseMarkdown", () => {
	it("renders GFM tables cleanly for fansub credits and specs", () => {
		const readme = [
			"## Staff",
			"",
			"| Role | Member |",
			"| --- | --- |",
			"| TL | Alice |",
			"| Encode | Bob |",
		].join("\n");

		render(<ReleaseMarkdown>{readme}</ReleaseMarkdown>);

		expect(screen.getByRole("table")).toBeTruthy();
		expect(screen.getByText("Role").tagName).toBe("TH");
		expect(screen.getByText("Alice").tagName).toBe("TD");
		expect(screen.getByText("Bob").tagName).toBe("TD");
	});

	it("preserves snake_case anime filenames and URLs without italic mangling", () => {
		const readme =
			"File: Anime_Name_01_1080p_HEVC.mkv\nSource: https://example.com/release_01_v2";

		const { container } = render(<ReleaseMarkdown>{readme}</ReleaseMarkdown>);

		expect(container.querySelector("em")).toBeNull();
		expect(screen.getByText(/Anime_Name_01_1080p_HEVC\.mkv/)).toBeTruthy();
		const link = screen.getByRole("link", {
			name: "https://example.com/release_01_v2",
		});
		expect(link.getAttribute("href")).toBe("https://example.com/release_01_v2");
		expect(link.getAttribute("rel")).toBe("noopener noreferrer");
	});

	it("renders images, linked badges, nested inline formatting, and brackets in links", () => {
		const readme = [
			"[![slow.pics](https://img.example.com/badge.png)](https://slow.pics/c/123)",
			"",
			"**[Erai-raws](https://www.erai-raws.info/)** — ~~v1~~ v2",
			"",
			"[[SubsPlease] Anime - 01](https://subsplease.org/)",
		].join("\n");

		render(<ReleaseMarkdown>{readme}</ReleaseMarkdown>);

		const img = screen.getByRole("img", { name: "slow.pics" });
		expect(img.getAttribute("src")).toBe("https://img.example.com/badge.png");
		expect(img.closest("a")?.getAttribute("href")).toBe(
			"https://slow.pics/c/123",
		);

		const boldLink = screen.getByRole("link", { name: "Erai-raws" });
		expect(boldLink.closest("strong")).toBeTruthy();
		expect(screen.getByText("v1").tagName).toBe("DEL");

		const bracketLink = screen.getByRole("link", {
			name: "[SubsPlease] Anime - 01",
		});
		expect(bracketLink.getAttribute("href")).toBe("https://subsplease.org/");
	});

	it("renders safe HTML elements like details/summary, headings H4-H6, and nested lists", () => {
		const readme = [
			"#### Release Notes",
			"",
			"- Video",
			"  - 10-bit HEVC",
			"- [x] Synced subtitles",
			"",
			"<details><summary>MediaInfo</summary><p>Codec &amp; Audio</p></details>",
		].join("\n");

		const { container } = render(<ReleaseMarkdown>{readme}</ReleaseMarkdown>);

		expect(screen.getByText("Release Notes").tagName).toBe("H4");
		expect(container.querySelectorAll("ul ul li")).toHaveLength(1);
		expect(screen.getByText("10-bit HEVC")).toBeTruthy();
		const checkbox = container.querySelector(
			'input[type="checkbox"]',
		) as HTMLInputElement | null;
		expect(checkbox?.checked).toBe(true);
		expect(container.querySelector("details summary")?.textContent).toBe(
			"MediaInfo",
		);
		expect(screen.getByText("Codec & Audio")).toBeTruthy();
	});

	it("blocks XSS vectors and handles pathological separator lines without hanging", () => {
		const pathological = `${"- ".repeat(80)}Credits`;
		const readme = [
			pathological,
			"",
			'<script>alert("xss")</script>',
			"",
			'<img src="https://example.com/a.png" onerror="alert(1)" alt="safe" />',
			"",
			"[bad](javascript:alert(1))",
			"",
			'<a href="javascript:alert(2)">bad2</a>',
		].join("\n");

		const startedAt = performance.now();
		const { container } = render(<ReleaseMarkdown>{readme}</ReleaseMarkdown>);
		const elapsedMs = performance.now() - startedAt;

		expect(elapsedMs).toBeLessThan(500);
		expect(container.querySelector("script")).toBeNull();
		const img = screen.getByRole("img", { name: "safe" });
		expect(img.getAttribute("onerror")).toBeNull();
		expect(screen.queryByRole("link", { name: "bad" })).toBeNull();
		expect(screen.queryByRole("link", { name: "bad2" })).toBeNull();
		expect(screen.getByText("bad")).toBeTruthy();
		expect(screen.getByText("bad2")).toBeTruthy();
	});

	it("normalizes fansub BBCode tags and markdown nested inside details/summary", () => {
		const readme = [
			"[b]Fansub Release[/b] — [i]v2[/i] [u]Fixed Subs[/u]",
			"[url=https://example.com/notes]Release Notes[/url]",
			"[spoiler=MediaInfo]- **Video**: 1080p HEVC[/spoiler]",
			"<details><summary>Changelog</summary>- **Fixed** timing</details>",
		].join("\n\n");

		const { container } = render(<ReleaseMarkdown>{readme}</ReleaseMarkdown>);

		expect(screen.getByText("Fansub Release").tagName).toBe("STRONG");
		expect(screen.getByText("v2").tagName).toBe("EM");
		expect(screen.getByText("Fixed Subs").tagName).toBe("U");
		const link = screen.getByRole("link", { name: "Release Notes" });
		expect(link.getAttribute("href")).toBe("https://example.com/notes");
		expect(container.querySelectorAll("details")).toHaveLength(2);
		expect(screen.getByText("Video").tagName).toBe("STRONG");
		expect(screen.getByText("Fixed").tagName).toBe("STRONG");
	});
});
