<script setup lang="ts">
import { computed } from 'vue'
import { Bot } from '@lucide/vue'
import { BRAND_ICONS, type BrandAsset, type BrandId } from '../brand-icons'

const props = defineProps<{ brand?: BrandId | undefined }>()
const asset = computed<BrandAsset | undefined>(() => props.brand ? BRAND_ICONS[props.brand] : undefined)
const iconStyle = computed(() => asset.value?.monochrome ? { maskImage: `url(${JSON.stringify(asset.value.src)})` } : undefined)
</script>

<template>
  <span v-if="asset?.monochrome" class="agent-icon agent-icon-monochrome" :data-brand-icon="brand" :style="iconStyle" aria-hidden="true" />
  <img v-else-if="asset" class="agent-icon" :data-brand-icon="brand" :src="asset.src" alt="" aria-hidden="true" draggable="false" />
  <Bot v-else class="agent-icon-fallback" data-icon-fallback aria-hidden="true" />
</template>

<style>
.agent-icon, .agent-icon-fallback { display: inline-block; width: var(--au-icon-size, 18px); height: var(--au-icon-size, 18px); flex: none; vertical-align: middle; }
.agent-icon { object-fit: contain; }
.agent-icon-monochrome { background: currentColor; mask-position: center; mask-size: contain; mask-repeat: no-repeat; }
</style>
