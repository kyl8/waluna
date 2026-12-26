<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import { withBase } from "vitepress";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { data as mobileMedia } from "../data/mobile-media.data";
import { useLatestRelease } from "../composables/useLatestRelease";
import ReleaseModal from "./ReleaseModal.vue";

type Lang = "pt" | "en";
type ShowcaseMode = "desktop" | "mobile";

interface ReleaseInfo {
  tag: string;
  url: string;
  windowsUrl: string | null;
  androidUrl: string | null;
}

interface LiveGifOverlay {
  src: string;
  left: string;
  top: string;
  width: string;
  height: string;
  rounded?: boolean;
}

interface WindowAsset {
  src: string;
  label: string;
  alt: string;
  liveGif?: LiveGifOverlay;
  liveSeek?: boolean;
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

interface LightboxItem {
  src: string;
  label: string;
  alt: string;
  liveGif?: LiveGifOverlay;
}

interface CopyBundle {
  headlinePrimary: string;
  headlineSecondary: string;
  downloadLabel: string;
  downloadWinTitle: string;
  downloadAndroidTitle: string;
  releasePillLabel: string;
  wikiCta: string;
  heroAlt: string;
  swapHint: string;
  zoomHint: string;
  closeLabel: string;
  modeDesktop: string;
  modeMobile: string;
  heroNavLabel: string;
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
    madePrefix: string;
    madeBy: string;
  };
}

// Exact percentage coordinates of the circular animated avatar GIF on 1320x814 captures
const PROFILE_AVATAR_GIF: LiveGifOverlay = {
  src: "/screenshots/kyl-avatar.gif",
  left: "44.09%",
  top: "21.62%",
  width: "11.82%",
  height: "19.16%",
  rounded: true,
};

const EXPORT_AVATAR_GIF: LiveGifOverlay = {
  src: "/screenshots/kyl-avatar.gif",
  left: "24.45%",
  top: "32.80%",
  width: "4.32%",
  height: "7.00%",
  rounded: true,
};

const COPY: Record<Lang, CopyBundle> = {
  pt: {
    headlinePrimary: "Seus animes.",
    headlineSecondary: "Do seu jeito.",
    downloadLabel: "Baixar",
    downloadWinTitle: "Baixar para Windows",
    downloadAndroidTitle: "Baixar para Android",
    releasePillLabel: "Novidades",
    wikiCta: "Wiki",
    heroAlt: "Janela do Waluna Desktop exibindo a tela inicial",
    swapHint: "Clique na janela de trás para alternar",
    zoomHint: "Ampliar janela",
    closeLabel: "Fechar prévia",
    modeDesktop: "Desktop",
    modeMobile: "Android",
    heroNavLabel: "Início",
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
                label: "Detalhes e episódios",
                alt: "Tela de detalhes e episódios do Waluna no Android",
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
            src: "/screenshots/win-player-episodes.webp",
            label: "Player e episódios",
            alt: "Player do Waluna com lista real de episódios e miniaturas",
          },
          {
            src: "/screenshots/win-continue-mini.webp",
            label: "Continuar e miniplayer",
            alt: "Tela Continuar Assistindo com o miniplayer flutuante do Waluna",
            liveSeek: true,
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
            src: "/screenshots/win-info.webp",
            label: "Página do anime",
            alt: "Página de informações de anime do Waluna",
          },
          {
            src: "/screenshots/win-info-details.webp",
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
            src: "/screenshots/win-profile.webp",
            label: "Perfil",
            alt: "Tela de perfil limpa no Waluna",
            liveGif: PROFILE_AVATAR_GIF,
          },
          {
            src: "/screenshots/win-profile-stats.webp",
            label: "Estatísticas",
            alt: "Top 5 favoritos, atividade, gêneros e notas no perfil do Waluna",
          },
          {
            src: "/screenshots/win-profile-export.webp",
            label: "Exportar card",
            alt: "Modal de exportação do card do perfil em PNG e GIF",
            liveGif: EXPORT_AVATAR_GIF,
          },
          {
            src: "/screenshots/win-profile-create.webp",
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
            src: "/screenshots/win-library.webp",
            label: "Biblioteca",
            alt: "Biblioteca pessoal sincronizada no Waluna",
          },
          {
            src: "/screenshots/win-catalog.webp",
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
            src: "/screenshots/win-marketplace.webp",
            label: "Marketplace",
            alt: "Marketplace de extensões do Waluna",
          },
          {
            src: "/screenshots/win-playground.webp",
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
      madePrefix: "Criado com",
      madeBy: "por",
    },
  },
  en: {
    headlinePrimary: "Your anime.",
    headlineSecondary: "Your way.",
    downloadLabel: "Download",
    downloadWinTitle: "Download for Windows",
    downloadAndroidTitle: "Download for Android",
    releasePillLabel: "What's new",
    wikiCta: "Docs",
    heroAlt: "Waluna Desktop window showing the home screen",
    swapHint: "Click the back window to swap",
    zoomHint: "Expand window",
    closeLabel: "Close preview",
    modeDesktop: "Desktop",
    modeMobile: "Android",
    heroNavLabel: "Home",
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
                label: "Details & episodes",
                alt: "Waluna Android anime details and episodes screen",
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
            src: "/screenshots/win-player-episodes.webp",
            label: "Player and episodes",
            alt: "Waluna player window with real episode list and thumbnails",
          },
          {
            src: "/screenshots/win-continue-mini.webp",
            label: "Continue and miniplayer",
            alt: "Continue Watching view with the real floating miniplayer",
            liveSeek: true,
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
            src: "/screenshots/win-info.webp",
            label: "Anime page",
            alt: "Waluna anime info page",
          },
          {
            src: "/screenshots/win-info-details.webp",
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
            src: "/screenshots/win-profile.webp",
            label: "Profile",
            alt: "Clean Waluna profile screen",
            liveGif: PROFILE_AVATAR_GIF,
          },
          {
            src: "/screenshots/win-profile-stats.webp",
            label: "Statistics",
            alt: "Top 5 favorites, activity heatmap, genres, and scores on Waluna profile",
          },
          {
            src: "/screenshots/win-profile-export.webp",
            label: "Export card",
            alt: "Profile card export modal in PNG and GIF",
            liveGif: EXPORT_AVATAR_GIF,
          },
          {
            src: "/screenshots/win-profile-create.webp",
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
            src: "/screenshots/win-library.webp",
            label: "Library",
            alt: "Personal synced anime library in Waluna",
          },
          {
            src: "/screenshots/win-catalog.webp",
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
            src: "/screenshots/win-marketplace.webp",
            label: "Marketplace",
            alt: "Waluna extensions marketplace",
          },
          {
            src: "/screenshots/win-playground.webp",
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
      madePrefix: "Made with",
      madeBy: "by",
    },
  },
};

const rootRef = ref<HTMLElement | null>(null);
const heroRef = ref<HTMLElement | null>(null);
const heroStageRef = ref<HTMLElement | null>(null);
const showcaseRef = ref<HTMLElement | null>(null);
const mobileDeckRef = ref<HTMLElement | null>(null);
const canvasRef = ref<HTMLCanvasElement | null>(null);
const auraRef = ref<HTMLElement | null>(null);
const progressRailRef = ref<HTMLElement | null>(null);

const lang = ref<Lang>("pt");
const showcaseMode = ref<ShowcaseMode>("desktop");
const detectedPlatform = ref<"windows" | "android" | "other">("other");
const activeSectionId = ref<string>("hero");
const lightbox = ref<LightboxItem | null>(null);
const allowMotion = ref(true);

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

const {
  release,
  hasUnreadRelease,
  windowsDownloadUrl,
  androidDownloadUrl,
  initReleaseWatcher,
  openReleaseModal,
} = useLatestRelease();

const t = computed(() => COPY[lang.value]);
const hasAllMobileShots = computed(() => Boolean(mobileMedia.app && mobileMedia.server));

const primaryCtaUrl = computed(() => {
  if (detectedPlatform.value === "android") {
    return androidDownloadUrl.value;
  }
  if (detectedPlatform.value === "windows") {
    return windowsDownloadUrl.value;
  }
  return windowsDownloadUrl.value || release.value.url;
});

const navDots = computed(() => {
  if (showcaseMode.value === "mobile") {
    return [
      { id: "hero", label: t.value.heroNavLabel },
      { id: "mobile-vitrine", label: t.value.modeMobile },
    ];
  }
  return [
    { id: "hero", label: t.value.heroNavLabel },
    ...t.value.scenes.map((s) => ({ id: s.id, label: s.title })),
  ];
});

function setLang(next: Lang) {
  if (lang.value === next) return;
  lang.value = next;
  try {
    localStorage.setItem("waluna_site_lang", next);
  } catch {
    // Ignore storage errors
  }
  if (allowMotion.value && rootRef.value) {
    gsap.fromTo(
      rootRef.value.querySelectorAll(".hero-title, .scene-head h2, .scene-head p"),
      { opacity: 0.45, y: 4 },
      { opacity: 1, y: 0, duration: 0.28, ease: "power2.out", clearProps: "transform,opacity" },
    );
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function openLightbox(item: LightboxItem) {
  lightbox.value = item;
}

function closeLightbox() {
  lightbox.value = null;
}

function onKeydown(ev: KeyboardEvent) {
  if (ev.key === "Escape" && lightbox.value) {
    closeLightbox();
  }
}

function jumpToSection(id: string) {
  const el =
    id === "hero"
      ? heroRef.value
      : rootRef.value?.querySelector<HTMLElement>(`[data-scene-id="${id}"]`);
  el?.scrollIntoView({ behavior: allowMotion.value ? "smooth" : "auto", block: "center" });
}

/* Smooth GPU-composited 3D tilt on Hero via GSAP quickTo (zero tween allocation per mousemove) */
let tiltRx: ((v: number) => void) | null = null;
let tiltRy: ((v: number) => void) | null = null;

function handleTiltMove(ev: PointerEvent) {
  if (ev.pointerType !== "mouse" || !allowMotion.value || !tiltRx || !tiltRy) return;
  const target = ev.currentTarget as HTMLElement | null;
  if (!target) return;
  const rect = target.getBoundingClientRect();
  const nx = (ev.clientX - rect.left) / rect.width - 0.5;
  const ny = (ev.clientY - rect.top) / rect.height - 0.5;
  tiltRy(nx * 4.2);
  tiltRx(-ny * 3.2);
}

function handleTiltLeave() {
  tiltRx?.(0);
  tiltRy?.(0);
}

/* Pure compositor-only poses (transform + opacity + zIndex ONLY, zero CSS filter thrashing) */
function getPoseForSlot(
  total: number,
  offset: number,
  align: "left" | "right" | "center",
  compact: boolean,
) {
  if (total >= 3) {
    if (offset === 0) {
      return { x: 0, y: compact ? 16 : 24, scale: 1, rotateY: 0, opacity: 1, zIndex: 4 };
    }
    if (offset === 1) {
      return {
        x: compact ? 24 : 74,
        y: compact ? -14 : -22,
        scale: compact ? 0.9 : 0.86,
        rotateY: compact ? 0 : -4.5,
        opacity: 0.92,
        zIndex: 3,
      };
    }
    if (offset === total - 1) {
      return {
        x: compact ? -24 : -74,
        y: compact ? -14 : -22,
        scale: compact ? 0.9 : 0.86,
        rotateY: compact ? 0 : 4.5,
        opacity: 0.92,
        zIndex: 2,
      };
    }
    return { x: 0, y: compact ? -24 : -38, scale: 0.78, rotateY: 0, opacity: 0, zIndex: 1 };
  }

  const dir = align === "right" ? -1 : 1;
  if (offset === 0) {
    return { x: compact ? 0 : -dir * 26, y: compact ? 18 : 26, scale: 1, rotateY: 0, opacity: 1, zIndex: 2 };
  }
  return {
    x: compact ? 0 : dir * 44,
    y: compact ? -14 : -24,
    scale: compact ? 0.93 : 0.9,
    rotateY: compact ? 0 : -dir * 3.5,
    opacity: 0.94,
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

  if (immediate || !allowMotion.value) {
    cards.forEach((card, i) => {
      const offset = (i - frontIndex + total) % total;
      gsap.set(card, getPoseForSlot(total, offset, align, compact));
    });
    return;
  }

  const tl = gsap.timeline({ defaults: { overwrite: "auto", force3D: true } });
  const swing = compact ? 16 : 30;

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
      pose = { x: 0, y: 0, scale: 1, rotateZ: 0, opacity: 1, zIndex: 4 };
    } else if (offset === 1) {
      pose = {
        x: compact ? 54 : 118,
        y: compact ? 14 : 20,
        scale: 0.88,
        rotateZ: compact ? 2.5 : 4,
        opacity: 0.92,
        zIndex: 3,
      };
    } else {
      pose = {
        x: compact ? -54 : -118,
        y: compact ? 14 : 20,
        scale: 0.88,
        rotateZ: compact ? -2.5 : -4,
        opacity: 0.92,
        zIndex: 2,
      };
    }

    if (immediate || !allowMotion.value) {
      gsap.set(card, pose);
    } else {
      gsap.to(card, {
        ...pose,
        duration: 0.48,
        ease: "power3.out",
        overwrite: "auto",
        force3D: true,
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

function handleDesktopCardClick(scene: DesktopScene, idx: number, slide: WindowAsset) {
  if (activeIdx[scene.id] === idx) {
    openLightbox(slide);
    return;
  }
  setSceneSlide(scene, idx, true);
}

function setMobileSlide(idx: number) {
  if (mobileActiveIdx.value === idx) {
    const slide = t.value.mobileScene.slides[idx];
    if (slide?.src) {
      openLightbox({ src: slide.src, label: slide.label, alt: slide.alt });
    }
    return;
  }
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
    if (allowMotion.value && mobileDeckRef.value) {
      gsap.fromTo(
        mobileDeckRef.value,
        { opacity: 0, y: 18, scale: 0.96 },
        { opacity: 1, y: 0, scale: 1, duration: 0.42, ease: "power3.out", clearProps: "transform,opacity" },
      );
    }
  }
  if (scrollToGallery && showcaseRef.value) {
    showcaseRef.value.scrollIntoView({ behavior: allowMotion.value ? "smooth" : "auto", block: "start" });
  }
}

/* Optimized ambient lunar dust canvas (visibility-aware, capped DPR, minimal overdraw) */
function startAmbientCanvas() {
  const canvas = canvasRef.value;
  if (!canvas || !allowMotion.value) return;
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return;

  let w = 0;
  let h = 0;
  let rafId = 0;
  let running = true;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);

  const resize = () => {
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();

  const count = w < 720 ? 12 : 22;
  const particles = Array.from({ length: count }, () => ({
    x: Math.random() * w,
    y: Math.random() * h,
    r: 0.8 + Math.random() * 1.3,
    vx: (Math.random() - 0.5) * 0.14,
    vy: -0.08 - Math.random() * 0.18,
    alpha: 0.1 + Math.random() * 0.16,
    phase: Math.random() * Math.PI * 2,
    depth: 0.35 + Math.random() * 0.65,
  }));

  let lastScroll = window.scrollY;
  let scrollBoost = 0;

  const tick = (now: number) => {
    if (!running) return;
    if (!document.hidden) {
      const sy = window.scrollY;
      scrollBoost += (sy - lastScroll) * 0.035;
      scrollBoost *= 0.88;
      lastScroll = sy;

      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy - scrollBoost * p.depth;
        if (p.y < -8) p.y = h + 8;
        else if (p.y > h + 8) p.y = -8;
        if (p.x < -8) p.x = w + 8;
        else if (p.x > w + 8) p.x = -8;

        const twinkle = 0.65 + 0.35 * Math.sin(now * 0.0012 + p.phase);
        ctx.fillStyle = `rgba(244,244,245,${(p.alpha * twinkle).toFixed(3)})`;
        ctx.fillRect(p.x, p.y, p.r * 1.7, p.r * 1.7);
      }
    }
    rafId = window.requestAnimationFrame(tick);
  };

  rafId = window.requestAnimationFrame(tick);
  window.addEventListener("resize", resize, { passive: true });
  return () => {
    running = false;
    window.cancelAnimationFrame(rafId);
    window.removeEventListener("resize", resize);
  };
}

let gsapCtx: gsap.Context | null = null;
let gsapMm: gsap.MatchMedia | null = null;
let resizeTimer: number | undefined;
let stopCanvas: (() => void) | undefined;
let onPointerMoveWindow: ((e: PointerEvent) => void) | undefined;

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
  allowMotion.value = !prefersReducedMotion();

  try {
    if (window.location.pathname.startsWith("/en/")) {
      lang.value = "en";
    } else {
      const saved = localStorage.getItem("waluna_site_lang");
      if (saved === "pt" || saved === "en") {
        lang.value = saved;
      } else if (!navigator.language.toLowerCase().startsWith("pt")) {
        lang.value = "en";
      }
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
  window.addEventListener("keydown", onKeydown);
  stopCanvas = startAmbientCanvas();
  gsap.registerPlugin(ScrollTrigger);

  if (rootRef.value) {
    gsapMm = gsap.matchMedia();
    gsapMm.add("(prefers-reduced-motion: no-preference)", () => {
      gsapCtx = gsap.context(() => {
        const heroTl = gsap.timeline({
          defaults: { ease: "power3.out", clearProps: "transform,opacity" },
        });
        heroTl
          .from(".anim-logo", { y: 16, scale: 0.96, opacity: 0, duration: 0.48 })
          .from(".anim-title", { y: 18, opacity: 0, duration: 0.45 }, "-=0.3")
          .from(".anim-actions", { y: 14, opacity: 0, duration: 0.4 }, "-=0.28")
          .from(".anim-stage", { y: 26, scale: 0.97, opacity: 0, duration: 0.6 }, "-=0.22");

        // Pre-bind Hero 3D tilt quickTo setters (zero GC churn on hover)
        if (heroStageRef.value) {
          tiltRx = gsap.quickTo(heroStageRef.value, "rotateX", { duration: 0.4, ease: "power2.out" });
          tiltRy = gsap.quickTo(heroStageRef.value, "rotateY", { duration: 0.4, ease: "power2.out" });
        }

        // Smooth lunar cursor aura
        if (auraRef.value) {
          const xTo = gsap.quickTo(auraRef.value, "x", { duration: 0.7, ease: "power3.out" });
          const yTo = gsap.quickTo(auraRef.value, "y", { duration: 0.7, ease: "power3.out" });
          gsap.set(auraRef.value, { x: window.innerWidth * 0.5, y: 260, opacity: 1 });
          onPointerMoveWindow = (e: PointerEvent) => {
            if (e.pointerType !== "mouse") return;
            xTo(e.clientX);
            yTo(e.clientY);
          };
          window.addEventListener("pointermove", onPointerMoveWindow, { passive: true });
        }

        // Top scroll progress hairline
        if (progressRailRef.value) {
          gsap.fromTo(
            progressRailRef.value,
            { scaleX: 0 },
            {
              scaleX: 1,
              ease: "none",
              scrollTrigger: {
                trigger: rootRef.value,
                start: "top top",
                end: "bottom bottom",
                scrub: 0.2,
              },
            },
          );
        }

        // Hero window gentle depth parallax
        gsap.to(".hero-window-img", {
          y: -16,
          scale: 1.012,
          ease: "none",
          scrollTrigger: {
            trigger: ".anim-stage",
            start: "top 85%",
            end: "bottom 15%",
            scrub: 0.5,
            invalidateOnRefresh: true,
          },
        });

        // Fade out subtle scroll cue once scrolling starts
        gsap.to(".scroll-cue", {
          opacity: 0,
          y: -8,
          ease: "none",
          scrollTrigger: {
            trigger: ".hero",
            start: "top top",
            end: "+=180",
            scrub: true,
          },
        });

        if (heroRef.value) {
          ScrollTrigger.create({
            trigger: heroRef.value,
            start: "top center",
            end: "bottom center",
            onEnter: () => (activeSectionId.value = "hero"),
            onEnterBack: () => (activeSectionId.value = "hero"),
          });
        }

        gsap.utils.toArray<HTMLElement>(".cinema-scene").forEach((sceneEl) => {
          const sceneId = sceneEl.dataset.sceneId || "";
          const sceneObj = COPY.pt.scenes.find((s) => s.id === sceneId);
          const head = sceneEl.querySelector(".scene-head");
          const deckWrap = sceneEl.querySelector(".deck-wrap");

          if (sceneId) {
            ScrollTrigger.create({
              trigger: sceneEl,
              start: "top center",
              end: "bottom center",
              onEnter: () => (activeSectionId.value = sceneId),
              onEnterBack: () => (activeSectionId.value = sceneId),
            });
          }

          if (head) {
            gsap.from(head, {
              y: 20,
              opacity: 0,
              duration: 0.5,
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
              duration: 0.65,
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

  // Automatically check GitHub for newer releases, update download buttons & show modal once for unseen version
  initReleaseWatcher(true);
});

onUnmounted(() => {
  window.removeEventListener("resize", handleResize);
  window.removeEventListener("keydown", onKeydown);
  if (onPointerMoveWindow) {
    window.removeEventListener("pointermove", onPointerMoveWindow);
  }
  window.clearTimeout(resizeTimer);
  stopCanvas?.();
  gsapCtx?.revert();
  gsapMm?.revert();
});
</script>

<template>
  <main ref="rootRef" class="waluna-landing">
    <!-- CINEMA ATMOSPHERE LAYERS (PURE MONOCHROME DEPTH, GPU-LIGHT) -->
    <div class="cinema-backdrop" aria-hidden="true">
      <div class="cinema-mesh" />
      <div class="cinema-dots" />
      <div ref="auraRef" class="cursor-aura" />
      <canvas ref="canvasRef" class="cinema-canvas" />
    </div>

    <!-- TOP SCROLL PROGRESS HAIRLINE -->
    <div ref="progressRailRef" class="scroll-rail" aria-hidden="true" />

    <!-- LANGUAGE SWITCHER WITH CRISP FLAG ICONS -->
    <div class="lang-switch" role="group" aria-label="Language">
      <button
        type="button"
        class="lang-btn"
        :class="{ active: lang === 'pt' }"
        :aria-pressed="lang === 'pt'"
        @click="setLang('pt')"
      >
        <svg class="lang-flag" viewBox="0 0 20 20" aria-hidden="true">
          <clipPath id="flag-br-clip"><circle cx="10" cy="10" r="9" /></clipPath>
          <g clip-path="url(#flag-br-clip)">
            <rect width="20" height="20" fill="#168049" />
            <polygon points="10,3.2 17.5,10 10,16.8 2.5,10" fill="#f2c94c" />
            <circle cx="10" cy="10" r="3.4" fill="#1d4d8f" />
            <path d="M6.8 9.7c2-.9 4.4-.7 6.3.5" stroke="#f4f4f5" stroke-width="0.9" fill="none" />
          </g>
        </svg>
        <span>PT</span>
      </button>
      <button
        type="button"
        class="lang-btn"
        :class="{ active: lang === 'en' }"
        :aria-pressed="lang === 'en'"
        @click="setLang('en')"
      >
        <svg class="lang-flag" viewBox="0 0 20 20" aria-hidden="true">
          <clipPath id="flag-us-clip"><circle cx="10" cy="10" r="9" /></clipPath>
          <g clip-path="url(#flag-us-clip)">
            <rect width="20" height="20" fill="#e5e7eb" />
            <rect y="0" width="20" height="2.4" fill="#c0392b" />
            <rect y="4.4" width="20" height="2.2" fill="#c0392b" />
            <rect y="8.8" width="20" height="2.2" fill="#c0392b" />
            <rect y="13.2" width="20" height="2.2" fill="#c0392b" />
            <rect y="17.6" width="20" height="2.4" fill="#c0392b" />
            <rect width="10.2" height="10.8" fill="#1e3a6e" />
            <circle cx="3.2" cy="3.2" r="0.7" fill="#f4f4f5" />
            <circle cx="6.8" cy="3.2" r="0.7" fill="#f4f4f5" />
            <circle cx="5" cy="5.6" r="0.7" fill="#f4f4f5" />
            <circle cx="3.2" cy="8" r="0.7" fill="#f4f4f5" />
            <circle cx="6.8" cy="8" r="0.7" fill="#f4f4f5" />
          </g>
        </svg>
        <span>EN</span>
      </button>
    </div>

    <!-- MINIMALIST SIDE SCENE DOTS (DESKTOP WIDE) -->
    <nav class="scene-rail" aria-label="Sections">
      <button
        v-for="dot in navDots"
        :key="dot.id"
        type="button"
        class="rail-dot"
        :class="{ 'is-active': activeSectionId === dot.id }"
        :aria-label="dot.label"
        :title="dot.label"
        @click="jumpToSection(dot.id)"
      />
    </nav>

    <!-- HERO: CENTERED WALUNA LOGO + CLEAN DOWNLOAD & PLATFORM ICONS -->
    <section ref="heroRef" class="hero">
      <div class="hero-center">
        <a :href="withBase('/')" class="brand-mark anim-logo" aria-label="Waluna">
          <img :src="withBase('/logo.svg')" alt="Waluna" width="248" height="100" />
        </a>

        <h1 class="hero-title anim-title">
          <span>{{ t.headlinePrimary }}</span>
          <span class="hero-title-muted">{{ t.headlineSecondary }}</span>
        </h1>

        <div class="hero-actions anim-actions">
          <div class="download-cluster">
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
              <span>{{ t.downloadLabel }}</span>
            </a>

            <a
              class="cta-icon-btn"
              :href="windowsDownloadUrl"
              target="_blank"
              rel="noreferrer"
              :aria-label="t.downloadWinTitle"
              :title="t.downloadWinTitle"
            >
              <svg class="fill-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M3 5.5 10.5 4.4v7.1H3V5.5Zm8.8-1.3L21 3v8.5h-9.2V4.2ZM3 12.8h7.5v7.1L3 18.8v-6Zm8.8 0H21V21l-9.2-1.3v-6.9Z" />
              </svg>
            </a>

            <a
              class="cta-icon-btn"
              :href="androidDownloadUrl"
              target="_blank"
              rel="noreferrer"
              :aria-label="t.downloadAndroidTitle"
              :title="t.downloadAndroidTitle"
            >
              <svg class="fill-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M17.53 9.48 19.2 6.6a.48.48 0 0 0-.17-.65.47.47 0 0 0-.65.17l-1.7 2.93A10.1 10.1 0 0 0 12 8c-1.68 0-3.27.38-4.68 1.05L5.62 6.12a.47.47 0 0 0-.65-.17.48.48 0 0 0-.17.65l1.67 2.88A8.74 8.74 0 0 0 2.5 16.5h19a8.74 8.74 0 0 0-3.97-7.02ZM8.25 13.75a1 1 0 1 1 0-2 1 1 0 0 1 0 2Zm7.5 0a1 1 0 1 1 0-2 1 1 0 0 1 0 2Z" />
              </svg>
            </a>
          </div>

          <a
            class="cta-secondary"
            :href="withBase(lang === 'en' ? '/en/guide/getting-started.html' : '/guide/getting-started.html')"
          >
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

        <button
          type="button"
          class="release-pill anim-actions"
          :class="{ 'has-unread': hasUnreadRelease }"
          @click="openReleaseModal"
        >
          <span class="release-pill-dot" aria-hidden="true" />
          <span class="release-pill-tag">{{ release.tag }}</span>
          <span class="release-pill-sep" aria-hidden="true" />
          <span class="release-pill-label">{{ t.releasePillLabel }}</span>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="m6 3.5 4.5 4.5L6 12.5" />
          </svg>
        </button>
      </div>

      <figure
        ref="heroStageRef"
        class="hero-stage anim-stage"
        @pointermove="handleTiltMove"
        @pointerleave="handleTiltLeave"
        @click="openLightbox({ src: '/screenshots/win-home.webp', label: 'Waluna Desktop', alt: t.heroAlt })"
      >
        <div class="stage-glow" aria-hidden="true" />
        <img
          :src="withBase('/screenshots/win-home.webp')"
          :alt="t.heroAlt"
          class="hero-window-img"
          width="1320"
          height="814"
          fetchpriority="high"
          decoding="async"
        />
        <span class="zoom-pill" :aria-label="t.zoomHint">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <polyline points="15 3 21 3 21 9" />
            <polyline points="9 21 3 21 3 15" />
            <line x1="21" y1="3" x2="14" y2="10" />
            <line x1="3" y1="21" x2="10" y2="14" />
          </svg>
        </span>
      </figure>

      <div class="scroll-cue" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d="m7 10 5 5 5-5" />
        </svg>
      </div>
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

    <!-- DESKTOP INTERACTIVE VITRINE SCENES -->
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
          <div class="scene-glow" aria-hidden="true" />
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
              :class="{ 'is-back': activeIdx[scene.id] !== idx, 'is-front': activeIdx[scene.id] === idx }"
              :aria-label="slide.label"
              :title="activeIdx[scene.id] !== idx ? t.swapHint : t.zoomHint"
              @click="handleDesktopCardClick(scene, idx, slide)"
            >
              <img
                :src="withBase(slide.src)"
                :alt="slide.alt"
                loading="lazy"
                decoding="async"
                width="1320"
                height="814"
              />

              <!-- Live animated profile GIF overlay (scales pixel-exact at all sizes) -->
              <img
                v-if="slide.liveGif && allowMotion"
                :src="withBase(slide.liveGif.src)"
                alt=""
                aria-hidden="true"
                loading="lazy"
                decoding="async"
                class="live-gif-overlay"
                :class="{ 'is-circle': slide.liveGif.rounded }"
                :style="{
                  left: slide.liveGif.left,
                  top: slide.liveGif.top,
                  width: slide.liveGif.width,
                  height: slide.liveGif.height,
                }"
              />

              <!-- Subtle live playback progression inside the real miniplayer seekbar -->
              <span v-if="slide.liveSeek && allowMotion" class="live-mini-seek" aria-hidden="true">
                <span class="live-mini-seek-fill" />
              </span>

              <span v-if="activeIdx[scene.id] === idx" class="zoom-pill" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <polyline points="15 3 21 3 21 9" />
                  <polyline points="9 21 3 21 3 15" />
                  <line x1="21" y1="3" x2="14" y2="10" />
                  <line x1="3" y1="21" x2="10" y2="14" />
                </svg>
              </span>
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

    <!-- ANDROID & WALUNA SERVER INTERACTIVE PHONE VITRINE -->
    <section v-show="showcaseMode === 'mobile'" class="scenes mobile-section">
      <article data-scene-id="mobile-vitrine" class="cinema-scene">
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
                decoding="async"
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

    <!-- ULTRA-MINIMAL CENTERED FOOTER WITH ICONS & SIGNATURE -->
    <footer class="minimal-footer">
      <nav class="footer-links" aria-label="Links">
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
          <span>{{ t.footer.extensions }}</span>
        </a>
        <a :href="withBase(lang === 'en' ? '/en/guide/getting-started.html' : '/guide/getting-started.html')">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          </svg>
          <span>{{ t.footer.wiki }}</span>
        </a>
        <a :href="release.url" target="_blank" rel="noreferrer">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
            <circle cx="7" cy="7" r="1.2" />
          </svg>
          <span>{{ t.footer.releases }}</span>
        </a>
        <a :href="withBase(lang === 'en' ? '/en/llms.txt' : '/llms.txt')" target="_blank">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <path d="M9 14l2 2 4-4" />
          </svg>
          <span>llms.txt</span>
        </a>
      </nav>

      <p class="footer-credit">
        <span>{{ t.footer.madePrefix }}</span>
        <svg class="heart-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 21.35 10.55 20.03C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35Z" />
        </svg>
        <span>{{ t.footer.madeBy }}</span>
        <a href="https://github.com/kyl8" target="_blank" rel="noreferrer" class="credit-author">kyl</a>
      </p>
    </footer>

    <!-- CINEMA LIGHTBOX MODAL FOR FULL WINDOW INSPECTION (WITH LIVE GIF!) -->
    <Transition name="lb-fade">
      <div
        v-if="lightbox"
        class="cinema-lightbox"
        role="dialog"
        aria-modal="true"
        :aria-label="lightbox.label"
        @click.self="closeLightbox"
      >
        <div class="lightbox-inner">
          <div class="lightbox-bar">
            <span>{{ lightbox.label }}</span>
            <button type="button" class="lightbox-close" :aria-label="t.closeLabel" @click="closeLightbox">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
          <div class="lightbox-stage">
            <img :src="withBase(lightbox.src)" :alt="lightbox.alt" />
            <img
              v-if="lightbox.liveGif && allowMotion"
              :src="withBase(lightbox.liveGif.src)"
              alt=""
              aria-hidden="true"
              class="live-gif-overlay"
              :class="{ 'is-circle': lightbox.liveGif.rounded }"
              :style="{
                left: lightbox.liveGif.left,
                top: lightbox.liveGif.top,
                width: lightbox.liveGif.width,
                height: lightbox.liveGif.height,
              }"
            />
          </div>
        </div>
      </div>
    </Transition>
    <!-- AUTO-UPDATING WALUNA RELEASE CHANGELOG MODAL -->
    <ReleaseModal :lang="lang" :platform="detectedPlatform" />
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

/* ATMOSPHERIC MONOCHROME CINEMA BACKDROP */
.cinema-backdrop {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  overflow: hidden;
  contain: strict;
}

.cinema-mesh {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(ellipse 75% 48% at 50% -6%, rgba(244, 244, 245, 0.065) 0%, rgba(244, 244, 245, 0.015) 45%, transparent 72%),
    radial-gradient(ellipse 52% 42% at 15% 42%, rgba(228, 228, 231, 0.03) 0%, transparent 70%),
    radial-gradient(ellipse 52% 42% at 85% 68%, rgba(228, 228, 231, 0.03) 0%, transparent 70%),
    radial-gradient(ellipse 68% 36% at 50% 106%, rgba(244, 244, 245, 0.04) 0%, transparent 72%);
}

.cinema-dots {
  position: absolute;
  inset: 0;
  background-image: radial-gradient(rgba(244, 244, 245, 0.07) 1px, transparent 1px);
  background-size: 32px 32px;
  mask-image: radial-gradient(ellipse 82% 72% at 50% 24%, rgba(0, 0, 0, 0.85) 0%, rgba(0, 0, 0, 0.25) 55%, transparent 92%);
  -webkit-mask-image: radial-gradient(ellipse 82% 72% at 50% 24%, rgba(0, 0, 0, 0.85) 0%, rgba(0, 0, 0, 0.25) 55%, transparent 92%);
}

.cursor-aura {
  position: fixed;
  top: 0;
  left: 0;
  width: 620px;
  height: 620px;
  margin-left: -310px;
  margin-top: -310px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(244, 244, 245, 0.045) 0%, rgba(244, 244, 245, 0.012) 38%, transparent 68%);
  opacity: 0;
  will-change: transform;
}

.cinema-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}

.scroll-rail {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  z-index: 40;
  background: linear-gradient(90deg, rgba(244, 244, 245, 0.25), rgba(244, 244, 245, 0.8));
  transform-origin: left center;
  transform: scaleX(0);
  pointer-events: none;
}

/* LANGUAGE SWITCHER WITH SVG FLAGS */
.lang-switch {
  position: fixed;
  top: 20px;
  right: 24px;
  z-index: 30;
  display: inline-flex;
  gap: 3px;
  padding: 4px;
  border-radius: 999px;
  background: rgba(17, 17, 20, 0.92);
}

.lang-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 0;
  background: transparent;
  color: var(--w-ink-subtle);
  font-family: var(--w-font-display);
  font-size: 11.5px;
  font-weight: 600;
  padding: 5px 10px 5px 7px;
  border-radius: 999px;
  cursor: pointer;
  transition: background-color 160ms ease, color 160ms ease;
}

.lang-flag {
  width: 15px;
  height: 15px;
  display: block;
  flex-shrink: 0;
  opacity: 0.72;
  transition: opacity 160ms ease;
}

.lang-btn:hover {
  color: var(--w-ink);
}

.lang-btn:hover .lang-flag,
.lang-btn.active .lang-flag {
  opacity: 1;
}

.lang-btn.active {
  background: var(--w-surface-active);
  color: var(--w-ink);
}

/* SIDE SCENE DOTS */
.scene-rail {
  position: fixed;
  right: 22px;
  top: 50%;
  transform: translateY(-50%);
  z-index: 25;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.rail-dot {
  width: 6px;
  height: 6px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: rgba(244, 244, 245, 0.22);
  cursor: pointer;
  transition: height 220ms ease, background-color 180ms ease, transform 180ms ease;
}

.rail-dot:hover {
  background: rgba(244, 244, 245, 0.65);
  transform: scale(1.25);
}

.rail-dot.is-active {
  height: 22px;
  background: var(--w-ink);
}

@media (max-width: 1240px) {
  .scene-rail {
    display: none;
  }
}

/* HERO */
.hero {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 1220px;
  margin: 0 auto;
  padding: clamp(64px, 10vh, 112px) 24px 0;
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
  transition: transform 220ms ease;
}

.brand-mark:hover {
  transform: scale(1.03);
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
  align-items: center;
  gap: 10px;
}

.download-cluster {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  border-radius: 13px;
  background: var(--w-surface);
}

.cta-primary,
.cta-secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  height: 40px;
  padding: 0 22px;
  border-radius: 9px;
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

.cta-icon-btn {
  display: inline-grid;
  place-items: center;
  width: 38px;
  height: 40px;
  border-radius: 9px;
  background: transparent;
  color: var(--w-ink-muted) !important;
  text-decoration: none !important;
  transition: background-color 150ms ease, color 150ms ease, transform 150ms ease;
}

.cta-icon-btn:hover {
  background: var(--w-surface-active);
  color: var(--w-ink) !important;
  transform: translateY(-1px);
}

.cta-icon-btn svg {
  width: 16px;
  height: 16px;
}

.cta-secondary {
  height: 48px;
  padding: 0 22px;
  border-radius: 13px;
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

.fill-icon {
  fill: currentColor !important;
  stroke: none !important;
}

.platform-icons {
  margin-top: 24px;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 18px;
}

.plat {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  border: 0;
  padding: 5px 9px;
  border-radius: 8px;
  background: transparent;
  font-family: var(--w-font-sans);
  font-size: 13px;
  color: var(--w-ink-subtle);
  cursor: pointer;
  transition: color 140ms ease, background-color 140ms ease, transform 140ms ease;
}

.plat:hover {
  color: var(--w-ink);
  background: var(--w-surface);
  transform: translateY(-1px);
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

.release-pill {
  margin-top: 18px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  padding: 0 12px;
  border: 0;
  border-radius: 999px;
  background: var(--w-surface);
  color: var(--w-ink-muted);
  font-family: var(--w-font-display);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 150ms ease, color 150ms ease, transform 150ms ease;
}

.release-pill:hover {
  background: var(--w-surface-hover);
  color: var(--w-ink);
  transform: translateY(-1px);
}

.release-pill-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: #52525b;
  transition: background-color 150ms ease;
}

.release-pill.has-unread .release-pill-dot {
  background: var(--w-ink);
  box-shadow: 0 0 0 3px rgba(244, 244, 245, 0.14);
}

.release-pill-tag {
  font-family: var(--w-font-mono);
  font-size: 11px;
  color: var(--w-ink);
}

.release-pill-sep {
  width: 1px;
  height: 11px;
  background: rgba(255, 255, 255, 0.1);
}

.release-pill-label {
  color: var(--w-ink-muted);
}

.release-pill svg {
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.hero-stage {
  position: relative;
  margin: clamp(38px, 6vh, 66px) auto 0;
  max-width: 1080px;
  perspective: 1400px;
  transform-style: preserve-3d;
  cursor: zoom-in;
}

.stage-glow,
.scene-glow {
  position: absolute;
  inset: -10% -6%;
  background: radial-gradient(
    ellipse 64% 52% at 50% 50%,
    rgba(244, 244, 245, 0.05) 0%,
    rgba(244, 244, 245, 0.012) 48%,
    transparent 74%
  );
  pointer-events: none;
  z-index: 0;
}

.hero-window-img {
  position: relative;
  z-index: 1;
  display: block;
  width: 100%;
  height: auto;
  border-radius: 14px;
  box-shadow: var(--w-shadow-cinema);
}

.zoom-pill {
  position: absolute;
  right: 14px;
  bottom: 14px;
  z-index: 5;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: rgba(11, 11, 14, 0.84);
  color: var(--w-ink);
  opacity: 0;
  transform: translateY(4px) scale(0.95);
  transition: opacity 180ms ease, transform 180ms ease;
  pointer-events: none;
}

.zoom-pill svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.9;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.hero-stage:hover .zoom-pill,
.deck-card.is-front:hover .zoom-pill {
  opacity: 1;
  transform: translateY(0) scale(1);
}

.scroll-cue {
  display: grid;
  place-items: center;
  margin: 28px auto 0;
  color: var(--w-ink-subtle);
  animation: cue-float 2.4s ease-in-out infinite;
}

.scroll-cue svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

@keyframes cue-float {
  0%, 100% { transform: translateY(0); opacity: 0.45; }
  50% { transform: translateY(5px); opacity: 0.9; }
}

/* PLATFORM MODE SWITCHER */
.platform-bar {
  position: relative;
  z-index: 1;
  display: flex;
  justify-content: center;
  margin-top: clamp(54px, 8vh, 96px);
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

/* INTERACTIVE VITRINE SCENES (CSS CONTAINMENT FOR 120FPS SCROLL) */
.scenes {
  position: relative;
  z-index: 1;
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
  contain: layout style;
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
  position: relative;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 36px;
}

.window-deck {
  position: relative;
  z-index: 1;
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
  background: #09090b;
  overflow: hidden;
  box-shadow: 0 32px 84px -24px rgba(0, 0, 0, 0.92);
  transform-origin: center center;
  cursor: zoom-in;
}

/* Pure GPU-composited scrim for back cards (replaces expensive CSS filter: brightness) */
.deck-card::after,
.phone-card::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 4;
  background: #060608;
  opacity: 0;
  pointer-events: none;
  transition: opacity 240ms ease;
}

.deck-card.is-back,
.phone-card.is-back {
  cursor: pointer;
}

.deck-card.is-back::after,
.phone-card.is-back::after {
  opacity: 0.44;
}

.deck-card.is-back:hover::after,
.phone-card.is-back:hover::after {
  opacity: 0.22;
}

.deck-card > img:first-of-type {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
  user-select: none;
}

/* LIVE ANIMATED PROFILE AVATAR GIF OVERLAY */
.live-gif-overlay {
  position: absolute;
  z-index: 2;
  object-fit: cover;
  object-position: center center;
  pointer-events: none;
  user-select: none;
  display: block;
}

.live-gif-overlay.is-circle {
  border-radius: 9999px;
}

/* LIVE MINIPLAYER SEEKBAR PROGRESSION */
.live-mini-seek {
  position: absolute;
  left: 69.7%;
  top: 90.85%;
  width: 27.88%;
  height: 0.37%;
  border-radius: 999px;
  overflow: hidden;
  z-index: 2;
  pointer-events: none;
}

.live-mini-seek-fill {
  display: block;
  width: 100%;
  height: 100%;
  background: #f4f4f5;
  transform-origin: left center;
  animation: mini-seek-play 18s linear infinite;
}

@keyframes mini-seek-play {
  0% { transform: scaleX(0.56); }
  100% { transform: scaleX(0.84); }
}

.deck-switch {
  position: relative;
  z-index: 1;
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
  box-shadow: 0 32px 84px -24px rgba(0, 0, 0, 0.92);
  transform-origin: center center;
  cursor: default;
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

/* ULTRA-MINIMAL FOOTER WITH ICONS & SIGNATURE */
.minimal-footer {
  position: relative;
  z-index: 1;
  max-width: 960px;
  margin: clamp(92px, 12vh, 144px) auto 0;
  padding: 28px 24px 52px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20px;
  text-align: center;
}

.footer-links {
  display: inline-flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  font-size: 13px;
}

.footer-links a {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 12px;
  border-radius: 9px;
  color: var(--w-ink-subtle);
  text-decoration: none;
  transition: color 150ms ease, background-color 150ms ease, transform 150ms ease;
}

.footer-links a:hover {
  color: var(--w-ink);
  background: var(--w-surface);
  transform: translateY(-1px);
}

.footer-links svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
  flex-shrink: 0;
}

.footer-credit {
  margin: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12.5px;
  color: var(--w-ink-subtle);
}

.heart-icon {
  width: 13px;
  height: 13px;
  fill: #e4e4e7;
  transition: transform 200ms ease, fill 200ms ease;
}

.footer-credit:hover .heart-icon {
  fill: #f43f5e;
  transform: scale(1.2);
}

.credit-author {
  font-family: var(--w-font-display);
  font-weight: 600;
  color: var(--w-ink-muted);
  text-decoration: none;
  transition: color 150ms ease;
}

.credit-author:hover {
  color: var(--w-ink);
}

/* CINEMA LIGHTBOX */
.cinema-lightbox {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: grid;
  place-items: center;
  padding: 28px;
  background: rgba(5, 5, 7, 0.92);
}

.lightbox-inner {
  width: min(1220px, 100%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}

.lightbox-bar {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-family: var(--w-font-display);
  font-size: 13.5px;
  font-weight: 500;
  color: var(--w-ink-muted);
}

.lightbox-close {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border: 0;
  border-radius: 9px;
  background: var(--w-surface);
  color: var(--w-ink);
  cursor: pointer;
  transition: background-color 140ms ease;
}

.lightbox-close:hover {
  background: var(--w-surface-active);
}

.lightbox-close svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}

.lightbox-stage {
  position: relative;
  width: min(100%, calc(82vh * 1320 / 814));
  aspect-ratio: 1320 / 814;
  border-radius: 14px;
  overflow: hidden;
  box-shadow: var(--w-shadow-cinema);
}

.lightbox-stage > img:first-of-type {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.lb-fade-enter-active,
.lb-fade-leave-active {
  transition: opacity 220ms ease;
}

.lb-fade-enter-active .lightbox-inner,
.lb-fade-leave-active .lightbox-inner {
  transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.lb-fade-enter-from,
.lb-fade-leave-to {
  opacity: 0;
}

.lb-fade-enter-from .lightbox-inner,
.lb-fade-leave-to .lightbox-inner {
  transform: scale(0.96);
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

  .download-cluster {
    width: 100%;
    justify-content: center;
  }

  .cta-primary {
    flex: 1;
  }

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
    gap: 10px;
  }

  .footer-links {
    gap: 4px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .scroll-cue,
  .live-mini-seek-fill {
    animation: none;
  }

  .cta-primary,
  .cta-secondary,
  .cta-icon-btn,
  .lang-btn,
  .deck-tab,
  .platform-tab,
  .plat,
  .rail-dot {
    transition: none;
  }
}
</style>
