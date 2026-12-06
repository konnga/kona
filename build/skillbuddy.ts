import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
export function skillbuddyBuild(root: string): { branch: string; revision: string; sourceHash: string; version: string; bundleHash: string } {
  const provenance = JSON.parse(readFileSync(join(root, '.verification/skillbuddy-build.json'), 'utf8'))
  const core = resolve(root, 'node_modules/@skillbuddy/core'), source = createHash('sha256'), built = createHash('sha256')
  for (const file of readdirSync(join(core, 'src'), { recursive: true }).filter((f): f is string => typeof f === 'string' && f.endsWith('.ts')).sort()) { source.update(file); source.update(readFileSync(join(core, 'src', file))) }
  if (source.digest('hex') !== provenance.sourceHash) throw new Error('SkillBuddy main 源码已变化，请运行 pnpm skillbuddy:build。')
  for (const file of readdirSync(join(core, 'dist'), { recursive: true }).filter((f): f is string => typeof f === 'string' && f.endsWith('.js')).sort()) { built.update(file); built.update(readFileSync(join(core, 'dist', file))) }
  return { ...provenance, bundleHash: built.digest('hex') }
}
