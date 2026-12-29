<script setup lang="ts">
import type { DownloadSystem } from '../../lib/downloads'
import BrandSvg from '../buddy/BrandSvg.vue'

defineProps<{ system: DownloadSystem; size: number }>()
</script>

<template>
  <BrandSvg class="platform-icon" :brand="system" :size="size" />
</template>
