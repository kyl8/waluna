import type { InfoAnime } from "../types/info.types";
import { formatPersonRole } from "../utils/person-role";
import { AboutAnime } from "./AboutAnime";
import { PeopleRail } from "./PeopleRail";

export function RelationsTab({ anime }: { anime: InfoAnime }) {
	return (
		<div className="animate-in fade-in slide-in-from-bottom-4 space-y-14 pb-16 duration-500">
			<PeopleRail
				items={anime.characters}
				title="Cast"
				limit={15}
				getId={(character, index) => character.id ?? `character-${index}`}
				getImage={(character) => character.image}
				getName={(character) => character.name}
				getSubtitle={(character) => formatPersonRole(character.role)}
			/>
			<PeopleRail
				items={anime.staff}
				title="Creators"
				limit={10}
				getId={(person, index) => `${person.id}-${index}`}
				getImage={(person) => person.image}
				getName={(person) => person.name}
				getSubtitle={(person) => formatPersonRole(person.role)}
			/>
			<AboutAnime anime={anime} />
		</div>
	);
}
