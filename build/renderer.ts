import { readFileSync, realpathSync } from 'node:fs'
import { copyFile, cp } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import type { AliasOptions, UserConfig } from 'vite'

const projectRoot = fileURLToPath(new URL('..', import.meta.url))
const sourcePackages = ['core', 'vue', 'agent'] as const
const fileIconTheme = resolve(projectRoot, 'node_modules/material-icon-theme')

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
    ...(command === 'serve' && process.env.KONA_DEV_PORT ? { cacheDir: resolve(projectRoot, 'node_modules/.vite/kona-' + process.env.KONA_DEV_PORT) } : {}),
    define: { __KONA_APP_VERSION__: JSON.stringify(JSON.parse(readFileSync(resolve(projectRoot, 'package.json'), 'utf8')).version) },
    plugins: [vue(), tailwindcss(), {
      name: 'buddy-ui-type-hmr',
      apply: 'serve',
      configureServer(server) {
        server.watcher.add(Object.values(roots).map((dir) => resolve(dir, 'src')))
      },
    }, {
      name: 'material-file-icons',
      apply: 'build',
      async writeBundle({ dir }) {
        if (!dir) throw new Error('文件图标需要渲染进程输出目录。')
        const icons = resolve(dir, 'file-icons')
        await cp(resolve(fileIconTheme, 'icons'), icons, { recursive: true })
        await copyFile(resolve(fileIconTheme, 'LICENSE'), resolve(icons, 'LICENSE'))
      },
    }],
    resolve: {
      alias: aliases,
      // Linked packages resolve to another checkout; all components must share one Vue runtime.
      dedupe: ['vue', '@vue/runtime-core', '@vue/runtime-dom', '@vue/reactivity'],
    },
    server: {
      host: '127.0.0.1',
      ...(command === 'serve' && process.env.KONA_DEV_PORT ? { port: Number(process.env.KONA_DEV_PORT), strictPort: true } : {}),
      fs: { allow: [projectRoot, ...Object.values(roots), resolve(projectRoot, '../../konnga/skill-buddy/apps/desktop/src/renderer/src/lib/preset-format.ts')] },
    },
    optimizeDeps: { include: ['@skillbuddy/core/mcp-config'], exclude: sourcePackages.map((name) => `@buddy-ui/${name}`) },
    build: { rollupOptions: { input: resolve(projectRoot, 'src/renderer/index.html') } },
  }
}
