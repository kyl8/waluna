import { describe, expect, it, vi } from "vitest";
import type { SourceAuthStatus } from "@/server/sources";
import {
	formatAuthProviderLabel,
	formatRelativeTimePt,
	groupAuthSources,
	isDiscordSourceAuth,
	isSourceAuthRequiredError,
	sourceAuthErrorMessage,
	subscribeSourceAuthEvents,
} from "./source-auth-client";

const makeStatus = (
	overrides: Partial<SourceAuthStatus>,
): SourceAuthStatus => ({
	sourceId: "anitsu",
	sourceName: "Anitsu",
	profileId: "default",
	hasAuth: true,
	authType: "browser",
	status: "disconnected",
	connected: false,
	renewFailures: 0,
	loginUrl: "https://anitsu.moe/login/",
	...overrides,
});

describe("source-auth-client", () => {
	it("groups shared child sources under their primary auth source", () => {
		const groups = groupAuthSources([
			makeStatus({
				sourceId: "animefire",
				sourceName: "AnimeFire",
				hasAuth: false,
			}),
			makeStatus({ sourceId: "anitsu", sourceName: "Anitsu", connected: true }),
			makeStatus({
				sourceId: "anitsu-cartoons",
				sourceName: "Anitsu Desenhos",
				authSessionSource: "anitsu",
				connected: true,
			}),
		]);

		expect(groups).toHaveLength(1);
		expect(groups[0]?.primary.sourceId).toBe("anitsu");
		expect(groups[0]?.sharedSources.map((s) => s.sourceId)).toEqual([
			"anitsu-cartoons",
		]);
	});

	it("keeps orphan child source visible if parent source is absent", () => {
		const groups = groupAuthSources([
			makeStatus({
				sourceId: "anitsu-cartoons",
				sourceName: "Anitsu Desenhos",
				authSessionSource: "anitsu",
			}),
		]);

		expect(groups).toHaveLength(1);
		expect(groups[0]?.primary.sourceId).toBe("anitsu-cartoons");
		expect(groups[0]?.sharedSources).toEqual([]);
	});

	it("uses the declared provider instead of inferring it from the source name", () => {
		const anitsu = makeStatus({ provider: "discord" });
		expect(isDiscordSourceAuth(makeStatus({}))).toBe(false);
		expect(isDiscordSourceAuth(anitsu)).toBe(true);
		expect(formatAuthProviderLabel(anitsu)).toBe("Discord OAuth");

		const now = Date.now();
		expect(formatRelativeTimePt(now - 5 * 60_000)).toBe("há 5 min");
		expect(formatRelativeTimePt(now + 12 * 60_000)).toBe("em 12 min");
	});

	it("subscribes to window postMessage completion events", () => {
		const listener = vi.fn();
		const unsubscribe = subscribeSourceAuthEvents(listener);

		window.dispatchEvent(
			new MessageEvent("message", {
				data: {
					type: "waluna:source-auth-complete",
					sourceId: "anitsu",
					ok: true,
				},
			}),
		);

		expect(listener).toHaveBeenCalledWith({
			sourceId: "anitsu",
			requestedSourceId: undefined,
			ok: true,
			cancelled: false,
			cookieCount: 0,
			error: null,
		});

		unsubscribe();
	});

	it("detects auth required errors and formats messages", () => {
		expect(
			isSourceAuthRequiredError("AUTH_REQUIRED: Sessão Anitsu expirada"),
		).toBe(true);
		expect(isSourceAuthRequiredError("Server returned 401 Unauthorized")).toBe(
			true,
		);
		expect(isSourceAuthRequiredError("Timeout exceeded")).toBe(false);
		expect(
			sourceAuthErrorMessage(
				new Error("AUTH_REQUIRED: token expired"),
				"Anitsu",
			),
		).toBe("Anitsu precisa de login neste perfil.");
	});
});
