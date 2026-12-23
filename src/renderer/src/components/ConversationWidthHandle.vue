<script setup lang="ts">
import { t } from '../i18n'
import { onBeforeUnmount, ref } from 'vue'
import { setDragCursor } from '../drag-cursor'

const props = defineProps<{ side: 'left' | 'right'; modelValue: number; min: number; max: number }>()
const emit = defineEmits<{ 'update:modelValue': [value: number] }>()
const handle = ref<HTMLElement>(), dragging = ref(false)
const dragCursorToken = Symbol('conversation-width-handle')
let pointerId: number | null = null, startX = 0, startWidth = 0
let hovered = false, currentY: number | null = null, targetY: number | null = null
let rafId: number | null = null, lastFrame = 0

function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}
function stopFollow() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  lastFrame = 0
}
function applyY(y: number) {
  currentY = y
  const element = handle.value
  if (!element) return
  element.setAttribute('data-positioned', '')
  element.style.setProperty('--handle-y', `${y.toFixed(2)}px`)
}
function stepFollow(now: number) {
  rafId = null
  if (targetY === null || currentY === null) return
  const dt = lastFrame ? Math.min(64, Math.max(1, now - lastFrame)) : 16.7
  lastFrame = now
  const delta = targetY - currentY
  if (Math.abs(delta) < 0.25) {
    applyY(targetY)
    lastFrame = 0
    return
  }
  const alpha = 1 - Math.exp(-dt / 32)
  applyY(currentY + delta * alpha)
  rafId = requestAnimationFrame(stepFollow)
}
function trackY(event: PointerEvent, snap = false) {
  const element = handle.value
  if (!element) return
  const rect = element.getBoundingClientRect()
  const y = Math.max(0, Math.min(rect.height, event.clientY - rect.top))
  targetY = y
  if (snap || currentY === null || reducedMotion()) {
    stopFollow()
    applyY(y)
    return
  }
  if (rafId === null) {
    lastFrame = performance.now()
    rafId = requestAnimationFrame(stepFollow)
  }
}

function update(value: number) { emit('update:modelValue', Math.round(Math.max(props.min, Math.min(props.max, value)))) }
function enter(event: PointerEvent) {
  hovered = true
  if (!dragging.value) trackY(event, true)
}
function leave() {
  hovered = false
}
function down(event: PointerEvent) {
  if (event.button !== 0 || !event.isPrimary || pointerId !== null) return
  event.preventDefault()
  trackY(event, !hovered)
  pointerId = event.pointerId; startX = event.clientX; startWidth = props.modelValue; dragging.value = true
  setDragCursor(dragCursorToken, 'col-resize')
  handle.value?.focus({ preventScroll: true }); handle.value?.setPointerCapture(event.pointerId)
}
function move(event: PointerEvent) {
  trackY(event, false)
  if (event.pointerId !== pointerId) return
  const direction = props.side === 'right' ? 1 : -1
  update(startWidth + direction * (event.clientX - startX) * 2)
}
function finish(restore = false) {
  const id = pointerId; pointerId = null; dragging.value = false
  setDragCursor(dragCursorToken, null)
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
onBeforeUnmount(() => { stopFollow(); finish() })
</script>

<template>
  <div ref="handle" class="conversation-width-handle" :data-side="side" :data-dragging="dragging || undefined" role="separator" tabindex="0" aria-orientation="vertical" :aria-label="side === 'left' ? t('会话区左侧宽度') : t('会话区右侧宽度')" :aria-valuemin="min" :aria-valuemax="max" :aria-valuenow="modelValue" :aria-valuetext="t('{0} 像素', { 0: modelValue })" @pointerenter="enter" @pointerleave="leave" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="cancel" @lostpointercapture="finish()" @keydown="key" />
</template>

<style>
.conversation-width-handle {
  position: absolute;
  inset-block: 0;
  width: 10px;
  overflow: hidden;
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
  top: 50%;
  left: 4px;
  width: 2px;
  height: 120px;
  pointer-events: none;
  opacity: 0;
  transform: translate3d(0, -50%, 0);
  will-change: transform, opacity;
  transition: opacity 140ms ease;
  background: linear-gradient(to bottom,
    transparent 0%,
    var(--au-accent) 38%,
    var(--au-accent) 62%,
    transparent 100%);
}
.conversation-width-handle[data-positioned]::after {
  top: 0;
  transform: translate3d(0, calc(var(--handle-y, 0px) - 60px), 0);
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
      transparent 0%,
      Highlight 38%,
      Highlight 62%,
      transparent 100%);
  }
}
</style>
