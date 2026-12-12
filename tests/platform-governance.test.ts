import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_APPROVAL_POLICY,
  agentCapabilitySummary,
  diagnoseAgentHealth,
  evaluateApprovalPolicy,
  type ApprovalPolicy,
} from '../src/shared/platform-governance'
import { parseReviewVerdict } from '../src/shared/orchestration'
import type { AgentInfo } from '../src/shared/protocol'

test('evaluateApprovalPolicy respects strict, readonly, balanced, blocked patterns, and project overrides', () => {
  const strict: ApprovalPolicy = { ...DEFAULT_APPROVAL_POLICY, mode: 'strict' }
  assert.equal(evaluateApprovalPolicy(strict, 'p1', 'Run command', 'git status'), 'ask')

  const readonly: ApprovalPolicy = { ...DEFAULT_APPROVAL_POLICY, mode: 'readonly' }
  assert.equal(evaluateApprovalPolicy(readonly, 'p1', 'Run command', 'git status'), 'auto-allow')
  assert.equal(evaluateApprovalPolicy(readonly, 'p1', 'Run command', 'pnpm test'), 'ask')

  const balanced: ApprovalPolicy = {
    ...DEFAULT_APPROVAL_POLICY,
    mode: 'balanced',
    perProject: { p2: { mode: 'strict' } },
  }
  assert.equal(evaluateApprovalPolicy(balanced, 'p1', 'Run command', 'pnpm typecheck'), 'auto-allow')
  assert.equal(evaluateApprovalPolicy(balanced, 'p1', 'Run command', 'git push origin main'), 'ask')
  assert.equal(evaluateApprovalPolicy(balanced, 'p1', 'Run command', 'rm -rf ./dist'), 'ask')
  assert.equal(evaluateApprovalPolicy(balanced, 'p2', 'Run command', 'pnpm typecheck'), 'ask')
})

test('agentCapabilitySummary and diagnoseAgentHealth surface accurate badges and status', () => {
  const base: AgentInfo = {
    id: 'codex',
    name: 'Codex',
    command: '/usr/local/bin/codex',
    version: '1.2.3',
    installed: true,
    supported: true,
    detail: '',
    probe: null,
    transport: 'codex',
  }
  const caps = agentCapabilitySummary(base)
  assert.equal(caps.nativeHistory, true)
  assert.equal(caps.modelCatalog, true)
  assert.equal(caps.worktreeParallel, true)
  assert.ok(caps.badges.includes('MCP'))

  assert.equal(diagnoseAgentHealth(base).status, 'ready')
  assert.equal(diagnoseAgentHealth({ ...base, installed: false }).status, 'missing')
  assert.equal(diagnoseAgentHealth({ ...base, probe: { status: 'failed', checkedAt: 1, detail: 'bad' } }).status, 'probe-failed')
  assert.equal(diagnoseAgentHealth({ ...base, modelCheck: { status: 'failed', checkedAt: 1, detail: 'quota' } }).status, 'model-failed')
})

test('parseReviewVerdict parses approve and changes verdicts accurately', () => {
  assert.equal(parseReviewVerdict('整体方案清晰。\n\n结论：通过'), 'approve')
  assert.equal(parseReviewVerdict('边界条件遗漏。\n结论：需修改'), 'changes')
  assert.equal(parseReviewVerdict('无明确结论时默认要求修改'), 'changes')
})
