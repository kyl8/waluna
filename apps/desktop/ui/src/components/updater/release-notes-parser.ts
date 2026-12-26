export type ReleaseHighlightIcon =
	| "mobile"
	| "desktop"
	| "font"
	| "docs"
	| "player"
	| "sync"
	| "network"
	| "security"
	| "perf"
	| "fix"
	| "sparkle";

export interface ReleaseInlineToken {
	type: "text" | "bold" | "code";
	value: string;
}

export interface ReleaseHighlight {
	id: string;
	icon: ReleaseHighlightIcon;
	tokens: ReleaseInlineToken[];
}

export interface ParsedReleaseSummary {
	highlights: ReleaseHighlight[];
	hasMore: boolean;
}

const EMOJI_REGEX =
	/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu;

function stripEmojis(input: string): string {
	return input
		.replace(EMOJI_REGEX, "")
		.replace(/\s{2,}/g, " ")
		.trim();
}

function classifyHighlight(text: string): ReleaseHighlightIcon {
	const lower = text.toLowerCase();
	if (/(android|mobile|celular|apk|waluna server|standalone)/i.test(lower)) {
		return "mobile";
	}
	if (/(poppins|fonte|tipografia|apar[êe]ncia|tema)/i.test(lower)) {
		return "font";
	}
	if (/(player|mpv|vlc|epis[oó]dio|miniplayer|legenda|skip|v[ií]deo)/i.test(lower)) {
		return "player";
	}
	if (/(wiki|docs|documenta[çc][aã]o|bil[ií]ngue|ingl[êe]s|homepage|llms\.txt)/i.test(lower)) {
		return "docs";
	}
	if (/(anilist|sync|sincroniz|perfil|biblioteca)/i.test(lower)) {
		return "sync";
	}
	if (/(rede|lan|descoberta|lat[êe]ncia|servidor|proxy)/i.test(lower)) {
		return "network";
	}
	if (/(auth|oauth|pkce|login|cookie|permiss[aã]o|seguran[çc]a)/i.test(lower)) {
		return "security";
	}
	if (/(fps|fluido|preload|r[aá]pido|otimiz|performance)/i.test(lower)) {
		return "perf";
	}
	if (/(corri|fix|bug|erro|estabilidade)/i.test(lower)) {
		return "fix";
	}
	if (/(desktop|windows|portable|port[aá]til|notifica[çc][õo]es|toast)/i.test(lower)) {
		return "desktop";
	}
	return "sparkle";
}

function trimMarkdownCleanly(raw: string, maxPlainChars = 110): string {
	// Collapse redundant parenthetical file names/long details only if over budget
	const plain = raw.replace(/\*\*|`/g, "");
	if (plain.length <= maxPlainChars) return raw;

	const tokens = parseInlineTokens(raw);
	let remaining = maxPlainChars;
	const out: string[] = [];

	for (const token of tokens) {
		if (remaining <= 0) break;
		const wrap =
			token.type === "bold"
				? (v: string) => `**${v}**`
				: token.type === "code"
					? (v: string) => `\`${v}\``
					: (v: string) => v;

		if (token.value.length <= remaining) {
			out.push(wrap(token.value));
			remaining -= token.value.length;
		} else {
			const slice = token.value.slice(0, Math.max(0, remaining));
			const lastSpace = slice.lastIndexOf(" ");
			const cut = (lastSpace > 12 ? slice.slice(0, lastSpace) : slice).replace(
				/[\s,;:(—-]+$/u,
				"",
			);
			if (cut) out.push(wrap(cut));
			remaining = 0;
			break;
		}
	}

	const joined = out.join("").trim().replace(/[.,;:\s]+$/u, "");
	return joined ? `${joined}…` : `${plain.slice(0, maxPlainChars).trim()}…`;
}

export function parseInlineTokens(text: string): ReleaseInlineToken[] {
	const tokens: ReleaseInlineToken[] = [];
	const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
	let lastIndex = 0;
	let match: RegExpExecArray | null = regex.exec(text);

	while (match !== null) {
		if (match.index > lastIndex) {
			tokens.push({
				type: "text",
				value: text.slice(lastIndex, match.index),
			});
		}
		const segment = match[0];
		if (segment.startsWith("**") && segment.endsWith("**")) {
			const inner = segment.slice(2, -2);
			const codeRegex = /`([^`]+)`/g;
			let innerLast = 0;
			let codeMatch: RegExpExecArray | null = codeRegex.exec(inner);
			while (codeMatch !== null) {
				if (codeMatch.index > innerLast) {
					tokens.push({
						type: "bold",
						value: inner.slice(innerLast, codeMatch.index),
					});
				}
				tokens.push({ type: "code", value: codeMatch[1] });
				innerLast = codeRegex.lastIndex;
				codeMatch = codeRegex.exec(inner);
			}
			if (innerLast < inner.length) {
				tokens.push({ type: "bold", value: inner.slice(innerLast) });
			}
		} else if (segment.startsWith("`") && segment.endsWith("`")) {
			tokens.push({ type: "code", value: segment.slice(1, -1) });
		}
		lastIndex = regex.lastIndex;
		match = regex.exec(text);
	}

	if (lastIndex < text.length) {
		tokens.push({ type: "text", value: text.slice(lastIndex) });
	}

	return tokens;
}

export function parseReleaseHighlights(
	body?: string | null,
	maxItems = 3,
): ParsedReleaseSummary {
	const raw = (body ?? "").replace(/\[mandatory\]/gi, "").trim();
	if (!raw) return { highlights: [], hasMore: false };

	const lines = raw.split(/\r?\n/);
	const bullets: string[] = [];
	const fallbackLines: string[] = [];

	for (const originalLine of lines) {
		const trimmed = originalLine.trim();
		if (!trimmed) continue;

		// Stop at horizontal rule or Downloads boilerplate section
		if (/^-{3,}$/.test(trimmed)) break;
		const cleanCheck = stripEmojis(trimmed.replace(/^#+\s*/, "").replace(/\*\*/g, ""));
		if (/^downloads?$/i.test(cleanCheck)) break;

		// Skip generic release title headers like "Novidades do Waluna v0.1.16-beta"
		if (/^(novidades|what'?s new|waluna\s+v?\d)/i.test(cleanCheck)) continue;

		const isBullet = /^[-*•]\s+/.test(trimmed);
		const withoutBullet = stripEmojis(trimmed.replace(/^[-*•]\s+/, ""));
		if (!withoutBullet) continue;

		if (isBullet) {
			bullets.push(withoutBullet);
		} else if (!/^#+\s/.test(trimmed) && !/^\*\*[^*]+\*\*$/.test(withoutBullet)) {
			fallbackLines.push(withoutBullet);
		}
	}

	const pool = bullets.length > 0 ? bullets : fallbackLines;
	const visible = pool.slice(0, maxItems);
	const hasMore = pool.length > maxItems;

	const highlights: ReleaseHighlight[] = visible.map((line, index) => {
		const compact = trimMarkdownCleanly(line, 108);
		return {
			id: `hl-${index}`,
			icon: classifyHighlight(line),
			tokens: parseInlineTokens(compact),
		};
	});

	return { highlights, hasMore };
}
