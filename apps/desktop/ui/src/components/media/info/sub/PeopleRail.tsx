import { HorizontalRail } from "./HorizontalRail";
import { PersonCard } from "./PersonCard";

interface PeopleRailProps<T> {
	items: T[];
	title: string;
	limit: number;
	getId: (item: T, index: number) => string | number;
	getImage: (item: T) => string | undefined;
	getName: (item: T) => string;
	getSubtitle: (item: T) => string;
	onItemClick?: (item: T) => void;
}

export function PeopleRail<T>({
	items,
	title,
	limit,
	getId,
	getImage,
	getName,
	getSubtitle,
	onItemClick,
}: PeopleRailProps<T>) {
	if (items.length === 0) return null;

	return (
		<section className="space-y-6" aria-labelledby={`${title}-heading`}>
			<h4
				id={`${title}-heading`}
				className="text-center text-xl font-semibold text-foreground"
			>
				{title}
			</h4>
			<HorizontalRail
				ariaLabel={title}
				maxVisibleItems={5}
				className="pb-5 pt-1"
				contentClassName="gap-6 md:gap-8"
			>
				{items.slice(0, limit).map((item, index) => (
					<PersonCard
						key={getId(item, index)}
						id={getId(item, index)}
						image={getImage(item)}
						name={getName(item)}
						subtitle={getSubtitle(item)}
						onClick={onItemClick ? () => onItemClick(item) : undefined}
					/>
				))}
			</HorizontalRail>
		</section>
	);
}
