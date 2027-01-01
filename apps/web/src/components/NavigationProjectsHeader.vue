<script setup lang="ts">
import { t } from '../i18n'
import ActionButton from './ActionButton.vue'
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowUpDown, ChevronDown, ChevronRight, FolderPlus, Search } from '@lucide/vue'
import { BButton, BMenu, BPopover, BSearchField } from '@buddy-ui/vue'
import type { SessionGrouping, SessionSort } from '../use-session-navigation'

const props = withDefaults(defineProps<{ active?: boolean; sort: SessionSort; canAdd?: boolean; archived?: boolean }>(), { active: true, canAdd: true, archived: false })
const query = defineModel<string>({ required: true })
const collapsed = defineModel<boolean>('collapsed', { required: true })
const grouping = defineModel<SessionGrouping>('grouping', { required: true })
const emit = defineEmits<{ sort: [mode: SessionSort]; add: []; toggleArchived: [] }>()
const open = ref(false)
const search = ref<InstanceType<typeof BSearchField>>()
watch(() => props.active, active => { if (!active) open.value = false })
async function focusSearch(event: Event) {
  event.preventDefault()
  await nextTick()
  search.value?.focus()
}
function showSearch() {
  open.value = true
  search.value?.focus()
}
defineExpose({ showSearch })
const options = computed(() => [
  { id: 'agent', label: t('按 Agent 分组'), checked: grouping.value === 'agent' },
  { id: 'project', label: t('按项目混排'), checked: grouping.value === 'project' },
  { id: 'recent', label: t('最近活动'), checked: props.sort === 'recent', separatorBefore: true },
  { id: 'manual', label: t('手动排序'), checked: props.sort === 'manual' },
  { id: 'archived', label: t('显示已归档'), checked: props.archived, separatorBefore: true },
])
function selectOption(id: string) {
  if (id === 'recent' || id === 'manual') emit('sort', id)
  else if (id === 'agent' || id === 'project') grouping.value = id
  else if (id === 'archived') emit('toggleArchived')
}
</script>

<template>
  <div class="navigation-projects-heading">
    <h2>
      <BButton class="projects-disclosure" variant="ghost" size="sm" :aria-expanded="!collapsed || !!query.trim()"
        :disabled="!!query.trim()" @click="collapsed = !collapsed">
        <ChevronRight v-if="collapsed && !query.trim()" aria-hidden="true" /><ChevronDown v-else aria-hidden="true" />{{ t('项目') }}
      </BButton>
    </h2>
    <div class="projects-actions">
      <BPopover v-model:open="open" :label="t('搜索项目与会话')" side="bottom" align="end" :width="280" @open-auto-focus="focusSearch">
        <template #trigger>
          <ActionButton variant="ghost" size="sm" icon-only :label="t('搜索项目与会话')" shortcut="searchSessions" :hint="query.trim() ? t('搜索：{0}', { 0: query }) : t('搜索项目与会话')" :data-active="open || !!query.trim() || undefined">
            <Search aria-hidden="true" />
          </ActionButton>
        </template>
        <BSearchField ref="search" v-model="query" :label="t('搜索会话')" hidden-label :placeholder="t('搜索项目或会话')" @search="open = false" />
      </BPopover>
      <BMenu :items="options" @check="selectOption">
        <ActionButton variant="ghost" size="sm" icon-only :label="t('会话排序')"><ArrowUpDown aria-hidden="true" /></ActionButton>
      </BMenu>
      <ActionButton variant="ghost" size="sm" icon-only :label="t('添加项目')" :disabled="!canAdd" @click="emit('add')">
        <FolderPlus aria-hidden="true" />
      </ActionButton>
    </div>
  </div>
</template>

<style scoped>
.navigation-projects-heading {
  position: relative;
  isolation: isolate;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: none;
  gap: 4px;
  height: 32px;
  min-height: 32px;
  margin: 6px 0 0;
  padding: 0 4px 0 0;
  border-radius: calc(var(--au-radius) - 4px);
}
.navigation-projects-heading::before {
  content: '';
  position: absolute;
  inset-block: 1px;
  inset-inline: 0;
  z-index: -1;
  border-radius: inherit;
  background: transparent;
  transition: background-color 120ms ease;
  pointer-events: none;
}
.navigation-projects-heading:hover::before {
  background: var(--au-item-hover);
}
.navigation-projects-heading h2 { display: flex; flex: 1 1 auto; min-width: 0; height: 32px; margin: 0; color: var(--au-text-secondary); font-size: 12px; font-weight: 550; }
.projects-actions { display: flex; align-items: center; flex: none; gap: 2px; }
.projects-actions :deep(.au-button) {
  width: 24px;
  min-width: 24px;
  height: 24px;
  min-height: 24px;
  padding: 0;
}
.projects-actions :deep(.au-button .lucide) {
  width: 14px;
  height: 14px;
}
.projects-disclosure.au-button {
  flex: 1 1 auto;
  width: 100%;
  min-width: 0;
  height: 32px;
  min-height: 32px;
  justify-content: flex-start;
  gap: 6px;
  padding-inline: 5px 6px;
  font-size: inherit;
  font-weight: inherit;
}
.projects-disclosure.au-button:is(:hover, :active):not(:disabled) {
  background: transparent;
}
.navigation-projects-heading:hover .projects-disclosure.au-button:not(:disabled) {
  color: var(--au-text);
}
.projects-disclosure .lucide { width: 12px; height: 12px; }
.navigation-projects-heading :deep(.au-button) { color: var(--au-text-secondary); }
.navigation-projects-heading :deep(.au-button[data-active]) { color: var(--au-text); background: var(--au-selection-surface); }
</style>
