import { useProfileCustomizationsEnabled } from "@/hooks/useProfileCustomizations";
import { cn } from "@/lib/utils";
import type { NameStyleConfig } from "@/server/cosmetics";
import type { ProfileCosmetics } from "@/server/profiles";
import { StyledUsername } from "./styled-username";

interface ProfileDisplayNameProps {
	name: string;
	nameStyle?: NameStyleConfig | null;
	interactive?: boolean;
	className?: string;
}

export function ProfileDisplayName({
	name,
	nameStyle,
	interactive = true,
	className,
}: ProfileDisplayNameProps) {
	return (
		<StyledUsername
			name={name}
			style={nameStyle}
			interactive={interactive}
			className={className}
		/>
	);
}

interface ProfileOwnerBadgeProps {
	label: string;
	cosmetics?: ProfileCosmetics | null;
	className?: string;
}

export function ProfileOwnerBadge({
	label,
	cosmetics,
	className,
}: ProfileOwnerBadgeProps) {
	const customizationsEnabled = useProfileCustomizationsEnabled();
	if (!customizationsEnabled) return null;
	const dotColor = cosmetics?.customBadgeColor || "#e4e4e7";
	return (
		<span
			className={cn(
				"inline-flex h-6 items-center gap-1.5 rounded-full bg-white/[0.055] px-2.5 text-[11px] font-medium ring-1 ring-white/[0.08]",
				className,
			)}
		>
			<span
				aria-hidden="true"
				className="size-1.5 shrink-0 rounded-full"
				style={{ backgroundColor: dotColor }}
			/>
			<span className="text-zinc-200">{label}</span>
		</span>
	);
}
