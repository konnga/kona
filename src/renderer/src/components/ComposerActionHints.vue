<script setup lang="ts">
import { computed, onBeforeUnmount, onUpdated, ref, shallowRef, useId } from 'vue'
import { BTooltip } from '@buddy-ui/vue'
import { shortcutText } from '../keyboard-shortcuts'
import { isKeyboardTooltipModality } from '../tooltip-guard'
import { workbenchPreferences } from '../workbench-preferences'

const isMac = window.desktop?.isMac ?? navigator.platform.startsWith('Mac')
const sendShortcutLabel = computed(() =>
  workbenchPreferences.sendShortcut === 'mod-enter'
    ? (isMac ? '⌘Enter' : 'Ctrl+Enter')
    : shortcutText('sendMessage'),
)

// AgentComposer exposes its tools slot, but renders its own attachment, send and stop buttons.
const selector = '.au-composer-toolbar > button, .au-attachment > button, .au-composer-tools [data-composer-hint]'
const anchor = shallowRef<HTMLElement>()
const anchorText = computed(() =>
  anchor.value?.getAttribute('data-composer-hint')
  || anchor.value?.getAttribute('aria-label')
  || '',
)
const isSubmitAnchor = computed(() => anchor.value instanceof HTMLButtonElement && anchor.value.type === 'submit')
const open = ref(false)
const id = useId()
const suppressedFocus = new WeakSet<HTMLElement>()
let timer: ReturnType<typeof setTimeout> | undefined

function cancelTimer() {
  clearTimeout(timer)
}
function close() {
  cancelTimer()
  if (anchor.value?.getAttribute('aria-describedby') === id) anchor.value.removeAttribute('aria-describedby')
  open.value = false
  anchor.value = undefined
}

function suppressPopupFocus(event: Event) {
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>(selector) : null
  if (target?.hasAttribute('aria-haspopup')) suppressedFocus.add(target)
  close()
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    close()
    return
  }
  if (event.key === 'Tab') {
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>(selector) : null
    if (target) suppressedFocus.delete(target)
    return
  }
  if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const target = event.target instanceof Element ? event.target.closest<HTMLElement>(selector) : null
    if (target?.hasAttribute('aria-haspopup')) {
      suppressedFocus.add(target)
      close()
    }
  }
}

function enter(event: PointerEvent | FocusEvent) {
  const button = event.target instanceof Element ? event.target.closest<HTMLElement>(selector) : null
  if (!button) return
  if (button.getAttribute('aria-expanded') === 'true') {
    close()
    return
  }
  if (event instanceof PointerEvent) {
    if (event.pointerType === 'touch' || event.buttons) return
    if (button === anchor.value) {
      if (open.value) cancelTimer()
      return
    }
  } else {
    if (!isKeyboardTooltipModality() || !button.matches(':focus-visible')) return
    if (suppressedFocus.has(button)) {
      suppressedFocus.delete(button)
      return
    }
  }
  close()
  anchor.value = button
  button.removeAttribute('title')
  const show = () => {
    if (!button.isConnected || !button.getClientRects().length || button.getAttribute('aria-expanded') === 'true') return
    if (!button.hasAttribute('aria-describedby')) button.setAttribute('aria-describedby', id)
    open.value = true
  }
  if (event.type === 'focusin') show()
  else timer = setTimeout(show, 400)
}

function leave(event: PointerEvent | FocusEvent) {
  const button = anchor.value
  if (event.type === 'focusout' && event.target instanceof Element) {
    const leaving = event.target.closest<HTMLElement>(selector)
    if (leaving && !leaving.contains(event.relatedTarget as Node | null) && leaving.getAttribute('aria-expanded') !== 'true') {
      suppressedFocus.delete(leaving)
    }
  }
  if (!button?.contains(event.target as Node) || button.contains(event.relatedTarget as Node | null)) return
  if (event.type === 'pointerout' && open.value) timer = setTimeout(close, 100)
  else close()
}

onUpdated(() => { if (anchor.value && !anchor.value.isConnected) close() })
onBeforeUnmount(close)
</script>

<template>
  <div @pointerover="enter" @pointerout="leave" @focusin="enter" @focusout="leave" @pointerdown="suppressPopupFocus" @click="suppressPopupFocus" @keydown="handleKeydown">
    <BTooltip :id="id" :reference="anchor" :text="anchorText" :open="open" hide-when-detached
      @update:open="value => { if (!value) close() }" @pointerenter="cancelTimer" @pointerleave="close">
      <slot />
      <template v-if="isSubmitAnchor" #content><span class="shortcut-hint">{{ anchorText }}<kbd>{{ sendShortcutLabel }}</kbd></span></template>
    </BTooltip>
  </div>
</template>
