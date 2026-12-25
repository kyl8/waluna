import { Link } from "@tanstack/react-router";
import { OptimizedImage } from "@/components/ui/optimized-image";
import type { UnifiedRelation } from "@/server/anime-adapter";
import { HorizontalRail } from "./HorizontalRail";

const RELATION_LABELS_PT: Record<string, string> = {
	SEQUEL: "Sequência",
	PREQUEL: "Anterior",
	SIDE_STORY: "História paralela",
	SUMMARY: "Resumo",
	ALTERNATIVE: "Alternativo",
	SPIN_OFF: "Spin-off",
	PARENT: "História principal",
	ADAPTATION: "Adaptação",
	SOURCE: "Obra original",
	CHARACTER: "Personagens",
	COMPILATION: "Compilação",
	CONTAINS: "Contém",
	OTHER: "Relacionado",
};

export function formatRelationType(relationType?: string): string {
	if (!relationType) return "Relacionado";
	const normalized = relationType.trim().toUpperCase();
	return RELATION_LABELS_PT[normalized] ?? "Relacionado";
}

export function RelationsRail({
	relations,
}: {
	relations?: UnifiedRelation[];
}) {
	const visibleRelations = (relations ?? []).filter(
		(relation) => relation.format?.trim().toUpperCase() !== "MUSIC",
	);
	if (visibleRelations.length === 0) return null;

	return (
		<section className="space-y-6" aria-labelledby="relations-heading">
			<h4
				id="relations-heading"
				className="text-center text-xl font-semibold text-foreground"
			>
				Relacionados
			</h4>
			<HorizontalRail
				ariaLabel="Relacionados"
				maxVisibleItems={6}
				className="pb-5 pt-2"
				contentClassName="gap-4 sm:gap-5"
			>
				{visibleRelations.map((relation) => {
					const badge = formatRelationType(relation.relationType);
					return (
						<article
							key={`${relation.relationType}-${relation.id}`}
							className="group w-[116px] flex-none snap-start text-center sm:w-[130px]"
						>
							<Link
								to="/info/$id"
								params={{ id: String(relation.id) }}
								title={`${relation.title} · ${badge}`}
								className="flex flex-col items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-white/60"
							>
								<div className="relative isolate aspect-[2/3] w-full overflow-hidden rounded-xl bg-zinc-900/90 shadow-md [clip-path:inset(0_round_12px)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform transform-gpu group-hover:-translate-y-1">
									<OptimizedImage
										src={relation.poster}
										alt={relation.title}
										variant="poster"
										className="absolute inset-0 size-full"
										imgClassName="object-cover opacity-90 transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform transform-gpu group-hover:scale-[1.04] group-hover:opacity-100"
									/>
									<div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-2.5 pb-2.5 pt-10 opacity-0 transition-opacity duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:opacity-100 group-focus-within:opacity-100">
										<h5 className="line-clamp-3 translate-y-1.5 text-center text-[11.5px] font-medium leading-4 text-zinc-100 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] transform-gpu group-hover:translate-y-0 group-focus-within:translate-y-0">
											{relation.title}
										</h5>
									</div>
									<div
										aria-hidden="true"
										className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-inset ring-white/[0.06] transition-colors duration-200 group-hover:ring-white/[0.16]"
									/>
								</div>
								<span className="mt-2.5 block w-full truncate px-0.5 text-center text-xs font-medium text-zinc-400 transition-colors duration-200 group-hover:text-zinc-100">
									{badge}
								</span>
							</Link>
						</article>
					);
				})}
			</HorizontalRail>
		</section>
	);
}
