<script setup lang="ts">
import { computed, ref, useAttrs, watch } from 'vue'
import { BButton, BTooltip } from '@buddy-ui/vue'
import type { BButtonProps, PopoverSide } from '@buddy-ui/vue'
import type { Shortcut } from '@kona/shared/keyboard-shortcuts'
import { shortcutAria, shortcutText } from '../keyboard-shortcuts'
import { useSafeTooltip } from '../tooltip-guard'

defineOptions({ inheritAttrs: false })
// Forward Buddy's button props as attributes so BButton applies its own defaults.
interface ActionButtonProps extends /* @vue-ignore */ BButtonProps {
  label: string
  hint?: string
  shortcut?: Shortcut | undefined
  side?: PopoverSide
  tooltipDisabled?: boolean
}
const props = defineProps<ActionButtonProps>()
const attrs = useAttrs()
// Keep native title off the inner button so it cannot stack with BTooltip; use hint instead.
const buttonAttrs = computed(() => {
  const { title: _title, ...rest } = attrs
  return rest
})
const button = ref<InstanceType<typeof BButton>>()
const tooltip = useSafeTooltip(() => button.value?.$el instanceof HTMLElement ? button.value.$el : null)

watch(() => [props.tooltipDisabled, attrs.disabled], ([tipDisabled, btnDisabled]) => {
  if (tipDisabled || btnDisabled) tooltip.close()
})

defineExpose({ focus: (options?: FocusOptions) => button.value?.$el.focus(options) })
</script>

<template>
  <BTooltip
    :open="tooltip.open.value"
    :disabled="Boolean(tooltipDisabled)"
    :text="hint ?? label"
    :side="side ?? 'top'"
    @update:open="tooltip.onUpdateOpen"
  >
    <BButton
      ref="button"
      v-bind="buttonAttrs"
      :aria-label="label"
      :aria-keyshortcuts="shortcut && shortcutAria(shortcut)"
      @pointerenter="tooltip.onPointerEnter"
      @pointermove="tooltip.onPointerMove"
      @pointerleave="tooltip.onPointerLeave"
      @pointerdown="tooltip.onPointerDown"
      @blur="tooltip.onBlur"
    ><slot /></BButton>
    <template v-if="shortcut" #content><span class="shortcut-hint">{{ hint ?? label }}<kbd>{{ shortcutText(shortcut) }}</kbd></span></template>
  </BTooltip>
</template>
