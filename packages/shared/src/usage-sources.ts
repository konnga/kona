import { t, liveI18n } from './i18n'
// Usage sources are independent of the set of Agents that Kona can execute.
export const USAGE_SOURCES = ["claude", "codex", "cursor", "qoder", "trae", "gemini", "opencode", "deveco", "copilot", "antigravity", "openclaw", "autoclaw", "hermes", "zcode", "dsh", "kinetaios", "pi", "pi-desktop", "kimi", "roocode", "droid", "kiro", "cline", "amp", "qwen", "codebuddy", "workbuddy", "grok", "mimo", "every-code", "omp", "kilo-cli", "kilocode", "goose", "qwenwork", "command-code", "minimax-code", "teleagent", "codearts-agent"] as const
export type UsageSourceId = typeof USAGE_SOURCES[number] | 'workbuddy-ai'
const USAGE_SOURCE_ALIASES: Readonly<Record<string, string>> = {
  'qwen-code': 'qwen',
  mcode: 'minimax-code',
  kilo: 'kilo-cli',
}
export function canonicalUsageAgent(agent: string): string {
  return Object.hasOwn(USAGE_SOURCE_ALIASES, agent) ? USAGE_SOURCE_ALIASES[agent]! : agent
}
export const USAGE_SOURCE_LABELS: Record<string, string> = liveI18n(() => ({
  "cursor": "Cursor",
  "qoder": "Qoder",
  "trae": "Trae",
  "gemini": "Gemini CLI",
  "opencode": "OpenCode",
  "deveco": "DevEco Code",
  "copilot": "GitHub Copilot",
  "openclaw": "OpenClaw",
  "autoclaw": "AutoClaw",
  "hermes": "Hermes",
  "kinetaios": "KinetAios",
  "pi-desktop": "Pi Desktop",
  "kimi": "Kimi",
  "roocode": "Roo Code",
  "droid": "Droid",
  "kiro": "Kiro",
  "cline": "Cline",
  "amp": "Amp",
  "qwen": "Qwen Code",
  "codebuddy": "CodeBuddy",
  "grok": "Grok Build",
  "mimo": "MiMo",
  "every-code": "Every Code",
  "omp": "Oh My Pi",
  "kilo-cli": "Kilo CLI",
  "kilocode": "Kilo Code",
  "goose": "Goose",
  "qwenwork": "Qwen Work",
  "command-code": "Command Code",
  "minimax-code": "MiniMax Code",
  "teleagent": "TeleAgent",
  "codearts-agent": "CodeArts Agent",
  "claude": "Claude Code",
  "codex": "Codex",
  "pi": "Pi",
  "dsh": "DeepSeek Harness",
  "workbuddy": "WorkBuddy",
  "workbuddy-ai": t('WorkBuddy 国际版'),
  "zcode": "ZCode",
  "antigravity": "Antigravity"
}))
