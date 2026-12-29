import { t } from '@kona/shared/i18n'
import { git } from './command'
import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, readFile, readlink, realpath, rename, unlink, utimes, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { GitCommitResult, GitFile, GitHunk, GitInitResult, GitLineStats, GitPreview, GitSide, GitState } from '@kona/shared/git'
import { changeLines, selectedContent } from './line-selection'
import { addedLines, parseGitNumstat } from './statistics'

const MAX_FILE = 32 * 1024 * 1024
const MAX_HASH_FILE = 8 * 1024 * 1024
const MAX_HASH_TOTAL = 64 * 1024 * 1024
const SAMPLE_BYTES = 64 * 1024
interface Context { root: string; index: string; gitDir: string }
export async function gitRoot(cwd: string): Promise<string | null> {
  try { return await realpath((await git(cwd, ['rev-parse', '--show-toplevel'])).toString().trimEnd()) } catch { return null }
}
async function context(cwd: string): Promise<Context | null> {
  const root = await gitRoot(cwd); if (!root) return null
  const gitDir = await realpath((await git(root, ['rev-parse', '--absolute-git-dir'])).toString().trimEnd())
  const index = resolve(root, (await git(root, ['rev-parse', '--git-path', 'index'])).toString().trimEnd())
  return { root, index, gitDir }
}
const digest = (value: Buffer | string) => createHash('sha256').update(value).digest('hex')
async function indexBytes(path: string): Promise<Buffer | null> {
  try { const meta = await lstat(path); if (!meta.isFile() || meta.isSymbolicLink() || meta.size > MAX_FILE) throw new Error(t('Git 暂存区文件类型或大小不支持。')); return await readFile(path) }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error }
}
async function head(root: string): Promise<string | null> {
  try { return (await git(root, ['rev-parse', '--verify', 'HEAD'])).toString().trim() } catch { return null }
}
async function operation(ctx: Context): Promise<string | null> {
  for (const [name, label] of [['MERGE_HEAD', t('合并')], ['rebase-merge', t('变基')], ['rebase-apply', t('变基或应用补丁')], ['CHERRY_PICK_HEAD', t('拣选提交')], ['REVERT_HEAD', t('还原提交')], ['sequencer', t('序列操作')], ['BISECT_LOG', t('二分查找')]] as const) {
    try { await lstat(join(ctx.gitDir, name)); return label } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
  }
  return null
}
function parseStatus(bytes: Buffer): GitFile[] {
  const text = bytes.toString('utf8'); if (!Buffer.from(text).equals(bytes)) throw new Error(t('仓库包含非 UTF-8 文件名，请在原 Git 工具中操作。'))
  const files: GitFile[] = []
  for (const entry of text.split('\0').filter(Boolean)) {
    if (entry.length < 4 || entry[2] !== ' ') throw new Error(t('Git 状态格式不兼容。'))
    const index = entry[0]!, worktree = entry[1]!, path = entry.slice(3)
    if (isAbsolute(path) || path.split('/').some(part => part === '..' || part === '.git' || !part) || path.includes('\0')) throw new Error(t('Git 返回无效文件路径。'))
    files.push({ path, index: index === '?' ? ' ' : index, worktree, untracked: index === '?', conflict: ['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'].includes(entry.slice(0, 2)), submodule: false })
  }
  if (files.length > 1000) throw new Error(t('改动文件超过 1000 个，请在 Git 工具中分批处理。'))
  return files
}
async function readSlice(file: Awaited<ReturnType<typeof open>>, offset: number, length: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let read = 0
  while (read < length) {
    const buffer = Buffer.alloc(Math.min(65536, length - read))
    const result = await file.read(buffer, 0, buffer.length, offset + read)
    if (!result.bytesRead) break
    chunks.push(buffer.subarray(0, result.bytesRead))
    read += result.bytesRead
  }
  return Buffer.concat(chunks)
}
async function workingDigest(
  root: string,
  path: string,
  countLines = false,
  hashBudget: { remaining: number } = { remaining: MAX_HASH_TOTAL },
): Promise<{ hash: string; size: number; directory: boolean; stats?: GitLineStats }> {
  const full = join(root, path)
  let meta
  try { meta = await lstat(full) } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { hash: 'deleted', size: 0, directory: false }; throw error }
  const parent = await realpath(dirname(full)), rel = relative(root, parent)
  if (rel === '..' || rel.startsWith('../') || isAbsolute(rel)) throw new Error(t('改动文件的父目录位于工作副本之外，无法操作。'))
  if (meta.isSymbolicLink()) { const target = await readlink(full); return { hash: digest(`link:${target}`), size: 0, directory: false, ...(countLines ? { stats: addedLines(Buffer.from(target)) } : {}) } }
  if (meta.isDirectory()) return { hash: `directory:${meta.mtimeMs}`, size: 0, directory: true }
  if (!meta.isFile()) throw new Error(t('改动文件不是普通文件，请在 Git 工具中操作。'))
  const file = await open(full, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    if (meta.size <= MAX_HASH_FILE && hashBudget.remaining >= meta.size) {
      hashBudget.remaining -= meta.size
      const hasher = createHash('sha256')
      hasher.update(`${meta.mode & 0o111}:`)
      const decoder = countLines ? new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }) : null
      let binary = false, additions = 0, lastByte = -1, readSize = 0
      const buffer = Buffer.alloc(65536)
      for (;;) {
        const result = await file.read(buffer, 0, buffer.length, null)
        if (!result.bytesRead) break
        const chunk = buffer.subarray(0, result.bytesRead)
        readSize += chunk.length
        if (readSize > meta.size) throw new Error(t('文件正在变化，请刷新改动。'))
        hasher.update(chunk)
        if (countLines && !binary) {
          if (chunk.includes(0)) {
            binary = true
          } else {
            try { decoder!.decode(chunk, { stream: true }) } catch { binary = true }
            if (!binary) {
              for (const byte of chunk) if (byte === 10) additions++
              lastByte = chunk[chunk.length - 1]!
            }
          }
        }
      }
      if (countLines && !binary) {
        try { decoder!.decode() } catch { binary = true }
        if (!binary && readSize > 0 && lastByte !== 10) additions++
      }
      const after = await file.stat()
      if (!after.isFile() || after.size !== meta.size || after.mtimeMs !== meta.mtimeMs || after.ino !== meta.ino || readSize !== meta.size) {
        throw new Error(t('文件正在变化，请刷新改动。'))
      }
      return {
        hash: hasher.digest('hex'),
        size: readSize,
        directory: false,
        ...(countLines ? { stats: { additions: binary ? 0 : additions, deletions: 0, binary } } : {}),
      }
    }
    const headLen = Math.min(SAMPLE_BYTES, meta.size)
    const headSample = await readSlice(file, 0, headLen)
    const tailSample = meta.size > SAMPLE_BYTES
      ? await readSlice(file, meta.size - SAMPLE_BYTES, SAMPLE_BYTES)
      : Buffer.alloc(0)
    const after = await file.stat()
    if (!after.isFile() || after.size !== meta.size || after.mtimeMs !== meta.mtimeMs || after.ino !== meta.ino) {
      throw new Error(t('文件正在变化，请刷新改动。'))
    }
    const hasher = createHash('sha256')
    hasher.update(`large:${meta.mode & 0o111}:${meta.size}:${meta.mtimeMs}:${meta.ctimeMs}:${meta.ino}:`)
    hasher.update(headSample)
    if (tailSample.length) hasher.update(tailSample)
    const sampleBinary = headSample.includes(0) || tailSample.includes(0)
    return {
      hash: hasher.digest('hex'),
      size: meta.size,
      directory: false,
      ...(countLines && sampleBinary ? { stats: { additions: 0, deletions: 0, binary: true } } : {}),
    }
  } finally { await file.close() }
}
async function boundedRead(file: Awaited<ReturnType<typeof open>>, max: number): Promise<Buffer> {
  const chunks: Buffer[] = []; let size = 0
  for (;;) { const buffer = Buffer.alloc(Math.min(65536, max + 1 - size)), result = await file.read(buffer); if (!result.bytesRead) break; size += result.bytesRead; if (size > max) throw new Error(t('文件超过读取上限，请在原 Git 工具中处理。')); chunks.push(buffer.subarray(0, result.bytesRead)) }
  return Buffer.concat(chunks)
}
async function lineStats(root: string, side: GitSide): Promise<Map<string, GitLineStats>> {
  // `git diff` can refresh index stat data even on a read; keep the reviewed index bytes intact.
  const output = await git(root, ['-c', 'diff.autoRefreshIndex=false', 'diff', '--numstat', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-relative', '--ignore-submodules=none', ...(side === 'staged' ? ['--cached'] : [])])
  return parseGitNumstat(output.toString('utf8'))
}
async function snapshot(ctx: Context, includeStats = false): Promise<GitState> {
  const [before, tip, symbolic, op] = await Promise.all([indexBytes(ctx.index), head(ctx.root), git(ctx.root, ['symbolic-ref', '-q', 'HEAD']).then(b => b.toString().trim()).catch(() => ''), operation(ctx)])
  const status = await git(ctx.root, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames', '--ignore-submodules=none'])
  const files = parseStatus(status), hashes: string[] = []
  const firstBudget = { remaining: MAX_HASH_TOTAL }
  for (const file of files) {
    const value = await workingDigest(ctx.root, file.path, includeStats && file.untracked, firstBudget)
    file.submodule = value.directory; hashes.push(value.hash)
    if (value.stats) file.stats = { unstaged: value.stats }
  }
  // Deleted/clean submodules are also identified by their index mode.
  const entries = (await git(ctx.root, ['ls-files', '--stage', '-z'])).toString().split('\0')
  const submodules = new Set(entries.filter(entry => entry.startsWith('160000 ')).map(entry => entry.slice(entry.indexOf('\t') + 1)))
  for (const file of files) { file.submodule ||= submodules.has(file.path); if (file.submodule) delete file.stats }
  if (includeStats && files.length) {
    const [staged, unstaged] = await Promise.all([lineStats(ctx.root, 'staged'), lineStats(ctx.root, 'unstaged')])
    const secondBudget = { remaining: MAX_HASH_TOTAL }
    for (const [index, file] of files.entries()) {
      // Statistics are display-only, but must describe the same files as this revision.
      if ((await workingDigest(ctx.root, file.path, false, secondBudget)).hash !== hashes[index]) throw new Error(t('文件正在变化，请刷新改动。'))
      if (file.conflict || file.submodule || file.untracked) continue
      file.stats = {}
      const left = staged.get(file.path), right = unstaged.get(file.path)
      if (left && file.index !== ' ') file.stats.staged = left
      if (right && file.worktree !== ' ') file.stats.unstaged = right
    }
    if (!(await git(ctx.root, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames', '--ignore-submodules=none'])).equals(status)) throw new Error(t('仓库正在变化，请刷新改动。'))
  }
  const after = await indexBytes(ctx.index)
  if (digest(before ?? '') !== digest(after ?? '') || await head(ctx.root) !== tip || await operation(ctx) !== op) throw new Error(t('仓库正在变化，请刷新改动。'))
  let blocked: string | null = op ? t('仓库正在{0}，请在原 Git 工具中完成或中止后再操作。', { 0: op }) : files.some(file => file.conflict) ? t('仓库存在未解决冲突，请先解决冲突。') : null
  try { await lstat(ctx.index + '.lock'); blocked ??= t('Git 暂存区被其他操作锁定，请稍后刷新。') } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
  return { isGit: true, root: ctx.root, branch: symbolic.startsWith('refs/heads/') ? symbolic.slice(11) : t('分离 HEAD'), head: tip, revision: digest(JSON.stringify([ctx.root, symbolic, tip, digest(after ?? ''), status.toString(), hashes, op])), files, operation: op, blocked }
}
export async function gitState(cwd: string): Promise<GitState> {
  const ctx = await context(cwd)
  return ctx ? snapshot(ctx, true) : { isGit: false, root: cwd, branch: '', head: null, revision: '', files: [], operation: null, blocked: null }
}
function changed(state: GitState, revision: string) { if (state.revision !== revision) throw new Error(t('工作目录、暂存区或 HEAD 已变化，请刷新并重新检查。')) }
// Keep reviewed boundaries and patch paths independent of user diff configuration.
const diffArgs = ['-c', 'diff.suppressBlankEmpty=false', 'diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--no-relative', '--no-color', '--src-prefix=a/', '--dst-prefix=b/', '--line-prefix=', '--unified=3', '--inter-hunk-context=0', '--no-indent-heuristic', '--diff-algorithm=myers', '--output-indicator-new=+', '--output-indicator-old=-', '--output-indicator-context= ']
function splitHunks(patch: string, revision: string, path: string, side: GitSide): GitHunk[] {
  const lines = patch.split('\n')
  // Only ordinary modified files with unchanged executable mode are eligible.
  // New/deleted files, symlinks, binary data and mode changes stay file-level.
  if (lines.pop() !== '' || !lines[0]?.startsWith('diff --git ') || !/^index [a-f0-9]+\.\.[a-f0-9]+ 100(?:644|755)$/.test(lines[1] ?? '') || !lines[2]?.startsWith('--- ') || !lines[3]?.startsWith('+++ ')) return []
  const hunks: GitHunk[] = [], patchHash = digest(patch)
  for (let at = 4; at < lines.length;) {
    const headerLine = at, match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@.*$/.exec(lines[at++]!)
    if (!match) return []
    const [oldStart, oldCount, newStart, newCount] = [Number(match[1]), Number(match[2] ?? 1), Number(match[3]), Number(match[4] ?? 1)] as [number, number, number, number]
    if (![oldStart, oldCount, newStart, newCount, oldStart + oldCount, newStart + newCount].every(Number.isSafeInteger) || (oldCount > 0 && oldStart === 0) || (newCount > 0 && newStart === 0)) return []
    let oldRemaining = oldCount, newRemaining = newCount, edited = false, canMarkNewline = false
    while (at < lines.length && !lines[at]!.startsWith('@@ ')) {
      const line = lines[at++]!
      if (line === '\\ No newline at end of file') { if (!canMarkNewline) return []; canMarkNewline = false; continue }
      if (![' ', '+', '-'].includes(line[0] ?? '')) return []
      if (line[0] !== '+') oldRemaining--
      if (line[0] !== '-') newRemaining--
      if (oldRemaining < 0 || newRemaining < 0) return []
      edited ||= line[0] !== ' '; canMarkNewline = true
    }
    if (oldRemaining || newRemaining || !edited) return []
    hunks.push({ id: digest(JSON.stringify([revision, path, side, patchHash, headerLine])), headerLine, endLine: at })
  }
  return hunks
}
async function readUnstagedOriginal(ctx: Context, file: GitFile, path: string): Promise<string | null> {
  if (file.submodule || file.conflict || file.worktree === 'D') return null
  if (file.untracked) return ''
  const entry = (await git(ctx.root, ['ls-files', '--stage', '-z', '--', path])).toString()
  if (!entry) return ''
  const match = /^(100(?:644|755)) ([a-f0-9]{40}|[a-f0-9]{64}) 0\t/.exec(entry)
  if (!match || entry.slice(match[0].length) !== path + '\0') return null
  const size = Number((await git(ctx.root, ['--no-replace-objects', 'cat-file', '-s', match[2]!])).toString().trim())
  if (!Number.isFinite(size) || size > 1024 * 1024) return null
  const bytes = await git(ctx.root, ['--no-replace-objects', 'cat-file', 'blob', match[2]!])
  const text = bytes.toString('utf8')
  return !bytes.includes(0) && Buffer.from(text).equals(bytes) ? text : null
}
async function preview(ctx: Context, state: GitState, path: string, side: GitSide): Promise<GitPreview> {
  const file = state.files.find(file => file.path === path)
  if (!file || (side === 'staged' ? file.index === ' ' : file.worktree === ' ')) throw new Error(t('文件不在所选改动列表中。'))
  let patch: string, utf8 = true, forceTruncated = false
  if (file.submodule) patch = t('子模块改动请在原 Git 工具中处理。')
  else if (file.untracked) {
    const meta = await lstat(join(ctx.root, path))
    if (!meta.isSymbolicLink() && meta.size > MAX_FILE) {
      utf8 = false
      forceTruncated = true
      patch = t('文件超过 32 MB，无法显示文本差异。')
    } else {
      let bytes: Buffer
      if (meta.isSymbolicLink()) bytes = Buffer.from(await readlink(join(ctx.root, path)))
      else { const file = await open(join(ctx.root, path), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)); try { bytes = await boundedRead(file, MAX_FILE) } finally { await file.close() } }
      if (bytes.includes(0)) { utf8 = false; patch = t('二进制文件，无法显示文本差异。') }
      else {
        const text = bytes.toString('utf8'), lines = text ? text.split('\n') : [], newline = text.endsWith('\n'); if (newline) lines.pop()
        patch = `--- /dev/null\n+++ ${JSON.stringify(path)}\n@@ -0,0 +${lines.length ? 1 : 0},${lines.length} @@\n` + lines.map(line => '+' + line + '\n').join('') + (text && !newline ? '\\ No newline at end of file\n' : '')
      }
    }
  } else {
    const bytes = await git(ctx.root, [...diffArgs, ...(side === 'staged' ? ['--cached'] : []), '--', path])
    patch = bytes.toString('utf8'); utf8 = !bytes.includes(0) && Buffer.from(patch).equals(bytes)
    patch ||= t('没有可显示的文本差异。')
  }
  const truncated = forceTruncated || patch.length > 200000, tooLong = truncated || patch.split('\n').length > 5000
  const eligible = !tooLong && utf8 && !file.submodule && !file.conflict && !file.untracked && (side === 'staged' ? file.index : file.worktree) === 'M'
  const hunks = eligible ? splitHunks(patch, state.revision, path, side) : []
  const hunkUnavailable = hunks.length ? null : tooLong ? t('差异过长，请使用整个文件操作。') : t('此差异仅支持整个文件操作。')
  const originalText = side === 'unstaged' ? (utf8 ? await readUnstagedOriginal(ctx, file, path) : null) : undefined
  return { revision: state.revision, patch: patch.slice(0, 200000), truncated, hunks, lines: changeLines(patch, hunks), hunkUnavailable, ...(originalText !== undefined ? { originalText } : {}) }
}
export async function gitPreview(cwd: string, path: string, side: GitSide, revision: string): Promise<GitPreview> {
  const ctx = await context(cwd); if (!ctx) throw new Error(t('当前目录不属于 Git 仓库。'))
  const state = await snapshot(ctx); changed(state, revision)
  const result = await preview(ctx, state, path, side)
  changed(await snapshot(ctx), revision)
  return result
}
export async function gitIndexTransaction<T>(cwd: string, revision: string, action: (ctx: Context, index: string, state: GitState) => Promise<T>, options: { conflicts?: boolean; publish?: boolean } = {}): Promise<T> {
  const ctx = await context(cwd); if (!ctx) throw new Error(t('当前目录不属于 Git 仓库。'))
  const lockPath = ctx.index + '.lock', temporary = join(dirname(ctx.index), `kona-index-${randomUUID()}`)
  let lock, published = false
  try { lock = await open(lockPath, 'wx', 0o600) } catch { throw new Error(t('Git 暂存区被锁定，操作未执行，请稍后刷新。')) }
  try {
    const state = await snapshot(ctx); changed(state, revision)
    if (!options.conflicts && (state.operation || state.files.some(file => file.conflict))) throw new Error(t('仓库正在处理冲突或 Git 序列操作，请先在原工具中完成。'))
    const bytes = await indexBytes(ctx.index)
    if (bytes) await writeFile(temporary, bytes, { mode: 0o600, flag: 'wx' })
    else await git(ctx.root, ['read-tree', '--empty'], temporary)
    // A copied index must not acquire a newer stat-cache cutoff: same-size edits
    // made in the index's timestamp tick would otherwise look clean to Git.
    await utimes(temporary, 1, 1)
    // The alternate index is next to the original, so split-index shared files resolve correctly.
    await git(ctx.root, ['update-index', '--no-split-index'], temporary)
    await utimes(temporary, 1, 1)
    const result = await action(ctx, temporary, state)
    if (options.publish === false) return result
    // No real index data is replaced on a failed operation.
    const current = await indexBytes(ctx.index)
    if (digest(current ?? '') !== digest(bytes ?? '')) throw new Error(t('外部程序修改了暂存区，已保留外部结果。请刷新检查提交状态。'))
    const next = await readFile(temporary); await lock.writeFile(next); await lock.sync(); await lock.close(); lock = undefined
    await rename(lockPath, ctx.index)
    published = true
    return result
  } finally { await lock?.close(); if (!published) await unlink(lockPath).catch(() => {}); await unlink(temporary).catch(() => {}); await unlink(temporary + '.lock').catch(() => {}) }
}
const transaction = gitIndexTransaction
export async function gitStage(cwd: string, path: string, revision: string, unstage = false): Promise<void> {
  await transaction(cwd, revision, async (ctx, index, state) => {
    const file = state.files.find(file => file.path === path)
    if (!file || file.submodule || (unstage ? file.index === ' ' : file.worktree === ' ')) throw new Error(t('当前文件无法进行此暂存操作。'))
    if (!unstage) await git(ctx.root, ['add', ...(file.untracked || file.worktree === 'D' ? [] : ['--renormalize']), '--', path], index)
    else if (state.head) await git(ctx.root, ['reset', '-q', state.head, '--', path], index)
    else await git(ctx.root, ['update-index', '--force-remove', '--', path], index)
    changed(await snapshot(ctx), revision)
  })
}
export async function gitStageAll(cwd: string, side: GitSide, revision: string): Promise<void> {
  await transaction(cwd, revision, async (ctx, index, state) => {
    const files = state.files.filter(file => (side === 'staged' ? file.index : file.worktree) !== ' ')
    if (!files.length || files.some(file => file.submodule)) throw new Error(t('当前范围没有可批量处理的文件，或包含需在原 Git 工具处理的子模块。'))
    const input = (paths: string[]) => Buffer.from(paths.join('\0') + '\0')
    const paths = [...new Set(files.map(file => file.path))]
    const pathOptions = ['--pathspec-from-file=-', '--pathspec-file-nul']
    if (side === 'staged') {
      const command = state.head ? ['reset', '-q', state.head, ...pathOptions] : ['update-index', '--force-remove', '-z', '--stdin']
      await git(ctx.root, command, index, 30000, input(paths))
    } else {
      const ordinary = new Set(files.filter(file => file.untracked || file.worktree === 'D').map(file => file.path))
      const tracked = paths.filter(path => !ordinary.has(path))
      if (tracked.length) await git(ctx.root, ['add', '--renormalize', ...pathOptions], index, 30000, input(tracked))
      if (ordinary.size) await git(ctx.root, ['add', '-A', ...pathOptions], index, 30000, input([...ordinary]))
    }
    changed(await snapshot(ctx), revision)
  })
}

export async function gitRestoreUnstaged(cwd: string, revision: string): Promise<string> {
  const ctx = await context(cwd)
  if (!ctx) throw new Error(t('当前目录不属于 Git 仓库。'))
  const before = await snapshot(ctx)
  changed(before, revision)
  if (!before.head || before.blocked || before.files.some(file => file.submodule)) {
    throw new Error(before.blocked ?? t('批量还原需要已有提交且变更中没有子模块。'))
  }
  if (!before.files.some(file => file.worktree !== ' ')) throw new Error(t('没有未暂存变更。'))
  const indexEntries = await git(ctx.root, ['ls-files', '--stage', '-z'])
  const stashHead = () => git(ctx.root, ['rev-parse', '--verify', 'refs/stash']).then(value => value.toString().trim()).catch(() => '')
  const previous = await stashHead()
  changed(await snapshot(ctx), revision)
  try {
    // Stash supplies its own root pathspec to Git. This command takes no user paths.
    await git(ctx.root, ['-c', 'submodule.recurse=false', 'stash', 'push', '--keep-index', '--include-untracked', '-m', t('Kona 还原未暂存变更')], undefined, 60000, undefined, true, { nativePathspecs: true })
  } catch (cause) {
    const recovery = await stashHead()
    if (recovery && recovery !== previous) throw new Error(t('Git 未确认还原完成。恢复副本已保存到 stash {0}，请刷新检查。', { 0: recovery.slice(0, 12) }))
    throw cause
  }
  const recovery = await stashHead()
  const after = await snapshot(ctx)
  if (!recovery || recovery === previous || after.head !== before.head || after.branch !== before.branch
    || after.files.some(file => file.worktree !== ' ') || !indexEntries.equals(await git(ctx.root, ['ls-files', '--stage', '-z']))) {
    throw new Error(recovery && recovery !== previous
      ? t('恢复副本已保存到 stash {0}。当前仓库状态有变化，请刷新核对。', { 0: recovery.slice(0, 12) })
      : t('Git 未返回新的恢复副本，请刷新核对仓库状态。'))
  }
  return recovery
}

export async function gitRestoreFile(cwd: string, path: string, revision: string): Promise<void> {
  const ctx = await context(cwd)
  if (!ctx) throw new Error(t('当前目录不属于 Git 仓库。'))
  const before = await snapshot(ctx)
  changed(before, revision)
  if (before.blocked) throw new Error(before.blocked)
  const file = before.files.find(item => item.path === path)
  if (!file || file.conflict || file.submodule || file.worktree === ' ') {
    throw new Error(t('当前文件没有可放弃的未暂存更改。'))
  }
  if (file.untracked) {
    const full = join(ctx.root, path)
    const parent = await realpath(dirname(full)), rel = relative(ctx.root, parent)
    if (rel === '..' || rel.startsWith('../') || isAbsolute(rel)) throw new Error(t('改动文件的父目录位于工作副本之外，无法操作。'))
    const meta = await lstat(full)
    if (meta.isDirectory()) throw new Error(t('暂不支持直接放弃目录，请在 Git 工具中处理。'))
    changed(await snapshot(ctx), revision)
    await unlink(full)
    return
  }
  changed(await snapshot(ctx), revision)
  await git(ctx.root, ['restore', '--worktree', '--', path])
}

export async function gitApplyHunk(cwd: string, path: string, side: GitSide, revision: string, hunkId: string): Promise<void> {
  await transaction(cwd, revision, async (ctx, index, state) => {
    // The caller supplies a handle, never patch text. Rebuild from the real index
    // while its lock is held, and validate again before publishing the alternate index.
    const value = await preview(ctx, state, path, side), hunk = value.hunks.find(item => item.id === hunkId)
    if (!hunk) throw new Error(t('差异块已失效或不支持按块操作，请刷新并重新选择。'))
    const lines = value.patch.split('\n'), patch = [...lines.slice(0, 4), ...lines.slice(hunk.headerLine, hunk.endLine)].join('\n') + '\n'
    changed(await snapshot(ctx), revision)
    await git(ctx.root, ['-c', 'apply.ignoreWhitespace=no', 'apply', '--cached', '--whitespace=nowarn', '-p1', ...(side === 'staged' ? ['--reverse'] : []), '-'], index, 15000, Buffer.from(patch))
    changed(await snapshot(ctx), revision)
  })
}
export async function gitApplyLines(cwd: string, path: string, side: GitSide, revision: string, lineIds: string[]): Promise<void> {
  if (!lineIds.length || lineIds.length > 2000 || new Set(lineIds).size !== lineIds.length) throw new Error(t('请选择 1–2000 个不同的改动行。'))
  await transaction(cwd, revision, async (ctx, index, state) => {
    const value = await preview(ctx, state, path, side), handles = new Map(value.lines.map(line => [line.id, line.patchLine]))
    if (lineIds.some(id => !handles.has(id))) throw new Error(t('所选行已失效或不支持按行操作，请刷新并重新选择。'))
    const flags = (await git(ctx.root, ['ls-files', '-v', '-z', '--', path], index)).toString()
    if (flags !== `H ${path}\0`) throw new Error(t('此文件有特殊暂存标记，请在原 Git 工具中处理。'))
    const entry = (await git(ctx.root, ['ls-files', '--stage', '-z', '--', path], index)).toString()
    const match = /^(100(?:644|755)) ([a-f0-9]{40}|[a-f0-9]{64}) 0\t/.exec(entry)
    if (!match || entry.slice(match[0].length) !== path + '\0') throw new Error(t('此文件不是普通已跟踪文本，请使用整个文件操作。'))
    const source = await git(ctx.root, ['--no-replace-objects', 'cat-file', 'blob', match[2]!], index)
    const content = selectedContent(source, value.patch, value.hunks, side, new Set(lineIds.map(id => handles.get(id)!)))
    if (content.length > 8 * 1024 * 1024) throw new Error(t('按行操作的文件内容超过 8 MB，请使用整个文件操作。'))
    changed(await snapshot(ctx), revision)
    const oid = (await git(ctx.root, ['hash-object', '-w', '--stdin', '--no-filters'], index, 15000, content)).toString().trim()
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(oid)) throw new Error(t('Git 未返回有效内容标识。'))
    await git(ctx.root, ['update-index', '-z', '--index-info'], index, 15000, Buffer.from(`${match[1]} ${oid}\t${path}\0`))
    changed(await snapshot(ctx), revision)
  })
}
export async function gitInit(cwd: string): Promise<GitInitResult> {
  const canonical = await realpath(cwd)
  const meta = await lstat(canonical)
  if (!meta.isDirectory()) throw new Error(t('当前工作目录不存在或不是文件夹。'))
  const existing = await gitRoot(canonical)
  if (existing) {
    const branch = await git(existing, ['symbolic-ref', '-q', '--short', 'HEAD'])
      .then(bytes => bytes.toString().trim())
      .catch(() => '')
    return { root: existing, branch: branch || 'HEAD', alreadyInitialized: true }
  }
  await git(canonical, ['init'], undefined, 15000, undefined, true)
  const root = await gitRoot(canonical)
  if (!root) throw new Error(t('Git 仓库初始化未生效，请检查目录权限后重试。'))
  const branch = await git(root, ['symbolic-ref', '-q', '--short', 'HEAD'])
    .then(bytes => bytes.toString().trim())
    .catch(() => '')
  return { root, branch: branch || 'main', alreadyInitialized: false }
}

export async function gitCommit(cwd: string, message: string, revision: string): Promise<GitCommitResult> {
  if (!message.trim() || message.length > 10000 || message.includes('\0')) throw new Error(t('请填写 1–10000 字的提交信息。'))
  return transaction(cwd, revision, async (ctx, index, state) => {
    if (!state.files.some(file => file.index !== ' ') || state.files.some(file => file.submodule)) throw new Error(t('没有可提交的暂存内容，或包含当前不支持的子模块改动。'))
    const tree = (await git(ctx.root, ['write-tree'], index)).toString().trim()
    const file = join(ctx.gitDir, `kona-message-${randomUUID()}`)
    await writeFile(file, message.trim() + '\n', { mode: 0o600, flag: 'wx' })
    let failure: unknown, started = false
    try { changed(await snapshot(ctx), revision); started = true; await git(ctx.root, ['commit', '--file', file, '--cleanup=strip'], index, 45000) } catch (error) { failure = error }
    finally { await unlink(file).catch(() => {}) }
    if (!started) throw failure
    const oid = await head(ctx.root)
    if (!oid || oid === state.head) { if (failure) throw failure; throw new Error(t('Git 未生成新的提交，请刷新确认。')) }
    const actualTree = (await git(ctx.root, ['rev-parse', `${oid}^{tree}`])).toString().trim()
    const parents = (await git(ctx.root, ['show', '-s', '--format=%P', oid])).toString().trim()
    const ref = await git(ctx.root, ['symbolic-ref', '-q', 'HEAD']).then(b => b.toString().trim().replace(/^refs\/heads\//, '')).catch(() => t('分离 HEAD'))
    const verified = actualTree === tree && parents === (state.head ?? '') && ref === state.branch
    if (!verified) throw new Error(t('HEAD 已改变（{0}），但提交内容或父提交与检查时不同。已保留原暂存区，请检查钩子和外部 Git 操作，不要重复提交。', { 0: oid.slice(0, 12) }))
    return { oid, verified, message: failure ? t('已确认生成提交；Git 命令未正常结束，请检查钩子状态，不要重复提交。') : t('已提交暂存区内容。') }
  })
}
