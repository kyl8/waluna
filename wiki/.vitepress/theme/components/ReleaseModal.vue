<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, watch } from "vue";
import { useLatestRelease } from "../composables/useLatestRelease";

type Lang = "pt" | "en";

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

interface ChangelogSection {
  title: string;
  intro: string[];
  items: string[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function stripLeadingEmoji(text: string): string {
  return text
    .replace(/^[\p{Extended_Pictographic}\u2600-\u27BF\uFE0F\u200D\s]+/u, "")
    .trim();
}

function renderInlineMarkdown(raw: string): string {
  // Replace em/en-dashes cleanly & escape HTML before lightweight inline formatting
  const clean = raw.replace(/\s+[—–]\s+/g, ": ").replace(/[—–]/g, "-");
  let out = escapeHtml(clean);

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

  const ensureSection = (title: string) => {
    if (current && (current.items.length > 0 || current.intro.length > 0)) {
      sections.push(current);
    }
    current = { title, intro: [], items: [] };
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || /^---+$/.test(trimmed)) continue;

    // Skip trailing Downloads markdown section because we render real direct download buttons below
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

    // Top-level heading that duplicates the release title ("## Novidades do Waluna v0.1.14")
    if (/^#{1,2}\s+/.test(trimmed)) {
      const heading = stripLeadingEmoji(trimmed.replace(/^#{1,2}\s+/, ""));
      if (
        heading.toLowerCase().includes(release.value.tag.toLowerCase()) ||
        heading.toLowerCase().startsWith("novidades do waluna")
      ) {
        continue;
      }
      ensureSection(heading);
      continue;
    }

    if (/^###\s+/.test(trimmed)) {
      ensureSection(stripLeadingEmoji(trimmed.replace(/^###\s+/, "")));
      continue;
    }

    // Standalone bold heading line like "📱 **Modo Standalone Mobile**"
    const boldHeadingMatch = trimmed.match(
      /^[\p{Extended_Pictographic}\u2600-\u27BF\uFE0F\u200D\s]*\*\*([^*]+)\*\*\s*$/u,
    );
    if (boldHeadingMatch) {
      ensureSection(boldHeadingMatch[1].trim());
      continue;
    }

    // Bullet item
    if (/^[-*•]\s+/.test(trimmed)) {
      const itemText = trimmed.replace(/^[-*•]\s+/, "");
      if (!current) {
        current = { title: "", intro: [], items: [] };
      }
      current.items.push(renderInlineMarkdown(itemText));
      continue;
    }

    // Regular paragraph
    if (!current) {
      current = { title: "", intro: [], items: [] };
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
              : "Baixar agora",
        portable: "Portable (.zip)",
        android: "Android",
        server: "Waluna Server",
        viewGithub: "Ver no GitHub",
        emptyNote: "Confira todos os arquivos e mudanças desta versão no GitHub.",
      }
    : {
        newBadge: "New release",
        close: "Close",
        downloadPrimary:
          props.platform === "android"
            ? "Download Android"
            : props.platform === "windows"
              ? "Download Windows"
              : "Download now",
        portable: "Portable (.zip)",
        android: "Android",
        server: "Waluna Server",
        viewGithub: "View on GitHub",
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
        class="rm-backdrop"
        role="dialog"
        aria-modal="true"
        :aria-label="release.name"
        @click.self="closeReleaseModal"
      >
        <section class="rm-dialog">
          <!-- CLEAN CENTERED WALUNA MODAL HEADER -->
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

          <!-- SCROLLABLE CHANGELOG BODY WITH INSET SCROLLBAR -->
          <div class="rm-body-wrap">
            <div class="rm-body">
              <template v-if="parsedSections.length">
                <article
                  v-for="(sec, idx) in parsedSections"
                  :key="idx"
                  class="rm-section"
                >
                  <h3 v-if="sec.title" class="rm-sec-title">{{ sec.title }}</h3>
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
                      v-html="item"
                    />
                  </ul>
                </article>
              </template>
              <p v-else class="rm-paragraph">{{ uiCopy.emptyNote }}</p>
            </div>
          </div>

          <!-- DIRECT AUTO-UPDATED DOWNLOAD BAR -->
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
              <span>{{ uiCopy.viewGithub }}</span>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M7 17 17 7" />
                <path d="M8 7h9v9" />
              </svg>
            </a>
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.rm-backdrop {
  position: fixed;
  inset: 0;
  z-index: 120;
  display: grid;
  place-items: center;
  padding: 20px;
  background: rgba(5, 5, 7, 0.84);
}

.rm-dialog {
  position: relative;
  width: min(580px, 100%);
  max-height: min(84vh, 720px);
  display: flex;
  flex-direction: column;
  border-radius: 18px;
  background: #0e0e12;
  color: var(--w-ink);
  font-family: var(--w-font-sans);
  box-shadow: 0 38px 100px -20px rgba(0, 0, 0, 0.96), 0 12px 32px -10px rgba(0, 0, 0, 0.75);
  overflow: hidden;
}

.rm-head {
  position: relative;
  padding: 24px 28px 18px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  background: #121217;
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
  background: #1c1c24;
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
  background: rgba(244, 244, 245, 0.08);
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
  background: #1d1d26;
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
  margin: 5px 0 0;
  font-size: 12.5px;
  color: var(--w-ink-subtle);
}

/* Inset scroll container so rounded corners never clip the scrollbar */
.rm-body-wrap {
  flex: 1;
  min-height: 0;
  padding: 16px 8px 16px 26px;
  display: flex;
  flex-direction: column;
}

.rm-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-right: 16px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.rm-body::-webkit-scrollbar {
  width: 6px;
}

.rm-body::-webkit-scrollbar-track {
  background: transparent;
  margin: 4px 0;
}

.rm-body::-webkit-scrollbar-thumb {
  background: #272730;
  border-radius: 999px;
}

.rm-section {
  padding: 16px 18px;
  border-radius: 13px;
  background: #131318;
}

.rm-sec-title {
  margin: 0 0 10px;
  font-family: var(--w-font-display);
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.015em;
  color: var(--w-ink);
}

.rm-paragraph {
  margin: 0 0 8px;
  font-size: 13.5px;
  line-height: 1.65;
  color: #b8b8c2;
}

.rm-paragraph:last-child {
  margin-bottom: 0;
}

.rm-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.rm-list li {
  position: relative;
  padding-left: 16px;
  font-size: 13px;
  line-height: 1.62;
  color: #bcbcc6;
}

.rm-list li::before {
  content: "";
  position: absolute;
  left: 2px;
  top: 9px;
  width: 4px;
  height: 4px;
  border-radius: 999px;
  background: #71717a;
}

.rm-list :deep(strong),
.rm-paragraph :deep(strong) {
  font-weight: 600;
  color: var(--w-ink);
}

.rm-list :deep(.rm-code),
.rm-paragraph :deep(.rm-code) {
  padding: 1px 6px;
  border-radius: 5px;
  background: #1b1b23;
  font-family: var(--w-font-mono);
  font-size: 11.5px;
  color: #e4e4e7;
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
  padding: 14px 24px 18px;
  background: #121217;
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

.rm-btn-primary svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.rm-btn-ghost {
  background: #1a1a22;
  color: var(--w-ink-muted) !important;
  font-weight: 500;
}

.rm-btn-ghost:hover {
  background: #24242f;
  color: var(--w-ink) !important;
}

.rm-gh-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--w-font-display);
  font-size: 12px;
  font-weight: 500;
  color: var(--w-ink-subtle) !important;
  text-decoration: none !important;
  transition: color 140ms ease;
}

.rm-gh-link:hover {
  color: var(--w-ink) !important;
}

.rm-gh-link svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.rm-fade-enter-active,
.rm-fade-leave-active {
  transition: opacity 220ms ease;
}

.rm-fade-enter-active .rm-dialog,
.rm-fade-leave-active .rm-dialog {
  transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.rm-fade-enter-from,
.rm-fade-leave-to {
  opacity: 0;
}

.rm-fade-enter-from .rm-dialog,
.rm-fade-leave-to .rm-dialog {
  transform: translateY(10px) scale(0.97);
}

@media (max-width: 600px) {
  .rm-backdrop {
    padding: 12px;
  }

  .rm-head {
    padding: 20px 18px 16px;
  }

  .rm-body-wrap {
    padding: 14px 6px 14px 16px;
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
    padding-top: 4px;
  }
}
</style>
