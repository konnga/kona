import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)
const manifest = require.resolve('electron-vite/package.json')
const cli = resolve(dirname(manifest), require(manifest).bin['electron-vite'])
const args = process.argv.slice(2)
const forwarded = ['dev', '--watch']
for (let i = 0; i < args.length; i++) {
  const arg = args[i]
  if (arg === '--') { forwarded.push(...args.slice(i)); break }
  if (arg !== '--port' && !arg.startsWith('--port=')) { forwarded.push(arg); continue }
  const value = arg === '--port' ? args[++i] : arg.slice(7)
  if (!/^\d+$/.test(value ?? '') || Number(value) < 1 || Number(value) > 65535) {
    console.error('--port 需要 1 到 65535 之间的整数。')
    process.exit(1)
  }
  const port = String(Number(value))
  process.env.KONA_DEV_PORT = port
  const output = resolve('out', 'dev-' + port)
  forwarded.push('--outDir', output, '--entry', resolve(output, 'main/index.js'))
}
process.argv = [process.execPath, cli, ...forwarded]
await import(pathToFileURL(cli).href)
