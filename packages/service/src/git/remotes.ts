import { t } from '@kona/shared/i18n'
import { createHash } from 'node:crypto'
import type { GitRepository } from '@kona/shared/git-history'
import type { GitRemote, GitRemoteAddress, GitRemoteState } from '@kona/shared/git-remotes'
import { git as command } from './command'
import { gitRepository } from './history'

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
export async function gitRemotes(cwd: string): Promise<GitRemoteState> { return (await remoteSnapshot(cwd)).view }
