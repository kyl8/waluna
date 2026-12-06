export type SkipKind = "op" | "ed";
export type SkipInterval = { kind: SkipKind; start: number; end: number };
export type MediaChapter = { time: number; title?: string | null };
export type EpisodeSkipIds = {
	malId?: number;
	anilistId?: number;
	episode: number;
};

type AniSkipResult = {
	skipType?: string;
	episodeLength?: number;
	interval?: { startTime?: number; endTime?: number };
};
type AnimeSkipEpisode = {
	number?: string | null;
	absoluteNumber?: string | null;
	baseDuration?: number | null;
	timestamps?: { at: number; type?: { name?: string } }[];
};

const QUERY = `query WalunaSkipTimes($id: String!) {
	findShowsByExternalId(service: ANILIST, serviceId: $id) {
		episodes { number absoluteNumber baseDuration timestamps { at type { name } } }
	}
}`;
// Public, rate-limited example client from the Anime Skip API docs.
const PUBLIC_CLIENT = "ZGfO0sMF3eCwLYf8yMSCJjlynwNGRXWE";
const validId = (id: number | undefined): id is number =>
	id !== undefined && Number.isSafeInteger(id) && id > 0;

export function chapterSkipIntervals(
	chapters: MediaChapter[],
	duration: number,
): SkipInterval[] {
	const points = chapters
		.filter(({ time }) => Number.isFinite(time) && time >= 0 && time < duration)
		.sort((a, b) => a.time - b.time);
	return points.flatMap(({ time, title }, index) => {
		const label = title?.trim() ?? "";
		const opening = /^(?:op|opening|intro|abertura)(?:\s*\d+)?$/i.test(label);
		const ending =
			/^(?:ed|ending|outro|credits|encerramento)(?:\s*\d+)?$/i.test(label);
		const end =
			points[index + 1]?.time ??
			(ending && time >= duration / 2 ? duration : NaN);
		if ((!opening && !ending) || !(end - time >= 10 && end - time <= 180))
			return [];
		return [{ kind: opening ? "op" : "ed", start: time, end }];
	});
}

export async function loadEpisodeSkips(
	{ malId, anilistId, episode }: EpisodeSkipIds,
	duration: number,
	signal: AbortSignal,
): Promise<SkipInterval[]> {
	if (!validId(episode) || !Number.isFinite(duration) || duration <= 0)
		return [];
	const results = new Map<SkipKind, SkipInterval>();
	const matchesDuration = (value?: number | null) =>
		!value || Math.abs(value - duration) <= 12;
	const requestSignal = () =>
		AbortSignal.any([signal, AbortSignal.timeout(5000)]);
	const add = (kind: SkipKind, start = NaN, end = NaN) => {
		if (
			results.has(kind) ||
			!Number.isFinite(start) ||
			!Number.isFinite(end) ||
			start < 0 ||
			start >= duration ||
			end <= start ||
			end > duration + 1
		)
			return;
		results.set(kind, { kind, start, end: Math.min(end, duration) });
	};
	if (validId(malId)) {
		try {
			const signalForAniSkip = requestSignal();
			for (const length of [duration, 0]) {
				const query = new URLSearchParams({ episodeLength: length.toFixed(3) });
				query.append("types", "op");
				query.append("types", "ed");
				const response = await fetch(
					`https://api.aniskip.com/v2/skip-times/${malId}/${episode}?${query}`,
					{ signal: signalForAniSkip },
				);
				if (response.ok) {
					const body = (await response.json()) as { results?: AniSkipResult[] };
					for (const item of Array.isArray(body.results) ? body.results : []) {
						const kind = item?.skipType;
						if (
							(kind === "op" || kind === "ed") &&
							(length !== 0 || (item.episodeLength ?? 0) > 0) &&
							matchesDuration(item.episodeLength)
						)
							add(kind, item.interval?.startTime, item.interval?.endTime);
					}
					if (results.size) break;
				} else if (response.status !== 404) {
					break;
				}
			}
		} catch {
			/* Optional metadata; try the other catalog. */
		}
	}
	if (results.size < 2 && validId(anilistId) && !signal.aborted) {
		try {
			const response = await fetch("https://api.anime-skip.com/graphql", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-Client-ID": PUBLIC_CLIENT,
				},
				body: JSON.stringify({
					query: QUERY,
					variables: { id: String(anilistId) },
				}),
				signal: requestSignal(),
			});
			if (response.ok) {
				const body = (await response.json()) as {
					data?: {
						findShowsByExternalId?: { episodes?: AnimeSkipEpisode[] }[];
					};
				};
				const episodes =
					body.data?.findShowsByExternalId?.flatMap(
						(show) => show.episodes ?? [],
					) ?? [];
				const matches = episodes.filter(
					(entry) =>
						Number(entry.absoluteNumber || entry.number) === episode &&
						matchesDuration(entry.baseDuration),
				);
				if (matches.length === 1) {
					const points = (matches[0].timestamps ?? [])
						.filter((point) => Number.isFinite(point.at))
						.sort((a, b) => a.at - b.at);
					for (const [index, point] of points.entries()) {
						const label = point.type?.name?.trim().toLowerCase();
						const end = points[index + 1]?.at;
						if (label === "intro" || label === "opening")
							add("op", point.at, end);
						if (label === "credits" || label === "outro" || label === "ending")
							add("ed", point.at, end ?? duration);
					}
				}
			}
		} catch {
			/* Playback never waits for skip metadata. */
		}
	}
	return [...results.values()];
}
