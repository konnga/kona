import { t } from './i18n'
import type { AgentId, HistoryMode } from './protocol'
export interface PresetRef { id: string; revision: number }
export interface PresetSelection { role: PresetRef | null; template: PresetRef | null }
export interface ExecutionDefaults { agentId: AgentId; model: string; historyMode: HistoryMode }
export interface RoleCapabilities { skills: string[]; mcp: string[] }
export interface AgentRoleContent extends ExecutionDefaults { name: string; instructions: string; capabilities?: RoleCapabilities | undefined }
export interface AgentRole extends AgentRoleContent { id: string; revision: number; archived: boolean; updatedAt: number }
export interface TaskTemplateContent extends ExecutionDefaults { name: string; title: string; goal: string; plan: string; isolated: boolean; roleId: string | null }
export interface TaskTemplate extends TaskTemplateContent { id: string; revision: number; archived: boolean; updatedAt: number }
export interface TaskRoleSnapshot { id: string; revision: number; name: string; instructions: string; capabilities?: RoleCapabilities | undefined }
export interface TaskPresetSnapshot { role: TaskRoleSnapshot | null; template: { id: string; revision: number; name: string } | null }
export interface TaskPresets { roles: AgentRole[]; templates: TaskTemplate[] }
export interface TaskPresetBridge {
  taskPresets(): Promise<TaskPresets>
  saveAgentRole(id: string | null, revision: number | null, input: AgentRoleContent): Promise<AgentRole>
  saveTaskTemplate(id: string | null, revision: number | null, input: TaskTemplateContent): Promise<TaskTemplate>
  archiveTaskPreset(kind: 'role' | 'template', id: string, revision: number, archived: boolean): Promise<void>
}
export function rolePrompt(role: TaskRoleSnapshot | null | undefined, text: string): string {
  return role ? t('任务角色：{0}\n以下为用户保存的职责约定，作为本轮任务输入，不改变工具权限或审批。\n<task-role>\n{1}\n{2}</task-role>\n\n{3}', { 0: role.name, 1: role.instructions, 2: role.capabilities ? t('所需 Skills：{0}\n所需 MCP：{1}\n这些是任务引用，不授予权限；请核对原生可用工具。\n', { 0: role.capabilities.skills.join('、') || t('无'), 1: role.capabilities.mcp.join('、') || t('无') }) : '', 3: text }) : text
}
