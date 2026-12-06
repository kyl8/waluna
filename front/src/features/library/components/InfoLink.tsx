import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { LibraryAnime } from "@/server/library";

interface InfoLinkProps {
	item: LibraryAnime;
	children: ReactNode;
	className?: string;
}

export function InfoLink({ item, children, className }: InfoLinkProps) {
	return (
		<Link
			to="/info/$id"
			params={{ id: String(item.anilistId) }}
			className={className}
		>
			{children}
		</Link>
	);
}
