import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { Plugin } from 'vite'
import { skillbuddyBuild } from './skillbuddy'

export const RUNTIME_BUILD_MARKER = 'KONA_RUNTIME_BUILD_MARKER_7CF36135'

export function runtimeBuildPlugin(root: string): Plugin {
  return {
    name: 'kona-runtime-build-id',
    generateBundle(_options, bundle) {
      const id = runtimeBuildId(root)
      for (const output of Object.values(bundle)) {
        if (output.type === 'chunk') output.code = output.code.replaceAll(RUNTIME_BUILD_MARKER, id)
      }
    },
  }
}

export function runtimeBuildId(root: string): string {
  const files: string[] = []
  function collect(directory: string): void {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) collect(path)
      else if (entry.isFile()) files.push(path)
    }
  }
  collect(join(root, 'src/service')); collect(join(root, 'src/shared'))
  files.push(join(root, 'pnpm-lock.yaml'), join(root, 'electron.vite.config.ts'))
  files.push(join(root, 'build/pty.ts'))
  files.push(join(root, 'build/skillbuddy.ts'))
  const hash = createHash('sha256')
  for (const path of files.sort()) { hash.update(relative(root, path)); hash.update('\0'); hash.update(readFileSync(path)); hash.update('\0') }
  hash.update(JSON.stringify(skillbuddyBuild(root)))
  return hash.digest('hex').slice(0, 24)
}
