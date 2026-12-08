<script setup lang="ts">
import { BScrollArea, BSheet } from '@buddy-ui/vue'
defineProps<{ open: boolean; title: string; embedded?: boolean; inline?: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean] }>()
</script>
<template>
  <component :is="embedded ? 'section' : BSheet" :open="open" :title="title" description="" side="right" :class="{ 'panel-frame': embedded, 'panel-frame-inline': embedded && inline }" @update:open="emit('update:open', $event)">
    <div v-if="embedded && inline" class="panel-frame-content"><slot /></div>
    <BScrollArea v-else-if="embedded" :label="`${title}内容`" class="panel-frame-scroll"><slot /></BScrollArea>
    <slot v-else />
    <footer v-if="embedded && $slots.footer" class="panel-frame-footer"><slot name="footer" /></footer>
    <template #footer><slot name="footer" /></template>
  </component>
</template>
