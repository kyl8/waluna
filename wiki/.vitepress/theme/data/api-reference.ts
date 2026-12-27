import type { ApiEntry } from "./api-types";
import { luaAppEntries } from "./api-lua-app";
import { luaAppEntriesEn } from "./api-lua-app.en";
import { luaRuntimeEntries } from "./api-lua-runtime";
import { luaRuntimeEntriesEn } from "./api-lua-runtime.en";
import { quickjsEntries } from "./api-quickjs";
import { quickjsEntriesEn } from "./api-quickjs.en";

export const apiEntries: ApiEntry[] = [
	...luaRuntimeEntries,
	...luaAppEntries,
	...quickjsEntries,
];

export const apiEntriesEn: ApiEntry[] = [
	...luaRuntimeEntriesEn,
	...luaAppEntriesEn,
	...quickjsEntriesEn,
];

export const apiRuntimeLabels: Record<ApiEntry["runtime"], string> = {
	lua: "Lua 5.4",
	quickjs: "QuickJS",
};
