import { t } from '@kona/shared/i18n'
import { access, realpath } from 'node:fs/promises'
import { constants } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'
import { homedir } from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { AgentId, AgentInfo, AgentProbe, AgentModelCheck } from '@kona/shared/protocol'
import type { Store } from '../store'
import { isWorkbuddyDesktopCli, workbuddyDesktopCliCandidates, workbuddyLaunchSpec } from './workbuddy'
import { isZcodeDesktopCli, zcodeDesktopCliCandidates, zcodeLaunchSpec } from './zcode'
import { runtimePath } from './runtime-path'

const exec = promisify(execFile)
export interface CatalogEntry extends Pick<AgentInfo, 'id' | 'name' | 'transport' | 'supported'> {
  commands: string[]
  acpArgs?: readonly string[]
  installHint?: string
}
export const catalog: CatalogEntry[] = [
  { id: 'claude', name: 'Claude Code', transport: 'claude', supported: true, commands: ['claude'] },
  { id: 'codex', name: 'Codex', transport: 'codex', supported: true, commands: ['codex'] },
  { id: 'pi', name: 'Pi', transport: 'pi', supported: true, commands: ['pi'] },
  { id: 'dsh', name: 'DeepSeek Harness', transport: 'acp', supported: true, commands: ['dsh', ...(process.platform === 'darwin' ? ['/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh', join(homedir(), 'Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh')] : [])], acpArgs: ['acp'] },
  { id: 'zcode', name: 'ZCode', transport: 'zcode', supported: true, commands: ['zcode', 'zcode-app-cli', ...zcodeDesktopCliCandidates()], installHint: t('需要安装 ZCode 桌面端或 CLI（zcode），或配置可执行路径') },
  { id: 'antigravity', name: 'Antigravity', transport: 'acp', supported: true, commands: ['agy'], acpArgs: ['acp'] },
  { id: 'cursor', name: 'Cursor', transport: 'acp', supported: true, commands: ['cursor-agent', 'agent'], acpArgs: ['acp'], installHint: t('需要安装 Cursor CLI（cursor-agent / agent），或配置可执行路径') },
  { id: 'opencode', name: 'OpenCode', transport: 'acp', supported: true, commands: ['opencode', join(homedir(), '.opencode/bin/opencode')], acpArgs: ['acp'], installHint: t('需要安装 OpenCode CLI（opencode），或配置可执行路径') },
  { id: 'gemini', name: 'Gemini CLI', transport: 'acp', supported: true, commands: ['gemini'], acpArgs: ['--acp'], installHint: t('需要安装 @google/gemini-cli，或配置可执行路径') },
  { id: 'kimi', name: 'Kimi Code', transport: 'acp', supported: true, commands: ['kimi'], acpArgs: ['acp'], installHint: t('需要安装 @moonshot-ai/kimi-code，或配置可执行路径') },
  { id: 'codebuddy', name: 'CodeBuddy', transport: 'acp', supported: true, commands: ['codebuddy', 'cbc'], acpArgs: ['--acp'], installHint: t('需要安装 @tencent-ai/codebuddy-code，或配置可执行路径') },
  { id: 'trae', name: 'TRAE', transport: 'acp', supported: true, commands: ['traecli'], acpArgs: ['acp', 'serve'], installHint: t('需要安装 TRAE CLI 2.0（traecli），或配置可执行路径') },
  { id: 'qoder', name: 'Qoder', transport: 'acp', supported: true, commands: ['qodercli', 'qoder'], acpArgs: ['--acp'], installHint: t('需要安装 Qoder CLI（qodercli / qoder），或配置可执行路径') },
  { id: 'qoder-cn', name: 'Qoder CN', transport: 'acp', supported: true, commands: ['qoderclicn', 'qodercn'], acpArgs: ['--acp'], installHint: t('需要安装 Qoder CLI CN（qoderclicn / qodercn），或配置可执行路径') },
  { id: 'kiro', name: 'Kiro', transport: 'acp', supported: true, commands: ['kiro-cli'], acpArgs: ['acp', '--agent-engine=v3'], installHint: t('需要安装 Kiro CLI（kiro-cli），或配置可执行路径') },
  { id: 'omp', name: 'Oh My Pi', transport: 'acp', supported: true, commands: ['omp'], acpArgs: ['acp'], installHint: t('需要安装 Oh My Pi（omp），或配置可执行路径') },
  { id: 'hermes', name: 'Hermes', transport: 'acp', supported: true, commands: ['hermes'], acpArgs: ['acp'], installHint: t('需要安装 Hermes Agent（hermes），或配置可执行路径') },
  { id: 'mcode', name: 'MiniMax Code', transport: 'acp', supported: true, commands: ['mcode'], acpArgs: ['acp'], installHint: t('需要安装 @minimax-ai/code（mcode），或配置可执行路径') },
  { id: 'qwen-code', name: 'Qwen Code', transport: 'acp', supported: true, commands: ['qwen'], acpArgs: ['--acp'], installHint: t('需要安装 @qwen-code/qwen-code，或配置可执行路径') },
  { id: 'copilot', name: 'GitHub Copilot', transport: 'acp', supported: true, commands: ['copilot'], acpArgs: ['--acp'], installHint: t('需要安装 @github/copilot，或配置可执行路径') },
  { id: 'goose', name: 'Goose', transport: 'acp', supported: true, commands: ['goose'], acpArgs: ['acp'], installHint: t('需要安装 Goose CLI（goose），或配置可执行路径') },
  { id: 'kilo', name: 'Kilo CLI', transport: 'acp', supported: true, commands: ['kilo', 'kilocode'], acpArgs: ['acp'], installHint: t('需要安装 @kilocode/cli（kilo），或配置可执行路径') },
  { id: 'cline', name: 'Cline', transport: 'acp', supported: true, commands: ['cline'], acpArgs: ['--acp'], installHint: t('需要安装 Cline CLI（cline），或配置可执行路径') },
  { id: 'auggie', name: 'Auggie', transport: 'acp', supported: true, commands: ['auggie'], acpArgs: ['--acp'], installHint: t('需要安装 @augmentcode/auggie，或配置可执行路径') },
  { id: 'chatgpt', name: 'ChatGPT', transport: 'application', supported: false, commands: [] },
  { id: 'workbuddy', name: 'WorkBuddy', transport: 'acp', supported: true, commands: ['codebuddy', 'cbc', ...workbuddyDesktopCliCandidates('workbuddy')] },
  { id: 'workbuddy-ai', name: 'WorkBuddy AI', transport: 'acp', supported: true, commands: ['codebuddy', 'cbc', ...workbuddyDesktopCliCandidates('workbuddy-ai')] },
  { id: 'doubao', name: t('豆包'), transport: 'application', supported: false, commands: [] },
]
export function acpArgs(id: AgentId): string[] {
  const entry = catalog.find(agent => agent.id === id)
  return [...(entry?.acpArgs ?? ['acp'])]
}
export async function findExecutable(command: string): Promise<string | null> {
  const candidates = isAbsolute(command) ? [command] : runtimePath().split(delimiter).filter(Boolean).map(dir => join(dir, command))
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
    let detail = agent.supported ? (agent.installHint ?? t('未找到可执行程序')) : t('接入方式待验证')
    if (command && agent.supported) {
      try {
        const spec = agent.id === 'zcode'
          ? zcodeLaunchSpec(command, ['--version'])
          : (agent.id === 'workbuddy' || agent.id === 'workbuddy-ai')
            ? workbuddyLaunchSpec(command, ['--version'])
            : { command, args: ['--version'], env: {} }
        const result = await exec(spec.command, spec.args, { timeout: 5000, maxBuffer: 64 * 1024, windowsHide: true, env: { ...process.env, PATH: runtimePath(), ...spec.env } })
        version = result.stdout.trim().split('\n')[0]?.slice(0, 120) || null
        detail = t('使用本机 CLI 的登录与配置')
      }
      catch { detail = t('程序已找到，连接时验证协议版本') }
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
    if (agent.id === 'pi' && command) detail = t('Pi 1.7+；写文件和命令在 Kona 中确认，使用 Pi 自身的模型配置')
    if (agent.id === 'zcode' && command && isZcodeDesktopCli(command)) detail = t('ZCode 桌面端内置 CLI；使用本机 ZCode 登录与配置')
    if (agent.id === 'workbuddy' || agent.id === 'workbuddy-ai') detail = command
      ? isWorkbuddyDesktopCli(command) ? t('WorkBuddy 桌面端内置 CLI＋独立 WorkBuddy 账号；兼容客户端接口') : t('公开 CodeBuddy CLI＋独立 WorkBuddy 账号；兼容客户端接口')
      : t('需要安装 @tencent-ai/codebuddy-code 或 WorkBuddy 桌面端，或配置可执行路径')
    return { id: agent.id, name: agent.name, transport: agent.transport, supported: agent.supported, installed: command !== null, command, version, detail, probe, modelCheck }
  }))
}
export function agentId(value: string): AgentId {
  const found = catalog.find(agent => agent.id === value)
  if (!found) throw new Error(t('未知 Agent'))
  return found.id
}
