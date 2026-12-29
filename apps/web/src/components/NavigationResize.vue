<script setup lang="ts">
import { t } from '../i18n'
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { setDragCursor } from '../drag-cursor'

const props = defineProps<{ modelValue: number; min: number; max: number; edge?: 'right' | 'top' }>()
const emit = defineEmits<{ 'update:modelValue': [value: number]; commit: []; cancel: []; reset: [] }>()
const atTop = computed(() => props.edge === 'top')
const handle = ref<HTMLElement>(), dragging = ref(false)
const dragCursorToken = Symbol('navigation-resize')
let pointerId: number | null = null, startPosition = 0, startSize = 0
function position(event: PointerEvent) { return atTop.value ? -event.clientY : event.clientX }
function update(value: number) { emit('update:modelValue', Math.round(Math.max(props.min, Math.min(props.max, value)))) }
function down(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary || pointerId !== null) return
  event.preventDefault()
  pointerId = event.pointerId; startPosition = position(event); startSize = props.modelValue; dragging.value = true
  setDragCursor(dragCursorToken, atTop.value ? 'row-resize' : 'col-resize')
  handle.value?.focus({ preventScroll: true }); handle.value?.setPointerCapture(event.pointerId)
}
function move(event: PointerEvent) {
  if (event.pointerId !== pointerId) return
  const size = startSize + position(event) - startPosition
  if (size !== props.modelValue) update(size)
}
function finish() {
  const id = pointerId; pointerId = null; dragging.value = false
  setDragCursor(dragCursorToken, null)
  if (id !== null && handle.value?.hasPointerCapture(id)) handle.value.releasePointerCapture(id)
}
function up(event: PointerEvent) {
  if (event.pointerId !== pointerId) return
  move(event)
  finish()
  emit('commit')
}
function cancel() {
  if (pointerId === null) return
  update(startSize)
  finish()
  emit('cancel')
}
function key(event: KeyboardEvent) {
  if (event.key === 'Escape' && dragging.value) { event.preventDefault(); event.stopPropagation(); cancel(); return }
  if (event.ctrlKey || event.metaKey || event.altKey || dragging.value) return
  const step = event.shiftKey ? 32 : 8
  if (event.key === (atTop.value ? 'ArrowDown' : 'ArrowLeft')) update(props.modelValue - step)
  else if (event.key === (atTop.value ? 'ArrowUp' : 'ArrowRight')) update(props.modelValue + step)
  else if (event.key === 'Home') update(props.min)
  else if (event.key === 'End') update(props.max)
  else return
  event.preventDefault()
  emit('commit')
}
onBeforeUnmount(() => {
  const focused = document.activeElement === handle.value
  cancel()
  if (focused && !atTop.value) void nextTick(() => {
    if (document.activeElement !== document.body) return
    const reopen = [...document.querySelectorAll<HTMLElement>(`[aria-label="${t('打开会话导航')}"]`)].find(element => element.getClientRects().length)
    reopen?.focus()
  })
})
</script>

<template>
  <div ref="handle" class="navigation-resize" role="separator" tabindex="0"
    :aria-label="atTop ? t('调整会话面板高度') : t('侧边栏宽度')" :aria-orientation="atTop ? 'horizontal' : 'vertical'" :aria-controls="atTop ? 'sidebar-sessions' : 'session-navigation'"
    :aria-valuemin="min" :aria-valuemax="max" :aria-valuenow="modelValue" :aria-valuetext="t('{0} 像素', { 0: modelValue })" :data-dragging="dragging || undefined"
    :aria-description="atTop ? t('拖动调整会话高度，双击恢复默认') : t('拖动调整侧边栏宽度，双击恢复默认')"
    @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="cancel" @lostpointercapture="cancel" @keydown="key" @dblclick="emit('reset')" />
</template>

<style>
.navigation-resize { position: absolute; z-index: 3; touch-action: none; -webkit-app-region: no-drag; outline: none; }
.navigation-resize::after { content: ''; position: absolute; background: transparent; pointer-events: none; }
.navigation-resize[aria-orientation='vertical'] { inset-block: 0; inset-inline-end: -4px; width: 8px; cursor: col-resize; }
.navigation-resize[aria-orientation='vertical']::after { inset-block: 0; inset-inline-start: 4px; width: 1px; }
.navigation-resize[aria-orientation='horizontal'] { inset-inline: 0; top: -5px; height: 8px; cursor: row-resize; }
.navigation-resize[aria-orientation='horizontal']::after { inset-inline: 0; top: 4px; height: 1px; }
.navigation-resize:is(:hover, :focus-visible, [data-dragging])::after { background: var(--au-accent); }
.navigation-resize[aria-orientation='vertical']:focus-visible::after { width: 2px; }
.navigation-resize[aria-orientation='horizontal']:focus-visible::after { height: 2px; }
@media (forced-colors: active) { .navigation-resize:is(:hover, :focus-visible, [data-dragging])::after { background: Highlight; } }
</style>
