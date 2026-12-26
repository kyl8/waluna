<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, watch } from "vue";
import { useLatestRelease } from "../composables/useLatestRelease";

type Lang = "pt" | "en";
type SectionIcon =
  | "mobile"
  | "bolt"
  | "desktop"
  | "docs"
  | "code"
  | "shield"
  | "fix"
  | "sparkle";

type ItemIcon =
  | "server"
  | "network"
  | "shield"
  | "bolt"
  | "sliders"
  | "users"
  | "play"
  | "sync"
  | "code"
  | "docs"
  | "fix"
  | "mobile"
  | "sparkle";

const props = defineProps<{
  lang: Lang;
  platform: "windows" | "android" | "other";
}>();

const {
  release,
  modalOpen,
  hasUnreadRelease,
  windowsDownloadUrl,
  androidDownloadUrl,
  closeReleaseModal,
  markReleaseSeen,
} = useLatestRelease();

interface ChangelogItem {
  icon: ItemIcon;
  html: string;
}

interface ChangelogSection {
  icon: SectionIcon;
  titleHtml: string;
  intro: string[];
  items: ChangelogItem[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function detectSectionIcon(rawLine: string): SectionIcon {
  // 1. Honor explicit emoji first using Unicode-aware alternation (avoid surrogate-pair character class collisions)
  if (/⚡|🚀/u.test(rawLine)) return "bolt";
  if (/📱|📲/u.test(rawLine)) return "mobile";
  if (/🖥|💻|🎬|🎞/u.test(rawLine)) return "desktop";
  if (/📚|📖|📝|📄/u.test(rawLine)) return "docs";
  if (/🧩|🔌|🧪/u.test(rawLine)) return "code";
  if (/🔒|🛡|🔑/u.test(rawLine)) return "shield";
  if (/🐛|🔧|🛠|🩹/u.test(rawLine)) return "fix";
  if (/✨|🌟|🎉/u.test(rawLine)) return "sparkle";

  // 2. Semantic keyword fallback
  const lower = rawLine.toLowerCase();
  if (/fluido|perf|fps|otimiz|veloc|rápid|fast|120hz|60hz/.test(lower)) return "bolt";
  if (/fix|bug|correç|corrig|hotfix/.test(lower)) return "fix";
  if (/auth|oauth|login|seguran|pin|cookie|pkce/.test(lower)) return "shield";
  if (/wiki|docs|homepage|guia|documenta|llms/.test(lower)) return "docs";
  if (/plugin|source|extens|marketplace|playground|lua|api/.test(lower)) return "code";
  if (/mobile|android|celular|waluna server|multi-servidor/.test(lower)) return "mobile";
  if (/desktop|player|mpv|janela|polimento|visual|interface|perfil|profile/.test(lower)) {
    return "desktop";
  }
  return "sparkle";
}

function detectItemIcon(rawItem: string): ItemIcon {
  const lower = rawItem.toLowerCase();
  if (/wiki|homepage|landing page|llms\.txt|documenta|guia|vitepress/.test(lower)) return "docs";
  if (/oauth|pkce|autenticaç|cookie|login|webview|seguran/.test(lower)) return "shield";
  if (/playground|árvore de arquivos|rascunho|marketplace|extens/.test(lower)) return "code";
  if (/personagen|dublador|criador|estúdio|filmografia|relacionad/.test(lower)) return "users";
  if (/debug mode|fps overlay|seletor de episód|config|atalho|dropdown|tema/.test(lower)) {
    return "sliders";
  }
  if (/player|miniplayer|libmpv|vlc|skip|abertura|fullscreen|tela cheia|pip/.test(lower)) {
    return "play";
  }
  if (/novo apk separado|app\.waluna\.server|foregroundservice|servidor.*nativo|core rust/.test(lower)) {
    return "server";
  }
  if (/rede local|lan|udp|nsd|_waluna\._tcp|ping|latência|multi-servidor|descobre/.test(lower)) {
    return "network";
  }
  if (/waluna server/.test(lower)) {
    return "server";
  }
  if (/preload|gpu|fluido|transiç|otimiz|cache|rápid|perf|animaç|fps/.test(lower)) return "bolt";
  if (/anilist|sync|sincroniz|perfil|profile|biblioteca|continuar assistindo|scrobbl/.test(lower)) {
    return "sync";
  }
  if (/plugin|source|lua|quickjs|api|waluna\./.test(lower)) return "code";
  if (/corrig|fix|bug|resolv|estabil/.test(lower)) return "fix";
  if (/android|mobile|apk|celular/.test(lower)) return "mobile";
  return "sparkle";
}

function stripLeadingEmoji(text: string): string {
  return text
    .replace(/^[\p{Extended_Pictographic}\u2600-\u27BF\uFE0F\u200D\s]+/u, "")
    .trim();
}

function renderInlineMarkdown(raw: string): string {
  const clean = raw.replace(/\s+[—–]\s+/g, ": ").replace(/[—–]/g, "-");
  let out = escapeHtml(clean);

  // Semantic tag pills for `[OK]`, `[INFO]`, `[NET]`, `[SRC]`, `[WARN]`, `[ERR]`
  out = out.replace(/`\[(OK|INFO|NET|SRC|WARN|ERR)\]`/g, (_, tag: string) => {
    return `<code class="rm-tag-chip is-${tag.toLowerCase()}">[${tag}]</code>`;
  });

  // Inline code `...`
  out = out.replace(/`([^`]+)`/g, '<code class="rm-code">$1</code>');
  // Bold **...**
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  // Links [label](https://...)
  out = out.replace(
    /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noreferrer" class="rm-link">$1</a>',
  );
  return out;
}

const parsedSections = computed<ChangelogSection[]>(() => {
  const body = (release.value.body || "").trim();
  if (!body) return [];

  const lines = body.split(/\r?\n/);
  const sections: ChangelogSection[] = [];
  let current: ChangelogSection | null = null;
  let skippingDownloads = false;

  const startSection = (rawTitle: string, cleanTitle: string) => {
    if (current && (current.items.length > 0 || current.intro.length > 0)) {
      sections.push(current);
    }
    current = {
      icon: detectSectionIcon(rawTitle),
      titleHtml: renderInlineMarkdown(cleanTitle),
      intro: [],
      items: [],
    };
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || /^---+$/.test(trimmed)) continue;

    if (/^#{1,4}\s*.*downloads?\b/i.test(trimmed)) {
      skippingDownloads = true;
      continue;
    }
    if (skippingDownloads) {
      if (/^#{1,3}\s+/.test(trimmed)) {
        skippingDownloads = false;
      } else {
        continue;
      }
    }

    if (/^#{1,2}\s+/.test(trimmed)) {
      const heading = stripLeadingEmoji(trimmed.replace(/^#{1,2}\s+/, ""));
      if (
        heading.toLowerCase().includes(release.value.tag.toLowerCase()) ||
        heading.toLowerCase().startsWith("novidades do waluna")
      ) {
        continue;
      }
      startSection(trimmed, heading);
      continue;
    }

    if (/^###\s+/.test(trimmed)) {
      startSection(trimmed, stripLeadingEmoji(trimmed.replace(/^###\s+/, "")));
      continue;
    }

    const boldHeadingMatch = trimmed.match(
      /^[\p{Extended_Pictographic}\u2600-\u27BF\uFE0F\u200D\s]*\*\*([^*]+)\*\*\s*$/u,
    );
    if (boldHeadingMatch) {
      startSection(trimmed, boldHeadingMatch[1].trim());
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const itemText = stripLeadingEmoji(trimmed.replace(/^[-*•]\s+/, ""));
      if (!current) {
        current = { icon: "sparkle", titleHtml: "", intro: [], items: [] };
      }
      current.items.push({
        icon: detectItemIcon(trimmed),
        html: renderInlineMarkdown(itemText),
      });
      continue;
    }

    if (!current) {
      current = { icon: "sparkle", titleHtml: "", intro: [], items: [] };
    }
    current.intro.push(renderInlineMarkdown(trimmed));
  }

  if (current && (current.items.length > 0 || current.intro.length > 0)) {
    sections.push(current);
  }
  return sections;
});

const formattedDate = computed(() => {
  if (!release.value.publishedAt) return "";
  try {
    const dt = new Date(release.value.publishedAt);
    return new Intl.DateTimeFormat(props.lang === "pt" ? "pt-BR" : "en-US", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(dt);
  } catch {
    return "";
  }
});

const uiCopy = computed(() =>
  props.lang === "pt"
    ? {
        newBadge: "Nova versão",
        close: "Fechar",
        downloadPrimary:
          props.platform === "android"
            ? "Baixar Android"
            : props.platform === "windows"
              ? "Baixar Windows"
              : "Baixar",
        portable: "Portable",
        android: "Android",
        server: "Server",
        viewGithub: "GitHub",
        emptyNote: "Confira todos os arquivos e mudanças desta versão no GitHub.",
      }
    : {
        newBadge: "New",
        close: "Close",
        downloadPrimary:
          props.platform === "android"
            ? "Download Android"
            : props.platform === "windows"
              ? "Download Windows"
              : "Download",
        portable: "Portable",
        android: "Android",
        server: "Server",
        viewGithub: "GitHub",
        emptyNote: "View all release files and notes on GitHub.",
      },
);

const primaryHref = computed(() => {
  if (props.platform === "android") return androidDownloadUrl.value;
  return windowsDownloadUrl.value;
});

function onDownloadClick() {
  markReleaseSeen(release.value.tag);
}

function onKeydown(ev: KeyboardEvent) {
  if (ev.key === "Escape" && modalOpen.value) {
    closeReleaseModal();
  }
}

watch(modalOpen, (open) => {
  if (typeof document === "undefined") return;
  document.documentElement.style.overflow = open ? "hidden" : "";
});

onMounted(() => {
  window.addEventListener("keydown", onKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeydown);
  if (typeof document !== "undefined") {
    document.documentElement.style.overflow = "";
  }
});
</script>

<template>
  <Teleport to="body">
    <Transition name="rm-fade">
      <div
        v-if="modalOpen"
        class="rm-layer"
        role="dialog"
        aria-modal="true"
        :aria-label="release.name"
      >
        <div class="rm-scrim" aria-hidden="true" @click="closeReleaseModal" />
        <section class="rm-dialog">
          <!-- CLEAN TRANSLUCENT WALUNA HEADER -->
          <header class="rm-head">
            <div class="rm-version-row">
              <span class="rm-tag">{{ release.tag }}</span>
              <span v-if="hasUnreadRelease" class="rm-new-pill">
                <span class="rm-new-dot" aria-hidden="true" />
                <span>{{ uiCopy.newBadge }}</span>
              </span>
            </div>

            <button
              type="button"
              class="rm-close"
              :aria-label="uiCopy.close"
              @click="closeReleaseModal"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>

            <h2 class="rm-title">{{ release.name }}</h2>
            <p v-if="formattedDate" class="rm-date">{{ formattedDate }}</p>
          </header>

          <!-- AIRY SCROLLABLE CHANGELOG WITH PARSED ICONS -->
          <div class="rm-body-wrap">
            <div class="rm-body">
              <template v-if="parsedSections.length">
                <article
                  v-for="(sec, idx) in parsedSections"
                  :key="idx"
                  class="rm-section"
                >
                  <div v-if="sec.titleHtml" class="rm-sec-head">
                    <span class="rm-sec-icon" :class="`is-${sec.icon}`" aria-hidden="true">
                      <svg viewBox="0 0 24 24">
                        <template v-if="sec.icon === 'mobile'">
                          <rect x="6" y="3" width="12" height="18" rx="2.5" />
                          <path d="M10.5 17.5h3" />
                        </template>
                        <template v-else-if="sec.icon === 'bolt'">
                          <polygon points="13 2 4 14 12 14 11 22 20 10 12 10 13 2" />
                        </template>
                        <template v-else-if="sec.icon === 'desktop'">
                          <rect x="3" y="4" width="18" height="12" rx="2" />
                          <path d="M8 20h8" />
                          <path d="M12 16v4" />
                        </template>
                        <template v-else-if="sec.icon === 'docs'">
                          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                        </template>
                        <template v-else-if="sec.icon === 'code'">
                          <path d="m8 8-4 4 4 4" />
                          <path d="m16 8 4 4-4 4" />
                          <path d="m13.5 5-3 14" />
                        </template>
                        <template v-else-if="sec.icon === 'shield'">
                          <path d="M12 3 5 6v6c0 4.5 3 7.8 7 9 4-1.2 7-4.5 7-9V6l-7-3z" />
                        </template>
                        <template v-else-if="sec.icon === 'fix'">
                          <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.3 2.3-3-3 2.3-2.3z" />
                        </template>
                        <template v-else>
                          <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
                        </template>
                      </svg>
                    </span>
                    <h3 class="rm-sec-title" v-html="sec.titleHtml" />
                  </div>

                  <p
                    v-for="(p, pIdx) in sec.intro"
                    :key="`p-${pIdx}`"
                    class="rm-paragraph"
                    v-html="p"
                  />
                  <ul v-if="sec.items.length" class="rm-list">
                    <li
                      v-for="(item, iIdx) in sec.items"
                      :key="`i-${iIdx}`"
                      class="rm-item"
                    >
                      <span class="rm-item-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24">
                          <template v-if="item.icon === 'server'">
                            <rect x="4" y="4.5" width="16" height="6" rx="1.5" />
                            <rect x="4" y="13.5" width="16" height="6" rx="1.5" />
                            <circle cx="8" cy="7.5" r="0.8" fill="currentColor" stroke="none" />
                            <circle cx="8" cy="16.5" r="0.8" fill="currentColor" stroke="none" />
                          </template>
                          <template v-else-if="item.icon === 'network'">
                            <path d="M5 12.55a11 11 0 0 1 14 0" />
                            <path d="M8.5 16.1a6 6 0 0 1 7 0" />
                            <circle cx="12" cy="19.5" r="1" fill="currentColor" stroke="none" />
                          </template>
                          <template v-else-if="item.icon === 'shield'">
                            <path d="M12 3 5 6v6c0 4.5 3 7.8 7 9 4-1.2 7-4.5 7-9V6l-7-3z" />
                            <path d="m9.5 12 1.7 1.7 3.5-3.5" />
                          </template>
                          <template v-else-if="item.icon === 'bolt'">
                            <polygon points="13 2 4 14 12 14 11 22 20 10 12 10 13 2" />
                          </template>
                          <template v-else-if="item.icon === 'sliders'">
                            <line x1="4" y1="7" x2="20" y2="7" />
                            <line x1="4" y1="17" x2="20" y2="17" />
                            <circle cx="9" cy="7" r="2" />
                            <circle cx="15" cy="17" r="2" />
                          </template>
                          <template v-else-if="item.icon === 'users'">
                            <path d="M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20" />
                            <circle cx="10" cy="8.5" r="3.2" />
                            <path d="M20 20v-1.5a3.5 3.5 0 0 0-2.5-3.3" />
                            <path d="M15.5 5.4a3.2 3.2 0 0 1 0 6.2" />
                          </template>
                          <template v-else-if="item.icon === 'play'">
                            <polygon points="7 5 19 12 7 19 7 5" />
                          </template>
                          <template v-else-if="item.icon === 'sync'">
                            <path d="M21 12a9 9 0 0 0-15.5-6.2L3 8" />
                            <path d="M3 4v4h4" />
                            <path d="M3 12a9 9 0 0 0 15.5 6.2L21 16" />
                            <path d="M21 20v-4h-4" />
                          </template>
                          <template v-else-if="item.icon === 'code'">
                            <path d="m8 8-4 4 4 4" />
                            <path d="m16 8 4 4-4 4" />
                          </template>
                          <template v-else-if="item.icon === 'docs'">
                            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
                          </template>
                          <template v-else-if="item.icon === 'fix'">
                            <path d="M20 6 9 17l-5-5" />
                          </template>
                          <template v-else-if="item.icon === 'mobile'">
                            <rect x="6" y="3" width="12" height="18" rx="2.5" />
                            <path d="M10.5 17.5h3" />
                          </template>
                          <template v-else>
                            <path d="M12 4l1.5 4.5L18 10l-4.5 1.5L12 16l-1.5-4.5L6 10l4.5-1.5L12 4z" />
                          </template>
                        </svg>
                      </span>
                      <span class="rm-item-text" v-html="item.html" />
                    </li>
                  </ul>
                </article>
              </template>
              <p v-else class="rm-paragraph">{{ uiCopy.emptyNote }}</p>
            </div>
          </div>

          <!-- CLEAN DIRECT DOWNLOAD BAR WITH ICONS -->
          <footer class="rm-foot">
            <div class="rm-downloads">
              <a
                class="rm-btn-primary"
                :href="primaryHref"
                target="_blank"
                rel="noreferrer"
                @click="onDownloadClick"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 4v11" />
                  <path d="m7.5 10.5 4.5 4.5 4.5-4.5" />
                  <path d="M5 19h14" />
                </svg>
                <span>{{ uiCopy.downloadPrimary }}</span>
              </a>

              <a
                v-if="release.windowsPortableUrl && platform !== 'android'"
                class="rm-btn-ghost"
                :href="release.windowsPortableUrl"
                target="_blank"
                rel="noreferrer"
                @click="onDownloadClick"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 7h16v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7z" />
                  <path d="M2 5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v2H2V5z" />
                  <path d="M10 12h4" />
                </svg>
                <span>{{ uiCopy.portable }}</span>
              </a>

              <a
                v-if="release.androidUrl && platform !== 'android'"
                class="rm-btn-ghost"
                :href="release.androidUrl"
                target="_blank"
                rel="noreferrer"
                @click="onDownloadClick"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="6" y="3" width="12" height="18" rx="2.5" />
                  <path d="M10.5 17.5h3" />
                </svg>
                <span>{{ uiCopy.android }}</span>
              </a>

              <a
                v-if="release.androidServerUrl"
                class="rm-btn-ghost"
                :href="release.androidServerUrl"
                target="_blank"
                rel="noreferrer"
                @click="onDownloadClick"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="4" y="5" width="16" height="5.5" rx="1.5" />
                  <rect x="4" y="13.5" width="16" height="5.5" rx="1.5" />
                </svg>
                <span>{{ uiCopy.server }}</span>
              </a>
            </div>

            <a
              class="rm-gh-link"
              :href="release.url"
              target="_blank"
              rel="noreferrer"
              @click="onDownloadClick"
            >
              <svg class="rm-fill-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.1.78-.25.78-.55v-2.1c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.16-1.18 3.16-1.18.63 1.58.24 2.75.12 3.04.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14v3.18c0 .31.21.66.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
              </svg>
              <span>{{ uiCopy.viewGithub }}</span>
            </a>
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.rm-layer {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: grid;
  place-items: center;
  padding: 20px;
}

.rm-scrim {
  position: absolute;
  inset: 0;
  background: rgba(5, 5, 8, 0.34);
  backdrop-filter: blur(2.5px);
  -webkit-backdrop-filter: blur(2.5px);
}

.rm-dialog {
  position: relative;
  z-index: 1;
  width: min(568px, 100%);
  max-height: min(82vh, 700px);
  display: flex;
  flex-direction: column;
  border-radius: 22px;
  background: rgba(13, 13, 18, 0.64);
  backdrop-filter: blur(28px) saturate(135%);
  -webkit-backdrop-filter: blur(28px) saturate(135%);
  color: var(--w-ink);
  font-family: var(--w-font-sans);
  box-shadow: 0 36px 96px -18px rgba(0, 0, 0, 0.85), 0 12px 32px -12px rgba(0, 0, 0, 0.55);
}

.rm-head {
  position: relative;
  padding: 24px 28px 16px;
  border-radius: 22px 22px 0 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  background: rgba(255, 255, 255, 0.025);
  flex-shrink: 0;
}

.rm-version-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.rm-tag {
  padding: 4px 11px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.07);
  font-family: var(--w-font-mono);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--w-ink);
}

.rm-new-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.06);
  font-family: var(--w-font-display);
  font-size: 11px;
  font-weight: 500;
  color: var(--w-ink);
}

.rm-new-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: #f4f4f5;
}

.rm-close {
  position: absolute;
  top: 16px;
  right: 16px;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--w-ink-subtle);
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;
}

.rm-close:hover {
  background: rgba(255, 255, 255, 0.08);
  color: var(--w-ink);
}

.rm-close svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.9;
  stroke-linecap: round;
}

.rm-title {
  margin: 0;
  font-family: var(--w-font-display);
  font-size: 21px;
  font-weight: 600;
  letter-spacing: -0.025em;
  line-height: 1.25;
  color: var(--w-ink);
}

.rm-date {
  margin: 4px 0 0;
  font-size: 12.5px;
  color: var(--w-ink-subtle);
}

/* Open airy body with inset scrollbar (zero nested dark cards!) */
.rm-body-wrap {
  flex: 1;
  min-height: 0;
  padding: 14px 8px 14px 28px;
  display: flex;
  flex-direction: column;
}

.rm-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-right: 18px;
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.rm-body::-webkit-scrollbar {
  width: 5px;
}

.rm-body::-webkit-scrollbar-track {
  background: transparent;
  margin: 6px 0;
}

.rm-body::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.14);
  border-radius: 999px;
}

.rm-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.rm-sec-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.rm-sec-icon {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.08);
  color: var(--w-ink);
  flex-shrink: 0;
}

.rm-sec-icon.is-mobile {
  background: rgba(125, 211, 252, 0.13);
  color: #7dd3fc;
}

.rm-sec-icon.is-bolt {
  background: rgba(252, 211, 77, 0.13);
  color: #fcd34d;
}

.rm-sec-icon.is-desktop {
  background: rgba(196, 181, 253, 0.13);
  color: #c4b5fd;
}

.rm-sec-icon.is-docs {
  background: rgba(110, 231, 183, 0.13);
  color: #6ee7b7;
}

.rm-sec-icon.is-code {
  background: rgba(165, 180, 252, 0.13);
  color: #a5b4fc;
}

.rm-sec-icon.is-shield {
  background: rgba(94, 234, 212, 0.13);
  color: #5eead4;
}

.rm-sec-icon.is-fix {
  background: rgba(252, 165, 165, 0.13);
  color: #fca5a5;
}

.rm-sec-icon svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.85;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.rm-sec-title {
  margin: 0;
  font-family: var(--w-font-display);
  font-size: 14.5px;
  font-weight: 600;
  letter-spacing: -0.015em;
  line-height: 1.35;
  color: var(--w-ink);
}

.rm-sec-title :deep(.rm-code) {
  padding: 1px 6px;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.08);
  font-family: var(--w-font-mono);
  font-size: 12px;
  font-weight: 500;
  color: #f4f4f5;
}

.rm-paragraph {
  margin: 0;
  font-size: 13px;
  line-height: 1.65;
  color: #b8b8c2;
}

.rm-list {
  margin: 0;
  padding: 0 0 0 6px;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.rm-item {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  font-size: 13px;
  line-height: 1.64;
  color: #c6c6d0;
}

.rm-item-icon {
  display: inline-grid;
  place-items: center;
  width: 22px;
  height: 22px;
  margin-top: 1px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.05);
  color: rgba(244, 244, 245, 0.68);
  flex-shrink: 0;
}

.rm-item-icon svg {
  width: 12.5px;
  height: 12.5px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.85;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.rm-item-text {
  flex: 1;
  min-width: 0;
}

.rm-list :deep(strong),
.rm-paragraph :deep(strong) {
  font-weight: 600;
  color: var(--w-ink);
}

.rm-list :deep(.rm-code),
.rm-paragraph :deep(.rm-code) {
  padding: 1px 5px;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.07);
  font-family: var(--w-font-mono);
  font-size: 11.5px;
  color: #e4e4e7;
}

.rm-list :deep(.rm-tag-chip) {
  padding: 1px 5px;
  border-radius: 5px;
  font-family: var(--w-font-mono);
  font-size: 11px;
  font-weight: 600;
}

.rm-list :deep(.rm-tag-chip.is-ok) {
  background: rgba(52, 211, 153, 0.14);
  color: #6ee7b7;
}

.rm-list :deep(.rm-tag-chip.is-info) {
  background: rgba(56, 189, 248, 0.14);
  color: #7dd3fc;
}

.rm-list :deep(.rm-tag-chip.is-net) {
  background: rgba(167, 139, 250, 0.15);
  color: #c4b5fd;
}

.rm-list :deep(.rm-tag-chip.is-src) {
  background: rgba(251, 191, 36, 0.14);
  color: #fcd34d;
}

.rm-list :deep(.rm-tag-chip.is-warn) {
  background: rgba(250, 204, 21, 0.14);
  color: #fde047;
}

.rm-list :deep(.rm-tag-chip.is-err) {
  background: rgba(248, 113, 113, 0.15);
  color: #fca5a5;
}

.rm-list :deep(.rm-link),
.rm-paragraph :deep(.rm-link) {
  color: var(--w-ink);
  text-decoration: underline;
  text-decoration-color: rgba(244, 244, 245, 0.3);
  text-underline-offset: 3px;
}

.rm-foot {
  flex-shrink: 0;
  padding: 14px 26px 18px;
  border-radius: 0 0 22px 22px;
  background: rgba(255, 255, 255, 0.03);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.rm-downloads {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.rm-btn-primary,
.rm-btn-ghost {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 36px;
  padding: 0 15px;
  border-radius: 9px;
  font-family: var(--w-font-display);
  font-size: 12.5px;
  font-weight: 600;
  text-decoration: none !important;
  transition: background-color 140ms ease, transform 140ms ease, color 140ms ease;
}

.rm-btn-primary {
  background: var(--w-cta-bg);
  color: var(--w-cta-ink) !important;
}

.rm-btn-primary:hover {
  background: var(--w-cta-hover);
  transform: translateY(-1px);
}

.rm-btn-primary svg,
.rm-btn-ghost svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.9;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.rm-btn-ghost {
  background: rgba(255, 255, 255, 0.06);
  color: var(--w-ink-muted) !important;
  font-weight: 500;
}

.rm-btn-ghost:hover {
  background: rgba(255, 255, 255, 0.11);
  color: var(--w-ink) !important;
}

.rm-gh-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 8px;
  font-family: var(--w-font-display);
  font-size: 12px;
  font-weight: 500;
  color: var(--w-ink-muted) !important;
  text-decoration: none !important;
  transition: color 140ms ease, background-color 140ms ease;
}

.rm-gh-link:hover {
  color: var(--w-ink) !important;
  background: rgba(255, 255, 255, 0.06);
}

.rm-fill-icon {
  width: 14px;
  height: 14px;
  fill: currentColor;
}

.rm-fade-enter-active,
.rm-fade-leave-active {
  transition: opacity 240ms ease;
}

.rm-fade-enter-active .rm-scrim,
.rm-fade-leave-active .rm-scrim {
  transition: opacity 220ms ease;
}

.rm-fade-enter-active .rm-dialog,
.rm-fade-leave-active .rm-dialog {
  transition: opacity 220ms ease, transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.rm-fade-enter-from .rm-scrim,
.rm-fade-leave-to .rm-scrim {
  opacity: 0;
}

.rm-fade-enter-from .rm-dialog,
.rm-fade-leave-to .rm-dialog {
  opacity: 0;
  transform: translateY(10px) scale(0.97);
}

@media (max-width: 600px) {
  .rm-layer {
    padding: 12px;
  }

  .rm-head {
    padding: 20px 18px 14px;
  }

  .rm-body-wrap {
    padding: 12px 6px 12px 18px;
  }

  .rm-list {
    padding-left: 0;
  }

  .rm-foot {
    padding: 12px 16px 16px;
    flex-direction: column;
    align-items: stretch;
  }

  .rm-downloads {
    width: 100%;
  }

  .rm-btn-primary {
    flex: 1;
    justify-content: center;
  }

  .rm-gh-link {
    justify-content: center;
  }
}
</style>
