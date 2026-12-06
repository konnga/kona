// Real configured Antigravity model. Only two short prompts and test-created
// native conversations; no request for file or external tool operations.
import { mkdtemp, mkdir, writeFile, rm, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes } from 'node:crypto'
import { findExecutable } from '../src/service/agents/catalog.ts'
import { verifyNativeRetention } from './verification/native-retention.mjs'

const command = await findExecutable(process.env.KONA_AGY_BINARY || 'agy')
if (!command) throw new Error('Installed Antigravity required')
const home = await realpath(await mkdtemp(join(tmpdir(), 'kona-agy-retention-'))), cwd = join(home, 'project')
await mkdir(cwd)
const token = `AGY_RETENTION_${randomBytes(4).toString('hex')}`
const report = { date: new Date().toISOString(), environment: 'real installed Antigravity and configured cloud model through Kona Manager; only test-created conversation', passed: false }
try {
  report.retention = await verifyNativeRetention({ command, cwd, home: join(home, 'kona'), agentId: 'antigravity', model: '', env: {}, timeoutMs: 60000, turns: [
    { prepare: () => {}, prompt: `Remember this token for the next turn: ${token}. Reply only SAVED. Do not use tools or read/change files.`, expected: ['SAVED'] },
    { prepare: () => {}, prompt: 'What token did I give you earlier? Reply only that token. Do not use tools or read/change files.', expected: [token] },
  ] })
  report.passed = true
  console.log('PASS: real Antigravity native replies are readable while the driver remains idle, retain context and survive backend restart without Kona transcript copies.')
} finally {
  await mkdir('.verification', { recursive: true }); await writeFile('.verification/antigravity-retention-live.json', JSON.stringify(report, null, 2))
  await rm(home, { recursive: true, force: true })
}
