<script setup lang="ts">
import { computed } from "vue";
import { useRoute, withBase } from "vitepress";

const route = useRoute();

const isHome = computed(
  () =>
    route.path === "/" ||
    route.path === "/index.html" ||
    route.path === "/en/" ||
    route.path === "/en/index.html",
);

const isEn = computed(() => route.path.startsWith("/en/"));
</script>

<template>
  <footer v-if="!isHome" class="site-credit">
    <div class="site-credit-inner">
      <a href="https://github.com/kyl8/waluna" target="_blank" rel="noreferrer">
        <svg class="fill-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.57.1.78-.25.78-.55v-2.1c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.16-1.18 3.16-1.18.63 1.58.24 2.75.12 3.04.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14v3.18c0 .31.21.66.79.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
        </svg>
        <span>GitHub</span>
      </a>
      <a href="https://github.com/kyl8/waluna-extensions" target="_blank" rel="noreferrer">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
          <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
          <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
          <path d="M16.75 13.5v6.5M13.5 16.75h6.5" />
        </svg>
        <span>{{ isEn ? "Extensions" : "Extensões" }}</span>
      </a>
      <a href="https://github.com/kyl8/waluna/releases" target="_blank" rel="noreferrer">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
          <circle cx="7" cy="7" r="1.2" />
        </svg>
        <span>Releases</span>
      </a>
      <a :href="withBase(isEn ? '/en/llms.txt' : '/llms.txt')" target="_blank">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
        </svg>
        <span>llms.txt</span>
      </a>
      <a :href="withBase(isEn ? '/en/llms-full.txt' : '/llms-full.txt')" target="_blank">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <path d="M8 13h8M8 17h5" />
        </svg>
        <span>llms-full.txt</span>
      </a>
    </div>

    <p class="site-credit-sig">
      <span>{{ isEn ? "Made with" : "Criado com" }}</span>
      <svg class="site-heart" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 21.35 10.55 20.03C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35Z" />
      </svg>
      <span>{{ isEn ? "by" : "por" }}</span>
      <a href="https://github.com/kyl8" target="_blank" rel="noreferrer" class="site-author">kyl</a>
    </p>
  </footer>
</template>
