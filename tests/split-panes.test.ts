import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clampOverlayWorkspaceWidth,
  MIN_PANE_PERCENT,
  normalizeSplitWeights,
  resizeSplitWeights,
} from '../src/renderer/src/split-panes.ts'

test('normalizeSplitWeights distributes evenly by default and enforces minimum bounds', () => {
  assert.deepEqual(normalizeSplitWeights(1), [100])
  assert.deepEqual(normalizeSplitWeights(2), [50, 50])

  const three = normalizeSplitWeights(3)
  assert.equal(three.length, 3)
  assert.ok(Math.abs(three.reduce((a, b) => a + b, 0) - 100) < 0.001)

  const clamped = normalizeSplitWeights(2, [5, 95])
  assert.ok(clamped[0]! >= MIN_PANE_PERCENT - 4)
  assert.ok(Math.abs(clamped[0]! + clamped[1]! - 100) < 0.001)
})

test('resizeSplitWeights shifts adjacent panes while clamping both sides to minPercent', () => {
  const widened = resizeSplitWeights([50, 50], 0, 15)
  assert.equal(Math.round(widened[0]!), 65)
  assert.equal(Math.round(widened[1]!), 35)

  const clamped = resizeSplitWeights([50, 50], 0, 45)
  assert.equal(Math.round(clamped[0]!), 100 - MIN_PANE_PERCENT)
  assert.equal(Math.round(clamped[1]!), MIN_PANE_PERCENT)

  const three = resizeSplitWeights([34, 33, 33], 1, -10)
  assert.equal(Math.round(three[0]!), 34)
  assert.equal(Math.round(three[1]!), 23)
  assert.equal(Math.round(three[2]!), 43)
})

test('clampOverlayWorkspaceWidth respects minimum width and container upper cap', () => {
  assert.equal(clampOverlayWorkspaceWidth(200, 1200), 420)
  assert.equal(clampOverlayWorkspaceWidth(700, 1200), 700)
  assert.equal(clampOverlayWorkspaceWidth(1180, 1200), 1104)
  assert.equal(clampOverlayWorkspaceWidth(500, 380), 350)
})
