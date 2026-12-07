import {
	Check,
	ChevronLeft,
	ChevronRight,
	Edit3,
	Link2,
	Loader2,
	Plus,
	Search,
	Shield,
	X,
} from "lucide-react";
import {
	type CSSProperties,
	memo,
	type RefObject,
	useCallback,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useProfileAvatars } from "@/hooks/useProfiles";
import { cn } from "@/lib/utils";
import type { UserProfile } from "@/server/profiles";
import type {
	AvatarPickerSelection,
	ProfileExperienceViewModel,
} from "../hooks/use-profile-experience";
import { ProfileAvatarView } from "./profile-avatar-view";
import { ProfileSourceAuthSummary } from "./profile-source-auth-summary";

const PROFILE_SKELETONS = [
	"profile-skeleton-1",
	"profile-skeleton-2",
	"profile-skeleton-3",
];

export function ProfileExperienceView(props: ProfileExperienceViewModel) {
	const {
		isStartup,
		isFirstEntry,
		profiles,
		activeProfile,
		activeProfileId,
		isLoading,
		editingId,
		editingProfile,
		draftName,
		draftAvatar,
		draftAccent,
		customAvatarUrl,
		sourcePanelOpen,
		avatarPickerSelection,
		activatingProfileId,
		savingProfile,
		deletingProfile,
		beginCreate,
		beginEdit,
		enterProfile,
		removeProfile,
		openAvatarPicker,
		selectAvatarPicker,
		cancelAvatarPicker,
		applyAvatarPicker,
		applyCustomAvatar,
		saveDraft,
		cancelEditing,
		openSourcePanel,
		closeSourcePanel,
		setDraftName,
		setCustomAvatarUrl,
	} = props;

	return (
		<div className="profile-screen-enter flex min-h-dvh items-center justify-center overflow-y-auto bg-[oklch(0.105_0.008_270)] px-4 py-[calc(2rem+env(safe-area-inset-top))] pb-[calc(2rem+env(safe-area-inset-bottom))] text-zinc-100 sm:px-6 sm:py-12">
			{activatingProfileId && (
				<div className="profile-selection-dim pointer-events-none fixed inset-0 z-20 bg-[oklch(0.03_0.006_270_/_0.74)]" />
			)}
			{activeProfile && !isStartup && (
				<button
					type="button"
					onClick={openSourcePanel}
					aria-label="Gerenciar sources do perfil"
					className="profile-floating-action waluna-window-safe-top-right fixed right-4 top-[calc(0.9rem+env(safe-area-inset-top))] z-20 flex h-10 w-10 items-center justify-center rounded-md border border-zinc-900 bg-zinc-950/70 text-zinc-500 transition duration-200 hover:border-zinc-800 hover:bg-zinc-900 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100/80 active:scale-95 sm:right-6 sm:top-6"
				>
					<Shield className="h-5 w-5" />
				</button>
			)}
			<div className="relative z-30 mx-auto flex w-full max-w-5xl flex-col items-center">
				<header className="profile-title-enter w-full px-10 text-center sm:px-0">
					<h1 className="font-semibold tracking-normal text-zinc-50 text-3xl md:text-4xl">
						{isFirstEntry ? "Crie seu perfil" : "Quem está assistindo?"}
					</h1>
					{isStartup && !isFirstEntry && (
						<p className="mt-2 text-sm text-zinc-500">
							Selecione seu perfil para continuar
						</p>
					)}
					{isFirstEntry && (
						<p className="mt-2 text-sm text-zinc-500">
							Escolha um nome e avatar para começar
						</p>
					)}
				</header>

				<div className="mt-8 flex w-full flex-wrap justify-center gap-x-6 gap-y-8 sm:gap-8 md:mt-10 md:gap-10">
					{isLoading ? (
						PROFILE_SKELETONS.map((id) => (
							<ProfileChoice key={id} placeholder />
						))
					) : (
						<>
							{profiles.map((profile, index) => (
								<ProfileChoice
									key={profile.id}
									profile={profile}
									index={index}
									active={profile.id === activeProfileId}
									startup={isStartup}
									busy={Boolean(activatingProfileId)}
									loading={activatingProfileId === profile.id}
									onEnter={() => enterProfile(profile)}
									onEdit={() => beginEdit(profile)}
								/>
							))}
							<AddProfileChoice
								index={profiles.length}
								onClick={beginCreate}
								startup={isStartup}
							/>
						</>
					)}
				</div>

				{editingId && (
					<ProfileEditorModal
						draftName={draftName}
						draftAvatar={draftAvatar}
						draftAccent={draftAccent}
						customAvatarUrl={customAvatarUrl}
						editingProfile={editingProfile}
						onNameChange={setDraftName}
						onCustomAvatarChange={setCustomAvatarUrl}
						onApplyCustomAvatar={applyCustomAvatar}
						onOpenAvatarPicker={openAvatarPicker}
						onCancel={cancelEditing}
						onSave={saveDraft}
						onDelete={
							editingProfile ? () => removeProfile(editingProfile) : undefined
						}
						saving={savingProfile}
						deleting={deletingProfile}
					/>
				)}
			</div>

			{sourcePanelOpen && (
				<SourceAuthOverlay
					activeProfile={activeProfile}
					onClose={closeSourcePanel}
				/>
			)}

			{avatarPickerSelection && (
				<AvatarPickerOverlay
					profileName={draftName || editingProfile?.name || "Novo perfil"}
					selection={avatarPickerSelection}
					onSelect={selectAvatarPicker}
					onCancel={cancelAvatarPicker}
					onSave={applyAvatarPicker}
				/>
			)}
		</div>
	);
}

function ProfileChoice({
	profile,
	index = 0,
	active = false,
	startup = true,
	busy = false,
	loading = false,
	placeholder = false,
	onEnter,
	onEdit,
}: {
	profile?: UserProfile;
	index?: number;
	active?: boolean;
	startup?: boolean;
	busy?: boolean;
	loading?: boolean;
	placeholder?: boolean;
	onEnter?: () => void;
	onEdit?: () => void;
}) {
	if (placeholder || !profile) {
		return (
			<div
				className="profile-choice-enter flex w-28 flex-col items-center sm:w-36 md:w-40"
				aria-busy="true"
			>
				<Skeleton
					circle
					width="100%"
					containerClassName="aspect-square w-full leading-none"
				/>
				<p className="mt-4 w-full text-center text-base font-semibold">
					<Skeleton width="70%" />
				</p>
			</div>
		);
	}

	return (
		<div
			className={cn(
				"profile-choice-enter group flex w-28 flex-col items-center text-center transition duration-300 sm:w-36 md:w-40",
				busy && !loading && "scale-95 opacity-20",
				loading && "z-40 scale-[1.075]",
			)}
			style={
				{
					"--profile-choice-delay": `${index * 58}ms`,
				} as CSSProperties
			}
		>
			<div className="relative">
				<button
					type="button"
					disabled={busy}
					onClick={onEnter}
					aria-label={`Entrar no perfil ${profile.name}`}
					aria-busy={loading}
					className="profile-avatar-button block rounded-full outline-none transition duration-300 hover:-translate-y-1 focus-visible:ring-2 focus-visible:ring-zinc-100/80 focus-visible:ring-offset-4 focus-visible:ring-offset-zinc-950 active:translate-y-0 disabled:cursor-wait disabled:opacity-70"
				>
					<ProfileAvatarView
						name={profile.name}
						avatar={profile.avatar}
						accentColor={profile.accentColor}
						size={startup ? "xl" : "lg"}
						selected={active || loading}
						className="group-hover:border-zinc-200"
					/>
				</button>
				<button
					type="button"
					onClick={onEdit}
					aria-label={`Editar ${profile.name}`}
					className="absolute bottom-0 right-0 flex h-9 w-9 translate-y-0 scale-100 items-center justify-center rounded-full border border-zinc-700 bg-zinc-950/95 text-zinc-300 opacity-100 transition duration-200 hover:border-zinc-500 hover:text-zinc-50 active:scale-95 sm:bottom-1 sm:right-1 sm:translate-y-1 sm:scale-95 sm:opacity-0 sm:group-hover:translate-y-0 sm:group-hover:scale-100 sm:group-hover:opacity-100"
				>
					<Edit3 className="h-4 w-4" />
				</button>
			</div>
			<p className="mt-4 max-w-full truncate text-base font-semibold text-zinc-100">
				{profile.name}
			</p>
		</div>
	);
}

function AddProfileChoice({
	index,
	onClick,
	startup,
}: {
	index: number;
	onClick: () => void;
	startup: boolean;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			aria-label="Adicionar novo perfil"
			className="profile-choice-enter group flex w-28 flex-col items-center text-center text-zinc-500 transition duration-300 hover:text-zinc-100 active:scale-[0.985] sm:w-36 md:w-40"
			style={
				{
					"--profile-choice-delay": `${index * 58}ms`,
				} as CSSProperties
			}
		>
			<span
				className={cn(
					"flex items-center justify-center rounded-full border border-dashed border-zinc-700 bg-zinc-950/80 transition duration-300 group-hover:scale-[1.04] group-hover:border-zinc-400",
					startup ? "h-28 w-28 sm:h-40 sm:w-40" : "h-20 w-20 sm:h-24 sm:w-24",
				)}
			>
				<Plus className="h-8 w-8" />
			</span>
			<span className="mt-4 text-base font-semibold">Novo perfil</span>
			<span className="mt-2 text-xs text-zinc-600">Adicionar</span>
		</button>
	);
}

function ProfileEditorIdentity({
	name,
	fallbackName,
	avatar,
	accentColor,
	onNameChange,
	onOpenAvatarPicker,
	onOpenCustomAvatar,
}: {
	name: string;
	fallbackName: string;
	avatar: string;
	accentColor: string;
	onNameChange: (value: string) => void;
	onOpenAvatarPicker: () => void;
	onOpenCustomAvatar: () => void;
}) {
	const profileNameId = useId();
	const displayName = name || fallbackName;

	const [editingName, setEditingName] = useState(false);
	const nameInputRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		if (editingName) nameInputRef.current?.focus();
	}, [editingName]);

	return (
		<div className="profile-identity-card flex flex-col items-center gap-6 border-b border-zinc-900 pb-7 text-center">
			<div className="group/avatar relative rounded-full">
				<ProfileAvatarView
					name={displayName}
					avatar={avatar}
					accentColor={accentColor}
					size="xl"
					className="border-zinc-700"
				/>
				<div className="absolute inset-0 flex items-center justify-center gap-2 rounded-full bg-zinc-950/74 opacity-0 transition duration-200 group-hover/avatar:opacity-100 group-focus-within/avatar:opacity-100">
					<button
						type="button"
						aria-label="Escolher avatar"
						className="profile-action flex h-10 w-10 items-center justify-center rounded-full text-zinc-200 transition hover:bg-zinc-800/80 hover:text-zinc-50 active:scale-95"
						onClick={onOpenAvatarPicker}
					>
						<Search className="h-5 w-5" />
					</button>
					<button
						type="button"
						aria-label="Usar avatar personalizado"
						className="profile-action flex h-10 w-10 items-center justify-center rounded-full text-zinc-200 transition hover:bg-zinc-800/80 hover:text-zinc-50 active:scale-95"
						onClick={onOpenCustomAvatar}
					>
						<Link2 className="h-5 w-5" />
					</button>
				</div>
			</div>
			{editingName ? (
				<input
					ref={nameInputRef}
					id={profileNameId}
					value={name}
					onChange={(event) => onNameChange(event.target.value)}
					onBlur={() => setEditingName(false)}
					onKeyDown={(e) => {
						if (e.key === "Enter") setEditingName(false);
					}}
					placeholder={fallbackName}
					className="h-10 w-full max-w-64 rounded-md bg-zinc-900 px-3 text-center text-xl font-semibold leading-none text-zinc-100 outline-none placeholder:text-zinc-500"
				/>
			) : (
				<button
					type="button"
					onClick={() => setEditingName(true)}
					className="flex h-10 items-center gap-2 text-xl font-semibold text-zinc-100 hover:text-zinc-300 transition"
				>
					<span>{displayName}</span>
					<Edit3 className="h-4 w-4 text-zinc-500" />
				</button>
			)}
		</div>
	);
}

function ProfileEditorModal({
	draftName,
	draftAvatar,
	draftAccent,
	customAvatarUrl,
	editingProfile,
	onNameChange,
	onCustomAvatarChange,
	onApplyCustomAvatar,
	onOpenAvatarPicker,
	onCancel,
	onSave,
	onDelete,
	saving,
	deleting,
}: {
	draftName: string;
	draftAvatar: string;
	draftAccent: string;
	customAvatarUrl: string;
	editingProfile?: UserProfile;
	onNameChange: (value: string) => void;
	onCustomAvatarChange: (value: string) => void;
	onApplyCustomAvatar: () => void;
	onOpenAvatarPicker: () => void;
	onCancel: () => void;
	onSave: () => void;
	onDelete?: () => void;
	saving: boolean;
	deleting: boolean;
}) {
	const [customAvatarModalOpen, setCustomAvatarModalOpen] = useState(false);
	const isNew = !editingProfile;

	return (
		<div className="profile-modal-backdrop fixed inset-0 z-40 grid place-items-center bg-[oklch(0.03_0.006_270_/_0.86)] px-5 py-8">
			<section className="profile-modal-panel profile-scrollbar max-h-[calc(100vh-4rem)] w-full max-w-lg overflow-y-auto rounded-lg border border-zinc-900 bg-zinc-950 p-6">
				<div className="space-y-5">
					<div className="text-center">
						<h2 className="text-xl font-semibold text-zinc-100">
							{isNew ? "Criar perfil" : "Editar perfil"}
						</h2>
					</div>

					<ProfileEditorIdentity
						name={draftName}
						fallbackName={editingProfile?.name || "Novo perfil"}
						avatar={draftAvatar}
						accentColor={draftAccent}
						onNameChange={onNameChange}
						onOpenAvatarPicker={onOpenAvatarPicker}
						onOpenCustomAvatar={() => setCustomAvatarModalOpen(true)}
					/>
				</div>

				<div className="mt-6 space-y-6">
					<div className="flex flex-wrap items-center justify-end gap-2 pt-2">
						{editingProfile && (
							<Button
								type="button"
								variant="ghost"
								disabled={deleting}
								className="profile-action mr-auto h-10 rounded-md px-4 text-sm font-semibold text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-100 active:scale-[0.98] disabled:text-zinc-700"
								onClick={onDelete}
							>
								{deleting ? "Excluindo..." : "Excluir perfil"}
							</Button>
						)}
						<Button
							type="button"
							variant="ghost"
							className="profile-action h-10 rounded-md px-4 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 active:scale-[0.98]"
							onClick={onCancel}
						>
							Cancelar
						</Button>
						<Button
							type="button"
							disabled={saving}
							className="profile-action h-10 gap-2 rounded-md bg-zinc-100 px-5 font-semibold text-zinc-950 hover:bg-zinc-200 active:scale-[0.98]"
							onClick={onSave}
						>
							<Check className="h-4 w-4" />
							Salvar
						</Button>
					</div>
				</div>
			</section>

			{customAvatarModalOpen && (
				<CustomAvatarUrlModal
					value={customAvatarUrl}
					onChange={onCustomAvatarChange}
					onCancel={() => setCustomAvatarModalOpen(false)}
					onApply={() => {
						if (!customAvatarUrl.trim()) return;
						onApplyCustomAvatar();
						setCustomAvatarModalOpen(false);
					}}
				/>
			)}
		</div>
	);
}

function CustomAvatarUrlModal({
	value,
	onChange,
	onCancel,
	onApply,
}: {
	value: string;
	onChange: (value: string) => void;
	onCancel: () => void;
	onApply: () => void;
}) {
	const customAvatarInputId = useId();
	const canApply = value.trim().length > 0;

	return (
		<div className="profile-modal-backdrop fixed inset-0 z-[60] grid place-items-center bg-[oklch(0.03_0.006_270_/_0.88)] px-5 py-8">
			<section className="profile-modal-panel w-full max-w-md rounded-lg border border-zinc-900 bg-zinc-950 p-5">
				<div className="space-y-4">
					<h3 className="text-base font-semibold text-zinc-100">
						Imagem do perfil
					</h3>
					<label className="block space-y-2" htmlFor={customAvatarInputId}>
						<span className="text-sm font-medium text-zinc-400">
							Link ou caminho
						</span>
						<Input
							id={customAvatarInputId}
							value={value}
							onChange={(event) => onChange(event.target.value)}
							className="h-11 border-zinc-800 bg-zinc-950 text-zinc-100"
							placeholder="https://..."
							autoFocus
						/>
					</label>
				</div>

				<div className="mt-5 flex justify-end gap-2">
					<Button
						type="button"
						variant="ghost"
						className="profile-action h-10 rounded-md px-4 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100 active:scale-[0.98]"
						onClick={onCancel}
					>
						Cancelar
					</Button>
					<Button
						type="button"
						disabled={!canApply}
						className="profile-action h-10 gap-2 rounded-md bg-zinc-100 px-5 font-semibold text-zinc-950 hover:bg-zinc-200 active:scale-[0.98] disabled:bg-zinc-800 disabled:text-zinc-500"
						onClick={onApply}
					>
						<Check className="h-4 w-4" />
						Usar
					</Button>
				</div>
			</section>
		</div>
	);
}

function SourceAuthOverlay({
	activeProfile,
	onClose,
}: {
	activeProfile?: UserProfile;
	onClose: () => void;
}) {
	return (
		<div className="profile-modal-backdrop fixed inset-0 z-40 grid place-items-center bg-[oklch(0.03_0.006_270_/_0.86)] px-5 py-8">
			<section className="profile-modal-panel profile-scrollbar max-h-[calc(100vh-4rem)] w-full max-w-2xl overflow-y-auto rounded-lg border border-zinc-900 bg-zinc-950 p-5">
				<div className="mb-5 flex items-center justify-between gap-4">
					<div className="flex items-center gap-3">
						<span className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-800 text-zinc-400">
							<Shield className="h-5 w-5" />
						</span>
						<div>
							<h2 className="text-base font-semibold text-zinc-100">Sources</h2>
							{activeProfile && (
								<p className="text-xs text-zinc-600">{activeProfile.name}</p>
							)}
						</div>
					</div>
					<button
						type="button"
						onClick={onClose}
						className="profile-action rounded-md p-2 text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-100 active:scale-95"
					>
						<X className="h-4 w-4" />
					</button>
				</div>
				<ProfileSourceAuthSummary activeProfile={activeProfile} compact />
			</section>
		</div>
	);
}

function AvatarPickerOverlay({
	profileName,
	selection,
	onSelect,
	onCancel,
	onSave,
}: {
	profileName: string;
	selection: AvatarPickerSelection;
	onSelect: (selection: AvatarPickerSelection) => void;
	onCancel: () => void;
	onSave: () => void;
}) {
	const [search, setSearch] = useState("");
	const { data, isLoading, error } = useProfileAvatars();
	const avatarGroups = data?.data || [];
	const normalizedSearch = search.trim().toLowerCase();
	const filteredGroups = normalizedSearch
		? avatarGroups
				.map((group) => {
					const titleMatches = group.title
						.toLowerCase()
						.includes(normalizedSearch);
					return {
						...group,
						avatars: titleMatches
							? group.avatars
							: group.avatars.filter((avatar) =>
									avatar.name.toLowerCase().includes(normalizedSearch),
								),
					};
				})
				.filter((group) => group.avatars.length > 0)
		: avatarGroups;

	return (
		<div className="profile-picker-screen fixed inset-0 z-50 flex flex-col bg-[oklch(0.075_0.008_270)] text-zinc-100">
			<header className="profile-picker-header grid shrink-0 grid-cols-1 items-center gap-3 px-5 py-4 md:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,24rem)_minmax(0,1fr)]">
				<div className="flex min-w-0 items-center gap-2 lg:justify-self-start">
					<span className="max-w-40 truncate text-sm font-semibold text-zinc-300">
						{profileName}
					</span>
					<ProfileAvatarView
						name={profileName}
						avatar={selection.avatar}
						accentColor={selection.accentColor}
						size="xs"
					/>
				</div>
				<div className="relative w-full max-w-sm lg:max-w-none">
					<Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
					<input
						type="text"
						value={search}
						onChange={(e) => setSearch(e.target.value)}
						placeholder="Buscar anime..."
						className="h-10 w-full rounded-lg border border-zinc-800 bg-zinc-950 pl-9 pr-3 text-sm text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600"
					/>
				</div>
				<div className="waluna-window-safe-titlebar-actions flex shrink-0 items-center gap-2 sm:gap-3 lg:justify-self-end">
					<Button
						type="button"
						variant="ghost"
						className="profile-action h-10 rounded-md px-3 text-sm font-semibold text-zinc-500 transition hover:bg-transparent hover:text-zinc-100 active:scale-[0.98]"
						onClick={onCancel}
					>
						Cancelar
					</Button>
					<Button
						type="button"
						className="profile-action h-10 gap-2 rounded-md bg-zinc-100 px-5 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200 active:scale-[0.98]"
						onClick={onSave}
					>
						<Check className="h-4 w-4" />
						Selecionar
					</Button>
				</div>
			</header>

			<main className="profile-scrollbar min-h-0 flex-1 overflow-y-auto">
				<div className="space-y-12 pb-14 pl-5 pt-8 md:pl-8">
					{isLoading && (
						<div className="flex min-h-[40vh] items-center justify-center gap-3 pr-5 text-sm font-medium text-zinc-500">
							<Loader2 className="h-4 w-4 animate-spin" />
							Carregando avatars...
						</div>
					)}

					{error && (
						<div className="pr-5 text-sm text-red-300">
							Falha ao carregar avatars: {String(error)}
						</div>
					)}

					{!isLoading && !error && filteredGroups.length === 0 && (
						<div className="pr-5 text-sm text-zinc-500">
							Nenhum pacote de avatars ativo. Ative o plugin CR Avatars para
							usar a coleção.
						</div>
					)}

					{!isLoading &&
						!error &&
						filteredGroups.map((group, groupIndex) => (
							<section key={group.title} className="space-y-5">
								<h3 className="text-xl font-semibold text-zinc-100 md:text-2xl">
									{group.title}
								</h3>
								<AvatarRailRow
									groupIndex={groupIndex}
									avatars={group.avatars}
									selection={selection}
									onSelect={onSelect}
								/>
							</section>
						))}
				</div>
			</main>
		</div>
	);
}

const AvatarRailRow = memo(function AvatarRailRow({
	groupIndex,
	avatars,
	selection,
	onSelect,
}: {
	groupIndex: number;
	avatars: { id: string; name: string; accent: string }[];
	selection: AvatarPickerSelection;
	onSelect: (selection: AvatarPickerSelection) => void;
}) {
	const [visible, setVisible] = useState(groupIndex < 3);
	const sentinelRef = useRef<HTMLDivElement>(null);
	const scrollRef = useRef<HTMLDivElement>(null);
	const { canScrollLeft, canScrollRight, update } =
		useAvatarRowScrollState(scrollRef);

	const scrollRow = useCallback(
		(direction: -1 | 1) => {
			const node = scrollRef.current;
			if (!node) return;

			node.scrollBy({
				left: direction * Math.max(420, node.clientWidth * 0.72),
				behavior: "smooth",
			});
			window.setTimeout(update, 260);
		},
		[update],
	);

	useEffect(() => {
		if (visible) return;
		const el = sentinelRef.current;
		if (!el) return;
		const observer = new IntersectionObserver(
			([entry]) => {
				if (entry.isIntersecting) {
					setVisible(true);
					observer.disconnect();
				}
			},
			{ rootMargin: "200px" },
		);
		observer.observe(el);
		return () => observer.disconnect();
	}, [visible]);

	if (!visible) {
		return <div ref={sentinelRef} className="h-44 md:h-52" />;
	}

	return (
		<div className="relative">
			<ProfileAvatarArrowButton
				direction="left"
				visible={canScrollLeft}
				onClick={() => scrollRow(-1)}
			/>
			<div
				ref={scrollRef}
				className="home-row-scroll flex gap-10 overflow-x-auto scroll-smooth pl-0.5 pb-6 pt-2 md:gap-14"
			>
				{avatars.map((avatar) => (
					<button
						key={avatar.id}
						type="button"
						onClick={() =>
							onSelect({ avatar: avatar.id, accentColor: avatar.accent })
						}
						className={cn(
							"profile-avatar-choice group relative shrink-0 rounded-full p-1 outline-none transition duration-200 focus-visible:ring-2 focus-visible:ring-zinc-100/80",
							selection.avatar === avatar.id
								? "ring-2 ring-zinc-100"
								: "hover:-translate-y-1",
						)}
					>
						<ProfileAvatarView
							name={avatar.name}
							avatar={avatar.id}
							accentColor={avatar.accent}
							size="picker"
							className={cn(
								selection.avatar === avatar.id
									? "border-zinc-100"
									: "border-zinc-800/80 group-hover:border-zinc-300",
							)}
						/>
					</button>
				))}
			</div>
			<ProfileAvatarArrowButton
				direction="right"
				visible={canScrollRight}
				onClick={() => scrollRow(1)}
			/>
		</div>
	);
});

function ProfileAvatarArrowButton({
	direction,
	visible,
	onClick,
}: {
	direction: "left" | "right";
	visible: boolean;
	onClick: () => void;
}) {
	const Icon = direction === "left" ? ChevronLeft : ChevronRight;

	return (
		<button
			type="button"
			onClick={onClick}
			aria-label={
				direction === "left" ? "Avatares anteriores" : "Próximos avatares"
			}
			aria-hidden={!visible}
			tabIndex={visible ? 0 : -1}
			className={cn(
				"absolute top-2 z-20 flex h-[calc(100%-2rem)] w-16 items-center text-zinc-500 transition duration-200 hover:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100/80 active:scale-[0.98] sm:w-20",
				direction === "left" ? "left-0 justify-start" : "right-0 justify-end",
				visible ? "opacity-100" : "pointer-events-none opacity-0",
			)}
		>
			<Icon
				className={cn(
					"size-6 transition duration-200",
					direction === "left" ? "translate-x-1" : "-translate-x-2",
				)}
				aria-hidden="true"
			/>
		</button>
	);
}

function useAvatarRowScrollState(scrollRef: RefObject<HTMLDivElement | null>) {
	const [state, setState] = useState({
		canScrollLeft: false,
		canScrollRight: false,
	});

	const update = useCallback(() => {
		const node = scrollRef.current;
		if (!node) return;

		const maxScroll = node.scrollWidth - node.clientWidth;
		setState((current) => {
			const next = {
				canScrollLeft: node.scrollLeft > 4,
				canScrollRight: node.scrollLeft < maxScroll - 4,
			};
			if (
				current.canScrollLeft === next.canScrollLeft &&
				current.canScrollRight === next.canScrollRight
			) {
				return current;
			}
			return next;
		});
	}, [scrollRef]);

	useEffect(() => {
		update();
	});

	useEffect(() => {
		const node = scrollRef.current;
		if (!node) return;

		update();
		node.addEventListener("scroll", update, { passive: true });
		window.addEventListener("resize", update);

		const observer =
			"ResizeObserver" in window ? new ResizeObserver(update) : undefined;
		observer?.observe(node);

		return () => {
			node.removeEventListener("scroll", update);
			window.removeEventListener("resize", update);
			observer?.disconnect();
		};
	}, [scrollRef, update]);

	return { ...state, update };
}
