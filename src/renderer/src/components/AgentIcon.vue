<script setup lang="ts">
import { computed } from 'vue'
import BrandIcon from './BrandIcon.vue'
import { agentBrand } from '../brand-identity'

const props = defineProps<{ agent: string }>()
const brand = computed(() => agentBrand(props.agent))
</script>
<template>
  <BrandIcon :brand="brand" :data-agent-icon="agent" />
</template>
