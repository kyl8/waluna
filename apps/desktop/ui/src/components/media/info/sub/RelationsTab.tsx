import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import type { InfoAnime } from "../types/info.types";
import { formatPersonRole } from "../utils/person-role";
import { AboutAnime } from "./AboutAnime";
import {
	CharacterModal,
	type SelectedCharacterSeed,
} from "./CharacterModal";
import { PeopleRail } from "./PeopleRail";
import { RelationsRail } from "./RelationsRail";
import { type SelectedStaffSeed, StaffModal } from "./StaffModal";
import { type SelectedStudioSeed, StudioModal } from "./StudioModal";

export function RelationsTab({ anime }: { anime: InfoAnime }) {
	const { t, locale } = useI18n();
	const [selectedCharacter, setSelectedCharacter] =
		useState<SelectedCharacterSeed | null>(null);
	const [selectedStaff, setSelectedStaff] = useState<SelectedStaffSeed | null>(
		null,
	);
	const [selectedStudio, setSelectedStudio] =
		useState<SelectedStudioSeed | null>(null);
	const [studioReturn, setStudioReturn] = useState<
		| { type: "staff"; seed: SelectedStaffSeed }
		| { type: "character"; seed: SelectedCharacterSeed }
		| null
	>(null);
	const [staffReturnCharacter, setStaffReturnCharacter] =
		useState<SelectedCharacterSeed | null>(null);

	const animeId = anime.ids?.anilist || Number(anime.id) || undefined;

	return (
		<div className="animate-in fade-in slide-in-from-bottom-4 space-y-14 pb-16 duration-500">
			<PeopleRail
				items={anime.characters}
				title={t("info.cast")}
				limit={15}
				getId={(character, index) => character.id ?? `character-${index}`}
				getImage={(character) => character.image}
				getName={(character) => character.name}
				getSubtitle={(character) => formatPersonRole(character.role, locale)}
				onItemClick={(character) => {
					if (!character.id) return;
					setSelectedStaff(null);
					setSelectedStudio(null);
					setStudioReturn(null);
					setStaffReturnCharacter(null);
					setSelectedCharacter({
						id: character.id,
						name: character.name,
						nativeName: character.nativeName,
						image: character.image,
						role: character.role,
					});
				}}
			/>
			<PeopleRail
				items={anime.staff}
				title={t("info.creators")}
				limit={10}
				getId={(person, index) => `${person.id}-${index}`}
				getImage={(person) => person.image}
				getName={(person) => person.name}
				getSubtitle={(person) => formatPersonRole(person.role, locale)}
				onItemClick={(person) => {
					if (!person.id) return;
					setSelectedCharacter(null);
					setSelectedStudio(null);
					setStudioReturn(null);
					setStaffReturnCharacter(null);
					setSelectedStaff({
						id: person.id,
						name: person.name,
						nativeName: person.nativeName,
						image: person.image,
						role: person.role,
					});
				}}
			/>
			<RelationsRail relations={anime.relations} />
			<AboutAnime
				anime={anime}
				onSelectStudio={(seed) => {
					setSelectedCharacter(null);
					setSelectedStaff(null);
					setStudioReturn(null);
					setStaffReturnCharacter(null);
					setSelectedStudio(seed);
				}}
			/>

			<CharacterModal
				animeId={animeId}
				cast={anime.characters}
				character={selectedCharacter}
				onSelectStaff={(seed) => {
					setStaffReturnCharacter(selectedCharacter);
					setSelectedCharacter(null);
					setSelectedStudio(null);
					setStudioReturn(null);
					setSelectedStaff(seed);
				}}
				onSelectStudio={(seed) => {
					if (selectedCharacter) {
						setStudioReturn({ type: "character", seed: selectedCharacter });
					}
					setSelectedCharacter(null);
					setSelectedStudio(seed);
				}}
				onClose={() => {
					setSelectedCharacter(null);
					setStaffReturnCharacter(null);
				}}
			/>
			<StaffModal
				staff={selectedStaff}
				knownStaff={anime.staff}
				knownCharacters={anime.characters}
				knownRelations={anime.relations}
				onSelectCharacter={(seed) => {
					setSelectedStaff(null);
					setSelectedStudio(null);
					setStudioReturn(null);
					setStaffReturnCharacter(null);
					setSelectedCharacter(seed);
				}}
				onSelectStudio={(seed) => {
					if (selectedStaff) {
						setStudioReturn({ type: "staff", seed: selectedStaff });
					}
					setSelectedStaff(null);
					setSelectedStudio(seed);
				}}
				onBack={
					staffReturnCharacter
						? () => {
								const prev = staffReturnCharacter;
								setSelectedStaff(null);
								setStaffReturnCharacter(null);
								setSelectedCharacter(prev);
							}
						: undefined
				}
				onClose={() => {
					setSelectedStaff(null);
					setStaffReturnCharacter(null);
				}}
			/>
			<StudioModal
				studio={selectedStudio}
				onBack={
					studioReturn
						? () => {
								const prev = studioReturn;
								setSelectedStudio(null);
								setStudioReturn(null);
								if (prev.type === "staff") {
									setSelectedStaff(prev.seed);
								} else {
									setSelectedCharacter(prev.seed);
								}
							}
						: undefined
				}
				onClose={() => {
					setSelectedStudio(null);
					setStudioReturn(null);
				}}
			/>
		</div>
	);
}
