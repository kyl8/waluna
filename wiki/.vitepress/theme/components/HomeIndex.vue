<script setup lang="ts">
import { withBase } from "vitepress";

const cards = [
  {
    title: "Arquitetura",
    description:
      "Mapa visual do núcleo Rust, players, plugins Lua e sources QuickJS, com caminhos reais.",
    href: "/architecture.html",
    icon: "architecture",
  },
  {
    title: "Sistema de Plugins",
    description:
      "Runtime Lua 5.4 em sandbox, permissões, hooks, manifesto e serviços do app.",
    href: "/plugins/overview.html",
    icon: "plugins",
  },
  {
    title: "Criar um Plugin",
    description:
      "Monte o Session Tracker do zero, arquivo por arquivo, dentro da pasta de plugins.",
    href: "/plugins/guide.html",
    icon: "terminal",
  },
  {
    title: "Criar uma Source",
    description:
      "Manifesto, busca, episódios, streams e proxy de mídia para o QuickJS.",
    href: "/sources/guide.html",
    icon: "globe",
  },
  {
    title: "Referência de APIs",
    description:
      "Índice pesquisável de waluna.* e do runtime QuickJS, com exemplos e permissões.",
    href: "/reference/apis.html",
    icon: "code",
  },
  {
    title: "Debug e Testes",
    description:
      "Bancada HTTP, reload de plugins e sources, logs e checklist de publicação.",
    href: "/guides/debug-publish.html",
    icon: "bug",
  },
  {
    title: "Repositório",
    description: "Código-fonte, histórico de commits e issues no GitHub.",
    href: "https://github.com/kyl8/waluna",
    icon: "git",
    external: true,
  },
  {
    title: "Releases",
    description: "Builds portáteis e versões beta para download.",
    href: "https://github.com/kyl8/waluna/releases",
    icon: "download",
    external: true,
  },
];
</script>

<template>
  <div class="home-shell">
    <header class="home-logo">
      <a :href="withBase('/')" aria-label="Waluna">
        <img :src="withBase('/logo.svg')" alt="Waluna" width="686" height="274" />
      </a>
    </header>

    <nav class="home-grid" aria-label="Seções da documentação">
      <a
        v-for="card in cards"
        :key="card.title"
        class="home-card"
        :href="card.external ? card.href : withBase(card.href)"
        :target="card.external ? '_blank' : undefined"
        :rel="card.external ? 'noreferrer' : undefined"
      >
        <span class="card-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <template v-if="card.icon === 'architecture'">
              <path d="M12 3 3 7.5l9 4.5 9-4.5L12 3Z" />
              <path d="m3 12 9 4.5 9-4.5" />
              <path d="m3 16.5 9 4.5 9-4.5" />
            </template>
            <template v-else-if="card.icon === 'plugins'">
              <path d="M12 3v4a2 2 0 1 0 2 2h4" />
              <path d="M4 7a2 2 0 0 1 2-2h4v3a2 2 0 1 0 2 2v9H6a2 2 0 0 1-2-2V7Z" />
              <path d="M13 19h5a2 2 0 0 0 2-2v-5h-3a2 2 0 1 1-2-2" />
            </template>
            <template v-else-if="card.icon === 'terminal'">
              <path d="m5 8 4 4-4 4" />
              <path d="M12 16h7" />
              <rect x="3" y="4" width="18" height="16" rx="2" />
            </template>
            <template v-else-if="card.icon === 'globe'">
              <circle cx="12" cy="12" r="9" />
              <path d="M3 12h18" />
              <path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z" />
            </template>
            <template v-else-if="card.icon === 'code'">
              <path d="m8 8-4 4 4 4" />
              <path d="m16 8 4 4-4 4" />
              <path d="m13.5 5-3 14" />
            </template>
            <template v-else-if="card.icon === 'bug'">
              <path d="M8 9h8a4 4 0 0 1 4 4v2a8 8 0 0 1-16 0v-2a4 4 0 0 1 4-4Z" />
              <path d="M9 5a3 3 0 0 1 6 0" />
              <path d="M4 13h4M16 13h4M5 20l3-2M19 20l-3-2M5 7l3 2M19 7l-3 2" />
            </template>
            <template v-else-if="card.icon === 'git'">
              <circle cx="6" cy="5" r="2" />
              <circle cx="6" cy="19" r="2" />
              <circle cx="18" cy="9" r="2" />
              <path d="M6 7v10" />
              <path d="M6 15a6 6 0 0 0 6-6h4" />
            </template>
            <template v-else>
              <path d="M12 4v11" />
              <path d="m8 11 4 4 4-4" />
              <path d="M4 19h16" />
            </template>
          </svg>
        </span>
        <span class="card-title">{{ card.title }}</span>
        <span class="card-desc">{{ card.description }}</span>
      </a>
    </nav>

    <footer class="home-footer">
      <div class="home-meta">
        <span>Documentação do Waluna</span>
        <span aria-hidden="true">·</span>
        <a href="https://github.com/kyl8/waluna" target="_blank" rel="noreferrer">GitHub</a>
      </div>
      <p class="home-credit">
        Inspirado por
        <a href="https://wotaku.wiki" target="_blank" rel="noreferrer">Wotaku</a>.
        Todo o crédito a eles.
      </p>
    </footer>
  </div>
</template>

<style scoped>
.home-shell {
	display: flex;
	flex-direction: column;
	align-items: center;
	width: 100%;
	min-height: calc(100vh - 64px);
	padding: clamp(44px, 8vh, 92px) 24px 36px;
	background: #0c0c0e;
}

.home-logo {
	margin-bottom: clamp(56px, 11vh, 112px);
}

.home-logo a {
	display: block;
	text-decoration: none;
}

.home-logo img {
	display: block;
	width: clamp(220px, 25vw, 316px);
	height: auto;
	filter: drop-shadow(0 18px 32px rgba(0, 0, 0, 0.55));
}

.home-grid {
	display: grid;
	grid-template-columns: repeat(4, minmax(0, 1fr));
	gap: 22px;
	width: min(1128px, 100%);
}

.home-card {
	display: flex;
	flex-direction: column;
	align-items: flex-start;
	min-height: 200px;
	padding: 22px 22px 24px;
	border: 1px solid #252529;
	border-radius: 10px;
	background: #111114;
	text-decoration: none !important;
	transition:
		background-color 160ms ease,
		border-color 160ms ease,
		transform 160ms ease,
		box-shadow 160ms ease;
}

.home-card:hover {
	border-color: #3b3b42;
	background: #151519;
	transform: translateY(-2px);
	box-shadow: 0 12px 26px -16px rgba(0, 0, 0, 0.7);
}

.home-card:focus-visible {
	outline: 2px solid #a1a1aa;
	outline-offset: 2px;
}

.card-icon {
	display: grid;
	place-items: center;
	width: 44px;
	height: 44px;
	margin-bottom: 36px;
	border: 1px solid #2a2a30;
	border-radius: 9px;
	background: #18181c;
	color: #d4d4d8;
	transition:
		border-color 160ms ease,
		color 160ms ease;
}

.home-card:hover .card-icon {
	border-color: #44444d;
	color: #fafafa;
}

.card-icon svg {
	width: 22px;
	height: 22px;
	fill: none;
	stroke: currentColor;
	stroke-width: 1.65;
	stroke-linecap: round;
	stroke-linejoin: round;
}

.card-title {
	font-size: 15px;
	font-weight: 600;
	line-height: 1.35;
	letter-spacing: -0.01em;
	color: #f4f4f5;
}

.card-desc {
	margin-top: 6px;
	font-size: 13px;
	line-height: 1.55;
	color: #9b9ba5;
	text-wrap: pretty;
}

.home-footer {
	margin-top: auto;
	padding-top: 64px;
	text-align: center;
}

.home-meta {
	display: flex;
	align-items: center;
	justify-content: center;
	gap: 8px;
	font-size: 11.5px;
	color: #6c6c76;
}

.home-credit {
	margin: 10px 0 0;
	font-size: 11.5px;
	line-height: 1.5;
	color: #6c6c76;
}

.home-meta a,
.home-credit a {
	color: #8a8a94;
	text-decoration: none;
	transition: color 140ms ease;
}

.home-meta a:hover,
.home-credit a:hover {
	color: #e4e4e7;
}

@media (max-width: 980px) {
	.home-grid {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}

	.home-logo {
		margin-bottom: 56px;
	}
}

@media (max-width: 560px) {
	.home-shell {
		padding: 36px 18px 28px;
	}

	.home-grid {
		grid-template-columns: 1fr;
		gap: 14px;
	}

	.home-card {
		min-height: 0;
		padding: 18px;
	}

	.card-icon {
		margin-bottom: 20px;
	}

	.home-footer {
		padding-top: 36px;
	}
}

@media (prefers-reduced-motion: reduce) {
	.home-card,
	.card-icon,
	.home-meta a,
	.home-credit a {
		transition: none;
	}

	.home-card:hover {
		transform: none;
	}
}
</style>
