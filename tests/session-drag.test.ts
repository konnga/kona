import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSessionDropTarget } from '../src/renderer/src/session-drag.ts'

const container = { left: 240, top: 0, width: 1000, height: 800 }

test('resolveSessionDropTarget returns null outside the conversation container', () => {
  assert.equal(resolveSessionDropTarget(100, 300, container, [], 1), null)
  assert.equal(resolveSessionDropTarget(200, 900, container, [], 1), null)
})

test('resolveSessionDropTarget auto-splits left or right in single-pane mode', () => {
  const left = resolveSessionDropTarget(400, 300, container, [], 1)
  assert.ok(left)
  assert.equal(left.mode, 'split')
  assert.equal(left.insertIndex, 0)
  assert.equal(left.preview.left, 8)

  const right = resolveSessionDropTarget(900, 300, container, [], 1)
  assert.ok(right)
  assert.equal(right.mode, 'split')
  assert.equal(right.insertIndex, 1)
  assert.ok(right.preview.left > 400)
})

test('resolveSessionDropTarget splits on pane edges and replaces on pane center in 2-pane mode', () => {
  const panes = [
    { left: 248, top: 8, width: 488, height: 784 },
    { left: 744, top: 8, width: 488, height: 784 },
  ]

  const leftEdge = resolveSessionDropTarget(280, 300, container, panes, 2)
  assert.equal(leftEdge?.mode, 'split')
  assert.equal(leftEdge?.insertIndex, 0)

  const centerLeft = resolveSessionDropTarget(480, 300, container, panes, 2)
  assert.equal(centerLeft?.mode, 'replace')
  assert.equal(centerLeft?.paneIndex, 0)

  const rightEdgeOfFirst = resolveSessionDropTarget(700, 300, container, panes, 2)
  assert.equal(rightEdgeOfFirst?.mode, 'split')
  assert.equal(rightEdgeOfFirst?.insertIndex, 1)

  const rightEdgeOfSecond = resolveSessionDropTarget(1180, 300, container, panes, 2)
  assert.equal(rightEdgeOfSecond?.mode, 'split')
  assert.equal(rightEdgeOfSecond?.insertIndex, 2)
})

test('resolveSessionDropTarget only offers replace when already at max 3 panes', () => {
  const panes = [
    { left: 248, top: 8, width: 320, height: 784 },
    { left: 576, top: 8, width: 320, height: 784 },
    { left: 904, top: 8, width: 320, height: 784 },
  ]

  const target = resolveSessionDropTarget(1200, 300, container, panes, 3)
  assert.equal(target?.mode, 'replace')
  assert.equal(target?.paneIndex, 2)
})
