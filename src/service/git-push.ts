import { t } from '../shared/i18n'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { access, lstat, open, readFile, realpath, unlink } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import type { GitPushInput, GitPushPlan, GitPushResult } from '../shared/git-push'
import { git as command, GitCommandError } from './git-command'
import { remoteSnapshot } from './git-remotes'
import { readGitCommits } from './git-history'
import { gitState } from './git-workspace'

const oidPattern = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
const stale = () => new Error(t('本地分支、工作目录、配置或钩子已变化，请重新检查推送。'))
const git = (root: string, args: string[]) => command(root, ['--no-replace-objects', '-c', 'core.fsmonitor=false', ...args])
export interface PushPlan {
  view: GitPushPlan; input: GitPushInput; address: string; workspaceRevision: string; hookRevision: string; gitDir: string
}
function utf8(bytes: Buffer): string {
  const text = bytes.toString('utf8')
  if (!Buffer.from(text).equals(bytes)) throw new Error(t('Git 返回了不兼容的文本，无法检查推送。'))
  return text
}
class ConnectionError extends Error {
  constructor(message: string, readonly rejected = false) { super(message) }
}
function connectionError(error: unknown): Error {
  const text = error instanceof Error ? error.message : ''
  // Never forward transport output: URLs, credentials and server hooks may be echoed.
  if (/取消/.test(text)) return new ConnectionError(t('推送检查已取消。'))
  if (/超时/.test(text)) return new ConnectionError(t('远端连接超时，请检查网络后重新检查。'))
  const rejected = error instanceof GitCommandError && !error.interrupted && error.output.toString().split('\n').some(line => line.startsWith('!\t'))
  if (/authentication|permission denied|could not read username|terminal prompts disabled|credential|403|401/i.test(text)) return new ConnectionError(t('远端认证未通过。请先在本机 Git 工具中完成登录，再重新检查。'), rejected)
  return new ConnectionError(t('无法连接推送目标，请检查地址、网络、访问权限和本机 Git 认证。'), rejected)
}
const networkOptions = [
  '--no-replace-objects', '-c', 'core.fsmonitor=false', '-c', 'credential.interactive=false',
  '-c', 'http.followRedirects=false', '-c', 'protocol.allow=never',
  ...['file', 'https', 'http', 'ssh', 'git'].flatMap(protocol => ['-c', `protocol.${protocol}.allow=always`]),
]
async function network(root: string, args: string[], signal?: AbortSignal, timeout = 30000) {
  try { return await command(root, [...networkOptions, ...args], undefined, timeout, undefined, true, { ...(signal ? { signal } : {}), network: true }) }
  catch (error) { throw connectionError(error) }
}
function transportAddress(root: string, raw: string): string {
  if (!raw || raw.length > 2048 || /[\x00-\x1f\x7f]/.test(raw) || raw.startsWith('-') || /^[a-z][a-z0-9+.-]*::/i.test(raw)) throw new Error(t('此推送地址暂不支持，请在原 Git 工具中处理。'))
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    let url: URL
    try { url = new URL(raw) } catch { throw new Error(t('推送地址无法解析。')) }
    if (!['file:', 'https:', 'http:', 'ssh:', 'git:'].includes(url.protocol) || url.hash) throw new Error(t('此传输协议或地址格式暂不支持推送。'))
    if (url.protocol === 'file:' && (url.host && url.host !== 'localhost' || url.search || url.username || url.password)) throw new Error(t('本地文件传输地址不兼容。'))
    return raw
  }
  if (/^(?:[^/@:\s]+@)?(?:\[[^\]]+\]|[^/@:\s]+):.+$/.test(raw)) return raw
  if (raw.includes(':')) throw new Error(t('此推送地址暂不支持。'))
  return isAbsolute(raw) ? raw : resolve(root, raw)
}
async function hookState(root: string) {
  const path = resolve(root, utf8(await git(root, ['rev-parse', '--git-path', 'hooks/pre-push'])).trimEnd())
  try {
    const actual = await realpath(path), meta = await lstat(actual)
    if (!meta.isFile() || meta.size > 1024 * 1024) throw new Error(t('pre-push 钩子不是受支持的普通文件。'))
    const bytes = await readFile(actual)
    let executable = true
    try { await access(actual, constants.X_OK) } catch { executable = false }
    return { executable, revision: digest(JSON.stringify([path, actual, meta.dev, meta.ino, meta.mode, digest(bytes)])) }
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return { executable: false, revision: digest(path + '\0absent') }
    throw new Error(t('无法核对 pre-push 钩子，请在原 Git 工具中检查。'))
  }
}
function validate(input: GitPushInput) {
  if (!/^[a-f0-9]{64}$/.test(input.revision) || !oidPattern.test(input.tip) || !input.ref.startsWith('refs/heads/') || !input.remoteRef.startsWith('refs/heads/') || [input.ref, input.remoteRef].some(ref => ref.length > 500 || /[\x00-\x20\x7f]/.test(ref)) || !input.remote || input.remote.length > 240 || /[\x00-\x20\x7f]/.test(input.remote)) throw new Error(t('推送参数无效，请重新选择分支和目标。'))
}
async function local(cwd: string, input: GitPushInput) {
  validate(input)
  const value = await remoteSnapshot(cwd), { view, config } = value
  if (!view.isGit || !view.head || !view.currentRef) throw new Error(t('请在已有提交的本地分支工作副本中检查推送。'))
  if (view.shallow) throw new Error(t('浅克隆暂不支持推送检查，请在原 Git 工具中补齐历史。'))
  if (view.revision !== input.revision || !view.branches.some(branch => !branch.remote && branch.ref === input.ref && branch.oid === input.tip)) throw stale()
  try { await git(view.root, ['check-ref-format', input.remoteRef]) } catch { throw new Error(t('远端目标分支名无效。')) }
  const remote = view.remotes.find(remote => remote.name === input.remote), raw = value.pushUrls.get(input.remote)
  if (!remote || remote.pushProblem || raw?.length !== 1 || remote.push.length !== 1) throw new Error(t('请选择只有一个有效推送地址的已配置远程。'))
  if (config.get(`remote.${input.remote}.push`)?.length || config.get(`remote.${input.remote}.vcs`)?.length || config.get(`remote.${input.remote}.receivepack`)?.length || config.get(`remote.${input.remote}.uploadpack`)?.length) throw new Error(t('显式推送规则、自定义传输或服务端命令请在原 Git 工具中处理。'))
  if (config.has(`remote.${input.remote}.mirror`)) {
    try { if (utf8(await git(view.root, ['config', '--bool', '--get', `remote.${input.remote}.mirror`])).trim() !== 'false') throw new Error('mirror') }
    catch { throw new Error(t('镜像推送配置不支持单分支确认。')) }
  }
  if (config.get('push.pushoption')?.some(value => value !== '')) throw new Error(t('配置了服务端推送选项，请在原 Git 工具中推送。'))
  if (config.has('push.gpgsign') && !['false', 'no', 'off', '0'].includes(config.get('push.gpgsign')!.at(-1)!.toLowerCase())) throw new Error(t('签名推送请在原 Git 工具中完成。'))
  const address = transportAddress(view.root, raw[0]!)
  // A fully expanded URL used as a repository argument must not be rewritten again.
  // Inspect locally first; do not accidentally connect to the fetch URL or a second rewrite.
  let expanded: string
  try {
    expanded = utf8(await git(view.root, ['ls-remote', '--get-url', '--', address])).trimEnd()
  } catch { throw new Error(t('无法核对推送地址的重写规则。')) }
  const pushRewrites = [...config].some(([key, values]) => key.startsWith('url.') && key.endsWith('.pushinsteadof') && values.some(prefix => address.startsWith(prefix)))
  // Conservatively reject any matching push rewrite: tied rules and explicit
  // pushurl's one-time exemption must not select a different endpoint at execution.
  if (expanded !== address || pushRewrites) throw new Error(t('展开后的推送地址还会被再次重写，请在原 Git 工具中处理。'))
  const workspace = await gitState(view.root)
  if (workspace.blocked) throw new Error(workspace.blocked)
  if (workspace.head !== view.head) throw stale()
  const hook = await hookState(view.root), gitDir = await realpath(utf8(await git(view.root, ['rev-parse', '--absolute-git-dir'])).trimEnd())
  return { view, address, displayAddress: remote.push[0]!.label, workspace, hook, gitDir }
}
async function remoteTip(root: string, address: string, ref: string, signal?: AbortSignal): Promise<string | null> {
  const text = utf8(await network(root, ['ls-remote', '--refs', '--', address, ref], signal))
  const lines = text.split('\n').filter(Boolean)
  if (!lines.length) return null
  if (lines.length !== 1) throw new Error(t('远端返回了多个匹配引用，不能确认唯一推送目标。'))
  const [oid, name, extra] = lines[0]!.split('\t')
  if (!oidPattern.test(oid ?? '') || name !== ref || extra !== undefined) throw new Error(t('远端分支信息不兼容，未创建推送计划。'))
  return oid!
}
async function relation(root: string, tip: string, before: string | null) {
  await readGitCommits(root, before ? [tip, before] : [tip])
  const counts = utf8(await git(root, before ? ['rev-list', '--left-right', '--count', `${tip}...${before}`, '--'] : ['rev-list', '--count', tip, '--'])).trim().split(/\s+/).map(Number)
  const ahead = counts[0]!, behind = before ? counts[1]! : 0
  if (![ahead, behind].every(value => Number.isSafeInteger(value) && value >= 0)) throw new Error(t('无法完整核对推送提交。'))
  const ids = utf8(await git(root, ['rev-list', '--topo-order', '--max-count=51', before ? `${before}..${tip}` : tip, '--'])).trim().split('\n').filter(Boolean)
  return { ahead, behind, commits: await readGitCommits(root, ids.slice(0, 50)), capped: ids.length > 50 }
}
export async function preparePush(cwd: string, id: string, input: GitPushInput, signal?: AbortSignal): Promise<PushPlan> {
  const start = await local(cwd, input), { view, address } = start
  const remoteOid = await remoteTip(view.root, address, input.remoteRef, signal)
  let graph: Awaited<ReturnType<typeof relation>> | null = null, blocked: string | null = null
  if (remoteOid) {
    try { await readGitCommits(view.root, [remoteOid]) }
    catch {
      // Fetch objects only: no local/tracking ref, FETCH_HEAD, tags or submodule update.
      await network(view.root, ['fetch', '--no-write-fetch-head', '--no-tags', '--refmap=', '--recurse-submodules=no', '--no-auto-maintenance', '--no-write-commit-graph', '--', address, remoteOid], signal)
    }
  }
  try { graph = await relation(view.root, input.tip, remoteOid) }
  catch { blocked = t('提交对象缺失、超限或无法完整比较，请在原 Git 工具中检查。') }
  const kind: GitPushPlan['kind'] = !graph ? 'unknown' : !remoteOid ? 'new' : graph.ahead && graph.behind ? 'diverged' : graph.ahead ? 'fast-forward' : graph.behind ? 'behind' : 'equal'
  if (kind === 'diverged' || kind === 'behind') blocked = t('远端包含本地尚未纳入的提交，请先合并或变基，再重新检查。')
  if (kind === 'equal') blocked = t('远端已是这个提交，无需推送。')
  const end = await local(cwd, input)
  if (end.workspace.revision !== start.workspace.revision || end.hook.revision !== start.hook.revision || end.address !== address) throw stale()
  if (await remoteTip(view.root, address, input.remoteRef, signal) !== remoteOid) throw new Error(t('检查期间远端分支已变化，请重新检查。'))
  if (signal?.aborted) throw new Error(t('推送检查已取消。'))
  const checkedAt = Date.now()
  return {
    view: { id, root: view.root, ref: input.ref, tip: input.tip, remote: input.remote, remoteRef: input.remoteRef, address: start.displayAddress, remoteOid, checkedAt, expiresAt: checkedAt + 5 * 60 * 1000, kind, ahead: graph?.ahead ?? null, behind: graph?.behind ?? null, commits: graph?.commits ?? [], capped: graph?.capped ?? false, blocked, prePushHook: start.hook.executable },
    input: { ...input }, address, workspaceRevision: start.workspace.revision, hookRevision: start.hook.revision, gitDir: start.gitDir,
  }
}
export async function applyPush(cwd: string, plan: PushPlan): Promise<GitPushResult> {
  if (plan.view.expiresAt <= Date.now()) throw new Error(t('推送检查已过期，请重新检查。'))
  if (plan.view.blocked || !['new', 'fast-forward'].includes(plan.view.kind)) throw new Error(plan.view.blocked || t('这份计划不能推送。'))
  const lockPath = resolve(plan.gitDir, 'kona-push.lock')
  let lock
  try { lock = await open(lockPath, 'wx', 0o600) } catch { throw new Error(t('已有推送或遗留推送锁，请先核对远端状态。')) }
  try {
    await lock.writeFile(JSON.stringify({ id: plan.view.id }))
    const check = async () => {
      const current = await local(cwd, plan.input)
      if (current.view.root !== plan.view.root || current.gitDir !== plan.gitDir || current.address !== plan.address || current.workspace.revision !== plan.workspaceRevision || current.hook.revision !== plan.hookRevision) throw stale()
    }
    await check()
    if (await remoteTip(plan.view.root, plan.address, plan.view.remoteRef) !== plan.view.remoteOid) throw new Error(t('远端分支已变化，请重新检查推送。'))
    await check()
    if (plan.view.expiresAt <= Date.now()) throw new Error(t('推送检查已过期，请重新检查。'))
    // An explicit lease is only used AFTER proving ancestry, for compare-and-swap.
    // Neither divergent updates nor user-requested force pushes can reach here.
    const args = ['-c', 'push.followTags=false', '-c', 'push.autoSetupRemote=false', 'push', '--porcelain', '--no-follow-tags', '--recurse-submodules=no', `--force-with-lease=${plan.view.remoteRef}:${plan.view.remoteOid ?? ''}`, '--', plan.address, `${plan.view.tip}:${plan.view.remoteRef}`]
    let commandAccepted = false, commandRejected = false
    try {
      const output = utf8(await network(plan.view.root, args, undefined, 45000))
      commandAccepted = output.split('\n').some(line => {
        const fields = line.split('\t')
        return [' ', '*', '='].includes(fields[0] ?? '') && fields[1] === `${plan.view.tip}:${plan.view.remoteRef}`
      })
    } catch (error) { commandRejected = error instanceof ConnectionError && error.rejected }
    const after = await remoteTip(plan.view.root, plan.address, plan.view.remoteRef).then(oid => ({ known: true, oid }), () => ({ known: false, oid: null as string | null }))
    const state = await gitState(plan.view.root).catch(() => null), localChanged = !state || state.revision !== plan.workspaceRevision
    if (commandAccepted && after.known && after.oid === plan.view.tip) return { status: 'pushed', message: t('推送完成，已核对远端目标提交。'), remoteOid: after.oid, commandAccepted, localChanged }
    if (commandRejected && after.known && after.oid === plan.view.remoteOid) return { status: 'rejected', message: t('Git 已拒绝推送，远端仍为检查时的版本。请检查仓库钩子或服务端规则，再重新检查。'), remoteOid: after.oid, commandAccepted, localChanged }
    if (!commandAccepted && after.known && after.oid === plan.view.remoteOid) return { status: 'uncertain', message: t('未收到明确推送回执，目前远端仍为检查时的版本。请核对认证、钩子与远端后重新检查；不会自动重试。'), remoteOid: after.oid, commandAccepted, localChanged }
    return { status: 'uncertain', message: after.known && after.oid === plan.view.tip ? t('远端已是目标提交，但未收到完整成功回执，请核对后再继续。') : t('未能确认最终推送结果，请核对远端后重新检查；不会自动重试。'), remoteOid: after.oid, commandAccepted, localChanged }
  } finally {
    await lock.close()
    try { if (JSON.parse(await readFile(lockPath, 'utf8')).id === plan.view.id) await unlink(lockPath) } catch {}
  }
}
