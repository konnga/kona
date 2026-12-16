import { conversationIdentity, type ConversationEntry } from './conversation-presentation'

export function entryIdentity(entry: ConversationEntry) {
  if ('turn' in entry) return entry.id
  return conversationIdentity('item' in entry ? entry.item : entry.process[0]!.item)
}

// IPC snapshots replace even unchanged objects. Compare only mounted, plain data entries.
function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => sameData(item, b[i]))
  if (Array.isArray(b)) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key)
    && sameData((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
}

export function hasPending(entry: ConversationEntry): boolean {
  if ('item' in entry) return entry.item.state === 'pending' && !!entry.item.requestId
  return 'turn' in entry && entry.visible.some(hasPending)
}

function estimatedHeight(entry: ConversationEntry): number {
  if ('turn' in entry) return 192
  if ('process' in entry || entry.item.kind === 'tool') return 40
  const base = entry.item.kind === 'user' ? 80 : 112
  return base + Math.min(480, Math.floor(entry.item.text.length / 60) * 24)
}

/** Offsets include the gap after each row. Measurements belong to identities, not page indexes. */
export function conversationLayout(entries: readonly ConversationEntry[], heights: ReadonlyMap<string, number>, gap: number) {
  const offsets = new Float64Array(entries.length + 1)
  const indexes = new Map<string, number>()
  const pending: number[] = []
  entries.forEach((entry, index) => {
    indexes.set(entry.id, index)
    if (hasPending(entry)) pending.push(index)
    offsets[index + 1] = offsets[index]! + (heights.get(entry.id) ?? estimatedHeight(entry)) + gap
  })
  const total = Math.max(0, offsets[entries.length]! - gap)
  function indexAt(y: number) {
    let low = 0, high = entries.length - 1
    while (low < high) {
      const mid = (low + high) >>> 1
      if (offsets[mid + 1]! - gap <= y) low = mid + 1
      else high = mid
    }
    return high
  }
  function range(top: number, height: number) {
    const buffer = Math.max(400, Math.min(height, 1200))
    return {
      start: Math.max(0, indexAt(top - buffer) - 1),
      end: Math.min(entries.length, indexAt(top + height + buffer) + 2),
    }
  }
  return { entries, offsets, indexes, pending, total, indexAt, range }
}

export type ConversationLayout = ReturnType<typeof conversationLayout>
export interface ConversationSelection { first: string; last: string }

/** Retain disjoint interactive rows without mounting the entire gap between them and the viewport. */
export function conversationSlots(layout: ConversationLayout, start: number, end: number, retained: readonly string[], previous?: ReadonlyMap<string, ConversationEntry>, selection?: ConversationSelection) {
  const indexes = new Set(layout.pending)
  for (let index = start; index < end; index++) indexes.add(index)
  // A native selection copies DOM text, so gaps between its endpoints must be real rows.
  if (selection) {
    const first = layout.indexes.get(selection.first), last = layout.indexes.get(selection.last)
    if (first !== undefined && last !== undefined) {
      for (let index = Math.min(first, last); index <= Math.max(first, last); index++) indexes.add(index)
    }
  }
  for (const id of retained) {
    const index = layout.indexes.get(id)
    if (index !== undefined) indexes.add(index)
  }
  let cursor = 0
  const rows = [...indexes].sort((a, b) => a - b).map(index => {
    const before = layout.offsets[index]! - layout.offsets[cursor]!
    cursor = index + 1
    const entry = layout.entries[index]!, old = previous?.get(entry.id)
    return { entry: old && sameData(old, entry) ? old : entry, before }
  })
  return { rows, after: layout.offsets[layout.entries.length]! - layout.offsets[cursor]! }
}
/** Presentation paging never drops actionable requests. Search is explicitly scoped to its results. */
export function conversationWindow(entries: ConversationEntry[], limit: number, searchId = '') {
  const searchAt = searchId ? entries.findIndex(entry => entry.id === searchId) : -1
  if (searchAt >= 0) { const start = Math.max(0, searchAt - 10); return { visible: entries.slice(start, start + 80), hidden: 0 } }
  const start = Math.max(0, entries.length - limit)
  const pending = entries.slice(0, start).filter(hasPending)
  return { visible: [...pending, ...entries.slice(start)], hidden: start - pending.length }
}
