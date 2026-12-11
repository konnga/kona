import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
export function skillbuddyBuild(root: string): { branch: string; revision: string; sourceHash: string; version: string; bundleHash: string } {
  const provenance = JSON.parse(readFileSync(join(root, '.verification/skillbuddy-build.json'), 'utf8'))
  const core = resolve(root, 'node_modules/@skillbuddy/core'), source = createHash('sha256'), built = createHash('sha256')
  for (const file of readdirSync(join(core, 'src'), { recursive: true }).filter((f): f is string => typeof f === 'string' && f.endsWith('.ts')).sort()) { source.update(file); source.update(readFileSync(join(core, 'src', file))) }
  if (source.digest('hex') !== provenance.sourceHash) throw new Error('SkillBuddy main 源码已变化，请运行 pnpm skillbuddy:build。')
  for (const file of readdirSync(join(core, 'dist'), { recursive: true }).filter((f): f is string => typeof f === 'string' && f.endsWith('.js')).sort()) { built.update(file); built.update(readFileSync(join(core, 'dist', file))) }
  // These desktop helpers have no core export. Bundle them from the same verified revision.
  const upstream = resolve(realpathSync(core), '../..')
  const helpers = ['apps/desktop/src/main/ipc/mcp-market-parser.ts', 'apps/desktop/src/main/mcp/packages/scanner.ts', 'apps/desktop/src/shared/mcp-packages.ts', 'apps/desktop/src/renderer/src/lib/preset-format.ts']
  execFileSync('git', ['diff', '--quiet', provenance.revision, '--', ...helpers], { cwd: upstream })
  for (const path of helpers) { built.update(path); built.update(readFileSync(join(upstream, path))) }
  return { ...provenance, bundleHash: built.digest('hex') }
}
