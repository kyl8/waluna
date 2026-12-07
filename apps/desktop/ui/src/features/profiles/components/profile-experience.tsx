import type { ProfileExperienceProps } from "../hooks/use-profile-experience";
import { useProfileExperience } from "../hooks/use-profile-experience";
import { ProfileExperienceView } from "./profile-experience-view";

export function ProfileExperience(props: ProfileExperienceProps) {
	const experience = useProfileExperience(props);
	return <ProfileExperienceView {...experience} />;
}
