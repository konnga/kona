// Explicit real configured model calls. No account settings are changed.
import { mkdtemp, mkdir, rm, writeFile, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { checkDefaultModel } from '@kona/service/agents/model-check'
import { agentCommandCandidates, findExecutable, catalog } from '@kona/service/agents/catalog'
const selected = (process.env.KONA_CHECK_AGENTS || 'codex,antigravity').split(',')
if (selected.some(id => !catalog.some(agent => agent.id === id && agent.supported))) throw new Error('Unknown executable Agent')
const home = await realpath(await mkdtemp(join(tmpdir(), 'kona-real-model-check-'))), reports = []
try {
  for (const id of selected) {
    const agent = catalog.find(agent => agent.id === id)
    let command
    for (const candidate of agentCommandCandidates(agent)) { command = await findExecutable(candidate); if (command) break }
    if (!command) { reports.push({ id, installed: false, passed: false }); continue }
    const cwd = join(home, id); await mkdir(cwd)
    const version = (await promisify(execFile)(command, ['--version'], { timeout: 5000, maxBuffer: 65536 })).stdout.trim().split('\n')[0]
    const result = await checkDefaultModel(id, { command, cwd, nativeId: null, model: '' }, new AbortController().signal)
    reports.push({ id, version, installed: true, result, passed: result.status === 'passed' })
    console.log(JSON.stringify(reports.at(-1)))
  }
} finally {
  await writeFile('.verification/model-check-live.json', JSON.stringify({ date: new Date().toISOString(), evidence: 'real installed Agents with their configured default model; no model or protocol fixture', reports, passed: reports.every(report => report.passed) }, null, 2))
  await rm(home, { recursive: true, force: true })
}
if (reports.some(report => !report.passed)) process.exitCode = 1
