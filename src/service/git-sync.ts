import { t } from '../shared/i18n'
import type { GitSyncMode, GitSyncResult } from '../shared/git-remotes'
import { git as command, GitCommandError } from './git-command'
import { gitRepository } from './git-history'
import { remoteSnapshot } from './git-remotes'
import { gitState } from './git-workspace'

const git = (root: string, args: string[]) => command(root, ['--no-replace-objects', '-c', 'core.fsmonitor=false', ...args])
const networkOptions = [
  '--no-replace-objects', '-c', 'core.fsmonitor=false', '-c', 'credential.interactive=false',
  '-c', 'http.followRedirects=false', '-c', 'protocol.allow=never',
  ...['file', 'https', 'http', 'ssh', 'git'].flatMap(protocol => ['-c', `protocol.${protocol}.allow=always`]),
]

function utf8(bytes: Buffer): string {
  const text = bytes.toString('utf8')
  if (!Buffer.from(text).equals(bytes)) throw new Error(t('Git 返回了不兼容的文本，无法完成同步。'))
  return text
}

function networkError(error: unknown): Error {
  const text = error instanceof Error ? error.message : ''
  // Never forward raw transport output that may include URLs or credentials.
  if (/取消/.test(text)) return new Error(t('远程同步已取消。'))
  if (/超时/.test(text)) return new Error(t('连接远程仓库超时，请检查网络后重试。'))
  if (/authentication|permission denied|could not read username|terminal prompts disabled|credential|403|401|publickey/i.test(text)) {
    return new Error(t('远端认证未通过。请先在本机 Git 工具或 SSH 中完成登录，再重试同步。'))
  }
  if (/could not resolve host|unable to access|connection refused|network is unreachable|failed to connect/i.test(text)) {
    return new Error(t('无法连接远程仓库，请检查网络或代理设置。'))
  }
  return new Error(t('同步远程仓库失败，请检查远端配置、网络与认证状态。'))
}

function pickRemote(
  remotes: readonly { name: string; fetchProblem: string | null }[],
  upstream: string | null,
): string {
  if (upstream?.startsWith('refs/remotes/')) {
    const rest = upstream.slice('refs/remotes/'.length)
    const slash = rest.indexOf('/')
    if (slash > 0) {
      const candidate = rest.slice(0, slash)
      const matched = remotes.find(item => item.name === candidate && !item.fetchProblem)
      if (matched) return matched.name
    }
  }
  const origin = remotes.find(item => item.name === 'origin' && !item.fetchProblem)
  if (origin) return origin.name
  const first = remotes.find(item => !item.fetchProblem)
  if (!first) throw new Error(t('没有可用的远程获取地址，请在原 Git 工具中检查远程配置。'))
  return first.name
}

export async function syncGitRemote(cwd: string, mode: GitSyncMode = 'pull'): Promise<GitSyncResult> {
  const { view } = await remoteSnapshot(cwd)
  if (!view.isGit) throw new Error(t('当前目录不属于 Git 仓库。'))
  if (!view.remotes.length) throw new Error(t('当前仓库尚未配置远程，无法同步。'))

  const initialBranch = view.currentRef
    ? view.branches.find(item => !item.remote && item.ref === view.currentRef) ?? null
    : null
  const remote = pickRemote(view.remotes, initialBranch?.upstream ?? null)
  const beforeOid = view.head

  try {
    await command(
      view.root,
      [...networkOptions, 'fetch', '--prune', '--recurse-submodules=no', '--', remote],
      undefined,
      30000,
      undefined,
      true,
      { network: true },
    )
  } catch (error) {
    throw networkError(error)
  }

  const afterFetch = await gitRepository(view.root)
  const currentBranch = afterFetch.currentRef
    ? afterFetch.branches.find(item => !item.remote && item.ref === afterFetch.currentRef) ?? null
    : null
  const branchName = currentBranch?.name ?? null
  const upstreamRef = currentBranch?.upstream ?? null
  const upstreamLabel = upstreamRef ? upstreamRef.replace(/^refs\/(heads|remotes)\//, '') : null

  if (mode === 'fetch' || !currentBranch || !upstreamRef || !currentBranch.upstreamOid) {
    return {
      root: view.root,
      remote,
      branch: branchName,
      upstream: upstreamLabel,
      status: 'fetched',
      ahead: 0,
      behind: 0,
      updatedCount: 0,
      beforeOid,
      afterOid: afterFetch.head,
      workspaceChanged: false,
      message: mode === 'fetch'
        ? t('已从 {0} 获取最新远程引用。', { 0: remote })
        : !currentBranch
          ? t('已从 {0} 获取最新远程引用（当前为分离 HEAD，未改动工作目录）。', { 0: remote })
          : t('已从 {0} 获取最新远程引用（当前分支未配置上游追踪，未改动工作目录）。', { 0: remote }),
    }
  }

  let ahead = 0
  let behind = 0
  try {
    const counts = utf8(await git(view.root, ['rev-list', '--left-right', '--count', `${currentBranch.oid}...${currentBranch.upstreamOid}`, '--']))
      .trim()
      .split(/\s+/)
      .map(Number)
    ahead = Number.isSafeInteger(counts[0]) ? counts[0]! : 0
    behind = Number.isSafeInteger(counts[1]) ? counts[1]! : 0
  } catch {
    return {
      root: view.root,
      remote,
      branch: branchName,
      upstream: upstreamLabel,
      status: 'fetched',
      ahead: 0,
      behind: 0,
      updatedCount: 0,
      beforeOid,
      afterOid: afterFetch.head,
      workspaceChanged: false,
      message: t('已从 {0} 获取最新远程引用。', { 0: remote }),
    }
  }

  if (behind === 0) {
    return {
      root: view.root,
      remote,
      branch: branchName,
      upstream: upstreamLabel,
      status: 'up-to-date',
      ahead,
      behind: 0,
      updatedCount: 0,
      beforeOid,
      afterOid: afterFetch.head,
      workspaceChanged: false,
      message: ahead > 0
        ? t('已同步 {0}，当前分支已包含最新远程提交（本地领先 {1} 个提交）。', { 0: upstreamLabel || remote, 1: ahead })
        : t('已是最新代码（与 {0} 保持一致）。', { 0: upstreamLabel || remote }),
    }
  }

  if (ahead > 0) {
    return {
      root: view.root,
      remote,
      branch: branchName,
      upstream: upstreamLabel,
      status: 'diverged',
      ahead,
      behind,
      updatedCount: 0,
      beforeOid,
      afterOid: afterFetch.head,
      workspaceChanged: false,
      message: t('已获取 {0} 最新记录。当前分支与远端已分叉（领先 {1} / 落后 {2}），请核对后再合并或变基。', { 0: upstreamLabel || remote, 1: ahead, 2: behind }),
    }
  }

  const workspace = await gitState(view.root)
  if (workspace.blocked || workspace.operation) {
    return {
      root: view.root,
      remote,
      branch: branchName,
      upstream: upstreamLabel,
      status: 'blocked',
      ahead,
      behind,
      updatedCount: 0,
      beforeOid,
      afterOid: afterFetch.head,
      workspaceChanged: false,
      message: workspace.blocked || t('已获取远端最新记录，但仓库当前有未完成操作，暂未更新工作目录。'),
    }
  }

  try {
    await command(
      view.root,
      ['--no-replace-objects', '-c', 'core.fsmonitor=false', 'merge', '--ff-only', '--', currentBranch.upstreamOid],
      undefined,
      20000,
      undefined,
      true,
    )
  } catch (error) {
    const text = error instanceof GitCommandError ? error.message : error instanceof Error ? error.message : ''
    if (/would be overwritten|local changes|commit your changes or stash/i.test(text)) {
      return {
        root: view.root,
        remote,
        branch: branchName,
        upstream: upstreamLabel,
        status: 'blocked',
        ahead,
        behind,
        updatedCount: 0,
        beforeOid,
        afterOid: afterFetch.head,
        workspaceChanged: false,
        message: t('已获取 {0} 最新记录，但本地未提交改动与待更新文件冲突，请先提交或暂存后再同步。', { 0: upstreamLabel || remote }),
      }
    }
    throw new Error(t('已获取远端最新记录，但快进更新本地分支失败，请在原 Git 工具中检查。'))
  }

  const afterMerge = await gitRepository(view.root)
  return {
    root: view.root,
    remote,
    branch: branchName,
    upstream: upstreamLabel,
    status: 'updated',
    ahead: 0,
    behind: 0,
    updatedCount: behind,
    beforeOid,
    afterOid: afterMerge.head,
    workspaceChanged: true,
    message: t('已同步 {0} 最新代码，快进更新 {1} 个提交。', { 0: upstreamLabel || remote, 1: behind }),
  }
}
