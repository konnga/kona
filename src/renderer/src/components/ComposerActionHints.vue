<script setup lang="ts">
import { computed, onBeforeUnmount, onUpdated, ref, shallowRef, useId } from 'vue'
import { BTooltip } from '@buddy-ui/vue'
import { shortcutText } from '../keyboard-shortcuts'
import { workbenchPreferences } from '../workbench-preferences'

const isMac = window.desktop?.isMac ?? navigator.platform.startsWith('Mac')
const sendShortcutLabel = computed(() =>
  workbenchPreferences.sendShortcut === 'mod-enter'
    ? (isMac ? '⌘Enter' : 'Ctrl+Enter')
    : shortcutText('sendMessage'),
)

// AgentComposer exposes its tools slot, but renders its own attachment, send and stop buttons.
const selector = '.au-composer-toolbar > button, .au-attachment > button'
const anchor = shallowRef<HTMLButtonElement>()
const open = ref(false)
const id = useId()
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

function enter(event: PointerEvent | FocusEvent) {
  const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>(selector) : null
  if (!button) return
  if (event instanceof PointerEvent) {
    if (event.pointerType === 'touch' || event.buttons) return
    if (button === anchor.value) {
      if (open.value) cancelTimer()
      return
    }
  } else if (!button.matches(':focus-visible')) return
  close()
  anchor.value = button
  button.removeAttribute('title')
  const show = () => {
    if (!button.isConnected || !button.getClientRects().length) return
    if (!button.hasAttribute('aria-describedby')) button.setAttribute('aria-describedby', id)
    open.value = true
  }
  if (event.type === 'focusin') show()
  else timer = setTimeout(show, 400)
}

function leave(event: PointerEvent | FocusEvent) {
  const button = anchor.value
  if (!button?.contains(event.target as Node) || button.contains(event.relatedTarget as Node | null)) return
  if (event.type === 'pointerout' && open.value) timer = setTimeout(close, 100)
  else close()
}

onUpdated(() => { if (anchor.value && !anchor.value.isConnected) close() })
onBeforeUnmount(close)
</script>

<template>
  <div @pointerover="enter" @pointerout="leave" @focusin="enter" @focusout="leave" @pointerdown="close" @click="close" @keydown.esc="close">
    <BTooltip :id="id" :reference="anchor" :text="anchor?.getAttribute('aria-label') ?? ''" :open="open" hide-when-detached
      @update:open="value => { if (!value) close() }" @pointerenter="cancelTimer" @pointerleave="close">
      <slot />
      <template v-if="anchor?.type === 'submit'" #content><span class="shortcut-hint">{{ anchor.getAttribute('aria-label') }}<kbd>{{ sendShortcutLabel }}</kbd></span></template>
    </BTooltip>
  </div>
</template>
