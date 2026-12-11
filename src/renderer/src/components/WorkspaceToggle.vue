<script setup lang="ts">
import ActionButton from './ActionButton.vue'
import { PanelRight } from '@lucide/vue'

defineProps<{ open: boolean }>()
const emit = defineEmits<{ toggle: [] }>()
</script>
<template>
  <ActionButton variant="ghost" size="sm" icon-only class="workspace-toggle" tabindex="0" :label="open ? '关闭工作区' : '工作区'" :hint="open ? '关闭工作区' : '打开工作区'" side="bottom" shortcut="toggleWorkspace" :aria-expanded="open" :aria-pressed="open" @click="emit('toggle')"><PanelRight aria-hidden="true" /></ActionButton>
</template>
