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
      <span>Documentação oficial do Waluna</span>
      <span aria-hidden="true">·</span>
      <a href="https://github.com/kyl8/waluna" target="_blank" rel="noreferrer">GitHub</a>
      <span aria-hidden="true">·</span>
      <a href="https://github.com/kyl8/waluna-extensions" target="_blank" rel="noreferrer">waluna-extensions</a>
      <span aria-hidden="true">·</span>
      <a :href="withBase('/llms.txt')" target="_blank">llms.txt</a>
      <span aria-hidden="true">·</span>
      <a :href="withBase('/llms-full.txt')" target="_blank">llms-full.txt</a>
    </div>
  </footer>
</template>
