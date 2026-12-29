import { onBeforeUnmount, shallowRef } from 'vue'
import { selectDiffLines, type DiffAnchor, type DiffRow, type DiffSelection, type DiffSide } from './diff-review'
import { setDragCursor } from './drag-cursor'

type Pick = (row: DiffRow, side: DiffSide, event: MouseEvent, anchor?: DiffAnchor) => void

// Capture on the file container. CodeMirror can recycle the original line button while scrolling.
export function useReviewDrag() {
  const preview = shallowRef<{ rows: DiffRow[]; range: DiffSelection }>()
  const cursor = Symbol('review-lines')
  let stop: (() => void) | undefined
  const cancel = () => stop?.()
  onBeforeUnmount(cancel)

  function start(event: PointerEvent, rows: DiffRow[], pick: Pick) {
    if (!event.isPrimary || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return
    const root = event.currentTarget
    const button = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-review-index]') : null
    const side = button?.dataset.reviewSide
    if (!(root instanceof HTMLElement) || !button || (side !== 'old' && side !== 'new')) return
    const first = rows[Number(button.dataset.reviewIndex)]
    if (!first) return
    event.preventDefault()
    cancel()
    const anchor: DiffAnchor = { index: first.index, side }
    const id = event.pointerId
    const controller = new AbortController()
    const options = { signal: controller.signal }
    const viewport = root.closest<HTMLElement>('.au-scroll-area-viewport')
    const header = root.querySelector('.change-sticky-header, .review-file-header')
    const x = event.clientX
    let y = event.clientY, last = first, frame = 0, dragging = false
    root.setPointerCapture(id)
    stop = () => {
      stop = undefined
      controller.abort()
      cancelAnimationFrame(frame)
      if (root.hasPointerCapture(id)) root.releasePointerCapture(id)
      setDragCursor(cursor, null)
      preview.value = undefined
    }

    const update = () => {
      frame = 0
      const rect = viewport?.getBoundingClientRect()
      const top = Math.max(rect?.top ?? 0, header?.getBoundingClientRect().bottom ?? 0)
      const bottom = rect?.bottom ?? window.innerHeight
      const hit = document.elementFromPoint(x, Math.max(top + 1, Math.min(bottom - 1, y)))
      const cell = hit?.closest('.diff-line, .cm-gutterElement')
      const marker = cell?.querySelector<HTMLElement>('[data-review-index]')
      if (marker && !root.contains(marker)) return
      const row = marker && rows[Number(marker.dataset.reviewIndex)]
      if (row && row.hunk !== first.hunk) return
      // A unified diff interleaves both sides. Only count lines on the starting side.
      if (row && (side === 'old' ? row.oldLine : row.newLine) !== null && (row !== last || !preview.value)) {
        last = row
        try {
          preview.value = { rows, range: selectDiffLines(rows, anchor, { index: row.index, side }) }
        } catch {
          // Stop scrolling. The normal pick handler reports the limit if released here.
          return
        }
      }
      if (!viewport) return
      const speed = Math.min(0, y - top - 16) + Math.max(0, y - bottom + 16)
      if (!speed) return
      const before = viewport.scrollTop
      viewport.scrollTop += Math.max(-18, Math.min(18, speed / 2))
      if (viewport.scrollTop !== before) frame = requestAnimationFrame(update)
    }
    root.addEventListener('pointermove', move => {
      if (move.pointerId !== id) return
      y = move.clientY
      if (!dragging) {
        if (Math.abs(y - event.clientY) < 3) return
        dragging = true
        setDragCursor(cursor, 'grabbing')
      }
      if (!frame) frame = requestAnimationFrame(update)
    }, options)
    root.addEventListener('pointerup', up => {
      if (up.pointerId !== id) return
      if (frame) { cancelAnimationFrame(frame); update() }
      cancel()
      pick(last, anchor.side, event, dragging ? anchor : undefined)
    }, options)
    root.addEventListener('lostpointercapture', cancel, options)
    root.addEventListener('pointercancel', cancel, options)
    window.addEventListener('blur', cancel, options)
    window.addEventListener('keydown', key => {
      if (key.key !== 'Escape') return
      key.preventDefault()
      key.stopPropagation()
      cancel()
    }, { ...options, capture: true })
  }
  return { preview, start, cancel }
}
