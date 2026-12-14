import type { AnimeListResponse } from "./anime";
import { createServerFn } from "./client-fn";
import { rustFetch as fetch, getApiUrl } from "./utils";

export const searchAnimeFn = createServerFn({ method: "GET" })
	.inputValidator((params: { name: string; source?: string; locale?: string }) => params)
	.handler(async ({ data }): Promise<AnimeListResponse> => {
		try {
			const url = new URL(`${getApiUrl()}/anime/search`);
			url.searchParams.append("name", data.name);
			if (data.source) url.searchParams.append("source", data.source);
			url.searchParams.set("locale", data.locale || "pt-BR");

			const res = await fetch(url.toString());
			if (!res.ok) throw new Error(`HTTP ${res.status}`);

			return (await res.json()) as AnimeListResponse;
		} catch (err) {
			console.error("Error searchAnimeFn:", err);
			return { data: [], ok: false };
		}
	});
