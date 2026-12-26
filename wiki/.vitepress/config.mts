import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vitepress'

const SITE_ORIGIN = process.env.WALUNA_DOCS_ORIGIN || 'https://waluna.kyl8.dev'

interface DocEntry {
  section: string
  title: string
  file: string
  urlPath: string
  summary: string
}

const LLMS_DOCS: DocEntry[] = [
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
    summary: 'Schema do marketplace.json e publicação em kyl8/waluna-extensions.',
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

function generateLlmFiles(srcDir: string, outDir: string) {
  const sections = new Map<string, DocEntry[]>()
  for (const doc of LLMS_DOCS) {
    const list = sections.get(doc.section) || []
    list.push(doc)
    sections.set(doc.section, list)
  }

  const llmsLines: string[] = [
    '# Waluna',
    '',
    '> Player local de animes para Windows e Android (com modo standalone via Waluna Server), sync bidirecional com AniList e extensões em QuickJS e Lua 5.4.',
    '',
    `- Documentação completa: ${SITE_ORIGIN}/llms-full.txt`,
    '- Repositório: https://github.com/kyl8/waluna',
    '- Extensões oficiais: https://github.com/kyl8/waluna-extensions',
    '',
  ]

  for (const [section, entries] of sections.entries()) {
    llmsLines.push(`## ${section}`, '')
    for (const entry of entries) {
      llmsLines.push(`- [${entry.title}](${SITE_ORIGIN}${entry.urlPath}): ${entry.summary}`)
    }
    llmsLines.push('')
  }

  const fullChunks: string[] = [
    '# Waluna: Documentação Completa',
    '',
  ]

  for (const entry of LLMS_DOCS) {
    const absPath = path.resolve(srcDir, entry.file)
    if (!fs.existsSync(absPath)) continue
    const raw = fs.readFileSync(absPath, 'utf8')
    const cleaned = cleanMarkdownForLlm(raw)
    fullChunks.push(
      '---',
      '',
      `<!-- ${SITE_ORIGIN}${entry.urlPath} -->`,
      '',
      cleaned,
      '',
    )
  }

  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, 'llms.txt'), llmsLines.join('\n'), 'utf8')
  fs.writeFileSync(path.join(outDir, 'llms-full.txt'), fullChunks.join('\n'), 'utf8')
}

export default defineConfig({
  lang: 'pt-BR',
  title: 'Waluna',
  description:
    'Player local de animes para Windows e Android, com sincronização AniList e ecossistema de extensões.',
  appearance: 'force-dark',
  cleanUrls: false,
  lastUpdated: false,

  markdown: {
    theme: 'one-dark-pro',
    lineNumbers: true,
  },

  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/app-icon.svg' }],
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
  ],

  buildEnd(siteConfig) {
    generateLlmFiles(siteConfig.srcDir, siteConfig.outDir)
  },

  themeConfig: {
    siteTitle: false,
    logo: { src: '/logo.svg', alt: 'Waluna' },

    search: {
      provider: 'local',
      options: {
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
    },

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

    socialLinks: [
      { icon: 'github', link: 'https://github.com/kyl8/waluna' },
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
  },
})
