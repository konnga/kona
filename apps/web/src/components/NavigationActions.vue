<script setup lang="ts">
import { t } from '../i18n'
import { Archive, Settings } from '@lucide/vue'
import ActionButton from './ActionButton.vue'
defineProps<{ archived: boolean; compact?: boolean }>()
const emit = defineEmits<{ archive: []; settings: [] }>()
</script>
<template>
  <div class="navigation-settings" role="group" :aria-label="t('工作台操作')">
    <ActionButton variant="ghost" size="sm" icon-only :label="archived ? t('返回会话') : t('归档')" :side="compact ? 'right' : 'top'" :aria-pressed="archived" @click="emit('archive')"><Archive aria-hidden="true" /></ActionButton>
    <ActionButton variant="ghost" size="sm" icon-only :label="t('设置')" shortcut="settings" :side="compact ? 'right' : 'top'" @click="emit('settings')"><Settings aria-hidden="true" /></ActionButton>
  </div>
</template>
