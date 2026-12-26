<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vitepress";
import gsap from "gsap";

const route = useRoute();
const progressPct = ref(0);
const isHome = computed(
  () => route.path === "/" || route.path === "/index.html",
);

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
    color: "#7dd3fc",
    icon: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45"><circle cx="7.5" cy="8.5" r="4.5"/><circle cx="12.5" cy="3.5" r="1.4" fill="currentColor" stroke="none"/></svg>`,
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

function enhanceCodeBlocks() {
  if (typeof document === "undefined" || isHome.value) return;
  const blocks = document.querySelectorAll<HTMLElement>(".vp-doc div[class*='language-']");

  blocks.forEach((block) => {
    if (block.dataset.walunaEnhanced === "1") return;
    block.dataset.walunaEnhanced = "1";

    const langClass = Array.from(block.classList).find((c) => c.startsWith("language-")) || "";
    const langKey = langClass.replace("language-", "");
    const meta = getLangMeta(langKey);

    const codeEl = block.querySelector("pre code");
    const rawText = codeEl?.textContent || "";
    const lineCount = Math.max(1, rawText.replace(/\n$/, "").split("\n").length);

    // Build clean borderless Waluna editor header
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

    block.prepend(header);

    // Align line-numbers gutter pixel-perfectly beneath the custom header
    const lnWrapper = block.querySelector<HTMLElement>(".line-numbers-wrapper");
    if (lnWrapper) {
      lnWrapper.style.top = `${header.offsetHeight}px`;
    }

    // Interactive line-click highlight on line numbers
    const lineNumNodes = block.querySelectorAll<HTMLElement>(".line-numbers-wrapper .line-number");
    const codeLines = block.querySelectorAll<HTMLElement>("pre code > .line");
    lineNumNodes.forEach((numEl, idx) => {
      numEl.title = "Destacar linha";
      numEl.addEventListener("click", () => {
        numEl.classList.toggle("w-line-pinned");
        codeLines[idx]?.classList.toggle("w-line-pinned");
      });
    });

    // Smooth auto-collapse for long code blocks (> 26 lines)
    if (lineCount > 26 && !block.closest(".vp-code-group")) {
      block.classList.add("w-collapsible", "w-is-collapsed");
      const expandBar = document.createElement("div");
      expandBar.className = "w-code-expand-wrap";
      const expandBtn = document.createElement("button");
      expandBtn.type = "button";
      expandBtn.className = "w-code-expand-btn";
      expandBtn.textContent = `Mostrar tudo (${lineCount} linhas)`;
      expandBtn.addEventListener("click", () => {
        const collapsed = block.classList.toggle("w-is-collapsed");
        expandBtn.textContent = collapsed
          ? `Mostrar tudo (${lineCount} linhas)`
          : "Recolher";
      });
      expandBar.appendChild(expandBtn);
      block.appendChild(expandBar);
    }
  });
}

function animateDocEntry() {
  if (typeof window === "undefined" || isHome.value) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const doc = document.querySelector<HTMLElement>(".vp-doc");
  if (!doc) return;
  gsap.fromTo(
    doc,
    { opacity: 0, y: 12 },
    { opacity: 1, y: 0, duration: 0.34, ease: "power2.out", clearProps: "transform,opacity" },
  );
}

function updateScrollProgress() {
  if (typeof window === "undefined" || isHome.value) {
    progressPct.value = 0;
    return;
  }
  const max = document.documentElement.scrollHeight - window.innerHeight;
  progressPct.value = max > 0 ? Math.min(100, Math.max(0, (window.scrollY / max) * 100)) : 0;
}

async function runEnhancements() {
  await nextTick();
  window.setTimeout(() => {
    enhanceCodeBlocks();
    animateDocEntry();
    updateScrollProgress();
  }, 40);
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
