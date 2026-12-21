<script setup lang="ts">
import { computed } from "vue";
import { useRoute } from "vitepress";

const route = useRoute();

const isHome = computed(
	() => route.path === "/" || route.path === "/index.html",
);
</script>

<template>
	<div v-if="!isHome" class="site-credit">
		<div class="site-credit-inner">
			<span>
				Inspirado por
				<a href="https://wotaku.wiki" target="_blank" rel="noreferrer">Wotaku</a>.
				Todo o crédito a eles.
			</span>
		</div>
	</div>
</template>
