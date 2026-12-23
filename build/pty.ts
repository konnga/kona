import { createRequire } from 'node:module'
import { chmod, cp, mkdir, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Plugin } from 'vite'

export function ptyAssetsPlugin(root: string): Plugin {
  let output = join(root, 'out/main')
  return { name: 'kona-pty-assets', configResolved(config) { output = config.build.outDir }, async closeBundle() {
    const require = createRequire(join(root, 'packages/service/package.json')), source = dirname(require.resolve('node-pty/package.json'))
    const target = join(output, 'native/node-pty')
    await rm(target, { recursive: true, force: true }); await mkdir(target, { recursive: true })
    await cp(join(source, 'package.json'), join(target, 'package.json'))
    await cp(join(source, 'lib'), join(target, 'lib'), { recursive: true, filter: path => !/\.test\.|\.map$/.test(path) })
    const targetArch = process.env.KONA_TARGET_ARCH || process.arch
    const prebuild = `prebuilds/${process.platform}-${targetArch}`
    const native = existsSync(join(source, prebuild))
      ? prebuild
      : targetArch === process.arch && existsSync(join(source, 'build/Release'))
        ? 'build/Release'
        : null
    if (!native) throw new Error(`Missing native node-pty binary for ${process.platform}-${targetArch}`)
    await cp(join(source, native), join(target, native), { recursive: true, filter: path => !/\.pdb$/i.test(path) })
    const helper = join(target, native, 'spawn-helper'); if (existsSync(helper)) await chmod(helper, 0o755)
  } }
}
