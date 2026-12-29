import { getUiLocale, t, type TranslationKey, type UiLocale } from "@/lib/i18n";

export const DEFAULT_UI_FONT_ID = "poppins";
export const CUSTOM_FONTS_META_STORAGE_KEY = "waluna-custom-fonts-meta-v1";
export const CUSTOM_FONTS_CHANGED_EVENT = "waluna-custom-fonts-changed";

const CUSTOM_FONTS_DB_NAME = "waluna-custom-fonts-v1";
const CUSTOM_FONTS_STORE_NAME = "fonts";
const MAX_CUSTOM_FONT_BYTES = 12 * 1024 * 1024; // 12 MB
const ALLOWED_FONT_EXTENSIONS = new Set(["ttf", "otf", "woff", "woff2"]);

export type BuiltinUiFontId =
	| "poppins"
	| "inter"
	| "jakarta"
	| "nunito"
	| "outfit"
	| "system";

export interface BuiltinUiFont {
	id: BuiltinUiFontId;
	name: string;
	nameKey?: TranslationKey;
	tagline: string;
	taglineKey: TranslationKey;
	stack: string;
	isDefault?: boolean;
}

export interface InstalledCustomFont {
	id: string;
	name: string;
	familyName: string;
	fileName: string;
	sizeBytes: number;
	installedAt: number;
}

interface StoredCustomFontRecord extends InstalledCustomFont {
	buffer: ArrayBuffer;
}

export const BUILTIN_UI_FONTS: readonly BuiltinUiFont[] = [
	{
		id: "poppins",
		name: "Poppins",
		tagline: "Geométrica arredondada",
		taglineKey: "settingsFonts.tagline.poppins",
		stack: '"Poppins", "Segoe UI", system-ui, -apple-system, sans-serif',
		isDefault: true,
	},
	{
		id: "inter",
		name: "Inter",
		tagline: "Limpa e neutra",
		taglineKey: "settingsFonts.tagline.inter",
		stack: '"Inter", "Segoe UI", system-ui, -apple-system, sans-serif',
	},
	{
		id: "jakarta",
		name: "Plus Jakarta Sans",
		tagline: "Moderna e suave",
		taglineKey: "settingsFonts.tagline.jakarta",
		stack:
			'"Plus Jakarta Sans", "Segoe UI", system-ui, -apple-system, sans-serif',
	},
	{
		id: "nunito",
		name: "Nunito",
		tagline: "Bem arredondada",
		taglineKey: "settingsFonts.tagline.nunito",
		stack: '"Nunito", "Segoe UI", system-ui, -apple-system, sans-serif',
	},
	{
		id: "outfit",
		name: "Outfit",
		tagline: "Minimalista contemporânea",
		taglineKey: "settingsFonts.tagline.outfit",
		stack: '"Outfit", "Segoe UI", system-ui, -apple-system, sans-serif',
	},
	{
		id: "system",
		name: "Sistema",
		nameKey: "settingsFonts.systemName",
		tagline: "Fonte nativa do sistema",
		taglineKey: "settingsFonts.tagline.system",
		stack: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
	},
] as const;

const BUILTIN_FONT_MAP = new Map<string, BuiltinUiFont>(
	BUILTIN_UI_FONTS.map((font) => [font.id, font]),
);

const registeredFaces = new Map<string, FontFace>();
const memoryFallbackStore = new Map<string, StoredCustomFontRecord>();

export function isBuiltinUiFontId(value: string): value is BuiltinUiFontId {
	return BUILTIN_FONT_MAP.has(value);
}

export function isCustomUiFontId(value: string): boolean {
	return value.startsWith("custom:") && value.length > "custom:".length;
}

export function makeCustomUiFontId(id: string): string {
	return `custom:${id}`;
}

export function extractCustomFontRecordId(fontId: string): string | null {
	if (!isCustomUiFontId(fontId)) return null;
	return fontId.slice("custom:".length);
}

export function normalizeUiFontId(raw: unknown): string {
	if (typeof raw !== "string") return DEFAULT_UI_FONT_ID;
	const trimmed = raw.trim().slice(0, 80);
	if (!trimmed) return DEFAULT_UI_FONT_ID;
	if (isBuiltinUiFontId(trimmed)) return trimmed;
	if (isCustomUiFontId(trimmed)) return trimmed;
	return DEFAULT_UI_FONT_ID;
}

export function readCustomFontsMetaSync(): InstalledCustomFont[] {
	if (typeof window === "undefined") return [];
	try {
		const raw = window.localStorage.getItem(CUSTOM_FONTS_META_STORAGE_KEY);
		if (!raw) return [];
		const parsed = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];
		return parsed.filter(
			(item): item is InstalledCustomFont =>
				Boolean(
					item &&
						typeof item === "object" &&
						typeof item.id === "string" &&
						typeof item.name === "string" &&
						typeof item.familyName === "string",
				),
		);
	} catch {
		return [];
	}
}

function writeCustomFontsMetaSync(fonts: InstalledCustomFont[]) {
	if (typeof window === "undefined") return;
	try {
		window.localStorage.setItem(
			CUSTOM_FONTS_META_STORAGE_KEY,
			JSON.stringify(fonts),
		);
	} catch {
		// Ignore localStorage quota/private-mode errors
	}
}

export function getCustomFontStack(familyName: string): string {
	const safe = familyName.replace(/["\\]/g, "");
	return `"${safe}", "Poppins", "Segoe UI", system-ui, -apple-system, sans-serif`;
}

export function resolveUiFontStack(fontId?: string | null): string {
	const normalized = normalizeUiFontId(fontId);
	const builtin = BUILTIN_FONT_MAP.get(normalized);
	if (builtin) return builtin.stack;

	const customRecordId = extractCustomFontRecordId(normalized);
	if (customRecordId) {
		const meta = readCustomFontsMetaSync().find(
			(item) => item.id === customRecordId,
		);
		if (meta) {
			return getCustomFontStack(meta.familyName);
		}
	}

	return BUILTIN_FONT_MAP.get(DEFAULT_UI_FONT_ID)!.stack;
}

export function resolveUiFontLabel(
	fontId?: string | null,
	locale: UiLocale = getUiLocale(),
): string {
	const normalized = normalizeUiFontId(fontId);
	const builtin = BUILTIN_FONT_MAP.get(normalized);
	if (builtin) {
		return builtin.nameKey ? t(builtin.nameKey, undefined, locale) : builtin.name;
	}
	const customRecordId = extractCustomFontRecordId(normalized);
	if (customRecordId) {
		const meta = readCustomFontsMetaSync().find(
			(item) => item.id === customRecordId,
		);
		if (meta) return meta.name;
	}
	return "Poppins";
}

export function deriveFontDisplayName(fileName: string): string {
	const withoutExt = fileName.replace(/\.[^.]+$/, "");
	const cleaned = withoutExt
		.replace(/[_-]+/g, " ")
		.replace(/([a-z])([A-Z])/g, "$1 $2")
		.replace(/\s+/g, " ")
		.trim();
	if (!cleaned) return t("settingsFonts.customFallbackName");
	return cleaned
		.split(" ")
		.map((part) =>
			part.length > 0 ? part[0].toUpperCase() + part.slice(1) : part,
		)
		.join(" ")
		.slice(0, 48);
}

function readFileBuffer(file: File): Promise<ArrayBuffer> {
	if (typeof file.arrayBuffer === "function") return file.arrayBuffer();
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result as ArrayBuffer);
		reader.onerror = () => reject(reader.error);
		reader.readAsArrayBuffer(file);
	});
}

function getFileExtension(fileName: string): string {
	const idx = fileName.lastIndexOf(".");
	if (idx < 0) return "";
	return fileName.slice(idx + 1).toLowerCase();
}

function hasIndexedDb(): boolean {
	return (
		typeof window !== "undefined" &&
		typeof window.indexedDB !== "undefined" &&
		window.indexedDB !== null
	);
}

function openFontsDb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = window.indexedDB.open(CUSTOM_FONTS_DB_NAME, 1);
		req.onupgradeneeded = () => {
			const db = req.result;
			if (!db.objectStoreNames.contains(CUSTOM_FONTS_STORE_NAME)) {
				db.createObjectStore(CUSTOM_FONTS_STORE_NAME, { keyPath: "id" });
			}
		};
		req.onsuccess = () => resolve(req.result);
		req.onerror = () =>
			reject(req.error ?? new Error(t("settingsFonts.errorOpenDb")));
	});
}

async function readAllStoredRecords(): Promise<StoredCustomFontRecord[]> {
	if (!hasIndexedDb()) {
		return [...memoryFallbackStore.values()];
	}
	const db = await openFontsDb();
	return new Promise((resolve, reject) => {
		const tx = db.transaction(CUSTOM_FONTS_STORE_NAME, "readonly");
		const store = tx.objectStore(CUSTOM_FONTS_STORE_NAME);
		const req = store.getAll();
		req.onsuccess = () => {
			db.close();
			resolve((req.result as StoredCustomFontRecord[]) ?? []);
		};
		req.onerror = () => {
			db.close();
			reject(req.error ?? new Error(t("settingsFonts.errorReadFonts")));
		};
	});
}

async function putStoredRecord(record: StoredCustomFontRecord): Promise<void> {
	if (!hasIndexedDb()) {
		memoryFallbackStore.set(record.id, record);
		return;
	}
	const db = await openFontsDb();
	return new Promise((resolve, reject) => {
		const tx = db.transaction(CUSTOM_FONTS_STORE_NAME, "readwrite");
		const store = tx.objectStore(CUSTOM_FONTS_STORE_NAME);
		store.put(record);
		tx.oncomplete = () => {
			db.close();
			resolve();
		};
		tx.onerror = () => {
			db.close();
			reject(tx.error ?? new Error(t("settingsFonts.errorSaveFont")));
		};
	});
}

async function deleteStoredRecord(id: string): Promise<void> {
	if (!hasIndexedDb()) {
		memoryFallbackStore.delete(id);
		return;
	}
	const db = await openFontsDb();
	return new Promise((resolve, reject) => {
		const tx = db.transaction(CUSTOM_FONTS_STORE_NAME, "readwrite");
		const store = tx.objectStore(CUSTOM_FONTS_STORE_NAME);
		store.delete(id);
		tx.oncomplete = () => {
			db.close();
			resolve();
		};
		tx.onerror = () => {
			db.close();
			reject(tx.error ?? new Error(t("settingsFonts.errorRemoveFont")));
		};
	});
}

function stripBuffer(record: StoredCustomFontRecord): InstalledCustomFont {
	return {
		id: record.id,
		name: record.name,
		familyName: record.familyName,
		fileName: record.fileName,
		sizeBytes: record.sizeBytes,
		installedAt: record.installedAt,
	};
}

async function registerFontFaceFromBuffer(
	familyName: string,
	buffer: ArrayBuffer,
): Promise<void> {
	if (registeredFaces.has(familyName)) return;
	if (typeof FontFace === "undefined" || typeof document === "undefined") {
		return;
	}
	const face = new FontFace(familyName, buffer.slice(0), {
		style: "normal",
		weight: "100 900",
		display: "swap",
	});
	const loaded = await face.load();
	document.fonts?.add(loaded);
	registeredFaces.set(familyName, loaded);
}

function notifyCustomFontsChanged(fonts: InstalledCustomFont[]) {
	writeCustomFontsMetaSync(fonts);
	if (typeof window !== "undefined") {
		window.dispatchEvent(
			new CustomEvent(CUSTOM_FONTS_CHANGED_EVENT, { detail: fonts }),
		);
	}
}

export async function hydrateCustomFonts(): Promise<InstalledCustomFont[]> {
	try {
		const records = await readAllStoredRecords();
		records.sort((a, b) => b.installedAt - a.installedAt);
		await Promise.allSettled(
			records.map((record) =>
				registerFontFaceFromBuffer(record.familyName, record.buffer),
			),
		);
		const metas = records.map(stripBuffer);
		writeCustomFontsMetaSync(metas);
		return metas;
	} catch {
		return readCustomFontsMetaSync();
	}
}

export async function listInstalledCustomFonts(): Promise<
	InstalledCustomFont[]
> {
	return hydrateCustomFonts();
}

export async function installCustomFontFile(
	file: File,
	customName?: string,
): Promise<InstalledCustomFont> {
	const ext = getFileExtension(file.name);
	if (!ALLOWED_FONT_EXTENSIONS.has(ext)) {
		throw new Error(t("settingsFonts.errorUnsupportedFormat"));
	}
	if (file.size <= 0) {
		throw new Error(t("settingsFonts.errorEmptyFile"));
	}
	if (file.size > MAX_CUSTOM_FONT_BYTES) {
		throw new Error(t("settingsFonts.errorFileTooLarge"));
	}

	const buffer = await readFileBuffer(file);
	const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
	const name =
		(customName ?? "").trim().slice(0, 48) || deriveFontDisplayName(file.name);
	const safeSlug = id.replace(/[^a-z0-9]/gi, "");
	const familyName = `WalunaUserFont_${safeSlug}`;

	try {
		await registerFontFaceFromBuffer(familyName, buffer);
	} catch {
		throw new Error(t("settingsFonts.errorLoadInvalid"));
	}

	const record: StoredCustomFontRecord = {
		id,
		name,
		familyName,
		fileName: file.name,
		sizeBytes: file.size,
		installedAt: Date.now(),
		buffer,
	};

	await putStoredRecord(record);
	const all = (await readAllStoredRecords())
		.sort((a, b) => b.installedAt - a.installedAt)
		.map(stripBuffer);
	notifyCustomFontsChanged(all);
	return stripBuffer(record);
}

export async function removeInstalledCustomFont(id: string): Promise<void> {
	const existing = readCustomFontsMetaSync().find((item) => item.id === id);
	if (existing) {
		const face = registeredFaces.get(existing.familyName);
		if (face && typeof document !== "undefined") {
			document.fonts?.delete(face);
		}
		registeredFaces.delete(existing.familyName);
	}
	await deleteStoredRecord(id);
	const remaining = (await readAllStoredRecords())
		.sort((a, b) => b.installedAt - a.installedAt)
		.map(stripBuffer);
	notifyCustomFontsChanged(remaining);
}

export function resetCustomFontsForTests() {
	memoryFallbackStore.clear();
	registeredFaces.clear();
	if (typeof window !== "undefined") {
		window.localStorage.removeItem(CUSTOM_FONTS_META_STORAGE_KEY);
	}
}
