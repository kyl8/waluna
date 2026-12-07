import { describe, expect, it, vi } from "vitest";
import { createServerFn } from "./client-fn";

describe("createServerFn desktop client", () => {
	it("executes handlers locally without a TanStack server route", async () => {
		const handler = vi.fn(async () => ({ ok: true }));
		const clientFn = createServerFn({ method: "GET" }).handler(handler);

		await expect(clientFn()).resolves.toEqual({ ok: true });
		expect(handler).toHaveBeenCalledOnce();
	});

	it("validates input before executing the API handler", async () => {
		const clientFn = createServerFn({ method: "POST" })
			.inputValidator((value: string) => value.trim())
			.handler(async ({ data }) => data.toUpperCase());

		await expect(clientFn({ data: " waluna " })).resolves.toBe("WALUNA");
	});

	it("supports schema validators used by the streaming pipeline", async () => {
		const schema = {
			parseAsync: async (input: unknown) => Number(input),
		};
		const clientFn = createServerFn({ method: "POST" })
			.inputValidator(schema)
			.handler(async ({ data }) => data);

		await expect(clientFn({ data: "42" })).resolves.toBe(42);
	});
});
