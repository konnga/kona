<script setup lang="ts">
import { Archive, Settings } from '@lucide/vue'
import { BButton, BTooltip } from '@buddy-ui/vue'
defineProps<{ archived: boolean; compact?: boolean }>()
const emit = defineEmits<{ archive: []; settings: [] }>()
</script>
<template>
  <div class="navigation-settings" role="group" aria-label="工作台操作">
    <BTooltip :text="archived ? '返回会话' : '归档'" side="right" :disabled="!compact"><BButton variant="ghost" size="sm" icon-only :aria-label="archived ? '返回会话' : '归档'" :title="compact ? undefined : archived ? '返回会话' : '归档'" :aria-pressed="archived" @click="emit('archive')"><Archive aria-hidden="true" /></BButton></BTooltip>
    <BTooltip text="设置" side="right" :disabled="!compact"><BButton variant="ghost" size="sm" icon-only aria-label="设置" :title="compact ? undefined : '设置'" @click="emit('settings')"><Settings aria-hidden="true" /></BButton></BTooltip>
  </div>
</template>
