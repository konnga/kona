import assert from 'node:assert/strict'
import test from 'node:test'
import { agentBrand, agentInitials, modelBrand } from '@kona/web/brand-identity'

test('usage sources resolve to their product or publisher, independently of model branding', () => {
  assert.equal(agentBrand('codex'), 'openai')
  assert.equal(agentBrand('Claude Code'), 'claude')
  assert.equal(agentBrand('AutoClaw'), 'zhipu')
  assert.equal(agentBrand('deveco'), 'huawei')
  assert.equal(agentBrand('CodeArts Agent'), 'huaweicloud')
  assert.equal(agentBrand('qwenwork'), 'qwen')
  assert.equal(modelBrand('openai/gpt-5'), 'openai')
  assert.equal(modelBrand('anthropic/claude-sonnet'), 'claude')
})

test('unbranded sources use initials from their display names', () => {
  assert.equal(agentBrand('KinetAios'), undefined)
  assert.equal(agentInitials('KinetAios'), 'KA')
  assert.equal(agentInitials('every-code'), 'EC')
  assert.equal(agentInitials('droid'), 'D')
  assert.equal(agentInitials('warp'), undefined)
  assert.equal(agentInitials('unknown'), undefined)
})
