<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vitepress";
import gsap from "gsap";

const route = useRoute();
const progressPct = ref(0);
const isHome = computed(
  () => route.path === "/" || route.path === "/index.html",
);

const COLLAPSED_HEIGHT = 360;
const COLLAPSE_LINE_THRESHOLD = 24;

const LANG_META: Record<string, { label: string; color: string; icon: string }> = {
  json: {
    label: "JSON",
    color: "#fbbf24",
    icon: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M5.5 3C4 3 4 4.2 4 5.2v1.3C4 7.4 3.2 8 2.5 8c.7 0 1.5.6 1.5 1.5v1.3c0 1 0 2.2 1.5 2.2M10.5 3c1.5 0 1.5 1.2 1.5 2.2v1.3c0 .9.8 1.5 1.5 1.5-.7 0-1.5.6-1.5 1.5v1.3c0 1 0 2.2-1.5 2.2"/></svg>`,
  },
  js: {
    label: "JavaScript",
    color: "#facc15",
    icon: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"><path d="M6.5 4.5v5.5a1.5 1.5 0 0 1-3 0"/><path d="M12.5 5.7a1.7 1.7 0 0 0-3 .5c0 1.8 3.2 1.2 3.2 3.4a1.8 1.8 0 0 1-3.3 1"/></svg>`,
  },
  javascript: {
    label: "JavaScript",
    color: "#facc15",
    icon: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"><path d="M6.5 4.5v5.5a1.5 1.5 0 0 1-3 0"/><path d="M12.5 5.7a1.7 1.7 0 0 0-3 .5c0 1.8 3.2 1.2 3.2 3.4a1.8 1.8 0 0 1-3.3 1"/></svg>`,
  },
  ts: {
    label: "TypeScript",
    color: "#60a5fa",
    icon: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"><path d="M3 5h5M5.5 5v6.5"/><path d="M12.8 6a1.6 1.6 0 0 0-2.8.5c0 1.7 3 1.2 3 3.2a1.7 1.7 0 0 1-3.1.9"/></svg>`,
  },
  lua: {
    label: "Lua 5.4",
    color: "#60a5fa",
    icon: `<svg viewBox="0 0 24 24" aria-hidden="true"><defs><mask id="w-lua-cut"><rect width="24" height="24" fill="white"/><circle cx="14.5" cy="9.5" r="2.2" fill="black"/></mask></defs><circle cx="11.5" cy="12.5" r="9.6" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2.4 2.4" opacity="0.48"/><circle cx="11.5" cy="12.5" r="7.2" fill="currentColor" mask="url(#w-lua-cut)"/><circle cx="19.6" cy="4.4" r="2.1" fill="currentColor"/></svg>`,
  },
  bash: {
    label: "Bash",
    color: "#4ade80",
    icon: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m3.5 5 3 3-3 3"/><path d="M8.5 11.5h4"/></svg>`,
  },
  sh: {
    label: "Shell",
    color: "#4ade80",
    icon: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m3.5 5 3 3-3 3"/><path d="M8.5 11.5h4"/></svg>`,
  },
  powershell: {
    label: "PowerShell",
    color: "#38bdf8",
    icon: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m4 4.5 3.5 3.5L4 11.5"/><path d="M8.5 11.5h3.5"/></svg>`,
  },
  md: {
    label: "Markdown",
    color: "#d4d4d8",
    icon: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 11.5v-7l3 3.5 3-3.5v7"/><path d="M12.5 4.5v7m0 0-2-2m2 2 2-2"/></svg>`,
  },
  html: {
    label: "HTML",
    color: "#fb923c",
    icon: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="m5.5 4.5-3 3.5 3 3.5M10.5 4.5l3 3.5-3 3.5"/></svg>`,
  },
  css: {
    label: "CSS",
    color: "#a78bfa",
    icon: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="m5.5 4.5-3 3.5 3 3.5M10.5 4.5l3 3.5-3 3.5"/></svg>`,
  },
};

function getLangMeta(rawLang: string) {
  const key = rawLang.toLowerCase();
  if (LANG_META[key]) return LANG_META[key];
  return {
    label: rawLang ? rawLang.toUpperCase() : "Code",
    color: "#a1a1aa",
    icon: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"><path d="m5.5 4.5-3 3.5 3 3.5M10.5 4.5l3 3.5-3 3.5"/></svg>`,
  };
}

function enhanceSingleBlock(block: HTMLElement) {
  if (block.dataset.walunaEnhanced === "1") return;
  const preEl = block.querySelector<HTMLElement>(":scope > pre");
  if (!preEl) return;

  block.dataset.walunaEnhanced = "1";

  const langClass = Array.from(block.classList).find((c) => c.startsWith("language-")) || "";
  const langKey = langClass.replace("language-", "");
  const meta = getLangMeta(langKey);

  const codeEl = preEl.querySelector("code");
  const rawText = codeEl?.textContent || "";
  const lineCount = Math.max(1, rawText.replace(/\n$/, "").split("\n").length);

  // 1. Create dedicated inner body wrapper so line numbers stay strictly INSIDE the box
  const body = document.createElement("div");
  body.className = "w-code-body";

  const lnWrapper = block.querySelector<HTMLElement>(":scope > .line-numbers-wrapper");
  if (lnWrapper) {
    body.appendChild(lnWrapper);
  }
  body.appendChild(preEl);

  // 2. Full-width borderless Waluna editor header
  const header = document.createElement("div");
  header.className = "w-code-head";
  header.innerHTML = `
    <div class="w-code-lang">
      <span class="w-code-icon" style="color:${meta.color}">${meta.icon}</span>
      <span class="w-code-label">${meta.label}</span>
      <span class="w-code-lines">${lineCount} ${lineCount === 1 ? "linha" : "linhas"}</span>
    </div>
    <div class="w-code-actions">
      <button type="button" class="w-code-btn w-wrap-btn" title="Alternar quebra de linha">Quebrar</button>
      <button type="button" class="w-code-btn w-copy-btn" title="Copiar código">Copiar</button>
    </div>
  `;

  const wrapBtn = header.querySelector<HTMLButtonElement>(".w-wrap-btn");
  const copyBtn = header.querySelector<HTMLButtonElement>(".w-copy-btn");

  wrapBtn?.addEventListener("click", () => {
    const wrapped = block.classList.toggle("w-is-wrapped");
    wrapBtn.classList.toggle("is-active", wrapped);
  });

  copyBtn?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(rawText);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = rawText;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    copyBtn.textContent = "Copiado";
    copyBtn.classList.add("is-copied");
    window.setTimeout(() => {
      copyBtn.textContent = "Copiar";
      copyBtn.classList.remove("is-copied");
    }, 1600);
  });

  block.appendChild(header);
  block.appendChild(body);

  // 3. Interactive click-to-highlight lines on line numbers
  if (lnWrapper) {
    const lineNumNodes = lnWrapper.querySelectorAll<HTMLElement>(".line-number");
    const codeLines = preEl.querySelectorAll<HTMLElement>("code > .line");
    lineNumNodes.forEach((numEl, idx) => {
      numEl.title = "Destacar linha";
      numEl.addEventListener("click", () => {
        numEl.classList.toggle("w-line-pinned");
        codeLines[idx]?.classList.toggle("w-line-pinned");
      });
    });
  }

  // 4. Bulletproof collapsible footer for long blocks (NEVER overlaps code lines!)
  if (lineCount > COLLAPSE_LINE_THRESHOLD && !block.closest(".vp-code-group")) {
    body.classList.add("w-collapsible", "w-is-collapsed");
    body.style.maxHeight = `${COLLAPSED_HEIGHT}px`;

    const fade = document.createElement("div");
    fade.className = "w-code-fade";
    body.appendChild(fade);

    const footer = document.createElement("div");
    footer.className = "w-code-footer";
    const expandBtn = document.createElement("button");
    expandBtn.type = "button";
    expandBtn.className = "w-code-expand-btn";
    expandBtn.setAttribute("aria-expanded", "false");
    expandBtn.innerHTML = `<span>Mostrar tudo (${lineCount} linhas)</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>`;

    let timer: number | undefined;
    expandBtn.addEventListener("click", () => {
      window.clearTimeout(timer);
      const isCurrentlyCollapsed = body.classList.contains("w-is-collapsed");

      if (isCurrentlyCollapsed) {
        const targetHeight = body.scrollHeight;
        body.classList.remove("w-is-collapsed");
        body.style.maxHeight = `${targetHeight}px`;
        expandBtn.setAttribute("aria-expanded", "true");
        expandBtn.classList.add("is-open");
        expandBtn.innerHTML = `<span>Recolher</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>`;
        timer = window.setTimeout(() => {
          if (!body.classList.contains("w-is-collapsed")) {
            body.style.maxHeight = "none";
          }
        }, 320);
      } else {
        body.style.maxHeight = `${body.scrollHeight}px`;
        void body.offsetHeight; // force layout before collapsing smoothly
        body.classList.add("w-is-collapsed");
        body.style.maxHeight = `${COLLAPSED_HEIGHT}px`;
        expandBtn.setAttribute("aria-expanded", "false");
        expandBtn.classList.remove("is-open");
        expandBtn.innerHTML = `<span>Mostrar tudo (${lineCount} linhas)</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>`;
      }
    });

    footer.appendChild(expandBtn);
    block.appendChild(footer);
  }
}

const SIDEBAR_ICONS: Array<{ match: string; svg: string }> = [
  {
    match: "/guide/getting-started",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M5 19h14"/></svg>`,
  },
  {
    match: "/guide/marketplace",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><path d="M16.75 13.5v6.5M13.5 16.75h6.5"/></svg>`,
  },
  {
    match: "/guide/mobile",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="3" width="12" height="18" rx="2.5"/><path d="M10.5 17.5h3"/></svg>`,
  },
  {
    match: "/guide/profiles-and-sync",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.5" r="3.5"/><path d="M5.5 19a6.5 6.5 0 0 1 13 0"/></svg>`,
  },
  {
    match: "/guide/troubleshooting",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.6 2.6 0 0 1 5 .9c0 1.7-2.5 2-2.5 3.6"/><circle cx="12" cy="17.3" r="0.7" fill="currentColor" stroke="none"/></svg>`,
  },
  {
    match: "/sources/guide",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m8 8-4 4 4 4"/><path d="m16 8 4 4-4 4"/><path d="m13.5 5-3 14"/></svg>`,
  },
  {
    match: "/plugins/overview",
    svg: `<svg viewBox="0 0 24 24"><defs><mask id="w-sb-lua"><rect width="24" height="24" fill="white"/><circle cx="14.5" cy="9.5" r="2.2" fill="black"/></mask></defs><circle cx="11.5" cy="12.5" r="9.4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2.4 2.4" opacity="0.45"/><circle cx="11.5" cy="12.5" r="7" fill="currentColor" mask="url(#w-sb-lua)"/><circle cx="19.5" cy="4.5" r="2" fill="currentColor"/></svg>`,
  },
  {
    match: "/guides/marketplace-publish",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V5"/><path d="m7.5 9.5 4.5-4.5 4.5 4.5"/><path d="M5 19h14"/></svg>`,
  },
  {
    match: "/guides/debug-publish",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>`,
  },
  {
    match: "/reference/apis",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
  },
  {
    match: "/architecture",
    svg: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 3 3 8 12 13 21 8 12 3"/><polyline points="3 12.5 12 17.5 21 12.5"/><polyline points="3 17 12 22 21 17"/></svg>`,
  },
];

function enhanceSidebarIcons() {
  if (typeof document === "undefined" || isHome.value) return;
  const links = document.querySelectorAll<HTMLAnchorElement>(".VPSidebarItem.level-1 a.link");
  links.forEach((link) => {
    if (link.dataset.walunaIcon === "1") return;
    const href = link.getAttribute("href") || "";
    const found = SIDEBAR_ICONS.find((entry) => href.includes(entry.match));
    if (!found) return;
    link.dataset.walunaIcon = "1";
    const span = document.createElement("span");
    span.className = "w-sb-icon";
    span.setAttribute("aria-hidden", "true");
    span.innerHTML = found.svg;
    link.prepend(span);
  });
}

function enhanceCodeBlocks() {
  if (typeof document === "undefined" || isHome.value) return;
  const blocks = document.querySelectorAll<HTMLElement>(".vp-doc div[class*='language-']");
  blocks.forEach(enhanceSingleBlock);
  enhanceSidebarIcons();
}

function animateDocEntry() {
  if (typeof window === "undefined" || isHome.value) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const doc = document.querySelector<HTMLElement>(".vp-doc");
  if (!doc) return;
  gsap.fromTo(
    doc,
    { opacity: 0, y: 12 },
    { opacity: 1, y: 0, duration: 0.32, ease: "power2.out", clearProps: "transform,opacity" },
  );
}

let scrollRaf = 0;
function updateScrollProgress() {
  if (scrollRaf) return;
  scrollRaf = window.requestAnimationFrame(() => {
    scrollRaf = 0;
    if (typeof window === "undefined" || isHome.value) {
      progressPct.value = 0;
      return;
    }
    const max = document.documentElement.scrollHeight - window.innerHeight;
    progressPct.value = max > 0 ? Math.min(100, Math.max(0, (window.scrollY / max) * 100)) : 0;
  });
}

let observer: MutationObserver | null = null;
function attachObserver() {
  observer?.disconnect();
  if (typeof document === "undefined" || isHome.value) return;
  const target = document.querySelector(".VPContent");
  if (!target) return;
  observer = new MutationObserver(() => {
    enhanceCodeBlocks();
  });
  observer.observe(target, { childList: true, subtree: true });
}

async function runEnhancements() {
  await nextTick();
  window.requestAnimationFrame(() => {
    enhanceCodeBlocks();
    animateDocEntry();
    updateScrollProgress();
    attachObserver();
  });
}

watch(
  () => route.path,
  () => {
    void runEnhancements();
  },
);

onMounted(() => {
  window.addEventListener("scroll", updateScrollProgress, { passive: true });
  void runEnhancements();
});

onBeforeUnmount(() => {
  window.removeEventListener("scroll", updateScrollProgress);
  if (scrollRaf) window.cancelAnimationFrame(scrollRaf);
  observer?.disconnect();
});
</script>

<template>
  <div
    v-if="!isHome"
    class="wiki-read-progress"
    aria-hidden="true"
    :style="{ transform: `scaleX(${progressPct / 100})` }"
  />
</template>
