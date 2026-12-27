import type { TreeNode } from '@buddy-ui/vue'

export interface NavigationFlatRow {
  id: string
  level: number
  branch: boolean
  parentIndex: number | null
  /** Exclusive row index where this row's expanded subtree ends. */
  endIndex: number
}

export interface NavigationStickyEntry {
  id: string
  index: number
  level: number
  slot: number
}

export interface NavigationStickyState {
  entries: NavigationStickyEntry[]
  lastShift: number
  height: number
}

const EMPTY_STICKY: NavigationStickyState = { entries: [], lastShift: 0, height: 0 }

/** Flatten visible (expanded) tree nodes in render order with exclusive subtree end bounds. */
export function flattenNavigationTree(
  items: readonly TreeNode[],
  expandedIds: ReadonlySet<string>,
  isBranch: (id: string) => boolean,
): NavigationFlatRow[] {
  const rows: NavigationFlatRow[] = []
  function visit(nodes: readonly TreeNode[], level: number, parentIndex: number | null) {
    for (const node of nodes) {
      const index = rows.length
      const branch = isBranch(node.id)
      const entry: NavigationFlatRow = { id: node.id, level, branch, parentIndex, endIndex: index + 1 }
      rows.push(entry)
      if (branch && expandedIds.has(node.id) && node.children?.length) {
        visit(node.children, level + 1, index)
      }
      entry.endIndex = rows.length
    }
  }
  visit(items, 0, null)
  return rows
}

function enclosingBranch(rows: readonly NavigationFlatRow[], rowIndex: number, level: number, parentIndex: number | null): { row: NavigationFlatRow; index: number } | null {
  let cursor = rows[rowIndex]
  let idx = rowIndex
  while (cursor) {
    if (cursor.branch && cursor.level === level && cursor.parentIndex === parentIndex) {
      return { row: cursor, index: idx }
    }
    if (cursor.parentIndex === null) break
    idx = cursor.parentIndex
    cursor = rows[idx]
  }
  return null
}

/**
 * Exact descendant-aware sticky state for Project (slot 0) and Agent (slot 1).
 * A branch only sticks while its own children remain below the sticky slot, and
 * slides completely out by the time the next sibling arrives at the slot edge.
 */
export function computeNavigationSticky(
  rows: readonly NavigationFlatRow[],
  scrollTop: number,
  rowHeight: number,
  viewportHeight: number,
  maxLines = 2,
): NavigationStickyState {
  if (!rows.length || scrollTop <= 0 || rowHeight <= 0 || maxLines <= 0) return EMPTY_STICKY
  const limit = Math.min(maxLines, viewportHeight > 0 ? Math.max(1, Math.floor((viewportHeight * 0.35) / rowHeight)) : maxLines)
  const firstIdx = Math.floor(scrollTop / rowHeight)
  if (firstIdx < 0 || firstIdx >= rows.length) return EMPTY_STICKY

  const projectMatch = enclosingBranch(rows, firstIdx, 0, null)
  if (!projectMatch) return EMPTY_STICKY
  const { row: project, index: pStart } = projectMatch
  const pEnd = project.endIndex
  const pTop = pStart * rowHeight
  const pBottom = pEnd * rowHeight
  if (pEnd <= pStart + 1 || scrollTop <= pTop || pBottom <= scrollTop) return EMPTY_STICKY

  const entries: NavigationStickyEntry[] = [{ id: project.id, index: pStart, level: 0, slot: 0 }]
  if (pBottom < scrollTop + rowHeight) {
    const lastShift = pBottom - (scrollTop + rowHeight)
    return { entries, lastShift, height: Math.max(0, rowHeight + lastShift) }
  }

  if (limit >= 2) {
    const slotTop = scrollTop + rowHeight
    const secondIdx = Math.floor(slotTop / rowHeight)
    if (secondIdx >= 0 && secondIdx < rows.length) {
      const agentMatch = enclosingBranch(rows, secondIdx, 1, pStart)
      if (agentMatch) {
        const { row: agent, index: aStart } = agentMatch
        const aEnd = agent.endIndex
        const aTop = aStart * rowHeight
        const aBottom = aEnd * rowHeight
        if (aEnd > aStart + 1 && slotTop > aTop && aBottom > slotTop) {
          entries.push({ id: agent.id, index: aStart, level: 1, slot: 1 })
          if (aBottom < slotTop + rowHeight) {
            const lastShift = aBottom - (slotTop + rowHeight)
            return { entries, lastShift, height: Math.max(0, 2 * rowHeight + lastShift) }
          }
        }
      }
    }
  }

  return { entries, lastShift: 0, height: entries.length * rowHeight }
}
