import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vitepress'

function normalizeAnalyticsScriptUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const match = trimmed.match(/src=["']([^"']+)["']/i)
  return (match?.[1] || trimmed).trim()
}

function normalizeAnalyticsWebsiteId(rawId: string, rawScript: string): string {
  const trimmed = rawId.trim()
  if (trimmed) {
    const match = trimmed.match(/data-website-id=["']([^"']+)["']/i)
    return (match?.[1] || trimmed).trim()
  }
  const fromScript = rawScript.match(/data-website-id=["']([^"']+)["']/i)
  return (fromScript?.[1] || '').trim()
}

function normalizeAnalyticsHostUrl(rawHost: string, rawScript: string, scriptUrl: string): string {
  const trimmed = rawHost.trim()
  if (trimmed) {
    const match = trimmed.match(/data-host-url=["']([^"']+)["']/i)
    return (match?.[1] || trimmed).trim().replace(/\/+$/, '')
  }
  const fromScript = rawScript.match(/data-host-url=["']([^"']+)["']/i)
  if (fromScript?.[1]) {
    return fromScript[1].trim().replace(/\/+$/, '')
  }
  if (!scriptUrl) return ''
  try {
    const parsed = new URL(scriptUrl)
    // Auto-route events through the same first-party proxy origin when using a custom script domain
    if (!parsed.hostname.endsWith('umami.is') && !parsed.hostname.endsWith('umami.dev')) {
      return parsed.origin
    }
  } catch {
    // ignore invalid URL
  }
  return ''
}

const SITE_ORIGIN = process.env.WALUNA_DOCS_ORIGIN || 'https://waluna.kyl8.dev'
const OG_IMAGE_URL = `${SITE_ORIGIN}/og-preview.jpg`
const RAW_ANALYTICS_SCRIPT = process.env.WALUNA_ANALYTICS_SCRIPT_URL || ''
const ANALYTICS_SCRIPT_URL = normalizeAnalyticsScriptUrl(RAW_ANALYTICS_SCRIPT)
const ANALYTICS_WEBSITE_ID = normalizeAnalyticsWebsiteId(
  process.env.WALUNA_ANALYTICS_WEBSITE_ID || '',
  RAW_ANALYTICS_SCRIPT,
)
const ANALYTICS_HOST_URL = normalizeAnalyticsHostUrl(
  process.env.WALUNA_ANALYTICS_HOST_URL || '',
  RAW_ANALYTICS_SCRIPT,
  ANALYTICS_SCRIPT_URL,
)

interface DocEntry {
  section: string
  title: string
  file: string
  urlPath: string
  summary: string
}

const LLMS_DOCS_PT: DocEntry[] = [
  {
    section: 'Guia',
    title: 'Instalação',
    file: 'guide/getting-started.md',
    urlPath: '/guide/getting-started.html',
    summary: 'Download do Waluna (Windows e Android) e primeira abertura.',
  },
  {
    section: 'Guia',
    title: 'Extensões',
    file: 'guide/marketplace.md',
    urlPath: '/guide/marketplace.html',
    summary: 'Instalar sources e plugins via gh:kyl8/waluna-extensions.',
  },
  {
    section: 'Guia',
    title: 'Mobile e Waluna Server',
    file: 'guide/mobile.md',
    urlPath: '/guide/mobile.html',
    summary: 'Conexão LAN, APK standalone Waluna Server e troca automática por latência.',
  },
  {
    section: 'Guia',
    title: 'Perfis e AniList',
    file: 'guide/profiles-and-sync.md',
    urlPath: '/guide/profiles-and-sync.html',
    summary: 'Perfis isolados e sincronização bidirecional automática com AniList.',
  },
  {
    section: 'Guia',
    title: 'Problemas Comuns',
    file: 'guide/troubleshooting.md',
    urlPath: '/guide/troubleshooting.html',
    summary: 'Cloudflare, descoberta LAN, porta ocupada e cache.',
  },
  {
    section: 'Desenvolver',
    title: 'Sources JS (waluna.*)',
    file: 'sources/guide.md',
    urlPath: '/sources/guide.html',
    summary: 'Contratos por sourceType, manifesto e toda a API waluna.* QuickJS.',
  },
  {
    section: 'Desenvolver',
    title: 'Plugins Lua (waluna.*)',
    file: 'plugins/overview.md',
    urlPath: '/plugins/overview.html',
    summary: 'Manifesto plugin.json, hooks on_* vs filter_* e toda a API waluna.* Lua 5.4.',
  },
  {
    section: 'Desenvolver',
    title: 'Publicar no Marketplace',
    file: 'guides/marketplace-publish.md',
    urlPath: '/guides/marketplace-publish.html',
    summary: 'Schema do marketplace.json e publicação em kyl8/waluna-extensions ou repositório próprio.',
  },
  {
    section: 'Referência',
    title: 'Índice de APIs',
    file: 'reference/apis.md',
    urlPath: '/reference/apis.html',
    summary: 'Índice pesquisável de assinaturas Lua 5.4 e QuickJS.',
  },
  {
    section: 'Referência',
    title: 'Debug e Testes',
    file: 'guides/debug-publish.md',
    urlPath: '/guides/debug-publish.html',
    summary: 'Reload local, códigos de erro e checklist.',
  },
]

const LLMS_DOCS_EN: DocEntry[] = [
  {
    section: 'Guide',
    title: 'Installation',
    file: 'en/guide/getting-started.md',
    urlPath: '/en/guide/getting-started.html',
    summary: 'Download Waluna for Windows and Android and complete first launch.',
  },
  {
    section: 'Guide',
    title: 'Extensions',
    file: 'en/guide/marketplace.md',
    urlPath: '/en/guide/marketplace.html',
    summary: 'Install sources and plugins via gh:kyl8/waluna-extensions.',
  },
  {
    section: 'Guide',
    title: 'Mobile & Waluna Server',
    file: 'en/guide/mobile.md',
    urlPath: '/en/guide/mobile.html',
    summary: 'LAN connection, standalone Waluna Server APK, and automatic latency switching.',
  },
  {
    section: 'Guide',
    title: 'Profiles & AniList',
    file: 'en/guide/profiles-and-sync.md',
    urlPath: '/en/guide/profiles-and-sync.html',
    summary: 'Isolated profiles and automatic two-way AniList sync.',
  },
  {
    section: 'Guide',
    title: 'Troubleshooting',
    file: 'en/guide/troubleshooting.md',
    urlPath: '/en/guide/troubleshooting.html',
    summary: 'Cloudflare, LAN discovery, occupied ports, and cache.',
  },
  {
    section: 'Develop',
    title: 'JS Sources (waluna.*)',
    file: 'en/sources/guide.md',
    urlPath: '/en/sources/guide.html',
    summary: 'sourceType contracts, manifest, and the complete QuickJS waluna.* API.',
  },
  {
    section: 'Develop',
    title: 'Lua Plugins (waluna.*)',
    file: 'en/plugins/overview.md',
    urlPath: '/en/plugins/overview.html',
    summary: 'plugin.json manifest, on_* vs filter_* hooks, and the complete Lua 5.4 waluna.* API.',
  },
  {
    section: 'Develop',
    title: 'Publishing to Marketplace',
    file: 'en/guides/marketplace-publish.md',
    urlPath: '/en/guides/marketplace-publish.html',
    summary: 'marketplace.json schema and publishing to kyl8/waluna-extensions or your own repo.',
  },
  {
    section: 'Reference',
    title: 'API Index',
    file: 'en/reference/apis.md',
    urlPath: '/en/reference/apis.html',
    summary: 'Searchable index of Lua 5.4 and QuickJS signatures.',
  },
  {
    section: 'Reference',
    title: 'Debug & Testing',
    file: 'en/guides/debug-publish.md',
    urlPath: '/en/guides/debug-publish.html',
    summary: 'Local hot-reload, standardized error codes, and endpoint workbench.',
  },
]

function cleanMarkdownForLlm(raw: string): string {
  let text = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
  text = text.replace(/<script[\s\S]*?<\/script>/gi, '')
  text = text.replace(/<style[\s\S]*?<\/style>/gi, '')
  text = text.replace(
    /<DocChip\b[^>]*label="([^"]+)"(?:[^>]*href="([^"]+)")?[^>]*\/>/g,
    (_, label, href) => (href && /^https?:\/\//i.test(href) ? `[${label}](${href})` : `\`${label}\``),
  )
  text = text.replace(/^\s*<[A-Z][A-Za-z0-9]*\b[^>]*\/>\s*$/gm, '')
  text = text.replace(/^:::\s*(?:tip|info|warning|danger|details|code-group)(?:\s+(.*))?\s*$/gm, (_, title) =>
    title ? `> **${title.trim()}**` : '',
  )
  text = text.replace(/^:::\s*$/gm, '')
  text = text.replace(/\n{3,}/g, '\n\n').trim()
  return text
}

function generateLocaleLlmFiles(
  srcDir: string,
  outDir: string,
  docs: DocEntry[],
  opts: {
    subDir?: string
    summary: string
    fullDocLabel: string
    repoLabel: string
    extLabel: string
    fullTitle: string
  },
) {
  const sections = new Map<string, DocEntry[]>()
  for (const doc of docs) {
    const list = sections.get(doc.section) || []
    list.push(doc)
    sections.set(doc.section, list)
  }

  const prefix = opts.subDir ? `/${opts.subDir}` : ''
  const llmsLines: string[] = [
    '# Waluna',
    '',
    `> ${opts.summary}`,
    '',
    `- ${opts.fullDocLabel}: ${SITE_ORIGIN}${prefix}/llms-full.txt`,
    `- ${opts.repoLabel}: https://github.com/kyl8/waluna`,
    `- ${opts.extLabel}: https://github.com/kyl8/waluna-extensions`,
    '',
  ]

  for (const [section, entries] of sections.entries()) {
    llmsLines.push(`## ${section}`, '')
    for (const entry of entries) {
      llmsLines.push(`- [${entry.title}](${SITE_ORIGIN}${entry.urlPath}): ${entry.summary}`)
    }
    llmsLines.push('')
  }

  const fullChunks: string[] = [`# ${opts.fullTitle}`, '']

  for (const entry of docs) {
    const absPath = path.resolve(srcDir, entry.file)
    if (!fs.existsSync(absPath)) continue
    const raw = fs.readFileSync(absPath, 'utf8')
    const cleaned = cleanMarkdownForLlm(raw)
    fullChunks.push('---', '', `<!-- ${SITE_ORIGIN}${entry.urlPath} -->`, '', cleaned, '')
  }

  const targetDir = opts.subDir ? path.join(outDir, opts.subDir) : outDir
  fs.mkdirSync(targetDir, { recursive: true })
  fs.writeFileSync(path.join(targetDir, 'llms.txt'), llmsLines.join('\n'), 'utf8')
  fs.writeFileSync(path.join(targetDir, 'llms-full.txt'), fullChunks.join('\n'), 'utf8')
}

export default defineConfig({
  title: 'Waluna',
  appearance: 'force-dark',
  cleanUrls: false,
  lastUpdated: false,

  markdown: {
    theme: 'one-dark-pro',
    lineNumbers: true,
  },

  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/app-icon.svg' }],
    ['link', { rel: 'icon', type: 'image/png', sizes: '128x128', href: '/app-icon.png' }],
    ['link', { rel: 'shortcut icon', type: 'image/png', href: '/app-icon.png' }],
    ['link', { rel: 'apple-touch-icon', sizes: '128x128', href: '/app-icon.png' }],
    ['link', { rel: 'preconnect', href: 'https://fonts.googleapis.com' }],
    ['link', { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' }],
    [
      'link',
      {
        rel: 'stylesheet',
        href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500;600&family=Poppins:wght@400;500;600;700&display=swap',
      },
    ],
    ['meta', { name: 'theme-color', content: '#09090b' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:site_name', content: 'Waluna' }],
    ['meta', { property: 'og:locale', content: 'pt_BR' }],
    ['meta', { property: 'og:locale:alternate', content: 'en_US' }],
    ['meta', { property: 'og:title', content: 'Waluna · Seus animes. Do seu jeito.' }],
    [
      'meta',
      {
        property: 'og:description',
        content:
          'Player local-first de animes para Windows e Android com biblioteca sincronizada, Waluna Server e extensões abertas.',
      },
    ],
    ['meta', { property: 'og:url', content: `${SITE_ORIGIN}/` }],
    ['meta', { property: 'og:image', content: OG_IMAGE_URL }],
    ['meta', { property: 'og:image:secure_url', content: OG_IMAGE_URL }],
    ['meta', { property: 'og:image:type', content: 'image/jpeg' }],
    ['meta', { property: 'og:image:width', content: '1200' }],
    ['meta', { property: 'og:image:height', content: '630' }],
    ['meta', { property: 'og:image:alt', content: 'Waluna para Windows e Android' }],
    ['meta', { name: 'twitter:card', content: 'summary_large_image' }],
    ['meta', { name: 'twitter:title', content: 'Waluna · Seus animes. Do seu jeito.' }],
    [
      'meta',
      {
        name: 'twitter:description',
        content:
          'Player local-first de animes para Windows e Android com biblioteca sincronizada e extensões abertas.',
      },
    ],
    ['meta', { name: 'twitter:image', content: OG_IMAGE_URL }],
    ...(ANALYTICS_SCRIPT_URL
      ? [
          [
            'script',
            {
              defer: '',
              src: ANALYTICS_SCRIPT_URL,
              ...(ANALYTICS_HOST_URL ? { 'data-host-url': ANALYTICS_HOST_URL } : {}),
              ...(ANALYTICS_WEBSITE_ID ? { 'data-website-id': ANALYTICS_WEBSITE_ID } : {}),
            },
          ] as [string, Record<string, string>],
        ]
      : []),
  ],

  buildEnd(siteConfig) {
    generateLocaleLlmFiles(siteConfig.srcDir, siteConfig.outDir, LLMS_DOCS_PT, {
      summary:
        'Player local de animes para Windows e Android (com modo standalone via Waluna Server), sync bidirecional com AniList e extensões em QuickJS e Lua 5.4.',
      fullDocLabel: 'Documentação completa',
      repoLabel: 'Repositório',
      extLabel: 'Extensões oficiais',
      fullTitle: 'Waluna: Documentação Completa',
    })
    generateLocaleLlmFiles(siteConfig.srcDir, siteConfig.outDir, LLMS_DOCS_EN, {
      subDir: 'en',
      summary:
        'Local anime player for Windows and Android (with standalone Waluna Server mode), two-way AniList sync, and QuickJS + Lua 5.4 extensions.',
      fullDocLabel: 'Full documentation',
      repoLabel: 'Repository',
      extLabel: 'Official extensions',
      fullTitle: 'Waluna: Complete Documentation',
    })
  },

  themeConfig: {
    siteTitle: false,
    logo: { src: '/logo.svg', alt: 'Waluna' },

    search: {
      provider: 'local',
      options: {
        locales: {
          root: {
            translations: {
              button: { buttonText: 'Buscar', buttonAriaLabel: 'Buscar' },
              modal: {
                noResultsText: 'Nada encontrado para',
                resetButtonTitle: 'Limpar',
                footer: {
                  selectText: 'abrir',
                  navigateText: 'navegar',
                  closeText: 'fechar',
                },
              },
            },
          },
          en: {
            translations: {
              button: { buttonText: 'Search', buttonAriaLabel: 'Search' },
              modal: {
                noResultsText: 'No results for',
                resetButtonTitle: 'Clear',
                footer: {
                  selectText: 'open',
                  navigateText: 'navigate',
                  closeText: 'close',
                },
              },
            },
          },
        },
      },
    },

    socialLinks: [{ icon: 'github', link: 'https://github.com/kyl8/waluna' }],

    outline: {
      level: [2, 3],
    },
  },

  locales: {
    root: {
      label: 'Português',
      lang: 'pt-BR',
      description:
        'Player local de animes para Windows e Android, com sincronização AniList e ecossistema de extensões.',
      themeConfig: {
        nav: [
          { text: 'Guia', link: '/guide/getting-started' },
          { text: 'Sources', link: '/sources/guide' },
          { text: 'Plugins', link: '/plugins/overview' },
          { text: 'APIs', link: '/reference/apis' },
          { text: 'llms.txt', link: '/llms.txt', target: '_blank' },
        ],
        sidebar: [
          {
            text: 'Guia',
            items: [
              { text: 'Instalação', link: '/guide/getting-started' },
              { text: 'Extensões', link: '/guide/marketplace' },
              { text: 'Mobile e Waluna Server', link: '/guide/mobile' },
              { text: 'Perfis e AniList', link: '/guide/profiles-and-sync' },
              { text: 'Problemas Comuns', link: '/guide/troubleshooting' },
            ],
          },
          {
            text: 'Desenvolver',
            items: [
              { text: 'Sources JS (waluna.*)', link: '/sources/guide' },
              { text: 'Plugins Lua (waluna.*)', link: '/plugins/overview' },
              { text: 'Publicar no Marketplace', link: '/guides/marketplace-publish' },
              { text: 'Debug e Testes', link: '/guides/debug-publish' },
            ],
          },
          {
            text: 'Referência',
            items: [
              { text: 'Índice de APIs', link: '/reference/apis' },
              { text: 'Arquitetura', link: '/architecture' },
            ],
          },
        ],
        outline: {
          level: [2, 3],
          label: 'Nesta página',
        },
        docFooter: {
          prev: 'Anterior',
          next: 'Próximo',
        },
        returnToTopLabel: 'Topo',
        sidebarMenuLabel: 'Menu',
        langMenuLabel: 'Idioma',
      },
    },
    en: {
      label: 'English',
      lang: 'en-US',
      link: '/en/',
      description:
        'Local anime player for Windows and Android, with AniList sync and an open extension ecosystem.',
      themeConfig: {
        nav: [
          { text: 'Guide', link: '/en/guide/getting-started' },
          { text: 'Sources', link: '/en/sources/guide' },
          { text: 'Plugins', link: '/en/plugins/overview' },
          { text: 'APIs', link: '/en/reference/apis' },
          { text: 'llms.txt', link: '/en/llms.txt', target: '_blank' },
        ],
        sidebar: [
          {
            text: 'Guide',
            items: [
              { text: 'Installation', link: '/en/guide/getting-started' },
              { text: 'Extensions', link: '/en/guide/marketplace' },
              { text: 'Mobile & Waluna Server', link: '/en/guide/mobile' },
              { text: 'Profiles & AniList', link: '/en/guide/profiles-and-sync' },
              { text: 'Troubleshooting', link: '/en/guide/troubleshooting' },
            ],
          },
          {
            text: 'Develop',
            items: [
              { text: 'JS Sources (waluna.*)', link: '/en/sources/guide' },
              { text: 'Lua Plugins (waluna.*)', link: '/en/plugins/overview' },
              { text: 'Publishing to Marketplace', link: '/en/guides/marketplace-publish' },
              { text: 'Debug & Testing', link: '/en/guides/debug-publish' },
            ],
          },
          {
            text: 'Reference',
            items: [
              { text: 'API Index', link: '/en/reference/apis' },
              { text: 'Architecture', link: '/en/architecture' },
            ],
          },
        ],
        outline: {
          level: [2, 3],
          label: 'On this page',
        },
        docFooter: {
          prev: 'Previous',
          next: 'Next',
        },
        returnToTopLabel: 'Top',
        sidebarMenuLabel: 'Menu',
        langMenuLabel: 'Language',
      },
    },
  },
})
