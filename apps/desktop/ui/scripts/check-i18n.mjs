import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOCALES_DIR = path.join(ROOT, "src", "locales");
const REFERENCE_FILE = "pt-BR.json";
const PLACEHOLDER_RE = /\{([a-zA-Z0-9_]+)\}/g;

function extractPlaceholders(str) {
	const set = new Set();
	for (const match of String(str).matchAll(PLACEHOLDER_RE)) {
		set.add(match[1]);
	}
	return set;
}

const files = readdirSync(LOCALES_DIR)
	.filter((f) => f.endsWith(".json"))
	.sort();

if (!files.includes(REFERENCE_FILE)) {
	console.error(`Reference locale ${REFERENCE_FILE} not found in ${LOCALES_DIR}`);
	process.exit(1);
}

const refData = JSON.parse(
	readFileSync(path.join(LOCALES_DIR, REFERENCE_FILE), "utf8"),
);
const refKeys = Object.keys(refData.strings || {});

let hasErrors = false;

console.log(`Waluna i18n check (${refKeys.length} reference keys in ${REFERENCE_FILE}):\n`);
console.log(
	`${"LOCALE".padEnd(10)} ${"FLAG".padEnd(6)} ${"PROGRESS".padEnd(12)} ${"MISSING".padEnd(9)} ${"EXTRA".padEnd(7)} TRANSLATORS`,
);
console.log("-".repeat(78));

for (const file of files) {
	const fullPath = path.join(LOCALES_DIR, file);
	let parsed;
	try {
		parsed = JSON.parse(readFileSync(fullPath, "utf8"));
	} catch (err) {
		console.error(`[ERROR] ${file}: invalid JSON (${err.message})`);
		hasErrors = true;
		continue;
	}

	const meta = parsed._meta;
	const strings = parsed.strings;
	if (!meta || !meta.code || !meta.nativeName || !meta.flagCode || !strings) {
		console.error(
			`[ERROR] ${file}: missing required _meta fields (code, nativeName, flagCode) or strings object`,
		);
		hasErrors = true;
		continue;
	}

	const expectedName = `${meta.code}.json`;
	if (file !== expectedName) {
		console.error(
			`[ERROR] ${file}: filename must match _meta.code (${expectedName})`,
		);
		hasErrors = true;
	}

	const missing = [];
	const extra = [];
	const placeholderMismatches = [];

	for (const key of refKeys) {
		const val = strings[key];
		if (typeof val !== "string" || val.trim().length === 0) {
			missing.push(key);
			continue;
		}
		const refVars = extractPlaceholders(refData.strings[key]);
		const valVars = extractPlaceholders(val);
		for (const v of refVars) {
			if (!valVars.has(v)) {
				placeholderMismatches.push(`${key}: missing placeholder {${v}}`);
			}
		}
	}

	for (const key of Object.keys(strings)) {
		if (!(key in refData.strings)) {
			extra.push(key);
		}
	}

	const translated = refKeys.length - missing.length;
	const pct = Math.round((translated / refKeys.length) * 100);
	const translators = (meta.translators || [])
		.map((t) => (t.github ? `${t.name} (@${t.github})` : t.name))
		.join(", ");

	console.log(
		`${String(meta.code).padEnd(10)} ${String(meta.flagCode).padEnd(6)} ${`${pct}% (${translated}/${refKeys.length})`.padEnd(12)} ${String(missing.length).padEnd(9)} ${String(extra.length).padEnd(7)} ${translators || "-"}`,
	);

	if (placeholderMismatches.length > 0) {
		hasErrors = true;
		for (const m of placeholderMismatches) {
			console.error(`  [ERROR] ${file}: ${m}`);
		}
	}
	if (file === "en-US.json" && missing.length > 0) {
		hasErrors = true;
		console.error(`  [ERROR] ${file} must stay 100% complete. Missing: ${missing.join(", ")}`);
	}
}

if (hasErrors) {
	process.exit(1);
}
console.log("\nAll locale files are valid.");
