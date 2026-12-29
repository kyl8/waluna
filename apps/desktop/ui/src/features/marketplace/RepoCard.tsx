import { Globe, ShieldAlert, ShieldCheck, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/lib/i18n";
import type { MarketplaceRepoRecord } from "@/server/marketplace";

type GitProvider =
	| "github"
	| "gitlab"
	| "bitbucket"
	| "codeberg"
	| "gitbucket"
	| "generic";

interface RepoMeta {
	provider: GitProvider;
	providerLabel: string;
	owner: string | null;
	repoName: string;
	avatarUrl: string | null;
}

function parseRepoMeta(
	url: string,
	fallbackName: string,
	remoteLabel: string,
): RepoMeta {
	try {
		const parsed = new URL(url);
		const host = parsed.hostname.toLowerCase();
		const segs = parsed.pathname.split("/").filter(Boolean);

		if (host === "raw.githubusercontent.com" || host === "github.com") {
			const owner = segs[0] ?? null;
			const repoName = segs[1] ?? fallbackName;
			return {
				provider: "github",
				providerLabel: "GitHub",
				owner,
				repoName,
				avatarUrl: owner
					? `https://github.com/${encodeURIComponent(owner)}.png?size=64`
					: null,
			};
		}
		if (host === "gitlab.com" || host.includes("gitlab")) {
			return {
				provider: "gitlab",
				providerLabel: "GitLab",
				owner: segs[0] ?? null,
				repoName: segs[1] ?? fallbackName,
				avatarUrl: null,
			};
		}
		if (host === "bitbucket.org" || host.includes("bitbucket")) {
			return {
				provider: "bitbucket",
				providerLabel: "Bitbucket",
				owner: segs[0] ?? null,
				repoName: segs[1] ?? fallbackName,
				avatarUrl: null,
			};
		}
		if (host === "codeberg.org") {
			const owner = segs[0] ?? null;
			return {
				provider: "codeberg",
				providerLabel: "Codeberg",
				owner,
				repoName: segs[1] ?? fallbackName,
				avatarUrl: owner
					? `https://codeberg.org/${encodeURIComponent(owner)}.png`
					: null,
			};
		}
		if (
			host.includes("gitbucket") ||
			parsed.pathname.toLowerCase().includes("/gitbucket/")
		) {
			const offset = segs[0]?.toLowerCase() === "gitbucket" ? 1 : 0;
			return {
				provider: "gitbucket",
				providerLabel: "GitBucket",
				owner: segs[offset] ?? null,
				repoName: segs[offset + 1] ?? fallbackName,
				avatarUrl: null,
			};
		}
		return {
			provider: "generic",
			providerLabel: host || remoteLabel,
			owner: segs.length >= 2 ? segs[0] : null,
			repoName: segs.length >= 2 ? segs[1] : fallbackName,
			avatarUrl: null,
		};
	} catch {
		return {
			provider: "generic",
			providerLabel: remoteLabel,
			owner: null,
			repoName: fallbackName,
			avatarUrl: null,
		};
	}
}

function ProviderIcon({ provider }: { provider: GitProvider }) {
	switch (provider) {
		case "github":
			return (
				<svg
					viewBox="0 0 24 24"
					fill="currentColor"
					className="size-4"
					aria-hidden="true"
				>
					<path d="M12 .5C5.65.5.5 5.65.5 12a11.5 11.5 0 0 0 7.86 10.92c.58.1.79-.25.79-.56v-2.02c-3.2.7-3.87-1.37-3.87-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.67 0-1.25.45-2.27 1.18-3.07-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.17 1.17a11 11 0 0 1 5.77 0c2.2-1.48 3.16-1.17 3.16-1.17.63 1.58.23 2.75.12 3.04.74.8 1.18 1.82 1.18 3.07 0 4.4-2.69 5.38-5.25 5.66.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
				</svg>
			);
		case "gitlab":
			return (
				<svg
					viewBox="0 0 24 24"
					fill="currentColor"
					className="size-4 text-[#fc6d26]"
					aria-hidden="true"
				>
					<path d="m22.65 14.39-1.4-4.32L18.47 1.5a.46.46 0 0 0-.88 0l-2.78 8.57H9.19L6.41 1.5a.46.46 0 0 0-.88 0L2.75 10.07l-1.4 4.32a.95.95 0 0 0 .35 1.06L12 22.92l10.3-7.47a.95.95 0 0 0 .35-1.06Z" />
				</svg>
			);
		case "bitbucket":
			return (
				<svg
					viewBox="0 0 24 24"
					fill="currentColor"
					className="size-4 text-[#2684ff]"
					aria-hidden="true"
				>
					<path d="M2.65 3A.65.65 0 0 0 2 3.76l2.63 16.58A.87.87 0 0 0 5.49 21h13.2a.66.66 0 0 0 .66-.56L22 3.76a.65.65 0 0 0-.65-.76H2.65ZM14.1 14.95H9.94L8.81 9.07h6.3l-1.01 5.88Z" />
				</svg>
			);
		case "codeberg":
			return (
				<svg
					viewBox="0 0 24 24"
					fill="currentColor"
					className="size-4 text-[#2185d0]"
					aria-hidden="true"
				>
					<path d="M12 1.5a10.5 10.5 0 0 0-9.1 15.74l8.82-11.39a.35.35 0 0 1 .56 0l8.82 11.39A10.5 10.5 0 0 0 12 1.5Zm0 6.53-4.63 13.8a10.5 10.5 0 0 0 9.26 0L12 8.03Z" />
				</svg>
			);
		case "gitbucket":
			return (
				<svg
					viewBox="0 0 24 24"
					fill="currentColor"
					className="size-4 text-[#f59e0b]"
					aria-hidden="true"
				>
					<path d="M4 5h16l-1.8 14.2a2 2 0 0 1-2 1.8H7.8a2 2 0 0 1-2-1.8L4 5Zm3.5 3 1 9h7l1-9h-9Z" />
				</svg>
			);
		default:
			return <Globe className="size-4 text-zinc-400" aria-hidden="true" />;
	}
}

export function RepoCard({
	repo,
	onRemove,
	onToggleAutoUpdate,
}: {
	repo: MarketplaceRepoRecord;
	onRemove: (id: string) => void;
	onToggleAutoUpdate?: (repo: MarketplaceRepoRecord, next: boolean) => void;
}) {
	const { t } = useI18n();
	const meta = parseRepoMeta(repo.url, repo.name, t("marketplace.repo.remote"));
	const isHttps = repo.url.startsWith("https://");
	const [avatarBroken, setAvatarBroken] = useState(false);
	const autoUpdateId = useId();

	return (
		<article className="waluna-market-row waluna-list-item waluna-card-hover group flex flex-wrap items-center justify-between gap-4 rounded-xl bg-white/[0.025] px-4 py-3.5 hover:bg-zinc-900/70">
			<div className="min-w-0 flex-1 space-y-1.5">
				{meta.owner && (
					<div className="flex items-center gap-2">
						{meta.avatarUrl && !avatarBroken ? (
							<img
								src={meta.avatarUrl}
								alt={meta.owner}
								loading="lazy"
								decoding="async"
								onError={() => setAvatarBroken(true)}
								className="size-5 rounded-full bg-zinc-800 object-cover"
							/>
						) : (
							<span className="flex size-5 items-center justify-center rounded-full bg-zinc-800 text-[10px] font-semibold uppercase text-zinc-300">
								{meta.owner.slice(0, 1)}
							</span>
						)}
						<span className="text-xs font-medium text-zinc-400">
							{meta.owner}
						</span>
					</div>
				)}
				<div className="min-w-0">
					<p className="truncate text-sm font-semibold text-zinc-100">
						{meta.repoName}
					</p>
					<p className="truncate font-mono text-[11px] text-zinc-500">
						{repo.url}
					</p>
					{repo.lastError && (
						<p className="pt-0.5 text-[11px] text-red-400">{repo.lastError}</p>
					)}
				</div>
			</div>

			<div className="flex shrink-0 items-center gap-2">
				{onToggleAutoUpdate && (
					<label
						htmlFor={autoUpdateId}
						className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg bg-zinc-950 px-2.5 text-xs font-medium text-zinc-400"
					>
						<span>{t("marketplace.autoUpdate")}</span>
						<Switch
							id={autoUpdateId}
							checked={Boolean(repo.autoUpdate)}
							onCheckedChange={(checked) => onToggleAutoUpdate(repo, checked)}
							aria-label={t("marketplace.repo.autoUpdateAria", {
								name: meta.repoName,
							})}
						/>
					</label>
				)}
				<span
					title={
						isHttps
							? t("marketplace.repo.httpsTitle")
							: t("marketplace.repo.httpTitle")
					}
					className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-950 px-2.5 text-xs font-medium text-zinc-300"
				>
					{isHttps ? (
						<ShieldCheck className="size-3.5 text-emerald-400" />
					) : (
						<ShieldAlert className="size-3.5 text-amber-400" />
					)}
					<ProviderIcon provider={meta.provider} />
					{meta.providerLabel}
				</span>
				<button
					type="button"
					onClick={() => onRemove(repo.id)}
					aria-label={t("marketplace.repo.removeAria", { name: meta.repoName })}
					className="inline-flex h-8 items-center gap-1 rounded-lg bg-zinc-950 px-2.5 text-xs font-medium text-zinc-500 transition hover:bg-zinc-800/60 hover:text-red-400"
				>
					<Trash2 className="size-3.5" />
					{t("common.remove")}
				</button>
			</div>
		</article>
	);
}
