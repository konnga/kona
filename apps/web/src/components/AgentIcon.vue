<script setup lang="ts">
import { computed } from 'vue'
import BrandIcon from './BrandIcon.vue'
import { agentBrand, agentInitials } from '../brand-identity'

const props = defineProps<{ agent: string }>()
const brand = computed(() => agentBrand(props.agent))
const initials = computed(() => brand.value ? undefined : agentInitials(props.agent))
</script>
<template>
  <span v-if="initials" class="agent-icon agent-initials" :data-agent-icon="agent" data-icon-fallback aria-hidden="true">{{ initials }}</span>
  <BrandIcon v-else :brand="brand" :data-agent-icon="agent" />
</template>
<style scoped>
.agent-initials {
  display: inline-grid;
  place-items: center;
  border-radius: var(--au-radius-small);
  background: var(--au-surface-muted);
  color: var(--au-text-secondary);
  font: 600 calc(var(--au-icon-size, 18px) * .56)/1 var(--au-font);
}
</style>
