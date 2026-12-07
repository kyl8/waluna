import { type ComponentPropsWithoutRef, memo, useMemo, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";

const SAFE_LINK_HREF_RE = /^(?:https?:\/\/|mailto:)/i;
const SAFE_IMAGE_SRC_RE = /^https?:\/\//i;

const SANITIZE_SCHEMA = {
	...defaultSchema,
	tagNames: [...(defaultSchema.tagNames ?? []), "center"],
	attributes: {
		...defaultSchema.attributes,
		"*": [...(defaultSchema.attributes?.["*"] ?? []), "align", "title", "dir"],
		img: ["src", "alt", "title", "width", "height"],
		a: ["href", "title"],
		details: ["open"],
		input: [
			...(defaultSchema.attributes?.input ?? []),
			"type",
			"checked",
			"disabled",
		],
		ol: ["start"],
		td: ["align", "colSpan", "rowSpan"],
		th: ["align", "colSpan", "rowSpan"],
	},
	protocols: {
		href: ["http", "https", "mailto"],
		src: ["http", "https"],
	},
};

const REMARK_PLUGINS = [remarkGfm, remarkBreaks];
const REHYPE_PLUGINS = [rehypeRaw, [rehypeSanitize, SANITIZE_SCHEMA]] as const;

type CustomComponents = Omit<Components, "center"> & {
	center?: (props: ComponentPropsWithoutRef<"div">) => React.ReactNode;
};

function safeTextAlign(
	align?: string,
): "left" | "center" | "right" | "justify" | undefined {
	if (
		align === "left" ||
		align === "center" ||
		align === "right" ||
		align === "justify"
	) {
		return align;
	}
	return undefined;
}

function MarkdownImage({
	src,
	alt,
	title,
	width,
	height,
}: ComponentPropsWithoutRef<"img">) {
	const [failed, setFailed] = useState(false);

	if (!src || !SAFE_IMAGE_SRC_RE.test(src) || failed) {
		return alt ? (
			<span className="inline-block rounded bg-zinc-800/80 px-1.5 py-0.5 text-[11px] text-zinc-400">
				{alt}
			</span>
		) : null;
	}

	return (
		<img
			src={src}
			alt={alt ?? ""}
			title={title}
			width={width}
			height={height}
			loading="lazy"
			decoding="async"
			referrerPolicy="no-referrer"
			onError={() => setFailed(true)}
			className="my-1.5 inline-block max-h-[26rem] max-w-full rounded-lg align-middle object-contain"
		/>
	);
}

const MARKDOWN_COMPONENTS: CustomComponents = {
	h1: ({ children }) => (
		<h3 className="mb-2.5 mt-6 border-b border-zinc-800/70 pb-2 text-base font-semibold tracking-tight text-zinc-100 first:mt-0">
			{children}
		</h3>
	),
	h2: ({ children }) => (
		<h3 className="mb-2 mt-5 text-[15px] font-semibold tracking-tight text-zinc-100 first:mt-0">
			{children}
		</h3>
	),
	h3: ({ children }) => (
		<h4 className="mb-2 mt-4 text-[13px] font-semibold text-zinc-100 first:mt-0">
			{children}
		</h4>
	),
	h4: ({ children }) => (
		<h4 className="mb-1.5 mt-4 text-xs font-semibold uppercase tracking-wider text-zinc-300 first:mt-0">
			{children}
		</h4>
	),
	h5: ({ children }) => (
		<h5 className="mb-1.5 mt-3 text-xs font-semibold text-zinc-300 first:mt-0">
			{children}
		</h5>
	),
	h6: ({ children }) => (
		<h6 className="mb-1.5 mt-3 text-xs font-medium text-zinc-400 first:mt-0">
			{children}
		</h6>
	),
	p: ({ children }) => (
		<p className="mb-3 break-words leading-6 text-zinc-300 last:mb-0">
			{children}
		</p>
	),
	strong: ({ children }) => (
		<strong className="font-semibold text-zinc-100">{children}</strong>
	),
	em: ({ children }) => <em className="italic text-zinc-200">{children}</em>,
	del: ({ children }) => (
		<del className="text-zinc-500 line-through">{children}</del>
	),
	a: ({ href, title, children }) => {
		if (!href || !SAFE_LINK_HREF_RE.test(href)) {
			return <span>{children}</span>;
		}
		return (
			<a
				href={href}
				title={title}
				target="_blank"
				rel="noopener noreferrer"
				className="break-words font-medium text-zinc-100 underline decoration-zinc-500/80 underline-offset-[3px] transition-colors hover:text-white hover:decoration-zinc-200"
			>
				{children}
			</a>
		);
	},
	img: MarkdownImage,
	ul: ({ children }) => (
		<ul className="mb-3 list-disc space-y-1.5 pl-5 leading-6 text-zinc-300 marker:text-zinc-500 last:mb-0 [&_ol]:mb-0 [&_ol]:mt-1.5 [&_ul]:mb-0 [&_ul]:mt-1.5">
			{children}
		</ul>
	),
	ol: ({ children, start }) => (
		<ol
			start={start}
			className="mb-3 list-decimal space-y-1.5 pl-5 leading-6 text-zinc-300 marker:text-zinc-500 last:mb-0 [&_ol]:mb-0 [&_ol]:mt-1.5 [&_ul]:mb-0 [&_ul]:mt-1.5"
		>
			{children}
		</ol>
	),
	li: ({ children }) => <li className="break-words">{children}</li>,
	input: ({ type, checked }) => {
		if (type !== "checkbox") return null;
		return (
			<input
				type="checkbox"
				checked={Boolean(checked)}
				readOnly
				disabled
				className="mr-2 size-3.5 rounded border-zinc-700 bg-zinc-900 align-middle accent-zinc-100"
			/>
		);
	},
	blockquote: ({ children }) => (
		<blockquote className="my-3.5 border-l border-zinc-700 pl-3.5 text-zinc-400 first:mt-0 last:mb-0 [&>p]:text-zinc-400">
			{children}
		</blockquote>
	),
	hr: () => <hr className="my-5 border-zinc-800/80" />,
	pre: ({ children }) => (
		<pre className="episode-source-scrollbar my-3.5 overflow-x-auto rounded-lg border border-zinc-800/80 bg-zinc-950 p-3.5 font-mono text-[11px] leading-5 text-zinc-300 first:mt-0 last:mb-0 [&>code]:bg-transparent [&>code]:p-0 [&>code]:text-inherit">
			{children}
		</pre>
	),
	code: ({ children }) => (
		<code className="rounded bg-zinc-800/90 px-1.5 py-0.5 font-mono text-[11px] text-zinc-200">
			{children}
		</code>
	),
	table: ({ children }) => (
		<div className="episode-source-scrollbar my-3.5 overflow-x-auto rounded-lg border border-zinc-800/80 bg-zinc-950/70 first:mt-0 last:mb-0">
			<table className="w-full border-collapse text-left text-xs tabular-nums">
				{children}
			</table>
		</div>
	),
	thead: ({ children }) => (
		<thead className="bg-zinc-900/80 text-[11px] font-semibold text-zinc-200">
			{children}
		</thead>
	),
	tbody: ({ children }) => (
		<tbody className="divide-y divide-zinc-800/60">{children}</tbody>
	),
	tr: ({ children }) => (
		<tr className="transition-colors hover:bg-zinc-900/40">{children}</tr>
	),
	th: ({ children, align }) => {
		const textAlign = safeTextAlign(align);
		return (
			<th
				style={textAlign ? { textAlign } : undefined}
				className="whitespace-nowrap px-3 py-2 font-semibold text-zinc-200"
			>
				{children}
			</th>
		);
	},
	td: ({ children, align }) => {
		const textAlign = safeTextAlign(align);
		return (
			<td
				style={textAlign ? { textAlign } : undefined}
				className="px-3 py-2 align-top text-zinc-300"
			>
				{children}
			</td>
		);
	},
	details: ({ children, open }) => (
		<details
			open={open}
			className="my-3.5 rounded-lg border border-zinc-800/80 bg-zinc-950/70 px-3.5 py-2.5 text-zinc-300 first:mt-0 last:mb-0 [&[open]>summary]:mb-2.5 [&[open]>summary]:border-b [&[open]>summary]:border-zinc-800/70 [&[open]>summary]:pb-2"
		>
			{children}
		</details>
	),
	summary: ({ children }) => (
		<summary className="cursor-pointer select-none text-xs font-semibold text-zinc-200 transition-colors hover:text-white">
			{children}
		</summary>
	),
	kbd: ({ children }) => (
		<kbd className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[11px] text-zinc-200">
			{children}
		</kbd>
	),
	center: ({ children }) => (
		<div className="my-3 text-center first:mt-0 last:mb-0">{children}</div>
	),
};

function normalizeReadme(markdown: string): string {
	return markdown.replace(/\r\n?/g, "\n").trim();
}

const ReleaseMarkdown = memo(function ReleaseMarkdown({
	children,
}: {
	children: string;
}) {
	const normalized = useMemo(() => normalizeReadme(children), [children]);

	if (!normalized) return null;

	return (
		<div className="release-markdown rounded-xl border border-zinc-800/60 bg-zinc-900/50 px-4 py-4 text-[13px] leading-6 text-zinc-300 sm:px-5">
			<ReactMarkdown
				remarkPlugins={REMARK_PLUGINS}
				rehypePlugins={REHYPE_PLUGINS as never}
				components={MARKDOWN_COMPONENTS as Components}
			>
				{normalized}
			</ReactMarkdown>
		</div>
	);
});

export default ReleaseMarkdown;
