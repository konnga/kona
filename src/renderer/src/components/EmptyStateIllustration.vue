<script setup lang="ts">
import newConversation from '../assets/illustrations/new-conversation.webp?inline'
import workOverview from '../assets/illustrations/work-overview.webp?inline'
import tasks from '../assets/illustrations/tasks.webp?inline'

const illustrations = { newConversation, workOverview, tasks }
defineProps<{ scene: keyof typeof illustrations }>()
</script>

<template>
  <span
    class="empty-state-illustration"
    :style="{ '--illustration-mask': 'url(' + illustrations[scene] + ')' }"
    aria-hidden="true"
  />
</template>

<style scoped>
.empty-state-illustration {
  display: block;
  flex: none;
  inline-size: var(--empty-state-illustration-width, clamp(96px, 17dvh, 144px));
  max-inline-size: 100%;
  block-size: auto;
  aspect-ratio: 448 / 320;
  background-color: var(--au-text-secondary);
  mask: var(--illustration-mask) center / contain no-repeat;
  opacity: 0.72;
}
</style>
