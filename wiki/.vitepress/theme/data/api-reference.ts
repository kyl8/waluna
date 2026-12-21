import type { ApiEntry } from "./api-types";
import { luaAppEntries } from "./api-lua-app";
import { luaRuntimeEntries } from "./api-lua-runtime";
import { quickjsEntries } from "./api-quickjs";

export const apiEntries: ApiEntry[] = [
	...luaRuntimeEntries,
	...luaAppEntries,
	...quickjsEntries,
];

export const apiRuntimeLabels: Record<ApiEntry["runtime"], string> = {
	lua: "Lua 5.4",
	quickjs: "QuickJS",
};
