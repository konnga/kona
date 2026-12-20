import { t } from '../../shared/i18n'
import { createHash } from 'node:crypto'
import { lstat, readFile, realpath } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import type { GitConflict, GitConflictStage } from '../../shared/git-conflicts'
import { conflictMarkers } from '../../shared/git-conflicts'
import type { FilePreview } from '../../shared/files'
import { git } from './command'
import { gitIndexTransaction, gitState } from './workspace'
import { readWorkspaceFile, saveWorkspaceFile } from '../files'

const MAX_TEXT = 1024 * 1024
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const operationFiles = ['MERGE_HEAD', 'MERGE_MSG', 'MERGE_MODE', 'REBASE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge/head-name', 'rebase-merge/onto', 'rebase-merge/orig-head', 'rebase-merge/stopped-sha', 'rebase-merge/done', 'rebase-merge/git-rebase-todo', 'rebase-apply/head-name', 'rebase-apply/onto', 'rebase-apply/orig-head', 'rebase-apply/original-commit', 'rebase-apply/next', 'rebase-apply/last', 'sequencer/head', 'sequencer/todo', 'sequencer/abort-safety']
async function identity(root: string): Promise<string> {
  const dir = await realpath((await git(root, ['rev-parse', '--absolute-git-dir'])).toString().trimEnd())
  const index = resolve(root, (await git(root, ['rev-parse', '--git-path', 'index'])).toString().trimEnd())
  const parts = [root, (await git(root, ['rev-parse', 'HEAD'])).toString(), await git(root, ['symbolic-ref', '-q', 'HEAD']).then(b => b.toString()).catch(() => '')]
  for (const file of [index, ...operationFiles.map(path => join(dir, path))]) {
    try {
      const stat = await lstat(file)
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > (file === index ? 32 * MAX_TEXT : MAX_TEXT)) throw new Error(t('Git 操作元数据类型或大小不支持。'))
      parts.push(file, digest(await readFile(file)))
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; parts.push(file, 'missing') }
  }
  return digest(JSON.stringify(parts))
}
function validatePath(path: string) {
  if (!path || path.length > 4096 || isAbsolute(path) || /^[a-zA-Z]:/.test(path) || path.includes('\0') || path.split('/').some(part => !part || part === '..' || part === '.' || part.toLowerCase() === '.git') || (process.platform === 'win32' && path.includes('\\'))) throw new Error(t('冲突文件路径无效。'))
}
async function missingFile(root: string, path: string): Promise<boolean> {
  let full = root, missing = false
  for (const part of path.split('/')) {
    full = join(full, part)
    if (missing) continue
    try { if ((await lstat(full)).isSymbolicLink()) throw new Error(t('冲突文件或父目录是软链接，请在原 Git 工具中处理。')) }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; missing = true }
  }
  return missing
}
function labels(operation: string | null): [string, string, string] {
  if (operation?.includes('变基')) return [t('合并基准'), t('变基目标与已重放提交'), t('正在重放的提交')]
  if (operation === '合并') return [t('共同祖先'), t('当前 HEAD'), t('正在合入的版本')]
  if (operation === '拣选提交') return [t('被拣选提交的父版本'), t('当前 HEAD'), t('正在拣选的提交')]
  if (operation === '还原提交') return [t('被还原的提交'), t('当前 HEAD'), t('被还原提交的父版本')]
  return [t('合并基准'), t('索引第 2 阶段'), t('索引第 3 阶段')]
}
async function inspect(cwd: string, path: string, revision: string): Promise<{ view: GitConflict; identity: string }> {
  validatePath(path)
  const state = await gitState(cwd)
  if (!state.isGit || state.revision !== revision) throw new Error(t('工作目录、暂存区或 HEAD 已变化，请刷新并重新检查冲突。'))
  const file = state.files.find(file => file.path === path)
  if (!file?.conflict) throw new Error(t('此文件已不在冲突列表中，请刷新。'))
  const before = await identity(state.root)
  const raw = await git(state.root, ['ls-files', '--unmerged', '-z', '--', path]), entries = raw.toString('utf8').split('\0').filter(Boolean)
  if (!Buffer.from(raw.toString('utf8')).equals(raw)) throw new Error(t('冲突索引包含非 UTF-8 路径。'))
  const attr = (await git(state.root, ['check-attr', '-z', 'conflict-marker-size', '--', path])).toString().split('\0')[2]
  const markerSize = attr && /^[1-9][0-9]{0,3}$/.test(attr) ? Number(attr) : 7
  const names = labels(state.operation), stages: GitConflictStage[] = [1, 2, 3].map(stage => ({ stage: stage as 1 | 2 | 3, label: names[stage - 1]!, oid: null, mode: null, text: null, unavailable: null }))
  for (const entry of entries) {
    const match = /^(\d{6}) ([a-f0-9]{40}|[a-f0-9]{64}) ([123])\t/.exec(entry)
    if (!match || entry.slice(match[0].length) !== path) throw new Error(t('冲突索引格式不兼容。'))
    const stage = stages[Number(match[3]) - 1]!
    if (stage.oid) throw new Error(t('冲突索引阶段重复。'))
    stage.mode = match[1]!; stage.oid = match[2]!
    if (!/^100(?:644|755)$/.test(stage.mode)) stage.unavailable = t('特殊文件类型，请在原 Git 工具中处理。')
    else {
      const size = Number((await git(state.root, ['--no-replace-objects', 'cat-file', '-s', stage.oid])).toString().trim())
      if (!Number.isSafeInteger(size) || size > MAX_TEXT) stage.unavailable = t('版本超过 1 MB，请在原 Git 工具中处理。')
      else {
        const bytes = await git(state.root, ['--no-replace-objects', 'cat-file', 'blob', stage.oid]), text = bytes.toString('utf8')
        if (bytes.includes(0) || !Buffer.from(text).equals(bytes)) stage.unavailable = t('此版本不是 UTF-8 文本。')
        else stage.text = text
      }
    }
  }
  if (!entries.length) throw new Error(t('冲突索引已变化，请刷新。'))
  let working: FilePreview | null = null, missing = false, blocked: string | null = file.submodule ? t('子模块冲突请在原 Git 工具中处理。') : null
  if (!['UU', 'AA', 'UD', 'DU'].includes(file.index + file.worktree)) blocked ??= t('此冲突涉及重命名或路径结构，请在原 Git 工具中处理。')
  blocked ??= stages.find(stage => stage.unavailable)?.unavailable ?? null
  if (new Set(stages.filter(stage => stage.mode).map(stage => stage.mode)).size > 1) blocked ??= t('两侧文件权限不同，请在原 Git 工具中选择文件模式。')
  try {
    missing = await missingFile(state.root, path)
    if (!missing) {
      working = await readWorkspaceFile(state.root, path)
      if (working.kind !== 'text') blocked ??= t('工作文件不是可编辑的 UTF-8 文本。')
      else if (!working.saveRevision) blocked ??= working.readOnlyReason
    }
  } catch (error) { blocked ??= error instanceof Error ? error.message : t('无法读取工作文件。') }
  if (await identity(state.root) !== before || (await gitState(cwd)).revision !== revision) throw new Error(t('仓库正在变化，请刷新冲突。'))
  const view: GitConflict = { root: state.root, path, revision, version: digest(JSON.stringify([revision, before, stages, working, missing, blocked, markerSize])), operation: state.operation ?? t('未合并的索引'), markerSize, stages, working, missing, blocked }
  return { view, identity: before }
}
export async function gitConflict(cwd: string, path: string, revision: string): Promise<GitConflict> { return (await inspect(cwd, path, revision)).view }
function reviewed(view: GitConflict, version: string) {
  if (view.version !== version) throw new Error(t('冲突版本或 Git 操作已变化，请重新读取后检查；草稿已保留。'))
  if (view.blocked) throw new Error(view.blocked)
}
export async function saveGitConflict(cwd: string, path: string, revision: string, version: string, text: string): Promise<void> {
  await gitIndexTransaction(cwd, revision, async ctx => {
    const current = await inspect(cwd, path, revision); reviewed(current.view, version)
    const file = current.view.working
    if (file?.kind !== 'text' || !file.saveRevision) throw new Error(t('此冲突结果无法编辑，请在原 Git 工具中处理。'))
    await saveWorkspaceFile(ctx.root, path, file.saveRevision, text, async () => {
      if (await identity(ctx.root) !== current.identity) throw new Error(t('Git 操作或暂存区已变化，未覆盖工作文件，请刷新。'))
    })
  }, { conflicts: true, publish: false })
}
export async function resolveGitConflict(cwd: string, path: string, revision: string, version: string): Promise<void> {
  await gitIndexTransaction(cwd, revision, async (ctx, index) => {
    const current = (await inspect(cwd, path, revision)).view; reviewed(current, version)
    if (current.missing) await git(ctx.root, ['update-index', '--force-remove', '--', path], index)
    else {
      if (current.working?.kind !== 'text' || conflictMarkers(current.working.text, current.markerSize)) throw new Error(t('结果仍包含冲突标记，请编辑并保存后再标记已解决。'))
      await git(ctx.root, ['add', '--', path], index)
      const staged = await git(ctx.root, ['--no-replace-objects', 'show', `:0:${path}`], index)
      if (conflictMarkers(staged.toString('utf8'), current.markerSize)) throw new Error(t('Git 过滤后的暂存内容仍包含冲突标记，未标记已解决。'))
    }
    if ((await git(ctx.root, ['ls-files', '--unmerged', '-z', '--', path], index)).length) throw new Error(t('Git 未清除冲突阶段，原暂存区已保留。'))
    reviewed((await inspect(cwd, path, revision)).view, version)
  }, { conflicts: true })
}
