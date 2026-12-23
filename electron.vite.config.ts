import { defineConfig } from 'electron-vite'
import { rendererConfig } from './build/renderer.ts'
import { fileURLToPath } from 'node:url'
import { RUNTIME_BUILD_MARKER, runtimeBuildPlugin } from './build/runtime-id.ts'
import { ptyAssetsPlugin } from './build/pty.ts'
import { createRequire } from 'node:module'
const serviceRequire = createRequire(new URL('./packages/service/package.json', import.meta.url))

export default defineConfig(({ command }) => ({
  main: {
    // Match Node's CJS entry during tests and bundling; the addon's separate ESM
    // build has no default export.
    resolve: { alias: [{ find: '@xterm/addon-serialize', replacement: serviceRequire.resolve('@xterm/addon-serialize') }] },
    define: { __KONA_RUNTIME_BUILD__: JSON.stringify(RUNTIME_BUILD_MARKER) },
    plugins: [runtimeBuildPlugin(fileURLToPath(new URL('.', import.meta.url))), ptyAssetsPlugin(fileURLToPath(new URL('.', import.meta.url)))],
    build: { externalizeDeps: { exclude: ['@kona/shared', '@kona/service', '@kona/desktop', 'electron-updater', 'fzstd', 'ws', 'zod', '@xterm/headless', '@xterm/addon-serialize', '@decimalturn/toml-patch', 'jsonc-parser', 'yaml'] }, rollupOptions: { input: {
      index: fileURLToPath(new URL('./apps/desktop/src/main/index.ts', import.meta.url)),
      service: fileURLToPath(new URL('./packages/service/src/index.ts', import.meta.url)),
      'pi-history-worker': fileURLToPath(new URL('./packages/service/src/agents/pi-history-worker.ts', import.meta.url)),
      'capability-worker': fileURLToPath(new URL('./packages/service/src/capability-worker.ts', import.meta.url)),
      'usage-adapter-worker': fileURLToPath(new URL('./packages/service/src/usage-adapter-worker.ts', import.meta.url)),
      'kona-orchestration-mcp': fileURLToPath(new URL('./packages/service/src/orchestration-mcp.ts', import.meta.url)),
    } } },
  },
  preload: {
    build: { externalizeDeps: { exclude: ['@kona/shared', '@kona/desktop'] }, rollupOptions: { input: fileURLToPath(new URL('./apps/desktop/src/preload/index.ts', import.meta.url)), output: { format: 'cjs', entryFileNames: 'index.cjs' } } },
  },
  renderer: rendererConfig(command),
}))
