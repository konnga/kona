// Inspect installed config files with the source worker. Never start an Agent/MCP.
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { AgentCapabilities } from '../src/service/agent-capabilities.ts'
const temporary = mkdtempSync(join(tmpdir(), 'kona-native-capabilities-')), service = new AgentCapabilities(temporary)
const digest = file => { try { return createHash('sha256').update(readFileSync(file)).digest('hex') } catch { return null } }
const result = { date: new Date().toISOString(), evidence: 'real installed config/Skill files; no runtime loading or MCP connection verified', passed: false, agents: [] }
try {
  for (const agentId of ['codex', 'claude', 'pi', 'dsh', 'antigravity', 'workbuddy', 'workbuddy-ai', 'zcode']) {
    const session = { id: `readonly-${agentId}`, agentId, cwd: resolve('.') }
    const first = await service.inspect(session, false), paths = [...new Set([...first.skills.map(x => x.path), ...first.sources.filter(x => x.kind === 'mcp').map(x => x.path)])], before = new Map(paths.map(file => [file, digest(file)]))
    const second = await service.inspect(session, false)
    let read = 0
    const skill = second.skills.find(x => !x.problem && x.hash && x.target)
    if (skill) { assert((await service.read(session, second.revision, skill.id)).text.length > 0); read++ }
    for (const [file, value] of before) assert.equal(digest(file), value)
    assert.equal(second.runtimeVerified, false)
    result.agents.push({ agentId, skillCount: second.skills.length, mcpCount: second.mcp.length, skillReadErrors: second.skills.filter(x => x.problem).length, sources: second.sources.length, sourceErrors: second.sources.filter(x => x.status === 'error').length, readBodies: read, truncated: second.truncated, policy: second.policy, provider: second.provider, unchangedFiles: before.size })
  }
  result.passed = true
} finally { await service.close(); rmSync(temporary, { recursive: true, force: true }); writeFileSync('.verification/capabilities-native.json', JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify(result, null, 2)) }
