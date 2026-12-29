<script setup lang="ts">
import { t } from '../i18n'
import { BScrollArea, BSheet } from '@buddy-ui/vue'
defineProps<{ open: boolean; title: string; embedded?: boolean; inline?: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()
</script>
<template>
  <component :is="embedded ? 'section' : BSheet" :open="embedded ? undefined : open" :title="embedded ? undefined : title" :aria-label="embedded ? title : undefined" :description="embedded ? undefined : ''" :side="embedded ? undefined : 'right'" :class="{ 'panel-frame': embedded, 'panel-frame-inline': embedded && inline }" @update:open="emit('update:open', $event)">
    <div v-if="embedded && inline" class="panel-frame-content"><slot /></div>
    <BScrollArea v-else-if="embedded" :label="t('{0}内容', { 0: title })" class="panel-frame-scroll"><slot /></BScrollArea>
    <slot v-else />
    <footer v-if="embedded && $slots.footer" class="panel-frame-footer"><slot name="footer" /></footer>
    <template #footer><slot name="footer" /></template>
  </component>
</template>
