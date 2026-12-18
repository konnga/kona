import { t } from '../shared/i18n'
import { createHash } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { git as command } from './git-command'
import { gitLineTotals, parseGitNumstat } from './git-statistics'
import type { GitBranch, GitCommit, GitComparison, GitHistoryFile, GitHistoryPatch, GitLogInput, GitLogPage, GitRepository, GitTag } from '../shared/git-history'

// Reading a commit ID must mean that exact object, independent of replace refs.
const git = (root: string, args: string[], input?: Buffer) => command(root, ['--no-replace-objects', ...args], undefined, 15000, input)
const oidPattern = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/
function oid(value: string) { if (!oidPattern.test(value)) throw new Error(t('提交 ID 无效，请从历史列表重新选择。')); return value }
function utf8(bytes: Buffer): string { const text = bytes.toString('utf8'); if (!Buffer.from(text).equals(bytes)) throw new Error(t('Git 包含非 UTF-8 名称，当前历史视图无法读取。')); return text }
function filePath(path: string, optional = false) {
  if (optional && !path) return
  if (!path || path.length > 4096 || path.includes('\0') || isAbsolute(path) || path.split('/').some(value => !value || value === '.' || value === '..' || value.toLowerCase() === '.git')) throw new Error(t('历史文件路径无效。'))
}
async function root(cwd: string) { return realpath((await git(cwd, ['rev-parse', '--show-toplevel'])).toString().replace(/\n$/, '')) }
async function localHistory(directory: string) {
  // Apple Git 2.39 lacks --no-lazy-fetch. Fail before object access in partial
  // clones rather than allow cat-file/diff to silently contact a promisor remote.
  const [config, graftBytes] = await Promise.all([
    git(directory, ['config', '--list', '-z']),
    git(directory, ['rev-parse', '--git-path', 'info/grafts']),
  ])
  for (const entry of config.toString().split('\0')) {
    const split = entry.indexOf('\n'), key = entry.slice(0, split < 0 ? undefined : split).toLowerCase(), value = split < 0 ? '' : entry.slice(split + 1)
    if (key === 'extensions.partialclone' || (/^remote\..*\.promisor$/.test(key) && !/^(false|no|off|0)$/i.test(value))) throw new Error(t('此仓库使用 partial clone，历史查看暂不启用，以免 Git 自动联网获取对象。请在原 Git 工具中查看或使用完整本地克隆。'))
  }
  const graftPath = graftBytes.toString().replace(/\n$/, '')
  try { if ((await stat(resolve(directory, graftPath))).size > 0) throw new Error(t('此仓库使用旧式 grafts 历史改写，当前历史视图暂不支持。')) }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
}
async function head(cwd: string) {
  const [tip, ref] = await Promise.all([
    git(cwd, ['rev-parse', '--verify', '-q', 'HEAD^{commit}']).then(bytes => oid(bytes.toString().trim())).catch(() => null),
    git(cwd, ['symbolic-ref', '-q', 'HEAD']).then(bytes => utf8(bytes).trimEnd()).catch(() => null),
  ])
  return { head: tip, currentRef: ref }
}
export async function gitRepository(cwd: string): Promise<GitRepository> {
  let directory: string
  try { directory = await root(cwd) } catch { return { isGit: false, root: cwd, head: null, currentRef: null, revision: '', branches: [], tags: [], shallow: false } }
  const [, before, refs, tagRefs, trees, shallowPath] = await Promise.all([
    localHistory(directory),
    head(directory),
    git(directory, ['for-each-ref', '--count=2001', '--sort=refname', '--format=%(refname)%00%(objectname)%00%(upstream)%00%(symref)', 'refs/heads/', 'refs/remotes/']),
    git(directory, ['for-each-ref', '--count=500', '--sort=-creatordate', '--format=%(refname)%00%(objecttype)%00%(objectname)%00%(*objecttype)%00%(*objectname)%00%(creatordate:unix)%00%(contents:subject)', 'refs/tags/']),
    git(directory, ['worktree', 'list', '--porcelain', '-z']),
    git(directory, ['rev-parse', '--git-path', 'shallow']),
  ])
  let shallow = Buffer.alloc(0)
  try {
    const path = resolve(directory, shallowPath.toString().replace(/\n$/, '')), info = await stat(path)
    if (info.size > 1024 * 1024) throw new Error(t('浅克隆边界过大，请在原 Git 工具中查看。'))
    shallow = await readFile(path)
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
  const occupied = new Map<string, string[]>(); let path = ''
  for (const value of utf8(trees).split('\0')) {
    if (value.startsWith('worktree ')) path = value.slice(9)
    if (value.startsWith('branch ')) { const ref = value.slice(7), paths = occupied.get(ref) ?? []; paths.push(path); occupied.set(ref, paths) }
  }
  const lines = utf8(refs).split('\n').filter(Boolean)
  if (lines.length > 2000) throw new Error(t('分支超过 2000 个，请在原 Git 工具中筛选。'))
  const branches: GitBranch[] = []
  for (const line of lines) {
    const fields = line.split('\0'); if (fields.length !== 4) throw new Error(t('Git 分支输出无法解析。'))
    const [ref, tip, upstream, symbolic] = fields as [string,string,string,string]
    if (symbolic) continue // origin/HEAD is an alias rather than another branch.
    const remote = ref.startsWith('refs/remotes/')
    if (!remote && !ref.startsWith('refs/heads/')) throw new Error(t('Git 返回了未知分支类型。'))
    branches.push({ ref, name: ref.slice(remote ? 13 : 11), remote, oid: oid(tip), upstream: upstream || null, upstreamOid: null, worktrees: occupied.get(ref) ?? [] })
  }
  const byRef = new Map(branches.map(branch => [branch.ref, branch.oid]))
  for (const branch of branches) branch.upstreamOid = branch.upstream ? byRef.get(branch.upstream) ?? null : null
  const tags: GitTag[] = []
  for (const line of utf8(tagRefs).split('\n').filter(Boolean)) {
    const fields = line.split('\0')
    if (fields.length < 7) throw new Error(t('Git 标签输出无法解析。'))
    const [ref, objectType, objectOid, peeledType, peeledOid, rawDate] = fields as [string, string, string, string, string, string]
    const subject = fields.slice(6).join('\0').trim()
    if (!ref.startsWith('refs/tags/')) continue
    const annotated = objectType === 'tag'
    const commitOid = annotated ? (peeledType === 'commit' ? peeledOid : '') : (objectType === 'commit' ? objectOid : '')
    if (!commitOid) continue
    const parsedDate = rawDate ? Number(rawDate) * 1000 : Number.NaN
    tags.push({
      ref,
      name: ref.slice(10),
      oid: oid(commitOid),
      annotated,
      taggedAt: Number.isFinite(parsedDate) ? parsedDate : null,
      message: annotated ? subject : '',
    })
  }
  const after = await head(directory)
  if (before.head !== after.head || before.currentRef !== after.currentRef) throw new Error(t('HEAD 正在变化，请刷新分支与历史。'))
  const revision = createHash('sha256').update(JSON.stringify([directory, before])).update(refs).update(tagRefs).update(trees).update(shallow).digest('hex')
  return { isGit: true, root: directory, ...before, revision, branches, tags, shallow: !!shallow.length }
}

// cat-file length framing keeps arbitrary commit messages out of record separators.
async function commits(directory: string, ids: string[], verifiedLocal = false): Promise<GitCommit[]> {
  if (!ids.length) return []
  if (!verifiedLocal) await localHistory(directory)
  for (const value of ids) oid(value)
  const bytes = await git(directory, ['cat-file', '--batch'], Buffer.from(ids.join('\n') + '\n'))
  let offset = 0
  return ids.map(id => {
    const newline = bytes.indexOf(10, offset)
    if (newline < 0) throw new Error(t('Git 提交内容不完整。'))
    const header = bytes.subarray(offset, newline).toString(), match = /^([a-f0-9]+) commit (\d+)$/.exec(header)
    if (!match || match[1] !== id) throw new Error(t('提交对象不存在或不是 commit；浅克隆可能缺少更早对象。'))
    const size = Number(match[2]), start = newline + 1, end = start + size
    if (!Number.isSafeInteger(size) || size > 1024 * 1024 || end >= bytes.length || bytes[end] !== 10) throw new Error(t('提交说明超过 1 MB 或内容不完整，请在原工具中查看。'))
    const raw = bytes.subarray(start, end); offset = end + 1
    const split = raw.indexOf('\n\n'); if (split < 0) throw new Error(t('提交对象格式无效。'))
    const rawHeaders = raw.subarray(0, split).toString('utf8'), encoding = /^encoding (.+)$/m.exec(rawHeaders)?.[1] ?? 'utf-8'
    let text: string
    try { text = new TextDecoder(encoding, { fatal: true }).decode(raw) } catch { throw new Error(t('此提交的文本编码无法显示，请在原 Git 工具中查看。')) }
    const delimiter = text.indexOf('\n\n'), headers = text.slice(0, delimiter), message = text.slice(delimiter + 2)
    const parents = [...headers.matchAll(/^parent ([a-f0-9]+)$/gm)].map(match => oid(match[1]!))
    const author = /^author (.*) <(.*)> (-?\d+) ([+-]\d{4})$/m.exec(headers)
    if (!author) throw new Error(t('提交作者格式无法解析。'))
    const authoredAt = Number(author[3]) * 1000
    if (!Number.isFinite(authoredAt) || Math.abs(authoredAt) > 8640000000000000) throw new Error(t('提交时间超出显示范围。'))
    const lines = message.replace(/\n+$/, '').split('\n'), subject = lines.shift() ?? ''
    return { oid: id, parents, author: author[1]!, email: author[2]!, authoredAt, subject, body: lines.join('\n').replace(/^\n+/, '') }
  })
}
function changed(repository: GitRepository, revision: string) { if (!repository.isGit || repository.revision !== revision) throw new Error(t('分支、HEAD 或历史边界已变化，请刷新后继续。')) }
export async function gitLog(cwd: string, input: GitLogInput): Promise<GitLogPage> {
  const all = input.ref === 'ALL'
  if (!all) {
    if (!input.tip) throw new Error(t('提交 ID 无效，请从历史列表重新选择。'))
    oid(input.tip)
  } else if (input.tip) {
    oid(input.tip)
  }
  filePath(input.path, true)
  if (!Number.isInteger(input.offset) || input.offset < 0 || input.offset > 9950 || input.search.length > 200 || /[\0\r\n]/.test(input.search)) throw new Error(t('历史查询参数无效。'))
  const repository = await gitRepository(cwd); changed(repository, input.revision)
  const branch = all ? undefined : repository.branches.find(branch => branch.ref === input.ref)
  const tag = all || branch ? undefined : repository.tags.find(tag => tag.ref === input.ref)
  if (all) {
    if ((input.tip ?? null) !== repository.head) throw new Error(t('所选分支已变化，请刷新后重新选择。'))
    if (!repository.head && !repository.branches.length) {
      changed(await gitRepository(cwd), input.revision)
      return { commits: [], tip: null, nextOffset: null, capped: false, tracking: null }
    }
  } else if ((input.ref === 'HEAD' ? repository.head : branch?.oid ?? tag?.oid) !== input.tip) {
    throw new Error(t('所选分支或标签已变化，请刷新后重新选择。'))
  }
  const refs = all
    ? [...(repository.head ? ['HEAD'] : []), '--branches', '--remotes']
    : [input.tip!]
  const args = ['log', '--topo-order', '--no-decorate', '--no-show-signature', '--no-renames', '--format=%H', '--max-count=51', `--skip=${input.offset}`, ...(input.search ? ['--fixed-strings', '--regexp-ignore-case', `--grep=${input.search}`] : []), ...refs, '--', ...(input.path ? [input.path] : [])]
  const ids = (await git(repository.root, args)).toString().trim().split('\n').filter(Boolean).map(oid)
  const trackingPromise: Promise<GitLogPage['tracking']> = !all && input.offset === 0 && branch?.upstream && branch.upstreamOid && input.tip
    ? git(repository.root, ['rev-list', '--left-right', '--count', `${input.tip}...${branch.upstreamOid}`, '--']).then(bytes => {
        const counts = bytes.toString().trim().split(/\s+/).map(Number)
        if (counts.length !== 2 || !counts.every(Number.isSafeInteger)) throw new Error(t('上游比较无法解析。'))
        return { upstream: branch.upstream!, ahead: counts[0]!, behind: counts[1]! }
      })
    : Promise.resolve(null)
  const [values, tracking] = await Promise.all([
    commits(repository.root, ids.slice(0, 50), true),
    trackingPromise,
  ])
  changed(await gitRepository(cwd), input.revision)
  const more = ids.length > 50, capped = more && input.offset + 50 >= 10000
  return { commits: values, tip: all ? repository.head : input.tip, nextOffset: more && !capped ? input.offset + 50 : null, capped, tracking }
}
export async function gitCommitDetail(cwd: string, id: string): Promise<GitCommit> { return (await commits(await root(cwd), [oid(id)]))[0]! }
export async function readGitCommits(cwd: string, ids: string[]): Promise<GitCommit[]> {
  if (ids.length > 50) throw new Error(t('一次最多读取 50 个提交。'))
  return commits(await root(cwd), ids.map(oid))
}
const comparisonOptions = ['--no-ext-diff', '--no-textconv', '--no-renames', '--no-relative', '--no-color']
const diffOptions = [...comparisonOptions, '--src-prefix=a/', '--dst-prefix=b/', '--line-prefix=', '--unified=3', '--inter-hunk-context=0', '--no-indent-heuristic', '--diff-algorithm=myers', '--output-indicator-new=+', '--output-indicator-old=-', '--output-indicator-context= ']
async function comparison(directory: string, from: string | null, to: string, includeTotals = false): Promise<GitComparison> {
  const values = await commits(directory, from ? [oid(from), oid(to)] : [oid(to)])
  if (from === null && values[0]!.parents.length) throw new Error(t('仅根提交可以与空版本比较，请选择明确的父提交。'))
  const args = ['diff-tree', '--no-commit-id', '-r', ...comparisonOptions]
  const bounds = [...(from ? [from, to] : ['--root', to]), '--']
  const bytes = await git(directory, [...args, '--name-status', '-z', ...bounds])
  const fields = utf8(bytes).split('\0'); if (fields.pop() !== '' || fields.length % 2) throw new Error(t('版本差异列表无法解析。'))
  const files: GitComparison['files'] = []
  for (let index = 0; index < fields.length; index += 2) {
    const status = fields[index]!, path = fields[index + 1]!; filePath(path)
    if (!/^[AMDTUXB]$/.test(status)) throw new Error(t('未知文件差异类型。'))
    files.push({ path, status })
  }
  if (files.length > 2000) throw new Error(t('版本差异超过 2000 个文件，请在原 Git 工具中筛选。'))
  const totals = includeTotals
    ? await git(directory, [...args, '--numstat', '-z', ...bounds]).then(output => gitLineTotals(parseGitNumstat(utf8(output)).values())).catch(() => undefined)
    : undefined
  return { from, to, files, ...(totals ? { totals } : {}) }
}
export async function gitComparison(cwd: string, from: string | null, to: string, includeTotals = false) { return comparison(await root(cwd), from, to, includeTotals) }
export async function gitBranchComparison(cwd: string, base: string, tip: string): Promise<GitComparison> {
  const directory = await root(cwd)
  if (base === tip) return comparison(directory, oid(base), oid(tip), true)
  const ancestor = await git(directory, ['--no-replace-objects', 'merge-base', oid(base), oid(tip)])
  return comparison(directory, oid(utf8(ancestor).trim()), oid(tip), true)
}
export async function gitHistoryPatch(cwd: string, from: string | null, to: string, path: string): Promise<GitHistoryPatch> {
  filePath(path)
  const directory = await root(cwd), value = await comparison(directory, from, to)
  if (!value.files.some(file => file.path === path)) throw new Error(t('该文件不在所选版本差异中。'))
  const bytes = await git(directory, ['-c', 'diff.suppressBlankEmpty=false', 'diff-tree', '--no-commit-id', '-r', '-p', ...diffOptions, ...(from ? [from, to] : ['--root', to]), '--', path])
  const patch = bytes.toString('utf8')
  if (!Buffer.from(patch).equals(bytes)) return { from, to, path, patch: t('此差异包含非 UTF-8 内容，请在原工具中查看。'), truncated: false }
  return { from, to, path, patch: patch.slice(0, 200000), truncated: patch.length > 200000 }
}
export async function gitHistoryFile(cwd: string, commitOid: string, path: string): Promise<GitHistoryFile> {
  oid(commitOid); filePath(path)
  const directory = await root(cwd)
  await localHistory(directory)
  const spec = `${commitOid}:${path}`
  const size = Number((await git(directory, ['cat-file', '-s', spec])).toString().trim())
  if (!Number.isSafeInteger(size) || size < 0) throw new Error(t('历史文件大小无法解析。'))
  if (size > 2 * 1024 * 1024) return { oid: commitOid, path, text: '', binary: false, truncated: true }
  const bytes = await git(directory, ['cat-file', 'blob', spec])
  if (bytes.includes(0)) return { oid: commitOid, path, text: '', binary: true, truncated: false }
  const text = bytes.toString('utf8')
  if (!Buffer.from(text).equals(bytes)) return { oid: commitOid, path, text: '', binary: true, truncated: false }
  return { oid: commitOid, path, text, binary: false, truncated: false }
}
