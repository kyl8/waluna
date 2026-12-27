import { js, p, r, type ApiEntry } from "./api-types";

export const quickjsEntriesEn: ApiEntry[] = [
	js({
		slug: "quickjs-console",
		kind: "object",
		module: "globalThis",
		category: "Globals",
		name: "console",
		title: "Write source logs",
		signature:
			"console.log(...itens) | console.info(...itens) | console.warn(...itens) | console.error(...itens) | console.debug(...itens)",
		permission: "No plugin permission; available in every enabled source",
		summary: "Sends source messages to the core log.",
		behavior:
			"console is a frozen object with the methods log, info, warn, error, and debug. Each argument is formatted into text: strings pass through as-is, Error uses stack or message, and other values go through JSON.stringify with a fallback to String. Formatted items are joined with a space. log and info reach the core as INFO, debug also maps to INFO, warn becomes WARN, and error becomes WARN with the context message QuickJS source error. All methods return undefined.",
		params: [
			p("...itens", "any[]", "Variadic values to format and log.", true),
		],
		returns: [r("void", "No value is returned.", "return")],
		example: `globalThis.source = {
  async search(query) {
    console.info("Searching in source", query);
    console.warn("Small response", { query });
    return [];
  },
};`,
		usage:
			"Use to trace searches and parsing decisions during development. Avoid logging cookies, tokens, or personal data.",
		integration:
			"The __walunaLog bridge in core/src/infra/sources/quickjs_runtime.rs forwards messages to core tracing with source_id. Lines appear in <data_dir>/logs/waluna.log.YYYY-MM-DD.",
	}),
	js({
		slug: "quickjs-fetch",
		kind: "function",
		module: "globalThis",
		category: "Globals",
		name: "fetch",
		title: "Direct HTTP request",
		signature: "fetch(url: string, options?: FetchOptions): FetchResponse",
		permission: "No plugin permission; available in every enabled source",
		summary: "Performs HTTP requests through the core Rust client and returns an await-compatible response.",
		behavior:
			"The bridge only accepts http or https URLs and defaults to GET, uppercasing options.method. headers is a plain object of key-value pairs. A string body is sent as-is; any other JSON value is serialized. auth accepts a boolean and applies the source session when the manifest declares hasAuth. timeoutMs sets the request limit, and timeout_ms is also accepted as an alias. The return value includes ok, status, statusText, final url, headers with get and entries, text(), json(), and body. text() and json() are synchronous functions returning direct values, so await still works. 4xx and 5xx responses do not throw; check ok. Network failures, invalid URLs, timeouts, bodies over 16 MiB, or a missing session when hasAuth is true throw an Error.",
		params: [
			p("url", "string", "Target http or https URL.", true),
			p("options.method", "string", "HTTP verb; defaults to GET."),
			p("options.headers", "Record<string, string>", "Extra headers sent with the request."),
			p("options.body", "string | any", "Text body or JSON-serializable value."),
			p("options.auth", "boolean", "Applies session cookies, saved headers, and Bearer token."),
			p("options.timeoutMs", "integer", "Timeout in milliseconds, clamped between 500 and 45000."),
			p("options.timeout_ms", "integer", "Accepted alias for timeoutMs."),
		],
		returns: [
			r("boolean", "true for 2xx status codes.", "ok"),
			r("integer", "HTTP status code of the response.", "status"),
			r("string", "Canonical status phrase from the server.", "statusText"),
			r("string", "Final URL after redirects.", "url"),
			r("object", "Lowercase headers with get(key) and entries().", "headers"),
			r("function", "Returns the body as text.", "text"),
			r("function", "Parses the body as JSON or returns null when empty.", "json"),
			r("string", "Same body text exposed as a property.", "body"),
		],
		example: `globalThis.source = {
  async search(query) {
    const url = "https://api.example.invalid/animes?q=" + encodeURIComponent(query);
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      timeoutMs: 8000,
    });
    if (!res.ok) throw new Error("HTTP " + res.status + " while searching " + query);
    const payload = await res.json();
    return payload.items || [];
  },
};`,
		usage:
			"Prefer fetch for public endpoints and integrations that need the full response object. For GET and POST shortcuts with json() already attached, use ctx.http.",
		integration:
			"Uses the shared reqwest client in core/src/infra/sources/quickjs_runtime.rs with a Chrome user-agent, accept */*, origin and referer derived from the URL, up to 10 redirects, and a 1.5s connect timeout. Requests are tracked by RequestTracker when the call has __waluna_operation_id in context.",
		notes:
			"headers.get normalizes keys to lowercase. json() throws a syntax error if the body is not valid JSON.",
	}),
	js({
		slug: "quickjs-url",
		kind: "class",
		module: "globalThis",
		category: "Globals",
		name: "URL",
		title: "Parse URLs with an optional base",
		signature: "new URL(input: string, base?: string): WalunaURL",
		permission: "No plugin permission; available in every enabled source",
		summary: "Parses URLs using the core Rust parser and exposes fields plus searchParams.get.",
		behavior:
			"URL is the WalunaURL class installed during bootstrap. The constructor calls __walunaParseUrl with input and an optional base; when base is omitted or empty, input must be an absolute URL, and when base is provided, relative URLs are resolved against it. The result exposes href, protocol with a colon, hostname, host with port when present, port, pathname, search with a leading question mark when a query exists, hash with a leading hash sign, origin, and searchParams. searchParams only provides get(key), returning a string or null; when a query repeats a key, the last value wins in the map. toString() returns href. Invalid inputs throw an Error containing Invalid URL.",
		params: [
			p("input", "string", "Absolute or relative URL to parse.", true),
			p("base", "string", "Base URL used to resolve a relative input."),
		],
		returns: [
			r("string", "Full serialized URL.", "href"),
			r("string", "Scheme with trailing colon, such as https:.", "protocol"),
			r("string", "Host without port.", "hostname"),
			r("string", "Host with port when present.", "host"),
			r("string", "Port as text or empty string.", "port"),
			r("string", "URL path.", "pathname"),
			r("string", "Query prefixed with question mark or empty string.", "search"),
			r("string", "Fragment prefixed with hash sign or empty string.", "hash"),
			r("string", "Origin in scheme and host format.", "origin"),
			r("object", "Object providing only get(key).", "searchParams"),
		],
		example: `globalThis.source = {
  async search(query, ctx) {
    const url = new URL("/search", "https://example.invalid");
    if (ctx.year) url.searchParams.get("year");
    console.info(url.hostname, url.pathname, url.searchParams.get("q"));
    return [];
  },
};`,
		usage:
			"Use to inspect or resolve endpoints with query strings. Since searchParams only supports get, build new query parameters with encodeURIComponent in a string or array.",
		integration:
			"Bootstrap calls __walunaParseUrl, which uses the Rust url crate and serializes the result to JSON before populating the instance. Implemented in core/src/infra/sources/quickjs_runtime.rs.",
		notes:
			"searchParams does not implement set, append, delete, keys, values, entries, or Symbol.iterator.",
	}),
	js({
		slug: "quickjs-btoa",
		kind: "function",
		module: "globalThis",
		category: "Globals",
		name: "btoa",
		title: "Encode Latin1 text to base64",
		signature: "btoa(input: string): string",
		permission: "No plugin permission; available in every enabled source",
		summary: "Encodes a Latin1 string into base64 for headers and payloads.",
		behavior:
			"Walks the string in three-character blocks and returns base64 with equals-sign padding. The implementation covers only Latin1, meaning every character code must be 255 or less. Any character above 255 throws an Error with the message btoa: character out of Latin1 range. There is no built-in UTF-8 step.",
		params: [
			p("input", "string", "Latin1 text to encode.", true),
		],
		returns: [r("string", "Base64-encoded content.", "return")],
		example: `const credential = btoa("user:password");
const headers = { authorization: "Basic " + credential };
console.info(headers.authorization);`,
		usage:
			"Use for Basic Auth, simple tokens, or payloads already in Latin1. For UTF-8 text with accents or emoji, convert the text to UTF-8 bytes before encoding.",
		integration:
			"Installed in the QuickJS bootstrap in core/src/infra/sources/quickjs_runtime.rs with no browser dependency.",
		notes:
			"The error btoa: character out of Latin1 range occurs with characters like emoji or symbols outside the Latin1 block.",
	}),
	js({
		slug: "quickjs-atob",
		kind: "function",
		module: "globalThis",
		category: "Globals",
		name: "atob",
		title: "Decode base64 to binary text",
		signature: "atob(input: string): string",
		permission: "No plugin permission; available in every enabled source",
		summary: "Decodes base64 and returns a Latin1 binary string.",
		behavior:
			"Strips tabs, line feeds, form feeds, carriage returns, spaces, and trailing equals signs. If the remaining length has remainder 1 modulo 4, it throws an Error with atob: invalid base64 string. Any character outside the base64 alphabet throws an Error with atob: invalid character. Output is a binary string with one character per byte; there is no automatic UTF-8 decoding.",
		params: [
			p("input", "string", "Base64 text with or without whitespace and padding.", true),
		],
		returns: [r("string", "Decoded bytes as a Latin1 string.", "return")],
		example: `const response = "eyJvayI6dHJ1ZX0=";
const text = atob(response);
const data = JSON.parse(text);
console.info(data.ok);`,
		usage:
			"Use to read base64 API payloads or inspect cookies and tokens. For JSON containing accents, decode UTF-8 bytes before calling JSON.parse.",
		integration:
			"Installed in the QuickJS bootstrap in core/src/infra/sources/quickjs_runtime.rs, stripping whitespace before validation.",
		notes:
			"Does not validate every padding bit: it only strips trailing equals signs and checks length and alphabet.",
	}),
	js({
		slug: "quickjs-settimeout",
		kind: "function",
		module: "globalThis",
		category: "Globals",
		name: "setTimeout",
		title: "Pause execution before invoking a callback",
		signature:
			"setTimeout(callback: (...args: any[]) => void, delay?: number, ...args: any[]): number",
		permission: "No plugin permission; available in every enabled source",
		summary: "Sleeps synchronously in QuickJS and invokes the callback once.",
		behavior:
			"Normalizes delay via Number(delay) and clamps it to 0 through 8000ms; undefined, NaN, and negative values become 0. Bootstrap calls __walunaSleep, which blocks the QuickJS thread, then invokes callback synchronously with ...args when it is a function. Always returns 0. The host caps the wait to the remaining call deadline, which comes from manifest timeoutMs (default 20000ms); if the deadline has already expired, it throws QuickJS source execution timed out. There is no timer queue or background execution.",
		params: [
			p("callback", "function", "Function executed after the pause.", true),
			p("delay", "number", "Wait time in milliseconds; defaults to 0, maximum 8000."),
			p("...args", "any[]", "Arguments forwarded to callback."),
		],
		returns: [r("number", "Always 0; does not identify a cancellable timer.", "return")],
		example: `function pause(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

globalThis.source = {
  async search(query) {
    await pause(120);
    return [{ id: "ok", title: query }];
  },
};`,
		usage:
			"Use with Promise for retry backoff between HTTP attempts or simulating latency in tests. Keep pauses short so they do not exhaust the source timeout.",
		integration:
			"Bootstrap defines setTimeout and the host exposes __walunaSleep in core/src/infra/sources/quickjs_runtime.rs. Actual sleep time is bounded by the total source execution deadline, whose default comes from manifest timeoutMs clamped between 500 and 90000ms.",
		notes:
			"Because sleeping blocks the thread, chained calls count toward the total source timeout.",
	}),
	js({
		slug: "quickjs-cleartimeout",
		kind: "function",
		module: "globalThis",
		category: "Globals",
		name: "clearTimeout",
		title: "Cancel a scheduled timer",
		signature: "clearTimeout(id?: number): void",
		permission: "No plugin permission; available in every enabled source",
		summary: "No-op function kept for browser code compatibility.",
		behavior:
			"clearTimeout does not track timers or interrupt sleeps. Because setTimeout executes its callback synchronously before returning, there is never a pending timer to cancel. Accepts any argument and returns undefined.",
		params: [
			p("id", "number", "Identifier returned by setTimeout; ignored."),
		],
		returns: [r("void", "No value is returned.", "return")],
		example: `const id = setTimeout(() => {
  console.info("executed");
}, 10);
clearTimeout(id);`,
		usage:
			"Use only when reusing browser code. In new sources, skip clearTimeout because the pause has already finished when setTimeout returns.",
		integration:
			"Defined in the QuickJS bootstrap in core/src/infra/sources/quickjs_runtime.rs as a no-op function.",
		notes:
			"Calling clearTimeout cannot prevent a callback from running.",
	}),
	js({
		slug: "quickjs-setinterval",
		kind: "alias",
		module: "globalThis",
		category: "Globals",
		name: "setInterval",
		title: "Alias of setTimeout",
		signature:
			"setInterval(callback: (...args: any[]) => void, delay?: number, ...args: any[]): number",
		permission: "No plugin permission; available in every enabled source",
		summary: "Points to setTimeout and executes the callback a single time.",
		behavior:
			"setInterval is a direct reference to setTimeout in the bootstrap. It sleeps for the delay clamped between 0 and 8000ms, calls the callback once synchronously, and returns 0. There is no periodic repetition and no state persists between source calls.",
		params: [
			p("callback", "function", "Function executed after the pause.", true),
			p("delay", "number", "Wait time in milliseconds; defaults to 0, maximum 8000."),
			p("...args", "any[]", "Arguments forwarded to callback."),
		],
		returns: [r("number", "Always 0.", "return")],
		example: `globalThis.source = {
  async search(query) {
    setInterval(() => {
      console.info("single execution only", query);
    }, 30);
    return [];
  },
};`,
		usage:
			"Use only for compatibility with browser snippets. For polling inside a source, prefer a loop with an exit condition and Promise-wrapped setTimeout.",
		integration:
			"Assigned as globalThis.setInterval = globalThis.setTimeout in the bootstrap of core/src/infra/sources/quickjs_runtime.rs.",
		notes:
			"Not a recurring interval. Each call schedules a single blocking execution.",
	}),
	js({
		slug: "quickjs-clearinterval",
		kind: "alias",
		module: "globalThis",
		category: "Globals",
		name: "clearInterval",
		title: "Alias of clearTimeout",
		signature: "clearInterval(id?: number): void",
		permission: "No plugin permission; available in every enabled source",
		summary: "No-op alias of clearTimeout.",
		behavior:
			"clearInterval references the same no-op function as clearTimeout. It accepts any argument, cancels nothing, and returns undefined since setInterval also runs synchronously.",
		params: [
			p("id", "number", "Interval identifier; ignored."),
		],
		returns: [r("void", "No value is returned.", "return")],
		example: `const id = setInterval(() => {
  console.info("executed");
}, 20);
clearInterval(id);`,
		usage:
			"Use only for compatibility when porting browser code. In new code, there is no recurring timer to clear.",
		integration:
			"Assigned as globalThis.clearInterval = globalThis.clearTimeout in the bootstrap of core/src/infra/sources/quickjs_runtime.rs.",
	}),
	js({
		slug: "quickjs-blocked-globals",
		kind: "environment",
		module: "globalThis",
		category: "Globals",
		name: "Globais bloqueados",
		title: "Unavailable Node and system APIs",
		signature:
			"require, process, fs, child_process, Deno, Bun, Buffer, __dirname, __filename: undefined",
		permission: "No plugin permission; blocked in every source",
		summary: "Bootstrap locks Node and external runtime APIs to undefined and non-writable.",
		behavior:
			"The names require, process, fs, child_process, Deno, Bun, Buffer, __dirname, and __filename are defined on globalThis with value undefined, writable false, and configurable false. As a result, typeof process, typeof require, and typeof fs evaluate to undefined, and attempting to redefine them fails. The sandbox has no DOM, so window, document, DOMParser, and browser APIs do not exist either. Only standard script syntax is supported, except export default which is rewritten before evaluation. No filesystem or process access is exposed.",
		params: [],
		returns: [
			r("undefined", "All blocked names evaluate to undefined.", "return"),
		],
		example: `globalThis.source = {
  async search() {
    console.info(typeof require, typeof process, typeof document);
    return [];
  },
};`,
		usage:
			"Treat the sandbox as pure network JavaScript: no Node, no DOM, and no disk. For HTML, fetch the text and extract data with regular expressions or string methods.",
		integration:
			"Defined in the initial block of QUICKJS_BOOTSTRAP in core/src/infra/sources/quickjs_runtime.rs. The source script is evaluated via ctx.eval in an rquickjs runtime with 64 MiB memory and 1 MiB stack.",
		notes:
			"Named exports and import statements are not supported; only the export default line is converted to globalThis.source = before loading.",
	}),
	js({
		slug: "quickjs-string-normalize",
		kind: "polyfill",
		module: "globalThis",
		category: "Globals",
		name: "String.prototype.normalize",
		title: "Fallback for Unicode normalization",
		signature: "String.prototype.normalize(form?: string): string",
		permission: "No plugin permission; available in every enabled source",
		summary: "Ensures strings have normalize, falling back to returning the string unchanged.",
		behavior:
			"Bootstrap only defines String.prototype.normalize when it is absent from the runtime. In that case, it installs a function that ignores the form argument and returns String(this) without performing Unicode decomposition or composition. On QuickJS builds that include native normalize, the original method stays active. The fallback does not alter enumerability, writable, or configurable attributes beyond standard assignment.",
		params: [
			p("form", "string", "Unicode form such as NFC or NFD, ignored by the fallback."),
		],
		returns: [
			r("string", "Normalized string or the string itself via String(this).", "return"),
		],
		example: `function searchKey(text) {
  return String(text).normalize("NFD").toLowerCase().trim();
}

console.info(searchKey("  Frieren  "));`,
		usage:
			"Use normalize when comparing titles, but test accented text in the target runtime. When the fallback is active, normalize does not strip diacritics.",
		integration:
			"The conditional polyfill lives in QUICKJS_BOOTSTRAP in core/src/infra/sources/quickjs_runtime.rs and is only applied when typeof String.prototype.normalize is not function.",
		notes:
			"The fallback does not strip accents. For tolerant matching, also compare titles and aliases passed in ctx.titles and ctx.aliases.",
	}),
	js({
		slug: "quickjs-array-at",
		kind: "polyfill",
		module: "globalThis",
		category: "Globals",
		name: "Array.prototype.at",
		title: "Fallback for relative index access",
		signature: "Array.prototype.at(index: number): any",
		permission: "No plugin permission; available in every enabled source",
		summary: "Ensures Array.prototype.at is available with negative index support.",
		behavior:
			"If Array.prototype.at is missing, bootstrap installs a method that resolves negative indices by adding length and returns this[resolved]. Out-of-bounds indices yield undefined and the array is not mutated. When the runtime already provides native at, it is preserved. The polyfill only covers arrays; strings do not receive at.",
		params: [
			p("index", "number", "Relative index; negative values count from the end.", true),
		],
		returns: [r("any", "Element at the resolved position or undefined.", "return")],
		example: `const qualities = ["480p", "720p", "1080p"];
const best = qualities.at(-1);
const missing = qualities.at(9);
console.info(best, missing);`,
		usage:
			"Use at(-1) to grab the last episode, stream, or item in a list without computing length - 1.",
		integration:
			"Conditionally defined in QUICKJS_BOOTSTRAP in core/src/infra/sources/quickjs_runtime.rs only when typeof Array.prototype.at is not function.",
		notes:
			"There is no equivalent polyfill for String.prototype.at; on strings use slice(-1) or charAt.",
	}),
	js({
		slug: "quickjs-ctx",
		kind: "object",
		module: "ctx",
		category: "Context",
		name: "ctx",
		title: "Source execution context",
		signature: "ctx: SourceContext & { auth, http, browser, log }",
		permission: "Injected into every method called by the core",
		summary: "Frozen object passed as the last argument to source methods.",
		behavior:
			"Before each invocation, SourceManager builds a SourceContext containing the active profile, sourceId, sourceAuth, match metadata, and optional API keys. Bootstrap runs createRuntimeContext: it spreads the base context fields, ensures sourceId from baseContext.sourceId or sourceAuth.sourceId, sets profileId from context or sourceAuth.profileId with fallback default, and attaches auth, http, browser, and log. The final object is frozen. Missing optional fields may arrive as null, empty arrays, or an empty extra object. sourceAuth carries profileId, the session sourceId (which can differ due to authSessionSource), hasAuth, optional auth, sourceAuthDir, sessionPath, and cacheBaseDir.",
		params: [],
		returns: [
			r("string", "ID of the running source.", "sourceId"),
			r("string", "Active profile ID.", "profileId"),
			r("object", "Authentication data and session paths.", "sourceAuth"),
			r("object", "Source session helpers: hasAuth, getSession, getCookieHeader, getBearerToken, and refreshSession.", "auth"),
			r("object", "Core HTTP client with request, get, and post.", "http"),
			r("object", "Player inspector with inspect.", "browser"),
			r("function", "Shortcut for info-level logging.", "log"),
			r("integer | null", "AniList ID when invoked from the app.", "anilistId"),
			r("integer | null", "MyAnimeList ID when available.", "malId"),
			r("string[]", "Known titles for searching.", "titles"),
			r("string[]", "Alternative titles and synonyms.", "aliases"),
			r("integer | null", "Anime release year.", "year"),
			r("string | null", "Format such as TV or MOVIE.", "format"),
			r("number | null", "Episode number in playback context.", "episode"),
			r("integer | null", "Season number.", "season"),
			r("string | null", "Audio preference such as sub, dub, or auto.", "audioPreference"),
			r("object", "Extra call values, including injected API keys when present.", "extra"),
		],
		example: `globalThis.source = {
  async search(query, ctx) {
    const titles = [query, ...(ctx.titles || []), ...(ctx.aliases || [])];
    console.info("profile", ctx.profileId, "source", ctx.sourceId, titles.length);
    return [];
  },
};`,
		usage:
			"Use ctx in every method to adapt searches to alternative titles, year, audio preference, and profile session without relying on shared globals.",
		integration:
			"prepare_runtime_context in core/src/infra/sources/manager.rs builds the context and injects tmdbApiKey and fanartTvApiKey from WALUNA_USER_KEYS_FILE when missing. Bootstrap in core/src/infra/sources/quickjs_runtime.rs creates the frozen object and __walunaInvoke passes ctx as the last argument.",
		notes:
			"ctx is frozen, so assigning to ctx.anilistId throws a TypeError in strict mode or fails silently. Keep local state in function variables.",
	}),
	js({
		slug: "quickjs-ctx-log",
		kind: "function",
		module: "ctx",
		category: "Context",
		name: "ctx.log",
		title: "Quick info-level log",
		signature: "ctx.log(...itens: any[]): void",
		permission: "No plugin permission; available in every ctx",
		summary: "Shortcut to log info-level messages from the execution context.",
		behavior:
			"ctx.log accepts variadic items, applies the same formatting as console, and calls __walunaLog with level info. It is equivalent to console.info(...itens) and returns undefined.",
		params: [
			p("...itens", "any[]", "Values to format and log.", true),
		],
		returns: [r("void", "No value is returned.", "return")],
		example: `globalThis.source = {
  async testAuth(ctx) {
    ctx.log("validating session", ctx.auth.hasAuth);
    return { ok: ctx.auth.hasAuth };
  },
};`,
		usage:
			"Use for quick diagnostics without referencing console. Prefer console.warn for warnings and console.error for failures that should stand out in logs.",
		integration:
			"Defined in createRuntimeContext in core/src/infra/sources/quickjs_runtime.rs and wired to __walunaLog with source_id in core tracing.",
	}),
	js({
		slug: "quickjs-ctx-http",
		kind: "object",
		module: "ctx.http",
		category: "HTTP",
		name: "ctx.http",
		title: "Context HTTP client",
		signature: "ctx.http: { request, get, post }",
		permission: "No plugin permission; auth depends on hasAuth and a saved session",
		summary: "Exposes request, get, and post returning normalized responses with synchronous json().",
		behavior:
			"createRuntimeContext creates a fresh object per invocation with three methods: request(url, options), get(url, options), and post(url, options). All call __walunaHttpRequest with JSON-serialized options and wrap the response via makeResponse, returning ok, status, statusText, lowercase headers, text, body, url, and json(). json() returns the parsed value directly without a Promise, and returns null for an empty body. Transport rules match fetch: http and https only, default 10s timeout clamped between 500 and 45000ms and bounded by the source deadline, up to 10 redirects, 16 MiB max response size, default accept, user-agent, origin, and referer headers, and non-throwing 4xx or 5xx responses.",
		params: [],
		returns: [
			r("function", "Performs a request with arbitrary method and options.", "request"),
			r("function", "Shortcut that forces method GET.", "get"),
			r("function", "Shortcut that forces method POST.", "post"),
		],
		example: `globalThis.source = {
  async getInfo(result, ctx) {
    const res = await ctx.http.get(result.url);
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  },
};`,
		usage:
			"Use ctx.http for almost all HTTP access inside a source. get and post keep calls concise and json() avoids repeating JSON.parse(res.text).",
		integration:
			"Built in createRuntimeContext in core/src/infra/sources/quickjs_runtime.rs using the same reqwest client and request tracking as fetch. ctx.http is not frozen, but it is recreated on each call and does not persist across methods.",
		notes:
			"Transport failures arrive as Error prefixed with ctx.http.METHOD URL failed: reason. HTTP error status codes do not throw; they return ok false.",
	}),
	js({
		slug: "quickjs-ctx-http-request",
		kind: "method",
		module: "ctx.http",
		category: "HTTP",
		name: "ctx.http.request",
		title: "HTTP request with full control",
		signature:
			"ctx.http.request(url: string, options?: HttpRequestOptions): HttpResponse",
		permission: "No plugin permission; auth true requires manifest hasAuth and a saved session",
		summary: "Executes HTTP requests with configurable method, headers, body, timeout, and session.",
		behavior:
			"options.method defaults to GET when omitted, is uppercased, and is rejected if invalid. headers accepts a string map. A string body is sent raw; other JSON values are serialized. timeoutMs defaults to 10000ms, clamped between 500 and 45000ms and capped by the total source deadline. With auth true, if the manifest has hasAuth and a session exists, the core injects saved headers, Cookie, and Authorization Bearer, renews the session when expiresAt is under 20 minutes away, and retries once after 401 or 403 with a forced refresh. If hasAuth is true and no session exists, AUTH_REQUIRED is thrown and mapped to auth_required. If hasAuth is false, auth true injects no credentials and does not fail. Set-Cookie on successful responses updates the saved session; 401 or 403 clears the session if refresh fails. HTTP error responses do not throw.",
		params: [
			p("url", "string", "Target http or https URL.", true),
			p("options.method", "string", "HTTP verb such as GET, POST, PUT, or DELETE."),
			p("options.headers", "Record<string, string>", "Extra headers; override saved headers with the same name."),
			p("options.body", "string | any", "Raw string or JSON-serializable value."),
			p("options.auth", "boolean", "Uses the source session for this request."),
			p("options.timeoutMs", "integer", "Timeout in milliseconds between 500 and 45000."),
		],
		returns: [
			r("boolean", "true when the final status is 2xx.", "ok"),
			r("integer", "Final HTTP status code.", "status"),
			r("string", "Canonical status phrase.", "statusText"),
			r("Record<string, string>", "Lowercase response headers; repeated headers are comma-joined.", "headers"),
			r("string", "Response body as text.", "text"),
			r("string", "Alias of text.", "body"),
			r("function", "Parses the body as JSON and returns the value directly.", "json"),
			r("string", "Final URL after redirects.", "url"),
		],
		example: `globalThis.source = {
  async search(query, ctx) {
    const res = await ctx.http.request("https://api.example.invalid/search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: query }),
      timeoutMs: 12000,
    });
    if (!res.ok) throw new Error("Search failed with HTTP " + res.status);
    const data = await res.json();
    return data.items || [];
  },
};`,
		usage:
			"Use request when you need verbs other than GET and POST, raw request bodies, or explicit header and timeout control. For authenticated requests, pass auth true instead of manually assembling Cookie headers.",
		integration:
			"The host calls perform_http_request in core/src/infra/sources/quickjs_runtime.rs. Sessions are read and stored via ProfileManager, and renewal uses manifest renewUrl and renewHeaders. Each request is recorded in RequestTracker with source_id and operation_id when player correlation is active.",
		notes:
			"Retry after 401 or 403 happens at most once. If refresh fails, the saved session is cleared and the original 401 or 403 response is returned.",
	}),
	js({
		slug: "quickjs-ctx-http-get",
		kind: "method",
		module: "ctx.http",
		category: "HTTP",
		name: "ctx.http.get",
		title: "GET shortcut",
		signature:
			'ctx.http.get(url: string, options?: Omit<HttpRequestOptions, "method">): HttpResponse',
		permission: "No plugin permission; auth true requires manifest hasAuth and a saved session",
		summary: "Sends a GET request and returns the normalized response.",
		behavior:
			"http.get spreads options and sets method GET afterwards, so any options.method passed is ignored. All other behavior matches ctx.http.request: headers, body, auth true, timeoutMs, synchronous json(), session handling, and automatic refresh.",
		params: [
			p("url", "string", "Target http or https URL.", true),
			p("options.headers", "Record<string, string>", "Extra headers."),
			p("options.auth", "boolean", "Uses the source session."),
			p("options.timeoutMs", "integer", "Timeout between 500 and 45000ms."),
		],
		returns: [
			r("boolean", "true for 2xx status codes.", "ok"),
			r("integer", "HTTP status code.", "status"),
			r("string", "Response body text.", "text"),
			r("function", "Parses the body as JSON.", "json"),
		],
		example: `globalThis.source = {
  async testAuth(ctx) {
    const res = await ctx.http.get("https://api.example.invalid/me", {
      auth: true,
    });
    return { ok: res.ok, status: res.status };
  },
};`,
		usage:
			"Use for read endpoints, HTML pages, and session checks with auth true.",
		integration:
			"Implemented in bootstrap as http.get = (url, options = {}) => http.request(url, { ...(options || {}), method: \"GET\" }). Response shape follows core/src/infra/sources/quickjs_runtime.rs.",
		notes:
			"options.method has no effect here because GET is applied last.",
	}),
	js({
		slug: "quickjs-ctx-http-post",
		kind: "method",
		module: "ctx.http",
		category: "HTTP",
		name: "ctx.http.post",
		title: "POST shortcut",
		signature:
			'ctx.http.post(url: string, options?: Omit<HttpRequestOptions, "method">): HttpResponse',
		permission: "No plugin permission; auth true requires manifest hasAuth and a saved session",
		summary: "Sends a POST request and returns the normalized response.",
		behavior:
			"http.post spreads options and sets method POST last, ignoring options.method. String bodies are sent raw; objects and arrays are JSON-serialized. Typically paired with a content-type application/json header. Transport, session handling, and return shape match ctx.http.request.",
		params: [
			p("url", "string", "Target http or https URL.", true),
			p("options.headers", "Record<string, string>", "Extra headers such as content-type."),
			p("options.body", "string | any", "Text body or JSON-serializable payload."),
			p("options.auth", "boolean", "Uses the source session."),
			p("options.timeoutMs", "integer", "Timeout between 500 and 45000ms."),
		],
		returns: [
			r("boolean", "true for 2xx status codes.", "ok"),
			r("integer", "HTTP status code.", "status"),
			r("string", "Response body text.", "text"),
			r("function", "Parses the body as JSON.", "json"),
		],
		example: `globalThis.source = {
  async search(query, ctx) {
    const res = await ctx.http.post("https://api.example.invalid/search", {
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: query }),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    return data.items || [];
  },
};`,
		usage:
			"Use for search APIs expecting JSON bodies, form submissions, and login endpoints that take credentials in the request body.",
		integration:
			"Implemented in bootstrap as http.post = (url, options = {}) => http.request(url, { ...(options || {}), method: \"POST\" }). Tracking and reqwest client live in core/src/infra/sources/quickjs_runtime.rs.",
		notes:
			"options.method has no effect here because POST is applied last.",
	}),
	js({
		slug: "quickjs-ctx-auth",
		kind: "object",
		module: "ctx.auth",
		category: "Authentication",
		name: "ctx.auth",
		title: "Source session access",
		signature:
			"ctx.auth: { hasAuth, getSession, getCookieHeader, getBearerToken, refreshSession }",
		permission: "Manifest with hasAuth for session data; always present on ctx",
		summary: "Frozen object for reading, inspecting, and refreshing the active profile session.",
		behavior:
			"createRuntimeContext builds a frozen ctx.auth from baseContext.sourceAuth and native host functions. hasAuth is a fixed boolean from the manifest. getSession, getCookieHeader, and getBearerToken read the active profile session for authSessionSource, triggering automatic renewal when the token expires within 20 minutes and renewUrl plus refreshToken are available. Without hasAuth, getSession returns null and string getters return an empty string. refreshSession forces a renewal attempt and returns a boolean. Database or transport errors may throw JS exceptions; a missing session normally returns null or an empty string.",
		params: [],
		returns: [
			r("boolean", "Indicates whether the manifest declares authentication.", "hasAuth"),
			r("function", "Returns the camelCase session object or null.", "getSession"),
			r("function", "Returns the serialized Cookie header value or an empty string.", "getCookieHeader"),
			r("function", "Returns the access token or an empty string.", "getBearerToken"),
			r("function", "Forces a refresh and returns true on success.", "refreshSession"),
		],
		example: `globalThis.source = {
  async search(query, ctx) {
    if (ctx.auth.hasAuth && !ctx.auth.getBearerToken()) {
      throw new Error("AUTH_REQUIRED: sign in to search");
    }
    return [];
  },
};`,
		usage:
			"Use ctx.auth to decide whether login is required, inspect session state, and build renewal flows. For ordinary requests, prefer auth true on ctx.http or fetch so the core injects and renews credentials automatically.",
		integration:
			"Methods call __walunaAuthGetSession, __walunaAuthGetCookieHeader, __walunaAuthGetBearerToken, and __walunaAuthRefresh in core/src/infra/sources/quickjs_runtime.rs, backed by ProfileManager and the source manifest. authSessionSource allows sharing a session with another source.",
		notes:
			"ctx.auth is frozen. Caching the token in a local variable does not refresh it across source calls.",
	}),
	js({
		slug: "quickjs-ctx-auth-has-auth",
		kind: "property",
		module: "ctx.auth",
		category: "Authentication",
		name: "ctx.auth.hasAuth",
		title: "Authenticated source flag",
		signature: "ctx.auth.hasAuth: boolean",
		permission: "Available on every ctx; reflects manifest hasAuth",
		summary: "Reports whether the manifest declares a login flow for the source.",
		behavior:
			"The boolean is set at bootstrap from Boolean(baseContext.sourceAuth?.hasAuth). SourceManager populates sourceAuth.hasAuth from source.manifest.has_auth, so it reflects the manifest setting rather than whether a session is currently saved. Use getSession or getBearerToken to check for credentials.",
		params: [],
		returns: [r("boolean", "true when the manifest declares hasAuth.", "return")],
		example: `globalThis.source = {
  async testAuth(ctx) {
    if (!ctx.auth.hasAuth) return { ok: true, status: "public" };
    const res = await ctx.http.get("https://api.example.invalid/me", { auth: true });
    return { ok: res.ok };
  },
};`,
		usage:
			"Use to handle public unauthenticated paths and decide whether testAuth should call a validation endpoint.",
		integration:
			"Comes from RuntimeSourceAuthContext.has_auth populated in prepare_runtime_context in core/src/infra/sources/manager.rs and frozen in createRuntimeContext in QuickJS.",
	}),
	js({
		slug: "quickjs-ctx-auth-get-session",
		kind: "method",
		module: "ctx.auth",
		category: "Authentication",
		name: "ctx.auth.getSession",
		title: "Read the saved session",
		signature: "ctx.auth.getSession(): SourceSession | null",
		permission: "Active profile session; depends on manifest hasAuth",
		summary: "Returns the source session in camelCase or null when absent.",
		behavior:
			"Reads the active profile session for authSessionSource. If hasAuth is false, returns null without hitting the database. When a session exists and its token is close to expiring, automatic renewal runs before returning. The resulting object contains profileId, sourceId, cookies, rawCookie, accessToken, refreshToken, headers, expiresAt, and metadata. Cookies contain name, value, domain, path, expiresAt, httpOnly, secure, and sameSite; metadata contains createdAt, updatedAt, lastRenewAttempt, renewFailures, and lastSuccessfulRequest. Absent optional fields are omitted by serde.",
		params: [],
		returns: [
			r("SourceSession | null", "Persisted session with cookies, tokens, and metadata, or null.", "return"),
		],
		example: `globalThis.source = {
  async testAuth(ctx) {
    const session = ctx.auth.getSession();
    if (!session) return { ok: false, hasSession: false };
    return {
      ok: true,
      hasSession: true,
      expiresAt: session.expiresAt || null,
      cookies: session.cookies.length,
    };
  },
};`,
		usage:
			"Use to check expiration, count cookies, or inspect renewal metadata without leaking tokens to logs.",
		integration:
			"Calls read_renewed_session and serializes SourceSession in core/src/infra/sources/quickjs_runtime.rs. Data is stored per profile and source via ProfileManager and exposed through /sources/:id/auth/session, /sources/:id/auth/test, and /sources/auth.",
		notes:
			"Optional fields such as rawCookie, accessToken, refreshToken, headers, and expiresAt may be absent when None. Always treat them as optional.",
	}),
	js({
		slug: "quickjs-ctx-auth-get-cookie-header",
		kind: "method",
		module: "ctx.auth",
		category: "Authentication",
		name: "ctx.auth.getCookieHeader",
		title: "Get formatted Cookie header",
		signature: "ctx.auth.getCookieHeader(): string",
		permission: "Active profile session; depends on manifest hasAuth",
		summary: "Returns session cookies serialized for use in a Cookie header.",
		behavior:
			"If hasAuth is false or no session exists, returns an empty string. Otherwise reads the session with automatic renewal and builds the header: uses rawCookie when present and non-empty; otherwise joins non-expired cookies with non-empty names as name=value separated by semicolon and space.",
		params: [],
		returns: [r("string", "Value ready for the Cookie header, or an empty string.", "return")],
		example: `globalThis.source = {
  async search(query, ctx) {
    const cookie = ctx.auth.getCookieHeader();
    const headers = { accept: "application/json" };
    if (cookie) headers.cookie = cookie;
    const res = await ctx.http.get("https://api.example.invalid/search?q=" + encodeURIComponent(query), { headers });
    return res.ok ? await res.json() : [];
  },
};`,
		usage:
			"Use when an API needs the Cookie header on a request that should not use auth true, such as calls to a different host than the session target. For normal flows, auth true injects cookies automatically.",
		integration:
			"Calls get_cookie_header on the host in core/src/infra/sources/quickjs_runtime.rs, using serialize_cookies or rawCookie from the active profile session. Expired cookies are filtered out by expiresAt.",
	}),
	js({
		slug: "quickjs-ctx-auth-get-bearer-token",
		kind: "method",
		module: "ctx.auth",
		category: "Authentication",
		name: "ctx.auth.getBearerToken",
		title: "Get access token",
		signature: "ctx.auth.getBearerToken(): string",
		permission: "Active profile session; depends on manifest hasAuth",
		summary: "Returns the session access token without the Bearer prefix.",
		behavior:
			"With hasAuth false or no session, returns an empty string. When a session exists, applies automatic renewal if the token is near expiration and returns session.accessToken or an empty string. The raw value does not include the Bearer prefix.",
		params: [],
		returns: [r("string", "Access token or empty string.", "return")],
		example: `globalThis.source = {
  async search(query, ctx) {
    const token = ctx.auth.getBearerToken();
    const headers = { authorization: "Bearer " + token };
    const res = await ctx.http.get("https://api.example.invalid/search?q=" + encodeURIComponent(query), { headers });
    return res.ok ? await res.json() : [];
  },
};`,
		usage:
			"Use when forwarding the token to another service or manually checking login state. Avoid writing the token to logs.",
		integration:
			"Calls get_bearer_token in core/src/infra/sources/quickjs_runtime.rs, reading the renewed session for the active profile via ProfileManager. accessToken is extracted from OAuth login, JWT, or Supabase cookies according to the manifest.",
	}),
	js({
		slug: "quickjs-ctx-auth-refresh-session",
		kind: "method",
		module: "ctx.auth",
		category: "Authentication",
		name: "ctx.auth.refreshSession",
		title: "Force session renewal",
		signature: "ctx.auth.refreshSession(): boolean",
		permission: "Active profile session and renewUrl configured in the manifest",
		summary: "Attempts to renew the token immediately and reports whether the session was updated.",
		behavior:
			"Returns false immediately when hasAuth is false, no session exists, auth config lacks renewUrl, or refreshToken is missing. Otherwise sends a JSON POST with refresh_token to renewUrl, using renewHeaders and, if those headers do not set authorization, the current accessToken as Bearer. On a 2xx response it reads access_token, refresh_token, expires_at in seconds or expires_in in seconds, syncs Supabase cookies when applicable, resets renewFailures, saves the session, and returns true. If the request fails but another call has already rotated the refresh token or access token, it adopts the newer session and returns true. On a real failure it increments renewFailures, persists metadata, and returns false.",
		params: [],
		returns: [r("boolean", "true when the session was renewed or updated by another call.", "return")],
		example: `globalThis.source = {
  async testAuth(ctx) {
    const renewed = ctx.auth.refreshSession();
    const res = await ctx.http.get("https://api.example.invalid/me", { auth: true });
    return { ok: res.ok, renewed };
  },
};`,
		usage:
			"Use for explicit recovery after an auth error or in a revalidate session action. Normal ctx.http calls with auth true already perform proactive refresh and automatic retry.",
		integration:
			"Calls force_refresh_session and renew_session_if_needed in core/src/infra/sources/quickjs_runtime.rs. Auth config comes from the manifest or the source referenced by authSessionSource; renewUrl and renewHeaders are defined under auth in the manifest.",
		notes:
			"Renewal uses a fixed 10000ms timeout and sends accept and content-type application/json.",
	}),
	js({
		slug: "quickjs-ctx-browser",
		kind: "object",
		module: "ctx.browser",
		category: "Browser",
		name: "ctx.browser",
		title: "Hidden WebView player inspector",
		signature: "ctx.browser: { inspect }",
		permission: "No plugin permission; inspector available on desktop with a configured WebView",
		summary: "Opens a player page in a hidden browser and collects playable URLs.",
		behavior:
			"ctx.browser is a frozen object exposing only inspect(url, options). Calls delegate to the SourceBrowserInspector registered on the core. On desktop, the inspector uses a hidden Tauri WebView and filters ads. In environments without an inspector, such as standalone core or calls outside the desktop app, inspect returns the default payload with available false, blocked false, adInterstitial false, empty urls, and error null. The object is recreated on each invocation and its method is synchronous from JavaScript's perspective.",
		params: [],
		returns: [
			r("function", "Inspects a player URL and returns discovered media URLs.", "inspect"),
		],
		example: `globalThis.source = {
  async getStreams(episode, ctx) {
    const page = episode && episode.embedUrl;
    if (!page) return [];
    const found = ctx.browser.inspect(page, { referer: "https://example.invalid/" });
    if (!found.available) return [];
    return (found.urls || []).map((item) => ({ url: item.url, quality: "Auto" }));
  },
};`,
		usage:
			"Use as a last resort for players that assemble stream URLs in JavaScript rather than exposing direct URLs in HTML. Always keep a fallback when available is false.",
		integration:
			"Created in createRuntimeContext in core/src/infra/sources/quickjs_runtime.rs and wired to __walunaBrowserInspect. On desktop, TauriBrowserInspector in apps/desktop/native/src/source_browser.rs is injected via with_browser_inspector in core/src/core.rs.",
		notes:
			"This is an expensive call: it reserves a hidden WebView, can take seconds, and requires the desktop app running with the inspector enabled.",
	}),
	js({
		slug: "quickjs-ctx-browser-inspect",
		kind: "method",
		module: "ctx.browser",
		category: "Browser",
		name: "ctx.browser.inspect",
		title: "Inspect a player page",
		signature:
			"ctx.browser.inspect(url: string, options?: { referer?: string, timeoutMs?: number }): BrowserInspectResult",
		permission: "No plugin permission; depends on the desktop browser inspector",
		summary: "Loads a player URL in a hidden WebView and returns candidate URLs and flags.",
		behavior:
			"Validates that url is http or https. Arguments are serialized to the host along with options; referer is forwarded to the inspector and timeoutMs is clamped between 1000 and 20000ms (default 10000ms), also bounded by the source deadline. Without a configured inspector, returns available false without throwing. With an inspector, a successful result has available true along with blocked, adInterstitial, urls, and optional error. Each entry in urls has url and referrerPolicy. Timeouts or inspector failures throw a JS Error such as Browser player inspection timed out. Because options is spread after url in the payload object, do not pass options.url by mistake.",
		params: [
			p("url", "string", "Target http or https player URL to inspect.", true),
			p("options.referer", "string", "Referer header sent by the WebView when loading the page."),
			p("options.timeoutMs", "integer", "Timeout between 1000 and 20000ms; defaults to 10000."),
		],
		returns: [
			r("boolean", "true when a real inspector ran the capture.", "available"),
			r("boolean", "Indicates ad block or challenge interference.", "blocked"),
			r("boolean", "Indicates an interstitial ad page.", "adInterstitial"),
			r("Array<{ url, referrerPolicy }>", "Media URLs observed on the page.", "urls"),
			r("string", "Optional error message from the inspector.", "error"),
		],
		example: `globalThis.source = {
  async getStreams(episode, ctx) {
    const result = ctx.browser.inspect(episode.playerUrl, {
      referer: "https://example.invalid/episode/1",
      timeoutMs: 12000,
    });
    if (!result.available || result.blocked) return [];
    return result.urls.map((entry) => ({
      url: entry.url,
      headers: { referer: "https://example.invalid/episode/1" },
    }));
  },
};`,
		usage:
			"Use to extract HLS master playlists or MP4 files from embedded players after page JavaScript initializes the video. Always handle available false, blocked true, and empty urls.",
		integration:
			"Routes through __walunaBrowserInspect and QuickJsHost.browser_inspect in core/src/infra/sources/quickjs_runtime.rs. The host timeout adds a 500ms grace margin while waiting for the inspector and never exceeds the execution deadline.",
		notes:
			"If options.url is supplied, it overwrites the first argument url due to object spread order in the bootstrap. Avoid that key.",
	}),
	js({
		slug: "quickjs-export-default",
		kind: "contract",
		module: "source",
		category: "Contracts",
		name: "export default",
		title: "Export the source object",
		signature: "export default { id, name, version, search, getAnime?, getInfo?, getEpisodes, getStreams, testAuth? }",
		permission: "Required in every source script",
		summary: "Defines the object that the runtime exposes as globalThis.source.",
		behavior:
			"QuickJS evaluates the file as a classic script rather than an ES module, so the loader applies a regex rewrite: any line starting with export default (with optional leading spaces) becomes globalThis.source =. You can also write globalThis.source = { ... } directly. The value must be an object with the required methods. If globalThis.source is missing or not an object, __walunaInvoke throws Source did not assign globalThis.source. If the invoked method is not a function, it throws Source '<id>' does not implement '<method>' with code method_missing. The object id must match the manifest id in index.json.",
		params: [],
		returns: [
			r("object", "Source object published on globalThis.source.", "return"),
		],
		example: `export default {
  id: "my-source",
  name: "My Source",
  version: "1.0.0",
  async search(query) {
    return [{ id: "a1", title: query }];
  },
  async getEpisodes() {
    return [{ id: "e1", number: 1, title: "Episode 1" }];
  },
  async getStreams() {
    return [{ url: "https://example.invalid/video.mp4", quality: "720p", streamType: "direct" }];
  },
};`,
		usage:
			"Use export default at the bottom of the file to match repository script conventions. Methods can be async or helper functions declared above and assembled into the exported object.",
		integration:
			"strip_esm_export and load_source_script in core/src/infra/sources/quickjs_runtime.rs rewrite export default before ctx.eval. The source file must live inside the canonical sources directory referenced by file in the manifest; scripts outside that folder are rejected.",
		notes:
			"Only export default is rewritten. Named exports and import statements do not work.",
	}),
	js({
		slug: "quickjs-contract-search",
		kind: "contract",
		module: "source",
		category: "Contracts",
		name: "search",
		title: "Search titles in the source",
		signature: "search(query: string, ctx: SourceContext): SearchResult[] | Promise<SearchResult[]>",
		permission: "Required method on the source object",
		summary: "Receives a search query and returns matching titles.",
		behavior:
			"SourceManager calls search with query and ctx using the manifest timeout clamped between 500 and 90000ms. The return value can be an array, an object with data, episodes, or results, a single object, or null. Each item must provide a title in title, anime_title, animeTitle, name, or anime_name; items without a title are dropped. The core normalizes id (falling back to url), url, poster (or image, img_src, imgSrc, thumbnail_url, thumbnailUrl), year or releaseYear, aliases, and sets sourceId to the source id. The original object is preserved in raw. Results are cached in memory by source, manifest version, query, and context. Authentication errors detected at runtime become auth_required and clear the saved session; other errors bypass the cache.",
		params: [
			p("query", "string", "Search text supplied by the app or a plugin.", true),
			p("ctx", "SourceContext", "Execution context prepared by the core.", true),
		],
		returns: [
			r("array<SearchResult>", "List of results normalized by the core.", "return"),
			r("SearchResult", "Fields id, title, url, poster, year, aliases, sourceId, and raw.", "return"),
		],
		example: `export default {
  id: "my-source",
  async search(query, ctx) {
    const variants = [query, ...(ctx.titles || []), ...(ctx.aliases || [])];
    const term = encodeURIComponent(variants.find(Boolean) || "");
    const res = await ctx.http.get("https://api.example.invalid/search?q=" + term);
    if (!res.ok) throw new Error("Search failed with HTTP " + res.status);
    const data = await res.json();
    return (data.items || []).map((item) => ({
      id: String(item.id),
      title: item.title,
      url: item.url,
      poster: item.poster,
      year: item.year,
      raw: item,
    }));
  },
};`,
		usage:
			"Use ctx.titles, ctx.aliases, and ctx.year to build query variants and improve matching. Always return raw whenever getEpisodes and getStreams need fields outside the normalized shape.",
		integration:
			"Called by SourceManager.search in core/src/infra/sources/manager.rs and exposed via POST /sources/:id/search with body { query, context?, limit? }. The HTTP response includes ok, source, query, count, and data. Lua plugins access it through waluna.sources.search. Normalization lives in normalize_search_results.",
		notes:
			"search_with_limit also invokes this method for aggregated searches. Cache is invalidated on reload, version change, or clear_runtime_cache.",
	}),
	js({
		slug: "quickjs-contract-get-anime",
		kind: "contract",
		module: "source",
		category: "Contracts",
		name: "getAnime",
		title: "Load anime details",
		signature: "getAnime(anime: any, ctx: SourceContext): any | Promise<any>",
		permission: "Optional method on the source object",
		summary: "Receives an anime object and returns raw extra details from the source.",
		behavior:
			"The core serializes anime to JSON, prepares ctx, and calls getAnime. The returned value is passed through without normalization: it may be an object, array, string, or null. If getAnime is not defined, the call fails with method_missing. It has no direct HTTP route; the app and plugins reach it through waluna.sources.get_anime and internal flows that need details before episodes or streams. Thrown errors become js_error with the script message.",
		params: [
			p("anime", "any", "Anime object, usually raw from a SearchResult or an object built by the caller.", true),
			p("ctx", "SourceContext", "Execution context prepared by the core.", true),
		],
		returns: [
			r("any", "Raw JSON returned by the script, such as synopsis, genres, or extra IDs.", "return"),
		],
		example: `export default {
  id: "my-source",
  async getAnime(anime, ctx) {
    const id = typeof anime === "string" ? anime : anime.id || anime.url;
    const res = await ctx.http.get("https://api.example.invalid/anime/" + encodeURIComponent(id));
    if (!res.ok) throw new Error("Details failed with HTTP " + res.status);
    return await res.json();
  },
};`,
		usage:
			"Use when search only returns a summary and the app needs synopsis, genres, or seasons. Return null if the ID matches nothing.",
		integration:
			"SourceManager.get_anime in core/src/infra/sources/manager.rs invokes the runtime without normalization. The Lua binding waluna.sources.get_anime in core/src/plugins/lua_runtime/data_api.rs exposes the same path to plugins.",
		notes:
			"For metadata used by the player, getInfo is the method bound to POST /sources/:id/info. getAnime serves plugin flows and direct SourceManager calls.",
	}),
	js({
		slug: "quickjs-contract-get-info",
		kind: "contract",
		module: "source",
		category: "Contracts",
		name: "getInfo",
		title: "Fetch extra content information",
		signature: "getInfo(result: any, ctx: SourceContext): any | Promise<any>",
		permission: "Optional method on the source object",
		summary: "Receives a search result and returns content metadata for the app.",
		behavior:
			"SourceManager serializes result, prepares ctx, and calls getInfo. The script's JSON return value is forwarded as-is. When the method is missing, the runtime returns method_missing. The HTTP route responds with { ok: true, source, data } on success or { ok: false, source, error, code } on failure. Session errors containing AUTH_REQUIRED become auth_required and clear the session; timeout follows manifest timeoutMs.",
		params: [
			p("result", "any", "Anime object or search result to inspect.", true),
			p("ctx", "SourceContext", "Execution context prepared by the core.", true),
		],
		returns: [
			r("any", "Metadata returned by the source without core normalization.", "return"),
		],
		example: `export default {
  id: "my-source",
  async getInfo(result, ctx) {
    const res = await ctx.http.get("https://api.example.invalid/info/" + encodeURIComponent(result.id));
    if (!res.ok) throw new Error("Info failed with HTTP " + res.status);
    const data = await res.json();
    return {
      synopsis: data.synopsis || "",
      genres: data.genres || [],
      totalEpisodes: data.episodes || null,
    };
  },
};`,
		usage:
			"Use to enrich the details page with synopsis, genres, studio, or episode count that do not fit in a search result.",
		integration:
			"Called by SourceManager.get_content_info and the POST /sources/:id/info route in core/src/api/handlers/sources/registry.rs with body { result, context? }. The handler is get_content_source_info.",
		notes:
			"Unlike getAnime, getInfo has its own HTTP route. If the script does not implement getInfo, the route returns ok false with code method_missing.",
	}),
	js({
		slug: "quickjs-contract-get-episodes",
		kind: "contract",
		module: "source",
		category: "Contracts",
		name: "getEpisodes",
		title: "List anime episodes",
		signature: "getEpisodes(anime: any, ctx: SourceContext): EpisodeResult[] | Promise<EpisodeResult[]>",
		permission: "Required method on the source object",
		summary: "Receives an anime object and returns the episodes available on the source.",
		behavior:
			"The core calls getEpisodes with anime and ctx. The return value can be a map from episode number to URL or an array. A map with numeric keys and URL values becomes episodes with id equal to the number, title Episodio N, and raw holding number and url. In arrays or objects with data, episodes, or results, each item must have a number in number, episode_number, episodeNumber, ep_number, or epNumber; items without a number are dropped. id falls back to the number when missing; default title is Episodio N; url, season, poster, and airDate are extracted from equivalent keys; raw stores the original item. The list is sorted in ascending number order. Results are cached per source, anime, and context; on non-auth failures, the core can serve a stale cache entry if one exists. auth_required clears the session and propagates the error.",
		params: [
			p("anime", "any", "Anime object accepted by the source.", true),
			p("ctx", "SourceContext", "Execution context prepared by the core.", true),
		],
		returns: [
			r("array<EpisodeResult>", "Episodes normalized and sorted by number.", "return"),
			r("EpisodeResult", "Fields id, number, title, url, season, poster, airDate, and raw.", "return"),
		],
		example: `export default {
  id: "my-source",
  async getEpisodes(anime, ctx) {
    const id = typeof anime === "string" ? anime : anime.id || anime.url;
    const res = await ctx.http.get("https://api.example.invalid/anime/" + encodeURIComponent(id) + "/episodes");
    if (!res.ok) throw new Error("Episodes failed with HTTP " + res.status);
    const list = await res.json();
    return (list.episodes || []).map((ep) => ({
      id: String(ep.id),
      number: Number(ep.number),
      title: ep.title || "Episode " + ep.number,
      url: ep.url,
      poster: ep.thumbnail,
      raw: ep,
    }));
  },
};`,
		usage:
			"Use to return the ordered list of episodes. Keep everything getStreams needs inside raw, such as internal IDs, page tokens, or player paths.",
		integration:
			"Called by SourceManager.get_episodes in core/src/infra/sources/manager.rs and exposed via POST /sources/:id/episodes with body { anime?, animeTitle?, aliases?, context? }. The HTTP response includes animeTitle, matched, count, episodes, and data. The HTTP endpoint also accepts animeTitle and resolves the best match via internal search.",
		notes:
			"Caching is keyed by source, anime JSON value, and context. Use DELETE /sources/:id/cache to clear cache for a source.",
	}),
	js({
		slug: "quickjs-contract-get-streams",
		kind: "contract",
		module: "source",
		category: "Contracts",
		name: "getStreams",
		title: "Resolve episode streams",
		signature: "getStreams(episode: any, ctx: SourceContext): StreamResult[] | Promise<StreamResult[]>",
		permission: "Required method on the source object",
		summary: "Receives an episode and returns playable URLs with quality, type, and headers.",
		behavior:
			"The core calls getStreams with episode and ctx. The return value can be an object with qualities mapping quality labels to URLs, an array of strings or objects, a single item, or an object with data, episodes, or results. In qualities, each URL becomes a stream with id, quality, and resolution set to the key and an inferred streamType. In items, the URL is read from url, file, src, or magnet; plain strings also become streams without quality. Known non-playable URLs, such as animefire.io/download without a media extension, are filtered out. Stream type is read from streamType, stream_type, or type and otherwise inferred: magnet for magnet:, torrent for .torrent, hls for .m3u8, and direct for everything else. headers become a string map and raw holds the original item. The subtitles field is not copied by the current normalizer. On auth_required, the session is cleared and the error is propagated.",
		params: [
			p("episode", "any", "Episode object, usually raw from getEpisodes.", true),
			p("ctx", "SourceContext", "Execution context prepared by the core.", true),
		],
		returns: [
			r("array<StreamResult>", "Streams normalized for the player and media proxy.", "return"),
			r("StreamResult", "Fields id, url, streamType, quality, resolution, title, headers, subtitles, and raw.", "return"),
		],
		example: `export default {
  id: "my-source",
  async getStreams(episode, ctx) {
    const page = episode.url || episode.id;
    const res = await ctx.http.get(page);
    if (!res.ok) throw new Error("Player failed with HTTP " + res.status);
    const html = res.text;
    const match = html.match(/https:[^"']+\\.m3u8[^"']*/);
    if (!match) return [];
    return [
      {
        id: "auto",
        url: match[0],
        streamType: "hls",
        quality: "Auto",
        headers: { referer: "https://example.invalid/" },
      },
    ];
  },
};`,
		usage:
			"Use to resolve HLS, MP4, torrent, or embed streams for an episode. Supply headers like referer and origin when required by the server, and set the right streamType so the media proxy handles playback properly.",
		integration:
			"Called by SourceManager.get_streams in core/src/infra/sources/manager.rs and exposed via POST /sources/:id/streams with body { episode?, animeTitle?, episodeNumber?, aliases?, audioPreference?, context? }. The route passes streams through proxify_source_streams in core/src/api/handlers/sources/registry/media_proxy.rs when applicable, computes qualities and bestStream, and returns streams and data.",
		notes:
			"The media proxy rewrites HLS playlists and injects private headers. Subtitles returned by the script are not preserved by the current normalizer; handle subtitles in the player or another layer.",
	}),
	js({
		slug: "quickjs-contract-test-auth",
		kind: "contract",
		module: "source",
		category: "Contracts",
		name: "testAuth",
		title: "Validate the saved session",
		signature: "testAuth(ctx: SourceContext): any | Promise<any>",
		permission: "Required method when the manifest declares hasAuth true",
		summary: "Checks whether the active profile session still works for the source.",
		behavior:
			"When hasAuth is false, SourceManager skips the script and returns { ok: true, status: public, message: Source publica nao requer login }. When hasAuth is true, it calls testAuth with ctx and the manifest timeout. Any JSON return counts as a successful run, and the manager records last_successful_request on the session and resets renewFailures. If the script throws an error containing AUTH_REQUIRED, requires login, auth missing, or connect the source, the runtime converts it to auth_required, removes the saved session, and returns an error. Other exceptions become js_error.",
		params: [
			p("ctx", "SourceContext", "Execution context with ctx.auth and ctx.http.", true),
		],
		returns: [
			r("any", "JSON test result, typically { ok: boolean }.", "return"),
		],
		example: `export default {
  id: "my-source",
  async testAuth(ctx) {
    if (!ctx.auth.getSession()) {
      throw new Error("AUTH_REQUIRED: sign in to validate the session");
    }
    const res = await ctx.http.get("https://api.example.invalid/me", { auth: true });
    if (res.status === 401 || res.status === 403) {
      throw new Error("AUTH_REQUIRED: session expired");
    }
    return { ok: res.ok, status: res.status };
  },
};`,
		usage:
			"Call a lightweight protected endpoint to confirm cookies or the Bearer token are still valid. Throw AUTH_REQUIRED whenever the server rejects the session.",
		integration:
			"SourceManager.test_source_auth in core/src/infra/sources/manager.rs calls this method and exposes it via POST /sources/:id/auth/test, returning { ok: true, source, data } or { ok: false, source, error, code }. The check is also used in the desktop source connection flow in core/src/api/handlers/sources/registry.rs.",
		notes:
			"This method is not invoked for sources with hasAuth false. In that case the route directly responds with status public.",
	}),
	js({
		slug: "quickjs-auth-error-contract",
		kind: "convention",
		module: "source",
		category: "Contracts",
		name: "Erro AUTH_REQUIRED",
		title: "Signal required login",
		signature: 'throw new Error("AUTH_REQUIRED: mensagem")',
		permission: "Available in any source method",
		summary: "Converts a script exception into auth_required and triggers the login flow.",
		behavior:
			"The host inspects QuickJS exceptions for messages containing auth_required, requires login, auth missing, or connect the source, case-insensitively. When matched, the error becomes SourceErrorCode.AuthRequired with a localized message indicating which source needs login in the active profile. In search, getEpisodes, getStreams, and testAuth, the manager also removes the saved session for that source to force a fresh login. Errors without these markers become js_error, with the script stack trace appended to the core message.",
		params: [
			p("mensagem", "string", "Error text containing one of the recognized markers.", true),
		],
		returns: [
			r("Error", "Bridge exception mapped to auth_required in the core.", "return"),
		],
		example: `export default {
  id: "my-source",
  async search(query, ctx) {
    const res = await ctx.http.get("https://api.example.invalid/search?q=" + encodeURIComponent(query));
    if (res.status === 401 || res.status === 403) {
      throw new Error("AUTH_REQUIRED: sign in to continue");
    }
    return [];
  },
};`,
		usage:
			"Use on any 401 or 403 response from protected endpoints, in testAuth, and when a required token is missing at the start of a method.",
		integration:
			"map_auth_required_error and map_quickjs_error in core/src/infra/sources/quickjs_runtime.rs perform the translation. HTTP responses include code auth_required, which the desktop app uses to open the source authentication flow.",
		notes:
			"The message does not have to start with AUTH_REQUIRED, but using that prefix makes the intent explicit and avoids false positives.",
	}),
];
