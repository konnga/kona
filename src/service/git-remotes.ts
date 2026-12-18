import { t } from '../shared/i18n'
import { createHash } from 'node:crypto'
import type { GitRepository } from '../shared/git-history'
import type { GitOutgoingInput, GitOutgoingPage, GitRemote, GitRemoteAddress, GitRemoteState, GitRemoteTarget } from '../shared/git-remotes'
import { git as command } from './git-command'
import { gitRepository, readGitCommits } from './git-history'

const oidPattern = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/
const git = (cwd: string, args: string[]) => command(cwd, ['--no-replace-objects', ...args])
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const stale = () => new Error(t('分支、目标缓存或远程配置已变化，请刷新后重新检查。'))
function utf8(bytes: Buffer) { const text = bytes.toString('utf8'); if (!Buffer.from(text).equals(bytes)) throw new Error(t('本机 Git 配置或引用不是 UTF-8，无法安全显示。')); return text }
async function safeGit(cwd: string, args: string[]) {
  // Native errors for malformed URL/refspec configuration can contain secrets.
  try { return await git(cwd, args) } catch { throw new Error(t('无法读取本机 Git 配置，请在原 Git 工具中检查。')) }
}
async function repository(cwd: string): Promise<GitRepository> {
  try { return await gitRepository(cwd) }
  catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (message.startsWith('此仓库使用 partial clone，')) throw new Error(t('partial clone 暂不支持本机远程检查，避免按需读取对象时隐式联网。'))
    if (message.startsWith('此仓库使用旧式 grafts')) throw new Error(t('grafts 历史改写暂不支持本机远程检查。'))
    throw new Error(t('无法读取本机分支与历史，请检查仓库配置或使用原 Git 工具。'))
  }
}
function configuration(bytes: Buffer) {
  if (bytes.length > 2 * 1024 * 1024) throw new Error(t('Git 配置超过 2 MB，请在原工具中检查。'))
  const values = new Map<string, string[]>(), names = new Set<string>()
  for (const entry of utf8(bytes).split('\0').filter(Boolean)) {
    const split = entry.indexOf('\n'), key = split < 0 ? entry : entry.slice(0, split), value = split < 0 ? '' : entry.slice(split + 1)
    const list = values.get(key) ?? []; list.push(value); values.set(key, list)
    const match = /^remote\.(.+)\.[^.]+$/.exec(key); if (match) names.add(match[1]!)
  }
  return { values, names }
}
function address(value: string): GitRemoteAddress {
  const hidden = (label = t('自定义传输地址（已隐藏）')) => ({ label, redacted: true })
  if (!value.trim() || value.length > 2048 || /[\x00-\x1f\x7f]/.test(value)) return hidden(t('地址为空、过长或包含控制字符（已隐藏）'))
  if (/^[a-z][a-z0-9+.-]*::/i.test(value)) return hidden()
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    try {
      const url = new URL(value)
      if (!['http:', 'https:', 'ssh:', 'git:', 'file:'].includes(url.protocol)) return hidden()
      return { label: `${url.protocol}//${url.host}${url.pathname}`, redacted: !!(url.username || url.password || url.search || url.hash) }
    } catch { return hidden(t('无法解析的地址（已隐藏）')) }
  }
  if (!/^[a-z]:[\\/]/i.test(value)) {
    const scp = /^(?:([^/@:\s]+)@)?(\[[^\]]+\]|[^/@:\s]+):(.+)$/.exec(value)
    if (scp) { const path = scp[3]!.split(/[?#]/, 1)[0]!; return { label: `${scp[2]}:${path}`, redacted: !!scp[1] || path !== scp[3] } }
    if (value.includes(':')) return hidden()
  }
  const path = value.split(/[?#]/, 1)[0]!
  return { label: path, redacted: path !== value }
}
async function urls(root: string, name: string, push: boolean, configured: string[]) {
  if (!configured.length) return { values: [] as string[], addresses: [] as GitRemoteAddress[], problem: push ? t('尚未配置推送地址。') : t('尚未配置获取地址。') }
  try {
    const bytes = await safeGit(root, ['remote', 'get-url', ...(push ? ['--push'] : []), '--all', '--', name]), text = utf8(bytes)
    if (!text.endsWith('\n')) throw new Error('format')
    const values = text.slice(0, -1).split('\n')
    if (values.length !== configured.length || values.some(value => !value.trim())) throw new Error('format')
    return { values, addresses: values.map(address), problem: null }
  } catch { return { values: [] as string[], addresses: [] as GitRemoteAddress[], problem: t('地址配置无法安全读取，请在原 Git 工具中检查。') } }
}
interface Snapshot { view: GitRemoteState; config: Map<string, string[]>; pushUrls: Map<string, string[]> }
export async function remoteSnapshot(cwd: string): Promise<Snapshot> {
  const repo = await repository(cwd)
  if (!repo.isGit) return { view: { ...repo, remotes: [] }, config: new Map(), pushUrls: new Map() }
  const bytes = await safeGit(repo.root, ['config', '--list', '-z']), parsed = configuration(bytes)
  const names = utf8(await safeGit(repo.root, ['remote'])).replace(/\n$/, '').split('\n').filter(Boolean)
  if (names.length > 64) throw new Error(t('远程超过 64 个，请在原 Git 工具中筛选。'))
  if (names.length !== parsed.names.size || names.some(name => !parsed.names.has(name) || name.length > 240 || /[\x00-\x20\x7f]/.test(name))) throw new Error(t('远程名称或配置格式不兼容，请在原工具中检查。'))
  const remotes: GitRemote[] = [], identities: unknown[] = [], pushUrls = new Map<string, string[]>()
  for (const name of names) {
    await safeGit(repo.root, ['check-ref-format', `refs/remotes/${name}/__kona__`])
    const rawFetch = parsed.values.get(`remote.${name}.url`) ?? [], rawPush = parsed.values.get(`remote.${name}.pushurl`) ?? rawFetch
    if (rawFetch.length > 16 || rawPush.length > 16) throw new Error(t('单个远程的地址超过 16 个，请在原 Git 工具中检查。'))
    const fetch = await urls(repo.root, name, false, rawFetch), push = await urls(repo.root, name, true, rawPush)
    remotes.push({ name, fetch: fetch.addresses, push: push.addresses, sameAddresses: JSON.stringify(fetch.values) === JSON.stringify(push.values), fetchProblem: fetch.problem, pushProblem: push.problem })
    identities.push([name, fetch.values, push.values, fetch.problem, push.problem])
    pushUrls.set(name, push.values)
  }
  const latest = await repository(repo.root), config = await safeGit(repo.root, ['config', '--list', '-z'])
  if (latest.revision !== repo.revision || !config.equals(bytes)) throw stale()
  return { view: { ...repo, remotes, revision: digest(JSON.stringify([repo.revision, digest(bytes), identities])) }, config: parsed.values, pushUrls }
}
const snapshot = remoteSnapshot
export async function gitRemotes(cwd: string): Promise<GitRemoteState> { return (await snapshot(cwd)).view }
function capture(pattern: string, value: string): string | null {
  const parts = pattern.split('*'); if (parts.length > 2) return null
  if (parts.length === 1) return pattern === value ? '' : null
  const [start, end] = parts as [string, string]
  return value.startsWith(start) && value.endsWith(end) && value.length >= start.length + end.length ? value.slice(start.length, value.length - end.length) : null
}
async function tracking(root: string, specs: string[], remoteRef: string): Promise<{ ref: string | null; problem: string | null }> {
  if (specs.length > 128) return { ref: null, problem: t('获取规则超过 128 条，请在原 Git 工具中检查目标映射。') }
  if (specs.some(spec => spec.startsWith('^') && capture(spec.slice(1), remoteRef) !== null)) return { ref: null, problem: t('获取规则排除了目标分支，不能用本机引用推断待推送范围。') }
  const matches = new Set<string>()
  for (const original of specs.filter(spec => !spec.startsWith('^'))) {
    const spec = original.replace(/^\+/, ''), [source, dest, extra] = spec.split(':')
    if (!source || !dest || extra !== undefined) continue
    const part = capture(source, remoteRef); if (part === null) continue
    if (source.split('*').length !== dest.split('*').length || dest.split('*').length > 2) return { ref: null, problem: t('获取规则不兼容，无法确定目标的本机缓存。') }
    const ref = dest.replace('*', part)
    if (!ref.startsWith('refs/remotes/')) return { ref: null, problem: t('获取规则没有映射到普通远程跟踪引用，暂不计算待推送范围。') }
    try { await safeGit(root, ['check-ref-format', ref]) } catch { return { ref: null, problem: t('获取规则包含不兼容的目标引用。') } }
    matches.add(ref)
  }
  if (matches.size !== 1) return { ref: null, problem: matches.size ? t('获取规则将目标映射到多个缓存引用，无法确定单一范围。') : t('没有获取规则映射目标分支，无法判断本机缓存。') }
  return { ref: [...matches][0]!, problem: null }
}
async function target(value: Snapshot, input: GitOutgoingInput): Promise<Pick<GitOutgoingPage, 'mode' | 'pushRemote' | 'upstream' | 'upstreamProblem' | 'target' | 'reason'>> {
  const { view, config } = value, branch = view.branches.find(branch => branch.ref === input.ref && !branch.remote)!
  const last = (key: string) => config.get(key)?.at(-1), configured = last('push.default') ?? 'simple'
  const mode: GitOutgoingPage['mode'] = configured === 'tracking' ? 'upstream' : ['simple', 'current', 'upstream', 'matching', 'nothing'].includes(configured) ? configured as GitOutgoingPage['mode'] : 'unknown'
  const fields = utf8(await safeGit(view.root, ['for-each-ref', '--format=%(refname)%00%(push:remotename)%00%(upstream:remotename)%00%(upstream:remoteref)', input.ref])).replace(/\n$/, '').split('\0')
  if (fields.length !== 4 || fields[0] !== input.ref) throw stale()
  const pushName = fields[1]!, upstreamName = fields[2]!, merges = config.get(`branch.${branch.name}.merge`) ?? []
  let upstream: GitRemoteTarget | null = null, upstreamProblem: string | null = null
  if (merges.length > 1) upstreamProblem = t('配置了多个上游，不能将第一项当作唯一上游。')
  else if (upstreamName && (upstreamName === '.' || view.remotes.some(remote => remote.name === upstreamName)) && fields[3]?.startsWith('refs/heads/')) upstream = { remote: upstreamName, remoteRef: fields[3]!, trackingRef: branch.upstream, oid: branch.upstreamOid }
  else if (merges.length) upstreamProblem = t('上游配置或本机映射无法解析。')
  const remote = view.remotes.find(remote => remote.name === pushName)
  const result = { mode, pushRemote: remote?.name ?? null, upstream, upstreamProblem, target: null as GitRemoteTarget | null, reason: null as string | null }
  if (!remote) return { ...result, reason: pushName === '.' ? t('推送配置指向本机仓库，此处不作为远程交付范围。') : t('没有可解析的已配置推送远程。') }
  if (remote.pushProblem) return { ...result, reason: remote.pushProblem }
  if (remote.push.length !== 1) return { ...result, reason: t('远程有多个推送地址，一份本机缓存不能代表全部目标。') }
  if (config.has(`remote.${pushName}.mirror`)) {
    const bool = utf8(await safeGit(view.root, ['config', '--bool', '--get', `remote.${pushName}.mirror`])).trim()
    if (bool === 'true') return { ...result, reason: t('mirror 推送涉及多个引用，此处不推断单一待推送范围。') }
  }
  if (config.get(`remote.${pushName}.push`)?.length) return { ...result, mode: 'custom', reason: t('远程配置了显式推送规则，此处不自动拆解为单分支推送范围。') }
  if (mode === 'matching' || mode === 'nothing' || mode === 'unknown') return { ...result, reason: mode === 'matching' ? t('matching 推送涉及多个分支，此处不推断完整推送范围。') : mode === 'nothing' ? t('push.default=nothing，未配置默认推送分支。') : t('push.default 无法解析，请在原 Git 工具中检查。') }
  const pullName = last(`branch.${branch.name}.remote`) ?? (view.remotes.length === 1 ? view.remotes[0]!.name : 'origin')
  let remoteRef: string
  if (mode === 'current' || mode === 'simple' && pushName !== pullName) remoteRef = branch.ref
  else {
    if (!upstream || merges.length !== 1) return { ...result, reason: t('尚无可核对的唯一上游，本页未推断默认推送范围。') }
    if (upstream.remote !== pushName) return { ...result, reason: t('上游与推送目标不在同一远程，当前默认推送范围无法确定。') }
    if (mode === 'simple' && upstream.remoteRef !== branch.ref) return { ...result, reason: t('simple 默认推送要求本地分支与上游同名，当前配置不能默认推送。') }
    remoteRef = upstream.remoteRef
  }
  const mapped = await tracking(view.root, config.get(`remote.${pushName}.fetch`) ?? [], remoteRef)
  const cached = mapped.ref ? view.branches.find(branch => branch.ref === mapped.ref && branch.remote) : null
  result.target = { remote: pushName, remoteRef, trackingRef: mapped.ref, oid: cached?.oid ?? null }
  result.reason = mapped.problem ?? (!cached ? t('本机没有目标的普通跟踪引用，无法判断远端分支是否存在或需要推送多少提交。') : null)
  return result
}
export async function gitOutgoing(cwd: string, input: GitOutgoingInput): Promise<GitOutgoingPage> {
  if (!input.ref.startsWith('refs/heads/') || input.ref.length > 500 || /[\0\r\n]/.test(input.ref) || !oidPattern.test(input.tip) || !/^[a-f0-9]{64}$/.test(input.revision) || !Number.isInteger(input.offset) || input.offset < 0 || input.offset > 9950 || input.offset % 50) throw new Error(t('待推送检查参数无效，请重新选择本地分支。'))
  const value = await snapshot(cwd), branch = value.view.branches.find(branch => branch.ref === input.ref && !branch.remote)
  if (value.view.revision !== input.revision || branch?.oid !== input.tip) throw stale()
  const resolved = await target(value, input), page: GitOutgoingPage = { ...resolved, revision: input.revision, ref: input.ref, tip: input.tip, status: 'unknown', ahead: null, behind: null, commits: [], nextOffset: null, capped: false }
  if (value.view.shallow) page.reason = t('浅克隆无法完整判断提交关系，请使用完整本机历史或原 Git 工具检查。')
  if (!page.reason && page.target?.oid) {
    try {
      await readGitCommits(value.view.root, [input.tip, page.target.oid])
      const text = utf8(await git(value.view.root, ['rev-list', '--left-right', '--count', `${input.tip}...${page.target.oid}`, '--'])).trim(), match = /^(\d+)\s+(\d+)$/.exec(text)
      if (!match) throw new Error('counts')
      const ahead = Number(match[1]), behind = Number(match[2]); if (!Number.isSafeInteger(ahead) || !Number.isSafeInteger(behind)) throw new Error('counts')
      const ids = utf8(await git(value.view.root, ['rev-list', '--topo-order', '--max-count=51', `--skip=${input.offset}`, `${page.target.oid}..${input.tip}`, '--'])).trim().split('\n').filter(Boolean)
      page.commits = await readGitCommits(value.view.root, ids.slice(0, 50)); page.ahead = ahead; page.behind = behind
      page.status = ahead && behind ? 'diverged' : ahead ? 'ahead' : behind ? 'behind' : 'equal'
      const more = ids.length > 50; page.capped = more && input.offset + 50 >= 10000; page.nextOffset = more && !page.capped ? input.offset + 50 : null
    } catch { page.reason = t('本机提交对象缺失、超限或无法完整比较，未推断待推送范围。'); page.status = 'unknown'; page.ahead = null; page.behind = null; page.commits = []; page.nextOffset = null; page.capped = false }
  }
  if (input.offset && page.status === 'unknown') throw new Error(t('当前没有可继续翻页的完整提交范围，请重新检查。'))
  if ((await snapshot(cwd)).view.revision !== input.revision) throw stale()
  return page
}
