import DefaultTheme from 'vitepress/theme'
import type { Theme } from 'vitepress'
import { onMounted, watch } from 'vue'
import { useRoute } from 'vitepress'
import './custom.css'

async function renderMermaidBlocks() {
  if (typeof window === 'undefined') return
  const blocks = document.querySelectorAll<HTMLElement>('.language-mermaid')
  if (!blocks.length) return

  try {
    const mermaidUrl = 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs'
    const mod = await import(/* @vite-ignore */ mermaidUrl)
    const mermaid = mod.default
    mermaid.initialize({
      startOnLoad: false,
      theme: 'dark',
      themeVariables: {
        background: '#111113',
        primaryColor: '#18181b',
        primaryTextColor: '#fafafa',
        primaryBorderColor: '#3f3f46',
        lineColor: '#71717a',
        secondaryColor: '#111113',
        tertiaryColor: '#09090b',
        fontFamily: 'ui-sans-serif, system-ui, -apple-system, sans-serif',
      },
    })

    let idx = 0
    for (const block of blocks) {
      if (block.dataset.mermaidRendered === '1') continue
      const codeEl = block.querySelector('code')
      const source = codeEl?.textContent?.trim()
      if (!source) continue
      const { svg } = await mermaid.render(`waluna-mmd-${Date.now()}-${idx++}`, source)
      const wrapper = document.createElement('div')
      wrapper.className = 'waluna-mermaid'
      wrapper.innerHTML = svg
      block.dataset.mermaidRendered = '1'
      block.replaceWith(wrapper)
    }
  } catch {
    // Offline fallback: preserves syntax-highlighted mermaid source block.
  }
}

export default {
  extends: DefaultTheme,
  setup() {
    const route = useRoute()
    onMounted(() => {
      renderMermaidBlocks()
    })
    watch(
      () => route.path,
      () => {
        setTimeout(renderMermaidBlocks, 60)
      }
    )
  },
} satisfies Theme
