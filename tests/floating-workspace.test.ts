import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  clampFloatingBounds,
  defaultFloatingBounds,
  FLOATING_EDGE_MARGIN,
  FLOATING_MIN_HEIGHT,
  FLOATING_MIN_WIDTH,
  floatingStatusBarHeight,
} from '../src/renderer/src/floating-workspace'

describe('floating workspace geometry', () => {
  it('computes default bounds above desktop status bar', () => {
    const b = defaultFloatingBounds(1440, 900, 12)
    assert.ok(b.width >= 480 && b.width <= 780)
    assert.ok(b.height >= 380 && b.height <= 620)
    assert.ok(b.x >= FLOATING_EDGE_MARGIN)
    assert.ok(b.y >= 12)
    assert.ok(b.x + b.width <= 1440 - FLOATING_EDGE_MARGIN)
    assert.ok(b.y + b.height <= 900 - floatingStatusBarHeight(1440) - FLOATING_EDGE_MARGIN)
  })

  it('clamps oversized and out-of-range bounds inside viewport and macOS top inset', () => {
    const clamped = clampFloatingBounds({ x: -200, y: 0, width: 2000, height: 1500 }, 1200, 800, 38)
    assert.equal(clamped.x, FLOATING_EDGE_MARGIN)
    assert.equal(clamped.y, 38)
    assert.equal(clamped.width, 1200 - FLOATING_EDGE_MARGIN * 2)
    assert.equal(clamped.height, 800 - 34 - 38 - FLOATING_EDGE_MARGIN)
  })

  it('enforces minimum size when viewport allows and shrinks cleanly on tiny viewports', () => {
    const desktop = clampFloatingBounds({ x: 100, y: 100, width: 100, height: 100 }, 1280, 800, 12)
    assert.equal(desktop.width, FLOATING_MIN_WIDTH)
    assert.equal(desktop.height, FLOATING_MIN_HEIGHT)

    const tiny = clampFloatingBounds({ x: 500, y: 500, width: 400, height: 400 }, 360, 500, 12)
    assert.equal(tiny.x, FLOATING_EDGE_MARGIN)
    assert.equal(tiny.width, 360 - FLOATING_EDGE_MARGIN * 2)
    assert.ok(tiny.y + tiny.height <= 500 - 44 - FLOATING_EDGE_MARGIN)
  })
})
