<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef } from 'vue'
import { useBContext } from '@buddy-ui/vue'
import { setDragCursor } from '../drag-cursor'

defineOptions({ inheritAttrs: false })
const dragCursorToken = Symbol('sortable-list')
const props = defineProps<{
  horizontal?: boolean
  virtualGroups?: ReadonlyMap<string, readonly { id: string; start: number; end: number }[]>
  rowHeight?: number
  keyboard?: boolean
}>()
const emit = defineEmits<{ reorder: [from: string, to: string, after: boolean]; focusItem: [id: string] }>()
const { layout, theme, material } = useBContext()
const root = ref<HTMLElement>()
type Point = { x: number; y: number }
type Destination = { id: string; after: boolean; bounds: DOMRect }
type Gesture = {
  id: string
  group: string
  pointer: number
  handle: HTMLElement
  start: Point
  scroll: HTMLElement | undefined
  listeners: AbortController
}
let gesture: Gesture | undefined
let scrollFrame: number | undefined
let suppressClick = false
const drag = shallowRef<{ id: string; point: Point; destination?: Destination | undefined }>()
const handles = '[data-sort-id][data-sort-group]'
const point = (event: PointerEvent): Point => ({ x: event.clientX, y: event.clientY })
const coordinate = (position: Point) => props.horizontal ? position.x : position.y
const startEdge = (bounds: DOMRect) => props.horizontal ? bounds.left : bounds.top
const endEdge = (bounds: DOMRect) => props.horizontal ? bounds.right : bounds.bottom

function visibleBounds(scroll: HTMLElement | undefined) {
  const list = root.value!.getBoundingClientRect()
  const viewport = scroll?.getBoundingClientRect()
  const x = Math.max(0, list.left, viewport?.left ?? 0)
  const y = Math.max(0, list.top, viewport?.top ?? 0)
  const right = Math.min(window.innerWidth, list.right, viewport?.right ?? window.innerWidth)
  const bottom = Math.min(window.innerHeight, list.bottom, viewport?.bottom ?? window.innerHeight)
  return new DOMRect(x, y, Math.max(0, right - x), Math.max(0, bottom - y))
}

function findViewport(handle: HTMLElement) {
  for (let element = handle.parentElement; element; element = element.parentElement) {
    if (element.classList.contains('au-scroll-area-viewport') &&
        (props.horizontal ? element.scrollWidth > element.clientWidth + 1 : element.scrollHeight > element.clientHeight + 1)) return element
  }
}

function members(group: string) {
  return [...(root.value?.querySelectorAll<HTMLElement>(handles) ?? [])]
    .filter(handle => handle.dataset.sortGroup === group && !handle.closest('.au-tree-sticky, .session-tree-sticky'))
}

function* candidates(group: string, clip: DOMRect) {
  if (props.virtualGroups && props.rowHeight) {
    // A branch header may be offscreen while its children are still visible.
    const tree = root.value?.querySelector('[role="tree"]')?.getBoundingClientRect()
    if (!tree) return
    for (const { id, start, end } of props.virtualGroups.get(group) ?? []) {
      if (tree.top + end * props.rowHeight < clip.top) continue
      const top = tree.top + start * props.rowHeight
      if (top > clip.bottom) break
      yield { id, bounds: new DOMRect(tree.left, top, tree.width, (end - start) * props.rowHeight) }
    }
    return
  }
  for (const handle of members(group)) {
    yield { id: handle.dataset.sortId!, bounds: (handle.closest('[data-sort-item]') ?? handle).getBoundingClientRect() }
  }
}

function destination(position: Point, current: Gesture, clip: DOMRect): Destination | undefined {
  if (position.x < clip.left || position.x > clip.right || position.y < clip.top || position.y > clip.bottom) return
  const at = coordinate(position)
  let closest: Destination | undefined
  let gap = Infinity
  for (const { id, bounds } of candidates(current.group, clip)) {
    if (!bounds.width || !bounds.height) continue
    const first = startEdge(bounds), last = endEdge(bounds)
    if (last < startEdge(clip) || first > endEdge(clip)) continue
    const distance = Math.max(first - at, at - last, 0)
    if (distance < gap) {
      const rtl = props.horizontal && getComputedStyle(root.value!).direction === 'rtl'
      closest = { id, after: (at >= (first + last) / 2) !== rtl, bounds }
      gap = distance
    }
    if (distance === 0) break
  }
  if (closest?.id !== current.id) return closest
}

function update(position: Point, current: Gesture) {
  const clip = visibleBounds(current.scroll)
  drag.value = { id: current.id, point: position, destination: destination(position, current, clip) }
  if (!current.scroll || scrollFrame !== undefined ||
      position.x < clip.left || position.x > clip.right || position.y < clip.top || position.y > clip.bottom) return
  const edge = Math.min(32, (endEdge(clip) - startEdge(clip)) / 3)
  if (edge <= 0) return
  const at = coordinate(position)
  const velocity = Math.round(
    Math.max(0, at - endEdge(clip) + edge) / edge * 12 -
    Math.max(0, startEdge(clip) + edge - at) / edge * 12,
  )
  if (!velocity) return
  const viewport = current.scroll
  scrollFrame = requestAnimationFrame(() => {
    scrollFrame = undefined
    const before = props.horizontal ? viewport.scrollLeft : viewport.scrollTop
    viewport.scrollBy(props.horizontal ? { left: velocity } : { top: velocity })
    if (gesture === current && before !== (props.horizontal ? viewport.scrollLeft : viewport.scrollTop) && drag.value)
      update(drag.value.point, current)
  })
}

function finish() {
  const current = gesture
  gesture = undefined
  current?.listeners.abort()
  if (current?.handle.hasPointerCapture(current.pointer)) current.handle.releasePointerCapture(current.pointer)
  if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame)
  scrollFrame = undefined
  drag.value = undefined
  setDragCursor(dragCursorToken, null)
}

function track(event: PointerEvent) {
  const current = gesture
  if (!current || current.pointer !== event.pointerId) return
  if (!current.handle.isConnected) return finish()
  if (!drag.value) {
    if (Math.hypot(event.clientX - current.start.x, event.clientY - current.start.y) < 5) return
    suppressClick = true
    current.handle.setPointerCapture(event.pointerId)
    setDragCursor(dragCursorToken, 'grabbing')
  }
  event.preventDefault()
  if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame)
  scrollFrame = undefined
  update(point(event), current)
}

function release(event: PointerEvent) {
  const current = gesture
  if (!current || current.pointer !== event.pointerId) return
  const target = drag.value && current.handle.isConnected
    ? destination(point(event), current, visibleBounds(current.scroll))
    : undefined
  finish()
  if (target) emit('reorder', current.id, target.id, target.after)
}

function cancel(event: PointerEvent) {
  if (gesture?.pointer === event.pointerId) finish()
}

function press(event: PointerEvent) {
  if (gesture || !event.isPrimary || event.button !== 0) return
  suppressClick = false
  if (event.pointerType === 'touch' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const handle = event.target instanceof Element ? event.target.closest<HTMLElement>(handles) : null
  if (handle?.closest('.au-tree-sticky, .session-tree-sticky')) return
  const id = handle?.dataset.sortId, group = handle?.dataset.sortGroup
  if (!id || !group || !handle || (props.virtualGroups?.get(group) ?? members(group)).length < 2) return
  const listeners = new AbortController()
  // Keep pointer capture on a persistent element when the source row is recycled.
  const capture = props.virtualGroups ? root.value! : handle
  gesture = { id, group, handle: capture, pointer: event.pointerId, start: point(event), scroll: findViewport(handle), listeners }
  const options = { capture: true, signal: listeners.signal }
  window.addEventListener('pointermove', track, { ...options, passive: false })
  window.addEventListener('pointerup', release, options)
  window.addEventListener('pointercancel', cancel, options)
  capture.addEventListener('lostpointercapture', cancel, options)
  window.addEventListener('blur', finish, { signal: listeners.signal })
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !drag.value) return
    event.preventDefault()
    event.stopPropagation()
    finish()
  }, options)
}

function click(event: MouseEvent) {
  if (!suppressClick || event.detail === 0) return
  suppressClick = false
  event.preventDefault()
  event.stopPropagation()
}

function keyboard(event: KeyboardEvent) {
  const focused = event.target
  if (!props.keyboard || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !(focused instanceof HTMLElement)) return
  const rtl = props.horizontal && getComputedStyle(focused).direction === 'rtl'
  const previous = props.horizontal ? (rtl ? 'ArrowRight' : 'ArrowLeft') : 'ArrowUp'
  const next = props.horizontal ? (rtl ? 'ArrowLeft' : 'ArrowRight') : 'ArrowDown'
  if (event.key !== previous && event.key !== next) return
  const handle = focused.closest<HTMLElement>(handles)
    ?? focused.closest('[data-sort-item], .au-tree-item')?.querySelector<HTMLElement>(handles)
  if (!handle?.dataset.sortId || !handle.dataset.sortGroup) return
  const items = props.virtualGroups?.get(handle.dataset.sortGroup)?.map(item => item.id)
    ?? members(handle.dataset.sortGroup).map(item => item.dataset.sortId!)
  const after = event.key === next
  const id = handle.dataset.sortId
  const target = items[items.indexOf(id) + (after ? 1 : -1)]
  event.preventDefault()
  event.stopPropagation()
  if (target) {
    emit('reorder', id, target, after)
    void nextTick(() => props.virtualGroups ? emit('focusItem', id) : focused.focus())
  }
}

const insertionStyle = computed(() => {
  const target = drag.value?.destination
  if (!target || !gesture) return
  const { bounds, after } = target
  const clip = visibleBounds(gesture.scroll)
  const rtl = props.horizontal && getComputedStyle(root.value!).direction === 'rtl'
  const position = (after !== rtl) ? endEdge(bounds) : startEdge(bounds)
  if (position < startEdge(clip) || position > endEdge(clip)) return
  const left = Math.max(clip.left, bounds.left) + 7
  const top = Math.max(clip.top, bounds.top) + 5
  return props.horizontal
    ? { left: position + 'px', top: top + 'px', height: Math.max(0, Math.min(clip.bottom, bounds.bottom) - top - 5) + 'px' }
    : { left: left + 'px', top: position + 'px', width: Math.max(0, Math.min(clip.right, bounds.right) - left - 6) + 'px' }
})
const previewStyle = computed(() => drag.value && ({
  left: Math.min(Math.max(4, drag.value.point.x + 8), window.innerWidth - Math.min(220, window.innerWidth * .45) - 4) + 'px',
  top: Math.min(Math.max(4, drag.value.point.y - 9), window.innerHeight - 38) + 'px',
}))
onBeforeUnmount(finish)
</script>

<template>
  <div ref="root" v-bind="$attrs" class="sortable-list" :data-sorting="!!drag || undefined"
    @pointerdown="press" @click.capture="click" @keydown.capture="keyboard" @dragstart.prevent>
    <slot :dragged-id="drag?.id" />
  </div>
  <Teleport v-if="drag" to="body">
    <div class="sort-overlay" aria-hidden="true" :data-layout="layout" :data-theme="theme" :data-material="material">
      <div v-if="insertionStyle" class="sort-insertion" :data-horizontal="horizontal || undefined" :style="insertionStyle" />
      <div class="sort-preview" :style="previewStyle"><slot name="preview" :id="drag.id" /></div>
    </div>
  </Teleport>
</template>

<style>
.sortable-list [data-sort-id] { cursor: grab; user-select: none; }
.sortable-list [data-sort-source] { opacity: .27; }
.sort-overlay { pointer-events: none; position: fixed; z-index: 1000; inset: 0; }
.sort-insertion { position: absolute; height: 2px; color: var(--au-accent); background: currentColor; border-radius: 2px; transform: translateY(-50%); }
.sort-insertion[data-horizontal] { width: 2px; transform: translateX(-50%); }
.sort-insertion::before { content: ''; position: absolute; box-sizing: border-box; width: 7px; height: 7px; top: 50%; inset-inline-start: 0; border: 2px solid currentColor; border-radius: 50%; background: var(--au-surface); transform: translate(-50%, -50%); }
.sort-insertion[data-horizontal]::before { top: 0; left: 50%; }
.sort-preview {
  position: absolute; box-sizing: border-box; display: flex; align-items: center; gap: 7px;
  min-height: 30px; max-width: min(220px, 45vw); padding: 6px 10px;
  border: 1px solid var(--au-line); border-radius: var(--au-radius-control);
  background: var(--au-surface); color: var(--au-text); box-shadow: var(--au-shadow-popover);
  font-family: var(--au-font); font-size: 13px; white-space: nowrap;
}
.sort-preview > span:last-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.sort-preview :is(svg, .agent-icon, .brand-icon) { width: 15px; height: 15px; flex: none; }
@media (forced-colors: active) { .sort-insertion { color: Highlight; forced-color-adjust: none; } }
</style>
