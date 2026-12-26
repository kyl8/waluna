import DefaultTheme from 'vitepress/theme'
import type { Theme } from 'vitepress'
import { h } from 'vue'
import ApiPlayground from './components/ApiPlayground.vue'
import ApiReference from './components/ApiReference.vue'
import ArchitectureMap from './components/ArchitectureMap.vue'
import DocChip from './components/DocChip.vue'
import HomeIndex from './components/HomeIndex.vue'
import InteractiveFiles from './components/InteractiveFiles.vue'
import SiteCredit from './components/SiteCredit.vue'
import WikiEnhancer from './components/WikiEnhancer.vue'
import './custom.css'

export default {
  extends: DefaultTheme,
  Layout() {
    return h(DefaultTheme.Layout, null, {
      'layout-top': () => h(WikiEnhancer),
      'layout-bottom': () => h(SiteCredit),
    })
  },
  enhanceApp({ app }) {
    app.component('ApiPlayground', ApiPlayground)
    app.component('ApiReference', ApiReference)
    app.component('ArchitectureMap', ArchitectureMap)
    app.component('DocChip', DocChip)
    app.component('HomeIndex', HomeIndex)
    app.component('InteractiveFiles', InteractiveFiles)
  },
} satisfies Theme
