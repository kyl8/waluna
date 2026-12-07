import type { Anime } from "./anime";
import { createServerFn } from "./client-fn";
import { rustFetch as fetch, getApiUrl } from "./utils";

export interface MoreLikeThisAnime extends Anime {
	matchScore?: number;
	matchReasons?: string[];
}

export interface MoreLikeThisResponse {
	ok: boolean;
	cached?: boolean;
	offset?: number;
	limit?: number;
	count?: number;
	total?: number;
	hasMore?: boolean;
	nextOffset?: number | null;
	source?: {
		primary: "anilist";
		strategy: "recommendations";
		weights?: Record<string, number>;
	};
	data: MoreLikeThisAnime[];
}

export const getMoreLikeThisFn = createServerFn({ method: "GET" })
	.inputValidator(
		(params: { id: number | string; limit?: number; offset?: number }) =>
			params,
	)
	.handler(async ({ data }): Promise<MoreLikeThisResponse> => {
		try {
			const url = new URL(`${getApiUrl()}/anime/${data.id}/recommendations`);
			if (data.limit) url.searchParams.set("limit", String(data.limit));
			if (typeof data.offset === "number" && data.offset > 0) {
				url.searchParams.set("offset", String(data.offset));
			}
			const res = await fetch(url.toString());
			if (!res.ok) throw new Error("failed to fetch recommendations");
			return (await res.json()) as MoreLikeThisResponse;
		} catch (error) {
			console.error("Error getMoreLikeThisFn:", error);
			return {
				ok: false,
				data: [],
				hasMore: false,
				nextOffset: null,
			};
		}
	});
