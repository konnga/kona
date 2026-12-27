<script setup lang="ts">
import { t, intlLocale } from '../i18n'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue'
import { BButton, BSpinner } from '@buddy-ui/vue'
import { Bookmark } from '@lucide/vue'
import type { ConversationStop } from '@kona/shared/conversation-trail'
import { markdownExcerpt } from '../markdown'

const props = defineProps<{ sessionId: string; stops: ConversationStop[]; current: string; locating: string }>()
const emit = defineEmits<{ jump: [id: string, scrubbing?: boolean] }>()
const host = ref<HTMLElement>(), list = ref<HTMLElement>(), card = ref<HTMLElement>()
const anchor = shallowRef<HTMLButtonElement>()
const previewId = ref(''), previewY = ref(0)
const clockFormat = computed(() => new Intl.DateTimeFormat(intlLocale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }))
const dateTimeFormat = computed(() => new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'medium', timeStyle: 'medium', hourCycle: 'h23' }))
const timedStops = computed(() => props.stops.map(stop => {
  const date = new Date(stop.createdAt ?? 0)
  const time = date.getTime() > 0 ? { clock: clockFormat.value.format(date), full: dateTimeFormat.value.format(date), iso: date.toISOString() } : null
  return { ...stop, time }
}))
const previewIndex = computed(() => timedStops.value.findIndex(stop => stop.id === previewId.value))
const preview = computed(() => timedStops.value[previewIndex.value])
watch(preview, stop => { if (!stop) closePreview() })
const reply = computed(() => markdownExcerpt(preview.value?.reply ?? ''))
const cardId = useId()
const storageKey = 'kona.conversation.bookmarks.' + props.sessionId
function readBookmarks(): Set<string> {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    if (Array.isArray(ids)) return new Set(ids.filter((id): id is string => typeof id === 'string'))
  } catch {}
  return new Set()
}
const bookmarks = ref(readBookmarks())
function toggleBookmark() {
  if (!preview.value) return
  const id = preview.value.id
  if (bookmarks.value.has(id)) bookmarks.value.delete(id)
  else bookmarks.value.add(id)
  try {
    if (bookmarks.value.size) localStorage.setItem(storageKey, JSON.stringify([...bookmarks.value]))
    else localStorage.removeItem(storageKey)
  } catch {}
}

let leaveTimer: ReturnType<typeof setTimeout> | undefined
function keepPreview() { clearTimeout(leaveTimer) }
function closePreview() { keepPreview(); previewId.value = ''; anchor.value = undefined }
function leave() {
  keepPreview()
  leaveTimer = setTimeout(() => { if (!drag && !card.value?.contains(document.activeElement)) closePreview() }, 120)
}
function positionPreview() {
  if (!anchor.value || !host.value) return
  const bounds = anchor.value.getBoundingClientRect()
  previewY.value = bounds.top + bounds.height / 2 - host.value.getBoundingClientRect().top
}
function show(button: HTMLButtonElement) {
  keepPreview()
  anchor.value = button
  previewId.value = button.dataset.stop ?? ''
  positionPreview()
}
watch(() => props.stops.length, positionPreview, { flush: 'post' })
let resize: ResizeObserver | undefined
onMounted(() => {
  resize = new ResizeObserver(positionPreview)
  if (host.value) resize.observe(host.value)
})
onBeforeUnmount(() => { keepPreview(); resize?.disconnect() })

let drag: { pointerId: number; button: HTMLButtonElement; id: string; moved: boolean } | undefined
let suppressClick = false
let hoverX = NaN, hoverY = NaN
function down(event: PointerEvent) {
  suppressClick = false
  if (event.button !== 0 || !event.isPrimary || event.pointerType === 'touch') return
  const button = event.currentTarget as HTMLButtonElement
  drag = { pointerId: event.pointerId, button, id: button.dataset.stop!, moved: false }
  button.setPointerCapture(event.pointerId)
  show(button)
}
function move(event: PointerEvent) {
  if (!drag) {
    if (event.pointerType === 'touch') return
    keepPreview()
    // A banner or composer resize can move the rail beneath a stationary pointer.
    if (preview.value && event.clientX === hoverX && event.clientY === hoverY) return
    hoverX = event.clientX
    hoverY = event.clientY
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-stop]')
    if (button && button !== anchor.value) show(button)
    return
  }
  if (drag.pointerId !== event.pointerId || !list.value) return
  const bounds = list.value.getBoundingClientRect()
  if (!bounds.height) return
  const count = list.value.children.length
  const index = Math.floor((event.clientY - bounds.top) * count / bounds.height)
  const button = list.value.children.item(Math.max(0, Math.min(count - 1, index)))
  if (!(button instanceof HTMLButtonElement) || button.dataset.stop === drag.id) return
  drag.id = button.dataset.stop!
  drag.moved = true
  show(button)
  emit('jump', drag.id, true)
}
function finish(event: PointerEvent) {
  if (drag?.pointerId !== event.pointerId) return
  const last = drag
  drag = undefined
  suppressClick = last.moved
  if (last.button.hasPointerCapture(event.pointerId)) last.button.releasePointerCapture(event.pointerId)
  if (last.moved && event.type === 'pointerup') emit('jump', last.id)
}
function activate(event: MouseEvent, id: string) {
  if (!suppressClick || event.detail === 0) {
    emit('jump', id)
    void nextTick(() => { if (props.locating !== id) closePreview() })
  }
  suppressClick = false
}
function jumpFromPreview() {
  if (!preview.value) return
  const id = preview.value.id
  emit('jump', id)
  void nextTick(() => { if (props.locating !== id) closePreview() })
}
watch(() => props.locating, (next, prev) => {
  if (prev && !next && previewId.value === prev) closePreview()
})
function key(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    if (card.value?.contains(event.target as Node)) anchor.value?.focus({ preventScroll: true })
    closePreview()
  } else {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-stop]')
    if (!button) {
      if (event.key !== 'ArrowLeft') return
      anchor.value?.focus({ preventScroll: true })
    } else if (event.key === 'ArrowRight') {
      show(button)
      void nextTick(() => card.value?.querySelector('button')?.focus({ preventScroll: true }))
    } else {
      const target = { ArrowUp: button.previousElementSibling, ArrowDown: button.nextElementSibling,
        Home: button.parentElement?.firstElementChild, End: button.parentElement?.lastElementChild }[event.key]
      if (!(target instanceof HTMLButtonElement)) return
      target.focus({ preventScroll: true })
    }
  }
  event.preventDefault()
  event.stopPropagation()
}
</script>

<template>
  <nav ref="host" class="conversation-trail" :data-preview="!!preview || undefined" :aria-label="t('会话轨迹')" @keydown="key"
    @pointerleave="leave" @focusout="!host?.contains($event.relatedTarget as Node | null) && closePreview()">
    <div ref="list" class="trail-stops" :style="{ '--trail-stop-count': timedStops.length }"
      @pointermove="move" @pointerup="finish" @pointercancel="finish" @lostpointercapture="finish">
      <button v-for="(stop, index) in timedStops" :key="stop.id" type="button" class="trail-stop" :data-stop="stop.id"
        :data-distance="previewIndex >= 0 && Math.abs(index - previewIndex) <= 3 ? Math.abs(index - previewIndex) : undefined"
        :data-bookmarked="bookmarks.has(stop.id) || undefined"
        :aria-current="current === stop.id ? 'location' : undefined"
        :aria-label="t('跳至第 {0} 条用户消息：{1}{2}', { 0: index + 1, 1: stop.prompt, 2: bookmarks.has(stop.id) ? t('（已加书签）') : '' })"
        :aria-description="stop.time?.full"
        aria-haspopup="dialog" :aria-expanded="previewId === stop.id" :aria-controls="previewId === stop.id ? cardId : undefined"
        :tabindex="stop.id === (previewId || current || stops.at(-1)?.id) ? 0 : -1"
        @focus="show($event.currentTarget as HTMLButtonElement)" @pointerdown="down" @click="activate($event, stop.id)">
        <time v-if="stop.time" class="trail-stop-time" :datetime="stop.time.iso" aria-hidden="true">{{ stop.time.clock }}</time>
        <span class="trail-tick" aria-hidden="true" />
      </button>
    </div>
    <div v-if="preview" :id="cardId" ref="card" role="dialog" :aria-label="t('轮次预览')" class="trail-preview"
      :style="{ '--preview-y': previewY + 'px' }" @pointerenter="keepPreview" @click="jumpFromPreview">
      <div class="trail-preview-heading"><strong>{{ preview.prompt }}</strong>
        <BSpinner v-if="locating === preview.id" size="sm" :label="t('正在定位消息')" />
        <BButton variant="ghost" size="sm" icon-only :aria-label="bookmarks.has(preview.id) ? t('移除轮次书签') : t('添加轮次书签')"
          :aria-pressed="bookmarks.has(preview.id)" @click.stop="toggleBookmark"><Bookmark aria-hidden="true" /></BButton>
      </div>
      <div class="trail-preview-meta">
        <time v-if="preview.time" class="trail-preview-time" :datetime="preview.time.iso">{{ preview.time.full }}</time>
        <span class="trail-preview-index">{{ previewIndex + 1 }}/{{ timedStops.length }}</span>
      </div>
      <p v-if="reply">{{ reply }}</p>
    </div>
  </nav>
</template>

<style scoped>
.conversation-trail {
  --trail-time-width: 0px;
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  flex-direction: column;
  pointer-events: none;
}
.conversation-trail[data-preview] { --trail-time-width: 44px; }
.trail-stops {
  --trail-stop-size: 16px;
  display: grid;
  grid-auto-rows: minmax(0, 1fr);
  flex: none;
  margin-inline-start: var(--trail-inset);
  width: calc(var(--trail-width) + var(--trail-time-width));
  height: min(calc(var(--trail-stop-size) * var(--trail-stop-count)), max(0px, calc(100% - 16px)));
  pointer-events: auto;
}
.conversation-trail[data-preview] .trail-stops { background: var(--au-surface); }
.trail-stop {
  --tick-width: 6px;
  container: trail-stop / size;
  display: grid;
  grid-template-columns: var(--trail-time-width) 1fr;
  grid-template-rows: minmax(0, 1fr);
  align-items: center;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--au-text-tertiary);
  cursor: pointer;
  touch-action: pan-y;
}
.trail-stop-time {
  grid-area: 1 / 1;
  visibility: hidden;
  color: var(--au-text-secondary);
  font-size: 12px;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  text-align: start;
  white-space: nowrap;
}
@container trail-stop (min-height: 12px) {
  .conversation-trail[data-preview] .trail-stop-time { visibility: visible; }
}
.trail-stop[data-distance='0'] .trail-stop-time { visibility: visible; color: var(--au-text); }
.trail-tick {
  grid-area: 1 / 2;
  display: flex;
  align-items: center;
  width: var(--tick-width);
  height: min(2px, 50%);
  background: currentColor;
  opacity: .4;
  transition: width 160ms cubic-bezier(.2,.8,.2,1);
}
.trail-stop[aria-current] .trail-tick { color: var(--au-text); opacity: .65; }
.trail-stop[data-distance='3'] { --tick-width: 10px; }
.trail-stop[data-distance='2'] { --tick-width: 14px; }
.trail-stop[data-distance='1'] { --tick-width: 20px; }
.trail-stop[data-distance='0'] { --tick-width: 26px; }
.trail-stop[data-distance='0'] .trail-tick, .trail-stop:focus-visible .trail-tick { color: var(--au-text); opacity: 1; }
.trail-stop[data-bookmarked] .trail-tick { opacity: 1; }
.trail-stops:has([data-distance='0']) .trail-stop[aria-current]:not([data-distance='0']):not([data-bookmarked]) .trail-tick { color: inherit; opacity: .4; }
.trail-stop[data-bookmarked] .trail-tick::after {
  content: ''; width: 2px; height: 2px; flex: none; border-radius: 50%;
  margin-inline-start: calc(100% + 2px); background: currentColor;
}
.trail-preview {
  --trail-preview-start: calc(var(--trail-inset) + var(--trail-width) + var(--trail-time-width));
  position: absolute;
  inset-inline-start: var(--trail-preview-start);
  top: clamp(min(62px, 50%), var(--preview-y), max(50%, calc(100% - 62px)));
  transform: translateY(-50%);
  width: min(320px, calc(100% - var(--trail-preview-start) - 8px));
  max-height: 100%;
  overflow: hidden;
  padding: 8px;
  border: 1px solid var(--au-line);
  border-radius: 12px;
  background: var(--au-surface-raised);
  box-shadow: var(--au-shadow-popover);
  color: var(--au-text);
  font-size: 13px;
  line-height: 20px;
  pointer-events: auto;
  cursor: pointer;
  transition: border-color 140ms ease, background-color 140ms ease;
}
.trail-preview:hover {
  border-color: var(--au-control-hover-border, var(--au-accent));
  background: var(--au-surface);
}
.trail-preview-heading { display: flex; align-items: center; gap: 6px; }
.trail-preview-heading strong { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-weight: 550; }
.trail-preview-heading .au-button { flex: none; min-width: 20px; min-height: 20px; width: 20px; height: 20px; padding: 2px; }
.trail-preview-heading svg { width: 14px; height: 14px; }
.trail-preview-heading [aria-pressed='true'] svg { fill: currentColor; }
.trail-preview-meta { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-block-start: 2px; }
.trail-preview-time, .trail-preview-index { color: var(--au-text-secondary); font-size: 12px; line-height: 16px; font-variant-numeric: tabular-nums; }
.trail-preview-time { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.trail-preview-index { flex: none; }
.trail-preview p {
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
  white-space: pre-line;
  margin: 4px 0 0;
  color: var(--au-text-secondary);
}
@media (pointer: coarse) { .trail-stops { --trail-stop-size: 22px; } }
@media (prefers-reduced-motion: reduce) { .trail-tick { transition: none; } }
</style>
