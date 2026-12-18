import { defineConfig } from 'astro/config'

export default defineConfig({
  site: 'https://kona.dev',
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
})
