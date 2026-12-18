<script setup lang="ts">
import { t } from '../i18n'
import { onBeforeUnmount, ref } from 'vue'

const props = defineProps<{ side: 'left' | 'right'; modelValue: number; min: number; max: number }>()
const emit = defineEmits<{ 'update:modelValue': [value: number] }>()
const handle = ref<HTMLElement>(), dragging = ref(false)
let pointerId: number | null = null, startX = 0, startWidth = 0
function update(value: number) { emit('update:modelValue', Math.round(Math.max(props.min, Math.min(props.max, value)))) }
function down(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary || pointerId !== null) return
  event.preventDefault()
  pointerId = event.pointerId; startX = event.clientX; startWidth = props.modelValue; dragging.value = true
  handle.value?.focus({ preventScroll: true }); handle.value?.setPointerCapture(event.pointerId)
}
function move(event: PointerEvent) {
  if (event.pointerId !== pointerId) return
  const element = event.currentTarget as HTMLElement
  element.style.setProperty('--handle-y', `${event.clientY - element.getBoundingClientRect().top}px`)
  const direction = props.side === 'right' ? 1 : -1
  update(startWidth + direction * (event.clientX - startX) * 2)
}
function finish(restore = false) {
  const id = pointerId; pointerId = null; dragging.value = false
  if (restore) update(startWidth)
  if (id !== null && handle.value?.hasPointerCapture(id)) handle.value.releasePointerCapture(id)
}
function up(event: PointerEvent) { if (event.pointerId === pointerId) { move(event); finish() } }
function cancel() { finish(true) }
function key(event: KeyboardEvent) {
  if (event.key === 'Escape' && dragging.value) { event.preventDefault(); event.stopPropagation(); cancel(); return }
  if (event.ctrlKey || event.metaKey || event.altKey || dragging.value) return
  const step = event.shiftKey ? 32 : 8
  const growKey = props.side === 'right' ? 'ArrowRight' : 'ArrowLeft'
  if (event.key === growKey) update(props.modelValue + step)
  else if (event.key === (props.side === 'right' ? 'ArrowLeft' : 'ArrowRight')) update(props.modelValue - step)
  else if (event.key === 'Home') update(props.min)
  else if (event.key === 'End') update(props.max)
  else return
  event.preventDefault()
}
onBeforeUnmount(() => finish())
</script>

<template>
  <div ref="handle" class="conversation-width-handle" :data-side="side" :data-dragging="dragging || undefined" role="separator" tabindex="0" aria-orientation="vertical" :aria-label="side === 'left' ? t('会话区左侧宽度') : t('会话区右侧宽度')" :aria-valuemin="min" :aria-valuemax="max" :aria-valuenow="modelValue" :aria-valuetext="t('{0} 像素', { 0: modelValue })" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="cancel" @lostpointercapture="finish()" @keydown="key" />
</template>

<style>
.conversation-width-handle {
  position: absolute;
  inset-block: 0;
  width: 10px;
  cursor: col-resize;
  touch-action: none;
  outline: none;
  -webkit-app-region: no-drag;
}

/* Position the resize handles just outside the shared transcript/composer column. */
.conversation-width-handle[data-side='left'] { left: max(0px, calc(50% - var(--conversation-content-width) / 2 - 14px)); }
.conversation-width-handle[data-side='right'] { right: max(0px, calc(50% - var(--conversation-content-width) / 2 - 14px)); }

.conversation-width-handle::after {
  content: '';
  position: absolute;
  inset-block: 0;
  left: 4px;
  width: 2px;
  pointer-events: none;
  opacity: 0;
  transition: opacity 140ms ease;
  background: linear-gradient(to bottom,
    transparent calc(var(--handle-y, 50%) - 60px),
    var(--au-accent) calc(var(--handle-y, 50%) - 14px),
    var(--au-accent) calc(var(--handle-y, 50%) + 14px),
    transparent calc(var(--handle-y, 50%) + 60px));
}

@media (hover: hover) {
  .conversation-width-handle:hover::after { opacity: 1; }
}
.conversation-width-handle:is(:focus-visible, [data-dragging])::after { opacity: 1; }
@media (prefers-reduced-motion: reduce) {
  .conversation-width-handle::after { transition: none; }
}
@media (forced-colors: active) {
  .conversation-width-handle::after {
    background: linear-gradient(to bottom,
      transparent calc(var(--handle-y, 50%) - 60px),
      Highlight calc(var(--handle-y, 50%) - 14px),
      Highlight calc(var(--handle-y, 50%) + 14px),
      transparent calc(var(--handle-y, 50%) + 60px));
  }
}
</style>
