import { gitExecutable } from './git/executable'
import { execFile } from 'node:child_process'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { t } from '@kona/shared/i18n'
import type { AttachedProject, AttachProjectInput } from '@kona/shared/attached-projects'
import type { PlatformGovernanceService } from './platform-governance'
import type { Store } from './store'
import { prepareWorkspace } from './workspace'

const exec = promisify(execFile)

function attachedKey(sessionId: string) {
  return `session.${sessionId}.attached-projects`
}

export class AttachedProjectsService {
  constructor(
    private readonly store: Store,
    private readonly governance: PlatformGovernanceService,
  ) {}

  list(sessionId: string): AttachedProject[] {
    this.store.session(sessionId)
    try {
      const raw = this.store.setting(attachedKey(sessionId))
      return raw ? JSON.parse(raw) as AttachedProject[] : []
    } catch {
      return []
    }
  }

  private save(sessionId: string, list: AttachedProject[]): void {
    this.store.setSetting(attachedKey(sessionId), JSON.stringify(list))
  }

  async attach(input: AttachProjectInput): Promise<AttachedProject[]> {
    const session = this.store.session(input.sessionId)
    const project = this.store.project(input.projectId)
    if (project.id === session.projectId) {
      throw new Error(t('该项目已是当前会话的主项目。'))
    }
    const current = this.list(input.sessionId)
    if (current.some(item => item.projectId === project.id)) {
      throw new Error(t('该项目已挂载到当前会话。'))
    }
    if (current.length >= 6) {
      throw new Error(t('单个会话最多附加 6 个关联项目。'))
    }

    let effectivePath = project.path
    let branch: string | null = null
    if (input.mode === 'worktree') {
      const ws = await prepareWorkspace(project.path, this.store.home, true)
      effectivePath = ws.cwd
      await this.governance.runWorktreeSetup(project.id, project.path, ws.cwd).catch(() => {})
      try {
        const out = await exec(gitExecutable(), ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: ws.cwd, timeout: 6000, windowsHide: true })
        branch = out.stdout.trim() || null
      } catch {}
    }

    const entry: AttachedProject = {
      projectId: project.id,
      name: project.name,
      sourcePath: project.path,
      effectivePath,
      mode: input.mode,
      branch,
      attachedAt: Date.now(),
    }
    const next = [...current, entry]
    this.save(input.sessionId, next)
    this.governance.recordAudit({
      sessionId: session.id,
      sessionTitle: session.title,
      projectId: project.id,
      agentId: session.agentId,
      kind: 'worktree',
      action: input.mode === 'worktree' ? t('挂载多仓库联合 Worktree') : t('挂载只读参考项目'),
      target: `${project.name} (${effectivePath})`,
      outcome: 'passed',
      detail: branch ? t('分支 {0}', { 0: branch }) : t('只读参考目录（写入将被自动拦截）'),
    })
    return next
  }

  detach(sessionId: string, projectId: string): AttachedProject[] {
    this.store.session(sessionId)
    const next = this.list(sessionId).filter(item => item.projectId !== projectId)
    this.save(sessionId, next)
    return next
  }

  writableDirs(sessionId: string): string[] {
    return this.list(sessionId)
      .filter(item => item.mode === 'worktree')
      .map(item => item.effectivePath)
  }

  readOnlyDirs(sessionId: string): string[] {
    return this.list(sessionId)
      .filter(item => item.mode === 'readonly')
      .map(item => item.effectivePath)
  }

  isBlockedReadOnlyWrite(sessionId: string, targetPath: string): string | null {
    const clean = targetPath.trim()
    if (!clean) return null
    const resolvedTarget = resolve(clean)
    for (const ro of this.list(sessionId)) {
      if (ro.mode !== 'readonly') continue
      const root = resolve(ro.effectivePath)
      const rel = relative(root, resolvedTarget)
      if (!rel || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel))) {
        return ro.name
      }
    }
    return null
  }

  contextMarkdown(sessionId: string): string {
    const list = this.list(sessionId)
    if (!list.length) return ''
    const lines = list.map(item =>
      item.mode === 'worktree'
        ? t('- [可写联合 Worktree] {0}：`{1}`{2}', { 0: item.name, 1: item.effectivePath, 2: item.branch ? t('（分支 `{0}`）', { 0: item.branch }) : '' })
        : t('- [只读参考目录，严禁修改] {0}：`{1}`', { 0: item.name, 1: item.effectivePath }),
    )
    return t('### 附加多仓库与只读参考目录\n{0}', { 0: lines.join('\n') })
  }
}
