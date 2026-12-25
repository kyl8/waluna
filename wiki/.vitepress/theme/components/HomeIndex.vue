<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref } from "vue";
import { withBase } from "vitepress";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

type Lang = "pt" | "en";

interface ReleaseInfo {
  tag: string;
  url: string;
  windowsUrl: string | null;
  androidUrl: string | null;
}

interface WindowAsset {
  src: string;
  label: string;
  alt: string;
}

interface DualScene {
  id: string;
  icon: "player" | "info" | "library" | "extensions";
  title: string;
  caption: string;
  align: "left" | "right";
  front: WindowAsset;
  back: WindowAsset;
}

interface CopyBundle {
  headlinePrimary: string;
  headlineSecondary: string;
  downloadWin: string;
  downloadAndroid: string;
  downloadDefault: string;
  wikiCta: string;
  heroAlt: string;
  swapHint: string;
  scenes: DualScene[];
  footer: {
    extensions: string;
    wiki: string;
    releases: string;
  };
}

const COPY: Record<Lang, CopyBundle> = {
  pt: {
    headlinePrimary: "Seus animes.",
    headlineSecondary: "Do seu jeito.",
    downloadWin: "Baixar para Windows",
    downloadAndroid: "Baixar para Android",
    downloadDefault: "Baixar Waluna",
    wikiCta: "Wiki",
    heroAlt: "Janela do Waluna Desktop exibindo a tela inicial",
    swapHint: "Clique na janela de trás para alternar",
    scenes: [
      {
        id: "player",
        icon: "player",
        title: "Player e miniplayer",
        caption: "Assista sem distrações, navegue pelos episódios e continue em janela flutuante.",
        align: "left",
        front: {
          src: "/screenshots/win-player-episodes.png",
          label: "Player e episódios",
          alt: "Player do Waluna com lista real de episódios e miniaturas",
        },
        back: {
          src: "/screenshots/win-continue-mini.png",
          label: "Continuar e miniplayer",
          alt: "Tela Continuar Assistindo com o miniplayer flutuante do Waluna",
        },
      },
      {
        id: "info",
        icon: "info",
        title: "Cada detalhe no lugar",
        caption: "Episódios, elenco, criadores e obras relacionadas reunidos com calma.",
        align: "right",
        front: {
          src: "/screenshots/win-info.png",
          label: "Página do anime",
          alt: "Página de informações de anime do Waluna",
        },
        back: {
          src: "/screenshots/win-info-details.png",
          label: "Elenco e criadores",
          alt: "Aba de detalhes com elenco, criadores e obras relacionadas",
        },
      },
      {
        id: "library",
        icon: "library",
        title: "Biblioteca e catálogo",
        caption: "Sua coleção sincronizada com o AniList ao lado do que está em alta.",
        align: "left",
        front: {
          src: "/screenshots/win-library.png",
          label: "Biblioteca",
          alt: "Biblioteca pessoal sincronizada no Waluna",
        },
        back: {
          src: "/screenshots/win-catalog.png",
          label: "Catálogo",
          alt: "Catálogo de animes em alta no Waluna",
        },
      },
      {
        id: "extensions",
        icon: "extensions",
        title: "Extensões e playground",
        caption: "Adicione novas fontes ou edite seu próprio código direto no app.",
        align: "right",
        front: {
          src: "/screenshots/win-marketplace.png",
          label: "Marketplace",
          alt: "Marketplace de extensões do Waluna",
        },
        back: {
          src: "/screenshots/win-playground.png",
          label: "Playground",
          alt: "Playground integrado para criar e editar extensões",
        },
      },
    ],
    footer: {
      extensions: "Extensões",
      wiki: "Wiki",
      releases: "Releases",
    },
  },
  en: {
    headlinePrimary: "Your anime.",
    headlineSecondary: "Your way.",
    downloadWin: "Download for Windows",
    downloadAndroid: "Download for Android",
    downloadDefault: "Download Waluna",
    wikiCta: "Docs",
    heroAlt: "Waluna Desktop window showing the home screen",
    swapHint: "Click the back window to swap",
    scenes: [
      {
        id: "player",
        icon: "player",
        title: "Player and miniplayer",
        caption: "Watch without distractions, browse episodes, and keep playing in a floating window.",
        align: "left",
        front: {
          src: "/screenshots/win-player-episodes.png",
          label: "Player and episodes",
          alt: "Waluna player window with real episode list and thumbnails",
        },
        back: {
          src: "/screenshots/win-continue-mini.png",
          label: "Continue and miniplayer",
          alt: "Continue Watching view with the real floating miniplayer",
        },
      },
      {
        id: "info",
        icon: "info",
        title: "Every detail in place",
        caption: "Episodes, cast, creators, and related titles gathered calmly.",
        align: "right",
        front: {
          src: "/screenshots/win-info.png",
          label: "Anime page",
          alt: "Waluna anime info page",
        },
        back: {
          src: "/screenshots/win-info-details.png",
          label: "Cast and creators",
          alt: "Anime details tab showing cast, creators, and related titles",
        },
      },
      {
        id: "library",
        icon: "library",
        title: "Library and catalog",
        caption: "Your AniList synced library right beside what is trending.",
        align: "left",
        front: {
          src: "/screenshots/win-library.png",
          label: "Library",
          alt: "Personal synced anime library in Waluna",
        },
        back: {
          src: "/screenshots/win-catalog.png",
          label: "Catalog",
          alt: "Trending anime catalog in Waluna",
        },
      },
      {
        id: "extensions",
        icon: "extensions",
        title: "Extensions and playground",
        caption: "Install community sources or edit your own code inside the app.",
        align: "right",
        front: {
          src: "/screenshots/win-marketplace.png",
          label: "Marketplace",
          alt: "Waluna extensions marketplace",
        },
        back: {
          src: "/screenshots/win-playground.png",
          label: "Playground",
          alt: "Built-in extension playground in Waluna",
        },
      },
    ],
    footer: {
      extensions: "Extensions",
      wiki: "Docs",
      releases: "Releases",
    },
  },
};

const rootRef = ref<HTMLElement | null>(null);
const lang = ref<Lang>("pt");
const detectedPlatform = ref<"windows" | "android" | "other">("other");

// false = front asset in front (default), true = back asset brought to front
const swapped = reactive<Record<string, boolean>>({
  player: false,
  info: false,
  library: false,
  extensions: false,
});

const userTouched = reactive<Record<string, boolean>>({
  player: false,
  info: false,
  library: false,
  extensions: false,
});

const deckRefs = new Map<string, HTMLElement>();

function setDeckRef(id: string, el: unknown) {
  if (el instanceof HTMLElement) {
    deckRefs.set(id, el);
  } else {
    deckRefs.delete(id);
  }
}

const release = ref<ReleaseInfo>({
  tag: "v0.1.14-beta",
  url: "https://github.com/kyl8/waluna/releases/latest",
  windowsUrl: null,
  androidUrl: null,
});

const t = computed(() => COPY[lang.value]);

const primaryCtaLabel = computed(() => {
  if (detectedPlatform.value === "android") return t.value.downloadAndroid;
  if (detectedPlatform.value === "windows") return t.value.downloadWin;
  return t.value.downloadDefault;
});

const primaryCtaUrl = computed(() => {
  if (detectedPlatform.value === "android" && release.value.androidUrl) {
    return release.value.androidUrl;
  }
  if (detectedPlatform.value === "windows" && release.value.windowsUrl) {
    return release.value.windowsUrl;
  }
  return release.value.url;
});

function setLang(next: Lang) {
  lang.value = next;
  try {
    localStorage.setItem("waluna_site_lang", next);
  } catch {
    // Ignore storage errors
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function applyDeckPose(id: string, isSwapped: boolean, align: "left" | "right", immediate = false) {
  const deck = deckRefs.get(id);
  if (!deck) return;
  const cardA = deck.querySelector<HTMLElement>('[data-slot="a"]');
  const cardB = deck.querySelector<HTMLElement>('[data-slot="b"]');
  if (!cardA || !cardB) return;

  const frontEl = isSwapped ? cardB : cardA;
  const backEl = isSwapped ? cardA : cardB;
  const compact = typeof window !== "undefined" && window.innerWidth <= 720;

  // Direction of deck stagger
  const dir = align === "left" ? 1 : -1;
  const frontX = compact ? 0 : -dir * 26;
  const frontY = compact ? 18 : 26;
  const backX = compact ? 0 : dir * 44;
  const backY = compact ? -14 : -24;

  const frontState = {
    x: frontX,
    y: frontY,
    scale: 1,
    rotateY: 0,
    opacity: 1,
    filter: "brightness(1)",
    zIndex: 2,
  };

  const backState = {
    x: backX,
    y: backY,
    scale: compact ? 0.93 : 0.9,
    rotateY: compact ? 0 : -dir * 3.5,
    opacity: 0.86,
    filter: "brightness(0.58)",
    zIndex: 1,
  };

  gsap.killTweensOf([cardA, cardB]);

  if (immediate || prefersReducedMotion()) {
    gsap.set(frontEl, frontState);
    gsap.set(backEl, backState);
    return;
  }

  // Choreographed vitrine turn: cards part sideways briefly, cross z-order, then settle
  const tl = gsap.timeline({ defaults: { overwrite: "auto" } });
  const swing = compact ? 18 : 34;

  tl.to(
    frontEl,
    {
      x: backX + dir * swing,
      y: (frontY + backY) * 0.5,
      scale: 0.96,
      rotateY: compact ? 0 : dir * 4,
      duration: 0.24,
      ease: "power2.in",
    },
    0,
  )
    .to(
      backEl,
      {
        x: frontX - dir * swing,
        y: (frontY + backY) * 0.5,
        scale: 0.94,
        rotateY: compact ? 0 : -dir * 4,
        duration: 0.24,
        ease: "power2.in",
      },
      0,
    )
    .set(frontEl, { zIndex: 2 }, 0.24)
    .set(backEl, { zIndex: 1 }, 0.24)
    .to(
      frontEl,
      {
        ...frontState,
        duration: 0.44,
        ease: "power3.out",
      },
      0.24,
    )
    .to(
      backEl,
      {
        ...backState,
        duration: 0.44,
        ease: "power3.out",
      },
      0.24,
    );
}

function setSceneSlot(scene: DualScene, toBack: boolean, manual = true) {
  if (manual) {
    userTouched[scene.id] = true;
  }
  if (swapped[scene.id] === toBack) return;
  swapped[scene.id] = toBack;
  applyDeckPose(scene.id, toBack, scene.align, false);
}

function handleCardClick(scene: DualScene, slot: "a" | "b") {
  const isFront = (slot === "a" && !swapped[scene.id]) || (slot === "b" && swapped[scene.id]);
  if (isFront) return;
  setSceneSlot(scene, slot === "b", true);
}

let gsapCtx: gsap.Context | null = null;
let gsapMm: gsap.MatchMedia | null = null;
let resizeTimer: number | undefined;

function handleResize() {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    for (const scene of COPY.pt.scenes) {
      applyDeckPose(scene.id, swapped[scene.id], scene.align, true);
    }
  }, 120);
}

onMounted(async () => {
  try {
    const saved = localStorage.getItem("waluna_site_lang");
    if (saved === "pt" || saved === "en") {
      lang.value = saved;
    } else if (!navigator.language.toLowerCase().startsWith("pt")) {
      lang.value = "en";
    }
  } catch {
    // Default pt
  }

  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("android")) {
    detectedPlatform.value = "android";
  } else if (ua.includes("windows")) {
    detectedPlatform.value = "windows";
  }

  await nextTick();

  // Position all dual-window decks cleanly before animations attach
  for (const scene of COPY.pt.scenes) {
    applyDeckPose(scene.id, swapped[scene.id], scene.align, true);
  }

  window.addEventListener("resize", handleResize, { passive: true });
  gsap.registerPlugin(ScrollTrigger);

  if (rootRef.value) {
    gsapMm = gsap.matchMedia();
    gsapMm.add("(prefers-reduced-motion: no-preference)", () => {
      gsapCtx = gsap.context(() => {
        const heroTl = gsap.timeline({
          defaults: { ease: "power3.out", clearProps: "transform,opacity" },
        });
        heroTl
          .from(".anim-logo", { y: 14, opacity: 0, duration: 0.45 })
          .from(".anim-title", { y: 16, opacity: 0, duration: 0.45 }, "-=0.3")
          .from(".anim-actions", { y: 12, opacity: 0, duration: 0.4 }, "-=0.28")
          .from(".anim-stage", { y: 24, scale: 0.975, opacity: 0, duration: 0.6 }, "-=0.24");

        gsap.to(".hero-window-img", {
          y: -16,
          scale: 1.012,
          ease: "none",
          scrollTrigger: {
            trigger: ".anim-stage",
            start: "top 85%",
            end: "bottom 15%",
            scrub: 0.55,
            invalidateOnRefresh: true,
          },
        });

        gsap.utils.toArray<HTMLElement>(".cinema-scene").forEach((sceneEl) => {
          const sceneId = sceneEl.dataset.sceneId || "";
          const sceneObj = COPY.pt.scenes.find((s) => s.id === sceneId);
          const head = sceneEl.querySelector(".scene-head");
          const deckWrap = sceneEl.querySelector(".deck-wrap");

          if (head) {
            gsap.from(head, {
              y: 20,
              opacity: 0,
              duration: 0.55,
              ease: "power3.out",
              clearProps: "transform,opacity",
              scrollTrigger: {
                trigger: sceneEl,
                start: "top 88%",
                once: true,
              },
            });
          }

          if (deckWrap) {
            gsap.from(deckWrap, {
              y: 30,
              scale: 0.97,
              opacity: 0,
              duration: 0.72,
              ease: "power3.out",
              clearProps: "transform,opacity",
              scrollTrigger: {
                trigger: sceneEl,
                start: "top 84%",
                once: true,
              },
            });
          }

          // Gentle vitrine turn once when scrolling past the center of each showcase
          if (sceneObj) {
            ScrollTrigger.create({
              trigger: sceneEl,
              start: "center 34%",
              onEnter: () => {
                if (!userTouched[sceneObj.id]) {
                  setSceneSlot(sceneObj, true, false);
                }
              },
              onLeaveBack: () => {
                if (!userTouched[sceneObj.id]) {
                  setSceneSlot(sceneObj, false, false);
                }
              },
            });
          }
        });
      }, rootRef.value!);
    });
  }

  try {
    const res = await fetch(
      "https://api.github.com/repos/kyl8/waluna/releases?per_page=1",
      { headers: { Accept: "application/vnd.github+json" } },
    );
    if (!res.ok) return;
    const list = (await res.json()) as Array<{
      tag_name?: string;
      html_url?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    }>;
    const latest = list?.[0];
    if (!latest?.html_url) return;
    const assets = latest.assets ?? [];
    const winAsset = assets.find(
      (a) =>
        a.name?.toLowerCase().endsWith("-setup.exe") ||
        a.name?.toLowerCase().endsWith(".zip"),
    );
    const androidAsset = assets.find(
      (a) =>
        a.name?.toLowerCase().endsWith(".apk") &&
        !a.name?.toLowerCase().includes("server"),
    );
    release.value = {
      tag: latest.tag_name ?? release.value.tag,
      url: latest.html_url,
      windowsUrl: winAsset?.browser_download_url ?? null,
      androidUrl: androidAsset?.browser_download_url ?? null,
    };
  } catch {
    // Fallback to /releases/latest
  }
});

onUnmounted(() => {
  window.removeEventListener("resize", handleResize);
  window.clearTimeout(resizeTimer);
  gsapCtx?.revert();
  gsapMm?.revert();
});
</script>

<template>
  <main ref="rootRef" class="waluna-landing">
    <div class="lang-switch" role="group" aria-label="Language">
      <button
        type="button"
        class="lang-btn"
        :class="{ active: lang === 'pt' }"
        :aria-pressed="lang === 'pt'"
        @click="setLang('pt')"
      >
        PT
      </button>
      <button
        type="button"
        class="lang-btn"
        :class="{ active: lang === 'en' }"
        :aria-pressed="lang === 'en'"
        @click="setLang('en')"
      >
        EN
      </button>
    </div>

    <!-- HERO: CENTERED WALUNA LOGO + REAL WINDOWED HOME -->
    <section class="hero">
      <div class="hero-ambient" aria-hidden="true" />

      <div class="hero-center">
        <a :href="withBase('/')" class="brand-mark anim-logo" aria-label="Waluna">
          <img :src="withBase('/logo.svg')" alt="Waluna" width="248" height="100" />
        </a>

        <h1 class="hero-title anim-title">
          <span>{{ t.headlinePrimary }}</span>
          <span class="hero-title-muted">{{ t.headlineSecondary }}</span>
        </h1>

        <div class="hero-actions anim-actions">
          <a
            class="cta-primary"
            :href="primaryCtaUrl"
            target="_blank"
            rel="noreferrer"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 4v11" />
              <path d="m7.5 10.5 4.5 4.5 4.5-4.5" />
              <path d="M5 19h14" />
            </svg>
            <span>{{ primaryCtaLabel }}</span>
          </a>

          <a class="cta-secondary" :href="withBase('/guide/getting-started.html')">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
              <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
            </svg>
            <span>{{ t.wikiCta }}</span>
          </a>
        </div>

        <div class="platform-icons anim-actions" aria-label="Platforms">
          <span class="plat">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 5.5 10.5 4.4v7.1H3V5.5Zm8.8-1.3L21 3v8.5h-9.2V4.2ZM3 12.8h7.5v7.1L3 18.8v-6Zm8.8 0H21V21l-9.2-1.3v-6.9Z" />
            </svg>
            <span>Windows</span>
          </span>
          <span class="plat">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="6" y="3" width="12" height="18" rx="2.5" />
              <path d="M10.5 17.5h3" />
            </svg>
            <span>Android</span>
          </span>
          <span class="plat">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="4" y="5" width="16" height="5.5" rx="1.5" />
              <rect x="4" y="13.5" width="16" height="5.5" rx="1.5" />
              <circle cx="7.5" cy="7.75" r="0.8" />
              <circle cx="7.5" cy="16.25" r="0.8" />
            </svg>
            <span>Waluna Server</span>
          </span>
        </div>
      </div>

      <figure class="hero-stage anim-stage">
        <img
          :src="withBase('/screenshots/win-home.png')"
          :alt="t.heroAlt"
          class="hero-window-img"
          width="1360"
          height="840"
        />
      </figure>
    </section>

    <!-- 4 INTERACTIVE DUAL-WINDOW VITRINE SCENES (ZERO REPEATED SCREENSHOTS) -->
    <section class="scenes">
      <article
        v-for="scene in t.scenes"
        :key="scene.id"
        :data-scene-id="scene.id"
        class="cinema-scene"
      >
        <header class="scene-head">
          <span class="scene-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <template v-if="scene.icon === 'player'">
                <polygon points="7 5 19 12 7 19 7 5" />
              </template>
              <template v-else-if="scene.icon === 'info'">
                <rect x="3" y="4" width="18" height="16" rx="2.5" />
                <path d="M8 9h8" />
                <path d="M8 13h5" />
              </template>
              <template v-else-if="scene.icon === 'library'">
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
              </template>
              <template v-else>
                <path d="m8 8-4 4 4 4" />
                <path d="m16 8 4 4-4 4" />
                <path d="m13.5 5-3 14" />
              </template>
            </svg>
          </span>
          <h2>{{ scene.title }}</h2>
          <p>{{ scene.caption }}</p>
        </header>

        <div class="deck-wrap">
          <div
            :ref="(el) => setDeckRef(scene.id, el)"
            class="window-deck"
            :aria-label="scene.title"
          >
            <button
              type="button"
              data-slot="a"
              class="deck-card"
              :class="{ 'is-back': swapped[scene.id] }"
              :aria-label="scene.front.label"
              :title="swapped[scene.id] ? t.swapHint : undefined"
              @click="handleCardClick(scene, 'a')"
            >
              <img
                :src="withBase(scene.front.src)"
                :alt="scene.front.alt"
                loading="lazy"
                width="1360"
                height="840"
              />
            </button>

            <button
              type="button"
              data-slot="b"
              class="deck-card"
              :class="{ 'is-back': !swapped[scene.id] }"
              :aria-label="scene.back.label"
              :title="!swapped[scene.id] ? t.swapHint : undefined"
              @click="handleCardClick(scene, 'b')"
            >
              <img
                :src="withBase(scene.back.src)"
                :alt="scene.back.alt"
                loading="lazy"
                width="1360"
                height="840"
              />
            </button>
          </div>

          <div class="deck-switch" role="tablist" :aria-label="scene.title">
            <button
              type="button"
              role="tab"
              class="deck-tab"
              :class="{ 'is-active': !swapped[scene.id] }"
              :aria-selected="!swapped[scene.id]"
              @click="setSceneSlot(scene, false, true)"
            >
              {{ scene.front.label }}
            </button>
            <button
              type="button"
              role="tab"
              class="deck-tab"
              :class="{ 'is-active': swapped[scene.id] }"
              :aria-selected="swapped[scene.id]"
              @click="setSceneSlot(scene, true, true)"
            >
              {{ scene.back.label }}
            </button>
          </div>
        </div>
      </article>
    </section>

    <!-- ULTRA-MINIMAL CENTERED FOOTER -->
    <footer class="minimal-footer">
      <nav class="footer-links" aria-label="Links">
        <a href="https://github.com/kyl8/waluna" target="_blank" rel="noreferrer">GitHub</a>
        <a href="https://github.com/kyl8/waluna-extensions" target="_blank" rel="noreferrer">{{ t.footer.extensions }}</a>
        <a :href="withBase('/guide/getting-started.html')">{{ t.footer.wiki }}</a>
        <a :href="release.url" target="_blank" rel="noreferrer">{{ t.footer.releases }}</a>
        <a :href="withBase('/llms.txt')" target="_blank">llms.txt</a>
      </nav>
    </footer>
  </main>
</template>

<style scoped>
.waluna-landing,
.waluna-landing * {
  box-sizing: border-box;
}

.waluna-landing {
  position: relative;
  width: 100%;
  max-width: 100%;
  min-height: 100vh;
  background: var(--w-bg);
  color: var(--w-ink);
  font-family: var(--w-font-sans);
  overflow-x: clip;
}

.lang-switch {
  position: fixed;
  top: 20px;
  right: 24px;
  z-index: 30;
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: var(--w-surface);
}

.lang-btn {
  border: 0;
  background: transparent;
  color: var(--w-ink-subtle);
  font-family: var(--w-font-display);
  font-size: 11.5px;
  font-weight: 600;
  padding: 5px 10px;
  border-radius: 999px;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease;
}

.lang-btn:hover {
  color: var(--w-ink);
}

.lang-btn.active {
  background: var(--w-surface-active);
  color: var(--w-ink);
}

/* HERO */
.hero {
  position: relative;
  width: 100%;
  max-width: 1220px;
  margin: 0 auto;
  padding: clamp(64px, 10vh, 112px) 24px 0;
}

.hero-ambient {
  position: absolute;
  top: -120px;
  left: 50%;
  transform: translateX(-50%);
  width: min(820px, 90%);
  height: 420px;
  background: radial-gradient(
    ellipse at center,
    rgba(244, 244, 245, 0.05) 0%,
    rgba(244, 244, 245, 0.01) 48%,
    transparent 74%
  );
  pointer-events: none;
}

.hero-center {
  position: relative;
  z-index: 1;
  max-width: 600px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

.brand-mark {
  display: inline-flex;
  justify-content: center;
  text-decoration: none;
  margin-bottom: clamp(26px, 4vh, 40px);
}

.brand-mark img {
  display: block;
  width: clamp(176px, 22vw, 242px);
  height: auto;
}

.hero-title {
  margin: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  font-family: var(--w-font-display);
  font-size: clamp(2.15rem, 4.6vw, 3.45rem);
  font-weight: 600;
  line-height: 1.08;
  letter-spacing: -0.035em;
  color: var(--w-ink);
  overflow-wrap: break-word;
  min-width: 0;
}

.hero-title-muted {
  color: var(--w-ink-muted);
}

.hero-actions {
  margin-top: 28px;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}

.cta-primary,
.cta-secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  height: 46px;
  padding: 0 24px;
  border-radius: 10px;
  font-family: var(--w-font-display);
  font-size: 14px;
  font-weight: 500;
  text-decoration: none !important;
  transition: background-color 150ms ease, transform 150ms ease, color 150ms ease;
}

.cta-primary {
  background: var(--w-cta-bg);
  color: var(--w-cta-ink) !important;
  font-weight: 600;
}

.cta-primary:hover {
  background: var(--w-cta-hover);
  transform: translateY(-1px);
}

.cta-secondary {
  background: var(--w-surface);
  color: var(--w-ink) !important;
}

.cta-secondary:hover {
  background: var(--w-surface-hover);
  transform: translateY(-1px);
}

.cta-primary svg,
.cta-secondary svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.9;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.platform-icons {
  margin-top: 26px;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 22px;
}

.plat {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  color: var(--w-ink-subtle);
}

.plat svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.plat:first-child svg {
  fill: currentColor;
  stroke: none;
}

.hero-stage {
  margin: clamp(38px, 6vh, 66px) auto 0;
  max-width: 1080px;
}

.hero-window-img {
  display: block;
  width: 100%;
  height: auto;
  border-radius: 14px;
  box-shadow: var(--w-shadow-cinema);
}

/* INTERACTIVE VITRINE SCENES */
.scenes {
  max-width: 1120px;
  margin: clamp(92px, 13vh, 156px) auto 0;
  padding: 0 24px;
  display: flex;
  flex-direction: column;
  gap: clamp(104px, 14vh, 168px);
}

.cinema-scene {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 32px;
}

.scene-head {
  max-width: 500px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.scene-icon {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: var(--w-surface);
  color: var(--w-ink);
  margin-bottom: 4px;
}

.scene-icon svg {
  width: 17px;
  height: 17px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.scene-head h2 {
  margin: 0;
  font-family: var(--w-font-display);
  font-size: clamp(1.45rem, 2.7vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.03em;
  line-height: 1.15;
  color: var(--w-ink);
}

.scene-head p {
  margin: 0;
  font-size: 14.5px;
  line-height: 1.6;
  color: var(--w-ink-muted);
}

.deck-wrap {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 36px;
}

.window-deck {
  position: relative;
  width: min(940px, 92%);
  aspect-ratio: 1360 / 840;
  margin: 22px auto 12px;
  perspective: 1400px;
}

.deck-card {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  border-radius: 14px;
  background: transparent;
  overflow: hidden;
  box-shadow: var(--w-shadow-cinema);
  transform-origin: center center;
  will-change: transform, opacity, filter;
  cursor: default;
}

.deck-card.is-back {
  cursor: pointer;
}

.deck-card.is-back:hover {
  filter: brightness(0.76) !important;
}

.deck-card img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
  user-select: none;
}

.deck-switch {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  border-radius: 999px;
  background: var(--w-surface);
}

.deck-tab {
  border: 0;
  border-radius: 999px;
  padding: 7px 16px;
  background: transparent;
  color: var(--w-ink-subtle);
  font-family: var(--w-font-display);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 150ms ease, color 150ms ease;
}

.deck-tab:hover {
  color: var(--w-ink);
}

.deck-tab.is-active {
  background: var(--w-surface-active);
  color: var(--w-ink);
}

/* ULTRA-MINIMAL FOOTER */
.minimal-footer {
  max-width: 960px;
  margin: clamp(88px, 11vh, 136px) auto 0;
  padding: 24px 24px 48px;
  text-align: center;
}

.footer-links {
  display: inline-flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 22px;
  font-size: 13px;
}

.footer-links a {
  color: var(--w-ink-subtle);
  text-decoration: none;
  transition: color 140ms ease;
}

.footer-links a:hover {
  color: var(--w-ink);
}

@media (max-width: 720px) {
  .lang-switch {
    top: 14px;
    right: 14px;
  }

  .hero {
    padding: 56px 16px 0;
  }

  .hero-actions {
    width: 100%;
    flex-direction: column;
  }

  .cta-primary,
  .cta-secondary {
    width: 100%;
  }

  .scenes {
    padding: 0 16px;
  }

  .window-deck {
    width: 100%;
    margin: 14px auto 8px;
  }

  .deck-wrap {
    gap: 24px;
  }

  .deck-tab {
    padding: 6px 12px;
    font-size: 11.5px;
  }

  .platform-icons {
    gap: 16px;
  }

  .footer-links {
    gap: 16px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cta-primary,
  .cta-secondary,
  .lang-btn,
  .deck-tab {
    transition: none;
  }
}
</style>
