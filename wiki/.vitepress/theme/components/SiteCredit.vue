<script setup lang="ts">
import { computed } from "vue";
import { useRoute, withBase } from "vitepress";

const route = useRoute();

const isHome = computed(
  () => route.path === "/" || route.path === "/index.html",
);
</script>

<template>
  <footer v-if="!isHome" class="site-credit">
    <div class="site-credit-inner">
      <a href="https://github.com/kyl8/waluna" target="_blank" rel="noreferrer">GitHub</a>
      <a href="https://github.com/kyl8/waluna-extensions" target="_blank" rel="noreferrer">Extensões</a>
      <a href="https://github.com/kyl8/waluna/releases" target="_blank" rel="noreferrer">Releases</a>
      <a :href="withBase('/llms.txt')" target="_blank">llms.txt</a>
      <a :href="withBase('/llms-full.txt')" target="_blank">llms-full.txt</a>
    </div>
  </footer>
</template>
