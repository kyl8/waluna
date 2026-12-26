import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	DEFAULT_UI_FONT_ID,
	deriveFontDisplayName,
	installCustomFontFile,
	listInstalledCustomFonts,
	makeCustomUiFontId,
	normalizeUiFontId,
	removeInstalledCustomFont,
	resetCustomFontsForTests,
	resolveUiFontLabel,
	resolveUiFontStack,
} from "./ui-fonts";

describe("ui-fonts manager", () => {
	beforeEach(() => {
		resetCustomFontsForTests();
		localStorage.clear();
	});

	it("defaults to Poppins and resolves built-in stacks cleanly", () => {
		expect(DEFAULT_UI_FONT_ID).toBe("poppins");
		expect(normalizeUiFontId(undefined)).toBe("poppins");
		expect(normalizeUiFontId("unknown-font")).toBe("poppins");
		expect(normalizeUiFontId("nunito")).toBe("nunito");
		expect(resolveUiFontStack("poppins")).toContain('"Poppins"');
		expect(resolveUiFontStack("inter")).toContain('"Inter"');
		expect(resolveUiFontStack("jakarta")).toContain('"Plus Jakarta Sans"');
		expect(resolveUiFontStack("nunito")).toContain('"Nunito"');
		expect(resolveUiFontStack("outfit")).toContain('"Outfit"');
		expect(resolveUiFontStack("system")).toContain("system-ui");
	});

	it("derives readable font names from filenames", () => {
		expect(deriveFontDisplayName("SF-Pro-Rounded-Regular.ttf")).toBe(
			"SF Pro Rounded Regular",
		);
		expect(deriveFontDisplayName("my_customFont.woff2")).toBe("My Custom Font");
	});

	it("installs, resolves, and removes custom user fonts", async () => {
		const fakeLoad = vi.fn().mockResolvedValue({});
		const OriginalFontFace = globalThis.FontFace;
		// Mock FontFace in jsdom environment
		globalThis.FontFace = vi.fn().mockImplementation(() => ({
			load: fakeLoad,
		})) as unknown as typeof FontFace;

		try {
			const badFile = new File(["hello"], "notes.txt", { type: "text/plain" });
			await expect(installCustomFontFile(badFile)).rejects.toThrow(
				/Formato não suportado/,
			);

			const fontBytes = new Uint8Array([0, 1, 0, 0, 1, 2, 3, 4]);
			const goodFile = new File([fontBytes], "Comfortaa-Medium.woff2", {
				type: "font/woff2",
			});

			const installed = await installCustomFontFile(goodFile);
			expect(installed.name).toBe("Comfortaa Medium");
			expect(installed.fileName).toBe("Comfortaa-Medium.woff2");

			const customId = makeCustomUiFontId(installed.id);
			expect(normalizeUiFontId(customId)).toBe(customId);
			expect(resolveUiFontLabel(customId)).toBe("Comfortaa Medium");
			expect(resolveUiFontStack(customId)).toContain(installed.familyName);

			const list = await listInstalledCustomFonts();
			expect(list).toHaveLength(1);
			expect(list[0]?.id).toBe(installed.id);

			await removeInstalledCustomFont(installed.id);
			expect(await listInstalledCustomFonts()).toHaveLength(0);
			// Falls back safely to Poppins after removal
			expect(resolveUiFontStack(customId)).toContain('"Poppins"');
		} finally {
			globalThis.FontFace = OriginalFontFace;
		}
	});
});
