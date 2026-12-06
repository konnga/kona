import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync, realpathSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('..', import.meta.url)), linked = join(root, 'node_modules/@skillbuddy/core'), expected = realpathSync(resolve(root, '../../konnga/skill-buddy/packages/core'))
if (!lstatSync(linked).isSymbolicLink() || realpathSync(linked) !== expected) throw new Error('@skillbuddy/core 必须链接到本地 skill-buddy main 工作区。')
const repo = resolve(expected, '../..'), git = args => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim()
if (git(['branch', '--show-current']) !== 'main' || git(['rev-parse', 'HEAD']) !== git(['rev-parse', 'main'])) throw new Error('SkillBuddy 当前不是 main 分支，请先核对来源。')
if (git(['diff', 'main', '--name-only', '--', 'packages/core/src', 'packages/core/package.json', 'packages/core/tsconfig.json', 'tsconfig.base.json', 'pnpm-lock.yaml', 'LICENSE'])) throw new Error('SkillBuddy 核心源码有未提交改动，请先核对 main 来源。')
if (git(['ls-files', '--others', '--exclude-standard', '--', 'packages/core/src'])) throw new Error('SkillBuddy 核心存在未跟踪源码，请先核对来源。')
const digest = () => {
  const hash = createHash('sha256')
  for (const file of readdirSync(join(expected, 'src'), { recursive: true }).filter(f => f.endsWith('.ts')).sort()) { hash.update(file); hash.update(readFileSync(join(expected, 'src', file))) }
  return hash.digest('hex')
}
const revision = git(['rev-parse', 'main']), sourceHash = digest()
execFileSync('pnpm', ['--dir', repo, '--filter', '@skillbuddy/core', 'build'], { cwd: root, stdio: 'inherit' })
if (digest() !== sourceHash || git(['rev-parse', 'main']) !== revision) throw new Error('SkillBuddy 在构建期间变化，请重新构建。')
const provenance = { branch: 'main', revision, sourceHash, version: JSON.parse(readFileSync(join(expected, 'package.json'), 'utf8')).version }
mkdirSync(join(root, '.verification'), { recursive: true }); writeFileSync(join(root, '.verification/skillbuddy-build.json'), JSON.stringify(provenance, null, 2) + '\n')
console.log(`@skillbuddy/core main ${revision.slice(0, 12)} → ${expected}`)
