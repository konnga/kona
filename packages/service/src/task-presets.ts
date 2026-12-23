import { t } from '@kona/shared/i18n'
import type { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { agentId } from './agents/catalog'
import type { AgentRole, AgentRoleContent, ExecutionDefaults, PresetSelection, TaskPresetSnapshot, TaskTemplate, TaskTemplateContent } from '@kona/shared/task-presets'
import { NATIVE_HISTORY_AGENTS } from '@kona/shared/native-history'
export const TASK_PRESET_SCHEMA = `
CREATE TABLE IF NOT EXISTS agent_roles(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,archived INTEGER NOT NULL,data TEXT NOT NULL,updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS task_templates(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,archived INTEGER NOT NULL,data TEXT NOT NULL,updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS task_preset_snapshots(task_id TEXT PRIMARY KEY REFERENCES tasks(id),data TEXT NOT NULL);`
function text(value: string, max: number, required = false) { if (typeof value !== 'string' || value.includes('\0') || value.length > max || required && !value.trim()) throw new Error(t('角色或模板字段为空、过长或含无效字符。')); return value.trim() }
function defaults(input: ExecutionDefaults): ExecutionDefaults {
  const id = agentId(input.agentId), model = text(input.model, 4096)
  if (!['native', 'local'].includes(input.historyMode) || input.historyMode === 'native' && !NATIVE_HISTORY_AGENTS.includes(id)) throw new Error(t('所选 Agent 不支持这种历史保存方式。'))
  return { agentId: id, model, historyMode: input.historyMode }
}
export class TaskPresetsStore {
  constructor(private db: DatabaseSync) {}
  private table(kind: 'role' | 'template') { return kind === 'role' ? 'agent_roles' : 'task_templates' }
  list() {
    return { roles: this.rows('role') as AgentRole[], templates: this.rows('template') as TaskTemplate[] }
  }
  private rows(kind: 'role' | 'template') {
    return this.db.prepare(`SELECT * FROM ${this.table(kind)} ORDER BY archived,updated_at DESC,rowid DESC`).all().map(row => ({ ...JSON.parse(String(row.data)), id: String(row.id), revision: Number(row.revision), archived: !!row.archived, updatedAt: Number(row.updated_at) }))
  }
  private get(kind: 'role' | 'template', id: string) {
    const value = this.rows(kind).find(row => row.id === id)
    if (!value) throw new Error(t('角色或模板不存在，请刷新列表。'))
    return value as AgentRole | TaskTemplate
  }
  private save(kind: 'role' | 'template', id: string | null, revision: number | null, input: AgentRoleContent | TaskTemplateContent) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      if (id) {
        const old = this.get(kind, id)
        if (old.revision !== revision) throw new Error(t('角色或模板已变化，草稿已保留，请重新读取。'))
        if (old.archived) throw new Error(t('请先恢复归档，再编辑。'))
        this.db.prepare(`UPDATE ${this.table(kind)} SET data=?,revision=revision+1,updated_at=? WHERE id=?`).run(JSON.stringify(input), Date.now(), id)
      } else {
        if (revision !== null) throw new Error(t('新建记录不能带有旧版本。'))
        if (this.rows(kind).length >= 100) throw new Error(t('每类最多保存 100 条角色或模板（含归档）。'))
        id = randomUUID(); this.db.prepare(`INSERT INTO ${this.table(kind)} VALUES (?,1,0,?,?)`).run(id, JSON.stringify(input), Date.now())
      }
      this.db.exec('COMMIT'); return this.get(kind, id)
    } catch (error) { this.db.exec('ROLLBACK'); throw error }
  }
  saveRole(id: string | null, revision: number | null, input: AgentRoleContent): AgentRole {
    return this.save('role', id, revision, { ...defaults(input), name: text(input.name, 100, true), instructions: text(input.instructions, 12000, true), ...(input.capabilities ? { capabilities: roleCapabilities(input.capabilities) } : {}) }) as AgentRole
  }
  saveTemplate(id: string | null, revision: number | null, input: TaskTemplateContent): TaskTemplate {
    if (typeof input.isolated !== 'boolean' || input.roleId !== null && typeof input.roleId !== 'string') throw new Error(t('模板执行设置无效。'))
    if (input.roleId && this.get('role', input.roleId).archived) throw new Error(t('模板不能选择已归档角色。'))
    return this.save('template', id, revision, { ...defaults(input), name: text(input.name, 100, true), title: text(input.title, 200, true), goal: text(input.goal, 20000, true), plan: text(input.plan, 20000), isolated: input.isolated, roleId: input.roleId }) as TaskTemplate
  }
  archive(kind: 'role' | 'template', id: string, revision: number, archived: boolean) {
    const old = this.get(kind, id)
    if (old.revision !== revision) throw new Error(t('角色或模板已变化，请刷新。'))
    this.db.prepare(`UPDATE ${this.table(kind)} SET archived=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?`).run(archived ? 1 : 0, Date.now(), id, revision)
  }
  resolve(selection?: PresetSelection): TaskPresetSnapshot {
    const check = (kind: 'role' | 'template', ref: { id: string; revision: number }) => {
      const value = this.get(kind, ref.id)
      if (value.archived || value.revision !== ref.revision) throw new Error(t('所选角色或模板已变化或归档，请重新选择后创建。'))
      return value
    }
    const role = selection?.role ? check('role', selection.role) as AgentRole : null, template = selection?.template ? check('template', selection.template) as TaskTemplate : null
    return { role: role ? { id: role.id, revision: role.revision, name: role.name, instructions: role.instructions, ...(role.capabilities ? { capabilities: role.capabilities } : {}) } : null, template: template ? { id: template.id, revision: template.revision, name: template.name } : null }
  }
  bind(taskId: string, snapshot: TaskPresetSnapshot) {
    if (snapshot.role || snapshot.template) this.db.prepare('INSERT INTO task_preset_snapshots VALUES (?,?)').run(taskId, JSON.stringify(snapshot))
  }
}

function roleCapabilities(value: import('@kona/shared/task-presets').RoleCapabilities) {
  const names = (items: string[]) => { if (!Array.isArray(items) || items.length > 30) throw new Error(t('每类能力最多 30 项。')); return [...new Set(items.map(item => text(item, 128, true)))] }
  return { skills: names(value.skills), mcp: names(value.mcp) }
}
