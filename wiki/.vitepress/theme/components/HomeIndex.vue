<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import { withBase } from "vitepress";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { data as mobileMedia } from "../data/mobile-media.data";

type Lang = "pt" | "en";
type ShowcaseMode = "desktop" | "mobile";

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

interface DesktopScene {
  id: string;
  icon: "player" | "info" | "profile" | "library" | "extensions";
  title: string;
  caption: string;
  align: "left" | "right" | "center";
  slides: WindowAsset[];
}

interface MobileSlide {
  id: string;
  src: string | null;
  label: string;
  alt: string;
  dropHint: string;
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
  modeDesktop: string;
  modeMobile: string;
  mobileScene: {
    title: string;
    caption: string;
    readyNote: string;
    slides: MobileSlide[];
  };
  scenes: DesktopScene[];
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
    modeDesktop: "Desktop",
    modeMobile: "Android",
    mobileScene: {
      title: "Waluna no bolso",
      caption: "O app Android e o Waluna Server trabalhando juntos na palma da mão.",
      readyNote: "Adicione os prints em wiki/public/screenshots/mobile/",
      slides: [
        {
          id: "android-app",
          src: mobileMedia.app,
          label: "Waluna Android",
          alt: "Aplicativo Waluna para Android",
          dropHint: "android-app.png",
        },
        {
          id: "android-server",
          src: mobileMedia.server,
          label: "Waluna Server",
          alt: "Aplicativo Waluna Server para Android",
          dropHint: "android-server.png",
        },
        ...(mobileMedia.player
          ? [
              {
                id: "android-player",
                src: mobileMedia.player,
                label: "Player mobile",
                alt: "Player do Waluna no Android",
                dropHint: "android-player.png",
              },
            ]
          : []),
        ...(mobileMedia.library
          ? [
              {
                id: "android-library",
                src: mobileMedia.library,
                label: "Biblioteca mobile",
                alt: "Biblioteca do Waluna no Android",
                dropHint: "android-library.png",
              },
            ]
          : []),
      ],
    },
    scenes: [
      {
        id: "player",
        icon: "player",
        title: "Player e miniplayer",
        caption: "Assista sem distrações, navegue pelos episódios e continue em janela flutuante.",
        align: "left",
        slides: [
          {
            src: "/screenshots/win-player-episodes.png",
            label: "Player e episódios",
            alt: "Player do Waluna com lista real de episódios e miniaturas",
          },
          {
            src: "/screenshots/win-continue-mini.png",
            label: "Continuar e miniplayer",
            alt: "Tela Continuar Assistindo com o miniplayer flutuante do Waluna",
          },
        ],
      },
      {
        id: "info",
        icon: "info",
        title: "Cada detalhe no lugar",
        caption: "Episódios, elenco, criadores e obras relacionadas reunidos com calma.",
        align: "right",
        slides: [
          {
            src: "/screenshots/win-info.png",
            label: "Página do anime",
            alt: "Página de informações de anime do Waluna",
          },
          {
            src: "/screenshots/win-info-details.png",
            label: "Elenco e criadores",
            alt: "Aba de detalhes com elenco, criadores e obras relacionadas",
          },
        ],
      },
      {
        id: "profile",
        icon: "profile",
        title: "Seu perfil, sua cara",
        caption: "Acompanhe suas estatísticas, exporte seu card e crie perfis separados.",
        align: "center",
        slides: [
          {
            src: "/screenshots/win-profile.png",
            label: "Perfil",
            alt: "Tela de perfil limpa no Waluna",
          },
          {
            src: "/screenshots/win-profile-stats.png",
            label: "Estatísticas",
            alt: "Top 5 favoritos, atividade, gêneros e notas no perfil do Waluna",
          },
          {
            src: "/screenshots/win-profile-export.png",
            label: "Exportar card",
            alt: "Modal de exportação do card do perfil em PNG e GIF",
          },
          {
            src: "/screenshots/win-profile-create.png",
            label: "Criar perfil",
            alt: "Modal de criação de novo perfil no Waluna",
          },
        ],
      },
      {
        id: "library",
        icon: "library",
        title: "Biblioteca e catálogo",
        caption: "Sua coleção sincronizada com o AniList ao lado do que está em alta.",
        align: "left",
        slides: [
          {
            src: "/screenshots/win-library.png",
            label: "Biblioteca",
            alt: "Biblioteca pessoal sincronizada no Waluna",
          },
          {
            src: "/screenshots/win-catalog.png",
            label: "Catálogo",
            alt: "Catálogo de animes em alta no Waluna",
          },
        ],
      },
      {
        id: "extensions",
        icon: "extensions",
        title: "Extensões e playground",
        caption: "Adicione novas fontes ou edite seu próprio código direto no app.",
        align: "right",
        slides: [
          {
            src: "/screenshots/win-marketplace.png",
            label: "Marketplace",
            alt: "Marketplace de extensões do Waluna",
          },
          {
            src: "/screenshots/win-playground.png",
            label: "Playground",
            alt: "Playground integrado para criar e editar extensões",
          },
        ],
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
    modeDesktop: "Desktop",
    modeMobile: "Android",
    mobileScene: {
      title: "Waluna in your pocket",
      caption: "The Android app and Waluna Server working together wherever you are.",
      readyNote: "Drop screenshots in wiki/public/screenshots/mobile/",
      slides: [
        {
          id: "android-app",
          src: mobileMedia.app,
          label: "Waluna Android",
          alt: "Waluna Android app",
          dropHint: "android-app.png",
        },
        {
          id: "android-server",
          src: mobileMedia.server,
          label: "Waluna Server",
          alt: "Waluna Server Android app",
          dropHint: "android-server.png",
        },
        ...(mobileMedia.player
          ? [
              {
                id: "android-player",
                src: mobileMedia.player,
                label: "Mobile player",
                alt: "Waluna Android player",
                dropHint: "android-player.png",
              },
            ]
          : []),
        ...(mobileMedia.library
          ? [
              {
                id: "android-library",
                src: mobileMedia.library,
                label: "Mobile library",
                alt: "Waluna Android library",
                dropHint: "android-library.png",
              },
            ]
          : []),
      ],
    },
    scenes: [
      {
        id: "player",
        icon: "player",
        title: "Player and miniplayer",
        caption: "Watch without distractions, browse episodes, and keep playing in a floating window.",
        align: "left",
        slides: [
          {
            src: "/screenshots/win-player-episodes.png",
            label: "Player and episodes",
            alt: "Waluna player window with real episode list and thumbnails",
          },
          {
            src: "/screenshots/win-continue-mini.png",
            label: "Continue and miniplayer",
            alt: "Continue Watching view with the real floating miniplayer",
          },
        ],
      },
      {
        id: "info",
        icon: "info",
        title: "Every detail in place",
        caption: "Episodes, cast, creators, and related titles gathered calmly.",
        align: "right",
        slides: [
          {
            src: "/screenshots/win-info.png",
            label: "Anime page",
            alt: "Waluna anime info page",
          },
          {
            src: "/screenshots/win-info-details.png",
            label: "Cast and creators",
            alt: "Anime details tab showing cast, creators, and related titles",
          },
        ],
      },
      {
        id: "profile",
        icon: "profile",
        title: "Your profile, your space",
        caption: "Track your stats, export your profile card, and keep separate profiles.",
        align: "center",
        slides: [
          {
            src: "/screenshots/win-profile.png",
            label: "Profile",
            alt: "Clean Waluna profile screen",
          },
          {
            src: "/screenshots/win-profile-stats.png",
            label: "Statistics",
            alt: "Top 5 favorites, activity heatmap, genres, and scores on Waluna profile",
          },
          {
            src: "/screenshots/win-profile-export.png",
            label: "Export card",
            alt: "Profile card export modal in PNG and GIF",
          },
          {
            src: "/screenshots/win-profile-create.png",
            label: "Create profile",
            alt: "Create new profile modal in Waluna",
          },
        ],
      },
      {
        id: "library",
        icon: "library",
        title: "Library and catalog",
        caption: "Your AniList synced library right beside what is trending.",
        align: "left",
        slides: [
          {
            src: "/screenshots/win-library.png",
            label: "Library",
            alt: "Personal synced anime library in Waluna",
          },
          {
            src: "/screenshots/win-catalog.png",
            label: "Catalog",
            alt: "Trending anime catalog in Waluna",
          },
        ],
      },
      {
        id: "extensions",
        icon: "extensions",
        title: "Extensions and playground",
        caption: "Install community sources or edit your own code inside the app.",
        align: "right",
        slides: [
          {
            src: "/screenshots/win-marketplace.png",
            label: "Marketplace",
            alt: "Waluna extensions marketplace",
          },
          {
            src: "/screenshots/win-playground.png",
            label: "Playground",
            alt: "Built-in extension playground in Waluna",
          },
        ],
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
const showcaseRef = ref<HTMLElement | null>(null);
const mobileDeckRef = ref<HTMLElement | null>(null);
const lang = ref<Lang>("pt");
const showcaseMode = ref<ShowcaseMode>("desktop");
const detectedPlatform = ref<"windows" | "android" | "other">("other");

// Active slide index per desktop scene (0 = default front)
const activeIdx = reactive<Record<string, number>>({
  player: 0,
  info: 0,
  profile: 0,
  library: 0,
  extensions: 0,
});

const userTouched = reactive<Record<string, boolean>>({
  player: false,
  info: false,
  profile: false,
  library: false,
  extensions: false,
});

const mobileActiveIdx = ref(0);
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
const hasAllMobileShots = computed(() => Boolean(mobileMedia.app && mobileMedia.server));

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

function getPoseForSlot(
  total: number,
  offset: number,
  align: "left" | "right" | "center",
  compact: boolean,
) {
  if (total >= 3) {
    // Symmetrical fan: 0 = front, 1 = right wing, total-1 = left wing, any extra = tucked back
    if (offset === 0) {
      return {
        x: 0,
        y: compact ? 16 : 24,
        scale: 1,
        rotateY: 0,
        opacity: 1,
        filter: "brightness(1)",
        zIndex: 4,
      };
    }
    if (offset === 1) {
      return {
        x: compact ? 24 : 74,
        y: compact ? -14 : -22,
        scale: compact ? 0.9 : 0.86,
        rotateY: compact ? 0 : -4.5,
        opacity: 0.85,
        filter: "brightness(0.56)",
        zIndex: 3,
      };
    }
    if (offset === total - 1) {
      return {
        x: compact ? -24 : -74,
        y: compact ? -14 : -22,
        scale: compact ? 0.9 : 0.86,
        rotateY: compact ? 0 : 4.5,
        opacity: 0.85,
        filter: "brightness(0.56)",
        zIndex: 2,
      };
    }
    return {
      x: 0,
      y: compact ? -24 : -38,
      scale: 0.78,
      rotateY: 0,
      opacity: 0,
      filter: "brightness(0.4)",
      zIndex: 1,
    };
  }

  // Dual-window deck
  const dir = align === "right" ? -1 : 1;
  if (offset === 0) {
    return {
      x: compact ? 0 : -dir * 26,
      y: compact ? 18 : 26,
      scale: 1,
      rotateY: 0,
      opacity: 1,
      filter: "brightness(1)",
      zIndex: 2,
    };
  }
  return {
    x: compact ? 0 : dir * 44,
    y: compact ? -14 : -24,
    scale: compact ? 0.93 : 0.9,
    rotateY: compact ? 0 : -dir * 3.5,
    opacity: 0.86,
    filter: "brightness(0.58)",
    zIndex: 1,
  };
}

function applyDeckPose(
  id: string,
  frontIndex: number,
  align: "left" | "right" | "center",
  total: number,
  immediate = false,
) {
  const deck = deckRefs.get(id);
  if (!deck) return;
  const cards = Array.from(deck.querySelectorAll<HTMLElement>(".deck-card"));
  if (cards.length < 2) return;

  const compact = typeof window !== "undefined" && window.innerWidth <= 720;
  gsap.killTweensOf(cards);

  if (immediate || prefersReducedMotion()) {
    cards.forEach((card, i) => {
      const offset = (i - frontIndex + total) % total;
      gsap.set(card, getPoseForSlot(total, offset, align, compact));
    });
    return;
  }

  const tl = gsap.timeline({ defaults: { overwrite: "auto" } });
  const swing = compact ? 16 : 30;

  // Brief parting arc before crossing z-order
  cards.forEach((card, i) => {
    const offset = (i - frontIndex + total) % total;
    const target = getPoseForSlot(total, offset, align, compact);
    const nudge = offset === 0 ? -swing : swing;

    tl.to(
      card,
      {
        x: target.x + (total >= 3 ? 0 : nudge * 0.45),
        y: target.y * 0.5,
        scale: offset === 0 ? 0.96 : 0.88,
        duration: 0.2,
        ease: "power2.in",
      },
      0,
    )
      .set(card, { zIndex: target.zIndex }, 0.2)
      .to(
        card,
        {
          ...target,
          duration: 0.44,
          ease: "power3.out",
        },
        0.2,
      );
  });
}

function applyMobilePose(frontIndex: number, immediate = false) {
  const deck = mobileDeckRef.value;
  if (!deck) return;
  const cards = Array.from(deck.querySelectorAll<HTMLElement>(".phone-card"));
  const total = cards.length;
  if (total === 0) return;

  const compact = typeof window !== "undefined" && window.innerWidth <= 720;
  gsap.killTweensOf(cards);

  cards.forEach((card, i) => {
    const offset = (i - frontIndex + total) % total;
    let pose;
    if (offset === 0) {
      pose = { x: 0, y: 0, scale: 1, rotateZ: 0, opacity: 1, filter: "brightness(1)", zIndex: 4 };
    } else if (offset === 1) {
      pose = {
        x: compact ? 54 : 118,
        y: compact ? 14 : 20,
        scale: 0.88,
        rotateZ: compact ? 2.5 : 4,
        opacity: 0.86,
        filter: "brightness(0.62)",
        zIndex: 3,
      };
    } else {
      pose = {
        x: compact ? -54 : -118,
        y: compact ? 14 : 20,
        scale: 0.88,
        rotateZ: compact ? -2.5 : -4,
        opacity: 0.86,
        filter: "brightness(0.62)",
        zIndex: 2,
      };
    }

    if (immediate || prefersReducedMotion()) {
      gsap.set(card, pose);
    } else {
      gsap.to(card, {
        ...pose,
        duration: 0.5,
        ease: "power3.out",
        overwrite: "auto",
      });
    }
  });
}

function setSceneSlide(scene: DesktopScene, nextIndex: number, manual = true) {
  if (manual) userTouched[scene.id] = true;
  if (activeIdx[scene.id] === nextIndex) return;
  activeIdx[scene.id] = nextIndex;
  applyDeckPose(scene.id, nextIndex, scene.align, scene.slides.length, false);
}

function handleDesktopCardClick(scene: DesktopScene, idx: number) {
  if (activeIdx[scene.id] === idx) return;
  setSceneSlide(scene, idx, true);
}

function setMobileSlide(idx: number) {
  if (mobileActiveIdx.value === idx) return;
  mobileActiveIdx.value = idx;
  applyMobilePose(idx, false);
}

async function switchPlatformView(mode: ShowcaseMode, scrollToGallery = false) {
  showcaseMode.value = mode;
  await nextTick();
  if (mode === "desktop") {
    for (const scene of COPY.pt.scenes) {
      applyDeckPose(scene.id, activeIdx[scene.id], scene.align, scene.slides.length, true);
    }
    ScrollTrigger.refresh();
  } else {
    applyMobilePose(mobileActiveIdx.value, true);
  }
  if (scrollToGallery && showcaseRef.value) {
    showcaseRef.value.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
  }
}

let gsapCtx: gsap.Context | null = null;
let gsapMm: gsap.MatchMedia | null = null;
let resizeTimer: number | undefined;

function handleResize() {
  window.clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    if (showcaseMode.value === "desktop") {
      for (const scene of COPY.pt.scenes) {
        applyDeckPose(scene.id, activeIdx[scene.id], scene.align, scene.slides.length, true);
      }
    } else {
      applyMobilePose(mobileActiveIdx.value, true);
    }
  }, 120);
}

watch(showcaseMode, async (mode) => {
  await nextTick();
  if (mode === "mobile") {
    applyMobilePose(mobileActiveIdx.value, true);
  } else {
    for (const scene of COPY.pt.scenes) {
      applyDeckPose(scene.id, activeIdx[scene.id], scene.align, scene.slides.length, true);
    }
  }
});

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

  for (const scene of COPY.pt.scenes) {
    applyDeckPose(scene.id, activeIdx[scene.id], scene.align, scene.slides.length, true);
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

          if (sceneObj) {
            ScrollTrigger.create({
              trigger: sceneEl,
              start: "center 34%",
              onEnter: () => {
                if (!userTouched[sceneObj.id]) {
                  setSceneSlide(sceneObj, 1, false);
                }
              },
              onLeaveBack: () => {
                if (!userTouched[sceneObj.id]) {
                  setSceneSlide(sceneObj, 0, false);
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
          <button
            type="button"
            class="plat"
            @click="switchPlatformView('desktop', true)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 5.5 10.5 4.4v7.1H3V5.5Zm8.8-1.3L21 3v8.5h-9.2V4.2ZM3 12.8h7.5v7.1L3 18.8v-6Zm8.8 0H21V21l-9.2-1.3v-6.9Z" />
            </svg>
            <span>Windows</span>
          </button>
          <button
            type="button"
            class="plat"
            @click="switchPlatformView('mobile', true)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="6" y="3" width="12" height="18" rx="2.5" />
              <path d="M10.5 17.5h3" />
            </svg>
            <span>Android</span>
          </button>
          <button
            type="button"
            class="plat"
            @click="switchPlatformView('mobile', true); setMobileSlide(1)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="4" y="5" width="16" height="5.5" rx="1.5" />
              <rect x="4" y="13.5" width="16" height="5.5" rx="1.5" />
              <circle cx="7.5" cy="7.75" r="0.8" />
              <circle cx="7.5" cy="16.25" r="0.8" />
            </svg>
            <span>Waluna Server</span>
          </button>
        </div>
      </div>

      <figure class="hero-stage anim-stage">
        <img
          :src="withBase('/screenshots/win-home.png')"
          :alt="t.heroAlt"
          class="hero-window-img"
          width="1320"
          height="814"
        />
      </figure>
    </section>

    <!-- MINIMALIST PLATFORM SWITCHER (DESKTOP | ANDROID) -->
    <div ref="showcaseRef" class="platform-bar">
      <div class="platform-toggle" role="tablist" aria-label="Platform">
        <button
          type="button"
          role="tab"
          class="platform-tab"
          :class="{ 'is-active': showcaseMode === 'desktop' }"
          :aria-selected="showcaseMode === 'desktop'"
          @click="switchPlatformView('desktop')"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="4" width="18" height="12" rx="2" />
            <path d="M8 20h8" />
            <path d="M12 16v4" />
          </svg>
          <span>{{ t.modeDesktop }}</span>
        </button>

        <button
          type="button"
          role="tab"
          class="platform-tab"
          :class="{ 'is-active': showcaseMode === 'mobile' }"
          :aria-selected="showcaseMode === 'mobile'"
          @click="switchPlatformView('mobile')"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="6" y="3" width="12" height="18" rx="2.5" />
            <path d="M10.5 17.5h3" />
          </svg>
          <span>{{ t.modeMobile }}</span>
        </button>
      </div>
    </div>

    <!-- DESKTOP INTERACTIVE VITRINE SCENES (ZERO REPEATED SCREENSHOTS) -->
    <section v-show="showcaseMode === 'desktop'" class="scenes">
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
              <template v-else-if="scene.icon === 'profile'">
                <circle cx="12" cy="8.5" r="3.5" />
                <path d="M5.5 19a6.5 6.5 0 0 1 13 0" />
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
            :class="{ 'is-triple': scene.slides.length >= 3 }"
            :aria-label="scene.title"
          >
            <button
              v-for="(slide, idx) in scene.slides"
              :key="slide.src"
              type="button"
              class="deck-card"
              :class="{ 'is-back': activeIdx[scene.id] !== idx }"
              :aria-label="slide.label"
              :title="activeIdx[scene.id] !== idx ? t.swapHint : undefined"
              @click="handleDesktopCardClick(scene, idx)"
            >
              <img
                :src="withBase(slide.src)"
                :alt="slide.alt"
                loading="lazy"
                width="1320"
                height="814"
              />
            </button>
          </div>

          <div class="deck-switch" role="tablist" :aria-label="scene.title">
            <button
              v-for="(slide, idx) in scene.slides"
              :key="slide.src"
              type="button"
              role="tab"
              class="deck-tab"
              :class="{ 'is-active': activeIdx[scene.id] === idx }"
              :aria-selected="activeIdx[scene.id] === idx"
              @click="setSceneSlide(scene, idx, true)"
            >
              {{ slide.label }}
            </button>
          </div>
        </div>
      </article>
    </section>

    <!-- ANDROID & WALUNA SERVER INTERACTIVE PHONE VITRINE (AUTO-LOADS DROPPED PNGS) -->
    <section v-show="showcaseMode === 'mobile'" class="scenes mobile-section">
      <article class="cinema-scene">
        <header class="scene-head">
          <span class="scene-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <rect x="6" y="3" width="12" height="18" rx="2.5" />
              <path d="M10.5 17.5h3" />
            </svg>
          </span>
          <h2>{{ t.mobileScene.title }}</h2>
          <p>{{ t.mobileScene.caption }}</p>
        </header>

        <div class="mobile-deck-wrap">
          <div ref="mobileDeckRef" class="phone-deck" :aria-label="t.mobileScene.title">
            <button
              v-for="(slide, idx) in t.mobileScene.slides"
              :key="slide.id"
              type="button"
              class="phone-card"
              :class="{ 'is-back': mobileActiveIdx !== idx }"
              :aria-label="slide.label"
              @click="setMobileSlide(idx)"
            >
              <span class="phone-notch" aria-hidden="true" />
              <img
                v-if="slide.src"
                :src="withBase(slide.src)"
                :alt="slide.alt"
                loading="lazy"
              />
              <div v-else class="phone-empty">
                <img
                  :src="withBase('/app-icon.svg')"
                  alt=""
                  class="phone-empty-icon"
                  width="36"
                  height="36"
                />
                <span class="phone-empty-label">{{ slide.label }}</span>
                <code class="phone-empty-path">{{ slide.dropHint }}</code>
              </div>
            </button>
          </div>

          <div class="deck-switch" role="tablist" :aria-label="t.mobileScene.title">
            <button
              v-for="(slide, idx) in t.mobileScene.slides"
              :key="slide.id"
              type="button"
              role="tab"
              class="deck-tab"
              :class="{ 'is-active': mobileActiveIdx === idx }"
              :aria-selected="mobileActiveIdx === idx"
              @click="setMobileSlide(idx)"
            >
              {{ slide.label }}
            </button>
          </div>

          <p v-if="!hasAllMobileShots" class="mobile-drop-note">
            {{ t.mobileScene.readyNote }}
          </p>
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
  gap: 20px;
}

.plat {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  border: 0;
  padding: 4px 8px;
  border-radius: 8px;
  background: transparent;
  font-family: var(--w-font-sans);
  font-size: 13px;
  color: var(--w-ink-subtle);
  cursor: pointer;
  transition: color 140ms ease, background-color 140ms ease;
}

.plat:hover {
  color: var(--w-ink);
  background: var(--w-surface);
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

/* PLATFORM MODE SWITCHER */
.platform-bar {
  display: flex;
  justify-content: center;
  margin-top: clamp(72px, 10vh, 118px);
  padding: 0 24px;
  scroll-margin-top: 28px;
}

.platform-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  border-radius: 999px;
  background: var(--w-surface);
}

.platform-tab {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 18px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--w-ink-subtle);
  font-family: var(--w-font-display);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 150ms ease, color 150ms ease;
}

.platform-tab svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.platform-tab:hover {
  color: var(--w-ink);
}

.platform-tab.is-active {
  background: var(--w-surface-active);
  color: var(--w-ink);
}

/* INTERACTIVE VITRINE SCENES */
.scenes {
  max-width: 1120px;
  margin: clamp(56px, 8vh, 88px) auto 0;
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
  aspect-ratio: 1320 / 814;
  margin: 22px auto 12px;
  perspective: 1400px;
}

.window-deck.is-triple {
  width: min(880px, 86%);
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
  flex-wrap: wrap;
  justify-content: center;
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

/* ANDROID PHONE VITRINE */
.mobile-deck-wrap {
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 32px;
}

.phone-deck {
  position: relative;
  width: 280px;
  height: 580px;
  margin: 8px auto 12px;
}

.phone-card {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  padding: 10px;
  border: 0;
  border-radius: 38px;
  background: #121216;
  overflow: hidden;
  box-shadow: var(--w-shadow-cinema);
  transform-origin: center center;
  will-change: transform, opacity, filter;
  cursor: default;
}

.phone-card.is-back {
  cursor: pointer;
}

.phone-card.is-back:hover {
  filter: brightness(0.78) !important;
}

.phone-notch {
  position: absolute;
  top: 16px;
  left: 50%;
  transform: translateX(-50%);
  width: 64px;
  height: 5px;
  border-radius: 999px;
  background: #23232a;
  z-index: 2;
  pointer-events: none;
}

.phone-card > img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 28px;
  pointer-events: none;
  user-select: none;
}

.phone-empty {
  width: 100%;
  height: 100%;
  border-radius: 28px;
  background: #0a0a0d;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px;
  text-align: center;
}

.phone-empty-icon {
  opacity: 0.55;
  display: block;
}

.phone-empty-label {
  font-family: var(--w-font-display);
  font-size: 14px;
  font-weight: 500;
  color: var(--w-ink-muted);
}

.phone-empty-path {
  padding: 4px 10px;
  border-radius: 7px;
  background: var(--w-surface);
  font-family: var(--w-font-mono);
  font-size: 11px;
  color: var(--w-ink-subtle);
}

.mobile-drop-note {
  margin: -14px 0 0;
  font-family: var(--w-font-mono);
  font-size: 11.5px;
  color: var(--w-ink-subtle);
  text-align: center;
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

  .window-deck,
  .window-deck.is-triple {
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

  .phone-deck {
    width: 236px;
    height: 488px;
  }

  .platform-icons {
    gap: 12px;
  }

  .footer-links {
    gap: 16px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cta-primary,
  .cta-secondary,
  .lang-btn,
  .deck-tab,
  .platform-tab,
  .plat {
    transition: none;
  }
}
</style>
