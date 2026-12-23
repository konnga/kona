<script setup lang="ts">
import { computed } from 'vue'
import BrandIcon from './BrandIcon.vue'
import { modelBrand } from '../brand-identity'

const props = defineProps<{ model: string }>()
const brand = computed(() => modelBrand(props.model))
</script>
<template>
  <BrandIcon :brand="brand" :data-model-icon="model" :data-agent-icon="brand === 'workbuddy' ? 'workbuddy' : undefined" />
</template>
