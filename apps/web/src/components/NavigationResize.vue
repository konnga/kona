<script setup lang="ts">
import { t } from '../i18n'
import { nextTick, onBeforeUnmount, ref } from 'vue'
import { setDragCursor } from '../drag-cursor'

const props = defineProps<{ modelValue: number; min: number; max: number }>()
const emit = defineEmits<{ 'update:modelValue': [value: number]; reset: [] }>()
const handle = ref<HTMLElement>(), dragging = ref(false)
const dragCursorToken = Symbol('navigation-resize')
let pointerId: number | null = null, startX = 0, startWidth = 0
function update(value: number) { emit('update:modelValue', Math.round(Math.max(props.min, Math.min(props.max, value)))) }
function down(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary || pointerId !== null) return
  event.preventDefault()
  pointerId = event.pointerId; startX = event.clientX; startWidth = props.modelValue; dragging.value = true
  setDragCursor(dragCursorToken, 'col-resize')
  handle.value?.focus({ preventScroll: true }); handle.value?.setPointerCapture(event.pointerId)
}
function move(event: PointerEvent) { if (event.pointerId === pointerId) update(startWidth + event.clientX - startX) }
function finish() {
  const id = pointerId; pointerId = null; dragging.value = false
  setDragCursor(dragCursorToken, null)
  if (id !== null && handle.value?.hasPointerCapture(id)) handle.value.releasePointerCapture(id)
}
function up(event: PointerEvent) { if (event.pointerId === pointerId) { move(event); finish() } }
function cancel() { if (pointerId !== null) update(startWidth); finish() }
function key(event: KeyboardEvent) {
  if (event.key === 'Escape' && dragging.value) { event.preventDefault(); event.stopPropagation(); cancel(); return }
  if (event.ctrlKey || event.metaKey || event.altKey || dragging.value) return
  const step = event.shiftKey ? 32 : 8
  if (event.key === 'ArrowLeft') update(props.modelValue - step)
  else if (event.key === 'ArrowRight') update(props.modelValue + step)
  else if (event.key === 'Home') update(props.min)
  else if (event.key === 'End') update(props.max)
  else return
  event.preventDefault()
}
onBeforeUnmount(() => {
  const focused = document.activeElement === handle.value
  finish()
  if (focused) void nextTick(() => {
    if (document.activeElement !== document.body) return
    const reopen = [...document.querySelectorAll<HTMLElement>(`[aria-label="${t('打开会话导航')}"]`)].find(element => element.getClientRects().length)
    reopen?.focus()
  })
})
</script>

<template>
  <div ref="handle" class="navigation-resize" role="separator" tabindex="0" :aria-label="t('侧边栏宽度')" aria-orientation="vertical" aria-controls="session-navigation"
    :aria-valuemin="min" :aria-valuemax="max" :aria-valuenow="modelValue" :aria-valuetext="t('{0} 像素', { 0: modelValue })" :data-dragging="dragging || undefined"
    :title="t('拖动调整侧边栏宽度，双击恢复默认')" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="cancel" @lostpointercapture="finish" @keydown="key" @dblclick="emit('reset')" />
</template>

<style>
.navigation-resize { position: absolute; inset-block: 0; inset-inline-end: -4px; width: 8px; z-index: 3; cursor: col-resize; touch-action: none; -webkit-app-region: no-drag; outline: none; }
.navigation-resize::after { content: ''; position: absolute; inset-block: 0; inset-inline-start: 4px; width: 1px; background: transparent; pointer-events: none; }
.navigation-resize:is(:hover, :focus-visible, [data-dragging])::after { background: var(--au-accent); }
.navigation-resize:focus-visible::after { width: 2px; }
@media (forced-colors: active) { .navigation-resize:is(:hover, :focus-visible, [data-dragging])::after { background: Highlight; } }
</style>
