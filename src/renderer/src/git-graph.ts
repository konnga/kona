import type { GitCommit, GitRepository } from '../../shared/git-history'

export interface GitGraphEdge {
  fromCol: number
  toCol: number
  color: number
}

export interface GitGraphRow {
  oid: string
  col: number
  color: number
  nodeKind: 'head' | 'merge' | 'normal'
  topEdges: GitGraphEdge[]
  bottomEdges: GitGraphEdge[]
}

export interface GitGraphLayout {
  rows: GitGraphRow[]
  maxCols: number
  laneWidth: number
  padX: number
  width: number
}

export interface CommitRefBadge {
  key: string
  label: string
  kind: 'head' | 'current' | 'local' | 'remote' | 'tag'
  worktree?: boolean
}

interface LaneSlot {
  oid: string
  color: number
}

const SECONDARY_COLORS = 5

function pickSecondaryColor(active: Set<number>, cursor: { next: number }): number {
  for (let offset = 0; offset < SECONDARY_COLORS; offset++) {
    const candidate = ((cursor.next + offset) % SECONDARY_COLORS) + 1
    if (!active.has(candidate)) {
      cursor.next = (cursor.next + offset + 1) % SECONDARY_COLORS
      return candidate
    }
  }
  const fallback = (cursor.next % SECONDARY_COLORS) + 1
  cursor.next = (cursor.next + 1) % SECONDARY_COLORS
  return fallback
}

function edgePriority(edge: GitGraphEdge): number {
  if (edge.color === 0 && edge.fromCol === edge.toCol) return 3
  if (edge.color === 0) return 2
  if (edge.fromCol === edge.toCol) return 1
  return 0
}

function sortEdges(edges: GitGraphEdge[]): GitGraphEdge[] {
  return edges.sort((a, b) => edgePriority(a) - edgePriority(b))
}

function activeColorSet(lanes: (LaneSlot | null)[]): Set<number> {
  const colors = new Set<number>()
  for (const slot of lanes) {
    if (slot) colors.add(slot.color)
  }
  return colors
}

export function buildGitGraph(commits: readonly GitCommit[], headOid: string | null): GitGraphLayout {
  if (!commits.length) {
    return { rows: [], maxCols: 1, laneWidth: 14, padX: 10, width: 20 }
  }

  let lanes: (LaneSlot | null)[] = []
  const cursor = { next: 0 }
  const rows: GitGraphRow[] = []
  let maxCols = 1
  let primaryAssigned = false

  for (const commit of commits) {
    const before = lanes.slice()
    const matchingCols: number[] = []
    for (let k = 0; k < before.length; k++) {
      if (before[k]?.oid === commit.oid) matchingCols.push(k)
    }

    let col: number
    let color: number
    if (matchingCols.length > 0) {
      col = matchingCols[0]!
      color = before[col]!.color
    } else {
      const freeCol = before.findIndex(slot => slot === null)
      col = freeCol >= 0 ? freeCol : before.length
      const used = activeColorSet(before)
      if ((!primaryAssigned && col === 0) || (commit.oid === headOid && !used.has(0))) {
        color = 0
        primaryAssigned = true
      } else {
        color = pickSecondaryColor(used, cursor)
      }
    }

    const topEdges: GitGraphEdge[] = []
    for (let k = 0; k < before.length; k++) {
      const slot = before[k]
      if (!slot) continue
      if (slot.oid === commit.oid) {
        topEdges.push({ fromCol: k, toCol: col, color: slot.color })
      } else {
        topEdges.push({ fromCol: k, toCol: k, color: slot.color })
      }
    }

    const after: (LaneSlot | null)[] = before.map((slot, k) => {
      if (!slot || k === col || slot.oid === commit.oid) return null
      return slot
    })
    while (after.length <= col) after.push(null)

    const uniqueParents: string[] = []
    for (const parent of commit.parents) {
      if (!uniqueParents.includes(parent)) uniqueParents.push(parent)
    }

    const outgoing: { toSlot: number; color: number }[] = []
    uniqueParents.forEach((parentOid, index) => {
      if (index === 0) {
        after[col] = { oid: parentOid, color }
        outgoing.push({ toSlot: col, color })
        return
      }

      const existingIdx = after.findIndex(slot => slot?.oid === parentOid)
      if (existingIdx >= 0) {
        outgoing.push({ toSlot: existingIdx, color: after[existingIdx]!.color })
        return
      }

      let targetSlot = -1
      for (let k = col + 1; k < after.length; k++) {
        if (after[k] === null) {
          targetSlot = k
          break
        }
      }
      if (targetSlot < 0) {
        const anyFree = after.findIndex(slot => slot === null)
        targetSlot = anyFree >= 0 ? anyFree : after.length
      }
      const branchColor = pickSecondaryColor(activeColorSet(after), cursor)
      after[targetSlot] = { oid: parentOid, color: branchColor }
      outgoing.push({ toSlot: targetSlot, color: branchColor })
    })

    const nextLanes: LaneSlot[] = []
    const slotToNextCol = new Map<number, number>()
    for (let k = 0; k < after.length; k++) {
      const slot = after[k]
      if (!slot) continue
      slotToNextCol.set(k, nextLanes.length)
      nextLanes.push(slot)
    }

    const bottomEdges: GitGraphEdge[] = []
    for (let k = 0; k < before.length; k++) {
      const slot = before[k]
      if (!slot || k === col || slot.oid === commit.oid) continue
      const toCol = slotToNextCol.get(k)
      if (toCol !== undefined) {
        bottomEdges.push({ fromCol: k, toCol, color: slot.color })
      }
    }
    for (const edge of outgoing) {
      const toCol = slotToNextCol.get(edge.toSlot)
      if (toCol !== undefined) {
        bottomEdges.push({ fromCol: col, toCol, color: edge.color })
      }
    }

    const rowMaxCol = Math.max(
      col + 1,
      before.length,
      nextLanes.length,
      ...topEdges.map(edge => Math.max(edge.fromCol, edge.toCol) + 1),
      ...bottomEdges.map(edge => Math.max(edge.fromCol, edge.toCol) + 1),
    )
    if (rowMaxCol > maxCols) maxCols = rowMaxCol

    const nodeKind: GitGraphRow['nodeKind'] =
      commit.oid === headOid ? 'head' : commit.parents.length > 1 ? 'merge' : 'normal'

    rows.push({
      oid: commit.oid,
      col,
      color,
      nodeKind,
      topEdges: sortEdges(topEdges),
      bottomEdges: sortEdges(bottomEdges),
    })

    lanes = nextLanes
  }

  const laneWidth = maxCols > 6 ? 11 : 14
  const padX = maxCols > 6 ? 8 : 10
  const width = Math.max(20, (maxCols - 1) * laneWidth + padX * 2)

  return { rows, maxCols, laneWidth, padX, width }
}

export function graphColX(col: number, layout: GitGraphLayout): number {
  return layout.padX + col * layout.laneWidth
}

export function topEdgePath(edge: GitGraphEdge, layout: GitGraphLayout, nodeY = 20): string {
  const x1 = graphColX(edge.fromCol, layout)
  const x2 = graphColX(edge.toCol, layout)
  if (x1 === x2) return `M ${x1} 0 L ${x1} ${nodeY}`
  return `M ${x1} 0 C ${x1} ${(nodeY * 0.58).toFixed(1)}, ${x2} ${(nodeY * 0.42).toFixed(1)}, ${x2} ${nodeY}`
}

export function bottomEdgePath(edge: GitGraphEdge, layout: GitGraphLayout, height = 40): string {
  const x1 = graphColX(edge.fromCol, layout)
  const x2 = graphColX(edge.toCol, layout)
  if (x1 === x2) return `M ${x1} 0 L ${x1} ${height}`
  return `M ${x1} 0 C ${x1} ${(height * 0.55).toFixed(1)}, ${x2} ${(height * 0.45).toFixed(1)}, ${x2} ${height}`
}

export function buildCommitRefs(repository: GitRepository | null): Map<string, CommitRefBadge[]> {
  const map = new Map<string, CommitRefBadge[]>()
  if (!repository?.isGit) return map

  const push = (oid: string, badge: CommitRefBadge) => {
    const list = map.get(oid)
    if (list) list.push(badge)
    else map.set(oid, [badge])
  }

  if (repository.head && !repository.currentRef) {
    push(repository.head, { key: 'HEAD', label: 'HEAD', kind: 'head' })
  }

  const ordered = [...repository.branches].sort((a, b) => {
    const rank = (branch: typeof a) => {
      if (branch.ref === repository.currentRef) return 0
      if (!branch.remote) return 1
      return 2
    }
    const diff = rank(a) - rank(b)
    return diff !== 0 ? diff : a.name.localeCompare(b.name)
  })

  for (const branch of ordered) {
    const extraWorktree = branch.worktrees.some(dir => dir !== repository.root)
    if (branch.ref === repository.currentRef) {
      push(branch.oid, { key: branch.ref, label: branch.name, kind: 'current' })
    } else if (!branch.remote) {
      push(branch.oid, {
        key: branch.ref,
        label: branch.name,
        kind: 'local',
        ...(extraWorktree ? { worktree: true } : {}),
      })
    } else {
      push(branch.oid, { key: branch.ref, label: branch.name, kind: 'remote' })
    }
  }

  for (const tag of repository.tags ?? []) {
    push(tag.oid, { key: tag.ref, label: tag.name, kind: 'tag' })
  }

  return map
}
