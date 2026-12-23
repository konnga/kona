import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { t } from '@kona/shared/i18n'
import type { RemoteHost, RemoteHostInput, RemoteRepoInfo } from '@kona/shared/remote-hosts'
import type { Store } from './store'

const exec = promisify(execFile)
const REMOTE_HOSTS_KEY = 'phase3.remote-hosts.v1'
const SAFE_HOST_TOKEN = /^[a-zA-Z0-9._-]+$/

export class RemoteHostsService {
  constructor(private readonly store: Store) {}

  list(): RemoteHost[] {
    try {
      const raw = this.store.setting(REMOTE_HOSTS_KEY)
      return raw ? JSON.parse(raw) as RemoteHost[] : []
    } catch {
      return []
    }
  }

  private saveAll(list: RemoteHost[]): void {
    this.store.setSetting(REMOTE_HOSTS_KEY, JSON.stringify(list))
  }

  save(input: RemoteHostInput): RemoteHost[] {
    const name = input.name.trim().slice(0, 80)
    const host = input.host.trim().slice(0, 200)
    const user = input.user.trim().slice(0, 80)
    const port = Math.min(65535, Math.max(1, Math.round(Number(input.port) || 22)))
    const defaultPath = input.defaultPath.trim().slice(0, 500)
    if (!name || !host || !SAFE_HOST_TOKEN.test(host)) {
      throw new Error(t('请填写有效的主机名称与域名/IP（仅支持字母、数字、点、下划线和连字符）。'))
    }
    if (user && !SAFE_HOST_TOKEN.test(user)) {
      throw new Error(t('SSH 用户名包含非法字符。'))
    }
    const list = this.list()
    if (input.id) {
      const existing = list.find(item => item.id === input.id)
      if (existing) {
        existing.name = name
        existing.host = host
        existing.user = user
        existing.port = port
        existing.defaultPath = defaultPath
        this.saveAll(list)
        return list
      }
    }
    const entry: RemoteHost = {
      id: randomUUID(),
      name,
      host,
      user,
      port,
      defaultPath,
      lastProbe: null,
    }
    const next = [...list, entry].slice(0, 20)
    this.saveAll(next)
    return next
  }

  remove(id: string): RemoteHost[] {
    const next = this.list().filter(item => item.id !== id)
    this.saveAll(next)
    return next
  }

  async probe(id: string): Promise<RemoteHost> {
    const list = this.list()
    const target = list.find(item => item.id === id)
    if (!target) throw new Error(t('远程主机配置不存在。'))
    const destination = target.user ? `${target.user}@${target.host}` : target.host
    try {
      const { stdout } = await exec(
        'ssh',
        [
          '-o', 'BatchMode=yes',
          '-o', 'ConnectTimeout=6',
          '-o', 'StrictHostKeyChecking=accept-new',
          '-p', String(target.port),
          destination,
          'uname -srm && (git --version || true)',
        ],
        { timeout: 10000, windowsHide: true },
      )
      target.lastProbe = {
        ok: true,
        detail: stdout.trim().replace(/\s+/g, ' · ').slice(0, 300) || t('SSH 连通成功'),
        checkedAt: Date.now(),
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : t('SSH 连接失败')
      target.lastProbe = {
        ok: false,
        detail: msg.slice(0, 300),
        checkedAt: Date.now(),
      }
    }
    this.saveAll(list)
    return target
  }

  private quotePosix(value: string): string {
    return `'${value.replace(/'/g, `'\\''`)}'`
  }

  private async sshExec(host: RemoteHost, remoteCmd: string, timeout = 12000): Promise<string> {
    const destination = host.user ? `${host.user}@${host.host}` : host.host
    const { stdout } = await exec(
      'ssh',
      ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=6', '-o', 'StrictHostKeyChecking=accept-new', '-p', String(host.port), destination, remoteCmd],
      { timeout, maxBuffer: 2 * 1024 * 1024, windowsHide: true },
    )
    return stdout
  }

  async inspectRepo(hostId: string, remotePath?: string): Promise<RemoteRepoInfo> {
    const target = this.list().find(item => item.id === hostId)
    if (!target) throw new Error(t('远程主机配置不存在。'))
    const path = (remotePath?.trim() || target.defaultPath || '.').slice(0, 500)
    const q = this.quotePosix(path)
    const cmd = `cd ${q} && echo "BRANCH:$(git rev-parse --abbrev-ref HEAD)" && echo "COMMIT:$(git rev-parse --short HEAD)" && echo "DIRTY:$(git status --porcelain | wc -l)" && echo "WT_START" && git worktree list --porcelain`
    const out = await this.sshExec(target, cmd)
    let branch = '', commit = '', dirtyCount = 0
    const worktrees: { path: string; branch: string; commit: string }[] = []
    let inWt = false
    let cur: { path: string; branch: string; commit: string } | null = null
    for (const line of out.split(/\r?\n/)) {
      if (line.startsWith('BRANCH:')) branch = line.slice(7).trim()
      else if (line.startsWith('COMMIT:')) commit = line.slice(7).trim()
      else if (line.startsWith('DIRTY:')) dirtyCount = Number(line.slice(6).trim()) || 0
      else if (line === 'WT_START') inWt = true
      else if (inWt) {
        if (!line.trim()) { if (cur) { worktrees.push(cur); cur = null } }
        else if (line.startsWith('worktree ')) { if (cur) worktrees.push(cur); cur = { path: line.slice(9).trim(), branch: '', commit: '' } }
        else if (cur && line.startsWith('HEAD ')) cur.commit = line.slice(5).trim().slice(0, 8)
        else if (cur && line.startsWith('branch ')) cur.branch = line.slice(7).trim().replace(/^refs\/heads\//, '')
      }
    }
    if (cur) worktrees.push(cur)
    return { hostId, path, branch, commit, dirtyCount, worktrees }
  }

  async createWorktree(hostId: string, remotePath: string, name: string): Promise<{ path: string; branch: string }> {
    const target = this.list().find(item => item.id === hostId)
    if (!target) throw new Error(t('远程主机配置不存在。'))
    const slug = name.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)
    if (!slug) throw new Error(t('请输入有效的 Worktree 名称（字母/数字/连字符）。'))
    const repoPath = (remotePath.trim() || target.defaultPath).slice(0, 500)
    if (!repoPath) throw new Error(t('请指定远程 Git 仓库路径。'))
    const branch = `kona/${slug}`
    const dest = `${repoPath.replace(/\/+$/, '')}-wt-${slug}`
    const cmd = `cd ${this.quotePosix(repoPath)} && git worktree add -b ${this.quotePosix(branch)} ${this.quotePosix(dest)} HEAD`
    await this.sshExec(target, cmd, 20000)
    return { path: dest, branch }
  }
}
