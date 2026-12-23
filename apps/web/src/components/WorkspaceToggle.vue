<script setup lang="ts">
import { t } from '../i18n'
import ActionButton from './ActionButton.vue'
import { PanelRight } from '@lucide/vue'

defineProps<{ open: boolean }>()
const emit = defineEmits<{ toggle: [] }>()
</script>
<template>
  <ActionButton variant="ghost" size="sm" icon-only class="workspace-toggle" tabindex="0" :label="open ? t('关闭工作区') : t('工作区')" :hint="open ? t('关闭工作区') : t('打开工作区')" side="bottom" shortcut="toggleWorkspace" :aria-expanded="open" :aria-pressed="open" @click="emit('toggle')"><PanelRight aria-hidden="true" /></ActionButton>
</template>
