import { defineConfig } from 'vitepress'

export default defineConfig({
  lang: 'pt-BR',
  title: 'Waluna',
  description:
    'Documentação técnica do Waluna: arquitetura Rust/libmpv, plugins Lua 5.4, sources QuickJS e referência de APIs.',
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
      { text: 'Arquitetura', link: '/architecture' },
      { text: 'Plugins', link: '/plugins/overview' },
      { text: 'Sources', link: '/sources/guide' },
      { text: 'APIs', link: '/reference/apis' },
      { text: 'Debug', link: '/guides/debug-publish' },
    ],

    sidebar: [
      {
        text: 'Fundamentos',
        items: [
          { text: 'Início', link: '/' },
          { text: 'Arquitetura do Waluna', link: '/architecture' },
        ],
      },
      {
        text: 'Plugins (Lua 5.4)',
        items: [
          { text: 'Sistema de Plugins', link: '/plugins/overview' },
          { text: 'Desenvolvendo um Plugin', link: '/plugins/guide' },
        ],
      },
      {
        text: 'Sources (QuickJS)',
        items: [
          { text: 'Desenvolvendo uma Source', link: '/sources/guide' },
        ],
      },
      {
        text: 'Referência e Operação',
        items: [
          { text: 'Referência de APIs', link: '/reference/apis' },
          { text: 'Debug, Testes e Publicação', link: '/guides/debug-publish' },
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
