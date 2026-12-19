import { defineConfig } from 'astro/config'
import vue from '@astrojs/vue'

export default defineConfig({
  site: 'https://kona.dev',
  integrations: [vue()],
  i18n: {
    defaultLocale: 'zh-cn',
    locales: ['zh-cn', 'en'],
    routing: {
      prefixDefaultLocale: false,
    },
  },
  build: {
    assets: 'assets',
  },
  vite: {
    resolve: {
      preserveSymlinks: false,
      dedupe: ['vue', '@vue/runtime-core', '@vue/runtime-dom', '@vue/reactivity', '@vue/shared'],
    },
    ssr: {
      noExternal: ['@buddy-ui/vue', '@buddy-ui/core', '@buddy-ui/tokens', '@lucide/vue'],
    },
    server: {
      fs: {
        allow: ['..', '../../apple-ui'],
      },
    },
  },
})
