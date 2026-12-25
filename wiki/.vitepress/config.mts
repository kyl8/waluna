import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vitepress'

const SITE_ORIGIN = process.env.WALUNA_DOCS_ORIGIN || 'https://waluna.app'

interface DocEntry {
  section: string
  title: string
  file: string
  urlPath: string
  summary: string
}

const LLMS_DOCS: DocEntry[] = [
  {
    section: 'Guia do Usuário',
    title: 'Instalação e Primeiro Setup',
    file: 'guide/getting-started.md',
    urlPath: '/guide/getting-started.html',
    summary: 'Download do Waluna (Windows, Android, Waluna Server) e configuração inicial.',
  },
  {
    section: 'Guia do Usuário',
    title: 'Extensões e Marketplace',
    file: 'guide/marketplace.md',
    urlPath: '/guide/marketplace.html',
    summary: 'Como instalar Sources e Plugins via gh:kyl8/waluna-extensions e gerenciar permissões.',
  },
  {
    section: 'Guia do Usuário',
    title: 'Waluna Mobile, Waluna Server e Roku TV',
    file: 'guide/mobile-and-tv.md',
    urlPath: '/guide/mobile-and-tv.html',
    summary: 'Conexão LAN, APK standalone Waluna Server, seleção automática por latência e Roku TV.',
  },
  {
    section: 'Guia do Usuário',
    title: 'Perfis e Sincronização com AniList',
    file: 'guide/profiles-and-sync.md',
    urlPath: '/guide/profiles-and-sync.html',
    summary: 'Perfis locais, sync bidirecional com AniList, heatmap e cartão exportável.',
  },
  {
    section: 'Guia do Usuário',
    title: 'Solução Rápida de Problemas',
    file: 'guide/troubleshooting.md',
    urlPath: '/guide/troubleshooting.html',
    summary: 'Navegador auxiliar para Cloudflare, rede local, porta 8080 e cache.',
  },
  {
    section: 'Sources JS API',
    title: 'Sources JS (waluna.*) — Guia e Referência Completa',
    file: 'sources/guide.md',
    urlPath: '/sources/guide.html',
    summary: 'Contratos por sourceType, manifesto (settings, auth, platforms) e toda a API waluna.* QuickJS.',
  },
  {
    section: 'Plugins Lua API',
    title: 'Plugins Lua (waluna.*) — Guia e Referência Completa',
    file: 'plugins/overview.md',
    urlPath: '/plugins/overview.html',
    summary: 'Manifesto plugin.json, hooks on_* vs filter_* e referência detalhada dos módulos waluna.* Lua 5.4.',
  },
  {
    section: 'Plugins Lua API',
    title: 'Criando um Plugin do Zero',
    file: 'plugins/guide.md',
    urlPath: '/plugins/guide.html',
    summary: 'Passo a passo prático criando um plugin completo no Waluna.',
  },
  {
    section: 'Marketplace e Operação',
    title: 'Publicando no Marketplace (marketplace.json)',
    file: 'guides/marketplace-publish.md',
    urlPath: '/guides/marketplace-publish.html',
    summary: 'Schema real do marketplace.json e fluxo de publicação em kyl8/waluna-extensions.',
  },
  {
    section: 'Marketplace e Operação',
    title: 'Debug, Testes e Publicação',
    file: 'guides/debug-publish.md',
    urlPath: '/guides/debug-publish.html',
    summary: 'Reload instantâneo, códigos de erro padronizados e checklist de qualidade.',
  },
  {
    section: 'Arquitetura e Índice',
    title: 'Arquitetura do Waluna',
    file: 'architecture.md',
    urlPath: '/architecture.html',
    summary: 'Visão geral técnica do núcleo Rust, players e runtimes de extensão.',
  },
  {
    section: 'Arquitetura e Índice',
    title: 'Referência Interativa de APIs',
    file: 'reference/apis.md',
    urlPath: '/reference/apis.html',
    summary: 'Índice pesquisável com todas as assinaturas Lua 5.4 e QuickJS.',
  },
]

function cleanMarkdownForLlm(raw: string): string {
  // Remove YAML frontmatter
  let text = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
  // Remove top-level script/style blocks or Vue self-closing components
  text = text.replace(/<script[\s\S]*?<\/script>/gi, '')
  text = text.replace(/<style[\s\S]*?<\/style>/gi, '')
  text = text.replace(/^\s*<[A-Z][A-Za-z0-9]*\b[^>]*\/>\s*$/gm, '')
  // Clean VitePress containers while keeping their inner prose
  text = text.replace(/^:::\s*(?:tip|info|warning|danger|details|code-group)(?:\s+(.*))?\s*$/gm, (_, title) =>
    title ? `> **${title.trim()}**` : '',
  )
  text = text.replace(/^:::\s*$/gm, '')
  // Collapse excess blank lines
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
    '> Player de animes local, rápido e extensível (Desktop em Rust/libmpv, Android nativo + Waluna Server standalone, e Roku TV Receiver), com Sources em QuickJS e Plugins em Lua 5.4.',
    '',
    `- Documentação completa em texto único: ${SITE_ORIGIN}/llms-full.txt`,
    '- Repositório principal: https://github.com/kyl8/waluna',
    '- Repositório oficial de extensões: https://github.com/kyl8/waluna-extensions',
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
    '# Waluna — Documentação Completa (llms-full.txt)',
    '',
    '> Conteúdo consolidado automaticamente a partir da Wiki oficial do Waluna.',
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
      `<!-- Source: ${SITE_ORIGIN}${entry.urlPath} -->`,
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
    'Waluna: player nativo de animes, modo standalone mobile, sync bidirecional AniList e documentação completa das APIs waluna.* para Sources JS e Plugins Lua.',
  appearance: 'force-dark',
  cleanUrls: false,
  lastUpdated: false,

  markdown: {
    theme: 'one-dark-pro',
  },

  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/app-icon.svg' }],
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
          button: { buttonText: 'Buscar', buttonAriaLabel: 'Buscar na documentação' },
          modal: {
            noResultsText: 'Nenhum resultado para',
            resetButtonTitle: 'Limpar busca',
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
      { text: 'Sources JS', link: '/sources/guide' },
      { text: 'Plugins Lua', link: '/plugins/overview' },
      { text: 'Referência', link: '/reference/apis' },
      { text: 'llms.txt', link: '/llms.txt', target: '_blank' },
    ],

    sidebar: [
      {
        text: 'Guia do Usuário',
        items: [
          { text: 'Instalação e Primeiro Setup', link: '/guide/getting-started' },
          { text: 'Extensões e Marketplace', link: '/guide/marketplace' },
          { text: 'Mobile, Waluna Server e TV', link: '/guide/mobile-and-tv' },
          { text: 'Perfis e Sync AniList', link: '/guide/profiles-and-sync' },
          { text: 'Solução de Problemas', link: '/guide/troubleshooting' },
        ],
      },
      {
        text: 'Sources (QuickJS)',
        items: [
          { text: 'Guia e API waluna.*', link: '/sources/guide' },
        ],
      },
      {
        text: 'Plugins (Lua 5.4)',
        items: [
          { text: 'Guia e API waluna.*', link: '/plugins/overview' },
          { text: 'Criar Plugin do Zero', link: '/plugins/guide' },
        ],
      },
      {
        text: 'Marketplace e Referência',
        items: [
          { text: 'Publicar no Marketplace', link: '/guides/marketplace-publish' },
          { text: 'Referência Interativa', link: '/reference/apis' },
          { text: 'Debug e Testes', link: '/guides/debug-publish' },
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

    returnToTopLabel: 'Voltar ao topo',
    sidebarMenuLabel: 'Menu',
  },
})
