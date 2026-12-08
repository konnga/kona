import { readFileSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import type { AliasOptions, UserConfig } from 'vite'

const projectRoot = fileURLToPath(new URL('..', import.meta.url))
const sourcePackages = ['core', 'vue', 'agent'] as const

export function rendererConfig(command: 'build' | 'serve'): UserConfig {
  const roots = Object.fromEntries(
    [...sourcePackages, 'tokens'].map((name) => [
      name,
      realpathSync(resolve(projectRoot, 'node_modules/@buddy-ui', name)),
    ]),
  )
  const aliases: AliasOptions = command === 'serve'
    ? [
        ...['vue', 'agent'].map((name) => ({
          find: new RegExp(`^@buddy-ui/${name}/styles$`),
          replacement: resolve(roots[name]!, 'src/style.css'),
        })),
        ...sourcePackages.map((name) => ({
          find: new RegExp(`^@buddy-ui/${name}$`),
          replacement: resolve(roots[name]!, 'src/index.ts'),
        })),
      ]
    : []

  return {
    root: resolve(projectRoot, 'src/renderer'),
    define: { __KONA_APP_VERSION__: JSON.stringify(JSON.parse(readFileSync(resolve(projectRoot, 'package.json'), 'utf8')).version) },
    plugins: [vue(), tailwindcss()],
    resolve: {
      alias: aliases,
      // Linked packages resolve to another checkout; all components must share one Vue runtime.
      dedupe: ['vue', '@vue/runtime-core', '@vue/runtime-dom', '@vue/reactivity'],
    },
    server: {
      host: '127.0.0.1',
      fs: { allow: [projectRoot, ...Object.values(roots)] },
    },
    optimizeDeps: { exclude: sourcePackages.map((name) => `@buddy-ui/${name}`) },
    build: { rollupOptions: { input: resolve(projectRoot, 'src/renderer/index.html') } },
  }
}
