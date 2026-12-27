<script setup lang="ts">
import { t } from '../i18n'
import { BButton } from '@buddy-ui/vue'
import { ArrowDown } from '@lucide/vue'

defineProps<{ visible: boolean }>()
const emit = defineEmits<{ click: [] }>()
</script>

<template>
  <Transition name="scroll-to-bottom">
    <div v-if="visible" class="scroll-to-bottom-anchor">
      <BButton
        variant="secondary"
        size="sm"
        icon-only
        class="scroll-to-bottom-button"
        :aria-label="t('回到底部')"
        :title="t('回到底部')"
        @click="emit('click')"
      >
        <ArrowDown aria-hidden="true" />
      </BButton>
    </div>
  </Transition>
</template>

<style scoped>
.scroll-to-bottom-anchor {
  position: absolute;
  left: 50%;
  bottom: 14px;
  transform: translateX(-50%);
  z-index: 4;
  pointer-events: none;
}
.scroll-to-bottom-button.au-button {
  pointer-events: auto;
  width: 34px;
  min-width: 34px;
  height: 34px;
  min-height: 34px;
  padding: 0;
  border-radius: 999px;
  border: 0;
  background: var(--au-surface);
  color: var(--au-text-secondary);
  box-shadow: 0 2px 10px color-mix(in srgb, var(--au-text) 10%, transparent);
  transition: transform 140ms ease, color 140ms ease, box-shadow 140ms ease, background-color 140ms ease;
}
.scroll-to-bottom-button.au-button :deep(.lucide) {
  width: 16px;
  height: 16px;
  stroke-width: 1.9;
}
.scroll-to-bottom-button.au-button:hover:not(:disabled) {
  transform: translateY(-1px);
  color: var(--au-text);
  box-shadow: 0 4px 14px color-mix(in srgb, var(--au-text) 14%, transparent);
}
.scroll-to-bottom-button.au-button:active:not(:disabled) {
  transform: translateY(0);
}
.scroll-to-bottom-enter-active,
.scroll-to-bottom-leave-active {
  transition: opacity 150ms ease, transform 150ms ease;
}
.scroll-to-bottom-enter-from,
.scroll-to-bottom-leave-to {
  opacity: 0;
  transform: translate(-50%, 6px);
}
@media (max-width: 767px) {
  .scroll-to-bottom-button.au-button {
    width: 40px;
    min-width: 40px;
    height: 40px;
    min-height: 40px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .scroll-to-bottom-button.au-button,
  .scroll-to-bottom-enter-active,
  .scroll-to-bottom-leave-active {
    transition: none;
  }
}
</style>
