import { createRequire } from 'node:module'
import { chmodSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
// node-pty's macOS prebuilt spawn-helper may arrive without its executable bit.
// Restore only this known helper; no source or user configuration is modified.
if (process.platform !== 'win32') {
  const require = createRequire(new URL('../packages/service/package.json', import.meta.url)), root = dirname(require.resolve('node-pty/package.json'))
  for (const directory of [`prebuilds/${process.platform}-${process.arch}`, 'build/Release']) {
    const helper = join(root, directory, 'spawn-helper')
    if (existsSync(helper)) chmodSync(helper, 0o755)
  }
}
