<script setup lang="ts">
import { ref, type Component } from 'vue'
import { BButton, BDisclosureGroup, BScrollArea } from '@buddy-ui/vue'
import { ChevronDown, ChevronRight, Folder, MessageSquare } from '@lucide/vue'
import AgentIcon from './AgentIcon.vue'

interface Choice { value: string; label: string; count?: number | undefined }
interface ProjectChoice extends Choice { path: string; agents: Choice[] }
defineProps<{
  collapsed: boolean
  page: string
  views: (Choice & { icon: Component })[]
  agent: string
  agents: Choice[]
  scope: string
  projects: ProjectChoice[]
  session: boolean
}>()
const emit = defineEmits<{
  navigate: [value: string]
  agent: [value: string]
  scope: [value: string, agent?: string]
}>()
const agentsOpen = ref(true)
const projectsOpen = ref(true)
const expandedProjects = ref(new Set<string>())
function toggleProject(id: string) {
  if (expandedProjects.value.has(id)) expandedProjects.value.delete(id)
  else expandedProjects.value.add(id)
}
</script>
<template>
  <aside class="cap-sidebar" :data-collapsed="collapsed || undefined" aria-label="管理侧栏">
    <BScrollArea class="cap-sidebar-scroll" label="管理侧栏内容">
      <nav class="cap-nav-list" aria-label="管理视图">
        <BButton v-for="item in views" :key="item.value" variant="ghost" size="sm"
          :aria-current="page === item.value ? 'page' : undefined" :aria-label="item.label"
          :title="collapsed ? item.label : undefined" @click="emit('navigate', item.value)">
          <component :is="item.icon" aria-hidden="true" />
          <template v-if="!collapsed"><span class="cap-nav-label">{{ item.label }}</span><span class="cap-nav-count">{{ item.count }}</span></template>
        </BButton>
      </nav>
      <div v-show="!collapsed" class="cap-context-nav">
        <BDisclosureGroup v-if="agents.length" v-model:open="agentsOpen" label="Agent" variant="plain">
          <div class="cap-nav-list" role="group" aria-label="管理 Agent">
            <BButton v-for="item in agents" :key="item.value" variant="ghost" size="sm" :aria-label="item.label"
              :aria-pressed="!page && scope === 'all' && agent === item.value" :title="item.label" @click="emit('agent', item.value)">
              <AgentIcon :agent="item.value" /><span class="cap-nav-label">{{ item.label }}</span><span class="cap-nav-count">{{ item.count }}</span>
            </BButton>
          </div>
        </BDisclosureGroup>
        <BDisclosureGroup v-if="projects.length || session" v-model:open="projectsOpen" label="项目" variant="plain">
          <div class="cap-nav-list" role="group" aria-label="管理范围">
            <div v-for="project in projects" :key="project.value">
              <div class="cap-project-row">
                <BButton v-if="project.agents.length" variant="ghost" size="sm" icon-only class="cap-project-toggle"
                  :aria-expanded="expandedProjects.has(project.value)" :aria-label="'展开或收起 ' + project.label + ' 的 Agent'" @click="toggleProject(project.value)">
                  <ChevronDown v-if="expandedProjects.has(project.value)" aria-hidden="true" /><ChevronRight v-else aria-hidden="true" />
                </BButton>
                <BButton variant="ghost" size="sm" :aria-label="project.label" :title="project.path"
                  :aria-pressed="!page && scope === project.value && agent === 'all'" @click="emit('scope', project.value)">
                  <Folder aria-hidden="true" /><span class="cap-nav-label">{{ project.label }}</span><span class="cap-nav-count">{{ project.count }}</span>
                </BButton>
              </div>
              <div v-if="expandedProjects.has(project.value)" class="cap-project-agents" role="group" :aria-label="project.label + ' 的 Agent'">
                <BButton v-for="item in project.agents" :key="item.value" variant="ghost" size="sm" :aria-label="item.label"
                  :aria-pressed="!page && scope === project.value && agent === item.value" @click="emit('scope', project.value, item.value)">
                  <AgentIcon :agent="item.value" /><span class="cap-nav-label">{{ item.label }}</span><span class="cap-nav-count">{{ item.count }}</span>
                </BButton>
              </div>
            </div>
            <BButton v-if="session" variant="ghost" size="sm" :aria-pressed="!page && scope === 'current'" @click="emit('scope', 'current')">
              <MessageSquare aria-hidden="true" /><span class="cap-nav-label">当前会话</span>
            </BButton>
          </div>
        </BDisclosureGroup>
      </div>
    </BScrollArea>
  </aside>
</template>
<style scoped>
.cap-sidebar {
  display: flex; flex-direction: column; flex: none; width: clamp(156px, 26cqw, 224px);
  min-height: 0; border-inline-end: 1px solid var(--au-line); background: var(--au-bg);
}
.cap-sidebar-scroll { flex: 1; min-height: 0; }
.cap-sidebar-scroll :deep(.au-scroll-area-content) { padding: 8px 6px 18px; }
.cap-nav-list, .cap-project-agents { display: grid; gap: 1px; min-width: 0; }
.cap-context-nav { display: grid; margin-block-start: 14px; gap: 12px; }
.cap-nav-list .au-button {
  justify-content: flex-start; min-width: 0; width: 100%; gap: 7px; padding: 5px 9px; border-radius: var(--au-radius-small);
  font-size: 13px; font-weight: 400; color: var(--au-text); --au-icon-size: 15px;
}
.cap-nav-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cap-nav-count { margin-inline-start: auto; color: var(--au-text-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }
.cap-nav-list .au-button:is([aria-current='page'], [aria-pressed='true']),
.cap-nav-list .au-button:is([aria-current='page'], [aria-pressed='true']):hover {
  background: var(--au-selection-surface);
  color: var(--au-text);
  font-weight: 500;
}
.cap-nav-list .au-button:is([aria-current='page'], [aria-pressed='true']) > .lucide {
  color: var(--au-accent-text, var(--au-accent));
}
.cap-context-nav :deep(.au-disclosure-trigger) { min-height: 28px; padding: 3px 7px; font-size: 12px; color: var(--au-text-secondary); }
.cap-context-nav :deep(.au-disclosure-content) { padding: 0; }
.cap-project-row { display: flex; align-items: center; }
.cap-project-row .cap-project-toggle { flex: none; width: 18px; padding: 0; justify-content: center; --au-icon-size: 12px; }
.cap-project-agents { padding-inline-start: 16px; }
.cap-sidebar[data-collapsed] { width: 46px; }
.cap-sidebar[data-collapsed] .cap-sidebar-scroll :deep(.au-scroll-area-content) { padding-inline: 2px; }
.cap-sidebar[data-collapsed] .cap-nav-list .au-button { justify-content: center; padding-inline: 0; }
</style>
