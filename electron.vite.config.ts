import { defineConfig } from 'electron-vite'
import { rendererConfig } from './build/renderer.ts'
import { fileURLToPath } from 'node:url'
import { RUNTIME_BUILD_MARKER, runtimeBuildPlugin } from './build/runtime-id.ts'
import { ptyAssetsPlugin } from './build/pty.ts'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)

export default defineConfig(({ command }) => ({
  main: {
    // Match Node's CJS entry during tests and bundling; the addon's separate ESM
    // build has no default export.
    resolve: { alias: [{ find: '@xterm/addon-serialize', replacement: require.resolve('@xterm/addon-serialize') }] },
    define: { __KONA_RUNTIME_BUILD__: JSON.stringify(RUNTIME_BUILD_MARKER) },
    plugins: [runtimeBuildPlugin(fileURLToPath(new URL('.', import.meta.url))), ptyAssetsPlugin(fileURLToPath(new URL('.', import.meta.url)))],
    build: { externalizeDeps: { exclude: ['electron-updater', 'fzstd', 'ws', 'zod', '@xterm/headless', '@xterm/addon-serialize', '@decimalturn/toml-patch', 'jsonc-parser', 'yaml'] }, rollupOptions: { input: {
      index: fileURLToPath(new URL('./src/main/index.ts', import.meta.url)),
      service: fileURLToPath(new URL('./src/service/index.ts', import.meta.url)),
      'pi-history-worker': fileURLToPath(new URL('./src/service/agents/pi-history-worker.ts', import.meta.url)),
      'capability-worker': fileURLToPath(new URL('./src/service/capability-worker.ts', import.meta.url)),
      'usage-adapter-worker': fileURLToPath(new URL('./src/service/usage-adapter-worker.ts', import.meta.url)),
      'kona-orchestration-mcp': fileURLToPath(new URL('./src/service/orchestration-mcp.ts', import.meta.url)),
    } } },
  },
  preload: {
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: 'index.cjs' } } },
  },
  renderer: rendererConfig(command),
}))
