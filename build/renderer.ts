import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { copyFile, cp } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import type { AliasOptions, UserConfig } from 'vite'

const projectRoot = fileURLToPath(new URL('..', import.meta.url))
const webRoot = resolve(projectRoot, 'apps/web')
const webRequire = createRequire(resolve(webRoot, 'package.json'))
const sourcePackages = ['core', 'vue'] as const
const fileIconTheme = dirname(webRequire.resolve('material-icon-theme/package.json'))

function resolveBuddySourceRoots(): Record<string, string> {
  const roots: Record<string, string> = {}
  const envRoot = process.env.BUDDY_UI_SRC?.trim()
  const explicitBase = envRoot ? resolve(projectRoot, envRoot) : undefined
  for (const name of [...sourcePackages, 'tokens']) {
    if (explicitBase) {
      const candidate = resolve(explicitBase, 'packages', name)
      if (existsSync(resolve(candidate, 'src'))) {
        roots[name] = realpathSync(candidate)
        continue
      }
    }
    const pkgDir = resolve(webRoot, 'node_modules/@buddy-ui', name)
    if (!existsSync(pkgDir)) continue
    const real = realpathSync(pkgDir)
    // Only alias to local source when linked to a source checkout; published npm packages ship dist/ only.
    if (existsSync(resolve(real, 'src'))) roots[name] = real
  }
  return roots
}

export function rendererConfig(command: 'build' | 'serve'): UserConfig {
  const sourceRoots = resolveBuddySourceRoots()
  const linkedSourcePackages = sourcePackages.filter((name) => Boolean(sourceRoots[name]))
  const useSourceAliases = command === 'serve' || Boolean(process.env.BUDDY_UI_SRC?.trim())
  const aliases: AliasOptions = useSourceAliases
    ? [
        ...(sourceRoots.vue && existsSync(resolve(sourceRoots.vue, 'src/style.css'))
          ? [{ find: /^@buddy-ui\/vue\/styles$/, replacement: resolve(sourceRoots.vue, 'src/style.css') }]
          : []),
        ...(sourceRoots.tokens && existsSync(resolve(sourceRoots.tokens, 'src/tokens.css'))
          ? [{ find: /^@buddy-ui\/tokens\/styles$/, replacement: resolve(sourceRoots.tokens, 'src/tokens.css') }]
          : []),
        ...linkedSourcePackages
          .filter((name) => existsSync(resolve(sourceRoots[name]!, 'src/index.ts')))
          .map((name) => ({
            find: new RegExp(`^@buddy-ui/${name}$`),
            replacement: resolve(sourceRoots[name]!, 'src/index.ts'),
          })),
      ]
    : []

  const watchedSourceDirs = Object.values(sourceRoots).map((dir) => resolve(dir, 'src'))

  return {
    root: webRoot,
    ...(command === 'serve' && process.env.KONA_DEV_PORT ? { cacheDir: resolve(projectRoot, 'node_modules/.vite/kona-' + process.env.KONA_DEV_PORT) } : {}),
    define: { __KONA_APP_VERSION__: JSON.stringify(JSON.parse(readFileSync(resolve(projectRoot, 'package.json'), 'utf8')).version) },
    plugins: [
      vue(),
      tailwindcss(),
      ...(watchedSourceDirs.length > 0
        ? [{
            name: 'buddy-ui-type-hmr',
            apply: 'serve' as const,
            configureServer(server: { watcher: { add(paths: string[]): void } }) {
              server.watcher.add(watchedSourceDirs)
            },
          }]
        : []),
      {
        name: 'material-file-icons',
        apply: 'build',
        async writeBundle({ dir }) {
          if (!dir) throw new Error('文件图标需要渲染进程输出目录。')
          const icons = resolve(dir, 'file-icons')
          await cp(resolve(fileIconTheme, 'icons'), icons, { recursive: true })
          await copyFile(resolve(fileIconTheme, 'LICENSE'), resolve(icons, 'LICENSE'))
        },
      },
    ],
    resolve: {
      alias: aliases,
      // Linked packages resolve to another checkout; all components must share one Vue runtime.
      dedupe: ['vue', '@vue/runtime-core', '@vue/runtime-dom', '@vue/reactivity'],
    },
    server: {
      host: '127.0.0.1',
      ...(command === 'serve' && process.env.KONA_DEV_PORT ? { port: Number(process.env.KONA_DEV_PORT), strictPort: true } : {}),
      fs: { allow: [projectRoot, ...Object.values(sourceRoots)] },
    },
    optimizeDeps: {
      exclude: ['@kona/editor', '@kona/shared', ...linkedSourcePackages.map((name) => `@buddy-ui/${name}`)],
    },
    build: { outDir: resolve(projectRoot, 'out/renderer'), rollupOptions: { input: resolve(webRoot, 'index.html') } },
  }
}
