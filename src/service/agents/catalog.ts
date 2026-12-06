import { access, realpath } from 'node:fs/promises'
import { constants } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'
import { homedir } from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { AgentId, AgentInfo, AgentProbe, AgentModelCheck } from '../../shared/protocol'
import type { Store } from '../store'

const exec = promisify(execFile)
export const catalog: Array<Pick<AgentInfo, 'id' | 'name' | 'transport' | 'supported'> & { commands: string[] }> = [
  { id: 'claude', name: 'Claude Code', transport: 'claude', supported: true, commands: ['claude'] },
  { id: 'codex', name: 'Codex CLI', transport: 'codex', supported: true, commands: ['codex'] },
  { id: 'pi', name: 'Pi', transport: 'pi', supported: true, commands: ['pi'] },
  { id: 'dsh', name: 'DeepSeek Harness', transport: 'acp', supported: true, commands: ['dsh', ...(process.platform === 'darwin' ? ['/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh', join(homedir(), 'Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh')] : [])] },
  { id: 'zcode', name: 'ZCode', transport: 'zcode', supported: true, commands: ['zcode', 'zcode-app-cli'] },
  { id: 'antigravity', name: 'Antigravity', transport: 'acp', supported: true, commands: ['agy'] },
  { id: 'chatgpt', name: 'ChatGPT', transport: 'application', supported: false, commands: [] },
  { id: 'workbuddy', name: 'WorkBuddy', transport: 'acp', supported: true, commands: ['codebuddy', 'cbc'] },
  { id: 'workbuddy-ai', name: 'WorkBuddy AI', transport: 'acp', supported: true, commands: ['codebuddy', 'cbc'] },
  { id: 'doubao', name: '豆包', transport: 'application', supported: false, commands: [] },
]
export async function findExecutable(command: string): Promise<string | null> {
  const candidates = isAbsolute(command) ? [command] : [...new Set([
    ...(process.env.PATH ?? '').split(delimiter), join(homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin',
  ])].map(dir => join(dir, command))
  for (const file of candidates) {
    try { await access(file, constants.X_OK); return await realpath(file) } catch { /* Try the next installed path. */ }
  }
  return null
}
export async function discoverAgents(store: Store): Promise<AgentInfo[]> {
  return Promise.all(catalog.map(async agent => {
    const configured = store.setting(`agent.${agent.id}.command`)
    let command: string | null = null
    for (const name of configured ? [configured] : agent.commands) { command = await findExecutable(name); if (command) break }
    let version: string | null = null
    let detail = agent.supported ? '未找到可执行程序' : '接入方式待验证'
    if (command && agent.supported) {
      try { const result = await exec(command, ['--version'], { timeout: 5000, maxBuffer: 64 * 1024, windowsHide: true }); version = result.stdout.trim().split('\n')[0]?.slice(0, 120) || null; detail = '使用本机 CLI 的登录与配置' }
      catch { detail = '程序已找到，连接时验证协议版本' }
    }
    let probe: AgentProbe | null = null
    try {
      const saved = JSON.parse(store.setting(`agent.${agent.id}.probe`) ?? 'null')
      if (saved?.command === command && saved?.version === version && ['connected', 'failed'].includes(saved.status) && typeof saved.detail === 'string' && Number.isFinite(saved.checkedAt)) probe = { status: saved.status, checkedAt: saved.checkedAt, detail: saved.detail }
    } catch {}
    let modelCheck: AgentModelCheck | null = null
    try {
      const saved = JSON.parse(store.setting(`agent.${agent.id}.model-check`) ?? 'null')
      if (saved?.command === command && saved?.version === version && ['passed', 'failed', 'cancelled'].includes(saved.status) && typeof saved.detail === 'string' && saved.detail.length <= 500 && Number.isFinite(saved.checkedAt)) modelCheck = { status: saved.status, checkedAt: saved.checkedAt, detail: saved.detail }
    } catch {}
    if (agent.id === 'pi' && command) detail = 'Pi 1.7+；写文件和命令在 Kona 中确认，使用 Pi 自身的模型配置'
    if (agent.id === 'workbuddy' || agent.id === 'workbuddy-ai') detail = command ? '公开 CodeBuddy CLI＋独立 WorkBuddy 账号；兼容客户端接口' : '需要安装 @tencent-ai/codebuddy-code，或配置可执行路径'
    return { id: agent.id, name: agent.name, transport: agent.transport, supported: agent.supported, installed: command !== null, command, version, detail, probe, modelCheck }
  }))
}
export function agentId(value: string): AgentId {
  const found = catalog.find(agent => agent.id === value)
  if (!found) throw new Error('未知 Agent')
  return found.id
}
