import test from 'node:test'
import assert from 'node:assert/strict'
import type { TreeNode } from '@buddy-ui/vue'
import { computeNavigationSticky, flattenNavigationTree } from '@kona/web/session-navigation-sticky'

const tree: TreeNode[] = [
  {
    id: 'project:skill-buddy',
    label: 'skill-buddy',
    children: [
      {
        id: 'agent:skill-buddy:dsh',
        label: 'DeepSeek Harness',
        children: [
          { id: 's1', label: 's1' },
          { id: 's2', label: 's2' },
        ],
      },
      {
        id: 'agent:skill-buddy:wb',
        label: 'WorkBuddy',
        children: [
          { id: 's3', label: 's3' },
        ],
      },
    ],
  },
  {
    id: 'project:kona',
    label: 'kona',
    children: [
      {
        id: 'agent:kona:codex',
        label: 'Codex',
        children: [
          { id: 'k1', label: 'k1' },
          { id: 'k2', label: 'k2' },
          { id: 'k3', label: 'k3' },
        ],
      },
    ],
  },
]

const isBranch = (id: string) => id.startsWith('project:') || id.startsWith('agent:')
const expanded = new Set(['project:skill-buddy', 'agent:skill-buddy:dsh', 'agent:skill-buddy:wb', 'project:kona', 'agent:kona:codex'])
const rows = flattenNavigationTree(tree, expanded, isBranch)
// Indices:
// 0: skill-buddy (endIndex 6)
// 1: dsh (endIndex 4)
// 2: s1
// 3: s2
// 4: wb (endIndex 6)
// 5: s3
// 6: kona (endIndex 11)
// 7: codex (endIndex 11)
// 8: k1, 9: k2, 10: k3

test('computeNavigationSticky sticks only while children remain and never lingers above the next project', () => {
  const rowH = 40
  const vpH = 480

  assert.deepEqual(computeNavigationSticky(rows, 0, rowH, vpH), { entries: [], lastShift: 0, height: 0 })

  // Inside skill-buddy -> dsh -> s1 (scrollTop 60): both project and agent stick.
  const mid = computeNavigationSticky(rows, 60, rowH, vpH)
  assert.deepEqual(mid.entries.map(e => e.id), ['project:skill-buddy', 'agent:skill-buddy:dsh'])
  assert.equal(mid.lastShift, 0)
  assert.equal(mid.height, 80)

  // As skill-buddy's last child (s3, row 5, bottom 240) scrolls out (scrollTop 220):
  // skill-buddy smoothly shifts up by -20px and wb is already gone.
  const exiting = computeNavigationSticky(rows, 220, rowH, vpH)
  assert.deepEqual(exiting.entries.map(e => e.id), ['project:skill-buddy'])
  assert.equal(exiting.lastShift, -20)
  assert.equal(exiting.height, 20)

  // Exactly when kona starts right at top (scrollTop = 6 * 40 = 240):
  // ZERO sticky headers — skill-buddy never lingers above kona.
  assert.deepEqual(computeNavigationSticky(rows, 240, rowH, vpH), { entries: [], lastShift: 0, height: 0 })

  // Scrolling 10px past kona's top (scrollTop = 250): kona (row 6, 240..280) is past y=0
  // and codex (row 7, 280..320) is already 10px past y=40, so both stick cleanly together.
  const intoKona = computeNavigationSticky(rows, 250, rowH, vpH)
  assert.deepEqual(intoKona.entries.map(e => e.id), ['project:kona', 'agent:kona:codex'])
  assert.equal(intoKona.height, 80)

  // Inside kona -> codex sessions (scrollTop = 310): kona + codex stick together.
  const konaCodex = computeNavigationSticky(rows, 310, rowH, vpH)
  assert.deepEqual(konaCodex.entries.map(e => e.id), ['project:kona', 'agent:kona:codex'])
  assert.equal(konaCodex.lastShift, 0)
  assert.equal(konaCodex.height, 80)
})

test('collapsed branches never stick', () => {
  const collapsed = new Set(['project:kona'])
  const flat = flattenNavigationTree(tree, collapsed, isBranch)
  // 0: skill-buddy (collapsed, endIndex 1), 1: kona (endIndex 3), 2: codex (collapsed, endIndex 3)
  assert.equal(flat[0]!.endIndex, 1)
  assert.deepEqual(computeNavigationSticky(flat, 10, 40, 480), { entries: [], lastShift: 0, height: 0 })
  // Only kona sticks; collapsed codex has no visible children so it never sticks.
  assert.deepEqual(computeNavigationSticky(flat, 60, 40, 480).entries.map(e => e.id), ['project:kona'])
})
