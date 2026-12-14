<script setup lang="ts">
import newConversation from '../assets/illustrations/new-conversation.png'
import workOverview from '../assets/illustrations/work-overview.png'
import tasks from '../assets/illustrations/tasks.png'
import gitClean from '../assets/illustrations/git-clean.png'
import capabilitiesEmpty from '../assets/illustrations/capabilities-empty.png'
import terminalEmpty from '../assets/illustrations/terminal-empty.png'
import archivedEmpty from '../assets/illustrations/archived-empty.png'
import searchEmpty from '../assets/illustrations/search-empty.png'

const illustrations = {
  newConversation,
  workOverview,
  tasks,
  gitClean,
  capabilitiesEmpty,
  terminalEmpty,
  archivedEmpty,
  searchEmpty,
}
defineProps<{ scene: keyof typeof illustrations }>()
</script>

<template>
  <img
    class="empty-state-illustration"
    :src="illustrations[scene]"
    alt=""
    aria-hidden="true"
    draggable="false"
    decoding="async"
  />
</template>

<style scoped>
.empty-state-illustration {
  display: block;
  flex: none;
  inline-size: var(--empty-state-illustration-width, clamp(104px, 18dvh, 152px));
  max-inline-size: 100%;
  block-size: auto;
  aspect-ratio: 448 / 320;
  object-fit: contain;
  user-select: none;
  pointer-events: none;
}

:global([data-theme='dark']) .empty-state-illustration {
  filter: drop-shadow(0 0 1px rgba(255, 255, 255, 0.28)) drop-shadow(0 6px 16px rgba(0, 0, 0, 0.3));
}

@media (prefers-color-scheme: dark) {
  :global(:root:not([data-theme='light'])) .empty-state-illustration {
    filter: drop-shadow(0 0 1px rgba(255, 255, 255, 0.28)) drop-shadow(0 6px 16px rgba(0, 0, 0, 0.3));
  }
}
</style>
