import { useMemo } from "react";
import { cn } from "@/lib/utils";

const JSON_TOKEN_RE =
	/("(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b|[{}\[\]:,])/g;

export function MonokaiJson({ value }: { value: string }) {
	const parts = useMemo(() => {
		const out: Array<{ text: string; cls: string }> = [];
		JSON_TOKEN_RE.lastIndex = 0;
		let cursor = 0;
		let match: RegExpExecArray | null = JSON_TOKEN_RE.exec(value);
		while (match !== null) {
			if (match.index > cursor) {
				out.push({
					text: value.slice(cursor, match.index),
					cls: "text-[#f8f8f2]",
				});
			}
			const text = match[0];
			const after = value.slice(match.index + text.length);
			let cls = "text-[#f8f8f2]";
			if (text.startsWith('"')) {
				cls = /^\s*:/.test(after) ? "text-[#66d9ef]" : "text-[#e6db74]";
			} else if (
				/^-?\d/.test(text) ||
				text === "true" ||
				text === "false" ||
				text === "null"
			) {
				cls = "text-[#ae81ff]";
			} else {
				cls = "text-[#f92672]";
			}
			out.push({ text, cls });
			cursor = match.index + text.length;
			match = JSON_TOKEN_RE.exec(value);
		}
		if (cursor < value.length) {
			out.push({ text: value.slice(cursor), cls: "text-[#f8f8f2]" });
		}
		return out;
	}, [value]);

	return (
		<>
			{parts.map((part, idx) => (
				<span key={idx} className={part.cls}>
					{part.text}
				</span>
			))}
		</>
	);
}

export function tryPrettyJson(input: unknown): string | null {
	if (input === null || input === undefined) return null;
	if (typeof input === "object") {
		try {
			return JSON.stringify(input, null, 2);
		} catch {
			return null;
		}
	}
	if (typeof input === "string") {
		const trimmed = input.trim();
		if (
			(trimmed.startsWith("{") && trimmed.endsWith("}")) ||
			(trimmed.startsWith("[") && trimmed.endsWith("]"))
		) {
			try {
				return JSON.stringify(JSON.parse(trimmed), null, 2);
			} catch {
				return null;
			}
		}
	}
	return null;
}

export function MonokaiJsonInput({
	value,
	onChange,
	placeholder,
	className,
}: {
	value: string;
	onChange: (value: string) => void;
	placeholder?: string;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"player-settings-scrollbar relative h-28 w-full overflow-auto rounded-lg bg-white/[0.03] font-mono text-[11.5px] leading-relaxed focus-within:bg-white/[0.045]",
				className,
			)}
		>
			<pre
				aria-hidden="true"
				className="pointer-events-none min-h-full whitespace-pre-wrap break-words p-3"
			>
				{value ? (
					<MonokaiJson value={`${value}\n`} />
				) : (
					<span className="text-zinc-600">{placeholder}</span>
				)}
			</pre>
			<textarea
				value={value}
				onChange={(e) => onChange(e.target.value)}
				spellCheck={false}
				className="absolute inset-0 h-full w-full resize-none overflow-hidden bg-transparent p-3 font-mono text-[11.5px] leading-relaxed text-transparent caret-zinc-100 outline-none selection:bg-white/15"
			/>
		</div>
	);
}
