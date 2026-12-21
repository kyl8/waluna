export type ApiRuntime = "lua" | "quickjs";

export interface ApiField {
	name: string;
	type: string;
	description: string;
	required?: boolean;
}

export interface ApiEntry {
	slug: string;
	runtime: ApiRuntime;
	kind: string;
	module: string;
	category: string;
	name: string;
	title: string;
	signature: string;
	permission: string;
	summary: string;
	behavior: string;
	params: ApiField[];
	returns: ApiField[];
	example: string;
	usage: string;
	integration: string;
	notes?: string;
	aliases?: string[];
}

export function p(
	name: string,
	type: string,
	description: string,
	required = false,
): ApiField {
	return { name, type, description, required };
}

export function r(
	type: string,
	description: string,
	name = "retorno",
): ApiField {
	return { name, type, description };
}

export function lua(entry: Omit<ApiEntry, "runtime">): ApiEntry {
	return { runtime: "lua", ...entry };
}

export function js(entry: Omit<ApiEntry, "runtime">): ApiEntry {
	return { runtime: "quickjs", ...entry };
}
