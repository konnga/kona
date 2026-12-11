<script setup lang="ts">
import { ref } from 'vue'
import { BButton, BTooltip } from '@buddy-ui/vue'
import type { BButtonProps, PopoverSide } from '@buddy-ui/vue'
import type { Shortcut } from '../../../shared/keyboard-shortcuts'
import { shortcutAria, shortcutText } from '../keyboard-shortcuts'

defineOptions({ inheritAttrs: false })
// Forward Buddy's button props as attributes so BButton applies its own defaults.
interface ActionButtonProps extends /* @vue-ignore */ BButtonProps {
  label: string
  hint?: string
  shortcut?: Shortcut | undefined
  side?: PopoverSide
}
defineProps<ActionButtonProps>()
const button = ref<InstanceType<typeof BButton>>()
defineExpose({ focus: (options?: FocusOptions) => button.value?.$el.focus(options) })
</script>

<template>
  <BTooltip :text="hint ?? label" :side="side ?? 'top'">
    <BButton ref="button" v-bind="$attrs" :aria-label="label" :aria-keyshortcuts="shortcut && shortcutAria(shortcut)"><slot /></BButton>
    <template v-if="shortcut" #content><span class="shortcut-hint">{{ hint ?? label }}<kbd>{{ shortcutText(shortcut) }}</kbd></span></template>
  </BTooltip>
</template>
