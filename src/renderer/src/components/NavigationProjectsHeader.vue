<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { Search } from '@lucide/vue'
import { BButton, BPopover, BSearchField } from '@buddy-ui/vue'

const props = withDefaults(defineProps<{ active?: boolean }>(), { active: true })
const query = defineModel<string>({ required: true })
const open = ref(false)
const search = ref<InstanceType<typeof BSearchField>>()
watch(() => props.active, active => { if (!active) open.value = false })
async function focusSearch(event: Event) {
  event.preventDefault()
  await nextTick()
  search.value?.focus()
}
</script>

<template>
  <div class="navigation-projects-heading">
    <h2>项目</h2>
    <BPopover v-model:open="open" label="搜索项目与会话" side="bottom" align="end" :width="280" @open-auto-focus="focusSearch">
      <template #trigger>
        <BButton variant="ghost" size="sm" icon-only aria-label="搜索项目与会话" :title="query.trim() ? `搜索：${query}` : '搜索项目与会话'" :data-active="open || !!query.trim() || undefined">
          <Search aria-hidden="true" />
        </BButton>
      </template>
      <BSearchField ref="search" v-model="query" label="搜索会话" hidden-label placeholder="搜索项目或会话" @search="open = false" />
    </BPopover>
  </div>
</template>

<style scoped>
.navigation-projects-heading { display: flex; align-items: center; justify-content: space-between; flex: none; gap: 8px; margin: 16px 0 6px; padding-left: 8px; }
.navigation-projects-heading h2 { margin: 0; color: var(--au-text-secondary); font-size: 12px; font-weight: 550; }
.navigation-projects-heading .au-button { color: var(--au-text-secondary); }
.navigation-projects-heading .au-button[data-active] { color: var(--au-text); background: var(--au-selection-surface); }
</style>
