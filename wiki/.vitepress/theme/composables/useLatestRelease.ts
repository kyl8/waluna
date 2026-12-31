import { computed, ref } from "vue";
import {
  data as initialReleaseData,
  type WalunaReleaseData,
} from "../data/release.data";

const CACHE_KEY = "waluna_release_cache_v1";
const SEEN_TAG_KEY = "waluna_seen_release_tag_v1";
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const POLL_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
const RELEASES_API =
  "https://api.github.com/repos/kyl8/waluna/releases?per_page=1";

interface CachedEntry {
  fetchedAt: number;
  data: WalunaReleaseData;
}

interface GhReleaseApiItem {
  tag_name?: string;
  name?: string;
  published_at?: string;
  html_url?: string;
  body?: string;
  prerelease?: boolean;
  assets?: Array<{
    name?: string;
    browser_download_url?: string;
    size?: number;
  }>;
}

const release = ref<WalunaReleaseData>(initialReleaseData);
const seenTag = ref<string>("");
const modalOpen = ref(false);
const checking = ref(false);
let started = false;
let pollTimer: number | undefined;
let autoOpenTimer: number | undefined;

function parseGithubRelease(raw: GhReleaseApiItem): WalunaReleaseData {
  const assets = (raw.assets ?? [])
    .filter((a): a is { name: string; browser_download_url: string; size?: number } =>
      Boolean(a.name && a.browser_download_url),
    )
    .map((a) => ({
      name: a.name,
      url: a.browser_download_url,
      size: a.size ?? 0,
    }));

  const lower = (s: string) => s.toLowerCase();
  const winSetup = assets.find(
    (a) =>
      lower(a.name).endsWith("-setup.exe") ||
      lower(a.name).endsWith(".msi") ||
      (lower(a.name).endsWith(".exe") && !lower(a.name).endsWith(".sig")),
  );
  const winPortable =
    assets.find(
      (a) => lower(a.name).includes("windows") && lower(a.name).endsWith(".zip"),
    ) ?? assets.find((a) => lower(a.name).endsWith(".zip"));
  const androidServer = assets.find(
    (a) => lower(a.name).endsWith(".apk") && lower(a.name).includes("server"),
  );
  const androidClient = assets.find(
    (a) => lower(a.name).endsWith(".apk") && !lower(a.name).includes("server"),
  );

  return {
    tag: raw.tag_name?.trim() || release.value.tag,
    name: raw.name?.trim() || `Waluna ${raw.tag_name?.trim() || release.value.tag}`,
    publishedAt: raw.published_at || release.value.publishedAt,
    url: raw.html_url || release.value.url,
    body: raw.body ?? release.value.body,
    prerelease: Boolean(raw.prerelease),
    windowsSetupUrl: winSetup?.url ?? null,
    windowsPortableUrl: winPortable?.url ?? null,
    androidUrl: androidClient?.url ?? null,
    androidServerUrl: androidServer?.url ?? null,
    assets,
  };
}

function readCache(): CachedEntry | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedEntry;
    if (!parsed?.data?.tag || typeof parsed.fetchedAt !== "number") return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(data: WalunaReleaseData) {
  try {
    const entry: CachedEntry = { fetchedAt: Date.now(), data };
    localStorage.setItem(CACHE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors
  }
}

function readSeenTag(): string {
  try {
    return localStorage.getItem(SEEN_TAG_KEY) || "";
  } catch {
    return "";
  }
}

function markReleaseSeen(tag = release.value.tag) {
  seenTag.value = tag;
  try {
    localStorage.setItem(SEEN_TAG_KEY, tag);
  } catch {
    // Ignore storage errors
  }
}

async function fetchLatestRelease(force = false): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (checking.value) return false;

  const cached = readCache();
  if (cached && !force && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    const cachedTime = Date.parse(cached.data.publishedAt || "") || 0;
    const currentTime = Date.parse(release.value.publishedAt || "") || 0;
    if (
      cachedTime >= currentTime &&
      (cached.data.tag !== release.value.tag || !release.value.body)
    ) {
      release.value = cached.data;
    }
    return false;
  }

  checking.value = true;
  try {
    const res = await fetch(RELEASES_API, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) return false;
    const list = (await res.json()) as GhReleaseApiItem[];
    const latest = list?.[0];
    if (!latest?.tag_name) return false;
    const next = parseGithubRelease(latest);
    const changed = next.tag !== release.value.tag;
    release.value = next;
    writeCache(next);
    return changed;
  } catch {
    return false;
  } finally {
    checking.value = false;
  }
}

function openReleaseModal() {
  modalOpen.value = true;
}

function closeReleaseModal() {
  modalOpen.value = false;
  markReleaseSeen(release.value.tag);
}

function scheduleAutoNotifyIfUnseen() {
  if (typeof window === "undefined") return;
  if (!release.value.tag) return;
  if (seenTag.value === release.value.tag) return;

  window.clearTimeout(autoOpenTimer);
  autoOpenTimer = window.setTimeout(() => {
    if (seenTag.value !== release.value.tag && !modalOpen.value) {
      modalOpen.value = true;
    }
  }, 750);
}

function initReleaseWatcher(autoNotify = true) {
  if (typeof window === "undefined") return;
  seenTag.value = readSeenTag();

  const cached = readCache();
  if (cached?.data?.tag && cached.data.body) {
    release.value = cached.data;
  }

  if (autoNotify) {
    scheduleAutoNotifyIfUnseen();
  }

  if (started) return;
  started = true;

  void fetchLatestRelease(false).then((changed) => {
    if (autoNotify && (changed || seenTag.value !== release.value.tag)) {
      scheduleAutoNotifyIfUnseen();
    }
  });

  pollTimer = window.setInterval(() => {
    if (document.hidden) return;
    void fetchLatestRelease(true).then((changed) => {
      if (changed && seenTag.value !== release.value.tag) {
        modalOpen.value = true;
      }
    });
  }, POLL_INTERVAL_MS);

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      void fetchLatestRelease(false).then((changed) => {
        if (changed && seenTag.value !== release.value.tag) {
          modalOpen.value = true;
        }
      });
    }
  });
}

export function useLatestRelease() {
  const hasUnreadRelease = computed(
    () => Boolean(release.value.tag) && seenTag.value !== release.value.tag,
  );

  const windowsDownloadUrl = computed(
    () =>
      release.value.windowsSetupUrl ||
      release.value.windowsPortableUrl ||
      release.value.url,
  );

  const androidDownloadUrl = computed(
    () => release.value.androidUrl || release.value.url,
  );

  return {
    release,
    modalOpen,
    checking,
    hasUnreadRelease,
    windowsDownloadUrl,
    androidDownloadUrl,
    initReleaseWatcher,
    fetchLatestRelease,
    openReleaseModal,
    closeReleaseModal,
    markReleaseSeen,
  };
}
