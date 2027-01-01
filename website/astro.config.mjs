import { createRequire } from 'node:module'
import { defineConfig } from 'astro/config'
import vue from '@astrojs/vue'
import remarkDocs from './remark-docs.mjs'

const websiteRequire = createRequire(import.meta.url)
const vuePkgPath = websiteRequire.resolve('vue/package.json')
const vueRequire = createRequire(vuePkgPath)

const SINGLETON_VUE_PKGS = new Set([
  'vue',
  'vue/server-renderer',
  '@vue/runtime-core',
  '@vue/runtime-dom',
  '@vue/reactivity',
  '@vue/shared',
  '@vue/server-renderer',
])

function resolveWebsiteVue(id) {
  if (id === 'vue' || id === 'vue/server-renderer') {
    return websiteRequire.resolve(id)
  }
  return vueRequire.resolve(id)
}

/**
 * Ensures symlinked workspace packages (like @buddy-ui/vue in ../apple-ui)
 * share the website's single Vue runtime instance during Vite SSR dev/build.
 */
function singletonVueSsrPlugin() {
  return {
    name: 'kona-singleton-vue-ssr',
    enforce: 'pre',
    resolveId(source, _importer, options) {
      if (!options?.ssr || !SINGLETON_VUE_PKGS.has(source)) return null
      return { id: resolveWebsiteVue(source), external: true }
    },
  }
}

const base = '/kona'

export default defineConfig({
  site: 'https://konnga.github.io',
  base,
  integrations: [vue()],
  markdown: { remarkPlugins: [[remarkDocs, { base }]], syntaxHighlight: false },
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
    plugins: [singletonVueSsrPlugin()],
    resolve: {
      preserveSymlinks: false,
      dedupe: ['vue'],
    },
    ssr: {
      noExternal: [
        '@buddy-ui/vue',
        '@buddy-ui/core',
        '@buddy-ui/tokens',
        '@lucide/vue',
        'reka-ui',
      ],
    },
    server: {
      fs: {
        allow: ['..'],
      },
    },
  },
})
