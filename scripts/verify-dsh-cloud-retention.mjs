// Real configured DSH cloud model. Only new temporary-project chats; no tool operations.
import { mkdtemp, mkdir, writeFile, rm, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes } from 'node:crypto'
import { findExecutable } from '../src/service/agents/catalog.ts'
import { verifyNativeRetention } from './verification/native-retention.mjs'
const home = await realpath(await mkdtemp(join(tmpdir(), 'kona-dsh-cloud-'))), cwd = join(home, 'project')
await mkdir(cwd)
const report = { date: new Date().toISOString(), environment: 'installed DSH and configured cloud model; no synthetic model; only test-created conversation', passed: false }
try {
  const command = await findExecutable(process.env.KONA_DSH_BINARY || '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh')
  if (!command) throw new Error('Installed DSH is required')
  const token = `DSH_RETENTION_${randomBytes(4).toString('hex')}`
  report.retention = await verifyNativeRetention({ command, cwd, home: join(home, 'kona'), agentId: 'dsh', model: '', env: {}, timeoutMs: 60000, onFailure: detail => {
    const text = detail.items.filter(item => item.state === 'error').map(item => item.title + ' ' + item.text).join(' ')
    report.failure = { category: /auth|api.?key|login|credential|登录|密钥|401|403/i.test(text) ? 'credentials' : /quota|balance|billing|额度|余额|402/i.test(text) ? 'quota' : /timeout|connect|network|fetch|连接|超时/i.test(text) ? 'network' : 'runtime', httpStatus: text.match(/\b(?:400|401|402|403|404|429|500|502|503)\b/)?.[0] ?? null }
  }, turns: [
    { prepare: () => {}, prompt: `Remember this token for the next turn: ${token}. Reply only SAVED. Do not use tools or read/change files.`, expected: ['SAVED'] },
    { prepare: () => {}, prompt: 'What token did I give you earlier? Reply only that token. Do not use tools or read/change files.', expected: [token] },
  ] })
  report.passed = true
  console.log('PASS: real DSH cloud replies, native retention and backend restart.')
} catch (error) { report.error = String(error); throw error }
finally { await mkdir('.verification', { recursive: true }); await writeFile('.verification/dsh-retention-cloud.json', JSON.stringify(report, null, 2)); await rm(home, { recursive: true, force: true }) }
