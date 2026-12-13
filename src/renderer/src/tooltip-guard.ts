import { ref, type Ref } from 'vue'

const KEYBOARD_NAV_KEYS = new Set([
  'Tab',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
])

let initialized = false
let keyboardModality = false

function ensureGlobalListeners() {
  if (initialized || typeof window === 'undefined') return
  initialized = true
  window.addEventListener('keydown', (event) => {
    if (KEYBOARD_NAV_KEYS.has(event.key)) {
      keyboardModality = true
    } else if (event.key === 'Escape' || event.key === 'Enter' || event.key === ' ') {
      keyboardModality = false
    }
  }, true)
  const setPointer = () => { keyboardModality = false }
  window.addEventListener('pointerdown', setPointer, true)
  window.addEventListener('mousedown', setPointer, true)
  window.addEventListener('touchstart', setPointer, { capture: true, passive: true })
}

export function isKeyboardTooltipModality(): boolean {
  ensureGlobalListeners()
  return keyboardModality
}

export function useSafeTooltip(getElement: () => HTMLElement | null | undefined) {
  ensureGlobalListeners()
  const open = ref(false)
  let hovering = false
  let suppressedUntilLeave = false

  function close() {
    open.value = false
  }

  function onPointerEnter(event: PointerEvent) {
    if (event.pointerType === 'touch' || event.buttons) return
    hovering = true
  }

  function onPointerMove(event: PointerEvent) {
    if (event.pointerType === 'touch' || event.buttons) return
    hovering = true
  }

  function onPointerLeave() {
    hovering = false
    suppressedUntilLeave = false
    open.value = false
  }

  function onPointerDown() {
    suppressedUntilLeave = true
    open.value = false
  }

  function onBlur() {
    open.value = false
  }

  function onUpdateOpen(next: boolean) {
    if (!next) {
      open.value = false
      return
    }
    const el = getElement()
    if (!el || !el.isConnected) {
      open.value = false
      return
    }
    if (el.getAttribute('aria-expanded') === 'true' || el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
      open.value = false
      return
    }
    if (hovering && !suppressedUntilLeave) {
      open.value = true
      return
    }
    if (keyboardModality && el.matches(':focus-visible')) {
      open.value = true
      return
    }
    open.value = false
  }

  return {
    open: open as Ref<boolean>,
    close,
    onPointerEnter,
    onPointerMove,
    onPointerLeave,
    onPointerDown,
    onBlur,
    onUpdateOpen,
  }
}
