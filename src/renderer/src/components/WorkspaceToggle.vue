<script setup lang="ts">
import { BButton } from '@buddy-ui/vue'
import { PanelRight } from '@lucide/vue'

defineProps<{ open: boolean }>()
const emit = defineEmits<{ toggle: [] }>()
</script>
<template>
  <BButton variant="ghost" size="sm" icon-only class="workspace-toggle" tabindex="0" :aria-label="open ? '关闭工作区' : '工作区'" :title="open ? '关闭工作区' : '工作区'" :aria-expanded="open" :aria-pressed="open" @click="emit('toggle')"><PanelRight aria-hidden="true" /></BButton>
</template>
