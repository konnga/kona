import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import type { UsageContext } from './agent-usage'

// A login pause may be lifted by a native credential-file/keychain change.
// Read filesystem metadata only; neither credential bytes nor paths leave the service.
export async function usageCredentialStamp(context: UsageContext): Promise<string> {
  const env = { ...process.env, ...await context.environment() }, home = homedir()
  const files = context.agent.id === 'codex' ? [join(env.CODEX_HOME || join(home, '.codex'), 'auth.json')]
    : context.agent.id === 'claude' ? [join(env.CLAUDE_CONFIG_DIR || join(home, '.claude'), '.credentials.json')]
    : context.agent.id === 'dsh' ? [join(env.DSH_HOME || join(home, '.dsh'), '.credentials.yaml'), ...(env.DSH_HOME ? [] : [join(env.DEEPSEEK_HOME || join(home, '.deepseek'), 'credentials.json'), join(env.DEEPSEEK_HOME || join(home, '.deepseek'), 'auth.json'), join(env.OPENCODE_HOME || (process.platform === 'darwin' ? join(home, 'Library/Application Support/opencode') : process.platform === 'win32' ? join(env.APPDATA || join(home, 'AppData/Roaming'), 'opencode') : join(env.XDG_DATA_HOME || join(home, '.local/share'), 'opencode')), 'auth.json')])]
    : [join(home, '.gemini', 'antigravity-cli', 'antigravity-oauth-token')]
  if (process.platform === 'darwin') files.push(join(home, 'Library', 'Keychains', 'login.keychain-db'))
  const values = await Promise.all(files.map(async path => {
    try { const info = await stat(path); return [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs] } catch { return null }
  }))
  return createHash('sha256').update(JSON.stringify(values)).digest('hex')
}
