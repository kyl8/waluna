<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { useRoute } from "vitepress";

const route = useRoute();
const isEn = computed(() => route.path.startsWith("/en/"));

const props = defineProps<{
  type: "json" | "github" | "lua" | "js" | "copy" | "link";
  label: string;
  href?: string;
  copyText?: string;
}>();

const copied = ref(false);
let timer: number | undefined;

const isExternal = (href?: string) => Boolean(href && /^https?:\/\//i.test(href));

async function handleCopy() {
  const value = props.copyText || props.label;
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = value;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  copied.value = true;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    copied.value = false;
  }, 1600);
}

function handleAnchorClick(ev: MouseEvent) {
  if (!props.href?.startsWith("#")) return;
  const target = document.querySelector(props.href);
  if (target) {
    ev.preventDefault();
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    window.history.replaceState(null, "", props.href);
  }
}

onBeforeUnmount(() => {
  window.clearTimeout(timer);
});
</script>

<template>
  <button
    v-if="type === 'copy'"
    type="button"
    class="w-chip is-copy"
    :class="{ 'is-copied': copied }"
    :title="copied ? (isEn ? 'Copied' : 'Copiado') : `${isEn ? 'Copy' : 'Copiar'} ${copyText || label}`"
    @click="handleCopy"
  >
    <span class="w-chip-icon" aria-hidden="true">
      <svg v-if="copied" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
        <path d="m3.5 8.5 3 3 6-6.5" />
      </svg>
      <svg v-else viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.5" />
        <path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
      </svg>
    </span>
    <span class="w-chip-label is-mono">{{ copied ? (isEn ? "Copied" : "Copiado") : label }}</span>
  </button>

  <a
    v-else
    :href="href || '#'"
    :target="isExternal(href) ? '_blank' : undefined"
    :rel="isExternal(href) ? 'noreferrer' : undefined"
    class="w-chip"
    :data-type="type"
    @click="handleAnchorClick"
  >
    <span class="w-chip-icon" aria-hidden="true">
      <!-- JSON {} -->
      <svg v-if="type === 'json'" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round">
        <path d="M5.5 3C4 3 4 4.2 4 5.2v1.3C4 7.4 3.2 8 2.5 8c.7 0 1.5.6 1.5 1.5v1.3c0 1 0 2.2 1.5 2.2M10.5 3c1.5 0 1.5 1.2 1.5 2.2v1.3c0 .9.8 1.5 1.5 1.5-.7 0-1.5.6-1.5 1.5v1.3c0 1 0 2.2-1.5 2.2" />
      </svg>
      <!-- GitHub -->
      <svg v-else-if="type === 'github'" viewBox="0 0 24 24" fill="currentColor">
        <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.1.78-.25.78-.55v-2.1c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.16-1.18 3.16-1.18.63 1.58.24 2.75.12 3.04.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14v3.18c0 .31.21.66.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
      </svg>
      <!-- Official Lua -->
      <svg v-else-if="type === 'lua'" viewBox="0 0 24 24">
        <defs><mask id="w-chip-lua"><rect width="24" height="24" fill="white" /><circle cx="14.5" cy="9.5" r="2.2" fill="black" /></mask></defs>
        <circle cx="11.5" cy="12.5" r="9.4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2.4 2.4" opacity="0.45" />
        <circle cx="11.5" cy="12.5" r="7" fill="currentColor" mask="url(#w-chip-lua)" />
        <circle cx="19.5" cy="4.5" r="2" fill="currentColor" />
      </svg>
      <!-- JS -->
      <svg v-else-if="type === 'js'" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
        <path d="M6.5 4.5v5.5a1.5 1.5 0 0 1-3 0" />
        <path d="M12.5 5.7a1.7 1.7 0 0 0-3 .5c0 1.8 3.2 1.2 3.2 3.4a1.8 1.8 0 0 1-3.3 1" />
      </svg>
      <!-- Generic external/link -->
      <svg v-else viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M5 11 11 5" />
        <path d="M6 5h5v5" />
      </svg>
    </span>
    <span class="w-chip-label">{{ label }}</span>
  </a>
</template>

<style scoped>
.w-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  vertical-align: middle;
  padding: 2px 9px 2px 7px;
  margin: 0 2px;
  border: 0;
  border-radius: 7px;
  background: #17171f;
  color: var(--w-ink) !important;
  font-family: var(--w-font-display);
  font-size: 0.84em;
  font-weight: 500;
  line-height: 1.55;
  text-decoration: none !important;
  cursor: pointer;
  transition: background-color 140ms ease, transform 140ms ease, color 140ms ease;
}

.w-chip:hover {
  background: #23232f;
  transform: translateY(-1px);
}

.w-chip-icon {
  display: inline-grid;
  place-items: center;
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  color: #a1a1aa;
}

.w-chip-icon svg {
  width: 14px;
  height: 14px;
  display: block;
}

.w-chip[data-type="json"] .w-chip-icon {
  color: #fbbf24;
}

.w-chip[data-type="github"] .w-chip-icon {
  color: #f4f4f5;
}

.w-chip[data-type="lua"] .w-chip-icon {
  color: #60a5fa;
}

.w-chip[data-type="js"] .w-chip-icon {
  color: #facc15;
}

.w-chip.is-copied {
  background: rgba(52, 211, 153, 0.16);
  color: #6ee7b7 !important;
}

.w-chip.is-copied .w-chip-icon {
  color: #6ee7b7;
}

.w-chip-label.is-mono {
  font-family: var(--w-font-mono);
  font-size: 0.94em;
}
</style>
