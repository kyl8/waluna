import { Link } from "@tanstack/react-router";
import { BookMarked } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export function EmptyLibrary({ title, copy }: { title: string; copy: string }) {
	const { t } = useI18n();
	return (
		<div className="library-reveal flex min-h-[280px] flex-col items-center justify-center rounded-xl bg-zinc-900/35 px-6 text-center text-zinc-100">
			<div className="mb-4 flex size-12 items-center justify-center rounded-full bg-zinc-900 text-zinc-400">
				<BookMarked className="library-soft-pulse size-5" />
			</div>
			<h2 className="text-base font-semibold text-zinc-100">{title}</h2>
			<p className="mt-1.5 max-w-md text-xs leading-5 text-zinc-400 sm:text-sm">
				{copy}
			</p>
			<Link
				to="/catalog"
				className="mt-5 inline-flex h-9 transform-gpu items-center justify-center rounded-lg bg-zinc-300 px-4 text-xs font-semibold text-zinc-950 transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-zinc-200 active:scale-[0.98]"
			>
				{t("library.action.exploreCatalog")}
			</Link>
		</div>
	);
}
