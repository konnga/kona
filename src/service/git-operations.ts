import { t } from '../shared/i18n'
import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, readFile, realpath, rm, unlink } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import type { GitOperationAction, GitOperationKind, GitOperationPlan, GitOperationResult } from '../shared/git-operations'
import { git as command } from './git-command'
import { gitState } from './git-workspace'
import { gitCommitDetail, gitRepository } from './git-history'

const MAX_FILE = 32 * 1024 * 1024, MAX_TOTAL = 128 * 1024 * 1024
const oidPattern = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const git = (cwd: string, args: string[]) => command(cwd, ['--no-replace-objects', '-c', 'core.fsmonitor=false', ...args])
const labels: Record<GitOperationKind, string> = { merge: t('合并'), rebase: t('变基'), 'cherry-pick': t('拣选提交'), revert: t('还原提交') }
interface FileSnapshot { path: string; identity: string; mode: number | null; bytes: Buffer | null }
interface IndexEntry { mode: string; oid: string; stage: string; path: string }
interface Snapshot {
  root: string; dir: string; indexPath: string; index: Buffer; revision: string; workspaceRevision: string
  sharedIndex: FileSnapshot | null
  kind: GitOperationKind; fromOid: string; fromRef: string | null; targetOid: string; targetRef: string | null
  metadata: Map<string, Buffer>; files: FileSnapshot[]; untracked: FileSnapshot[]; entries: IndexEntry[]
  commits: GitOperationPlan['commits']; message: string; blocked: string | null
  preview: GitOperationPlan['files']; conflicts: string[]; indexSignature: string
}
export interface OperationPlan extends GitOperationPlan { snapshotRevision: string; indexSignature: string }
function pathName(path: string) {
  if (!path || path.length > 4096 || isAbsolute(path) || /^[a-zA-Z]:/.test(path) || path.includes('\0') || path.split('/').some(part => !part || part === '.' || part === '..' || part.toLowerCase() === '.git') || (process.platform === 'win32' && path.includes('\\'))) throw new Error(t('Git 操作包含不支持的文件路径。'))
  return path
}
function utf8(bytes: Buffer) { const text = bytes.toString('utf8'); if (!Buffer.from(text).equals(bytes)) throw new Error(t('Git 操作包含非 UTF-8 路径或元数据，请在原工具中处理。')); return text }
async function exists(path: string) { try { await lstat(path); return true } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; return false } }
async function fileSnapshot(root: string, path: string, limit = MAX_FILE, stableAccessTime = false): Promise<FileSnapshot> {
  let full = root
  for (const part of path.split('/')) {
    full = join(full, part)
    try { if ((await lstat(full)).isSymbolicLink()) throw new Error(t('文件或父目录是软链接，请在原 Git 工具中操作：{0}', { 0: path })) }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; return { path, identity: 'missing', mode: null, bytes: null } }
  }
  const meta = await lstat(full)
  if (!meta.isFile() || meta.nlink !== 1 || meta.size > limit || (meta.mode & 0o7000) || !(meta.mode & 0o222) || (typeof process.getuid === 'function' && meta.uid !== process.getuid())) throw new Error(t('文件类型、权限、链接数或大小不支持此操作：{0}', { 0: path }))
  const file = await open(full, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const opened = await file.stat(); if (!opened.isFile() || opened.ino !== meta.ino || opened.dev !== meta.dev) throw new Error(t('文件已替换，请重新检查 Git 操作。'))
    const chunks: Buffer[] = []; let size = 0
    for (;;) { const buffer = Buffer.alloc(Math.min(65536, limit + 1 - size)), value = await file.read(buffer); if (!value.bytesRead) break; size += value.bytesRead; if (size > limit) throw new Error(t('文件超过 Git 操作恢复副本上限。')); chunks.push(buffer.subarray(0, value.bytesRead)) }
    const bytes = Buffer.concat(chunks), after = await file.stat(), current = await lstat(full)
    const stats = (value: typeof meta) => [value.dev, value.ino, value.nlink, value.mode, value.uid, value.gid, value.size, value.mtimeMs, value.ctimeMs]
    if (JSON.stringify(stats(meta)) !== JSON.stringify(stats(after)) || JSON.stringify(stats(meta)) !== JSON.stringify(stats(current))) throw new Error(t('文件正在变化，请重新检查 Git 操作。'))
    return { path, identity: digest(JSON.stringify([stableAccessTime ? stats(meta).slice(0, 7) : stats(meta), digest(bytes)])), mode: meta.mode & 0o777, bytes }
  } finally { await file.close() }
}
async function operationMetadata(dir: string) {
  const values = new Map<string, Buffer>(); let total = 0, count = 0
  const collect = async (path: string) => {
    const full = join(dir, path); if (!await exists(full)) return
    const meta = await lstat(full)
    if (meta.isSymbolicLink()) throw new Error(t('Git 操作元数据是软链接，请在原工具中处理。'))
    if (meta.isDirectory()) { for (const name of (await readdir(full)).sort()) await collect(`${path}/${name}`); return }
    if (++count > 100 || !meta.isFile() || meta.size > 1024 * 1024 || (total += meta.size) > 4 * 1024 * 1024) throw new Error(t('Git 操作元数据过大或类型不兼容。'))
    const value = await fileSnapshot(dir, path, 1024 * 1024); values.set(path, value.bytes!)
  }
  for (const name of ['HEAD', 'ORIG_HEAD', 'MERGE_HEAD', 'MERGE_MSG', 'MERGE_MODE', 'MERGE_AUTOSTASH', 'REBASE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'sequencer']) await collect(name)
  return values
}
function indexEntries(bytes: Buffer): IndexEntry[] {
  return utf8(bytes).split('\0').filter(Boolean).map(line => {
    const match = /^(\d{6}) ([a-f0-9]{40}|[a-f0-9]{64}) ([0-3])\t/.exec(line)
    if (!match) throw new Error(t('Git 索引格式不兼容。'))
    return { mode: match[1]!, oid: match[2]!, stage: match[3]!, path: pathName(line.slice(match[0].length)) }
  })
}
function indexSignature(entries: IndexEntry[]) { return digest(JSON.stringify(entries.filter(entry => entry.stage === '0').map(entry => [entry.path, entry.mode, entry.oid]).sort((a, b) => Buffer.compare(Buffer.from(a[0]!), Buffer.from(b[0]!))))) }
async function treeSignature(root: string, oid: string) {
  const entries = utf8(await git(root, ['ls-tree', '-r', '-z', oid])).split('\0').filter(Boolean).map(line => {
    const match = /^(\d{6}) blob ([a-f0-9]{40}|[a-f0-9]{64})\t/.exec(line)
    if (!match) throw new Error(t('提交包含不支持的树对象。'))
    return { path: pathName(line.slice(match[0].length)), mode: match[1]!, oid: match[2]!, stage: '0' }
  })
  return indexSignature(entries)
}
async function snapshot(cwd: string, action: GitOperationAction): Promise<Snapshot> {
  const repo = await gitRepository(cwd)
  if (!repo.isGit || !repo.head) throw new Error(t('Git 操作需要已有提交的工作副本。'))
  if (await realpath(cwd) !== repo.root) throw new Error(t('请从仓库根目录会话继续或中止 Git 操作。'))
  const root = repo.root, dir = await realpath(utf8(await git(root, ['rev-parse', '--absolute-git-dir'])).trimEnd()), indexPath = resolve(root, utf8(await git(root, ['rev-parse', '--git-path', 'index'])).trimEnd())
  if (await exists(indexPath + '.lock')) throw new Error(t('Git 暂存区被锁定，请稍后重新检查。'))
  const state = await gitState(root), metadata = await operationMetadata(dir), get = (key: string) => metadata.has(key) ? utf8(metadata.get(key)!).trim() : ''
  if (state.head !== repo.head) throw new Error(t('HEAD 正在变化，请重新检查。'))
  if ([...metadata.keys()].some(key => key.startsWith('rebase-apply/'))) throw new Error(t('apply 后端变基或 git am 暂不支持控制，请在原 Git 工具中处理。'))
  let kind: GitOperationKind
  if ([...metadata.keys()].some(key => key.startsWith('rebase-merge/'))) kind = 'rebase'
  else if (get('MERGE_HEAD')) kind = 'merge'
  else if (get('CHERRY_PICK_HEAD')) kind = 'cherry-pick'
  else if (get('REVERT_HEAD')) kind = 'revert'
  else if (get('sequencer/todo').startsWith('pick ')) kind = 'cherry-pick'
  else if (get('sequencer/todo').startsWith('revert ')) kind = 'revert'
  else throw new Error(t('没有受支持的进行中 Git 操作，请刷新。'))
  let blocked: string | null = null
  const config = await git(root, ['config', '--list', '-z'])
  if (utf8(config).split('\0').some(entry => /^core\.sparsecheckout\n/i.test(entry) && !/\n(false|no|off|0)$/i.test(entry))) blocked = t('稀疏工作副本请在原 Git 工具中处理。')
  if ([...metadata.keys()].some(key => /(?:^|\/)(?:autostash|update-refs)$/.test(key) || key === 'MERGE_AUTOSTASH')) blocked ??= t('操作带有自动 stash 或批量引用更新，请在原 Git 工具中处理，避免隐式恢复或移动其他分支。')
  if (kind === 'rebase' && get('MERGE_HEAD')) blocked ??= t('带合并步骤的变基请在原 Git 工具中处理。')
  if (/no-commit\s*=\s*true/.test(get('sequencer/opts'))) blocked ??= t('不生成提交的序列操作请在原 Git 工具中处理。')
  let targetOid = repo.head, targetRef = repo.currentRef
  if (kind === 'rebase') {
    targetOid = get('rebase-merge/orig-head'); const name = get('rebase-merge/head-name'); targetRef = name.startsWith('refs/heads/') ? name : null
    if (targetRef && repo.branches.find(branch => branch.ref === targetRef)?.oid !== targetOid) blocked ??= t('变基原分支引用已变化，请在原 Git 工具中核对后处理。')
  } else if (kind === 'merge') targetOid = get('ORIG_HEAD')
  else if (get('sequencer/head')) targetOid = get('sequencer/head')
  if (!oidPattern.test(targetOid)) throw new Error(t('Git 操作缺少可验证的起始提交，请在原工具中处理。'))
  await gitCommitDetail(root, targetOid)
  const ids: string[] = [], pending: string[] = []
  const add = async (value: string, remaining = false) => {
    if (!/^[a-f0-9]{4,64}$/.test(value)) throw new Error(t('Git 操作包含无效提交。'))
    const oid = utf8(await git(root, ['rev-parse', '--verify', `${value}^{commit}`])).trim()
    if (!oidPattern.test(oid)) throw new Error(t('无法解析 Git 操作提交。'))
    if (!ids.includes(oid)) ids.push(oid); if (remaining && !pending.includes(oid)) pending.push(oid)
    if (ids.length > 200) throw new Error(t('Git 操作涉及超过 200 个提交，请在原工具中处理。'))
  }
  if (kind === 'merge') for (const value of get('MERGE_HEAD').split(/\s+/).filter(Boolean)) await add(value, true)
  else {
    const current = get(kind === 'rebase' ? 'REBASE_HEAD' : kind === 'revert' ? 'REVERT_HEAD' : 'CHERRY_PICK_HEAD'); if (current) await add(current, true)
    for (const key of kind === 'rebase' ? ['rebase-merge/done', 'rebase-merge/git-rebase-todo'] : ['sequencer/todo']) for (const line of get(key).split('\n').filter(value => value.trim() && !value.trimStart().startsWith('#'))) {
      const match = /^(pick|revert) ([a-f0-9]{4,64})(?: .*)?$/.exec(line.trim())
      if (!match || match[1] !== (kind === 'revert' ? 'revert' : 'pick')) { blocked ??= t('序列含交互或可执行指令，请在原 Git 工具中继续或中止。'); continue }
      await add(match[2]!, !key.endsWith('/done'))
    }
  }
  const entries = indexEntries(await git(root, ['ls-files', '--stage', '-z'])), flags = utf8(await git(root, ['ls-files', '-v', '-z']))
  if (flags.split('\0').some(line => line && (line[0] === 'S' || line[0] === line[0]!.toLowerCase()))) blocked ??= t('暂存区有 skip-worktree／assume-unchanged 标记，请在原工具中处理。')
  const paths = new Set<string>(state.files.filter(file => !file.untracked).map(file => file.path)), commits: GitOperationPlan['commits'] = []
  const addPaths = (bytes: Buffer) => { for (const path of utf8(bytes).split('\0').filter(Boolean)) paths.add(pathName(path)); if (paths.size > 1000) throw new Error(t('操作涉及超过 1000 个文件，请在原工具中处理。')) }
  addPaths(await git(root, ['diff', '--name-only', '--no-renames', '-z', repo.head, targetOid, '--']))
  for (const oid of ids) {
    const commit = await gitCommitDetail(root, oid)
    if (kind !== 'merge' && commit.parents.length > 1) blocked ??= t('序列包含合并提交，请在原 Git 工具中处理。')
    if (pending.includes(oid)) commits.push({ oid, subject: commit.subject.slice(0, 200) })
    if (kind === 'merge') addPaths(await git(root, ['diff', '--name-only', '--no-renames', '-z', repo.head, oid, '--']))
    else addPaths(await git(root, ['diff-tree', '--root', '--no-commit-id', '--name-only', '--no-renames', '-r', '-z', oid, '--']))
  }
  if (entries.some(entry => entry.mode === '160000')) blocked ??= t('工作副本包含子模块，请在原 Git 工具中处理。')
  for (const oid of [targetOid, ...ids]) {
    const tree = utf8(await git(root, ['ls-tree', '-r', '-z', oid])).split('\0')
    if (tree.some(line => line.startsWith('160000 '))) blocked ??= t('操作版本包含子模块，请在原 Git 工具中处理。')
    for (const line of tree) if (line.startsWith('120000 ') && paths.has(line.slice(line.indexOf('\t') + 1))) blocked ??= t('操作涉及软链接文件，请在原 Git 工具中处理。')
  }
  const conflicts = state.files.filter(file => file.conflict).map(file => file.path)
  if (action === 'continue') {
    if (conflicts.length) blocked ??= t('还有 {0} 个未标记解决的文件。', { 0: conflicts.length })
    else if (state.files.some(file => !file.untracked && file.worktree !== ' ')) blocked ??= t('还有未暂存的工作文件修改，请先保存并暂存，或在原 Git 工具中处理。')
    else if (kind !== 'merge' && !state.files.some(file => file.index !== ' ' && !file.untracked)) blocked ??= t('当前没有可提交的暂存内容；空提交或跳过请在原 Git 工具中处理。')
  }
  const index = await fileSnapshot(dir, relative(dir, indexPath)), sharedPath = utf8(await git(root, ['rev-parse', '--shared-index-path'])).trimEnd()
  // Git itself refreshes a shared index's mtime when reading it to protect it
  // from expiry. Compare its bytes, identity and permissions instead.
  const sharedIndex = sharedPath ? await fileSnapshot(dir, relative(dir, resolve(root, sharedPath)), MAX_FILE, true) : null
  const files: FileSnapshot[] = [], untracked: FileSnapshot[] = []; let total = (index.bytes?.length ?? 0) + (sharedIndex?.bytes?.length ?? 0)
  const tracked = new Set(entries.map(entry => entry.path))
  for (const path of [...paths].sort()) {
    if (entries.some(entry => entry.path === path && !/^100(?:644|755)$/.test(entry.mode))) blocked ??= t('操作涉及特殊文件模式，请在原 Git 工具中处理。')
    const file = await fileSnapshot(root, path); total += file.bytes?.length ?? 0
    if (file.bytes && !tracked.has(path)) blocked ??= t('操作路径被未跟踪或忽略文件占用，请先在原工具中处理：{0}', { 0: path })
    files.push(file)
  }
  for (const file of state.files.filter(file => file.untracked)) { const value = await fileSnapshot(root, file.path); total += value.bytes?.length ?? 0; untracked.push(value) }
  if (total > MAX_TOTAL) throw new Error(t('Git 操作的文件快照超过 128 MB，请在原工具中处理。'))
  const preview = [...paths].sort().map(path => { const file = state.files.find(file => file.path === path); return { path, index: file?.index ?? ' ', worktree: file?.worktree ?? ' ', conflict: file?.conflict ?? false } })
  const fullMessage = get(kind === 'merge' ? 'MERGE_MSG' : kind === 'rebase' ? 'rebase-merge/message' : 'MERGE_MSG')
  if (action === 'continue' && fullMessage.length > 10000) blocked ??= t('提交说明超过 10000 字符，请在原 Git 工具中处理。')
  const message = fullMessage.slice(0, 10000)
  const metaHash = [...metadata].map(([path, bytes]) => [path, digest(bytes)])
  const revision = digest(JSON.stringify([repo.revision, state.revision, index.identity, sharedIndex?.identity ?? '', metaHash, digest(config), files.map(file => [file.path, file.identity]), untracked.map(file => [file.path, file.identity]), ids, blocked]))
  if ((await gitRepository(root)).revision !== repo.revision || (await gitState(root)).revision !== state.revision || JSON.stringify([...await operationMetadata(dir)].map(([path, bytes]) => [path, digest(bytes)])) !== JSON.stringify(metaHash)) throw new Error(t('检查期间仓库或 Git 操作发生变化，请重新检查。'))
  return { root, dir, indexPath, index: index.bytes!, sharedIndex, revision, workspaceRevision: state.revision, kind, fromOid: repo.head, fromRef: repo.currentRef, targetOid, targetRef, metadata, files, untracked, entries, commits, message, blocked, preview, conflicts, indexSignature: indexSignature(entries) }
}
export async function prepareOperation(cwd: string, action: GitOperationAction, revision: string): Promise<OperationPlan> {
  const value = await snapshot(cwd, action)
  if (value.workspaceRevision !== revision) throw new Error(t('工作目录、暂存区或 HEAD 已变化，请刷新后重新检查。'))
  return { id: randomUUID(), expiresAt: Date.now() + 5 * 60000, action, kind: value.kind, label: labels[value.kind], root: value.root, fromOid: value.fromOid, fromRef: value.fromRef, targetOid: value.targetOid, targetRef: value.targetRef, files: value.preview, conflicts: value.conflicts, commits: value.commits, message: value.message, blocked: value.blocked, snapshotRevision: value.revision, indexSignature: value.indexSignature }
}
async function durable(path: string, bytes: Buffer) { const file = await open(path, 'wx', 0o600); try { await file.writeFile(bytes); await file.sync() } finally { await file.close() } }
async function recovery(snapshot: Snapshot, plan: OperationPlan, base: string) {
  await mkdir(base, { recursive: true, mode: 0o700 }); if ((await lstat(base)).isSymbolicLink()) throw new Error(t('恢复副本目录是软链接，操作未执行。'))
  const path = join(base, plan.id); await mkdir(path, { mode: 0o700 })
  try {
    await durable(join(path, 'index'), snapshot.index)
    if (snapshot.sharedIndex?.bytes) await durable(join(path, 'shared-index'), snapshot.sharedIndex.bytes)
    const files: { path: string; mode: number | null; content: string | null }[] = [], metadata: { path: string; content: string }[] = []; let size = snapshot.index.length + (snapshot.sharedIndex?.bytes?.length ?? 0)
    const savedFiles = [...snapshot.files, ...snapshot.untracked]
    for (let at = 0; at < savedFiles.length; at++) {
      const file = savedFiles[at]!, content = file.bytes ? `file-${at}` : null
      if (content) { await durable(join(path, content), file.bytes!); size += file.bytes!.length }
      files.push({ path: file.path, mode: file.mode, content })
    }
    for (const [name, bytes] of snapshot.metadata) { const content = `metadata-${metadata.length}`; await durable(join(path, content), bytes); metadata.push({ path: name, content }); size += bytes.length }
    const oids = new Set(snapshot.entries.filter(entry => snapshot.files.some(file => file.path === entry.path)).map(entry => entry.oid)), blobs: string[] = []
    for (const oid of oids) {
      const length = Number(utf8(await git(snapshot.root, ['cat-file', '-s', oid])).trim())
      if (!Number.isSafeInteger(length) || length > MAX_FILE || size + length > MAX_TOTAL) throw new Error(t('暂存内容超过恢复副本上限，Git 操作未执行。'))
      const bytes = await git(snapshot.root, ['cat-file', 'blob', oid]); await durable(join(path, `blob-${oid}`), bytes); blobs.push(oid); size += bytes.length
    }
    const manifest = { version: 1, state: 'prepared', date: new Date().toISOString(), root: snapshot.root, gitDir: snapshot.dir, action: plan.action, kind: plan.kind, fromOid: plan.fromOid, fromRef: plan.fromRef, targetOid: plan.targetOid, targetRef: plan.targetRef, files, metadata, blobs, sharedIndex: snapshot.sharedIndex ? { path: snapshot.sharedIndex.path, content: 'shared-index' } : null }
    await durable(join(path, 'manifest.json'), Buffer.from(JSON.stringify(manifest, null, 2))); return path
  } catch (error) { await rm(path, { recursive: true, force: true }); throw error }
}
export async function applyOperation(cwd: string, plan: OperationPlan, recoveryBase: string): Promise<GitOperationResult> {
  if (plan.expiresAt < Date.now()) throw new Error(t('Git 操作检查已过期，请重新检查。'))
  if (plan.blocked) throw new Error(plan.blocked)
  const dir = await realpath(utf8(await git(cwd, ['rev-parse', '--absolute-git-dir'])).trimEnd()), lockPath = join(dir, 'kona-operation.lock')
  let lock
  try { lock = await open(lockPath, 'wx', 0o600) } catch { throw new Error(t('已有 Kona Git 操作或遗留操作锁，请先核对仓库。')) }
  let recoveryPath = '', started = false
  try {
    await lock.writeFile(JSON.stringify({ id: plan.id, pid: process.pid })); await lock.sync()
    const current = await snapshot(cwd, plan.action)
    if (current.revision !== plan.snapshotRevision || current.root !== plan.root || current.kind !== plan.kind) throw new Error(t('文件、暂存区、HEAD、引用或 Git 操作元数据已变化，请重新检查。'))
    if (current.blocked) throw new Error(current.blocked)
    recoveryPath = await recovery(current, plan, recoveryBase)
    if ((await snapshot(cwd, plan.action)).revision !== plan.snapshotRevision) throw new Error(t('保存恢复副本期间仓库已变化，Git 操作未执行，请重新检查。'))
    started = true; let error = ''
    // Native Git owns its real index, HEAD, ref and sequencer locks. Never run
    // a full operation with an alternate index or reset/force fallback.
    try { await command(plan.root, ['--no-replace-objects', '-c', 'core.fsmonitor=false', '-c', 'submodule.recurse=false', plan.kind, `--${plan.action}`], undefined, 60000, undefined, true) }
    catch (value) { error = value instanceof Error ? value.message : t('Git 命令未正常结束。') }
    let status: GitOperationResult['status'] = 'uncertain', head: string | null = null, branch = '', operation: string | null = null, conflicts: string[] = [], message = ''
    try {
      const after = await gitState(plan.root), repo = await gitRepository(plan.root)
      head = after.head; branch = after.branch; operation = after.operation; conflicts = after.files.filter(file => file.conflict).map(file => file.path)
      for (const file of current.untracked) if ((await fileSnapshot(plan.root, file.path)).identity !== file.identity) throw new Error(t('原未跟踪文件发生变化，请核对恢复副本和外部工具。'))
      if (plan.action === 'abort') {
        if (!operation && head === plan.targetOid && repo.currentRef === plan.targetRef) { status = 'completed'; message = t('已中止{0}并核对回到原始提交。', { 0: plan.label }) }
        else { status = error && head === plan.fromOid && repo.currentRef === plan.fromRef ? 'failed' : 'uncertain'; message = t('尚未确认中止完成，请核对当前 Git 状态；恢复副本已保留。') }
      } else {
        let verified = false
        if (head && head !== plan.fromOid) {
          const ids = utf8(await git(plan.root, ['rev-list', '--first-parent', '--reverse', `${plan.fromOid}..${head}`, '--'])).trim().split('\n').filter(Boolean)
          if (ids.length) {
            const first = await gitCommitDetail(plan.root, ids[0]!), parents = plan.kind === 'merge' ? [plan.fromOid, ...plan.commits.map(commit => commit.oid)] : [plan.fromOid]
            if (JSON.stringify(first.parents) === JSON.stringify(parents)) verified = await treeSignature(plan.root, first.oid) === plan.indexSignature
          }
        }
        const expectedRef = plan.kind === 'rebase' ? operation ? null : plan.targetRef : plan.fromRef
        if (repo.currentRef !== expectedRef) verified = false
        if (verified && !operation && !conflicts.length) { status = 'completed'; message = t('已继续并完成{0}，已核对首个新提交的暂存内容。', { 0: plan.label }) }
        else if (verified && conflicts.length) { status = 'conflicts'; message = t('已生成提交并进入下一处冲突，还有 {0} 个文件需要解决。', { 0: conflicts.length }) }
        else if (verified && operation) { status = 'stopped'; message = t('已生成提交，Git 操作仍在进行，请根据新状态重新检查。') }
        else if (head === plan.fromOid && operation && error) { status = 'failed'; message = t('Git 未继续生成已确认的提交，请处理错误后重新检查。') }
        else { status = 'uncertain'; message = t('Git 状态已变化，但未确认结果与审阅内容一致；请核对当前状态与恢复副本。') }
      }
      if (status === 'completed' && after.files.length) message += t(' 工作目录仍有改动，请检查当前文件。')
      if (error) message += t(' Git 返回：{0}', { 0: error.slice(0, 2500) })
    } catch (value) { message = t('Git 已执行，但结果核对失败。请检查仓库与恢复副本，不要重复执行。{0}', { 0: value instanceof Error ? ' ' + value.message : '' }) }
    const result: GitOperationResult = { action: plan.action, kind: plan.kind, root: plan.root, status, head, branch, operation, conflicts, message, recoveryPath }
    try { await durable(join(recoveryPath, 'result.json'), Buffer.from(JSON.stringify(result, null, 2))) }
    catch { result.message += t(' 结果记录未写入，但操作前恢复副本已保留。') }
    return result
  } finally {
    if (!started && recoveryPath) await rm(recoveryPath, { recursive: true, force: true })
    await lock.close()
    try { if (JSON.parse(await readFile(lockPath, 'utf8')).id === plan.id) await unlink(lockPath) } catch {}
  }
}
