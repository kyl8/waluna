import { Link } from "@tanstack/react-router";
import { BookMarked } from "lucide-react";

export function EmptyLibrary({ title, copy }: { title: string; copy: string }) {
	return (
		<div className="library-reveal flex min-h-[300px] flex-col items-center justify-center rounded-xl border border-transparent bg-zinc-950 px-6 text-center text-zinc-100 shadow-2xl">
			<BookMarked className="library-soft-pulse mb-4 size-9 text-zinc-500" />
			<h2 className="text-lg font-semibold text-white">{title}</h2>
			<p className="mt-2 max-w-md text-sm leading-6 text-zinc-400">{copy}</p>
			<Link
				to="/catalog"
				className="mt-5 rounded-md bg-zinc-100 px-4 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200"
			>
				Explorar catálogo
			</Link>
		</div>
	);
}
