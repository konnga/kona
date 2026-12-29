import { gitExecutable } from './git/executable'
import { t } from '@kona/shared/i18n'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { constants } from 'node:fs'
import { mkdir, open, realpath, stat } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Session, WorkspaceChanges } from '@kona/shared/protocol'
import { addedLines, gitLineTotals, parseGitNumstat } from './git/statistics'

const exec = promisify(execFile)
const untrackedPreviewLimit = 200000
const compare = ['diff', '--no-ext-diff', '--no-textconv', '--no-renames']
async function git(cwd: string, args: string[]): Promise<string> {
  const result = await exec(gitExecutable(), ['--no-pager', '--literal-pathspecs', '-c', 'core.quotepath=false', ...args], { cwd, timeout: 15000, maxBuffer: 4 * 1024 * 1024, windowsHide: true, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } })
  return result.stdout
}
export async function head(cwd: string): Promise<string | null> {
  try { const sha = (await git(cwd, ['rev-parse', '--verify', 'HEAD'])).trim(); return /^[a-f0-9]{40,64}$/.test(sha) ? sha : null } catch { return null }
}
export async function prepareWorkspace(project: string, home: string, isolated: boolean, branchPrefix = 'kona') {
  const baseCommit = await head(project)
  if (!isolated) return { cwd: project, baseCommit, worktree: false }
  if (!baseCommit) throw new Error(t('独立工作副本需要已有提交的 Git 仓库'))
  const key = randomUUID().slice(0, 12), cwd = join(home, 'worktrees', key)
  const prefix = branchPrefix.trim().replace(/[^a-zA-Z0-9._/-]/g, '').replace(/^\/+|\/+$/g, '') || 'kona'
  await mkdir(join(home, 'worktrees'), { recursive: true })
  await git(project, ['worktree', 'add', '-b', `${prefix}/${key}`, cwd, baseCommit])
  return { cwd, baseCommit, worktree: true }
}
async function readUntracked(root: string, path: string): Promise<Buffer | null> {
  const resolved = await realpath(join(root, path)), rel = relative(root, resolved)
  if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) throw new Error(t('新文件指向工作目录之外，无法预览'))
  const info = await stat(resolved)
  if (!info.isFile() || info.size > untrackedPreviewLimit) return null
  const file = await open(resolved, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const buffer = Buffer.alloc(info.size + 1)
    let offset = 0
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset)
      if (!bytesRead) break
      offset += bytesRead
    }
    return offset === info.size ? buffer.subarray(0, offset) : null
  } finally { await file.close() }
}

async function workspaceLineTotals(cwd: string, base: string, untracked: string[]) {
  const stats = gitLineTotals(parseGitNumstat(await git(cwd, [...compare, '--numstat', '-z', base, '--'])).values())
  if (untracked.length) {
    const root = await realpath(cwd)
    let size = 0
    for (const path of untracked) {
      const bytes = await readUntracked(root, path)
      if (!bytes) return
      size += bytes.length
      if (size > 16 * 1024 * 1024) return
      stats.additions += addedLines(bytes).additions
    }
  }
  return stats
}

export async function changes(session: Pick<Session, 'cwd' | 'baseCommit' | 'worktree'>, includeTotals = true): Promise<WorkspaceChanges> {
  let branch: string
  try { branch = (await git(session.cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim() }
  catch { return { isGit: false, cwd: session.cwd, branch: '', files: [], note: t('当前目录不是已有提交的 Git 仓库。') } }
  const base = session.baseCommit ?? 'HEAD'
  const tracked = (await git(session.cwd, [...compare, '--name-status', '-z', base, '--'])).split('\0')
  const files: WorkspaceChanges['files'] = []
  for (let index = 0; index + 1 < tracked.length; index += 2) if (tracked[index + 1]) files.push({ path: tracked[index + 1]!, status: tracked[index]! })
  const untracked = (await git(session.cwd, ['ls-files', '--others', '--exclude-standard', '-z'])).split('\0').filter(Boolean)
  files.push(...untracked.map(path => ({ path, status: '?' })))
  const totals = includeTotals ? await workspaceLineTotals(session.cwd, base, untracked).catch(() => undefined) : undefined
  return { isGit: true, cwd: session.cwd, branch, files, ...(totals ? { totals } : {}), note: session.worktree ? t('相对会话开始时的提交，包含未提交与新文件。') : t('包含该目录中其他操作产生的改动。') }
}
export async function diff(session: Pick<Session, 'cwd' | 'baseCommit' | 'worktree'>, path: string): Promise<string> {
  const current = await changes(session, false)
  const file = current.files.find(file => file.path === path)
  if (!file || isAbsolute(path) || path.split(/[\\/]/).includes('..')) throw new Error(t('文件不在当前改动列表中'))
  if (file.status !== '?') {
    const output = await git(session.cwd, [...compare, session.baseCommit ?? 'HEAD', '--', path])
    return output.length > 200000 ? output.slice(0, 200000) + t('\n…差异过长，已截断。') : output || t('没有可显示的文本差异。')
  }
  const bytes = await readUntracked(await realpath(session.cwd), path)
  if (!bytes) return t('文件不是普通文件或超过 200 KB，请在项目中查看。')
  if (bytes.includes(0)) return t('二进制文件，无法显示文本差异。')
  const text = bytes.toString('utf8'), lines = text ? text.split('\n') : []
  const newline = text.endsWith('\n')
  if (newline) lines.pop()
  return `--- /dev/null\n+++ ${JSON.stringify(path)}\n@@ -0,0 +${lines.length ? 1 : 0},${lines.length} @@\n` + lines.map(line => `+${line}\n`).join('') + (text && !newline ? '\\ No newline at end of file\n' : '')
}
