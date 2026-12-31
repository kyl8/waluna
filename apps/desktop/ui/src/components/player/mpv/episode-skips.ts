export type SkipKind = "op" | "ed";
export type SkipInterval = { kind: SkipKind; start: number; end: number };
export type MediaChapter = { time: number; title?: string | null };
export type EpisodeSkipIds = {
	malId?: number;
	anilistId?: number;
	episode: number;
	title?: string;
	romajiTitle?: string;
	infoSource?: string;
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

const OPENING_CHAPTER_RE =
	/^(?:(?:op|opening|intro|introdu[cç][aã]o|abertura|tema\s+de\s+abertura|オープニング)(?:\s*\d+)?(?:\s*(?:theme|song|credits?|sequence|title|[-–—:/(].*))?|(?:theme\s+song|opening\s+theme|opening\s+credits))$/i;
const ENDING_CHAPTER_RE =
	/^(?:(?:ed|ending|outro|end\s+credits?|credits?|cr[eé]ditos|encerramento|tema\s+de\s+encerramento|エンディング)(?:\s*\d+)?(?:\s*(?:theme|song|credits?|sequence|roll|[-–—:/(].*))?|(?:ending\s+theme|ending\s+credits))$/i;

export function chapterSkipIntervals(
	chapters: MediaChapter[],
	duration: number,
): SkipInterval[] {
	const points = chapters
		.filter(({ time }) => Number.isFinite(time) && time >= 0 && time < duration)
		.sort((a, b) => a.time - b.time);
	return points.flatMap(({ time, title }, index) => {
		const label = title?.trim() ?? "";
		const opening = OPENING_CHAPTER_RE.test(label);
		const ending = !opening && ENDING_CHAPTER_RE.test(label);
		const end =
			points[index + 1]?.time ??
			(ending && time >= duration / 2 ? duration : NaN);
		if ((!opening && !ending) || !(end - time >= 10 && end - time <= 210))
			return [];
		return [{ kind: opening ? "op" : "ed", start: time, end }];
	});
}

const OPENING_LABEL_RE = OPENING_CHAPTER_RE;

export function sourceStreamSkipInterval(
	streams?: Array<{
		raw?: Record<string, unknown>;
		chapters?: unknown;
	}> | null,
): { start: number; end: number } | null {
	if (!Array.isArray(streams)) return null;
	for (const stream of streams) {
		const raw = stream?.raw;
		const chapters = stream?.chapters ?? raw?.chapters;
		if (Array.isArray(chapters)) {
			const timed: MediaChapter[] = [];
			for (const entry of chapters) {
				if (!entry || typeof entry !== "object") continue;
				const rec = entry as Record<string, unknown>;
				const label = String(rec.title ?? rec.type ?? rec.name ?? "").trim();
				const start = Number(rec.start ?? rec.startTime ?? rec.begin ?? rec.time);
				const end = Number(rec.end ?? rec.endTime ?? rec.stop);
				if (
					OPENING_LABEL_RE.test(label) &&
					Number.isFinite(start) &&
					Number.isFinite(end) &&
					start >= 0 &&
					end - start >= 10 &&
					end - start <= 180
				) {
					return { start, end };
				}
				const time = Number(rec.time ?? rec.start ?? rec.startTime);
				if (Number.isFinite(time)) {
					timed.push({ time, title: label || null });
				}
			}
			const parsed = chapterSkipIntervals(timed, 1800).find(
				(item) => item.kind === "op",
			);
			if (parsed) return { start: parsed.start, end: parsed.end };
		}
		if (raw && typeof raw === "object") {
			for (const key of ["opening", "intro", "op"] as const) {
				const range = raw[key];
				if (!range || typeof range !== "object") continue;
				const rec = range as Record<string, unknown>;
				const start = Number(rec.start ?? rec.startTime);
				const end = Number(rec.end ?? rec.endTime);
				if (
					Number.isFinite(start) &&
					Number.isFinite(end) &&
					start >= 0 &&
					end - start >= 10 &&
					end - start <= 180
				) {
					return { start, end };
				}
			}
		}
	}
	return null;
}

const resolvedAniListIdCache = new Map<
	string,
	{ anilistId?: number; malId?: number }
>();

async function resolveExternalSkipIds(
	{ malId, anilistId, title, romajiTitle, infoSource }: EpisodeSkipIds,
	signal: AbortSignal,
): Promise<{ malId?: number; anilistId?: number }> {
	const isTmdb = infoSource?.toLowerCase() === "tmdb";
	let resolvedAnilistId = !isTmdb && validId(anilistId) ? anilistId : undefined;
	let resolvedMalId = validId(malId) ? malId : undefined;

	if (validId(resolvedMalId) && validId(resolvedAnilistId)) {
		return { malId: resolvedMalId, anilistId: resolvedAnilistId };
	}

	const cacheKey = isTmdb
		? `search:${romajiTitle || title || ""}`
		: validId(resolvedAnilistId)
			? `id:${resolvedAnilistId}`
			: `search:${romajiTitle || title || ""}`;
	const cached = resolvedAniListIdCache.get(cacheKey);
	if (cached) {
		return {
			malId: resolvedMalId ?? cached.malId,
			anilistId: resolvedAnilistId ?? cached.anilistId,
		};
	}

	const queryAniList = async (query: string, variables: Record<string, unknown>) => {
		const response = await fetch("https://graphql.anilist.co", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ query, variables }),
			signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
		});
		if (!response.ok) return null;
		const payload = (await response.json()) as {
			data?: { Media?: { id?: number; idMal?: number } | null };
		};
		return payload.data?.Media ?? null;
	};

	try {
		if (validId(resolvedAnilistId) && !validId(resolvedMalId)) {
			const media = await queryAniList(
				`query ($id: Int) { Media(id: $id, type: ANIME) { id idMal } }`,
				{ id: resolvedAnilistId },
			);
			if (media?.idMal && validId(media.idMal)) resolvedMalId = media.idMal;
		} else if (!validId(resolvedAnilistId) && (romajiTitle || title)) {
			for (const candidate of [romajiTitle, title].filter(
				(v): v is string => Boolean(v?.trim()),
			)) {
				const media = await queryAniList(
					`query ($search: String) { Media(search: $search, type: ANIME) { id idMal } }`,
					{ search: candidate.trim() },
				);
				if (media?.id && validId(media.id)) {
					resolvedAnilistId = media.id;
					if (media.idMal && validId(media.idMal)) resolvedMalId = media.idMal;
					break;
				}
			}
		}
	} catch {
		/* Best-effort AniList lookup; fall back to whatever IDs we already have. */
	}

	if (validId(resolvedAnilistId) || validId(resolvedMalId)) {
		if (resolvedAniListIdCache.size > 120) resolvedAniListIdCache.clear();
		resolvedAniListIdCache.set(cacheKey, {
			anilistId: resolvedAnilistId,
			malId: resolvedMalId,
		});
	}

	return { malId: resolvedMalId, anilistId: resolvedAnilistId };
}

export async function loadEpisodeSkips(
	ids: EpisodeSkipIds,
	duration: number,
	signal: AbortSignal,
): Promise<SkipInterval[]> {
	const { episode } = ids;
	if (!validId(episode) || !Number.isFinite(duration) || duration <= 0)
		return [];
	const { malId, anilistId } = await resolveExternalSkipIds(ids, signal);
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
				const matches = episodes
					.filter(
						(entry) =>
							Number(entry.absoluteNumber || entry.number) === episode &&
							matchesDuration(entry.baseDuration),
					)
					.sort(
						(a, b) =>
							Math.abs((a.baseDuration ?? duration) - duration) -
							Math.abs((b.baseDuration ?? duration) - duration),
					);
				if (matches.length > 0) {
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
