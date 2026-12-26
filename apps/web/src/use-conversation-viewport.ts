import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch, type Ref } from 'vue'
import type { ConversationEntry } from './conversation-presentation'
import { conversationLayout, conversationSlots, entryIdentity, type ConversationSelection } from './conversation-window'
import type { ConversationScrollPosition } from './conversation-scroll'
import { attachVirtualWheel } from '@kona/editor/virtual-wheel'

/** One virtual window per timeline, inside the existing conversation scroll area. */
export function useConversationViewport(
  entries: Readonly<Ref<ConversationEntry[]>>,
  scope: () => string,
  following: () => boolean,
) {
  const host = ref<HTMLElement>()
  let viewport: HTMLElement | undefined
  let gap = 16
  let heights = new Map<string, number>()
  const layout = shallowRef(conversationLayout(entries.value, heights, gap))
  const range = shallowRef(layout.value.range(following() ? layout.value.total - 800 : 0, 800))
  const focus = ref(''), target = ref(''), selection = shallowRef<ConversationSelection>()
  const slots = computed<ReturnType<typeof conversationSlots>>((previous) => {
    const mountedEntries = previous && new Map(previous.rows.map(({ entry }) => [entry.id, entry]))
    return conversationSlots(layout.value, range.value.start, range.value.end,
      [target.value, focus.value], mountedEntries, selection.value)
  })

  function top() {
    return viewport && host.value ? viewport.getBoundingClientRect().top - host.value.getBoundingClientRect().top : 0
  }
  function updateRange(offset: number) {
    const next = layout.value.range(offset, viewport?.clientHeight || 800)
    if (next.start !== range.value.start || next.end !== range.value.end) range.value = next
  }
  function sync() {
    if (viewport?.clientHeight) updateRange(top())
  }

  // A height belongs to the rendered projection, not its position in the current search/page.
  const measurements = new Map<string, Map<string, number>>()
  watch([entries, scope], ([rows, key], [, previousKey]) => {
    if (key !== previousKey) {
      measurements.set(previousKey, heights)
      heights = measurements.get(key) ?? new Map()
      measurements.delete(key)
      if (measurements.size > 3) measurements.delete(measurements.keys().next().value!)
      focus.value = target.value = ''
      selection.value = undefined
    }
    layout.value = conversationLayout(rows, heights, gap)
    const height = viewport?.clientHeight || 800
    updateRange(following() ? layout.value.total - height : top())
  })
  watch(following, follow => {
    if (follow && viewport?.clientHeight) updateRange(layout.value.total - viewport.clientHeight)
  })

  let observer: ResizeObserver | undefined
  const mounted = new Set<HTMLElement>()
  const vMeasure = {
    mounted(el: HTMLElement) { mounted.add(el); observer?.observe(el, { box: 'border-box' }) },
    beforeUnmount(el: HTMLElement) { mounted.delete(el); observer?.unobserve(el) },
  }
  function measure(records: ResizeObserverEntry[]) {
    if (!host.value || !viewport?.clientHeight || !host.value.clientWidth) return
    const old = layout.value
    const offset = top()
    let changed = false
    for (const record of records) {
      const el = record.target as HTMLElement
      if (el === host.value) {
        const nextGap = parseFloat(getComputedStyle(el).rowGap) || 0
        if (nextGap !== gap) { gap = nextGap; changed = true }
        continue
      }
      const id = el.dataset.entryId
      if (!id || !mounted.has(el) || !old.indexes.has(id)) continue
      const height = record.borderBoxSize[0]?.blockSize ?? record.contentRect.height
      if (height > 0 && heights.get(id) !== height) { heights.set(id, height); changed = true }
    }
    if (!changed) return updateRange(offset)
    const next = conversationLayout(old.entries, heights, gap)
    layout.value = next
    // Flex flow already applies the measured sizes. Only compensate for rows above the reader.
    const index = offset >= old.total ? old.entries.length : old.indexAt(offset + 20)
    const delta = index > 0 ? next.offsets[index]! - old.offsets[index]! : 0
    if (following()) viewport.scrollTop = viewport.scrollHeight
    else if (delta) viewport.scrollTop += delta
    sync()
  }

  function retainSelection() {
    const selected = document.getSelection()
    const range = selected?.rangeCount && !selected.isCollapsed ? selected.getRangeAt(0) : null
    const root = host.value
    if (!root || !range?.intersectsNode(root)) { selection.value = undefined; return }
    function endpoint(node: Node, start: boolean) {
      const row = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('.conversation-row')
      if (row && mounted.has(row)) return row.dataset.entryId
      if (!root!.contains(node)) return layout.value.entries.at(start ? 0 : -1)?.id
      // A range can end between rows, e.g. when selecting a whole paragraph.
      const rows = [...root!.children] as HTMLElement[]
      return (start ? rows : rows.reverse()).find(el => range!.intersectsNode(el))?.dataset.entryId
    }
    const first = endpoint(range.startContainer, true), last = endpoint(range.endContainer, false)
    if (selection.value?.first === first && selection.value?.last === last) return
    selection.value = first && last ? { first, last } : undefined
  }
  function retainFocus() {
    const active = document.activeElement
    const row = active?.closest<HTMLElement>('.conversation-row')
    focus.value = row && mounted.has(row) ? row.dataset.entryId! : ''
  }
  function focusOut() { queueMicrotask(retainFocus) }
  let detachWheel: (() => void) | undefined
  onMounted(() => {
    viewport = host.value?.closest<HTMLElement>('.au-scroll-area-viewport') ?? undefined
    if (!viewport || !host.value) return
    observer = new ResizeObserver(measure)
    observer.observe(viewport)
    observer.observe(host.value)
    mounted.forEach(row => observer!.observe(row, { box: 'border-box' }))
    viewport.addEventListener('scroll', sync, { passive: true })
    detachWheel = attachVirtualWheel(viewport, {
      isActive: () => layout.value.entries.length > 0,
      getViewport: () => viewport,
      getLineHeight: () => 40,
      onScrollTo: (nextTop) => {
        if (!viewport) return
        viewport.scrollTop = nextTop
        sync()
      },
    })
    host.value.addEventListener('focusin', retainFocus)
    host.value.addEventListener('focusout', focusOut)
    document.addEventListener('selectionchange', retainSelection)
    if (following()) viewport.scrollTop = viewport.scrollHeight
    sync()
  })
  onBeforeUnmount(() => {
    detachWheel?.()
    detachWheel = undefined
    observer?.disconnect()
    viewport?.removeEventListener('scroll', sync)
    host.value?.removeEventListener('focusin', retainFocus)
    host.value?.removeEventListener('focusout', focusOut)
    document.removeEventListener('selectionchange', retainSelection)
    viewport = undefined
  })

  function captureAnchor(): ConversationScrollPosition | undefined {
    if (!viewport) return
    const offset = top(), current = layout.value
    if (offset >= current.total) return
    const index = current.indexAt(offset + 20), entry = current.entries[index]
    if (!entry) return
    return { top: viewport.scrollTop, entryId: entry.id, anchor: entryIdentity(entry), offset: current.offsets[index]! - offset }
  }
  function restoreAnchor(position: ConversationScrollPosition) {
    const index = position.entryId && layout.value.indexes.get(position.entryId)
    if (!viewport || typeof index !== 'number' || position.offset === undefined) return false
    const offset = layout.value.offsets[index]! - position.offset
    viewport.scrollTop += offset - top()
    sync()
    return true
  }
  function entryAt(y: number) {
    return layout.value.entries[layout.value.indexAt(top() + y)]
  }
  async function revealRow(id: string, isCurrent: () => boolean, jump?: ScrollBehavior) {
    target.value = id
    await nextTick()
    if (target.value !== id) return
    const row = [...mounted].find(el => el.dataset.entryId === id)
    if (row && viewport && isCurrent()) {
      const inset = jump ? 20 : (viewport.clientHeight - row.getBoundingClientRect().height) / 2
      const distance = row.getBoundingClientRect().top - viewport.getBoundingClientRect().top - inset
      const near = Math.abs(distance) <= viewport.clientHeight
      viewport.scrollTo({ top: viewport.scrollTop + distance, behavior: near && jump ? jump : 'instant' })
      sync()
    }
    target.value = ''
  }
  return { host, slots, vMeasure, entryAt, captureAnchor, restoreAnchor, revealRow, retainSelection }
}
