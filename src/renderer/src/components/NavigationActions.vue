<script setup lang="ts">
import { Archive, Bot, Palette, Settings } from '@lucide/vue'
import { BButton } from '@buddy-ui/vue'
defineProps<{ archived: boolean; readyAgents: number }>()
const emit = defineEmits<{ archive: []; agent: []; appearance: []; settings: [] }>()
</script>
<template>
  <div class="navigation-settings" role="group" aria-label="工作台操作">
    <BButton variant="ghost" size="sm" icon-only :aria-label="archived ? '返回会话' : '归档'" :title="archived ? '返回会话' : '归档'" :aria-pressed="archived" @click="emit('archive')"><Archive aria-hidden="true" /></BButton>
    <BButton variant="ghost" size="sm" icon-only class="nav-action" aria-label="Agent" :title="`Agent · ${readyAgents} 个已就绪`" @click="emit('agent')"><Bot aria-hidden="true" /></BButton>
    <BButton variant="ghost" size="sm" icon-only aria-label="切换外观" title="切换外观" @click="emit('appearance')"><Palette aria-hidden="true" /></BButton>
    <BButton variant="ghost" size="sm" icon-only aria-label="设置" title="设置" @click="emit('settings')"><Settings aria-hidden="true" /></BButton>
  </div>
</template>
