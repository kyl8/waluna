type HighlightLang =
	| "json"
	| "lua"
	| "javascript"
	| "bash"
	| "powershell";

function escapeHtml(value: string) {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

function tokenSpan(kind: string, value: string) {
	return `<span class="tok-${kind}">${escapeHtml(value)}</span>`;
}

function renderTokens(
	line: string,
	pattern: RegExp,
	classify: (match: RegExpMatchArray) => string,
) {
	let html = "";
	let cursor = 0;
	for (const match of line.matchAll(pattern)) {
		const index = match.index ?? 0;
		html += escapeHtml(line.slice(cursor, index));
		html += classify(match);
		cursor = index + match[0].length;
	}
	return html + escapeHtml(line.slice(cursor));
}

function tokenize(line: string, lang: HighlightLang) {
	if (lang === "json") {
		const pattern =
			/("(?:\\.|[^"\\])*")(?=\s*:)|("(?:\\.|[^"\\])*")|(-?\d+(?:\.\d+)?)|\b(true|false|null)\b/g;
		return renderTokens(line, pattern, (match) => {
			const raw = match[0];
			if (match[1]) return tokenSpan("key", raw);
			if (match[2]) return tokenSpan("string", raw);
			if (match[3]) return tokenSpan("number", raw);
			return tokenSpan("literal", raw);
		});
	}

	if (lang === "lua") {
		const pattern =
			/--[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(local|function|end|if|then|else|elseif|return|and|or|not|true|false|nil|for|in|do|while|repeat|until|break)\b|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_]\w*)(?=\s*\()|\b(waluna|tostring|tonumber|pairs|ipairs|type|string|table|math|coroutine|utf8)\b/g;
		return renderTokens(line, pattern, (match) => {
			const raw = match[0];
			if (raw.startsWith("--")) return tokenSpan("comment", raw);
			if (raw.startsWith('"') || raw.startsWith("'")) {
				return tokenSpan("string", raw);
			}
			if (match[1]) return tokenSpan("keyword", raw);
			if (match[2]) return tokenSpan("number", raw);
			if (match[3]) return tokenSpan("func", raw);
			if (match[4]) return tokenSpan("builtin", raw);
			return escapeHtml(raw);
		});
	}

	if (lang === "javascript") {
		const pattern =
			/\/\/[^\n]*|\/\*[\s\S]*?\*\/|`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(async|await|function|const|let|var|return|if|else|for|of|in|new|throw|try|catch|export|default|true|false|null|undefined|typeof)\b|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_$][\w$]*)(?=\s*\()|\b(fetch|JSON|console|String|Number|Array|Object|Promise|Error)\b/g;
		return renderTokens(line, pattern, (match) => {
			const raw = match[0];
			if (raw.startsWith("//") || raw.startsWith("/*")) {
				return tokenSpan("comment", raw);
			}
			if (
				raw.startsWith('"') ||
				raw.startsWith("'") ||
				raw.startsWith("`")
			) {
				return tokenSpan("string", raw);
			}
			if (match[1]) return tokenSpan("keyword", raw);
			if (match[2]) return tokenSpan("number", raw);
			if (match[3]) return tokenSpan("func", raw);
			if (match[4]) return tokenSpan("builtin", raw);
			return escapeHtml(raw);
		});
	}

	if (lang === "bash") {
		const pattern =
			/#[^\n]*|"(?:\\.|[^"\\])*"|'[^']*'|(?<!\S)--?[A-Za-z][\w-]*(?:=[^\s"']+)?|\$\{[^}]+\}|\$[A-Za-z_]\w*|\b(curl|jq|node|npm|npx|bash|sh|echo|printf)\b|https?:\/\/[^\s"'\\]+/g;
		return renderTokens(line, pattern, (match) => {
			const raw = match[0];
			if (raw.startsWith("#")) return tokenSpan("comment", raw);
			if (
				raw.startsWith('"') ||
				raw.startsWith("'") ||
				raw.startsWith("http")
			) {
				return tokenSpan("string", raw);
			}
			if (raw.startsWith("-")) return tokenSpan("flag", raw);
			if (raw.startsWith("$")) return tokenSpan("var", raw);
			if (match[1]) return tokenSpan("func", raw);
			return escapeHtml(raw);
		});
	}

	const pattern =
		/#[^\n]*|"(?:\\.|[^"\\])*"|'[^']*'|\$[A-Za-z_]\w*|(?<!\S)-[A-Za-z]\w*|\b(Invoke-RestMethod|Invoke-WebRequest|Get-Content|Set-Content|Write-Host|Select-Object)\b|\b(\d+)\b|https?:\/\/[^\s"'\\]+/g;
	return renderTokens(line, pattern, (match) => {
		const raw = match[0];
		if (raw.startsWith("#")) return tokenSpan("comment", raw);
		if (
			raw.startsWith('"') ||
			raw.startsWith("'") ||
			raw.startsWith("http")
		) {
			return tokenSpan("string", raw);
		}
		if (raw.startsWith("$")) return tokenSpan("var", raw);
		if (raw.startsWith("-")) return tokenSpan("param", raw);
		if (match[1]) return tokenSpan("func", raw);
		if (match[2]) return tokenSpan("number", raw);
		return escapeHtml(raw);
	});
}

export function highlightCodeLines(code: string, lang: string) {
	const normalized: HighlightLang =
		lang === "js"
			? "javascript"
			: lang === "pwsh" || lang === "ps1"
				? "powershell"
				: lang === "sh"
					? "bash"
					: (lang as HighlightLang);
	const known: HighlightLang[] = [
		"json",
		"lua",
		"javascript",
		"bash",
		"powershell",
	];
	const selected = known.includes(normalized) ? normalized : "json";
	return code.split("\n").map((line) => tokenize(line, selected));
}

export function highlightCode(code: string, lang: string) {
	return highlightCodeLines(code, lang).join("\n");
}
